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
   - The supervisor allocates a project executive to the site when approving or issuing, and can change it later. Their name is on the site everywhere it is listed or opened, for the project team and the business admin, and searching it shows all their sites.
   - Daily updates and payments open once the PO is approved.
   - GFC and initiation dates come from the project's own records. Nothing here can change them.
4. **Dates.** Every stage and activity has real dates, counted from the project initiation date. By default non-mall (the sheet calls it High Street) is 45 days and mall is 60. These are the baseline and never move. Activities without days share the dates of the timed row above them.
5. **Daily update.** Filled in once a day by the site's allocated executive. Everyone else reads it: it opens from the "Daily updates" button on the site, never by itself.
   - It lists the activities that should be under way. For each, the executive says how much is done so far, 0 to 100%.
   - A stage's progress is the average of its activities. They count equally unless the template gives them other weights. A stage adds up to what it is worth: 5, 40, 25, 20 and 10% by default.
   - Work that is due but not finished must say how many more days it needs, and why. Every later activity, the handover and the launch then move by that much. The baseline stays beside them.
   - Finishing late moves later work back, and finishing early brings it forward. Activities on the same dates must all be finished before later work moves up.
   - A site is late only if its launch is past the baseline launch. A step that loses 3 days and another that saves 3 leave it on time. The days each step lost or saved, with the reasons, stay on record.
   - The template's own questions follow: people on site, material received, blockers, comments, supervisor present, safety gear.
   - Days without an update show as gaps and can be filled in later, as things stood on that day. Today's can be changed until the day ends.
6. **Finished stage.** Once every activity is at 100%, the stage goes to the project supervisor, who approves it or sends it back with a reason. The executive puts it right and sends it again. The next stage's work does not wait.
7. **Payment.** One payment per stage, to that stage's vendor. The vendor cannot change once the stage is finished or a payment is asked for.
   - The **executive** types the amount and asks. The **project supervisor** approves it, then the **business admin** approves and releases it. Nothing counts as paid before that.
   - Either of them can send it back with a reason. The executive changes it and asks again, and it starts from the supervisor.
   - A stage's Progress % is also the most its payment may take of the budget. Above it, the executive must say why, and a notification goes to the business admin when the supervisor approves. It stays open until the business admin closes it. Extra days and late finishes send the same kind of notification, one per update.
   - The last 10% (whatever the planned payments leave of 100%) is held back. It cannot be spent on the stages, and is asked for the same way once every stage is approved.
8. **Checklist.** All items, Projects' and NSO's (65 by default), are ticked inside the Project module. Each tick keeps who and when.

## What the business admin sees

Vendor fit-out in the business admin's portal opens on **Sites**. Payments the project supervisor has approved wait for the business admin there, with **Approve and release** or **Send back**. POs and finished stages stay with the project supervisor.

- **Four figures.** Paid to vendors against the budget of the approved POs, the budget left, how much went over stage limits, and how many of the sites at work are late. The first two open what they are made of: every payment under its vendor, or paid and left for each site, each line leading to the site. The last two filter the list.
- **One card per site**, latest first: its status, how far each stage is, work done, paid, any amount over a limit, and the handover date. A site without an approved PO shows its budget and the steps GFC drawings, initiation date and PO instead. The same list is there as a table, with filters and a search.
- **Site status** compares work done with what was paid, site by site.
- **A site opens in a drawer** with its money, dates, stages and latest update. `&site=` in the address opens it directly. **Open site** leads to its page (`view=site`), with work done over time against the plan, the daily updates, checklist and history, all to read.
- **Template** has three parts: stages, checklist and daily report. Rows are changed in a popup and moved by dragging or from their "..." menu. Nothing applies until it is saved as a new version. A new stage goes before the last one, which ends with the launch.
- **Vendors.** A card for each vendor with their sites and the total paid. A card opens the vendor's sites, with the stages and amount on each, and their details. Adding a vendor asks for every column of Blue Tokai's Active Vendor List: name, vendor code, zone, contact person, phone, email, GST number, PAN and registered address. The PAN is filled in from the GST number. A name, code or GST number already in the list is refused. Removing a vendor keeps their details and sites and only stops new work; they can be added back (`vendors.status`, `suspended`). These are the fields `vendors` and `/vendor-admin/vendors` already have, under the same names, so the real build needs no new columns; it only has to require them and check the formats on the server.
- **Notifications** has an Open and a Closed list. Each one gives the site, a short red line such as "₹7.75 L over stage 1 limit", the vendor and the date. Pressing it shows the full message and a link to that stage of the site. It stays open until the business admin closes it.

**The project team's list** shows each site as a card with what is known about it as buttons. Code, city, type and vendor narrow the list to sites like it. Stage, work done, amount paid, missed updates and a passed limit open the site at that place. "Late" at the top shows the late sites only. **Details** opens a popup with the stage the site is in, every activity that lost or saved days (how many, why, who wrote it), the work going on now, the days without a daily update, the dates, the money and the vendors. The days lost and saved add up to how late the launch is.

Until a report says how many days late work needs, the dates shown count each overdue day, so a site's dates always agree with its "days late".

Vendors do not sign in. `VENDOR_LOGIN_VISIBLE` in `frontend/src/router/routes.js` hides the vendor login, and the join codes and owner invite on the admin's Vendors page. The portal code stays. Unlike the sample, this part applies to production once merged: Blue Tokai staff who only have a vendor portal account will need a Matrix account first.

## Decided, 30 December 2026

| # | Rule | In the sample |
| --- | --- | --- |
| 1 | A stage's limit is a share of the entire allocated budget, checked per stage. Every standard 30% advance goes over the first stage's 5%. | Yes |
| 2 | The last 10% is held back and asked for and approved like any payment once every stage is approved. | Yes |
| 3 | Progress is recorded on each task of the open stage. Tasks count equally unless the template gives them other weights. | Yes. Each activity's weight is set in its popup in the template editor. The table shows what share of the stage it comes to |
| 4 | A finished stage goes to the project supervisor, who approves it or sends it back. The next stage's work does not wait. | Yes |
| 5 | Every payment goes from the executive to the project supervisor to the business admin. Either of the two can send it back with a reason. | Yes |
| 6 | The supervisor allocates an executive to each site, who fills in its daily updates. The business admin reads them from the site. | Yes |
| 7 | GFC and initiation dates come from the existing system and cannot be edited here. | Yes |

## Building it for real

**Reuse.** The template editor takes the place of the phase and checklist editors in Business admin → Vendors → Templates. The daily report is saved as Blue Tokai's row in `vendor_daily_updates`, with stage progress in `vendor_update_progress`, so the progress curve and missed-report alerts keep working. The vendor list is the one in Business admin → Vendors.

**New.**

| Change | Why |
| --- | --- |
| `vendor_fitout_templates` (version, body, saved by and on) | One row per save, never edited. The first row is the sheet. It replaces `vendor_plan_phases` and `vendor_checklist_items` for new POs; sites already running keep their six phases. |
| `vendor_projects.template_version` | The version the PO was issued with. Dates, limits, checklist and questions all come from it. |
| `vendor_daily_updates.answers` (jsonb) | Answers to the questions the business admin adds. The present six keep their columns. |
| `vendor_update_activities` (daily update, activity, percent done, extra days, comment) | What each report says about each activity. Current dates are worked out from these rows and the baseline, so nothing can drift apart. |
| Moved handover written to `project_reviews.expected_completion_date` | Project and NSO then see the same date as the fit-out tab. An audit row says who moved it and why. |
| `vendor_schedule.py` follows the moved dates | Today it only compares progress with the plan. `schedule`, `workOf`, `forecast` and `daysLate` in the sample's `plan.js`, with their tests, are the rules to port. |
| `vendor_project_stages` (project, stage, vendor) | A vendor for each stage. Today a site can have one open PO with one vendor (`create_project` refuses a second). Keeping one fit-out record per site, with vendors on its stages, keeps the daily report in one place. |
| `vendor_notices` (project, kind, title, stage, vendor, text, sent by and on, closed by and on) | The business admin's notifications. They show in Business admin → Vendors until closed. |
| `vendor_stage_payments` (project, stage or held back, amount, note, asked by and on, checked by and on, released by and on, sent back by, on and reason) | One payment per stage, and one for the part held back. The server refuses a step taken by the wrong role or out of order. The server works out the percentage and the limit from its own budget, never from the browser. |
| `vendor_stage_signoffs` (project, stage, status, by, on, reason) | The project supervisor's answer on each finished stage. |
| `vendor_projects.executive_id` | The executive allocated to the site. Only this person can save its daily updates and ask for payments. |
| `vendor_fitout_checks` (project, item, ticked by and on) | The ticks. Item texts and owners come from the template version. |
| PO approval moves to the project supervisor: `vendor_projects.sent_back_by`, `sent_back_on`, `sent_back_reason`, and the approve call checks for a project supervisor | Today the business admin approves (`vendor_projects` approval). Executives get the right to create a PO that waits. The Vendors queue in the business admin's portal goes away. |
| `GET /vendor-admin/fitout-sites` | One read for the business admin's page: every site with its stages, payments, latest report and open notices. Totals are worked out on the server. |
| GFC approval date in the site list response | It is already stored (`design_reviews.gfc_decided_at`); the list just does not return it. |

**Endpoints.** `GET /vendor-admin/fitout-template`, and `POST` to save a new version (business admin only; the server runs the same checks as `problems` in the sample's `template.js`). The rest are under the existing `/vendor-admin/projects/{id}`: `POST approve` and `POST send-back` (project supervisor only), `PUT daily-report/{date}` (today or a missed day; activities, progress and site details in one save), `POST payments/{stage}` (allocated executive), `POST payments/{stage}/approve` and `/send-back` (project supervisor, then business admin), `POST stages/{stage}/approve` and `/send-back` (project supervisor), `PUT executive` (project supervisor), `PUT stages/{stage}/vendor`, `POST notices/{id}/close` (business admin only), `PUT checklist/{item}`. Only the site's allocated executive saves daily updates and asks for payments; other executives read, and any of them can create a PO that waits for approval. Every write leaves an audit row.

**Order of work.** Each step can ship alone.

1. Migration, the template editor with the version kept on new POs, and PO approval by the project supervisor.
2. Payments with both approvals, the limit check and the notice, tested out of order, by the wrong role, at exactly the limit, one paisa over, and with no budget.
3. Executive allocation, the daily update with baseline and moved dates, stage approval, then the checklist endpoint.
4. Replace `sample.js` with the API calls, serve the new tab in production, and carry over the Allocation button and the closed POs from the current page.
5. The business admin's side: the Sites page with costs, and the notifications list.

## In the sample but not real yet

- The business admin's side opens at `#/business-admin-preview?tab=vendors`, without signing in and in development only. No email is sent.
- Changing a stage's vendor after the PO is approved takes effect at once. Only the project supervisor can change it, so it needs no second approval.
- A finished activity cannot be reopened after its day has ended.
- "View as" at the bottom left switches between the project supervisor and Kabir Sethi, one of three made-up executives. Reloading the page goes back to the supervisor.
- Wording of the checklist is lightly cleaned up from the sheet. "Rostary ordering" is read as "Roastery ordering".
- Items 62 to 65 name NSO Ops but no owner in the sheet; the sample gives them to NSO.
- Multiple payments per stage are not supported.

## Run it

`cd frontend && VITE_USE_MOCK=true npm run dev`, then open `http://localhost:5173/#/project/vendor-fitout` and `http://localhost:5173/#/business-admin-preview?tab=vendors`. A production build still serves the current page.
