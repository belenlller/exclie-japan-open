"""Plays the part of the hospital systems: sends HL7 over MLLP and drops the CSV files in the inbox."""
import os
import re
import socket
import threading
import time

from nodes.common import HOST

START, END = b"\x0b", b"\x1c\r"


def split(raw):
    return [m for m in re.split(rb"(?:^|(?<=\n))(?=MSH)", raw) if m.strip()]


def send(messages, port, pace=0.0):
    """One connection, one message at a time, waiting for each acknowledgement. → how many of each answer"""
    answers = {}
    with socket.create_connection((HOST, port), timeout=20) as s:
        for m in messages:
            s.sendall(START + m.strip(b"\n") + END)
            reply = b""
            while not reply.endswith(END):
                part = s.recv(4096)
                if not part:
                    raise ConnectionError("the receiver closed the connection")
                reply += part
            code = re.search(rb"MSA\|(\w\w)", reply).group(1).decode()
            answers[code] = answers.get(code, 0) + 1
            time.sleep(pace)
    return answers


def drop(run, system, source, name):
    """Written somewhere else first: the receiver never sees half a file."""
    folder = run / "inbox" / system
    folder.mkdir(parents=True, exist_ok=True)
    partial = folder / f"{name}.part"
    partial.write_bytes(source.read_bytes())
    os.replace(partial, folder / name)


def everything(run, port, pace=0.0):
    """The two hospitals talk at the same time, as they would."""
    source, answers, errors = run / "source", {}, []

    def hospital(letter):
        try:
            answers[letter] = send(split((source / f"{letter}.hl7").read_bytes()), port, pace)
        except Exception as e:  # noqa: BLE001 - reported by the caller, a thread has nobody to raise to
            errors.append(f"hospital {letter}: {e}")

    threads = [threading.Thread(target=hospital, args=(x,)) for x in "ab"]
    for t in threads:
        t.start()
    drop(run, "registry-c", source / "c.csv", "2025-01.csv")
    for t in threads:
        t.join()
    drop(run, "registry-c", source / "c-sent-again.csv", "2025-02.csv")
    if errors:
        raise RuntimeError("; ".join(errors))
    return answers
