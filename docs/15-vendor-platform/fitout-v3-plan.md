# Vendor fit-out v3: plan

Status: the screens are built as a localhost sample with made-up data. The backend part below is not built.

The source is the Projects Tracker template (sheets High Street, Mall, Checklist) and the request of 30 Dec 2026.

## How it works

1. **Ready for a PO.** A site appears once its GFC is approved and its initiation date is accepted. GFC approved, initiation, handover and launch dates show on the list before anything is opened.
2. **Issue PO.** The project team picks the vendor, site type and brand. Dates and budget are filled in from the Project module.
3. **Dates.** Every stage and activity date is counted from the initiation date. Moving that date moves all of them. High Street is 45 days, Mall is 60.
4. **Progress.** People set it per stage, up to what the stage is worth: 5, 40, 25, 20 and 10% of the project.
5. **Payment.** People type the amount for a stage. Matrix works out its percentage of the project budget.
6. **Over the limit.** A stage's Progress % is also the most its payment may take of the budget. Above it, the screen shows by how much and offers **Inform business admin**.
7. **Checklist.** All 65 items, Projects' and NSO's, are ticked inside the Project module. Each tick keeps who and when.

Vendors do not sign in. `VENDOR_LOGIN_VISIBLE` in `frontend/src/router/routes.js` hides the vendor login, and the join codes and owner invite on the admin's Vendors page. The portal code stays. Unlike the sample, this part applies to production once merged: Blue Tokai staff who only have a vendor portal account will need a Matrix account first.

## Decisions needed

| # | Question | What the sample does |
| --- | --- | --- |
| 1 | The template's own payments break the limit rule. It pays 30% at stage 1 (limit 5%) and 20% at stage 5 (limit 10%). Is the limit per stage, or on the running total? On the running total only stage 1 is over: 30, 40, 60, 70, 90 against 5, 45, 70, 90, 100. | Per stage, as asked. Every standard 30% advance will need the business admin informed. |
| 2 | Over the limit, is informing enough, or must the business admin approve before release? | Informing is offered; release is not blocked. |
| 3 | The template pays 90% in total and names a retention release at step 5.5. Is the last 10% held back and tracked? | Not tracked. |
| 4 | Does the business admin still approve each PO? The rule was added so vendors saw only approved sites. | Yes, as today. Progress and payments open after approval. |
| 5 | Mall is 70 days in Matrix today and 60 in the template. | 60. |

## Building it for real

**Reuse.** `vendor_plan_phases` already holds days and weights per site type, so the five stages and their limits go there and stay editable by the business admin. `vendor_checklist_items` and its ticks hold the checklist. Progress is saved as Blue Tokai's daily update, so delays, the progress curve and alerts keep working. The notice to the business admin goes through `notification_outbox`.

**New.**

| Change | Why |
| --- | --- |
| `vendor_projects.plan` (jsonb) | A copy of the stages when the PO is issued. Editing the template later must not change the limits or dates of a site under way. Sites already running keep their six phases. |
| `vendor_stage_payments` (project, stage, amount, released by and on, informed by, on, amount and note) | One payment per stage. The server works out the percentage and the limit from its own budget, never from the browser. |
| `vendor_checklist_items`: a new kind, an owner (Projects, NSO or both) and with whom | The 65 items and whose they are. |
| GFC approval date in the site list response | It is already stored (`design_reviews.gfc_decided_at`); the list just does not return it. |

**Endpoints**, under the existing `/vendor-admin/projects/{id}`: `PUT progress`, `PUT payments/{stage}`, `POST payments/{stage}/inform`, `PUT checklist/{item}`. Project supervisors write, executives read. Every write leaves an audit row.

**Order of work.** Each step can ship alone.

1. Migration, template stages and checklist, with the copy onto new POs.
2. Payments with the limit check and the notice, tested at exactly the limit, one paisa over, and with no budget.
3. Progress and checklist endpoints.
4. Replace `sample.js` with the API calls, serve the new tab in production, and carry over the Allocation button and the closed POs from the current page.
5. The business admin's side: the over-limit notice in Approvals, opening the site.

## In the sample but not real yet

- "Inform business admin" records the notice in Activity. No email is sent.
- "Sample: approve as business admin" stands in for the business admin's own screen.
- Wording of the checklist is lightly cleaned up from the sheet. "Rostary ordering" is read as "Roastery ordering".
- Items 62 to 65 name NSO Ops but no owner in the sheet; the sample gives them to NSO.
- Multiple payments per stage are not supported.

## Run it

`cd frontend && VITE_USE_MOCK=true npm run dev`, then open `http://localhost:5173/#/project/vendor-fitout`. A production build still serves the current page.
