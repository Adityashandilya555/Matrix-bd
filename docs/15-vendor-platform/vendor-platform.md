# Vendor platform

> Since 30 Dec 2026 the vendor login is hidden (`VENDOR_LOGIN_VISIBLE` in `frontend/src/router/routes.js`): vendors do not sign in, and Blue Tokai staff work from Project → Vendor fit-out. The portal described here is kept, not removed. What comes next is in `fitout-v3-plan.md`.

Outside fit-out vendor companies get real accounts inside the brand's tenant. They use the same welcome page and the same workspace code as Matrix users, then choose **Vendor login** and work in their own portal at `#/vendor`. The brand's Project team follows their sites from **Project → Vendor fit-out**, and the business admin configures the whole platform from **Business admin → Vendors**.

## Sign-in flow: the login fork

```text
#/welcome → Sign in → workspace-code dialog → GET /tenancy/branding (unchanged)
  #/login/<code>          choose Retail login or Vendor login
  #/login/<code>/retail   Matrix sign-in, unchanged → module home
  #/login/<code>/vendor   POST /auth/login {…, platform: "vendor"} → token role "vendor" + vendor_id → #/vendor
```

- **One workspace code:** there is no separate vendor code. Vendor accounts are vendor-role users of the tenant.
- **Blue Tokai people with a Matrix account:** a Project supervisor or executive who is allocated to a vendor site signs in on the Vendor side with their usual email and password. That session runs as `client_staff` with no `vendor_id`, reaches only the portal, and stays a portal session on refresh. Their Matrix session is separate and unchanged. Taking them off their last site, or out of Project, ends the portal session on its next request.
- **Retail unchanged:** the Retail side sends no `platform`, so its requests and every Matrix response are the same as before the fork. `/tenancy/branding` and the password setup and reset routes are byte-identical to `main`.
- **Wrong side:**
  - A vendor account on the Retail side is refused with "Go back and choose Vendor login". `/auth/login/check` reports `vendor_account` to the page, which links to the Vendor side.
  - A Matrix user with no allocated site reads as "not registered as a vendor" on the Vendor side, with a link to Retail.
- **Unknown codes:** both sides share `_unknown_code_reply`: the soft 202 for legacy short codes, 404 otherwise.
- **Vendor gates:** an active vendor company, not pending, and a password. The first password is set through the normal first-sign-in step.
- **Password resets:** vendor reset requests go to the same platform-admin queue as Matrix ones.
- **Refresh:** `/auth/refresh` keeps the `vendor_id` and refuses a suspended vendor.
- **Old links:** an unknown side, such as `/login/<code>/x`, returns to the chooser. Old `/login/<code>` links land on the chooser.

> **Source of Truth**
> - `backend/app/routers/auth.py` — `login`, `_vendor_login`, `_unknown_code_reply`, `_refuse_vendor_account`, `_side_mismatch`, `login_check`, `signup_vendor`, `refresh`.
> - `backend/app/services/auth_repo.py` — `get_vendor_join_code`, `get_vendor_link`, `get_portal_link`.
> - `frontend/src/modules/landing/BrandedLoginPage.jsx` — `SideChooser`, `LoginPanel platform`, `routeFromToken`; route `/login/:code/:side?` in `frontend/src/router/AppRouter.jsx`.

## Starting from an empty database

No vendor data exists until a business admin creates it:

1. Business admin → **Vendors** → add the company. It gets two short codes (`ABC-1234`): a vendor team code and a Blue Tokai team code.
   Its record (vendor code, zone, contact person, phone, email, GSTIN, PAN, registered address) and head-counts open from **Details** on its card. The contact email is not a sign-in. The API returns the contact, PAN, zone, vendor code and address to the business admin only (`list_vendors`, `details`).
2. Invite its owner by email. The account is approved, with no password yet.
3. The owner enters the workspace code, chooses **Vendor login** and creates a password at first sign-in.
4. The owner shares the vendor team code with their site staff; the business admin shares the Blue Tokai team code with site staff who have no Matrix account. Both join on the Vendor side's **Join** tab.
5. Vendor staff are approved by the owner or the business admin, depending on the admission mode. Blue Tokai staff are always approved by the business admin.
6. Once the executive has accepted the site's project start date, a project supervisor allocates the site from **Project → Vendor fit-out**.
7. The business admin approves the PO in **Vendors → Approvals**, and the site appears in the vendor owner's portal (see [A PO, from request to end](#a-po-from-request-to-end)).
8. People are put on the site: Blue Tokai people with the **Allocation** button, the vendor's site staff by their owner on the portal's **Team** page (see [Who sees which site](#who-sees-which-site)).

Plan templates are seeded on the tenant's first read. Every screen has an empty state until then.

## The portal is view only

Nobody enters site data in the vendor portal, neither the vendor team nor Blue Tokai people. They see each site's dates, phases, progress curve, initiation details, checklists, change history and daily-update log.

- **On the server:** the routes that used to accept a site, save initiation, tick a checklist or file a daily update answer 403 (`read_only`). `test_vendor_scope.py` fails if a new portal route accepts site data.
- **Still managed in the portal:** the owner's Team page (code, joining, which staff see which sites). That is access, not site data.
- **Until the Project module takes over data entry**, no screen can accept a site, fill initiation or file an update. The rules are kept in `accept_po`, `save_initiation` and `submit_today` for it to call. Meanwhile a site not yet accepted stays that way, and active sites collect missed days and turn late. The alert emails are off by default so nobody is chased for data they cannot enter; set `VENDOR_WATCH_INTERVAL_SECS=3600` when the Project screens ship.

> **Source of Truth**
> - `backend/app/routers/vendor_portal.py` — `read_only`; `frontend/src/modules/vendor-portal/VendorSite.jsx`.

## Access boundary

| Rule | Where |
| --- | --- |
| A vendor token reaches only `/vendor/*` and `/auth/*`; everything else gets 403 | `_assert_vendor_scope` in `get_current_user`, keyed on `real_role`, after `db.rollback()` |
| The vendor link is re-read on every request. A suspended vendor is signed out on its next request. | `_load_vendor_link` |
| `X-Override-*` headers never change a vendor session | `_apply_workspace_override` has no vendor branch; the frontend interceptors skip the headers for vendor tokens |
| Vendor portal routes need the real vendor role, so business admins and observers cannot drive them | `require_real_role(Role.VENDOR)` in `backend/app/routers/vendor_portal.py` |
| Portal queries are limited by the signed-in person, never by a request value: an owner by their company, everyone else by the sites allocated to them. Any other site is a 404. | `_portal_scope` in `backend/app/services/vendor_project_service.py` |
| The Matrix pending queue and assign-role ignore vendor signups | `backend/app/routers/users.py` |
| Vendor users do not count as workspace seats | `tenancy_service.get_workspace_info` |
| A vendor token never enters the Matrix shell | `RequireAuth`, `homeForRoleModule`, `homeForSession` send it to `/vendor` |

> **Source of Truth**
> - `backend/app/core/deps.py` — `_load_vendor_link`, `_assert_vendor_scope`.
> - `backend/tests/test_vendor_scope.py`, `backend/tests/test_observer_readonly.py`.

## Admission

| Admission mode (Settings) | Owners | Site staff |
| --- | --- | --- |
| `owner_approves_staff` (default) | Business admin invites or approves | The vendor owner approves on the portal's Team page |
| `admin_approves_all` | Business admin | Business admin, in Vendors → Approvals |
| Either mode, Blue Tokai team code | — | Business admin only (role `client_staff`); the owner never sees these requests |

- **Owner invites:** the business admin invites an owner directly (Vendors → Invite an owner). The owner sets a password at first sign-in.
- **Staff joining:** people join on the login page's Join tab with one of the company's two codes. The **vendor team code** (`vendor_codes.kind = 'staff'`) makes a `site_supervisor`; the **Blue Tokai team code** (`kind = 'client'`) makes a `client_staff`.
  - A request is an inactive `users` row plus a `vendor_users` link, like the Matrix signups.
- **Codes:** codes are three letters of the vendor's name and four digits, unique per workspace among live codes. Codes issued before fit-out v2 keep working until rotated. A code must belong to the workspace whose login page is used. It is rotated revoke-then-insert. A rotated code stops working at once, and existing accounts are unaffected.

> **Source of Truth**
> - `backend/app/services/vendor_service.py` — `approver_for`, `decide_pending`, `rotate_code`, `invite_owner`.
> - `backend/tests/test_vendor_admission.py`.

## Who sees which site

Access is per site, in `vendor_project_members`. One person can be on sites of several vendors, and sees them all on one page.

| Person | Sees | Chosen by |
| --- | --- | --- |
| Vendor owner | Every site of the company | — |
| Vendor site supervisor | The sites picked for them; none at first | The vendor owner, on the portal's Team page |
| Blue Tokai person: Project supervisor, Project executive, or site staff who joined with the Blue Tokai code | The sites allocated to them, from any vendor | The business admin or a Project supervisor, with the **Allocation** button |

**Who may allocate Blue Tokai people**, set per vendor by the business admin (`vendors.handler_choice`):

| Choice | Business admin | Project supervisor | Project executive |
| --- | --- | --- | --- |
| **Project supervisors and me** (default) | Anyone | Anyone in Project, on any of the vendor's sites | No one |
| **Only me** | Anyone | Executives and site staff, on sites the supervisor is on | No one |

**Where:** the **Allocation** button on Business admin → Vendors → Ongoing fit-outs and on Project → Vendor fit-out (supervisors), or **Allocate** on one site. The **Needs allocation** filter lists the open sites with nobody on them.

**Bell:** the Matrix header shows a bell to anyone allocated to a vendor site, saying where each site stands on daily updates. It is computed live and links to the Vendor login in a new tab. It asks nobody to file anything: the portal is view only.

> **Source of Truth**
> - `backend/app/services/vendor_allocation_service.py` — `may_allocate`, `set_staff_sites`; `my_allocated_sites` in `vendor_project_service.py`.
> - `frontend/src/modules/vendor-portal/SiteAllocations.jsx`, `frontend/src/modules/shared/chrome/VendorSitesBell.jsx`.
> - `backend/tests/test_vendor_allocation_pg.py`.

## What a workspace can customise

| Setting | Effect |
| --- | --- |
| Admission mode | Who approves new vendor people |
| Daily update cutoff, time zone | When an update counts as late, and when a missing one counts as missed |
| Mall and non-mall templates | Length (defaults: non-mall 45 days, mall 70 days) and phases — name, start and end day, weight (weights total 100) — set separately in Vendors → Templates |
| Mobilisation checklists | The vendor's items and the Blue Tokai items, each with a visibility: Everyone, Blue Tokai team only, or Vendor team only |
| Portal title, accent colour, logo, welcome text, support contact | What vendors see in their portal |

- **Starting values:** templates are seeded from the demo's plan on a tenant's first read.
- **Progress:** every progress, status and forecast figure is computed on the server from these templates.
- **Delay:** the delay is the larger of the schedule slip and the days past the target, so it keeps growing until handover.

> **Source of Truth**
> - `backend/app/domain/vendor_schedule.py` — `compute`, `validate_phases`; `backend/tests/test_vendor_schedule.py`.
> - `frontend/src/modules/business-admin/vendors/VendorsTab.jsx`.

## Fit-out v2: allocating and running a site

The plan is `docs/15-vendor-platform/fitout-v2-plan.md`. The rows on accepting, initiation and daily updates are the service's rules. No screen reaches them at the moment, because [the portal is view only](#the-portal-is-view-only).

| Rule | Where |
| --- | --- |
| The site is picked by search (CA code, site name, city): **Project pipeline** or **All sites**, including sites with no CA code. Name, city and model fill in from BD. | `site_options`, `GET /vendor-admin/site-options` |
| A site can be allocated only after its project start date is accepted. Otherwise the form shows **Accept start date**, and the API answers 409. | `_start_not_accepted`, `StartGate` |
| The planned start date defaults to the accepted project start date. Changing it here also moves the project start date, which stays accepted. Once updates exist it is locked. | `_sync_project_start`, `PATCH /vendor-admin/projects/{id}/start-date` |
| The approved budget (GFC budget approved by the business admin) replaces the PO number and value. Brand is BTC or GOT. | `create_project` |
| The vendor team accepts the site but no longer picks the date. It fills in people and delivery plan and ticks vendor items. | `accept_po`, `save_initiation` |
| Once the supervisor, phone, crew size and delivery plan are all saved, initiation is locked for the vendor: it shows values, not inputs. From then on only Blue Tokai people on the site change the details and either checklist. They cannot blank a detail. | `initiation_locked`, `save_initiation` |
| Every initiation change is kept with who, when, from and to. The vendor, Blue Tokai people, Project and the business admin see the list under the Initiation tab, which is highlighted until opened. A change to a checklist item is shown only to those who can see the item. | `_change_initiation`, `_initiation_history` (`audit_logs`, action `vendor_initiation_changed`), `FitoutTabs` |
| Each side files its own daily report (`vendor_daily_updates.side`). Blue Tokai's counts for progress; the vendor's counts on a day Blue Tokai filed none, and a day is missed only when neither side filed. Only Blue Tokai people tick Blue Tokai items. | `submit_today`, `_counted`, `audience_for` |
| A phase is late when the day is past its end day and it is under 100%. Late phases and a missing daily update flag the site for attention. | `vendor_schedule.phase_delays`, `_flags` |

**Where the flags show:** the vendor portal home (vendor and Blue Tokai staff), Project → Vendor fit-out, Business admin → Vendors → Ongoing fit-outs, and the business admin's Sites list, where clicking a site opens its fit-out status. Every list has Mall / Non-mall / Needs attention filters; the two Blue Tokai boards also have a search box and the Waiting for approval, Needs allocation and Closed filters.

## A PO, from request to end

A site's PO is one `vendor_projects` row. The vendor portal shows it only while it is `active` or `handed_over`.

| Status | Meaning | Next |
| --- | --- | --- |
| `pending` | A Project supervisor allocated the site. The vendor sees nothing. | The business admin approves it, changes the vendor, or sends it back |
| `active` | Approved: the vendor has the site, and their time to accept it counts from the approval. A business admin's own allocation starts here. | Change vendor, or roll back |
| `handed_over` | Finished | — |
| `cancelled`, `approved_at` empty | Sent back to Project, with the reason. Stays on the board until the site is allocated again. | Allocate again |
| `cancelled`, `approved_at` set | Rolled back, or moved to another vendor. Listed under **Closed** with the reason and its updates. | Allocate again |

- **Who decides:** only the business admin, on the site's page in Ongoing fit-outs or in **Vendors → Approvals**, which lists POs and people joining together, each with a tag. The Vendors item and the Approvals tab show how many wait for them.
- **Closing a PO** takes everyone off the site, so a Blue Tokai person whose only site it was can no longer sign in on the Vendor side.
- **Changing the vendor** closes the PO and opens a new, approved one. The new vendor starts with empty initiation details and never sees the previous one's people, history or updates. Blue Tokai people stay on the site.
- **Start date of the new vendor:** the project start date follows it only while no daily update was ever filed for the site, under any vendor.

> **Source of Truth**
> - `backend/app/services/vendor_project_service.py` — `approve_po`, `close_po`, `change_vendor`, `_portal_scope`, `waiting_pos`.
> - `frontend/src/modules/vendor-portal/PoActions.jsx`, `FitoutBoard.jsx`; `ApprovalsPanel` in `VendorsTab.jsx`.
> - `backend/tests/test_vendor_po_approval_pg.py`.

**Scheduler:** `vendor_watch_service.scan_all` runs every `VENDOR_WATCH_INTERVAL_SECS` (off by default, `3600` for hourly). A new flag is stored once per site, kind and day in `vendor_alerts`, and emails the business admins, the vendor's owner and the Blue Tokai people on that site.

> **Source of Truth**
> - `backend/app/services/vendor_project_service.py`, `backend/app/services/vendor_watch_service.py`.
> - `backend/tests/test_vendor_fitout_v2.py`, `frontend/src/modules/vendor-portal/__tests__/VendorFitout.test.jsx`.

## Data

The migration `backend/database/migrations/20261104_vendor_platform_foundation.sql` adds:

- `vendors`, `vendor_users`, `vendor_codes`
- `vendor_settings`, `vendor_plan_phases`, `vendor_checklist_items`
- `vendor_projects`, `vendor_project_checks`
- `vendor_daily_updates`, `vendor_update_progress`

It also widens `users.role` with `vendor`. Every statement is idempotent.

The migration `backend/database/migrations/20261214_vendor_fitout_v2.sql` adds the `client` code kind and a code per vendor, the `client_staff` role, checklist `visibility`, `vendor_projects.budget_amount` and `model` (PO number and value become optional), the 70-day mall template for workspaces still on the old default, and `vendor_alerts`. It is idempotent too.

The migration `backend/database/migrations/20261215_vendor_site_allocation.sql` adds `vendor_project_members`, `vendors.handler_choice` and an index for the initiation history. People who were already active keep the sites they had: they are put on every site of their vendor once, when the table is first created.

## Not in this phase

- Quality gates and inspections, snags, the hindrance sign-off register, handover, payment milestones and penalties, and scorecards. Blockers typed in daily updates are recorded and shown, but not routed for sign-off.
- Photo uploads on daily updates. Push notifications; flags are shown on screen and in the header bell, and sent by email.
