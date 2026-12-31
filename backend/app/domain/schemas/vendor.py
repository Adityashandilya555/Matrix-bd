"""Request bodies for the vendor platform routers (/vendor-admin, /vendor).

Responses are plain dicts built by the services. Validation that needs the
tenant's settings (durations, admission mode) happens in the services.
"""
from __future__ import annotations

from typing import Annotated, Any, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field, StringConstraints

from app.domain.money import Rupees


class VendorSettingsIn(BaseModel):
    """Everything a workspace can customise about its vendor platform."""

    admission_mode: Literal["owner_approves_staff", "admin_approves_all"]
    update_cutoff_local: str = "19:00"
    timezone: str = "Asia/Kolkata"
    mall_duration_days: int = 70
    non_mall_duration_days: int = 45
    portal_title: Optional[str] = Field(default=None, max_length=80)
    accent_color: Optional[str] = Field(default=None, max_length=7)
    welcome_text: Optional[str] = Field(default=None, max_length=500)
    support_contact: Optional[str] = Field(default=None, max_length=160)


class PhaseIn(BaseModel):
    """One plan phase."""

    phase_key: str = Field(min_length=1, max_length=24)
    name: str = Field(min_length=1, max_length=80)
    start_day: int
    end_day: int
    weight: int
    sort_order: int = 0


class PhasesIn(BaseModel):
    """A site type's whole plan."""

    site_type: Literal["mall", "non_mall"]
    phases: list[PhaseIn]
    # Saved with the plan: this site type's programme length in days.
    duration_days: Optional[int] = None


class ChecklistItemIn(BaseModel):
    """One mobilisation checklist item; id absent for a new item."""

    id: Optional[str] = None
    kind: Literal["mobilisation_vendor", "mobilisation_brand"]
    label: str = Field(min_length=1, max_length=200)
    # Who sees it besides the business admin: everyone, Blue Tokai staff only,
    # or the vendor team only. Absent → the kind's default.
    visibility: Optional[Literal["all", "client", "vendor"]] = None
    active: bool = True
    sort_order: int = 0


class ChecklistIn(BaseModel):
    """The tenant's whole checklist."""

    items: list[ChecklistItemIn]


class VendorCreateIn(BaseModel):
    """A new vendor company, with every column of Blue Tokai's vendor list. The
    formats and whether another vendor has the same are checked in the service."""

    name: str = Field(min_length=1, max_length=120)
    legal_name: Optional[str] = Field(default=None, max_length=160)
    gstin: str = Field(min_length=1, max_length=20)
    vendor_code: str = Field(min_length=1, max_length=40)
    zone: str = Field(min_length=1, max_length=40)
    contact_name: str = Field(min_length=1, max_length=120)
    contact_phone: str = Field(min_length=1, max_length=40)
    contact_email: EmailStr
    pan: str = Field(min_length=1, max_length=20)
    address: str = Field(min_length=1, max_length=500)
    owner_email: Optional[EmailStr] = None


class VendorUpdateIn(BaseModel):
    """Edit or suspend a vendor company. A field left out stays as it is."""

    name: Optional[str] = Field(default=None, max_length=120)
    legal_name: Optional[str] = Field(default=None, max_length=160)
    gstin: Optional[str] = Field(default=None, max_length=20)
    vendor_code: Optional[str] = Field(default=None, max_length=40)
    zone: Optional[str] = Field(default=None, max_length=40)
    contact_name: Optional[str] = Field(default=None, max_length=120)
    contact_phone: Optional[str] = Field(default=None, max_length=40)
    contact_email: Optional[EmailStr] = None
    pan: Optional[str] = Field(default=None, max_length=20)
    address: Optional[str] = Field(default=None, max_length=500)
    status: Optional[Literal["active", "suspended"]] = None


class OwnerInviteIn(BaseModel):
    """An owner account to create for a vendor."""

    email: EmailStr
    name: Optional[str] = Field(default=None, max_length=120)


class ProjectCreateIn(BaseModel):
    """A site allocated to a vendor company. Name, city, model, CA code and
    budget come from the site; the start date defaults to the accepted project
    start date, and a different one here moves that date too."""

    vendor_id: str
    site_id: str
    brand: Optional[Literal["BTC", "GOT"]] = None
    site_type: Literal["mall", "non_mall"] = "non_mall"
    start_date: Optional[str] = None


class PoCloseIn(BaseModel):
    """Why the business admin sends a PO back, or rolls it back."""

    reason: str = Field(min_length=1, max_length=500)


class ChangeVendorIn(BaseModel):
    """Another vendor for a site. The start date stays unless one is given."""

    vendor_id: UUID
    start_date: Optional[str] = None
    reason: Optional[str] = Field(default=None, max_length=500)


class StartDateIn(BaseModel):
    """A new start date for an allocated site (moves the project start date too)."""

    start_date: str


class BrandChecksIn(BaseModel):
    """Blue Tokai staff's ticks on Blue Tokai's checklist items."""

    checks: dict[str, bool] = Field(default_factory=dict)


class HandlerChoiceIn(BaseModel):
    """Who picks the Blue Tokai people of a vendor's sites: the business admin or Project."""

    choice: Literal["admin", "project"]


class StaffSitesIn(BaseModel):
    """The sites a vendor owner lets one of their staff see."""

    project_ids: list[UUID] = Field(max_length=500)


class InitiationIn(BaseModel):
    """Initiation details and checklist ticks. A field left out stays as it is."""

    supervisor_name: Optional[str] = Field(default=None, max_length=120)
    supervisor_phone: Optional[str] = Field(default=None, max_length=40)
    crew_size: Optional[int] = None
    delivery_plan: Optional[str] = Field(default=None, max_length=4000)
    checks: dict[str, bool] = Field(default_factory=dict)


class DailyUpdateIn(BaseModel):
    """Today's update: cumulative % per phase plus site facts."""

    progress: dict[str, Any] = Field(default_factory=dict)
    manpower: Optional[int] = 0
    supervisor_on_site: bool = True
    ppe_ok: bool = True
    material: Optional[str] = Field(default=None, max_length=300)
    note: Optional[str] = Field(default=None, max_length=1000)
    hindrance_text: Optional[str] = Field(default=None, max_length=1000)


# ── Fit-out on a template (/vendor-admin/fitout) ─────────────────────────────

class ReasonIn(BaseModel):
    """Why something is sent back."""

    reason: str = Field(min_length=1, max_length=500)


class FitoutPoIn(BaseModel):
    """A PO for a site, with a vendor for each stage of template ``template``.
    A supervisor names the executive; an executive is their own."""

    number: str = Field(min_length=1, max_length=40)
    template: int
    site_type: Literal["mall", "non_mall"]
    brand: Literal["BTC", "GOT"]
    vendor_ids: dict[int, UUID] = Field(max_length=50)
    executive_id: Optional[UUID] = None


class FitoutExecutiveIn(BaseModel):
    """The project executive allocated to a site."""

    executive_id: UUID


class FitoutPoChangeIn(BaseModel):
    """What the supervisor can change on a PO besides its vendors and executive."""

    number: str = Field(min_length=1, max_length=40)
    site_type: Literal["mall", "non_mall"]
    brand: Literal["BTC", "GOT"]


class FitoutVendorIn(BaseModel):
    """The vendor who takes these stages."""

    stages: list[int] = Field(min_length=1, max_length=50)
    vendor_id: UUID


class FitoutAmountIn(BaseModel):
    """The amount of a payment: what is asked for, or what the person deciding it saw."""

    amount: Rupees = Field(gt=0, lt=1e12, allow_inf_nan=False)


class FitoutAskIn(FitoutAmountIn):
    """A payment to ask for."""

    note: str = Field(default="", max_length=500)


class FitoutReturnPaymentIn(FitoutAmountIn, ReasonIn):
    """A payment to send back."""


class FitoutTickIn(BaseModel):
    """Whether a checklist item is done."""

    done: bool


class FitoutTaskIn(BaseModel):
    """What a daily update says about one activity."""

    id: str = Field(max_length=12)
    pct: int = Field(ge=0, le=100)
    extra: Optional[int] = Field(default=None, ge=0, le=3650)
    comment: str = Field(default="", max_length=500)


class FitoutReportIn(BaseModel):
    """A daily update: how much of each activity is done, and the answers to the template's questions."""

    tasks: list[FitoutTaskIn] = Field(max_length=500)
    answers: dict[str, Any] = Field(default_factory=dict, max_length=100)


_Text = Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)]


class _TemplateDays(BaseModel):
    non_mall: Optional[int] = None
    mall: Optional[int] = None


class _TemplateTask(BaseModel):
    name: _Text
    boq: _Text = ""
    days: _TemplateDays
    weight: int = 1


class _TemplateStage(BaseModel):
    id: int
    name: _Text
    limit: int
    planned: int
    tasks: list[_TemplateTask] = Field(max_length=100)


class _TemplateItem(BaseModel):
    label: _Text
    withWhom: _Text = ""  # noqa: N815 (the screens' own name for it)
    owners: list[Literal["Projects", "NSO"]] = Field(max_length=2)
    stage: Optional[int] = None


class _TemplateGroup(BaseModel):
    title: _Text
    items: list[_TemplateItem] = Field(max_length=300)


class _TemplateField(BaseModel):
    id: str = Field(min_length=1, max_length=60)
    label: _Text
    type: Literal["number", "text", "long", "tick"]
    required: bool = False
    warn: bool = False


class FitoutTemplateIn(BaseModel):
    """The whole template as a new version, made from version ``base``."""

    base: int
    stages: list[_TemplateStage] = Field(max_length=50)
    checklist: list[_TemplateGroup] = Field(max_length=50)
    fields: list[_TemplateField] = Field(max_length=50)
