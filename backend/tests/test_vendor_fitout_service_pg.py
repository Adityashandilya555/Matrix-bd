"""A fit-out on the template against a real Postgres (schema.sql loaded): who may
take each step and in which order, what a payment may be, daily updates that move
the dates, and that the POs from before the template stay as they were.

Skipped unless MATRIX_TEST_PG_URL is set; tests/test_nso_capture_pg.py has the
setup. Never point it at a shared or production database.
"""
from __future__ import annotations

import asyncio
import copy
import json
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
from fastapi import HTTPException
from sqlalchemy import text

from app.domain import fitout_plan as rules
from app.main import _parse_sql_statements
from app.services import vendor_fitout_service as fitout
from app.services import vendor_project_service as projects
from app.services import vendor_service
from tests.test_vendor_allocation_pg import _actor, _person
from tests.test_vendor_fitout_v2_pg import PG_URL, _world, engine, maker  # noqa: F401 (fixtures)

pytestmark = pytest.mark.skipif(not PG_URL, reason="MATRIX_TEST_PG_URL not set")
MIGRATION = Path(__file__).resolve().parents[1] / "database/migrations/20261231_vendor_fitout_v3.sql"
BUDGET = 2_840_000                    # 5% of it, the limit of stage 1, is 1,42,000
TODAY = datetime.now(ZoneInfo("Asia/Kolkata")).date()


async def _refused(call, code, says=""):
    with pytest.raises(HTTPException) as e:
        await call
    assert e.value.status_code == code and says in e.value.detail, e.value.detail


class Fitout:
    """One site ready for a PO, the people around it, and every step as them."""

    def __init__(self, s, w, **people):
        self.s, self.w, self.site_id = s, w, w["sid"]
        self.__dict__.update(people)

    @classmethod
    async def ready(cls, s, w, *, budget=BUDGET, start=TODAY - timedelta(days=5)):
        tid = w["tid"]
        await s.execute(text("update sites set design_status = 'approved', design_approved_at = now(), ca_code = 'S-1' where id = :s"), {"s": w["sid"]})
        await s.execute(text("update project_reviews set initialization_date = :d where site_id = :s"), {"d": start, "s": w["sid"]})
        if budget:
            await s.execute(text("insert into site_budgets (tenant_id, site_id, phase, status, budget_total) values (:t, :s, 'gfc', 'approved', :b)"),
                            {"t": tid, "s": w["sid"], "b": budget})
        await s.execute(text("insert into vendors (tenant_id, name) values (:t, 'Acme')"), {"t": tid})
        me = cls(s, w, sup=_actor(w["sup"]["sub"], "supervisor"), kabir=_actor(await _person(s, tid, "executive"), "executive"),
                 meera=_actor(await _person(s, tid, "executive"), "executive"), admin=_actor(await _person(s, tid, "business_admin", module=None), "business_admin"))
        me.vendors = {v["name"]: v["id"] for v in (await me.all(me.sup))["vendors"]}
        return me

    async def all(self, user):
        return await fitout.overview(self.s, tenant_id=self.w["tid"], user=user)

    async def site(self):
        return next(x for x in (await self.all(self.sup))["sites"] if x["id"] == str(self.site_id))

    async def do(self, call, actor, /, **kw):
        """Take a step and commit it, as a request does: history is ordered by the time of the transaction."""
        site = (await getattr(fitout, call)(self.s, tenant_id=self.w["tid"], actor=actor, site_id=self.site_id, **kw))["site"]
        await self.s.commit()
        return site

    def po(self, **over):
        shreeji, acme = self.vendors["Shreeji"], self.vendors["Acme"]
        return {"number": "S-1/1", "template": 1, "site_type": "non_mall", "brand": "BTC", "executive_id": self.kabir["sub"],
                "vendor_ids": {1: shreeji, 2: acme, 3: shreeji, 4: shreeji, 5: shreeji}, **over}

    async def issue(self, actor=None, **over):
        return await self.do("issue_po", actor or self.sup, body=self.po(**over))

    async def report(self, day, tasks, actor=None, **answers):
        """Kabir's update for a day counted from the initiation date; tasks is {id: pct or (pct, extra, why)}."""
        start = (await self.site())["startDate"]
        rows = [{"id": k, "pct": v} if isinstance(v, int) else {"id": k, "pct": v[0], "extra": v[1], "comment": v[2]} for k, v in tasks.items()]
        return await self.do("save_report", actor or self.kabir, on=start + timedelta(days=day - 1), tasks=rows, answers={"people": 9, **answers})

    async def finish_stage_one(self):
        for day, tasks in ((1, {"1.1": 100}), (2, {"1.2": 40}), (3, {"1.2": 70}), (4, {"1.2": 100})):
            await self.report(day, tasks)


async def _completion(s, w):
    return (await s.execute(text("select expected_completion_date, expected_completion_status from project_reviews where site_id = :s"), {"s": w["sid"]})).one()


async def test_a_po_waits_for_the_supervisor_and_can_go_back(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w)
        site = await f.site()
        assert (site["po"], site["gfcOn"], site["startStatus"], site["budget"], site["siteType"]) == (None, TODAY, "approved", BUDGET, None)
        await _refused(f.issue(f.admin), 403)
        await _refused(f.issue(template=2), 409, "template was changed")
        await _refused(f.issue(vendor_ids={1: f.vendors["Acme"]}), 422, "every stage")
        await _refused(f.issue(vendor_ids={**f.po()["vendor_ids"], 3: str(uuid.uuid4())}), 422)
        await _refused(f.issue(executive_id=None), 422, "executive")
        await _refused(f.issue(executive_id=f.sup["sub"]), 422)                       # not an executive

        site = await f.issue(f.meera, executive_id=f.kabir["sub"])                    # an executive is always their own
        assert (site["po"]["status"], site["executiveId"], site["log"][0]["text"]) == ("pending", f.meera["sub"], "PO S-1/1 for Shreeji and Acme sent for approval")
        await _refused(f.issue(), 409, "already has a PO")
        await _refused(f.do("approve_po", f.meera), 403)
        await _refused(f.report(1, {"1.1": 100}, f.meera), 409, "not approved yet")
        await _refused(f.do("return_po", f.sup, reason="  "), 422)
        await f.do("tick", f.meera, item=1, done=True)
        site = await f.do("return_po", f.sup, reason="Use one vendor")
        assert (site["po"], site["sentBack"]["reason"], site["sentBack"]["on"], site["siteType"]) == (None, "Use one vendor", TODAY, "non_mall")
        assert (site["sentBack"]["deleted"], site["nextNumber"]) == (False, "S-1/2")
        assert await _completion(s, w) == (None, "pending")
        await _refused(f.do("tick", f.sup, item=1, done=True), 409, "no PO")

        await f.issue(f.meera)
        assert list((await f.site())["checks"]) == [1]                                # ticked before it went back
        await s.execute(text("update vendors set status = 'suspended' where id = :v"), {"v": uuid.UUID(f.vendors["Acme"])})
        await _refused(f.do("approve_po", f.sup), 409, "removed from the list")
        await _refused(f.do("set_vendor", f.sup, stages=[1], vendor_id=f.vendors["Acme"]), 422, "from the list")
        site = await f.do("set_vendor", f.sup, stages=[2], vendor_id=f.vendors["Shreeji"])
        assert site["log"][0]["text"] == "Vendor of stage 2 changed from Acme to Shreeji"
        site = await f.do("approve_po", f.sup)
        assert (site["po"]["status"], site["po"]["approvedOn"], site["sentBack"]) == ("active", TODAY, None)
        await _refused(f.do("approve_po", f.sup), 409, "already approved")
        await _refused(f.do("return_po", f.sup, reason="Too late"), 409)
        assert await _completion(s, w) == (w["start"] + timedelta(days=42), "approved")  # the handover: day 43 of 45
        site = await f.do("set_executive", f.sup, executive_id=f.kabir["sub"])
        assert site["executiveId"] == f.kabir["sub"]
        await _refused(f.do("set_executive", f.kabir, executive_id=f.kabir["sub"]), 403)
        await _refused(f.do("set_executive", f.sup, executive_id=await _person(s, w["tid"], "executive", module="legal")), 422)
        await s.rollback()


async def test_a_site_needs_its_gfc_and_initiation_date_first(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w)
        await s.execute(text("update project_reviews set initialization_status = 'proposed' where site_id = :s"), {"s": w["sid"]})
        await _refused(f.issue(), 409, "initiation date")
        await s.execute(text("update sites set design_status = 'gfc_pending', design_approved_at = null where id = :s"), {"s": w["sid"]})
        assert (await f.site())["gfcOn"] is None
        await _refused(f.issue(), 409, "GFC")
        await s.execute(text("update sites set design_status = 'in_progress' where id = :s"), {"s": w["sid"]})
        assert (await f.all(f.sup))["sites"] == []
        await _refused(f.issue(), 404)
        await s.rollback()


async def test_only_the_executive_of_the_site_reports_and_the_dates_follow(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w)
        await f.issue()
        for other in (f.meera, f.sup, f.admin):
            await _refused(f.report(1, {"1.1": 100}, other), 403, "allocated to this site")
        await _refused(f.report(0, {"1.1": 100}), 422, "initiation date on")
        await _refused(f.report(7, {"1.1": 100}), 422)                                # tomorrow
        await _refused(f.report(1, {}), 422, "Say how much")
        await _refused(f.report(1, {"1.1": 100}, people="a few"), 422, "whole number")

        site = await f.report(1, {"1.1": 100}, blocker="No power")
        assert (site["reports"][0]["answers"], site["notices"]) == ({"people": 9, "blocker": "No power", "supervisor": False, "ppe": False}, [])
        # Day 4: due and not finished, so two more days and why. The admin is told, and the project's date moves.
        await f.report(4, {"1.2": (60, 2, "The truck came late")})
        site = await f.site()
        assert [(n["title"], n["vendor"], n["stage"], n["text"]) for n in site["notices"]] == [
            ("The site is 2 days late", "Shreeji", 1, "1.2 Demolition and malba removal needs 2 more days: The truck came late. The site is 2 days late.")]
        assert site["log"][0]["text"].endswith(f"Handover moved to {rules.day(w['start'] + timedelta(days=44), year=True)}. The site is 2 days late.")
        assert await _completion(s, w) == (w["start"] + timedelta(days=44), "approved")

        # Read and closed, it stays closed while it says the same.
        close = {"notice_id": uuid.UUID(site["notices"][0]["id"])}
        await _refused(f.do("close_notice", f.sup, **close), 403)
        await f.do("close_notice", f.admin, **close)
        await _refused(f.do("close_notice", f.admin, **close), 409)
        assert (await f.report(4, {"1.2": (65, 2, "The truck came late")}))["notices"][0]["closedOn"] == TODAY
        assert (await f.report(4, {"1.2": (65, 1, "The truck came late")}))["notices"][0]["closedOn"] is None

        # A missed day filled in later: finished on day 3, so there was no delay after all.
        await f.report(3, {"1.2": 100})
        assert await _completion(s, w) == (w["start"] + timedelta(days=41), "approved")
        site = await f.report(4, {"2.1": 10})
        assert (site["notices"], [r["on"].day for r in site["reports"]]) == ([], [(w["start"] + timedelta(days=d)).day for d in (3, 2, 0)])
        await s.rollback()


async def test_a_stage_goes_to_the_supervisor_and_back(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w)
        await f.issue()
        await _refused(f.do("decide_stage", f.sup, stage=1, step="approve"), 409)       # not finished
        await f.finish_stage_one()
        await _refused(f.do("decide_stage", f.kabir, stage=1, step="approve"), 403)
        await _refused(f.do("decide_stage", f.kabir, stage=1, step="resend"), 409)
        await _refused(f.do("decide_stage", f.sup, stage=1, step="back"), 422)
        await f.do("decide_stage", f.sup, stage=1, step="back", reason="Malba is still there")
        await _refused(f.do("decide_stage", f.sup, stage=1, step="approve"), 409)       # with the executive now
        await _refused(f.do("decide_stage", f.meera, stage=1, step="resend"), 403)
        await f.do("decide_stage", f.kabir, stage=1, step="resend")
        site = await f.do("decide_stage", f.sup, stage=1, step="approve")
        assert (site["signoff"][1]["status"], site["signoff"][1]["reason"]) == ("approved", None)
        await _refused(f.report(4, {"1.2": (90, 1, "Not done")}), 409, "Stage 1 is approved")
        await _refused(f.do("decide_stage", f.sup, stage=9, step="approve"), 404)
        await s.rollback()


async def test_a_payment_goes_executive_supervisor_business_admin(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w)
        await f.issue()
        one = {"stage": 1, "amount": 142_000}
        for other in (f.meera, f.sup, f.admin):
            await _refused(f.do("ask_payment", other, **one, note=""), 403)
        await _refused(f.do("approve_payment", f.sup, **one), 409)
        site = await f.do("ask_payment", f.kabir, **one, note="")                       # exactly the limit needs no reason
        assert (site["payments"][1]["asked"]["on"], site["payments"][1]["checked"]) == (TODAY, None)
        await _refused(f.do("ask_payment", f.kabir, **one, note=""), 409, "already asked")
        await _refused(f.do("approve_payment", f.admin, **one), 403)                    # the supervisor comes first
        await _refused(f.do("approve_payment", f.kabir, **one), 403)
        await _refused(f.do("approve_payment", f.sup, stage=1, amount=142_001), 409, "The amount is now ₹1,42,000")
        assert await fitout.waiting_for_admin(s, w["tid"]) == 0
        site = await f.do("approve_payment", f.sup, **one)
        assert site["notices"] == [] and await fitout.waiting_for_admin(s, w["tid"]) == 1
        await _refused(f.do("approve_payment", f.sup, **one), 403)
        await _refused(f.do("return_payment", f.sup, **one, reason="Wait"), 403)
        site = await f.do("return_payment", f.admin, **one, reason="Attach the bill")
        assert (site["payments"][1]["back"]["reason"], site["log"][0]["text"]) == ("Attach the bill", "Stage 1 payment of ₹1,42,000 sent back: Attach the bill")
        await _refused(f.do("approve_payment", f.admin, **one), 409)

        # Asked again it starts from the supervisor. One paisa over needs a reason and tells the admin.
        over = {"stage": 1, "amount": 142_000.01}
        await _refused(f.do("ask_payment", f.kabir, **over, note=" "), 422, "over the stage's limit")
        site = await f.do("ask_payment", f.kabir, **over, note="Advance")
        assert (site["payments"][1]["back"], site["payments"][1]["checked"]) == (None, None)
        site = await f.do("approve_payment", f.sup, **over)
        assert site["notices"][0]["text"] == "Stage 1 payment of ₹1,42,000 to Shreeji is ₹0 over its limit. Advance"
        site = await f.do("approve_payment", f.admin, **over)
        assert (site["payments"][1]["releasedOn"], site["payments"][1]["amount"], site["log"][0]["text"]) == (
            TODAY, 142_000.01, "Payment of ₹1,42,000 for stage 1 approved and released")
        for step, extra in (("ask_payment", {"note": ""}), ("approve_payment", {}), ("return_payment", {"reason": "No"})):
            await _refused(f.do(step, f.kabir if step == "ask_payment" else f.admin, **over, **extra), 409)
        assert await fitout.waiting_for_admin(s, w["tid"]) == 1                         # the notification
        await s.rollback()


async def test_a_vendor_changes_at_any_time_and_money_stays_with_who_it_was_for(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w)
        await f.issue()
        acme, shreeji = f.vendors["Acme"], f.vendors["Shreeji"]

        async def pay(amount, note="", stage=1):
            await f.do("ask_payment", f.kabir, stage=stage, amount=amount, note=note)
            await f.do("approve_payment", f.sup, stage=stage, amount=amount)
            return await f.do("approve_payment", f.admin, stage=stage, amount=amount)

        for other in (f.kabir, f.admin):
            await _refused(f.do("set_vendor", other, stages=[1], vendor_id=acme), 403)
        await _refused(f.do("set_vendor", f.sup, stages=[9], vendor_id=acme), 404)
        await _refused(f.do("set_vendor", f.sup, stages=[2], vendor_id=acme), 409, "already has this stage")
        # With a payment waiting: it is still Shreeji's, also when it is approved. Sent back and asked again, it is Acme's.
        await f.do("ask_payment", f.kabir, stage=3, amount=50_000, note="")
        site = await f.do("set_vendor", f.sup, stages=[4, 3, 2], vendor_id=acme)
        assert (site["log"][0]["text"], [site["vendorIds"][n] for n in range(1, 6)]) == (
            "Vendor of stages 3, 4 changed from Shreeji to Acme", [shreeji, acme, acme, acme, shreeji])
        assert site["payments"][3]["vendorId"] == shreeji
        await f.do("return_payment", f.sup, stage=3, amount=50_000, reason="Acme does it now")
        assert (await f.do("ask_payment", f.kabir, stage=3, amount=50_000, note=""))["payments"][3]["vendorId"] == acme

        # Finished, approved and paid: the money stays Shreeji's, and Acme asks for their own part of the same limit.
        await f.finish_stage_one()
        await f.do("decide_stage", f.sup, stage=1, step="approve")
        await pay(100_000)
        await _refused(f.do("ask_payment", f.kabir, stage=1, amount=1_000, note=""), 409, "already asked")
        site = await f.do("set_vendor", f.sup, stages=[1], vendor_id=acme)
        assert (site["signoff"][1]["status"], site["payments"][1]["vendorId"], site["payments"][1]["before"]) == ("approved", shreeji, [])
        await _refused(f.do("ask_payment", f.kabir, stage=1, amount=42_001, note=""), 422, "over the stage's limit")
        await _refused(f.do("ask_payment", f.kabir, stage=1, amount=2_406_000.01, note="All"), 422, "Only ₹24,06,000 is left")   # 25,56,000 - 1,00,000 - 50,000
        site = await f.do("ask_payment", f.kabir, stage=1, amount=42_000, note="")
        assert ([(p["vendorId"], p["amount"]) for p in [*site["payments"][1]["before"], site["payments"][1]]], site["payments"][1]["asked"]["on"]) == (
            [(shreeji, 100_000), (acme, 42_000)], TODAY)
        await f.do("return_payment", f.sup, stage=1, amount=42_000, reason="More was done")
        await f.do("ask_payment", f.kabir, stage=1, amount=62_000, note="Extra debris")
        site = await f.do("approve_payment", f.sup, stage=1, amount=62_000)
        assert (site["notices"][0]["title"], site["notices"][0]["vendor"], site["notices"][0]["text"]) == ("₹0.2 L over stage 1 limit", "Acme",
            "Stage 1 payment of ₹62,000 to Acme, after ₹1,00,000 to Shreeji, is ₹20,000 over its limit. Extra debris")
        site = await f.do("approve_payment", f.admin, stage=1, amount=62_000)
        assert (site["payments"][1]["releasedOn"], len(site["payments"][1]["before"])) == (TODAY, 1)
        await _refused(f.do("ask_payment", f.kabir, stage=1, amount=1_000, note="x"), 409, "already asked")
        await s.rollback()


async def test_every_po_has_its_own_number(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w)
        assert (await f.site())["nextNumber"] == "S-1/1"
        await _refused(f.issue(number="  "), 422, "a number")
        site = await f.issue(f.kabir, number=" BT/4512 ")
        assert (site["po"]["number"], site["caCode"], site["nextNumber"]) == ("BT/4512", "S-1", "")
        same = {"site_type": "non_mall", "brand": "BTC"}
        await _refused(f.do("change_po", f.kabir, number="1", **same), 403)
        site = await f.do("change_po", f.sup, number="PO-77", **same)
        assert (site["po"]["number"], site["log"][0]["text"]) == ("PO-77", "PO number changed from BT/4512 to PO-77")
        await f.do("change_po", f.sup, number="po-77", **same)                           # its own number is not taken

        # Another site of the workspace cannot have it, until this PO is deleted.
        sid = (await s.execute(text("insert into sites (tenant_id, code, name, city, model, design_status, design_approved_at, status, submitted_by) "
                                    "select tenant_id, 'T-2', 'Second', city, model, 'approved', now(), status, submitted_by from sites where id = :s returning id"), {"s": w["sid"]})).scalar()
        await s.execute(text("insert into project_reviews (tenant_id, site_id, initialization_date, initialization_status) values (:t, :s, :d, 'approved')"),
                        {"t": w["tid"], "s": sid, "d": TODAY})
        second = {"tenant_id": w["tid"], "actor": f.sup, "site_id": sid}
        assert next(x for x in (await f.all(f.sup))["sites"] if x["id"] == str(sid))["nextNumber"] == ""   # it has no CA code
        await _refused(fitout.issue_po(s, **second, body=f.po(number="PO-77")), 409, "PO-77 is already the PO of")
        await f.do("approve_po", f.sup)
        await f.do("delete_po", f.sup, reason="Wrong site")
        assert (await fitout.issue_po(s, **second, body=f.po(number="PO-77")))["site"]["po"]["number"] == "PO-77"
        await s.rollback()


async def test_a_po_starts_with_what_the_site_already_says(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w)

        async def starts(model, person):
            await s.execute(text("update sites set model = :m where id = :s"), {"m": model, "s": w["sid"]})
            await s.execute(text("update site_delegations set revoked_at = now() where site_id = :s"), {"s": w["sid"]})
            if person:
                await s.execute(text("insert into site_delegations (tenant_id, site_id, module, delegate_user_id, granted_by) values (:t, :s, 'project', :p, :g)"),
                                {"t": w["tid"], "s": w["sid"], "p": person["sub"], "g": f.sup["sub"]})
                await s.execute(text("update project_reviews set allocated_to = :p where site_id = :s"), {"p": person["sub"], "s": w["sid"]})
            site = await f.site()
            return site["siteType"], site["brand"], site["executiveId"]
        assert await starts("GotTea", f.meera) == (None, "GOT", f.meera["sub"])            # mall or not is nowhere in the system
        assert await starts("BTC Cafe+", f.sup) == (None, "BTC", None)                     # kept by the supervisor
        assert await starts("BTC Cafe", f.meera) == (None, "BTC", f.meera["sub"])
        assert await starts("Others", None) == (None, None, None)                          # taken back from Meera
        # The supervisor's own choice counts from then on, and is there for the next PO.
        await starts("GotTea", f.meera)
        site = await f.issue(brand="BTC", site_type="mall")
        assert (site["siteType"], site["brand"], site["executiveId"]) == ("mall", "BTC", f.kabir["sub"])
        site = await f.do("delete_po", f.sup, reason="Again")
        assert (site["siteType"], site["brand"], site["executiveId"]) == ("mall", "BTC", f.meera["sub"])
        await s.rollback()


async def test_the_supervisor_changes_a_po_before_and_after_it_is_approved(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w)
        non_mall, mall = (rules.schedule(rules.SHEET, k, w["start"])["handover"] for k in ("non_mall", "mall"))
        await f.issue(f.kabir)
        site = await f.do("change_po", f.sup, number="S-1/1", site_type="mall", brand="GOT")
        assert (site["siteType"], site["brand"], site["log"][0]["text"]) == ("mall", "GOT", "Site type changed from Non-mall to Mall. Brand changed from BTC to GOT")
        assert await _completion(s, w) == (None, "pending")
        assert (await f.do("set_executive", f.sup, executive_id=uuid.UUID(f.meera["sub"])))["executiveId"] == f.meera["sub"]
        await f.do("set_executive", f.sup, executive_id=uuid.UUID(f.kabir["sub"]))
        await f.do("approve_po", f.sup)
        assert await _completion(s, w) == (mall, "approved")
        await _refused(f.do("change_po", f.sup, number="S-1/1", site_type="mall", brand="GOT"), 409, "Nothing was changed")

        # Also once money was paid, when the PO can no longer be deleted. What was reported stays.
        await f.report(1, {"1.1": 100})
        await f.do("ask_payment", f.kabir, stage=1, amount=10_000, note="")
        await f.do("approve_payment", f.sup, stage=1, amount=10_000)
        await f.do("approve_payment", f.admin, stage=1, amount=10_000)
        site = await f.do("change_po", f.sup, number="S-1/1", site_type="non_mall", brand="GOT")
        assert (site["siteType"], len(site["reports"]), site["payments"][1]["amount"]) == ("non_mall", 1, 10_000)
        moved = rules.schedule(rules.SHEET, "non_mall", w["start"], rules.work_of(site["reports"]))["handover"]
        assert await _completion(s, w) == (moved, "approved") and moved <= non_mall
        # A date the project set itself stays.
        await s.execute(text("update project_reviews set expected_completion_date = :d where site_id = :s"), {"d": TODAY, "s": w["sid"]})
        await f.do("change_po", f.sup, number="S-1/1", site_type="mall", brand="GOT")
        assert await _completion(s, w) == (TODAY, "approved")
        await s.rollback()


async def test_the_supervisor_deletes_a_po_and_nothing_else_is_lost(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w)
        await _refused(f.do("delete_po", f.sup, reason="x"), 409, "no PO")
        await f.issue(f.kabir)
        await _refused(f.do("delete_po", f.sup, reason="x"), 409, "not approved yet")     # that one is sent back instead
        await f.do("approve_po", f.sup)
        await f.do("tick", f.kabir, item=1, done=True)
        await f.report(1, {"1.1": 100})
        await f.report(4, {"1.2": (60, 2, "The truck came late")})
        assert await _completion(s, w) == (w["start"] + timedelta(days=44), "approved")
        await f.do("ask_payment", f.kabir, stage=1, amount=142_001, note="Advance")
        await f.do("approve_payment", f.sup, stage=1, amount=142_001)
        assert await fitout.waiting_for_admin(s, w["tid"]) == 3                           # the payment, and what was said about it and the delay
        for other in (f.kabir, f.admin):
            await _refused(f.do("delete_po", other, reason="x"), 403)
        await _refused(f.do("delete_po", f.sup, reason=" "), 422, "Say why the PO is deleted")

        site = await f.do("delete_po", f.sup, reason="Wrong vendor")
        assert (site["po"], site["sentBack"]["reason"], site["sentBack"]["deleted"], site["nextNumber"]) == (None, "Wrong vendor", True, "S-1/2")
        assert (site["reports"], site["payments"], site["notices"], site["vendorIds"]) == ([], {}, [], {})
        assert await fitout.waiting_for_admin(s, w["tid"]) == 0
        assert await _completion(s, w) == (None, "pending")                               # as it was before the PO
        kept = (await s.execute(text("select status, closed_note, (select count(*) from vendor_daily_updates d where d.project_id = p.id) from vendor_projects p where site_id = :s"), {"s": w["sid"]})).one()
        assert kept == ("cancelled", "Wrong vendor", 2)

        # The next PO on the same dates goes on from what was done.
        site = await f.issue(number="S-1/2")
        assert ([r["on"] for r in site["reports"]], list(site["checks"])) == ([w["start"] + timedelta(days=3), w["start"]], [1])
        assert (site["reports"][0]["tasks"][0]["pct"], site["payments"]) == (60, {})
        assert await _completion(s, w) == (w["start"] + timedelta(days=44), "approved")
        await f.do("delete_po", f.sup, reason="It is a mall")
        assert (await f.issue(number="S-1/3", site_type="mall"))["reports"] == []           # other days, so the dates would not fit

        # Paid money stays, and so does its PO.
        await f.do("ask_payment", f.kabir, stage=1, amount=10_000, note="")
        await f.do("approve_payment", f.sup, stage=1, amount=10_000)
        await f.do("approve_payment", f.admin, stage=1, amount=10_000)
        await f.do("set_vendor", f.sup, stages=[1], vendor_id=f.vendors["Acme"])
        await f.do("ask_payment", f.kabir, stage=1, amount=5_000, note="")
        await _refused(f.do("delete_po", f.sup, reason="x"), 409, "₹10,000 was already paid")
        await s.rollback()


async def test_a_completion_date_the_project_approved_stays_until_the_work_moves_it(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w)
        agreed = TODAY + timedelta(days=90)
        await s.execute(text("update project_reviews set expected_completion_date = :d, expected_completion_status = 'approved' where site_id = :s"), {"d": agreed, "s": w["sid"]})
        await f.issue()
        assert await _completion(s, w) == (agreed, "approved")
        await f.report(1, {"1.1": 100})
        assert await _completion(s, w) == (agreed, "approved")
        await f.report(4, {"1.2": (60, 2, "The truck came late")})
        assert await _completion(s, w) == (w["start"] + timedelta(days=44), "approved")
        await f.do("delete_po", f.sup, reason="Start again")
        assert await _completion(s, w) == (agreed, "approved")
        # Unless someone set another date meanwhile.
        await f.issue(number="S-1/2")
        await f.report(6, {"1.2": (70, 1, "Still late")})
        assert await _completion(s, w) == (w["start"] + timedelta(days=45), "approved")
        await s.execute(text("update project_reviews set expected_completion_date = :d where site_id = :s"), {"d": TODAY, "s": w["sid"]})
        await f.do("delete_po", f.sup, reason="Again")
        assert await _completion(s, w) == (TODAY, "approved")
        await s.rollback()


async def test_what_is_held_back_cannot_be_spent_on_the_stages(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w)
        await f.issue()
        ask = {"note": "Everything at once"}
        await _refused(f.do("ask_payment", f.kabir, stage=1, amount=2_556_000.01, **ask), 422, "Only ₹25,56,000 is left for the stages")
        await f.do("ask_payment", f.kabir, stage=1, amount=2_556_000, **ask)
        await _refused(f.do("ask_payment", f.kabir, stage=2, amount=1_000, **ask), 422, "Only ₹0 is left")
        await _refused(f.do("ask_payment", f.kabir, stage=0, amount=284_000, **ask), 409, "every stage is approved")
        # Finish and approve every stage by hand, then the held amount opens, up to itself.
        start = (await f.site())["startDate"]
        every = [{"id": t["id"], "pct": 100, "comment": ""} for st in rules.SHEET["stages"] for t in st["tasks"]]
        await s.execute(text("insert into vendor_daily_updates (tenant_id, project_id, report_date, day_no, activities) "
                             "select tenant_id, id, :d, 1, cast(:a as jsonb) from vendor_projects where site_id = :s"),
                        {"d": start, "a": json.dumps(every), "s": w["sid"]})
        for stage in range(1, 6):
            await _refused(f.do("ask_payment", f.kabir, stage=0, amount=284_000, note=""), 409)
            await f.do("decide_stage", f.sup, stage=stage, step="approve")
        await _refused(f.do("ask_payment", f.kabir, stage=0, amount=284_000.01, note=""), 422, "Only ₹2,84,000 is held back")
        await f.do("ask_payment", f.kabir, stage=0, amount=284_000, note="")
        await f.do("approve_payment", f.sup, stage=0, amount=284_000)
        site = await f.do("approve_payment", f.admin, stage=0, amount=284_000)
        assert site["payments"]["held"]["releasedOn"] == TODAY and site["log"][0]["text"] == "Payment of ₹2,84,000 for the amount held back approved and released"
        await s.rollback()


async def test_nothing_is_paid_before_the_budget_is_approved(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w, budget=None)
        assert (await f.issue())["budget"] is None
        await _refused(f.do("ask_payment", f.kabir, stage=1, amount=5_000, note="x"), 409, "budget is not approved")
        await s.execute(text("insert into site_budgets (tenant_id, site_id, phase, status, budget_total) values (:t, :s, 'gfc', 'approved', 100000)"),
                        {"t": w["tid"], "s": w["sid"]})
        assert (await f.do("ask_payment", f.kabir, stage=1, amount=5_000, note=""))["payments"][1]["amount"] == 5_000
        await s.rollback()


async def test_a_new_template_version_is_for_new_pos_only(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w)
        await f.issue()
        body = copy.deepcopy(rules.SHEET)
        body["stages"].pop(2)
        body["stages"][1]["limit"] += 25
        save = {"tenant_id": w["tid"], "body": body}
        await _refused(fitout.save_template(s, **save, actor=f.sup, base=1), 403)
        await _refused(fitout.save_template(s, **{**save, "body": rules.SHEET | {"stages": []}}, actor=f.admin, base=1), 422, "Add at least one stage")
        saved = (await fitout.save_template(s, **save, actor=f.admin, base=1))["templates"]
        assert [(t["version"], len(t["stages"]), t.get("savedOn")) for t in saved] == [(1, 5, None), (2, 4, TODAY)]
        assert [t["id"] for t in saved[1]["stages"][2]["tasks"]][:2] == ["3.1", "3.2"]
        links = {x["id"]: x["stage"] for g in saved[1]["checklist"] for x in g["items"] if x["stage"]}
        assert links and all(1 <= stage <= 4 for stage in links.values())
        await _refused(fitout.save_template(s, **save, actor=f.admin, base=1), 409, "Someone else saved")
        assert (await f.site())["po"]["template"] == 1
        await s.rollback()


async def test_other_workspaces_and_old_pos_are_out_of_reach(engine, maker):  # noqa: F811
    w, other = await _world(engine), await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w)
        stranger = _actor(other["sup"]["sub"], "supervisor")
        await _refused(fitout.issue_po(s, tenant_id=other["tid"], actor=stranger, site_id=w["sid"], body=f.po()), 404)
        made = await f.issue()
        for step, kw in (("tick", {"item": 1, "done": True}), ("decide_stage", {"stage": 1, "step": "approve"}), ("approve_payment", {"stage": 1, "amount": 1000})):
            await _refused(getattr(fitout, step)(s, tenant_id=other["tid"], actor=stranger, site_id=w["sid"], **kw), 404)
        assert (await fitout.overview(s, tenant_id=other["tid"], user=stranger))["sites"] == []

        # The earlier kind of PO cannot be made beside it, and none of its pages or steps see this one.
        old = {"tenant_id": w["tid"], "actor": f.admin}
        await _refused(projects.create_project(s, **old, body={"vendor_id": w["vid"], "site_id": str(w["sid"])}), 409)
        assert await projects.list_projects(s, w["tid"]) == [] == await projects.waiting_pos(s, w["tid"])
        for call in (projects.approve_po(s, **old, project_id=made["po"]["id"]), projects.close_po(s, **old, project_id=made["po"]["id"], reason="x"),
                     projects.project_detail_admin(s, w["tid"], made["po"]["id"])):
            await _refused(call, 404)

        # And a site with one of the earlier kind is not offered a second PO.
        await s.execute(text("update sites set design_status = 'approved', design_approved_at = now() where id = :s"), {"s": other["sid"]})
        assert len((await fitout.overview(s, tenant_id=other["tid"], user=stranger))["sites"]) == 1
        await projects.create_project(s, tenant_id=other["tid"], actor=other["sup"], body={"vendor_id": other["vid"], "site_id": str(other["sid"])})
        seen = await fitout.overview(s, tenant_id=other["tid"], user=stranger)
        assert (seen["sites"], seen["earlier"]) == ([], {"count": 1, "waiting": 1})
        await s.rollback()


async def test_the_details_of_a_vendor_go_to_the_business_admin_only(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w)
        assert {k for v in (await f.all(f.sup))["vendors"] for k in v} == {"id", "name", "removed"}
        assert "gstin" in (await f.all({**f.admin, "role": "supervisor"}))["vendors"][0]    # viewing as a supervisor
        at = {"tenant_id": w["tid"], "actor": f.admin, "vendor_id": f.vendors["Acme"]}
        good = {"gstin": "29aaaaa0001a1z1", "pan": "AAAAA0001A", "vendor_code": "V/1", "contact_phone": "+91 98000 00000"}
        await vendor_service.update_vendor(s, **at, body=good)
        await vendor_service.update_vendor(s, **at, body={"status": "suspended"})       # and nothing else is lost
        acme = next(v for v in (await f.all(f.admin))["vendors"] if v["name"] == "Acme")
        assert (acme["gstin"], acme["vendorCode"], acme["removed"]) == ("29AAAAA0001A1Z1", "V/1", True)
        for bad, code in (({"gstin": "29ABC"}, 422), ({"pan": "123"}, 422), ({"contact_phone": "12345"}, 422), ({"name": " "}, 422),
                          ({"pan": " "}, 422), ({"contact_phone": ""}, 422), ({"address": None}, 422),
                          ({"pan": "BBBBB0001B"}, 422), ({"gstin": "29BBBBB0001B1Z1"}, 422),    # not those of the stored other
                          ({"gstin": "29AAAAA0001A1Z1", "pan": "BBBBB0001B"}, 422), ({"name": "SHREEJI"}, 409)):
            await _refused(vendor_service.update_vendor(s, **at, body=bad), code)
        for same in ({"vendor_code": "v/1"}, {"gstin": "29AAAAA0001A1Z1"}):
            await _refused(vendor_service.create_vendor(s, tenant_id=w["tid"], actor=f.admin, body={"name": "New", **same}), 409, "Acme already has")
        await s.rollback()


async def test_two_people_cannot_decide_the_same_payment(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w)
        await f.issue()
        await f.do("ask_payment", f.kabir, stage=1, amount=100_000, note="")
        await s.commit()
    async with maker() as one, maker() as two:
        at = {"tenant_id": w["tid"], "actor": f.sup, "site_id": w["sid"], "stage": 1, "amount": 100_000}
        await one.execute(text("select 1"))                                           # so that the step does not commit by itself
        await fitout.approve_payment(one, **at)
        second = asyncio.create_task(fitout.return_payment(two, **at, reason="Too much"))
        await asyncio.sleep(0.5)
        assert not second.done()                                                      # waits for the first
        await one.commit()
        await _refused(second, 403)                                                   # it is the business admin's now
        await two.rollback()


async def test_the_migration_can_run_again_over_live_data(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        f = await Fitout.ready(s, w)
        await f.issue()
        await f.do("ask_payment", f.kabir, stage=1, amount=100_000, note="")
        before = await f.site()
        for stmt in _parse_sql_statements(MIGRATION.read_text()):
            await (await s.connection()).exec_driver_sql(stmt)
        assert await f.site() == before
        await s.rollback()
