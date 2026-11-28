# Smart Hostel & Meal Management System — Backend (Phase 2)

REST API for **শহীদ মোনায়েম ছাত্রাবাস**: Node 22 · TypeScript · Express · **MongoDB (Mongoose)** · **JWT** (access + rotating refresh).
It implements the contract defined by the approved Phase 1 frontend (`src/services/contract.ts`) without changing the frontend.

## Quick start

```bash
npm ci
cp .env.example .env        # then set MONGODB_URI and the two JWT secrets
npm run seed                # 3 floors, 30 rooms (100–109, 201–210, 301–310), 120 beds, settings, default market items
ADMIN_EMAIL=you@example.com ADMIN_NAME="Your Name" npm run create-admin   # prompts for the password (hidden)
npm run dev                 # http://localhost:4000/api/health
```

Generate secrets (they must differ, ≥ 32 characters):
`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

`npm run seed:demo` additionally creates `admin@demo.hostel` / `resident@demo.hostel` (password `Demo@12345`) and sample residents. It refuses to run when `NODE_ENV=production`.

## First administrator

There is intentionally **no default admin and no public admin sign-up**. Create the first one with `npm run create-admin`
(or `npm run create-admin:prod` after `npm run build`). Email/name come from `ADMIN_EMAIL`/`ADMIN_NAME`; the password is read from
`ADMIN_PASSWORD` or, if unset, a hidden prompt. Policy: ≥ 8 chars with upper-case, lower-case and a digit. Further admins/residents are
created by an admin through the API; residents who self-register are **inactive until an admin approves them** (unless `REGISTRATION_AUTO_APPROVE=true`).

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | tsx watch · compile to `dist/` · run `dist/src/server.js` |
| `npm run seed` / `seed:prod` | idempotent structure seed (safe to re-run; never overwrites existing data) |
| `npm run create-admin` / `create-admin:prod` | create the first admin |
| `npm run typecheck` / `lint` | strict TS and ESLint |
| `npm test` / `test:unit` / `test:integration` | Vitest; integration tests need a real MongoDB |

### Running the tests
Integration tests use a throw-away database (it is **dropped** at start and end). Point them at any MongoDB you don't mind them using:
```bash
TEST_MONGODB_URI=mongodb://127.0.0.1:27017/hostel_test npm test
```

## Configuration (`.env`, see `.env.example`)
All variables are validated at start-up (zod); a bad value stops the server and prints the variable **names** only, never values.
In `NODE_ENV=production` the server also refuses placeholder secrets, `COOKIE_SECURE=false` and `RATE_LIMIT_DISABLED=true`.

Key variables: `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `FRONTEND_ORIGIN` (comma-separated CORS allow-list),
`COOKIE_SECURE`, `COOKIE_SAMESITE`, `TRUST_PROXY` (number of proxies in front, e.g. `1` behind nginx), `HOSTEL_TIMEZONE` (default `Asia/Dhaka`),
`DEFAULT_LOCALE` (`bn`), `UPLOAD_DIR`, `MAX_UPLOAD_MB`, `REGISTRATION_AUTO_APPROVE`, `ENABLE_SCHEDULER`.

## Security model
- **Passwords**: bcrypt (cost 12), policy enforced server-side, login timing equalised for unknown users, lock-out after 5 failures / 15 min.
- **Sessions**: 15-min access JWT + 7-day refresh JWT with rotation and **reuse detection** (replaying an old refresh token revokes the whole session family). Tokens live in `httpOnly` cookies (`hms_access`, `hms_refresh`); a `Bearer` header is also accepted for non-browser clients.
- **Roles are never trusted from the client.** Every request reloads the user from MongoDB, so deactivation or role changes apply immediately.
- **CSRF**: double-submit token (`hms_csrf` cookie ↔ `X-CSRF-Token` header) plus `Origin` allow-list for all cookie-authenticated mutations.
- **Injection / XSS**: strict zod schemas (unknown fields rejected), `express-mongo-sanitize`, text normalisation, JSON-only API with `default-src 'none'` CSP, `helmet`.
- **Rate limiting** on all routes, with tighter limits on login, register, refresh, password and upload endpoints.
- **Uploads**: admin only, size-limited, content sniffed by magic bytes (extension/MIME from the client are ignored), random file names, served with `nosniff` + sandbox CSP. Food photos are public; receipts require sign-in.
- **Privacy**: anonymous room views show only occupancy and meal status — no resident ids or names.
- **Integrity** (database level): unique room numbers, bed ids, one resident per bed / one bed per resident, one rating per resident per meal, one menu per date; append-only activity log; official room numbering is explicit and validated, never generated.

## Production checklist
1. `NODE_ENV=production`, strong unique secrets, `COOKIE_SECURE=true`, HTTPS in front, `TRUST_PROXY` set.
2. If the SPA and API are on different sites use `COOKIE_SAMESITE=none` (requires HTTPS) and list the SPA in `FRONTEND_ORIGIN`.
3. MongoDB with authentication and backups; `npm run build && npm run seed:prod && npm run create-admin:prod && npm start`.
4. Persist `UPLOAD_DIR` (volume) and run **one** API instance per database for the daily meal reset, or set `ENABLE_SCHEDULER=false` on extras (the reset is also atomic and idempotent, so duplicates are harmless).
5. `GET /api/health` (liveness) and `/api/health/ready` (DB ping) for your orchestrator.

## Layout
```
src/config      env validation, official room table, defaults
src/models      Mongoose schemas + indexes (the "migrations": indexes are built on start-up via init())
src/middleware  auth, csrf, rate limits, errors, uploads
src/services    meal rules, rollover, assignment, reports, auth/session
src/routes      one router per resource      src/validation  zod schemas
scripts         seed, create-admin           tests           unit + integration
docs            API.md, INTEGRATION_MAPPING.md
```
