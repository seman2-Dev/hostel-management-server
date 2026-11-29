# API reference

Base URL `/api`. JSON in/out. Errors: `{"error":{"code","message","details?","requestId"}}` — `message` is Bangla by default; send `X-Locale: en` (or `Accept-Language`) for English.
Auth: cookies (browser) or `Authorization: Bearer <accessToken>`. Cookie-authenticated mutating requests must send `X-CSRF-Token` equal to the `hms_csrf` cookie (`GET /auth/csrf` issues one) and a whitelisted `Origin`.
Access: **P** public · **U** any signed-in user · **R** resident · **A** admin.

| Method & path | Access | Notes |
|---|---|---|
| POST `/auth/register` | P | Creates an *inactive* resident + user (pending approval). 409 on duplicate email/student id. |
| POST `/auth/login` | P | → `{user, accessToken, expiresIn}` + cookies. Generic 401 on bad credentials; 429 when locked; 403 `ACCOUNT_INACTIVE`. |
| POST `/auth/refresh` | P | Rotates refresh token (cookie or `{refreshToken}`). Reuse revokes the family. |
| POST `/auth/logout` | U | Revokes the session family, clears cookies. |
| GET `/auth/me` · `/auth/csrf` | U · P | Current user · issue CSRF cookie. |
| POST `/auth/change-password` | U | Needs current password; revokes all other refresh sessions and issues a fresh one. |
| GET `/floors` · `/rooms?floor=&q=` · `/rooms/:number` | P | Rooms with beds (west→east). Anonymous: `residentId:"occupied"` + computed `status`. Signed-in: real ids. |
| PATCH `/beds/:bedId/meal` `{on}` | A | 409 if bed empty. |
| POST `/meals/bulk` `{scope:"all"\|"floor"\|"room", target?, on}` | A | Assigned beds only → `{updated}`. |
| POST `/meals/rollover` `{force?}` | A | Daily reset (also run by the scheduler, idempotent). |
| GET `/meals/history?residentId&from&to` | U | Residents see only their own. |
| GET `/me/profile` · `/me/summary` · PATCH `/me/meal` `{on}` | R | Own record. Meal toggle obeys deadlines (`403 DEADLINE_PASSED`). |
| GET `/residents/directory` | U | name, nameBn, bedId only. |
| GET/POST `/residents`, GET/PUT/DELETE `/residents/:id` | A | POST returns `temporaryPassword` once. PUT with a non-ObjectId id creates (frontend temp ids). |
| PATCH `/residents/:id/bed` `{bedId\|null}` · `/active` `{active}` · POST `/residents/:id/reset-password` | A | 409 `BED_OCCUPIED`; atomic and race-safe. |
| GET `/menus/today` | P | Published menu for today (or `null`). |
| GET/POST `/menus`, PUT/DELETE `/menus/:id`, PATCH `/menus/:id/publish` | A | One menu per date (409). |
| POST `/ratings` | R | 1–5 stars, published menu, last 7 days, once per meal (409 `ALREADY_RATED`). |
| GET `/ratings/mine` · `/ratings` · `/ratings/summary` | R · A · A | |
| GET `/announcements` (`?all=true` A) · POST · PUT/DELETE `/:id` | P / A | Active, started, unexpired for the public. Create notifies residents. |
| GET `/market/items`, `/market/purchases?from&to&category`, `/market/summary` | P | |
| POST/PUT/DELETE `/market/items`, `/market/purchases` | A | `totalPrice` is always `quantity × unitPrice` server-side. |
| POST `/uploads/food` · `/uploads/receipt` (multipart `file`) | A | → `{url}` (relative to API origin). |
| GET `/uploads/food/:file` (P) · `/uploads/receipts/:file` (U) | | Served from the API root (not `/api`). |
| GET `/notifications` · PATCH `/:id/read` · POST `/read-all` | U | Own only. |
| POST `/notifications/broadcast` | A | Notice/payment reminder to active residents. |
| GET `/activity-log?limit&before&q` | A | Append-only. |
| GET `/settings` (P) · PATCH `/settings` (A) | | Rates, deadlines, billing formula. |
| GET `/reports/monthly?month=YYYY-MM` | A | Per-resident meals/cost, market totals. |
| GET `/stats/public` · `/stats/admin` | P · A | |
| GET `/health` · `/health/ready` | P | |

Common status codes: 400 validation · 401 unauthenticated · 403 forbidden/inactive/deadline · 404 · 409 conflict · 413 too large · 429 rate-limited/locked.
