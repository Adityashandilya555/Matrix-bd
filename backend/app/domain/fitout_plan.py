"""The rules of a vendor fit-out: its template, dates, daily report and payment
limits. Pure functions, no I/O.

The screens work out what they show with the same rules in
frontend/src/modules/project/fitout/plan.js and template.js. Both sides are held
to tests/fixtures/fitout_plan.json; change them together.

A template is {stages: [{id, name, limit, planned, tasks: [{id, name, boq,
days: {non_mall, mall}, weight?}]}], checklist, fields}. A report is {on, tasks:
[{id, pct, extra?, comment}]}. Dates are ``date`` objects.
"""
from __future__ import annotations

import json
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any, Iterable, Optional

# The Projects Tracker sheet, the same as DEFAULTS in template.js.
SHEET: dict = json.loads(Path(__file__).with_name("fitout_template.json").read_text(encoding="utf-8"))
SITE_TYPES = ("non_mall", "mall")
FIELD_TYPES = ("number", "text", "long", "tick")
ANSWER_LENGTH = {"text": 500, "long": 1000}
MOST_EXTRA_DAYS = 180


class RuleError(ValueError):
    """What was asked breaks a rule. The message is for the person who asked."""


# ── Words ────────────────────────────────────────────────────────────────────

def plural(n: int, word: str, many: Optional[str] = None) -> str:
    """'1 day', '3 days'."""
    return f"{n} {word if n == 1 else many or word + 's'}"


def rupees(amount: Any) -> str:
    """₹12,34,567: whole rupees, grouped the Indian way."""
    digits = str(int(Decimal(amount) + Decimal("0.5")))
    head, tail = digits[:-3], digits[-3:]
    pairs = [head[max(0, i - 2):i] for i in range(len(head), 0, -2)][::-1]
    return "₹" + ",".join([*pairs, tail])


def short_rupees(amount: Any) -> str:
    """₹7.75 L, ₹1.08 Cr: three figures, enough to compare amounts."""
    n = float(amount)
    unit, name = (1e7, "Cr") if n >= 1e7 else (1e5, "L")
    return f"₹{float(f'{n / unit:.3g}'):g} {name}"


def day(d: date, year: bool = False) -> str:
    """'30 Dec' or '30 Dec 2026'."""
    return f"{d.day} {d:%b %Y}" if year else f"{d.day} {d:%b}"


def late_text(days: int) -> str:
    """'3 days late', '2 days ahead' or 'on time'."""
    return f"{plural(days, 'day')} late" if days > 0 else f"{plural(-days, 'day')} ahead" if days < 0 else "on time"


def names(items: Iterable[str]) -> list[str]:
    """Each name once, in the order given."""
    return list(dict.fromkeys(items))


# ── Template ─────────────────────────────────────────────────────────────────

def numbered(body: dict) -> dict:
    """The template with its stages, activities and checklist items numbered by
    their place. Everything on a site refers to these numbers within its own version."""
    place = {s["id"]: i for i, s in enumerate(body["stages"], 1)}
    items = 0
    checklist = []
    for group in body["checklist"]:
        rows = []
        for x in group["items"]:
            items += 1
            rows.append({**x, "id": items, "stage": place.get(x.get("stage"))})
        checklist.append({**group, "items": rows})
    return {
        "stages": [{**s, "id": i, "tasks": [{**t, "id": f"{i}.{j}"} for j, t in enumerate(s["tasks"], 1)]}
                   for i, s in enumerate(body["stages"], 1)],
        "checklist": checklist, "fields": body["fields"],
    }


def _stage_problems(at: str, s: dict) -> list[str]:
    out = []
    if not s["name"].strip():
        out.append(f"{at} needs a name.")
    if not 1 <= s["limit"] <= 100:
        out.append(f"{at} needs a progress limit from 1 to 100%.")
    if not 0 <= s["planned"] <= 100:
        out.append(f"{at} needs a planned payment from 0 to 100%.")
    if not s["tasks"]:
        return [*out, f"{at} needs at least one activity."]
    if any(not t["name"].strip() for t in s["tasks"]):
        out.append(f"{at} has an activity without a name.")
    if any(d is not None and not 1 <= d <= 365 for t in s["tasks"] for d in t["days"].values()):
        out.append(f"{at} has days that are not a whole number from 1 to 365.")
    if any(not 1 <= (t.get("weight") or 1) <= 100 for t in s["tasks"]):
        out.append(f"{at} has a weight that is not a whole number from 1 to 100.")
    if any(s["tasks"][0]["days"].get(k) is None for k in SITE_TYPES):
        out.append(f"{at}’s first activity needs days for both site types.")
    return out


def template_problems(body: dict) -> list[str]:
    """What stops a template from being saved."""
    stages = body["stages"]
    if not stages:
        return ["Add at least one stage."]
    limits, planned = sum(s["limit"] for s in stages), sum(s["planned"] for s in stages)
    out = []
    if limits != 100:
        out.append(f"Progress limits total {limits}%. They must total 100%.")
    if planned > 100:
        out.append(f"Planned payments total {planned}%. They cannot pass 100%.")
    for i, s in enumerate(stages, 1):
        out += _stage_problems(f"Stage {i}", s)
    if stages[-1]["tasks"] and any(stages[-1]["tasks"][-1]["days"].get(k) is None for k in SITE_TYPES):
        out.append("The last activity is the launch, so it needs its own days.")
    if any(not g["title"].strip() for g in body["checklist"]):
        out.append("A checklist section has no title.")
    if any(not x["label"].strip() for g in body["checklist"] for x in g["items"]):
        out.append("A checklist item is empty.")
    if any(not f["label"].strip() for f in body["fields"]):
        out.append("A daily report field has no label.")
    if len({f["id"] for f in body["fields"]}) < len(body["fields"]):
        out.append("Two daily report fields have the same id.")
    return out


# ── Dates ────────────────────────────────────────────────────────────────────

def work_of(reports: Iterable[dict]) -> dict[str, dict]:
    """What the reports say about each activity: {id: {pct, done_on, delay}}. It
    is finished on the day of the first report that says 100%; days asked for
    after that do not count."""
    work: dict[str, dict] = {}
    for r in sorted(reports, key=lambda r: r["on"]):
        for t in r["tasks"]:
            w = work.setdefault(t["id"], {"pct": 0, "done_on": None, "delay": 0})
            if w["done_on"]:
                continue
            w["pct"] = t["pct"]
            if t["pct"] >= 100:
                w["done_on"] = r["on"]
            else:
                w["delay"] += t.get("extra") or 0
    return work


def schedule(template: dict, site_type: str, start: date, work: Optional[dict] = None) -> dict:
    """Every date of a site, counted from its initiation date: {tasks, handover,
    launch, late}. An activity without days runs on the dates of the timed one
    above it. It lasts its baseline days plus the days added, or until the day it
    was finished; what follows moves to match. The baseline never moves, and
    ``late`` is how many days the launch is past it (negative is ahead)."""
    base = base_to = base_from = to = frm = 0
    tasks = []
    for s in template["stages"]:
        for t in s["tasks"]:
            own = t["days"].get(site_type)
            if own:
                base, base_from, base_to, frm = own, base_to + 1, base_to + own, to + 1
            w = (work or {}).get(t["id"]) or {"pct": 0, "done_on": None, "delay": 0}
            done = (w["done_on"] - start).days + 1 if w["done_on"] else None
            last = done or frm + base + w["delay"] - 1
            to = max(to, last)
            tasks.append({"id": t["id"], "name": t["name"], "stage": s["id"], "pct": 100 if done else w["pct"], "done_on": w["done_on"],
                          "start": start + timedelta(days=(min(frm, done) if done else frm) - 1), "end": start + timedelta(days=last - 1),
                          "base_start": start + timedelta(days=base_from - 1), "base_end": start + timedelta(days=base_to - 1)})
    launch, planned = tasks[-1]["start"], tasks[-1]["base_start"]
    return {"tasks": tasks, "launch": launch, "handover": launch - timedelta(days=1), "late": (launch - planned).days}


def forecast(template: dict, site_type: str, start: date, work: dict, today: date) -> dict:
    """The dates if overdue work finishes today, so a delay keeps growing until
    someone reports on it. ``overdue`` is that work, as the reports leave it."""
    now = dict(work)
    plan = schedule(template, site_type, start, now)
    overdue = [t for t in plan["tasks"] if not t["done_on"] and t["end"] < today]
    # One at a time: what follows overdue work is not overdue itself.
    while late := next((t for t in plan["tasks"] if not t["done_on"] and t["end"] < today), None):
        now[late["id"]] = {**now.get(late["id"], {"pct": 0, "delay": 0}), "done_on": today}
        plan = schedule(template, site_type, start, now)
    return {**plan, "overdue": overdue}


def finished(plan: dict, stage: int) -> bool:
    """Whether every activity of a stage is at 100%."""
    return all(t["done_on"] for t in plan["tasks"] if t["stage"] == stage)


# ── Daily report ─────────────────────────────────────────────────────────────

def _checked_row(t: dict, row: dict, on: date, later: list[dict]) -> tuple[dict, int, bool]:
    """One activity of a report as it is kept, the fewest extra days that reach
    past the day, and whether extra days were asked for."""
    least = (on - t["end"]).days + 1
    settled = any(x["id"] == t["id"] and (x["pct"] == 100 or x.get("extra")) for r in later for x in r["tasks"])
    ask = row["pct"] < 100 and least > 0 and not settled
    comment = (row.get("comment") or "").strip()
    if ask and not least <= (row.get("extra") or 0) <= max(MOST_EXTRA_DAYS, least):
        raise RuleError(f"{t['name']} is due and not finished. Say how many more days it needs, {least} or more.")
    if not comment and (ask or (row["pct"] == 100 and least > 1)):
        raise RuleError(f"Say why {t['name']} {'needs more days' if ask else 'took longer'}.")
    return {"id": t["id"], "pct": row["pct"], **({"extra": row["extra"]} if ask else {}), "comment": comment}, least, ask


def check_report(site: dict, reports: list[dict], on: date, rows: list[dict]) -> dict:
    """A report for the day ``on``, checked against the dates as they stood that
    day. ``site`` has template, site_type and start; ``reports`` are the ones for
    other days. Raises RuleError, or returns {tasks, plan, slow}: what to keep,
    the dates with it counted, and the activities that ran over with what to say.

    Follows ``check`` in DailyReport.jsx row by row: work due and not finished runs
    past the day, so what comes after it has not started and may be left out."""
    before, later = [r for r in reports if r["on"] < on], [r for r in reports if r["on"] > on]

    def plan(tasks: list[dict], others: list[dict]) -> dict:
        return schedule(site["template"], site["site_type"], site["start"], work_of([*others, {"on": on, "tasks": tasks}]))

    sent = {r["id"]: r for r in rows}
    tasks: list[dict] = []
    as_seen: list[dict] = []
    slow = []
    for was in [t for t in plan([], before)["tasks"] if not t["done_on"]]:
        t = next(x for x in plan(as_seen, before)["tasks"] if x["id"] == was["id"])
        row = sent.pop(t["id"], None)
        if row is None:
            if t["start"] <= on:
                raise RuleError(f"Say how much of {t['name']} is done.")
            continue
        task, least, ask = _checked_row(t, row, on, later)
        tasks.append(task)
        as_seen.append({**task, "extra": max(task.get("extra") or 0, least)} if task["pct"] < 100 and least > 0 else task)
        if ask or (task["pct"] == 100 and least > 1):
            what = f"needs {plural(task['extra'], 'more day')}" if ask else f"finished {plural(least - 1, 'day')} late"
            slow.append({"stage": t["stage"], "text": f"{t['id']} {t['name']} {what}: {task['comment'].rstrip('.!?')}."})
    if sent:
        raise RuleError("The report has an activity that was already finished, or is not part of this site.")
    return {"tasks": tasks, "plan": plan(tasks, [*before, *later]), "slow": slow}


def check_answers(fields: list[dict], given: dict) -> dict:
    """The answers to the template's own questions, tidied. Raises RuleError."""
    out: dict[str, Any] = {}
    for f in fields:
        value = given.get(f["id"])
        if f["type"] == "tick":
            out[f["id"]] = value is True
            continue
        text = str(value).strip() if value is not None else ""
        if not text:
            if f.get("required"):
                raise RuleError(f"Fill in “{f['label']}”.")
            continue
        if f["type"] == "number":
            if not (text.isascii() and text.isdigit() and len(text) <= 9):
                raise RuleError(f"“{f['label']}” must be a whole number.")
            out[f["id"]] = int(text)
        else:
            out[f["id"]] = text[:ANSWER_LENGTH[f["type"]]]
    return out


# ── Payments ─────────────────────────────────────────────────────────────────

def held_share(template: dict) -> int:
    """The share of the budget, in %, no stage may use: what the planned payments
    leave over. It is paid once every stage is approved."""
    return max(0, 100 - sum(s["planned"] for s in template["stages"]))


def over_limit(amount: Decimal, budget: Decimal, limit: int) -> Decimal:
    """How far a payment is over its share of the budget; 0 when it is not.
    Decimal all the way, so one paisa over counts and exactly the limit does not."""
    return max(Decimal(0), amount - budget * limit / 100)


def most_for(template: dict, budget: Decimal, stage: int, others: Iterable[Decimal]) -> Decimal:
    """The most a payment may still ask for. ``stage`` 0 is the amount held back;
    ``others`` are the amounts asked or paid on the other stages. Stages may pass
    their own limit with a reason, but together never touch what is held back."""
    held = held_share(template)
    return budget * held / 100 if stage == 0 else budget * (100 - held) / 100 - sum(others, Decimal(0))
