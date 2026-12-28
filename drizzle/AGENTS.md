# Catering database rules

- Catering is separate from food orders: `catering_orders` and its child tables are written only by database functions (`create_catering_order`, `customer_cancel_catering_order`, `staff_*catering*`); customers and guests read `catering_order_customer_view` via `get_my_catering_orders` / `lookup_catering_order` (reference + mobile + email); the catalogue is read via `get_catering_packages`. Why: no browser prices or status jumps.
- All catering validation, pricing and review routing live in `catering_evaluate` (dishes in `catering_pick_options`), money maths only in `catering_totals`, amounts in `catering_settings`; GST rate comes from `food_order_setting('gst_rate_bp')`. Stored orders reprice only via `catering_recalculate` (from the order's own snapshot), status moves only via `catering_transition`. Why: one formula; old orders keep their prices.
- `package_menus` / `package_menu_courses` / `package_menu_options` are shared by service (`CATERING`, later `MINI_BUFFET`) and never link to `menu_items`. Why: owner's design.
- `catering_orders` audits through `catering_orders_audit` (`pu3.catering_action`) plus `catering_log`; there is no status-history or payment-ledger table. Why: owner's rule; Xero holds payment detail.

# Mini Buffet database rules

- Mini Buffet is separate from food orders and Catering: `mini_buffet_orders` / `mini_buffet_order_packages` are written only by database functions (`create_mini_buffet_order`, `customer_cancel_mini_buffet_order`, `staff_*mini_buffet*`); customers and guests read `mini_buffet_order_customer_view` via `get_my_mini_buffet_orders` / `lookup_mini_buffet_order`; the catalogue is read via `get_mini_buffet_packages`. Why: no browser prices or status jumps.
- Mini Buffet packages are `package_menus` rows with `service = 'MINI_BUFFET'`, priced only from `block_base_price_cents` + `block_step_price_cents` with dishes in `included_items`; they have no courses/options and never use `base_price_per_pax_cents`. Why: block pricing, fixed dishes.
- All Mini Buffet validation and pricing live in `mini_buffet_evaluate` (address in `mini_buffet_address_evaluate`, date/window/fee in `mini_buffet_schedule_evaluate`); amounts are `mini_buffet_*` keys in `food_order_settings`, GST is `food_order_setting('gst_rate_bp')`. Why: one formula, one GST rate.
- Status moves only via `mini_buffet_transition`; the amount paid is stored only by `mini_buffet_apply_payment` (service_role, or staff through `staff_reconcile_mini_buffet_paid_total`), which moves a fully paid order to PAID then CONFIRMED. Why: the future payment webhook uses the same path; never trust the browser.
- Mini Buffet staff access uses `orders.read` / `orders.manage` (`food_order_require_manage`); orders audit through `mini_buffet_orders_audit` (`pu3.mini_buffet_action`) plus `mini_buffet_log`. Why: owner's rule - no new permission family, no history table.

