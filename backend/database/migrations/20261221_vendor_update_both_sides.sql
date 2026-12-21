-- 20261221 — Both sides file the daily update.
--
-- Until now only Blue Tokai's site team (vendor_role 'client_staff') filed a
-- site's daily update: one row per site per day. The vendor team now files its
-- own report too, so a row records which side filed it and the unique key is
-- per (site, day, side). Each side edits only its own report.
--
-- Which report counts is decided in vendor_project_service: Blue Tokai's when
-- it filed, otherwise the vendor's. A day counts as missed only when neither
-- side filed.
--
-- Existing rows filed by someone on the vendor team (any vendor_role but
-- 'client_staff', from before Blue Tokai took over filing) are marked 'vendor';
-- the rest stay 'client'. Re-running changes nothing.

ALTER TABLE public.vendor_daily_updates ADD COLUMN IF NOT EXISTS side text NOT NULL DEFAULT 'client';
ALTER TABLE public.vendor_daily_updates DROP CONSTRAINT IF EXISTS chk_vendor_daily_updates_side;
ALTER TABLE public.vendor_daily_updates ADD CONSTRAINT chk_vendor_daily_updates_side CHECK (side IN ('client', 'vendor'));

UPDATE public.vendor_daily_updates d SET side = 'vendor'
 WHERE d.side = 'client' AND d.submitted_by IS NOT NULL
   AND EXISTS (SELECT 1 FROM public.vendor_users vu JOIN public.vendor_projects p ON p.vendor_id = vu.vendor_id
                WHERE p.id = d.project_id AND vu.user_id = d.submitted_by AND vu.vendor_role <> 'client_staff')
   AND NOT EXISTS (SELECT 1 FROM public.vendor_users vu WHERE vu.user_id = d.submitted_by AND vu.vendor_role = 'client_staff');

ALTER TABLE public.vendor_daily_updates DROP CONSTRAINT IF EXISTS uq_vendor_daily_updates_day;
ALTER TABLE public.vendor_daily_updates DROP CONSTRAINT IF EXISTS uq_vendor_daily_updates_day_side;
ALTER TABLE public.vendor_daily_updates ADD CONSTRAINT uq_vendor_daily_updates_day_side UNIQUE (project_id, report_date, side);
