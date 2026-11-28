# Smart Hostel & Meal Management System — Backend (Phase 2)

REST API for **শহীদ মোনায়েম ছাত্রাবাস**: Node 22 · TypeScript · Express · **MongoDB (Mongoose)** · **JWT** (access + rotating refresh).
It implements the contract defined by the approved Phase 1 frontend (`src/services/contract.ts`) without changing the frontend.

## Phase 01 — Foundation status

- Versioned API is available at **`/api/v1`** (the original `/api` routes remain mounted for compatibility).
- Health checks: `GET /api/v1/health` and `GET /api/v1/health/ready`.
- Roles: `OWNER`, `ADMIN`, `MANAGER`, `ACCOUNTANT`, `STAFF`, `COOK`, `RESIDENT`, `GUARDIAN`.
  `OWNER`/`ADMIN` both satisfy admin-only routes. RBAC is enforced on the server; the role is re-read from
  MongoDB on every request.
- Initial Owner bootstrap (no public owner sign-up):
  `OWNER_EMAIL=you@example.com OWNER_NAME="Owner" OWNER_PASSWORD='…' npm run create-owner`
- Existing JWT access + rotating refresh + CSRF security is kept. A Better Auth migration requires explicit approval.
- Root entry point is **`index.js`** (`main` in `package.json`); it loads `src/server.ts` through tsx.

## Quick start

```bash
npm ci
cp .env.example .env        # then set MONGODB_URI and the two JWT secrets
npm run seed                # 3 floors, 30 rooms (100–109, 201–210, 301–310), 120 beds, settings, default market items
ADMIN_EMAIL=you@example.com ADMIN_NAME="Your Name" npm run create-admin   # prompts for the password (hidden)
npm run dev                 # nodemon index.js → http://localhost:4000/api/health
```

Generate secrets (they must differ, ≥ 32 characters):
`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

`npm run seed:demo` additionally creates `admin@demo.hostel` / `resident@demo.hostel` (password `Demo@12345`) and sample residents. It refuses to run when `NODE_ENV=production`.

You can also start with either of these (all equivalent):

```bash
nodemon index.js            # auto-restart on src/ changes (npm run dev)
node index.js               # plain Node (npm start)
npm run dev:tsx             # legacy tsx watch
```

## First administrator / owner

There is intentionally **no default admin and no public admin/owner sign-up**. Create the first one with `npm run create-admin`
(or `npm run create-owner` for full Owner access; both also have `:prod` variants after `npm run build`). Email/name come from
`ADMIN_EMAIL`/`ADMIN_NAME` or `OWNER_EMAIL`/`OWNER_NAME`; the password is read from the matching `*_PASSWORD` or, if unset, a hidden prompt.
Policy: ≥ 8 chars with upper-case, lower-case and a digit. Further admins/residents are created by an admin through the API; residents who self-register are **inactive until an admin approves them** (unless `REGISTRATION_AUTO_APPROVE=true`).

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` / `start` | `nodemon index.js` · `node index.js` (both run `src/server.ts` via tsx) |
| `npm run dev:tsx` / `build` / `start:dist` | tsx watch · compile to `dist/` · run `dist/src/server.js` |
| `npm run seed` / `seed:prod` | idempotent structure seed (safe to re-run; never overwrites existing data) |
| `npm run create-admin` / `create-owner` | create the first admin / owner |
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
`DEFAULT_LOCALE` (`bn`), `UPLOAD_DIR`, `MAX_UPLOAD_MB`, `REGISTRATION_AUTO_APPROVE`, `ENABLE_SCHEDULER`,
`DNS_SERVERS` (only when a `mongodb+srv://` URI fails with `querySrv ECONNREFUSED`).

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
3. MongoDB with authentication and backups; `npm run build && npm run seed:prod && npm run create-admin:prod && npm start:dist`.
4. Persist `UPLOAD_DIR` (volume) and run **one** API instance per database for the daily meal reset, or set `ENABLE_SCHEDULER=false` on extras (the reset is also atomic and idempotent, so duplicates are harmless).
5. `GET /api/v1/health` (liveness) and `/api/v1/health/ready` (DB ping) for your orchestrator.

## Layout
```
src/config      env validation, official room table, defaults, API prefixes
src/models      Mongoose schemas + indexes (the "migrations": indexes are built on start-up via init())
src/middleware  auth, csrf, rate limits, errors, uploads
src/services    meal rules, rollover, assignment, reports, auth/session
src/routes      one router per resource      src/validation  zod schemas
scripts         seed, create-admin, create-owner           tests           unit + integration
docs            API.md, INTEGRATION_MAPPING.md
```
