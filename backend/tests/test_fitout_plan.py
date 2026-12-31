"""The fit-out rules (app/domain/fitout_plan.py), held to what the screens show:
tests/fixtures/fitout_plan.json is written by the frontend's server.test.js."""
from __future__ import annotations

import copy
import json
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

import pytest

from app.domain import fitout_plan as rules

CASES = json.loads((Path(__file__).parent / "fixtures/fitout_plan.json").read_text(encoding="utf-8"))
D = date.fromisoformat


def _site(case):
    return {"template": case["template"] or rules.SHEET, "site_type": case["siteType"], "start": D(case["start"])}


@pytest.mark.parametrize("case", CASES["sites"], ids=["non_mall", "mall", "small"])
def test_every_report_is_accepted_and_moves_the_dates_as_on_screen(case):
    site, reports = _site(case), []
    assert len(case["saves"]) > 8 and any(s["slow"] for s in case["saves"])
    for save in case["saves"]:
        on = D(save["on"])
        others = [r for r in reports if r["on"] != on]
        got = rules.check_report(site, others, on, save["tasks"])
        assert got["tasks"] == save["tasks"], on
        assert [x["text"].split()[0] for x in got["slow"]] == save["slow"], on
        plan = got["plan"]
        assert (plan["launch"], plan["handover"], plan["late"]) == (D(save["launch"]), D(save["handover"]), save["late"]), on
        reports = [*others, {"on": on, "tasks": got["tasks"]}]


@pytest.mark.parametrize("case", CASES["sites"], ids=["non_mall", "mall", "small"])
def test_overdue_work_keeps_a_site_late_until_it_is_reported(case):
    ahead = case["ahead"]
    reports = [{"on": D(s["on"]), "tasks": s["tasks"]} for s in case["saves"][:ahead["reports"]]]
    plan = rules.forecast(*_site(case).values(), rules.work_of(reports), D(ahead["today"]))
    assert (plan["launch"], plan["late"], [t["id"] for t in plan["overdue"]]) == (D(ahead["launch"]), ahead["late"], ahead["overdue"])
    assert plan["late"] > 0


@pytest.mark.parametrize("p", CASES["payments"])
def test_a_payment_is_over_its_limit_by_the_first_paisa(p):
    assert (rules.over_limit(Decimal(str(p["amount"])), Decimal(str(p["budget"])), p["limit"]) > 0) is p["over"]


def test_the_stages_together_never_touch_what_is_held_back():
    budget = Decimal("2840000")
    assert rules.held_share(rules.SHEET) == 10
    assert rules.most_for(rules.SHEET, budget, 1, []) == Decimal("2556000")
    assert rules.most_for(rules.SHEET, budget, 1, [Decimal("2556000")]) == 0
    assert rules.most_for(rules.SHEET, budget, 0, [Decimal("2556000")]) == Decimal("284000")


START = D("2026-12-01")
SITE = {"template": rules.SHEET, "site_type": "non_mall", "start": START}   # 1.1 is due on day 1, 1.2 on day 4


@pytest.mark.parametrize(("day", "rows", "why"), [
    (1, [], "Say how much of Site mobilisation"),
    (1, [{"id": "1.1", "pct": 50}], "Say how many more days it needs, 1 or more"),
    (1, [{"id": "1.1", "pct": 50, "extra": 0, "comment": "Rain"}], "Say how many more days"),
    (1, [{"id": "1.1", "pct": 50, "extra": 181, "comment": "Rain"}], "Say how many more days"),
    (1, [{"id": "1.1", "pct": 50, "extra": 1, "comment": " "}], "Say why Site mobilisation"),
    (3, [{"id": "1.1", "pct": 100}, {"id": "1.2", "pct": 0}], "Say why Site mobilisation, setup and protection took longer"),
    (1, [{"id": "1.1", "pct": 100}, {"id": "9.9", "pct": 0}], "not part of this site"),
])
def test_a_report_that_leaves_something_out_is_refused(day, rows, why):
    with pytest.raises(rules.RuleError, match=why):
        rules.check_report(SITE, [], START + timedelta(days=day - 1), rows)


def test_finished_work_cannot_be_reported_again():
    before = [{"on": START, "tasks": [{"id": "1.1", "pct": 100}]}]
    with pytest.raises(rules.RuleError, match="already finished"):
        rules.check_report(SITE, before, START + timedelta(days=1), [{"id": "1.1", "pct": 40}, {"id": "1.2", "pct": 10}])


def test_answers_are_tidied_and_required_ones_asked_for():
    fields = rules.SHEET["fields"]
    assert rules.check_answers(fields, {"people": " 12 ", "blocker": "", "ppe": True, "other": "x"}) == {"people": 12, "supervisor": False, "ppe": True}
    for people in (None, "", "-3", "1.5", "many", "٣"):
        with pytest.raises(rules.RuleError):
            rules.check_answers(fields, {"people": people})


def test_the_sheet_can_be_saved_and_a_broken_template_cannot():
    sheet = rules.numbered(rules.SHEET)
    assert rules.template_problems(sheet) == [] and rules.numbered(sheet) == sheet and sheet["stages"] == rules.SHEET["stages"]

    def broken(change):
        body = copy.deepcopy(rules.SHEET)
        change(body)
        return rules.template_problems(body)

    assert broken(lambda t: t["stages"][0].update(limit=4)) == ["Progress limits total 99%. They must total 100%."]
    assert broken(lambda t: t["stages"][1]["tasks"][0]["days"].update(mall=None)) == ["Stage 2’s first activity needs days for both site types."]
    assert broken(lambda t: t["stages"][4]["tasks"][-1]["days"].update(mall=None)) == ["The last activity is the launch, so it needs its own days."]
    assert broken(lambda t: t["stages"][0]["tasks"][0].update(weight=0)) == ["Stage 1 has a weight that is not a whole number from 1 to 100."]
    assert broken(lambda t: t["stages"][3].update(tasks=[])) == ["Stage 4 needs at least one activity."]
    assert broken(lambda t: t.update(stages=[])) == ["Add at least one stage."]
    assert broken(lambda t: t["fields"].append(dict(t["fields"][0]))) == ["Two daily report fields have the same id."]


def test_amounts_and_dates_read_as_on_screen():
    assert [rules.rupees(n) for n in (0, 999, 1000, 930000, Decimal("12345678.50"))] == ["₹0", "₹999", "₹1,000", "₹9,30,000", "₹1,23,45,679"]
    assert [rules.short_rupees(n) for n in (775000, 10800000, 2060000, 4730)] == ["₹7.75 L", "₹1.08 Cr", "₹20.6 L", "₹0.0473 L"]
    assert (rules.day(date(2026, 12, 5)), rules.day(date(2026, 12, 5), year=True), rules.late_text(1), rules.late_text(-2)) == ("5 Dec", "5 Dec 2026", "1 day late", "2 days ahead")
