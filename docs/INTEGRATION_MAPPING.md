# Frontend ↔ backend integration map

`contract.ts` is implemented 1:1. Paths are relative to `/api`. Nothing in the approved frontend had to change; the points below are what the API client needs to know.

| Frontend action (`API.*`) | Endpoint | Differences / notes |
|---|---|---|
| login / register / logout / me | `POST /auth/login` `/auth/register` `/auth/logout` · `GET /auth/me` | Login also returns `accessToken, expiresIn`. Register returns a pending (inactive) account unless auto-approve is on. |
| listRooms | `GET /rooms` | Beds are `{id:"100-A", roomNumber, label, floor, residentId, mealOn, status}`. Anonymous callers get `residentId:"occupied"`. |
| setBedMeal / bulkSetMeal / myMealToggle | `PATCH /beds/:bedId/meal` · `POST /meals/bulk` · `PATCH /me/meal` | Body `{on}`. Deadlines enforced server-side. |
| mealHistory | `GET /meals/history` | Residents limited to themselves. |
| listResidents / saveResident / removeResident / assignBed / setResidentActive | `GET /residents` · `PUT /residents/:id` · `DELETE` · `PATCH …/bed` · `PATCH …/active` | `PUT` with a client temp id **creates**; with a 24-hex id it updates. New: `GET /residents/directory`, `POST /residents/:id/reset-password`. |
| todayMenu / listMenus / saveMenu / deleteMenu / publishMenu | `/menus/today` · `/menus` · `PUT /menus/:id` · `DELETE` · `PATCH …/publish` | Same upsert rule. |
| rateMeal / listRatings | `POST /ratings` · `GET /ratings` | |
| announcements, market items & purchases | `/announcements`, `/market/items`, `/market/purchases` | Same upsert rule. `totalPrice` recomputed server-side. |
| uploadReceipt / uploadFoodImage | `POST /uploads/receipt` · `/uploads/food` | Returned `url` is relative to the **API origin** (prefix it with the API base host). |
| notifications / markNotificationRead | `/notifications` · `PATCH /notifications/:id/read` | |
| activityLog / getSettings / updateSettings / reports | `/activity-log` · `/settings` · `/reports/monthly` | `GET /settings` is readable by everyone (no secrets in it). |

## What the API client must do
1. Send requests with `credentials: "include"` and, for every POST/PUT/PATCH/DELETE, the header `X-CSRF-Token` = value of the `hms_csrf` cookie (call `GET /auth/csrf` once if absent).
2. Set `X-Locale: bn|en` from the UI language so error messages match.
3. On `401`, call `POST /auth/refresh` once, then retry; on failure go to login.
4. Add the dictionary key `activity.actions.passwordReset` (new activity action emitted by *reset-password*) in bn/en.
5. Treat the user's role only as a UI hint — the server decides.
