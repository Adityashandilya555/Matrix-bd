-- 20261215 — Who works on which vendor site, and the index behind the
-- initiation change history.
--
-- 1. vendor_project_members: one row per person allocated to a vendor site.
--    Blue Tokai people (Project supervisors and executives with their Matrix
--    account, and staff who joined with a Blue Tokai code) see exactly the
--    sites they are allocated, across vendors. A vendor's own staff see the
--    sites their owner chose for them; the owner sees every site of the company.
-- 2. vendors.handler_choice: who picks the Blue Tokai people of a vendor's
--    sites. 'project' is the Project supervisors (and the business admin);
--    'admin' keeps it with the business admin.
-- 3. Initiation changes live in audit_logs (action 'vendor_initiation_changed'),
--    read per vendor project; the partial index keeps that read cheap.
--
-- Additive: the release before this one ignores all of it.

CREATE TABLE IF NOT EXISTS public.vendor_project_members (
    project_id   uuid NOT NULL,
    user_id      uuid NOT NULL,
    tenant_id    uuid NOT NULL,
    assigned_by  uuid,
    assigned_at  timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT vendor_project_members_pkey PRIMARY KEY (project_id, user_id),
    CONSTRAINT vendor_project_members_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.vendor_projects(id) ON DELETE CASCADE,
    CONSTRAINT vendor_project_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE,
    CONSTRAINT vendor_project_members_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE,
    CONSTRAINT vendor_project_members_assigned_by_fkey FOREIGN KEY (assigned_by) REFERENCES public.users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_vendor_project_members_user ON public.vendor_project_members (user_id);

-- People who already work in the portal keep every site they could open until
-- now. Runs only into an empty table, so a re-run never gives back a site that
-- was taken away since.
INSERT INTO public.vendor_project_members (project_id, user_id, tenant_id)
SELECT p.id, vu.user_id, p.tenant_id
  FROM public.vendor_projects p
  JOIN public.vendor_users vu ON vu.vendor_id = p.vendor_id AND vu.vendor_role IN ('site_supervisor', 'client_staff')
  JOIN public.users u ON u.id = vu.user_id AND u.is_active
 WHERE NOT EXISTS (SELECT 1 FROM public.vendor_project_members)
ON CONFLICT DO NOTHING;

ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS handler_choice text NOT NULL DEFAULT 'project';
ALTER TABLE public.vendors DROP CONSTRAINT IF EXISTS chk_vendors_handler_choice;
ALTER TABLE public.vendors ADD CONSTRAINT chk_vendors_handler_choice CHECK (handler_choice IN ('admin', 'project'));

CREATE INDEX IF NOT EXISTS idx_audit_logs_vendor_initiation
    ON public.audit_logs (entity_id, created_at) WHERE action = 'vendor_initiation_changed';
