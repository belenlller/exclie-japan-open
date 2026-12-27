"""Demo A. "Nobody waits staring at the screen": a fictional city assistant.

Four ways to produce the same answer, plus the three cases that usually break the fast one:
  cold      nothing is ready: the model asks for the documents after the question arrives, then answers
  split     the same, but the answer is written in a second request without tools
  uncached  the documents travel with the question, but nothing was prepared
  prepared  the documents were read (cached) before the question arrived
Each can be shown whole (when it ends) or in parts (as it is written).
"""
import hashlib
import json
import re
import time
import unicodedata

from .claude import MODEL, ROOT

NOT_FOUND = {"ja": "資料に記載がありません。", "en": "The documents do not say.", "es": "Los documentos no lo dicen."}
RULES = """You are the information assistant of a fictional city. Answer only from the city documents provided as search results.
- Answer in the language of the question. Start with the answer itself: no greeting, no announcement of what you will do.
- Cite the documents for every fact.
- If the documents do not contain what was asked, begin with exactly this sentence and nothing before it: Japanese "{ja}", English "{en}", Spanish "{es}". Then you may name the closest thing the documents do contain.
- If a document appears twice, the one with the higher version is the current one. Answer with it and do not mention the replaced content.
- Plain text, short sentences, no headings, no bold. Say only what was asked: at most about 120 words, or 300 characters in Japanese.""".format(**NOT_FOUND)


def load_city() -> list[dict]:
    return json.loads((ROOT / "data/city.json").read_text(encoding="utf-8"))


def changed_city() -> list[dict]:
    """The same city after two documents were edited (version 2)."""
    changes = json.loads((ROOT / "data/city_changes.json").read_text(encoding="utf-8"))
    city = load_city()
    for doc in city:
        if doc["id"] in changes:
            doc["version"] = 2
            for index, line in changes[doc["id"]].items():
                doc["blocks"][int(index)] = line
    return city


def fingerprint(doc: dict) -> str:
    return hashlib.sha256(json.dumps([doc["version"], doc["blocks"]], ensure_ascii=False).encode()).hexdigest()


def as_search_result(doc: dict) -> dict:
    """Citations point at whole lines of the document, so the quote is always literal."""
    return {"type": "search_result", "source": f"{doc['id']}@v{doc['version']}", "title": doc["title"],
            "content": [{"type": "text", "text": line} for line in doc["blocks"]], "citations": {"enabled": True}}


def base_request(**extra) -> dict:
    # Low effort in every arm: the comparison is about preparation, not about how much the model thinks.
    return {"model": MODEL, "max_tokens": 4000, "system": RULES, "output_config": {"effort": "low"}, **extra}


# ---------------------------------------------------------------- the arms

def documents_block(city: list[dict], cached: bool) -> list[dict]:
    blocks = [as_search_result(d) for d in city]
    if cached:
        # The mark goes on a closing line, not on the last document: documents added later must not alter the prepared part.
        blocks.append({"type": "text", "text": "End of the prepared documents.", "cache_control": {"type": "ephemeral"}})
    return blocks


class Prepared:
    """Reads the documents before anyone asks, and remembers the fingerprint of what it read."""

    def __init__(self, claude, city: list[dict]):
        self.claude, self.blocks = claude, documents_block(city, cached=True)
        self.read = {d["id"]: fingerprint(d) for d in city}

    def prepare(self, rep: int = 0) -> dict:
        return self.claude.call({**base_request(messages=[{"role": "user", "content": self.blocks}]), "max_tokens": 0}, rep)

    def ask(self, question: str, city_now: list[dict], whole=False, check=True, rep=0) -> dict:
        # What changed since it was read goes after the prepared part: the preparation stays valid and the new text wins.
        fresh = [as_search_result(d) for d in city_now if check and self.read.get(d["id"]) != fingerprint(d)]
        request = base_request(messages=[{"role": "user", "content": [*self.blocks, *fresh, {"type": "text", "text": question}]}])
        if whole:
            request["stream"] = False
        return finish(self.claude.call(request, rep), city_now, [f["source"] for f in fresh])


def ask_uncached(claude, question, city, whole=False, rep=0) -> dict:
    request = base_request(messages=[{"role": "user", "content": [*documents_block(city, cached=False), {"type": "text", "text": question}]}])
    if whole:
        request["stream"] = False
    return finish(claude.call(request, rep), city)


def reading_tool(city: list[dict]) -> dict:
    return {"name": "read_documents", "description": "Returns the full text of the city documents with these ids. Read every document that may matter, in one call.",
            "strict": True, "input_schema": {"type": "object", "additionalProperties": False, "required": ["ids"],
                                             "properties": {"ids": {"type": "array", "items": {"type": "string", "enum": [d["id"] for d in city]}}}}}


def ask_cold(claude, question, city, whole=False, rep=0, split=False) -> dict:
    """The usual design: a list of titles and a tool. The first call only decides what to read.

    split=False  the answer is written in the same conversation, with the tool still available. We measured that the
                 text then arrives all at once at the end, so showing it in parts gains nothing.
    split=True   the documents chosen go into a new request without tools, and the text does arrive in parts.
    """
    by_id = {d["id"]: d for d in city}
    listing = "\n".join(f"{d['id']} {d['title']}" for d in city)
    request = base_request(messages=[{"role": "user", "content": question}], tools=[reading_tool(city)])
    request["system"] = f"{RULES}\n\nDocuments available (read them with read_documents before answering):\n{listing}"
    if whole:
        request["stream"] = False
    parts, waited = [], 0.0
    for _ in range(4):
        response = claude.call(request, rep)
        parts.append(response)
        if response["stop_reason"] != "tool_use":
            break
        waited += response["total_s"]
        calls = [b for b in response["content"] if b["type"] == "tool_use"]
        if split:
            chosen = [by_id[i] for i in dict.fromkeys(i for b in calls for i in b["input"]["ids"])]
            request = base_request(messages=[{"role": "user", "content": [*documents_block(chosen, cached=False), {"type": "text", "text": question}]}])
            continue
        results = [{"type": "tool_result", "tool_use_id": b["id"], "content": [as_search_result(by_id[i]) for i in dict.fromkeys(b["input"]["ids"])]} for b in calls]
        request = {**request, "messages": [*request["messages"], {"role": "assistant", "content": response["content"]}, {"role": "user", "content": results}]}
    last = dict(parts[-1])
    # Seconds are counted from the question, so the reading rounds are part of the wait.
    last["total_s"] = round(waited + last["total_s"], 3)
    last["first_text_s"] = None if last["first_text_s"] is None else round(waited + last["first_text_s"], 3)
    last["chunks"] = [[round(waited + t, 3), text] for t, text in last["chunks"]]
    last["usage"] = {k: sum(p["usage"][k] for p in parts) for k in last["usage"]}
    return {**finish(last, city), "rounds": len(parts)}


# ---------------------------------------------------------------- frequent questions, no AI

def normal(text: str) -> str:
    return re.sub(r"[\W_]+", "", unicodedata.normalize("NFKC", text).lower())


def ask_faq(question: str, city: list[dict], approved_on: list[dict]) -> dict | None:
    """Exact approved wording only. If the document changed after a person approved the answer, it steps aside."""
    start = time.perf_counter()
    now, then = ({d["id"]: d for d in c} for c in (city, approved_on))
    for item in json.loads((ROOT / "data/faq.json").read_text(encoding="utf-8")):
        if normal(question) not in map(normal, item["asked_as"]):
            continue
        if fingerprint(now[item["doc"]]) != fingerprint(then[item["doc"]]):
            return None
        lang = "ja" if re.search(r"[\u3040-\u30ff\u4e00-\u9fff]", question) else "es" if "¿" in question else "en"
        doc = now[item["doc"]]
        seconds = round(time.perf_counter() - start, 6)
        return {"text": item["answer"][lang], "status": "cited", "first_s": seconds, "total_s": seconds, "chunks": [[seconds, item["answer"][lang]]],
                "citations": [{"source": f"{doc['id']}@v{doc['version']}", "title": doc["title"], "quote": doc["blocks"][item["block"]]}], "usd": 0.0}
    return None


# ---------------------------------------------------------------- what every answer must carry

def finish(response: dict, city: list[dict], fresh: list[str] | None = None) -> dict:
    """Checks each citation against the current documents. An answer without a valid one is marked, never hidden."""
    from .claude import cost
    lines = {f"{d['id']}@v{d['version']}": "".join(d["blocks"]) for d in city}
    text, good, bad = "", [], []
    for block in response["content"]:
        if block["type"] != "text":
            continue
        text += block["text"]
        for c in block.get("citations") or []:
            item = {"source": c["source"], "title": c.get("title"), "quote": c["cited_text"]}
            target = good if c["cited_text"] and c["cited_text"] in lines.get(c["source"], "") else bad
            if item not in target:
                target.append(item)
    not_found = text.strip().startswith(tuple(NOT_FOUND.values()))
    status = "incomplete" if response["stop_reason"] != "end_turn" else "not_found" if not_found else "outdated" if bad else "cited" if good else "uncited"
    return {"text": text.strip(), "status": status, "citations": good, "bad_citations": bad, "fresh": fresh or [],
            "first_s": response["first_text_s"], "total_s": response["total_s"], "chunks": response["chunks"],
            "usage": response["usage"], "usd": round(cost(response["usage"]), 6)}
