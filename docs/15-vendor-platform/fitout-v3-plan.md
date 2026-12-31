# Vendor fit-out v3: plan

Status: built, 31 December 2026. The screens run on the backend. The made-up sample remains for development only.

The source is the Projects Tracker template (sheets High Street, Mall, Checklist) and the requests of 30 Dec 2026. Vendor fit-out is part of the Project module, not a separate platform.

## How it works

1. **Template.** The business admin keeps one template: the stages with their progress limit and planned payment, the activities with their days for each site type, the checklist, and the questions of the daily report. It starts as the Projects Tracker sheet, and can go back to it.
   - Every save is a new version. A PO keeps the version it was issued with, so an edit never moves the dates or limits of a site under way.
   - It cannot be saved unless the progress limits total 100% and every stage has dates for both site types.
2. **Ready for a PO.** A site appears once its GFC is approved and its initiation date is accepted. GFC approved, initiation, handover and launch dates show on the list before anything is opened.
3. **Issue PO.** The project team picks a vendor for each stage; one choice can fill all five. Vendors come from the list the business admin keeps. Dates and budget are filled in from the Project module.
   - **The brand and the executive are filled in** from the site's store model (GotTea is GOT, the others BTC) and from the executive the Project module allocated. Both can be changed.
   - **Mall or non-mall must be chosen.** Nothing in the system says which a site is, and it decides every date, so the form does not guess.
   - **The supervisor can change the PO number, site type and brand at any time** with "Change details", also on a PO an executive prepared, before approving it. Another site type gives every stage other dates. What was reported and paid stays.
   - The **project supervisor** approves every PO. A project executive can prepare one and send it for approval. A PO the supervisor issues is approved as it is issued.
   - The supervisor can send a PO back with a reason. The site returns to the ones ready for a PO, with the reason beside it.
   - **Every PO has a number.** It starts as the site's CA code and a count, `CA-100/1` and then `/2`, and can be typed over. No two open POs of a workspace share a number. The CA code and the PO number show on the site wherever it is listed or opened, and the search finds both.
   - **The supervisor can delete an approved PO**, with a reason, as long as nothing was paid on it. The site is then ready for a PO again. Its daily updates carry over to the next PO if the site type and initiation date are the same, and its checklist ticks if the template version is the same. Stage approvals and payments still being asked for do not. Once money was paid the PO stays, and only its vendors can change.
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
7. **Payment.** One payment per stage, to that stage's vendor.
   - **The supervisor can change a vendor at any time**, for one stage or for every unfinished stage together. Money already asked for or paid stays with the vendor it was for. If a payment is sent back and asked for again, it goes to the new vendor. If the stage was already paid, the new vendor can be paid for their part too, and both payments count towards the same stage limit.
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
- **Vendors.** A card for each vendor with their sites and the total paid. A card opens the vendor's sites, with the stages and amount on each, and their details. Adding a vendor asks for every column of Blue Tokai's Active Vendor List: name, vendor code, zone, contact person, phone, email, GST number, PAN and registered address. The PAN is filled in from the GST number. A name, code or GST number already in the list is refused. Removing a vendor keeps their details and sites and only stops new work; they can be added back (`vendors.status`, `suspended`). The server checks the formats, and refuses the same duplicates.
- **Notifications** has an Open and a Closed list. Each one gives the site, a short red line such as "₹7.75 L over stage 1 limit", the vendor and the date. Pressing it shows the full message and a link to that stage of the site. It stays open until the business admin closes it.

**The project team's list** shows each site as a card with what is known about it as buttons. Code, city, type and vendor narrow the list to sites like it. Stage, work done, amount paid, missed updates and a passed limit open the site at that place. "Late" at the top shows the late sites only. **Details** opens a popup with the stage the site is in, every activity that lost or saved days (how many, why, who wrote it), the work going on now, the days without a daily update, the dates, the money and the vendors. The days lost and saved add up to how late the launch is.

Until a report says how many days late work needs, the dates shown count each overdue day, so a site's dates always agree with its "days late".

Vendors do not sign in. `VENDOR_LOGIN_VISIBLE` in `frontend/src/router/routes.js` hides the vendor login, and the join codes and owner invite on the admin's Vendors page. The portal code stays. Blue Tokai staff work in the Project module.

## Decided, 30 December 2026

| # | Rule | Built |
| --- | --- | --- |
| 1 | A stage's limit is a share of the entire allocated budget, checked per stage. Every standard 30% advance goes over the first stage's 5%. | Yes |
| 2 | The last 10% is held back and asked for and approved like any payment once every stage is approved. | Yes |
| 3 | Progress is recorded on each task of the open stage. Tasks count equally unless the template gives them other weights. | Yes. Each activity's weight is set in its popup in the template editor. The table shows what share of the stage it comes to |
| 4 | A finished stage goes to the project supervisor, who approves it or sends it back. The next stage's work does not wait. | Yes |
| 5 | Every payment goes from the executive to the project supervisor to the business admin. Either of the two can send it back with a reason. | Yes |
| 6 | The supervisor allocates an executive to each site, who fills in its daily updates. The business admin reads them from the site. | Yes |
| 7 | GFC and initiation dates come from the existing system and cannot be edited here. | Yes |

Added 31 December 2026:

| # | Rule | Built |
| --- | --- | --- |
| 8 | Every PO has a number, shown with the site's CA code. | Yes |
| 9 | The project supervisor can delete a PO. | Yes, until something is paid on it. Also a PO from before the template |
| 10 | A vendor can be changed at any time. | Yes, by the project supervisor |
| 11 | The supervisor chooses mall or non-mall, and can change what is filled in for them. | Yes |

## How it is built

**Where.** `backend/app/routers/vendor_fitout.py` (`/vendor-admin/fitout`) and `services/vendor_fitout_service.py`. The rules on dates, limits and daily updates are in `domain/fitout_plan.py`, and the sheet in `domain/fitout_template.json`. The screens work out the same dates in `frontend/src/modules/project/fitout/plan.js`, so a form can show what saving will do. `backend/tests/fixtures/fitout_plan.json` holds cases both must answer alike. The frontend's `server.test.js` checks it, and writes it again with `WRITE=1`.

**Tables** (`20261231_vendor_fitout_v3.sql`, safe to run twice).

| Table | What it holds |
| --- | --- |
| `vendor_fitout_templates` | One row per saved version, never edited. Version 1 is the sheet. |
| `vendor_projects.template_version`, `executive_id`, `completion_before` | The version the PO follows, who fills in its daily updates, and the project's expected completion date before the PO moved it. A PO on a template has a `po_number` and no `vendor_id`. A site can have one open PO on a template. |
| `vendor_project_stages` | The vendor of each stage, and the supervisor's answer once it is finished. |
| `vendor_stage_payments` | One payment per stage and one for the part held back, with its vendor, who asked, checked, released or sent it back, and when. Payments made before another vendor took the stage over stay, marked `earlier`. |
| `vendor_fitout_checks` | The checklist ticks. |
| `vendor_notices` | The business admin's notifications, until closed and after. |
| `vendor_daily_updates.activities`, `answers` | What a daily update says about each activity, and the answers to the template's questions. Current dates are worked out from these and the baseline, and stored nowhere. |

**Endpoints.** `GET /vendor-admin/fitout` returns everything both pages show. Every other call takes one step on one site and answers with that site: `po` (issue it, or change its details), `po/approve`, `po/send-back`, `po/delete`, `executive`, `vendor`, `stages/{stage}/approve`, `/send-back` and `/resend`, `payments/{stage or held}`, `/approve` and `/send-back`, `reports/{date}`, `checklist/{item}`, `notices/{id}/close`. `POST /template` saves a version.

- The server decides who may take a step, checks its order and works out percentages and limits from its own budget. The site's row is locked meanwhile, so two people cannot take the same step. The second is told, and sees what the first did.
- Every step leaves a row in `audit_logs`, which is the site's History.
- When a daily update moves the handover, `project_reviews.expected_completion_date` moves with it, so Project and NSO see the same date. Issuing a PO fills that date in only when the project has not approved one. Deleting the PO puts the earlier date back, unless someone changed it since.
- Contacts, tax numbers and addresses of vendors go to the business admin only.

**POs from before the template.** They keep their one vendor, their plan and their daily updates, in the pages they always had: "Earlier POs" on the project team's list, and "Earlier POs and portal settings" in the "..." menu of the business admin's page. Those that wait for approval show at the top of the business admin's page. The project supervisor can delete an approved one, and the site is then ready for a PO on the template. No new ones can be issued from the screens.

## What it does not do

- A PO that something was paid on cannot be deleted.
- The email job for missed updates and the bell in the header cover earlier POs only. On the new screens missed days show on the site and in the list.
- A vendor gets one payment for a stage.
- A finished activity cannot be reopened after its day has ended.
- The part held back is paid once, to the vendor of the last stage.
- The page loads every daily update of every site. With 64 sites and 50 updates on each of 60, that is 1.3 MB, answered in under 0.1 s on one computer. If it gets slow, leave out those of launched sites until one is opened.
- The checklist's wording is lightly cleaned up from the sheet. "Rostary ordering" is read as "Roastery ordering", and items 62 to 65, which name NSO Ops but no owner, are given to NSO.

## The sample

`cd frontend && VITE_USE_MOCK=true npm run dev`, then `http://localhost:5173/#/project/vendor-fitout` and `http://localhost:5173/#/business-admin-preview?tab=vendors`. It has a site at every stage and keeps edits in the browser. "View as" at the bottom left switches between supervisor and executive. A production build leaves the sample out.
