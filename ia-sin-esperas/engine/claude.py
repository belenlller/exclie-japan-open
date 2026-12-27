"""One door to Claude: every call is recorded, and by default it is replayed from the recording (no key, no network).

Replay looks a call up by the SHA-256 of the exact request, so a recording can never be shown for a different question.
Times are stored as they were measured; replaying does not measure anything.
"""
import hashlib
import json
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODEL = "claude-opus-5-6"
USD_PER_MILLION = {"input_tokens": 4.0, "cache_creation_input_tokens": 5.0, "cache_read_input_tokens": 0.2, "output_tokens": 20.0}


class BudgetReached(RuntimeError):
    pass


class NoRecording(RuntimeError):
    pass


def request_key(request: dict) -> str:
    return hashlib.sha256(json.dumps(request, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:20]


def cost(usage: dict) -> float:
    return sum((usage.get(k) or 0) * usd for k, usd in USD_PER_MILLION.items()) / 1e6


class Claude:
    """live=False replays `folder`. live=True calls the API, writes to `folder` and stops at `budget` dollars."""

    def __init__(self, folder: Path, live: bool = False, budget: float = 1.0):
        self.folder, self.live, self.budget = Path(folder), live, budget
        self.lock = threading.Lock()
        self.ledger = self.folder / "spend.json"
        self.client = None
        if live:
            import anthropic  # only needed with your own key
            self.folder.mkdir(parents=True, exist_ok=True)
            # No automatic retries: a hidden retry would be counted as waiting time.
            self.client = anthropic.Anthropic(max_retries=0, timeout=180.0)

    def spent(self) -> float:
        return json.loads(self.ledger.read_text())["usd"] if self.ledger.exists() else 0.0

    def _path(self, request: dict, rep: int) -> Path:
        return self.folder / f"{request_key(request)}-{rep}.json"

    def call(self, request: dict, rep: int = 0) -> dict:
        """Returns {content, stop_reason, usage, first_text_s, total_s, chunks:[[seconds, text], ...]}."""
        path = self._path(request, rep)
        if path.exists():  # also in live mode: a finished call is never paid twice
            return json.loads(path.read_text(encoding="utf-8"))["response"]
        if not self.live:
            raise NoRecording(f"no recording for this request ({path.name}); run with --live and your own key")
        with self.lock:
            if self.spent() >= self.budget:
                raise BudgetReached(f"stopped at {self.spent():.2f} USD of {self.budget:.2f}")
        response = self._call_live(request)
        with self.lock:
            self.ledger.write_text(json.dumps({"usd": round(self.spent() + cost(response["usage"]), 6)}))
        path.write_text(json.dumps({"request": request, "response": response}, ensure_ascii=False, indent=1), encoding="utf-8")
        return response

    def _call_live(self, request: dict) -> dict:
        start, chunks = time.perf_counter(), []
        if request.get("max_tokens") == 0 or request.get("stream") is False:  # preparation, or "whole answer at once"
            message = self.client.messages.create(**{k: v for k, v in request.items() if k != "stream"})
        else:
            with self.client.messages.stream(**{k: v for k, v in request.items() if k != "stream"}) as stream:
                for text in stream.text_stream:
                    chunks.append([round(time.perf_counter() - start, 3), text])
                message = stream.get_final_message()
        total = round(time.perf_counter() - start, 3)
        first = next((t for t, text in chunks if text.strip()), None)
        data = message.model_dump(mode="json", exclude_none=True)
        return {"model": data["model"], "content": data["content"], "stop_reason": data["stop_reason"],
                "usage": {k: data["usage"].get(k) or 0 for k in USD_PER_MILLION},
                "first_text_s": first, "total_s": total, "chunks": chunks}
