# NSO platform integration: receiving Matrix webhooks

This page is for the team building the NSO platform side. Matrix sends one HTTPS `POST` per site change, signed with a secret that the Matrix business admin gives you.

## What arrives

**Request basics**
- `POST <your endpoint URL>`
- `Content-Type: application/json`
- `User-Agent: Matrix-Webhooks/1`

**Headers**

| Header | Value |
| --- | --- |
| `X-Matrix-Event-Id` | A UUID. It is the same on every retry, so use it to drop duplicates. |
| `X-Matrix-Event-Type` | `site.updated`, `site.deleted` or `site.test` |
| `X-Matrix-Timestamp` | Unix seconds when this attempt was sent |
| `X-Matrix-Signature` | `v1=<hex>`. During a secret rotation there are two entries: `v1=<hex>,v1=<hex>` |

**Body (`site.updated`)**

The body is always a **full snapshot**, never a diff. Here is an example:

```json
{
  "event_id": "3f6c…", "event_type": "site.updated", "schema_version": "1",
  "seq": 1042, "occurred_at": "2026-11-20T09:14:03Z",
  "company": { "id": "b1e…", "name": "Example Coffee Co" },
  "site": {
    "id": "9a2…", "cafe_code": "EX-BLR-014", "previous_cafe_code": null, "name": "Indiranagar 100ft",
    "city": "Bengaluru", "model": "Cafe", "status": "nso", "archived": false,
    "google_pin": "12.9716, 77.6412", "lat": 12.9716, "lng": 77.6412,
    "google_maps_url": "https://maps.app.goo.gl/…", "work_email": null
  },
  "loi": { "uploaded": true, "uploaded_at": "2026-09-02T11:20:00Z" },
  "licences": { "fssai_status": "yes" },
  "scorecard": { "score": 4.0, "estimated_sales": 1890000.0,
                 "nearest_starbucks_sales": 450000.0, "nearest_twc_sales": 3000000.0 },
  "dates": { "project_start": "2026-10-01", "handover": "2026-11-15",
             "live_planned": "2026-12-01", "live_actual": null }
}
```

| Field | Meaning |
| --- | --- |
| `company.id`, `site.id` | Stable keys. **Key your records on these**, never on names or the cafe code. |
| `site.cafe_code` | The cafe code, sent once a Finance supervisor approves it (before the business admin's final approval). `null` until then (a site is usually sent first while it is with Legal), and `null` again if the business admin sends it back. It can change. Identify a site by `site.id`, not by this code. |
| `site.previous_cafe_code` | The cafe code you had for this site before the one in `cafe_code`, or `null` if it never changed. See "When the cafe code changes" below. |
| `site.lat`, `site.lng` | Parsed from `google_pin` when possible, otherwise `null` |
| `site.work_email` | Always `null` in schema version 1 |
| `licences.fssai_status` | `pending`, `yes`, `no` or `na`. It is `null` until Legal publishes the licensing checklist. |
| `scorecard.score` | The site's 1–5 footfall and visibility score from the LOI details form. Decimals allowed. |
| `scorecard.estimated_sales` | The site's estimated sales per month, in full rupees |
| `scorecard.nearest_starbucks_sales`, `scorecard.nearest_twc_sales` | Monthly sales of the nearest Starbucks and Third Wave Coffee outlets, in full rupees |

Each `scorecard` value is a number, or `null` until the executive fills in the LOI details.
| `dates.project_start` | The approved project start date. `null` until it is approved. |
| `dates.handover` | The date Project handed the site to NSO, in IST |
| `dates.live_planned` | The launch date planned in Matrix's NSO module |
| `dates.live_actual` | The date the site actually launched, in IST |

Dates are `YYYY-MM-DD` and timestamps are UTC ISO-8601.

**When the cafe code changes**

If the business admin sends the finance details back, the code is withdrawn until a supervisor approves it again, possibly as a corrected code. You get one event at each step:

| Step | `cafe_code` | `previous_cafe_code` |
| --- | --- | --- |
| Supervisor approves `EX-BLR-9` | `EX-BLR-9` | `null` |
| Business admin sends it back | `null` | `EX-BLR-9` |
| Supervisor approves a corrected `EX-BLR-10` | `EX-BLR-10` | `EX-BLR-9` |

To spot a change, compare `cafe_code` with the code you stored for the site. If they differ and `previous_cafe_code` is set, the code was replaced (or withdrawn, when `cafe_code` is `null`), and `previous_cafe_code` names the old one. `previous_cafe_code` stays on later events for that site. If the same code is approved again, it goes back to `null`.

**Other event types**

| Event type | Body | What to do |
| --- | --- | --- |
| `site.deleted` | `company.id`, `site.id`, `site.cafe_code`, `site.name` and `"deleted": true` | Remove or archive the site |
| `site.test` | Sent when the admin clicks "Send test". `site.id` is all zeros and `"test": true`. | Return 2xx and do nothing else |

## Which sites you receive

A site is sent from the moment its LOI is approved and it is pushed to Legal (`site.status` becomes `legal_review`), or earlier if a Finance supervisor has already approved its cafe code. From then on you get a fresh `site.updated` each time a field below changes, for example when Legal publishes FSSAI as positive (`licences.fssai_status: "yes"`), when a Finance supervisor approves the cafe code (whenever that happens, before or after the Legal push), when the scorecard is edited, and at project start, handover and launch.

A site stays shared while its status is `legal_review`, `legal_approved`, `pushed_to_payments` or `launched`, or while it has an approved cafe code. If it leaves (it is archived, rejected or rejected by Legal, and has no approved code), you get one last `site.updated` showing that status, and nothing more until it comes back.

## Rules for your endpoint

1. **Verify the signature over the raw body bytes.** Do this before parsing the JSON.
   - Compute `hex(HMAC_SHA256(secret, f"{timestamp}.{raw_body}"))`.
   - Accept the request if it matches **any** `v1=` entry. Use a constant-time compare.
2. **Reject stale requests.** Reject any request whose `X-Matrix-Timestamp` is more than 5 minutes from your clock.
3. **Drop duplicates.** If you have already processed an `event_id`, return 200 and do nothing.
4. **Keep only the newest snapshot per site.** Store the highest `seq` you have applied for each `site.id`. If a new event's `seq` is lower or equal, return 200 and ignore it. Retries and replays can arrive out of order.
5. **Answer quickly.** Return 2xx within 10 seconds and do slow work asynchronously.

**How your responses are treated**

| Your response | What Matrix does |
| --- | --- |
| 2xx | Done |
| `408`, `429`, any 5xx, a timeout or a connection error | Retries with growing delays for about 2 days, honouring `Retry-After` |
| Any other 4xx | Treated as permanent. The event goes to the admin's "Gave up" list. |

Redirects are not followed.

## Reference check (Python)

```python
import hashlib, hmac, time

def verify(headers, raw_body: bytes, secret: str) -> bool:
    ts = headers["X-Matrix-Timestamp"]
    if abs(time.time() - int(ts)) > 300:
        return False
    expected = hmac.new(secret.encode(), f"{ts}.".encode() + raw_body, hashlib.sha256).hexdigest()
    sigs = [p.strip()[3:] for p in headers["X-Matrix-Signature"].split(",") if p.strip().startswith("v1=")]
    return any(hmac.compare_digest(expected, s) for s in sigs)
```

## Reference check (Node)

```js
const crypto = require('crypto');

function verify(headers, rawBody /* Buffer */, secret) {
  const ts = headers['x-matrix-timestamp'];
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const expected = crypto.createHmac('sha256', secret)
    .update(Buffer.concat([Buffer.from(`${ts}.`), rawBody])).digest('hex');
  return headers['x-matrix-signature'].split(',').map((p) => p.trim())
    .filter((p) => p.startsWith('v1='))
    .some((p) => {
      const a = Buffer.from(p.slice(3)), b = Buffer.from(expected);
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    });
}
```

## Secret rotation

When the Matrix admin rotates the secret, both the new and the old secret sign every request for 24 hours, so you have that long to switch over.

## Operations (Matrix side)

- **Server variables.** `INTEGRATION_SECRET_KEY` encrypts the stored secrets, and `INTEGRATION_SENDER_ENABLED` switches sending on.
  - Both Railway environments share one database. Give them the **same** `INTEGRATION_SECRET_KEY`, and turn the sender on in **one** environment only.
  - Leave unused variables unset rather than empty.
- **Business-admin portal → Integrations:**
  - set the URL and switch sending on or off;
  - show the secret once, or rotate it;
  - send a test;
  - "Send all current sites" (backfill);
  - replay events that gave up.
- **Code:**
  - `backend/app/integrations/` covers capture, the payload, signing and the sender.
  - `backend/app/services/integration_service.py` holds the admin actions.
