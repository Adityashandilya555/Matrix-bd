-- 20261214 — Vendor fit-out v2 (docs/15-vendor-platform/fitout-v2-plan.md).
--
-- 1. Two join codes per vendor: 'staff' (the vendor's own team) and 'client'
--    (Blue Tokai employees responsible for the vendor, approved by the business
--    admin). Codes become short, so a live code is unique per WORKSPACE (the
--    join lookup is already scoped to the workspace), not across all of them.
-- 2. vendor_users.vendor_role admits 'client_staff'.
-- 3. Checklist items carry a visibility the business admin chooses.
-- 4. A vendor project carries the approved budget and the site's model; PO
--    number and value become optional, and the start may precede the issue date
--    (the project start date is accepted before the PO is issued).
-- 5. Mall sites move to a 70-day plan where the workspace is still on the old
--    40-day default; a mall plan the admin has edited is left alone.
-- 6. vendor_alerts: one row per site, flag and day, written by the watch loop.
--
-- Every statement is idempotent; constraints are dropped IF EXISTS and re-added.

ALTER TABLE public.vendor_codes DROP CONSTRAINT IF EXISTS chk_vendor_codes_kind;
ALTER TABLE public.vendor_codes ADD CONSTRAINT chk_vendor_codes_kind CHECK (kind IN ('staff', 'client'));
DROP INDEX IF EXISTS public.uq_vendor_codes_live_code;
CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_codes_live_code_tenant
    ON public.vendor_codes (tenant_id, upper(code)) WHERE revoked_at IS NULL;

ALTER TABLE public.vendor_users DROP CONSTRAINT IF EXISTS chk_vendor_users_role;
ALTER TABLE public.vendor_users ADD CONSTRAINT chk_vendor_users_role
    CHECK (vendor_role IN ('owner', 'site_supervisor', 'client_staff'));

ALTER TABLE public.vendor_checklist_items ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'all';
ALTER TABLE public.vendor_checklist_items DROP CONSTRAINT IF EXISTS chk_vendor_checklist_visibility;
ALTER TABLE public.vendor_checklist_items ADD CONSTRAINT chk_vendor_checklist_visibility
    CHECK (visibility IN ('all', 'client', 'vendor'));
-- Blue Tokai's own items were shown to vendors before; from now on only to
-- Blue Tokai staff and the business admin unless the admin opens them up.
-- Runs once in practice: the ledger records this file after it succeeds.
UPDATE public.vendor_checklist_items SET visibility = 'client'
 WHERE kind = 'mobilisation_brand' AND visibility = 'all';

ALTER TABLE public.vendor_projects ADD COLUMN IF NOT EXISTS budget_amount numeric(14,2);
ALTER TABLE public.vendor_projects ADD COLUMN IF NOT EXISTS model text;
ALTER TABLE public.vendor_projects ALTER COLUMN po_number DROP NOT NULL;
ALTER TABLE public.vendor_projects ALTER COLUMN po_value DROP NOT NULL;
ALTER TABLE public.vendor_projects DROP CONSTRAINT IF EXISTS chk_vendor_projects_dates;

-- Every vendor gets a Blue Tokai team code, in the same short shape the app
-- mints (vendor_service.new_vendor_code): three letters of the vendor's name and
-- four digits, here taken from the vendor id. A collision with a live code of
-- the same workspace is skipped; the admin then creates one with one click.
INSERT INTO public.vendor_codes (tenant_id, vendor_id, kind, code)
SELECT v.tenant_id, v.id, 'client',
       rpad(substr(upper(regexp_replace(v.name, '[^A-Za-z]', '', 'g')), 1, 3), 3, 'X') || '-' ||
       lpad(((('x' || substr(md5(v.id::text || ':client'), 1, 8))::bit(32)::int & 2147483647) % 10000)::text, 4, '0')
  FROM public.vendors v
 WHERE NOT EXISTS (SELECT 1 FROM public.vendor_codes c
                    WHERE c.vendor_id = v.id AND c.kind = 'client' AND c.revoked_at IS NULL)
ON CONFLICT DO NOTHING;

-- Mall: 70 days where the workspace still has the old default: 40 days (no
-- settings row means 40 too) and exactly the phases the app used to seed. Any
-- edit to the plan, even one that still ends on day 40, keeps plan and length.
-- Plans are dealt with before lengths, so a run that stops halfway can resume.
ALTER TABLE public.vendor_settings ALTER COLUMN mall_duration_days SET DEFAULT 70;
DELETE FROM public.vendor_plan_phases p
 WHERE p.site_type = 'mall'
   AND COALESCE((SELECT s.mall_duration_days FROM public.vendor_settings s WHERE s.tenant_id = p.tenant_id), 40) = 40
   AND (SELECT string_agg(concat_ws('|', q.phase_key, q.name, q.start_day, q.end_day, q.weight), ', ' ORDER BY q.start_day, q.phase_key)
          FROM public.vendor_plan_phases q
         WHERE q.tenant_id = p.tenant_id AND q.site_type = 'mall')
     = 'mob|Mobilisation & marking|1|3|5, civ|Civil & MEP first fix|4|13|25, flr|Ceiling & flooring|13|22|20, '
    || 'car|Carpentry & finishes|20|33|30, mep|MEP final & equipment|31|36|12, hnd|Snags & handover|37|40|8';
UPDATE public.vendor_settings s SET mall_duration_days = 70, updated_at = now()
 WHERE s.mall_duration_days = 40
   AND NOT EXISTS (SELECT 1 FROM public.vendor_plan_phases p WHERE p.tenant_id = s.tenant_id AND p.site_type = 'mall');
-- An edited plan with no settings row ran on the implied 40 days: record that,
-- or the new 70-day default would stretch it.
INSERT INTO public.vendor_settings (tenant_id, mall_duration_days)
SELECT p.tenant_id, 40 FROM public.vendor_plan_phases p
 WHERE p.site_type = 'mall'
 GROUP BY p.tenant_id HAVING max(p.end_day) <= 40
ON CONFLICT (tenant_id) DO NOTHING;
INSERT INTO public.vendor_plan_phases (tenant_id, site_type, phase_key, name, start_day, end_day, weight, sort_order)
SELECT t.tenant_id, 'mall', d.k, d.n, d.s, d.e, d.w, d.o
  FROM (SELECT DISTINCT tenant_id FROM public.vendor_plan_phases) t
 CROSS JOIN (VALUES
       ('mob', 'Mobilisation & marking', 1, 4, 5, 0),
       ('civ', 'Civil & MEP first fix', 5, 20, 25, 1),
       ('flr', 'Ceiling & flooring', 20, 35, 20, 2),
       ('car', 'Carpentry & finishes', 35, 55, 30, 3),
       ('mep', 'MEP final & equipment', 55, 63, 12, 4),
       ('hnd', 'Snags & handover', 63, 70, 8, 5)
     ) AS d(k, n, s, e, w, o)
 WHERE NOT EXISTS (SELECT 1 FROM public.vendor_plan_phases m WHERE m.tenant_id = t.tenant_id AND m.site_type = 'mall')
ON CONFLICT (tenant_id, site_type, phase_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.vendor_alerts (
    id          uuid NOT NULL DEFAULT uuid_generate_v4(),
    tenant_id   uuid NOT NULL,
    project_id  uuid NOT NULL,
    kind        text NOT NULL,
    alert_date  date NOT NULL,
    detail      text,
    created_at  timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT vendor_alerts_pkey PRIMARY KEY (id),
    CONSTRAINT vendor_alerts_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE,
    CONSTRAINT vendor_alerts_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.vendor_projects(id) ON DELETE CASCADE,
    CONSTRAINT chk_vendor_alerts_kind CHECK (kind IN ('update_missing', 'phase_delayed')),
    CONSTRAINT uq_vendor_alerts_day UNIQUE (project_id, kind, alert_date)
);
CREATE INDEX IF NOT EXISTS idx_vendor_alerts_tenant_date ON public.vendor_alerts (tenant_id, alert_date);
