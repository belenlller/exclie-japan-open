"""Cut the power on purpose. Every step of the load calls tick(); CUT_AT=n kills the process at the n-th one.

SIGKILL cannot be caught: no cleanup code runs, exactly like pulling the plug on the loader.
"""
import os
import signal

_count = 0
_cut_at = int(os.environ.get("CUT_AT", "0"))


def tick() -> None:
    global _count
    _count += 1
    if _count == _cut_at:
        os.kill(os.getpid(), signal.SIGKILL)


def count() -> int:
    return _count
