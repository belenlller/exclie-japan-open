"""A transfer is cancelled halfway: what happens to everything that was already requested. The rule is in rules/transfer_cancelled.toml."""
import tomllib
from pathlib import Path

from . import switch
from .convert import RULES
from .cut import tick
from .target import Target


class Refused(Exception):
    pass


def decide(task: dict, rules: dict) -> dict:
    """The task as it must be after the cancellation. It touches nothing: it can be read and tested on its own."""
    try:
        action = rules[task["born"]][task["state"]]
    except KeyError:
        raise Refused(f"no rule for a task '{task['born']}' in state '{task['state']}'") from None
    if action == "cancel":
        return task | {"state": "cancelled"}
    if action == "send_back":
        return task | {"ward": task["home_ward"]}
    if action == "ask_person":
        return task | {"review": "transfer_cancelled"}
    if action == "keep":
        return task
    raise Refused(f"unknown action '{action}'")


def cancel_transfer(target: Target, transfer: str, folder: Path, rules_path: Path = RULES / "transfer_cancelled.toml") -> list[dict]:
    """All its tasks or none. Repeating it changes nothing. Only the system in charge may cancel."""
    if switch.active(folder) != "new":
        raise Refused("the old system is still in charge: cancel it there and load again")
    rules = tomllib.loads(Path(rules_path).read_text())
    found = target.execute("SELECT state FROM transfers WHERE id = ?", (transfer,))
    if not found:
        raise Refused("no such transfer")
    if found[0][0] == "arrived":
        raise Refused("the patient already arrived: going back is a new transfer, not a cancellation")
    before = [t for t in target.all("tasks").values() if t["transfer_id"] == transfer]
    if found[0][0] == "cancelled":
        return before
    try:
        after = [decide(t, rules) for t in before]
        for task in after:
            target.execute("UPDATE tasks SET state = ?, ward = ?, review = ? WHERE id = ?", (task["state"], task["ward"], task["review"], task["id"]))
            tick()
        target.execute("UPDATE transfers SET state = 'cancelled' WHERE id = ?", (transfer,))
        tick()
        target.commit()
    except BaseException:
        target.rollback()
        raise
    return after
