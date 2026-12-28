# Browser end-to-end suites

These drive the real app (`vite dev` on 127.0.0.1:8080) in Chromium against an in-memory
**mock backend** on localhost:54321. The mock reproduces the database functions, row rules and
permissions the app relies on (Stage 1, Reservations, Delivery/Takeaway, Menu, Catering), so
the suites never touch the real database.

```bash
npm run test:e2e                 # every suite
npm run test:e2e:reservations    # or one: stage1, reservations, recovery, food, menu, catering, mini-buffet
bash e2e/run.sh catering food    # several by name
```

- `run.sh` starts the app with mock credentials, and a fresh mock backend for each suite. It
  refuses to run if port 8080 or 54321 is already in use (a dev server pointed at the real
  backend, or a local Supabase). `E2E_REUSE_APP=1` reuses an app already started against the
  mock.
- Needs Playwright with Chromium available to `require("playwright")`.
- Screenshots, logs and result files go to `e2e/.output/` (ignored by git).

Layout: `mock/` (backend: `backend.mjs` + `food.mjs` + `catering.mjs` + `minibuffet.mjs` (migration 0014), which reads the catering
catalogue from `drizzle/migrations/0013_catering_v1_foundation.sql`) and `suites/` (one file per
module). When the product changes on purpose, update the matching assertion; never weaken an
ownership or permission check to make a suite pass.
