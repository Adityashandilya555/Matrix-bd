# Vendor fit-out v3: plan

Status: the screens are built as a localhost sample with made-up data. The backend part below is not built.

The source is the Projects Tracker template (sheets High Street, Mall, Checklist) and the requests of 30 Dec 2026. Vendor fit-out is part of the Project module, not a separate platform.

## How it works

1. **Template.** The business admin keeps one template: the stages with their progress limit and planned payment, the activities with their days for each site type, the checklist, and the questions of the daily report. It starts as the Projects Tracker sheet, and can go back to it.
   - Every save is a new version. A PO keeps the version it was issued with, so an edit never moves the dates or limits of a site under way.
   - It cannot be saved unless the progress limits total 100% and every stage has dates for both site types.
2. **Ready for a PO.** A site appears once its GFC is approved and its initiation date is accepted. GFC approved, initiation, handover and launch dates show on the list before anything is opened.
3. **Issue PO.** The project team picks the site type, the brand and a vendor for each stage; one choice can fill all five. Vendors come from the list the business admin keeps. Dates and budget are filled in from the Project module.
   - The **project supervisor** approves every PO. A project executive can prepare one and send it for approval. A PO the supervisor issues is approved as it is issued.
   - The supervisor can send a PO back with a reason. The site returns to the ones ready for a PO, with the reason beside it.
   - Daily reports and payments open once the PO is approved.
4. **Dates.** Every stage and activity has real dates, counted from the project initiation date. By default non-mall (the sheet calls it High Street) is 45 days and mall is 60. These are the baseline and never move. Activities without days share the dates of the timed row above them.
5. **Daily report.** Filled once a day, built on the sheet's activities.
   - It lists the work that should be under way, with baseline dates, current dates and a comment for each activity.
   - Work that is due but not finished must say how many more days it needs, and why. Every later activity, the handover and the launch then move by that much. The baseline stays beside them.
   - Finishing late moves later work back, and finishing early brings it forward. Activities on the same dates must all be finished before later work moves up.
   - A site is late only if its launch is past the baseline launch. A step that loses 3 days and another that saves 3 leave it on time. The days each step lost or saved, with the reasons, stay on record.
   - Progress is set per stage, up to what the stage is worth: 5, 40, 25, 20 and 10% by default. A stage is full only when all its activities are finished.
   - The template's own questions follow. They start as today's daily update: people on site, material received, blockers, comments, supervisor present, safety gear.
   - Days without a report show as gaps and can be filled in later, as things stood on that day. Today's report can be changed until the day ends.
6. **Payment.** People type the amount for a stage, paid to that stage's vendor. A stage's vendor can change until it is paid. Matrix shows the template's planned payment and works out the percentage of the project budget.
7. **Over the limit.** A stage's Progress % is also the most its payment may take of the budget. Above it, the screen shows by how much and offers **Inform business admin**. That is a notification only: nothing waits for approval.
   - Extra days and late finishes send the same kind of notification, one per daily report.
   - A notification stays open until the business admin closes it. The project team can see whether an over-limit one was closed.
8. **Checklist.** All items, Projects' and NSO's (65 by default), are ticked inside the Project module. Each tick keeps who and when.

## What the business admin sees

Vendor fit-out in the business admin's portal opens on **Sites**. The business admin approves nothing there.

- **Four figures.** Paid to vendors against the budget of the approved POs, the budget left, how much went over stage limits, and how many of the sites at work are late. The last two filter the list.
- **One card per site**, latest first: its status, how far each stage is, work done, paid, any amount over a limit, and the handover date. A site without an approved PO shows its budget and the steps GFC drawings, initiation date and PO instead. The same list is there as a table, with filters and a search.
- **Site status** compares work done with what was paid, site by site.
- **A site opens in a drawer** with its stages, dates and latest report. `&site=` in the address opens it directly.
- **Template**, **Vendors** (with the total paid to each) and **Notifications** are the other tabs.

Until a report says how many days late work needs, the dates shown count each overdue day, so a site's dates always agree with its "days late".

Vendors do not sign in. `VENDOR_LOGIN_VISIBLE` in `frontend/src/router/routes.js` hides the vendor login, and the join codes and owner invite on the admin's Vendors page. The portal code stays. Unlike the sample, this part applies to production once merged: Blue Tokai staff who only have a vendor portal account will need a Matrix account first.

## Decided, 30 December 2026

| # | Rule | In the sample |
| --- | --- | --- |
| 1 | A stage's limit is a share of the entire allocated budget, checked per stage. Every standard 30% advance goes over the first stage's 5%. | Yes |
| 2 | The last 10% is held back and released by the project supervisor at handover. | Next, with the site drawer |
| 3 | Progress is recorded on each task of the open stage. Tasks count equally unless the template gives them other weights. | Next, with the site drawer |
| 4 | A finished stage goes to the project supervisor, who approves it or sends it back. The next stage's work does not wait. | Next, with the site drawer |
| 5 | Every payment is a request that the project supervisor approves or sends back with a reason. | Next, with the site drawer |
| 6 | The supervisor allocates an executive to each site, who fills in its daily updates. The business admin reads them from the site. | Next, with the site drawer |
| 7 | GFC and initiation dates come from the existing system and cannot be edited here. | For the business admin. The project page still has a form to change the initiation date; it goes with the site drawer |

## Building it for real

**Reuse.** The template editor takes the place of the phase and checklist editors in Business admin → Vendors → Templates. The daily report is saved as Blue Tokai's row in `vendor_daily_updates`, with stage progress in `vendor_update_progress`, so the progress curve and missed-report alerts keep working. The vendor list is the one in Business admin → Vendors.

**New.**

| Change | Why |
| --- | --- |
| `vendor_fitout_templates` (version, body, saved by and on) | One row per save, never edited. The first row is the sheet. It replaces `vendor_plan_phases` and `vendor_checklist_items` for new POs; sites already running keep their six phases. |
| `vendor_projects.template_version` | The version the PO was issued with. Dates, limits, checklist and questions all come from it. |
| `vendor_daily_updates.answers` (jsonb) | Answers to the questions the business admin adds. The present six keep their columns. |
| `vendor_update_activities` (daily update, activity, finished, extra days, comment) | What each report says about each activity. Current dates are worked out from these rows and the baseline, so nothing can drift apart. |
| Moved handover written to `project_reviews.expected_completion_date` | Project and NSO then see the same date as the fit-out tab. An audit row says who moved it and why. |
| `vendor_schedule.py` follows the moved dates | Today it only compares progress with the plan. `schedule`, `workOf`, `forecast` and `daysLate` in the sample's `plan.js`, with their tests, are the rules to port. |
| `vendor_project_stages` (project, stage, vendor) | A vendor for each stage. Today a site can have one open PO with one vendor (`create_project` refuses a second). Keeping one fit-out record per site, with vendors on its stages, keeps the daily report in one place. |
| `vendor_notices` (project, kind, text, sent by and on, closed by and on) | The business admin's notifications. They show in Business admin → Vendors until closed. |
| `vendor_stage_payments` (project, stage, amount, released by and on, informed by, on, amount and note) | One payment per stage. The server works out the percentage and the limit from its own budget, never from the browser. |
| `vendor_fitout_checks` (project, item, ticked by and on) | The ticks. Item texts and owners come from the template version. |
| PO approval moves to the project supervisor: `vendor_projects.sent_back_by`, `sent_back_on`, `sent_back_reason`, and the approve call checks for a project supervisor | Today the business admin approves (`vendor_projects` approval). Executives get the right to create a PO that waits. The Vendors queue in the business admin's portal goes away. |
| `GET /vendor-admin/fitout-sites` | One read for the business admin's page: every site with its stages, payments, latest report and open notices. Totals are worked out on the server. |
| GFC approval date in the site list response | It is already stored (`design_reviews.gfc_decided_at`); the list just does not return it. |

**Endpoints.** `GET /vendor-admin/fitout-template`, and `POST` to save a new version (business admin only; the server runs the same checks as `problems` in the sample's `template.js`). The rest are under the existing `/vendor-admin/projects/{id}`: `POST approve` and `POST send-back` (project supervisor only), `PUT daily-report/{date}` (today or a missed day; activities, progress and site details in one save), `PUT payments/{stage}`, `POST payments/{stage}/inform`, `PUT stages/{stage}/vendor`, `POST notices/{id}/close` (business admin only), `PUT checklist/{item}`. Project supervisors write; executives read, and can create a PO that waits for approval. Every write leaves an audit row.

**Order of work.** Each step can ship alone.

1. Migration, the template editor with the version kept on new POs, and PO approval by the project supervisor.
2. Payments with the limit check and the notice, tested at exactly the limit, one paisa over, and with no budget.
3. Daily report with baseline and moved dates, then the checklist endpoint.
4. Replace `sample.js` with the API calls, serve the new tab in production, and carry over the Allocation button and the closed POs from the current page.
5. The business admin's side: the Sites page with costs, and the notifications list.

## In the sample but not real yet

- The business admin's side opens at `#/business-admin-preview?tab=vendors`, without signing in and in development only. No email is sent.
- Changing a stage's vendor after the PO is approved takes effect at once. Only the project supervisor can change it, so it needs no second approval.
- A finished activity cannot be reopened after its day has ended.
- The sample signs in as the same person for both roles. "View as" at the bottom left switches between supervisor and executive.
- Wording of the checklist is lightly cleaned up from the sheet. "Rostary ordering" is read as "Roastery ordering".
- Items 62 to 65 name NSO Ops but no owner in the sheet; the sample gives them to NSO.
- Multiple payments per stage are not supported.

## Run it

`cd frontend && VITE_USE_MOCK=true npm run dev`, then open `http://localhost:5173/#/project/vendor-fitout` and `http://localhost:5173/#/business-admin-preview?tab=vendors`. A production build still serves the current page.
