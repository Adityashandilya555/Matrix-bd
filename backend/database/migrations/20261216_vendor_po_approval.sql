-- 20261216 — A vendor PO goes through the business admin before the vendor.
--
-- 1. vendor_projects.status gains 'pending': a Project supervisor allocated the
--    site and the business admin has not decided yet. The vendor portal shows
--    only 'active' and 'handed_over'.
-- 2. approved_* is the business admin's decision. closed_* is why a PO ended
--    ('cancelled'): sent back before approval (approved_at is null), rolled
--    back, or moved to another vendor.
--
-- POs the vendors already have count as approved. Re-running changes nothing.

ALTER TABLE public.vendor_projects DROP CONSTRAINT IF EXISTS chk_vendor_projects_status;
ALTER TABLE public.vendor_projects ADD CONSTRAINT chk_vendor_projects_status
    CHECK (status IN ('pending', 'active', 'handed_over', 'cancelled'));

ALTER TABLE public.vendor_projects ADD COLUMN IF NOT EXISTS approved_at timestamp with time zone;
ALTER TABLE public.vendor_projects ADD COLUMN IF NOT EXISTS approved_by uuid
    CONSTRAINT vendor_projects_approved_by_fkey REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.vendor_projects ADD COLUMN IF NOT EXISTS closed_at timestamp with time zone;
ALTER TABLE public.vendor_projects ADD COLUMN IF NOT EXISTS closed_by uuid
    CONSTRAINT vendor_projects_closed_by_fkey REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.vendor_projects ADD COLUMN IF NOT EXISTS closed_note text;

UPDATE public.vendor_projects SET approved_at = created_at
 WHERE approved_at IS NULL AND status IN ('active', 'handed_over');
