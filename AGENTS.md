<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- Customers are never signed in: customer writes and reads go through SECURITY DEFINER database functions (`place_tingkat_order`, `get_order_confirmation`, `submit_change_request`) called from `src/lib/orders.server.ts`; no table has an anon grant. Why: order data is private and order numbers are guessable.
- The confirmation page is addressed by the order's random `confirmation_token`, never its order number. Why: order numbers are sequential.
- Package prices live in two places that must change together: `src/lib/tingkat.ts` (display) and the `public.tingkat_price_cents` database function (what is saved). Why: the price saved must not come from the browser.
- Order numbers come from the sequence default on `tingkat_orders.order_number`, never app code. Why: no duplicates.
- Admin pages live under `src/routes/_authenticated/`; admin server functions in `src/lib/admin.functions.ts` use `requireSupabaseAuth` and rely on RLS + `has_role(..., 'admin')`. Why: access is enforced in the database, not the UI.
- Staff sign in with Google only (email sign-in is disabled); the first admin is granted by the `handle_new_user` trigger. Why: owner's choice.
- Dashboard figures come from `summariseOrders` in `src/lib/tingkat.ts` (tested in `src/test/tingkat.test.ts`). Why: one definition of revenue and pending payments.
- Design tokens (deep green, cream, brass; Fraunces + Manrope) live in `src/styles.css`; use `brass` for highlights, not `accent`. Why: `accent` is the subtle hover colour for shared components.
- Dark surfaces use the `night*` tokens and `bg-batik`; customer service pages open with `PageHero`, and dish photos come from `src/lib/food-photos.ts`. Why: customer and staff sides read as one brand.
- `src/lib/staff-links.ts` maps customer pages to staff sections and back; its `pu3:staff-device` flag only shows a shortcut and must never gate access. Why: access is enforced in the database.
- Extend the database additively: never rename, drop or repurpose an existing object, and do not edit `handle_new_user` or the Tingkat functions. Why: owner's rule; Tingkat must keep working unchanged.
- Non-admin staff access is checked with `has_permission(uid, '<area>.<action>')` (admins pass every check); `app_role` gets no new values and existing Tingkat policies keep `has_role(..., 'admin')`. Permissions change only through `grant_staff_permission` / `revoke_staff_permission`. Why: flexible staff access without touching the admin role.
- A customer owns data through `customer_accounts` (user → customer); policies compare `customer_id` with the caller's link, and links are created only by `ensure_my_customer`, which refuses any caller that is not a Google sign-in (JWT `amr` oauth + a Google-only identity) and then requires verified email AND phone to both match. Why: never attach an account on email or phone alone.
- New tables get `audit_row_change` as an AFTER trigger and `set_updated_at` as a BEFORE UPDATE trigger; `audit_log` is append-only. No audit triggers on `tingkat_orders`, `payments` or `change_requests` until the owner approves. Why: owner wants the audit setup tested first.
- Every migration that creates a table must `revoke all ... from anon, authenticated`, then grant back only what the policies use. Why: new tables get ALL by default.
- Rule checks live in `db/tests/*.sql`: a `do $$` block run with the data-change tool, ending in an exception so all rolls back; never call `place_tingkat_order`. Why: live database; order numbers do not roll back.
- Customer staff reads use an additive `customers.read` SELECT policy alongside the original admin policy; do not consolidate these policies. Why: the owner explicitly requires preserving every existing customers policy.
- `reservations` is written only by database functions (`create_reservation`, `submit_reservation_deposit_proof`, `customer_cancel_reservation`, `staff_*`); customers and guests read `reservation_customer_view` via `get_my_reservations` / `lookup_reservation`. Why: internal notes; controlled status jumps.
- All booking rules (hours, notice, capacity, deposit, review, preorder; Asia/Singapore time) live in `reservation_rules`; never re-implement them in app code. Why: the browser must not decide.
- Every function that writes `reservations` first calls `expire_reservation_holds()`, which takes the one advisory lock `pu3:reservations`. Why: no overselling, no lock-order deadlocks.
- Hold expiry needs no job: rules ignore holds past `hold_expires_at`; the next reservation write flips a deposit hold to EXPIRED and only stamps `review_hold_released_at` on a review request. Why: no dependence on a timer.
- `reservations` audits through `reservations_audit` (action from the `pu3.reservation_action` setting, no actor on system expiry), not `audit_row_change`. Why: named actions.
- Cancellation outcome (`cancellation_financial_outcome`) is set only inside `customer_cancel_reservation`; it is a label, never a refund. Why: owner decides money handling later.
- Food orders (Delivery/Takeaway) are separate from Tingkat: `food_orders` and its child tables are written only by database functions (`create_food_order`, `customer_cancel_food_order`, `staff_*`); customers and guests read through `get_my_food_orders` / `lookup_food_order` (reference + mobile + email). Why: no browser status jumps.
- All food-order rules, fees, GST and totals live in `food_order_evaluate`, with amounts from `food_order_settings`, `delivery_windows`, `delivery_date_flags` and `delivery_restricted_locations`; status moves only via `food_order_transition`, totals only via `food_order_recalculate`. Why: fees change without code changes; old orders keep their prices.
- Same-day cutoff group: `food_order_evaluate` compares the fulfilment time with setting `same_day_early_group_until_minutes` (at or before = lunch group); never read `morning_ends_minutes`. Why: owner groups by lunch vs evening, not noon.
- Only `record_food_order_payment` (service_role only) marks a food order paid. Why: never trust the browser.
- `food_orders` audits through `food_orders_audit` (`pu3.food_order_action`) plus `food_order_log`, not `audit_row_change`. Why: named actions.
- Catering database rules live in `drizzle/AGENTS.md`. Why: keeps this file within its size budget.
- Item minimums: `menu_items.minimum_quantity`, enforced only in `food_order_evaluate` on an item's total across lines (reason `below_minimum_quantity` + `below_minimum_items`). Why: the browser must not decide.
- `get_my_reservations` also returns unlinked guest bookings matching verified email AND customer mobile; read-only. Why: owner's rule.
- Staff reservation reads first call `staff_refresh_reservation_holds`; customer views derive `EXPIRED`. Why: one status model.
