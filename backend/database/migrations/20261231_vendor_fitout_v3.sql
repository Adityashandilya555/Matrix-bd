-- 20261231 — Vendor fit-out v3 (docs/15-vendor-platform/fitout-v3-plan.md).
--
-- A fit-out PO now follows a template the business admin keeps, has a vendor on
-- each stage, and is approved by the project supervisor.
--
-- 1. vendor_fitout_templates: one row per saved version, never edited. The app
--    writes version 1 (the Projects Tracker sheet) the first time it is read.
-- 2. vendor_projects gains the template version it was issued with, the
--    executive of the site, and what the Project module's expected completion date
--    was before the PO moved it ({date, status}), to put back if the PO is deleted.
--    A PO with a version always has a number, and no single vendor: its vendors
--    are on vendor_project_stages. That also keeps it out of every page and job of
--    the earlier POs, which all join the vendor. Earlier POs are left as they are.
-- 3. The payments, finished stages, ticks and notifications of such a PO.
-- 4. vendor_daily_updates carries what the new report says: the activities and the
--    answers to the template's own questions.
--
-- Additive: the release before this one ignores all of it. Re-running changes nothing.

CREATE TABLE IF NOT EXISTS public.vendor_fitout_templates (
    tenant_id  uuid NOT NULL,
    version    integer NOT NULL,
    body       jsonb NOT NULL,
    saved_by   uuid,
    saved_at   timestamp with time zone,
    CONSTRAINT vendor_fitout_templates_pkey PRIMARY KEY (tenant_id, version),
    CONSTRAINT vendor_fitout_templates_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE,
    CONSTRAINT vendor_fitout_templates_saved_by_fkey FOREIGN KEY (saved_by) REFERENCES public.users(id) ON DELETE SET NULL
);

ALTER TABLE public.vendor_projects ADD COLUMN IF NOT EXISTS template_version integer;
ALTER TABLE public.vendor_projects ADD COLUMN IF NOT EXISTS executive_id uuid
    CONSTRAINT vendor_projects_executive_id_fkey REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.vendor_projects ADD COLUMN IF NOT EXISTS completion_before jsonb;
ALTER TABLE public.vendor_projects ALTER COLUMN vendor_id DROP NOT NULL;
ALTER TABLE public.vendor_projects DROP CONSTRAINT IF EXISTS chk_vendor_projects_kind;
ALTER TABLE public.vendor_projects ADD CONSTRAINT chk_vendor_projects_kind
    CHECK ((vendor_id IS NULL) = (template_version IS NOT NULL) AND (template_version IS NULL OR po_number IS NOT NULL));
ALTER TABLE public.vendor_projects DROP CONSTRAINT IF EXISTS vendor_projects_template_fkey;
ALTER TABLE public.vendor_projects ADD CONSTRAINT vendor_projects_template_fkey
    FOREIGN KEY (tenant_id, template_version) REFERENCES public.vendor_fitout_templates (tenant_id, version);
CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_projects_open_fitout
    ON public.vendor_projects (site_id) WHERE template_version IS NOT NULL AND status IN ('pending', 'active');
CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_projects_po_number
    ON public.vendor_projects (tenant_id, lower(po_number)) WHERE template_version IS NOT NULL AND status <> 'cancelled';

-- status is the project supervisor's answer on the finished stage, empty until then.
CREATE TABLE IF NOT EXISTS public.vendor_project_stages (
    project_id  uuid NOT NULL,
    stage       integer NOT NULL,
    vendor_id   uuid NOT NULL,
    status      text,
    decided_by  uuid,
    decided_at  timestamp with time zone,
    reason      text,
    CONSTRAINT vendor_project_stages_pkey PRIMARY KEY (project_id, stage),
    CONSTRAINT vendor_project_stages_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.vendor_projects(id) ON DELETE CASCADE,
    CONSTRAINT vendor_project_stages_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES public.vendors(id) ON DELETE RESTRICT,
    CONSTRAINT vendor_project_stages_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT chk_vendor_project_stages_status CHECK (status IN ('approved', 'back'))
);
CREATE INDEX IF NOT EXISTS idx_vendor_project_stages_vendor ON public.vendor_project_stages (vendor_id);

-- One payment per stage; stage 0 is the amount held back until handover. Asked
-- by the executive, checked by the project supervisor, released by the business
-- admin. Only a released payment counts as paid. What it was before it was sent
-- back and asked again is in audit_logs. vendor_id is who it is for, whoever has
-- the stage by now. When a vendor who took the stage over asks for their own part,
-- the released one before it becomes earlier and stays.
CREATE TABLE IF NOT EXISTS public.vendor_stage_payments (
    id           uuid NOT NULL DEFAULT uuid_generate_v4(),
    project_id   uuid NOT NULL,
    stage        integer NOT NULL,
    vendor_id    uuid NOT NULL,
    earlier      boolean NOT NULL DEFAULT false,
    amount       numeric(14,2) NOT NULL,
    note         text,
    asked_by     uuid,
    asked_at     timestamp with time zone NOT NULL DEFAULT now(),
    checked_by   uuid,
    checked_at   timestamp with time zone,
    released_by  uuid,
    released_at  timestamp with time zone,
    back_by      uuid,
    back_at      timestamp with time zone,
    back_reason  text,
    CONSTRAINT vendor_stage_payments_pkey PRIMARY KEY (id),
    CONSTRAINT vendor_stage_payments_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.vendor_projects(id) ON DELETE CASCADE,
    CONSTRAINT vendor_stage_payments_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES public.vendors(id) ON DELETE RESTRICT,
    CONSTRAINT vendor_stage_payments_asked_by_fkey FOREIGN KEY (asked_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT vendor_stage_payments_checked_by_fkey FOREIGN KEY (checked_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT vendor_stage_payments_released_by_fkey FOREIGN KEY (released_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT vendor_stage_payments_back_by_fkey FOREIGN KEY (back_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT chk_vendor_stage_payments_amount CHECK (amount > 0),
    CONSTRAINT chk_vendor_stage_payments_order CHECK (
        (released_at IS NULL OR checked_at IS NOT NULL) AND (released_at IS NULL OR back_at IS NULL) AND (released_at IS NOT NULL OR NOT earlier))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_stage_payments_now ON public.vendor_stage_payments (project_id, stage) WHERE NOT earlier;
CREATE INDEX IF NOT EXISTS idx_vendor_stage_payments_vendor ON public.vendor_stage_payments (vendor_id);

-- Ticks on the template's checklist; item is its number in the PO's version.
CREATE TABLE IF NOT EXISTS public.vendor_fitout_checks (
    project_id  uuid NOT NULL,
    item        integer NOT NULL,
    checked_by  uuid,
    checked_at  timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT vendor_fitout_checks_pkey PRIMARY KEY (project_id, item),
    CONSTRAINT vendor_fitout_checks_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.vendor_projects(id) ON DELETE CASCADE,
    CONSTRAINT vendor_fitout_checks_checked_by_fkey FOREIGN KEY (checked_by) REFERENCES public.users(id) ON DELETE SET NULL
);

-- What the business admin is told: a payment over its stage's limit, extra days,
-- a late finish. source is what it is about ('report:2026-12-30', 'payment:1:930000'),
-- so saving the same thing again replaces it.
CREATE TABLE IF NOT EXISTS public.vendor_notices (
    id          uuid NOT NULL DEFAULT uuid_generate_v4(),
    project_id  uuid NOT NULL,
    source      text NOT NULL,
    title       text NOT NULL,
    vendor      text,
    stage       integer,
    body        text NOT NULL,
    sent_by     uuid,
    sent_at     timestamp with time zone NOT NULL DEFAULT now(),
    closed_by   uuid,
    closed_at   timestamp with time zone,
    CONSTRAINT vendor_notices_pkey PRIMARY KEY (id),
    CONSTRAINT vendor_notices_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.vendor_projects(id) ON DELETE CASCADE,
    CONSTRAINT vendor_notices_sent_by_fkey FOREIGN KEY (sent_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT vendor_notices_closed_by_fkey FOREIGN KEY (closed_by) REFERENCES public.users(id) ON DELETE SET NULL,
    CONSTRAINT uq_vendor_notices_source UNIQUE (project_id, source)
);

ALTER TABLE public.vendor_daily_updates ADD COLUMN IF NOT EXISTS activities jsonb;
ALTER TABLE public.vendor_daily_updates ADD COLUMN IF NOT EXISTS answers jsonb;

-- The history of a site is its lines in audit_logs.
CREATE INDEX IF NOT EXISTS idx_audit_logs_vendor_fitout ON public.audit_logs (entity_id, created_at) WHERE entity_type = 'vendor_fitout';

-- The app connects as the owner, which row security does not stop. With no
-- policies, nothing else can read these tables.
ALTER TABLE public.vendor_fitout_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_project_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_stage_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_fitout_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_notices ENABLE ROW LEVEL SECURITY;
