# Vendor fit-out v3: plan

Status: the screens are built as a localhost sample with made-up data. The backend part below is not built.

The source is the Projects Tracker template (sheets High Street, Mall, Checklist) and the requests of 30 Dec 2026. Vendor fit-out is part of the Project module, not a separate platform.

## How it works

1. **Ready for a PO.** A site appears once its GFC is approved and its initiation date is accepted. GFC approved, initiation, handover and launch dates show on the list before anything is opened.
2. **Issue PO.** The project team picks the site type, the brand and a vendor for each stage; one choice can fill all five. Vendors come from the list the business admin keeps. Dates and budget are filled in from the Project module.
3. **Dates.** Every stage and all 29 activities have real dates, counted from the project initiation date. Non-mall (the sheet calls it High Street) is 45 days, Mall is 60. These are the baseline and never move. Activities the sheet gives no duration share the dates of the timed row above them.
4. **Daily report.** Filled once a day, built on the sheet's activities.
   - It lists the work that should be under way, with baseline dates, current dates and a comment for each activity.
   - Work that is due but not finished must say how many more days it needs, and why. Every later activity, the handover and the launch then move by that much. The baseline stays beside them.
   - Finishing late moves later work back, and finishing early brings it forward. Activities on the same dates must all be finished before later work moves up.
   - A site is late only if its launch is past the baseline launch. A step that loses 3 days and another that saves 3 leave it on time. The days each step lost or saved, with the reasons, stay on record.
   - Progress is set per stage, up to what the stage is worth: 5, 40, 25, 20 and 10%. A stage is full only when all its activities are finished.
   - It keeps the fields of today's daily update: people on site, material received, blockers, comments, supervisor present, safety gear.
   - Days without a report show as gaps and can be filled in later, as things stood on that day. Today's report can be changed until the day ends.
5. **Payment.** People type the amount for a stage, paid to that stage's vendor. A stage's vendor can change until it is paid. Matrix works out its percentage of the project budget.
6. **Over the limit.** A stage's Progress % is also the most its payment may take of the budget. Above it, the screen shows by how much and offers **Inform business admin**. That is a notification only: nothing waits for approval.
   - Extra days and late finishes send the same kind of notification, one per daily report.
   - A notification stays open until the business admin closes it. The project team can see whether an over-limit one was closed.
7. **Checklist.** All 65 items, Projects' and NSO's, are ticked inside the Project module. Each tick keeps who and when.

Vendors do not sign in. `VENDOR_LOGIN_VISIBLE` in `frontend/src/router/routes.js` hides the vendor login, and the join codes and owner invite on the admin's Vendors page. The portal code stays. Unlike the sample, this part applies to production once merged: Blue Tokai staff who only have a vendor portal account will need a Matrix account first.

## Decisions needed

| # | Question | What the sample does |
| --- | --- | --- |
| 1 | The template's own payments break the limit rule. It pays 30% at stage 1 (limit 5%) and 20% at stage 5 (limit 10%). Is the limit per stage, or on the running total? On the running total only stage 1 is over: 30, 40, 60, 70, 90 against 5, 45, 70, 90, 100. | Per stage, as asked. Every standard 30% advance goes over. |
| 2 | The template pays 90% in total and names a retention release at step 5.5. Is the last 10% held back and tracked? | Not tracked. |
| 3 | Does the business admin still approve each PO? The rule was added so vendors saw only approved sites. | Yes, as today. Progress and payments open after approval. |
| 4 | Mall is 70 days in Matrix today and 60 in the template. | 60. |

## Building it for real

**Reuse.** `vendor_plan_phases` already holds days and weights per site type, so the five stages and their limits go there and stay editable by the business admin. `vendor_checklist_items` and its ticks hold the checklist. The daily report is saved as Blue Tokai's row in `vendor_daily_updates`, with stage progress in `vendor_update_progress`, so the progress curve and missed-report alerts keep working. The vendor list is the one in Business admin → Vendors.

**New.**

| Change | Why |
| --- | --- |
| `vendor_projects.plan` (jsonb) | A copy of the stages when the PO is issued. Editing the template later must not change the limits or dates of a site under way. Sites already running keep their six phases. |
| `vendor_update_activities` (daily update, activity, finished, extra days, comment) | What each report says about each activity. Current dates are worked out from these rows and the baseline, so nothing can drift apart. |
| Moved handover written to `project_reviews.expected_completion_date` | Project and NSO then see the same date as the fit-out tab. An audit row says who moved it and why. |
| `vendor_schedule.py` follows the moved dates | Today it only compares progress with the plan. `schedule`, `workOf`, `forecast` and `daysLate` in the sample's `plan.js`, with their tests, are the rules to port. |
| `vendor_project_stages` (project, stage, vendor) | A vendor for each stage. Today a site can have one open PO with one vendor (`create_project` refuses a second). Keeping one fit-out record per site, with vendors on its stages, keeps the daily report in one place. |
| `vendor_notices` (project, kind, text, sent by and on, closed by and on) | The business admin's notifications. They show in Business admin → Vendors until closed. |
| `vendor_stage_payments` (project, stage, amount, released by and on, informed by, on, amount and note) | One payment per stage. The server works out the percentage and the limit from its own budget, never from the browser. |
| `vendor_checklist_items`: a new kind, an owner (Projects, NSO or both) and with whom | The 65 items and whose they are. |
| GFC approval date in the site list response | It is already stored (`design_reviews.gfc_decided_at`); the list just does not return it. |

**Endpoints**, under the existing `/vendor-admin/projects/{id}`: `PUT daily-report/{date}` (today or a missed day; activities, progress and site details in one save), `PUT payments/{stage}`, `POST payments/{stage}/inform`, `PUT stages/{stage}/vendor`, `POST notices/{id}/close` (business admin only), `PUT checklist/{item}`. Project supervisors write, executives read. Every write leaves an audit row.

**Order of work.** Each step can ship alone.

1. Migration, template stages and checklist, with the copy onto new POs.
2. Payments with the limit check and the notice, tested at exactly the limit, one paisa over, and with no budget.
3. Daily report with baseline and moved dates, then the checklist endpoint.
4. Replace `sample.js` with the API calls, serve the new tab in production, and carry over the Allocation button and the closed POs from the current page.
5. The business admin's side: the notifications list, each opening its site.

## In the sample but not real yet

- The business admin's notifications show at the bottom of the site list, only for this sample. No email is sent.
- Changing a stage's vendor after the PO is approved takes effect at once. In the real build the new vendor's PO goes for approval, if question 3 keeps approvals.
- A finished activity cannot be reopened after its day has ended.
- "Sample: approve as business admin" stands in for the business admin's own screen.
- Wording of the checklist is lightly cleaned up from the sheet. "Rostary ordering" is read as "Roastery ordering".
- Items 62 to 65 name NSO Ops but no owner in the sheet; the sample gives them to NSO.
- Multiple payments per stage are not supported.

## Run it

`cd frontend && VITE_USE_MOCK=true npm run dev`, then open `http://localhost:5173/#/project/vendor-fitout`. A production build still serves the current page.
