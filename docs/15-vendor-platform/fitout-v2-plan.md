# Vendor fit-out v2 — plan

> The original plan, kept for its reasons. Since then the vendor portal became view only and both sides' daily reports are kept; `vendor-platform.md` describes what is built.

The request, in the order it was asked, and how each part is built. Assumptions are marked.

## 1. Joining: two short codes, each approved by whoever issued it

| Code | Who sees it | Who joins with it | Joins as | Who approves |
| --- | --- | --- | --- | --- |
| **Vendor team code** | Business admin (Vendors tab) and the vendor owner (portal → Team) | The vendor's own site staff | `site_supervisor` | The vendor owner (or the business admin when Settings → Admission says "You approve everyone") |
| **Blue Tokai team code** (new) | Business admin only | Blue Tokai employees responsible for that vendor's sites | `client_staff` (new) | The business admin. The vendor never sees or approves them. |

- Codes are short: three letters from the vendor's name and four digits, e.g. `SHR-4827`. Both kinds use the same shape; the server knows which is which.
- A short code is safe here: joining also needs the workspace code (64-bit), the endpoint is rate-limited to 5 tries per 5 minutes, and every join still needs an approval. Codes are now unique **per workspace** (the join lookup is already scoped to the workspace), not across all workspaces.
- Existing long codes keep working until rotated. Every vendor gets a Blue Tokai team code by migration.

## 2. Issuing work to a vendor (Project → Vendor fit-out)

The "Issue a PO" form changes:

- **Site search** replaces the free-text CA code. It searches CA code, site name and city, like BD's search box, with two chips: **Project pipeline** (sites in the Project module) and **All sites** (every site, including ones with no CA code yet). Picking a site fills **site name, city and model** from BD.
- **Budget** replaces PO number and PO value: the **approved GFC budget** (`site_budgets`, phase `gfc`, status `approved` — the one the business admin approves in Project Excellence; not the capex estimate). Read-only; stored on the project when issued.
- **Planned start** fills from the **project start date** (`project_reviews.initialization_date`) once it is accepted (`initialization_status = 'approved'`).
- **No PO before the start date is accepted.** If the date is only proposed, the form says so and offers **Accept start date** (the existing Project-module accept action; supervisors and business admins may use it). If no date is set, or it was rejected, the form points to the Project module. The server refuses a PO the same way.
- **Changing the start date** in the form (or later, from the site's detail panel) also moves the project start date in the Project module, with an audit row. One date, two places, always equal. The vendor accepts the PO but no longer changes the date.
- **Brand** is a choice: **BTC** or **GOT** (assumption: "GOT team" → "GOT").
- **Site type** stays Mall / Non-mall. The site list gets **All / Mall / Non-mall** filter chips.

Schema: `vendor_projects.budget_amount` (new), `model` (new); `po_number` and `po_value` become optional (old rows keep theirs); the PO date is the issue date, and the start may be before it.

## 3. Timelines

- **Non-mall: 45 days**, phases unchanged (D1–3, D4–15, D14–25, D22–37, D35–41, D42–45).
- **Mall: 70 days**: D1–4, D5–20, D20–35, D35–55, D55–63, D63–70, same weights (5/25/20/30/12/8). (Assumption: the second list in the request is the mall plan — it ends on day 70.)
- Each plan stays editable separately in Business admin → Vendors → Templates; the programme length now sits on each template card.
- Migration moves every workspace still on the old 40-day mall default to the new 70-day plan. A workspace that customised its mall plan is left alone.

## 4. Daily updates: Blue Tokai staff only

- Only `client_staff` (Blue Tokai employees who joined with the Blue Tokai team code) submit the daily update, one per day. Vendor owners and their staff see the log but cannot submit.

## 5. Delays and highlighting

- **Phase delay:** a phase past its end day and not at 100% is delayed by the days since its end day. Shown in the phase table (red, "N days late") on every view.
- **Attention flags** per site: `update_missing` (a day without an update) and `phase_delayed`. A flagged site is highlighted:
  - vendor portal home (vendor team and Blue Tokai staff of that vendor),
  - Project → Vendor fit-out,
  - business admin: Sites tab (ongoing sites show a fit-out chip, and the site drawer shows the fit-out status, phases and checklist) and a new **Vendors → Ongoing fit-outs** list.
- Highlighting is computed on every read, so it is never stale.
- **Scheduler:** a background loop (hourly) records each new flag once per site per day in `vendor_alerts` and queues an email through the existing `notification_outbox` to the business admins, the vendor's Blue Tokai staff and the vendor owner. It starts with the app; `VENDOR_WATCH_INTERVAL_SECS=0` turns it off.

## 6. Checklists and who sees them

- Each checklist item gets a **visibility** the business admin sets in Templates: **Everyone**, **Blue Tokai team only**, or **Vendor team only**. Business admins always see every item.
- Defaults: vendor items → Everyone; Blue Tokai items → Blue Tokai team only. So by default the vendor and their staff see only the vendor checklist, and Blue Tokai staff and the business admin see both with status.
- The vendor team ticks vendor items; Blue Tokai staff tick Blue Tokai items in the portal.

## Out of scope

Push/in-app notification UI (emails go through the existing outbox; the screens highlight live), editing a vendor project after issue other than its start date.
