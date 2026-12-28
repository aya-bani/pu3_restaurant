// Stage 3B Delivery + Takeaway flows, driving the real app (vite dev on 127.0.0.1:8080) against
// the mock backend (which mirrors migrations 0008/0009). Mock data only: no live orders.
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const OUT = process.env.E2E_OUT || path.join(__dirname, "..", ".output");
fs.mkdirSync(OUT, { recursive: true });

const APP = process.env.E2E_APP || "http://127.0.0.1:8080";
const MOCK = process.env.E2E_MOCK || "http://localhost:54321";
const SHOTS = path.join(OUT, "shots", "food");
fs.mkdirSync(SHOTS, { recursive: true });

const USERS = {
  admin: { id: "aaaaaaaa-0000-4000-8000-000000000001", email: "pu3restaurant@gmail.com" },
  rahim: { id: "aaaaaaaa-0000-4000-8000-000000000005", email: "rahim@example.com" },
  maya: { id: "aaaaaaaa-0000-4000-8000-000000000006", email: "maya@example.com" },
  olive: { id: "aaaaaaaa-0000-4000-8000-000000000007", email: "olive@example.com" },
  omar: { id: "aaaaaaaa-0000-4000-8000-000000000008", email: "omar@example.com" },
  farah: { id: "aaaaaaaa-0000-4000-8000-000000000009", email: "farah@example.com" },
};
const PHONE = { width: 390, height: 844 };

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function session(user) {
  const iat = Math.floor(Date.now() / 1000);
  const payload = { sub: user.id, email: user.email, role: "authenticated", aud: "authenticated", iat, exp: iat + 3600, session_id: "s", amr: [{ method: "oauth", timestamp: iat }] };
  const token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.mocksig`;
  return { access_token: token, token_type: "bearer", expires_in: 3600, expires_at: iat + 3600, refresh_token: "mock-refresh", user: { id: user.id, email: user.email, aud: "authenticated", role: "authenticated", app_metadata: { provider: "google" }, user_metadata: {}, created_at: new Date().toISOString() } };
}
async function newPage(browser, user, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  if (user) {
    const s = session(user);
    await context.addInitScript(([key, value]) => {
      if (!sessionStorage.getItem("__seeded")) { localStorage.setItem(key, value); sessionStorage.setItem("__seeded", "1"); }
    }, ["sb-localhost-auth-token", JSON.stringify(s)]);
  }
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("  [pageerror]", e.message));
  return { context, page };
}
const shot = (page, name, full = true) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: full });
const db = async () => (await fetch(`${MOCK}/__db`)).json();
const post = async (p, body, user) => {
  const r = await fetch(`${MOCK}${p}`, { method: "POST", headers: { "content-type": "application/json", apikey: "sb_publishable_mock", ...(user ? { authorization: `Bearer ${session(user).access_token}` } : {}) }, body: JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
};
const rpc = (name, args, user) => post(`/rest/v1/rpc/${name}`, args, user);
const seen = (loc, timeout = 10000) => loc.first().waitFor({ timeout }).then(() => true, () => false);
const settle = (page) => page.waitForLoadState("networkidle").catch(() => {});

const sgToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const isoDow = (date) => { const d = new Date(`${date}T00:00:00Z`).getUTCDay(); return d === 0 ? 7 : d; };
const nextDow = (dow, from) => { let d = addDays(TODAY, from); while (isoDow(d) !== dow) d = addDays(d, 1); return d; };
const TODAY = sgToday();
const D3 = addDays(TODAY, 3);
const FRIDAY = nextDow(5, 2);
const TUESDAY = nextDow(2, 2);

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
async function pickDate(page, iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const re = new RegExp(`${MONTHS[m - 1]} ${d}(st|nd|rd|th), ${y}`);
  for (let i = 0; i < 4; i++) {
    const day = page.getByRole("button", { name: re });
    if (await day.count()) { await day.first().click(); return; }
    await page.getByRole("button", { name: /next month/i }).click();
  }
  throw new Error(`date ${iso} not found in calendar`);
}
const money = (c) => `$${(c / 100).toLocaleString("en-SG", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const gst = (taxable) => Math.round((taxable * 900) / 10000);

const GUEST = { name: "Lina Guest", mobile: "9876 5432", email: "lina@example.com" };

async function start(page, type) {
  await page.goto(`${APP}/order-food`); await settle(page);
  await page.evaluate(() => sessionStorage.removeItem("pu3:food-cart"));
  await page.goto(`${APP}/order-food`); await settle(page);
  await page.getByRole("button", { name: new RegExp(`^${type}`) }).click();
  await seen(page.getByRole("navigation", { name: "Menu categories" }));
}
async function addItem(page, name, options = [], qty = 1, note = null) {
  await page.getByRole("button", { name: new RegExp(`^${name},`) }).click();
  const dialog = page.getByRole("dialog");
  for (const o of options) await dialog.getByLabel(o).check();
  for (let i = 1; i < qty; i++) await dialog.getByRole("button", { name: new RegExp(`^One more`) }).click();
  if (note) await dialog.getByLabel(/Note for the kitchen/).fill(note);
  await dialog.getByRole("button", { name: /^Add to cart/ }).click();
  await dialog.waitFor({ state: "detached" }).catch(() => {});
}
async function checkoutAsGuest(page) {
  await page.getByRole("button", { name: "Review order" }).click();
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await page.getByLabel("Name").fill(GUEST.name);
  await page.getByLabel("Singapore mobile number").fill(GUEST.mobile);
  await page.getByLabel("Email").fill(GUEST.email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await seen(page.getByRole("region", { name: "Order summary" }));
}
async function fillAddress(page, address, postal, unit = "") {
  await page.getByLabel("Street address or block").fill(address);
  await page.getByLabel("Postal code").fill(postal);
  if (unit) await page.getByLabel(/Unit number/).fill(unit);
}
const quoteBox = (page) => page.getByTestId("order-quote");
const totalText = async (page) => (await page.getByTestId("order-total").first().textContent())?.trim();
async function waitQuote(page) {
  await Promise.race([
    quoteBox(page).waitFor({ timeout: 10000 }),
    page.getByTestId("quote-refusal").waitFor({ timeout: 10000 }),
  ]).catch(() => {});
}
async function place(page) {
  await page.getByRole("button", { name: /^(Place order|Send order for PU3 review)$/ }).click();
  await seen(page.getByTestId("order-reference"), 15000);
  return (await page.getByTestId("order-reference").textContent()).trim();
}

(async () => {
  const browser = await chromium.launch();
  let info = (await (await fetch(`${MOCK}/__food_info`)).json());
  const EVE = info.eveDate;
  const item = (n) => info.items.find((i) => i.name === n);
  const opt = (n) => info.options.find((o) => o.name === n);
  const win = (start) => info.windows.find((w) => w.start_time === start);
  await post("/__food_time", { time: null });

  // ===== Public: selector, menu, empty catalogue =====
  {
    const { page } = await newPage(browser, null, PHONE);
    await page.goto(`${APP}/order-food`); await settle(page);
    const del = await page.getByRole("button", { name: /^Delivery/ }).isVisible();
    const tak = await page.getByRole("button", { name: /^Takeaway/ }).isVisible();
    check("1. /order-food starts with a Delivery / Takeaway choice", del && tak);
    await shot(page, "01-type-chooser-mobile");

    await page.getByRole("button", { name: /^Delivery/ }).click();
    await seen(page.getByRole("heading", { name: "Mains" }));
    const cats = await page.getByRole("navigation", { name: "Menu categories" }).getByRole("link").allTextContents();
    const soldOut = await page.getByRole("button", { name: /^Bandung,.*sold out/ }).isDisabled();
    await page.getByRole("button", { name: /^Nasi Lemak,/ }).click();
    const dialog = page.getByRole("dialog");
    const hasMods = (await dialog.getByText("Protein").count()) > 0 && (await dialog.getByLabel("Beef rendang").count()) > 0 && (await dialog.getByText(/Add-ons/).count()) > 0;
    await shot(page, "02-item-modifiers-mobile", false);
    await page.keyboard.press("Escape");
    check("2. Menu renders categories, items, prices and modifiers from get_food_menu", cats.join(",") === "Mains,Drinks,Sets" && hasMods && soldOut, cats.join(","));
    await shot(page, "03-menu-mobile");

    await post("/__food_menu", { empty: true });
    await page.goto(`${APP}/order-food`); await settle(page);
    await page.getByRole("button", { name: /^Takeaway/ }).click();
    const empty = await seen(page.getByText("Our online menu is being prepared"));
    const noCartBar = (await page.getByRole("button", { name: "Review order" }).count()) === 0;
    check("3. Empty catalogue shows a clean 'menu being prepared' state and no checkout", empty && noCartBar);
    await shot(page, "04-empty-menu-mobile");
    await post("/__food_menu", { empty: false });
    info = (await (await fetch(`${MOCK}/__food_info`)).json()); // menu ids change on reseed
    await page.context().close();
  }

  // ===== Menu prices shown GST-inclusive, with the backend's rate =====
  {
    const { page } = await newPage(browser, null, PHONE);
    await start(page, "Takeaway");
    const nasiBtn = page.getByRole("button", { name: /^Nasi Lemak, \$13\.08 incl\. GST/ });
    const nasiShown = await nasiBtn.isVisible();
    const before = await page.getByText("$12 before GST").first().isVisible();
    const note = (await page.getByTestId("menu-price-note").textContent()).includes("Prices include GST (9%)");
    await nasiBtn.click();
    const dialog = page.getByRole("dialog");
    const addBtn = (await dialog.getByRole("button", { name: /^Add to cart/ }).textContent()).trim();
    const noPlusGst = !/\+ ?GST/.test(await page.locator("body").innerText());
    check("4a. Menu and Add-to-cart prices are GST-inclusive first (rate read from the backend)", nasiShown && before && note && /incl\. GST/.test(addBtn) && noPlusGst, addBtn);
    await shot(page, "31-menu-incl-gst-mobile");
    await page.context().close();
  }

  // ===== Guest takeaway: multi-category cart, quote controls price, 15-min steps, payment-ready =====
  let takeawayRef;
  {
    const { page } = await newPage(browser, null, PHONE);
    await start(page, "Takeaway");
    await addItem(page, "Nasi Lemak", ["Beef rendang", "Extra egg"], 2, "less spicy");
    await addItem(page, "Teh Tarik", [], 1);
    // GST-inclusive estimate at the backend's 9%: $30 + $2.70 and $3.50 + $0.32.
    const bar = (await page.getByTestId("cart-estimate").textContent()).trim() === "$36.52";
    const barText = await page.getByText(/3 items · \$36\.52 incl\. GST/).isVisible();
    const barBefore = await page.getByText(/\$33\.50 before GST/).isVisible();
    check("4. Cart mixes categories, quantities and modifiers (estimate shown incl. GST, before-GST beside it)", bar && barText && barBefore);
    await shot(page, "05-cart-bar-mobile", false);
    await checkoutAsGuest(page);
    check("5. Guest checkout collects name, mobile and email", await page.getByText(`Ordering as ${GUEST.name}`).isVisible());
    const options = await page.locator("#pickup-time option").allTextContents();
    const steps = options.slice(1, 6).join(",");
    check("6. Takeaway pickup times are offered in 15-minute steps", steps === "10:00 AM,10:15 AM,10:30 AM,10:45 AM,11:00 AM", steps);
    await pickDate(page, D3);
    await page.locator("#pickup-time").selectOption("12:30");
    await waitQuote(page);
    const sub = (1200 + 200 + 100) * 2 + 350; const exp = sub + gst(sub);
    const t = await totalText(page);
    const noFee = await quoteBox(page).getByText("No delivery fee (takeaway)").isVisible();
    check("7. Quote from the backend controls the price (GST added, takeaway fee 0)", t === money(exp) && noFee, `${t} vs ${money(exp)}`);
    await shot(page, "06-takeaway-checkout-mobile");
    takeawayRef = await place(page);
    const ready = await page.getByText("Your order is ready for payment. Online card payment is being connected.").isVisible();
    const noPay = (await page.getByRole("button", { name: /pay|paid/i }).count()) === 0;
    check("8. Normal order shows the payment-ready state with no pay / mark-paid button", ready && noPay && /^PU3T-/.test(takeawayRef), takeawayRef);
    await shot(page, "07-takeaway-payment-ready-mobile");
    const o = (await db()).food_orders.find((x) => x.order_reference === takeawayRef);
    check("9. Order saved AWAITING_PAYMENT with backend totals and an idempotency key", o?.status === "AWAITING_PAYMENT" && o.total_cents === exp && o.client_request_id && o.payment_status === "AWAITING_PAYMENT");
    // Durable confirmation: the new order has its own address; a reload shows nothing private.
    const url = new URL(page.url());
    check("9a. A new order lands on /food-order?ref=<reference>", url.pathname === "/food-order" && url.searchParams.get("ref") === takeawayRef && [...url.searchParams.keys()].join() === "ref", page.url());
    await page.reload(); await settle(page);
    const leak = (await page.locator("main").innerText()).includes(GUEST.name);
    check("9b. Reloading the order link asks a guest for mobile + email and shows no details", !leak && (await page.getByLabel("Mobile number").isVisible()) && (await page.getByTestId("order-reference").count()) === 0);
    await page.getByLabel("Mobile number").fill(GUEST.mobile);
    await page.getByLabel("Email").fill(GUEST.email);
    await page.getByRole("button", { name: "Find order" }).click();
    check("9c. Reference + mobile + email unlocks the same order page", (await seen(page.getByTestId("order-reference"))) && new URL(page.url()).searchParams.get("ref") === takeawayRef);
    await page.context().close();
  }

  // ===== Delivery: standard fee, eve fee, Friday windows, 60-day limit =====
  {
    const { page } = await newPage(browser, null, PHONE);
    await start(page, "Delivery");
    await addItem(page, "Mee Goreng", [], 1);
    await checkoutAsGuest(page);
    await pickDate(page, TUESDAY);
    await page.getByLabel("11:00 AM – 12:00 PM").check({ force: true });
    await fillAddress(page, "Blk 100 Tampines St 11", "521100", "#03-04");
    await waitQuote(page);
    const std = await quoteBox(page).getByText(/Delivery fee \(standard\)/).isVisible();
    const exp = 1000 + 1200 + gst(1000 + 1200);
    const feeRow = (await quoteBox(page).getByTestId("delivery-fee-row").textContent()) ?? "";
    const noPlus = !/\+ ?GST/.test(await page.locator("body").innerText());
    check("10. Standard delivery fee shown as $13.08 incl. GST ($12 before GST); total from the backend", std && feeRow.includes("$13.08 incl. GST") && feeRow.includes("$12 before GST") && noPlus && (await totalText(page)) === money(exp), `${feeRow} · ${await totalText(page)}`);
    await shot(page, "08-delivery-standard-mobile");

    await pickDate(page, FRIDAY);
    await seen(page.getByLabel("11:00 AM – 12:00 PM"));
    const fri12 = await page.getByLabel(/12:00 PM – 1:00 PM/).isDisabled();
    const fri13 = await page.getByLabel(/1:00 PM – 2:00 PM/).isDisabled();
    const fri11 = await page.getByLabel(/11:00 AM – 12:00 PM/).isEnabled();
    check("11. Friday excludes the 12–1 and 1–2 windows (backend metadata)", fri12 && fri13 && fri11);
    await shot(page, "09-friday-windows-mobile");

    await pickDate(page, EVE);
    await seen(page.getByText(/holiday delivery surcharge applies/));
    await page.getByLabel("4:00 PM – 5:00 PM").check({ force: true });
    await waitQuote(page);
    const eveExp = 1000 + 1400 + gst(1000 + 1400);
    const eveRow = (await quoteBox(page).getByTestId("delivery-fee-row").textContent()) ?? "";
    check("12. Eve-of-public-holiday delivery shown as $15.26 incl. GST ($14 before GST)", (await totalText(page)) === money(eveExp) && eveRow.includes("$15.26 incl. GST") && eveRow.includes("$14 before GST"), eveRow);

    const lastDay = addDays(TODAY, 60); const tooFar = addDays(TODAY, 61);
    const [ly, lm, ld] = lastDay.split("-").map(Number); const [fy, fm, fd] = tooFar.split("-").map(Number);
    for (let i = 0; i < 3; i++) if (await page.getByRole("button", { name: new RegExp(`${MONTHS[fm - 1]} ${fd}(st|nd|rd|th), ${fy}`) }).count()) break; else await page.getByRole("button", { name: /next month/i }).click().catch(() => {});
    const farDisabled = await page.getByRole("button", { name: new RegExp(`${MONTHS[fm - 1]} ${fd}(st|nd|rd|th), ${fy}`) }).isDisabled().catch(() => true);
    const api = await rpc("quote_food_order", { _order: { order_type: "TAKEAWAY", fulfilment_date: tooFar, pickup_time: "12:00", items: [{ menu_item_id: item("Mee Goreng").id, quantity: 1, option_ids: [] }] } });
    const lastOk = await rpc("quote_food_order", { _order: { order_type: "TAKEAWAY", fulfilment_date: lastDay, pickup_time: "12:00", items: [{ menu_item_id: item("Mee Goreng").id, quantity: 1, option_ids: [] }] } });
    check("13. Orders beyond 60 days fail safely (calendar disabled, backend too_far_ahead)", farDisabled && api.body.reason === "too_far_ahead" && lastOk.body.ok === true, `${ly}-${lm}-${ld}`);
    await page.context().close();
  }

  // ===== Same-day cutoffs (mock clock fixed to a Singapore time today) =====
  {
    const { page } = await newPage(browser, null, PHONE);
    await post("/__food_time", { time: "09:30" });
    await start(page, "Delivery");
    await addItem(page, "Mee Goreng");
    await checkoutAsGuest(page);
    await pickDate(page, TODAY);
    await fillAddress(page, "Blk 100 Tampines St 11", "521100");
    const lunchMsg = /Same-day orders for lunch .* must be placed before 9:00 AM/;
    const results3 = [];
    for (const label of ["11:00 AM – 12:00 PM", "12:00 PM – 1:00 PM", "1:00 PM – 2:00 PM"]) {
      const el = page.getByLabel(label);
      if (await el.isDisabled()) { results3.push(`${label}:fri`); continue; }
      await el.check({ force: true });
      await waitQuote(page);
      const msg = (await page.getByTestId("quote-refusal").textContent().catch(() => "")) ?? "";
      const btn = await page.getByRole("button", { name: "Place order" }).isDisabled();
      results3.push(lunchMsg.test(msg) && btn ? "ok" : `bad:${msg}`);
    }
    await shot(page, "10-cutoff-lunch-mobile");
    const isFri = isoDow(TODAY) === 5;
    check("14. After 9 AM, same-day 11–12 / 12–1 / 1–2 delivery is refused with a lunch-cutoff message", results3.filter((r) => r === "ok").length === (isFri ? 1 : 3), results3.join(" | "));

    await post("/__food_time", { time: "14:30" });
    await page.getByLabel("4:00 PM – 5:00 PM").check({ force: true });
    await page.getByLabel("5:00 PM – 6:00 PM").check({ force: true });
    await waitQuote(page);
    const msg = (await page.getByTestId("quote-refusal").textContent().catch(() => "")) ?? "";
    check("15. After 2 PM, same-day evening delivery is refused with an evening-cutoff message", /Same-day orders for the evening .* before 2:00 PM/.test(msg) && (await page.getByRole("button", { name: "Place order" }).isDisabled()), msg.slice(0, 80));
    await shot(page, "11-cutoff-evening-mobile");

    await post("/__food_time", { time: "08:00" });
    await page.getByLabel("11:00 AM – 12:00 PM").check({ force: true });
    await waitQuote(page);
    check("16. Before 9 AM the same-day lunch window is accepted", await quoteBox(page).isVisible().catch(() => false));
    await post("/__food_time", { time: null });
    await page.context().close();
  }

  // ===== Specific time: review, not payable =====
  let specificRef;
  {
    const { page } = await newPage(browser, null, PHONE);
    await start(page, "Delivery");
    await addItem(page, "Mee Goreng");
    await checkoutAsGuest(page);
    await pickDate(page, D3);
    await page.getByLabel("Request a specific delivery time").check();
    await page.getByLabel("Requested time").fill("15:10");
    const notice = await page.getByTestId("specific-time-notice").textContent();
    await fillAddress(page, "Blk 100 Tampines St 11", "521100");
    await waitQuote(page);
    const fee = await quoteBox(page).getByText(/Delivery fee \(specific time\)/).isVisible();
    const exp = 1000 + 1900 + gst(2900);
    const stRow = (await quoteBox(page).getByTestId("delivery-fee-row").textContent()) ?? "";
    check("17. Specific time shows the logistics notice and the fee as $20.71 incl. GST ($19 before GST)", notice.includes("Specific-time delivery is subject to logistics availability. You will only be asked to pay after PU3 approves the request.") && fee && stRow.includes("$20.71 incl. GST") && stRow.includes("$19 before GST") && (await totalText(page)) === money(exp), stRow);
    await shot(page, "12-specific-time-checkout-mobile");
    specificRef = await place(page);
    const reviewing = await page.getByText(/PU3 is reviewing your order/).isVisible();
    const noPay = (await page.getByText("Your order is ready for payment").count()) === 0;
    const o = (await db()).food_orders.find((x) => x.order_reference === specificRef);
    check("18. Specific-time order is PENDING_REVIEW with no payment requested", reviewing && noPay && o.status === "PENDING_REVIEW" && o.payment_status === "NOT_REQUESTED");
    await shot(page, "13-specific-time-pending-mobile");
    const both = await rpc("quote_food_order", { _order: { order_type: "DELIVERY", fulfilment_date: EVE, specific_time: "17:30", delivery_address: "Blk 100 Tampines St 11", postal_code: "521100", items: [{ menu_item_id: item("Mee Goreng").id, quantity: 1, option_ids: [] }] } });
    check("19. Specific time on an eve/PH date is $21 before GST (backend)", both.body.delivery_fee_cents === 2100 && both.body.delivery.fee_breakdown.base_cents === 1900);
    await page.context().close();
  }
  {
    const { page } = await newPage(browser, null, PHONE);
    await start(page, "Delivery");
    await addItem(page, "Mee Goreng");
    await checkoutAsGuest(page);
    await pickDate(page, EVE);
    await page.getByLabel("Request a specific delivery time").check();
    await page.getByLabel("Requested time").fill("17:30");
    await fillAddress(page, "Blk 100 Tampines St 11", "521100");
    await waitQuote(page);
    const row = (await quoteBox(page).getByTestId("delivery-fee-row").textContent()) ?? "";
    const exp = 1000 + 2100 + gst(3100);
    check("19a. Specific time + eve/PH shown as $22.89 incl. GST ($21 before GST)", row.includes("$22.89 incl. GST") && row.includes("$21 before GST") && (await totalText(page)) === money(exp), row);
    await shot(page, "32-specific-eve-incl-gst-mobile");
    await page.context().close();
  }

  // ===== Restricted location (and both reviews) =====
  let restrictedRef, bothRef;
  {
    const { page } = await newPage(browser, null, PHONE);
    await start(page, "Delivery");
    await addItem(page, "Mee Goreng");
    await checkoutAsGuest(page);
    const noChoice = (await page.getByText(/restricted/i).count()) === 0;
    await pickDate(page, D3);
    await page.getByLabel("11:00 AM – 12:00 PM").check({ force: true });
    await fillAddress(page, "10 Bayfront Avenue", "018956", "#01-01");
    await waitQuote(page);
    const quote = await quoteBox(page).getByText("Delivery quote required").isVisible();
    const tbc = await quoteBox(page).getByText("To be confirmed by PU3").isVisible();
    const sofar = await quoteBox(page).getByText(/Total so far/).isVisible();
    const exp = 1000 + 1200 + gst(2200);
    check("20. Restricted address (never customer-selected) shows 'Delivery quote required'", noChoice && quote);
    check("21. No surcharge is invented: extra charge 'to be confirmed', total marked 'so far'", tbc && sofar && (await totalText(page)) === money(exp), await totalText(page));
    await shot(page, "14-restricted-quote-mobile");
    restrictedRef = await place(page);
    const o = (await db()).food_orders.find((x) => x.order_reference === restrictedRef);
    check("22. Restricted order waits for PU3 (PENDING_REVIEW, payment not requested)", o.status === "PENDING_REVIEW" && o.review_reason === "DELIVERY_QUOTE_REQUIRED" && o.payment_status === "NOT_REQUESTED");

    await page.getByRole("link", { name: "Start another order" }).click();
    await page.getByRole("button", { name: /^Delivery/ }).click();
    await addItem(page, "Teh Tarik", [], 2);
    // The guest's details are kept for another order in the same visit.
    await page.getByRole("button", { name: "Review order" }).click();
    await seen(page.getByRole("region", { name: "Order summary" }));
    await pickDate(page, D3);
    await page.getByLabel("Request a specific delivery time").check();
    await page.getByLabel("Requested time").fill("12:20");
    await fillAddress(page, "Jewel Changi Airport, 78 Airport Boulevard", "819666");
    await waitQuote(page);
    const two = await page.getByText("This order needs two approvals from PU3 before payment opens.").isVisible();
    check("23. When both reviews apply, the checkout shows both", two && (await quoteBox(page).getByText("Delivery quote required").isVisible()) && (await quoteBox(page).getByText("Specific-time request").isVisible()));
    await shot(page, "15-both-reviews-mobile");
    bothRef = await place(page);
    check("24. Both-review order page lists both waits", await page.getByText(/Both reviews below need to be approved/).isVisible());
    await page.context().close();
  }

  // ===== Signed-in customer: reuse account, saved addresses, own orders only =====
  let farahRef;
  {
    const { page } = await newPage(browser, USERS.farah, PHONE);
    await start(page, "Delivery");
    await addItem(page, "Mee Goreng");
    await page.getByRole("button", { name: "Review order" }).click();
    await seen(page.getByText("Ordering with your PU3 account"));
    const reuse = await page.getByText("93334444").or(page.getByText("9333 4444")).first().isVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await seen(page.getByRole("region", { name: "Order summary" }));
    const homeChecked = await page.getByRole("radio", { name: /Home/ }).isChecked();
    const val = (label) => page.getByLabel(label).inputValue();
    const homeFilled = (await val("Street address or block")) === "Blk 456 Bedok North Ave 3" && (await val("Postal code")) === "460456" && (await val(/Unit number/)) === "#10-22" && (await val(/Delivery instructions/)) === "Call on arrival";
    check("A1. The default saved address fills every delivery field automatically", homeChecked && homeFilled);
    check("25. Signed-in checkout reuses the Stage 1 account (no re-entry)", reuse);
    check("26. Saved addresses are offered with the default preselected", homeChecked && (await page.getByRole("radio", { name: /Office/ }).count()) === 1);
    await pickDate(page, D3);
    await page.getByLabel("5:00 PM – 6:00 PM").check({ force: true });
    await waitQuote(page);
    const homeOk = (await quoteBox(page).getByText("Blk 456 Bedok North Ave 3").count()) > 0;
    await page.getByRole("radio", { name: /Office/ }).check();
    const officeFilled = (await val("Street address or block")) === "10 Bayfront Avenue, Marina Bay Sands Tower 2" && (await val("Postal code")) === "018956" && (await val(/Unit number/)) === "#20-01" && (await val(/Delivery instructions/)) === "";
    const oldQuoteGone = (await quoteBox(page).count()) === 0 && (await page.getByText("Getting PU3's price…").isVisible());
    check("A2. Choosing Office replaces every Home field (no Home values left) and drops Home's quote at once", officeFilled && oldQuoteGone);
    await waitQuote(page);
    await page.waitForTimeout(800);
    const officeRestricted = await quoteBox(page).getByText("Delivery quote required").isVisible().catch(() => false);
    check("27. A saved address still goes through the backend restricted check", homeOk && officeRestricted);
    await page.getByRole("radio", { name: /Use another address/ }).check();
    await fillAddress(page, "21 Joo Chiat Place", "427767");
    await waitQuote(page); await page.waitForTimeout(800);
    const otherOk = (await quoteBox(page).getByText("21 Joo Chiat Place").count()) > 0;
    await page.getByRole("radio", { name: /Home/ }).check();
    const noStaleRestricted = (await page.getByText("Delivery quote required").count()) === 0;
    const backHome = (await val("Street address or block")) === "Blk 456 Bedok North Ave 3" && (await val("Postal code")) === "460456";
    await waitQuote(page); await page.waitForTimeout(800);
    const homeQuoted = (await quoteBox(page).getByText("Blk 456 Bedok North Ave 3").count()) > 0 && (await quoteBox(page).getByText("Delivery quote required").count()) === 0;
    check("A3. Back to Home: the fields follow, Office's restricted result is never shown for it, and a new quote comes back", noStaleRestricted && backHome && homeQuoted);
    await shot(page, "16-signed-in-addresses-mobile");
    farahRef = await place(page);
    const o = (await db()).food_orders.find((x) => x.order_reference === farahRef);
    check("28. Another address can be entered; the order links to the customer's own record", otherOk && o.customer_id === "cccccccc-0000-4000-8000-000000000003" && o.guest_mobile === "93334444");
    await page.reload(); await settle(page);
    const own = await seen(page.getByTestId("order-reference"));
    check("28a. The signed-in owner reopens /food-order?ref= without retyping mobile or email", own && (await page.getByTestId("order-reference").textContent()).trim() === farahRef && (await page.getByLabel("Mobile number").count()) === 0);

    const bensAddr = await rpc("quote_food_order", { _order: { order_type: "DELIVERY", fulfilment_date: D3, delivery_window_id: win("11:00").id, saved_address_id: "dddddddd-0000-4000-8000-000000000003", items: [{ menu_item_id: item("Mee Goreng").id, quantity: 1, option_ids: [] }] } }, USERS.farah);
    const guestSaved = await page.evaluate(async () => "skip");
    check("29. Another customer's saved address is refused by the backend", bensAddr.body.ok === false && bensAddr.body.reason === "invalid_address", JSON.stringify(bensAddr.body) + guestSaved);

    await page.goto(`${APP}/account`); await settle(page);
    const list = page.getByRole("list", { name: "My food orders" });
    await seen(list);
    const text = await list.textContent();
    const ben = (await db()).food_orders.find((x) => x.guest_name === "Ben Tan");
    check("30. /account lists the customer's own food orders only", text.includes(farahRef) && !text.includes(ben.order_reference) && !text.includes(takeawayRef));
    await page.getByRole("button", { name: "View details" }).first().click();
    const details = await seen(page.getByRole("dialog").getByTestId("order-reference"));
    await shot(page, "17-account-food-orders-mobile");
    check("31. Account order details open with status, payment state and totals", details && (await page.getByRole("dialog").getByText(/Awaiting payment|Ready for payment/).count()) > 0);
    await page.context().close();
  }

  // ===== Guest lookup =====
  {
    const { page } = await newPage(browser, null, PHONE);
    await page.goto(`${APP}/food-order?ref=${restrictedRef}`); await settle(page);
    const prefill = await page.getByLabel("Order reference").inputValue();
    await page.getByLabel("Mobile number").fill(GUEST.mobile);
    await page.getByLabel("Email").fill("wrong@example.com");
    await page.getByRole("button", { name: "Find order" }).click();
    const generic = await seen(page.getByText("We couldn't find an order with those details. Please check your reference, mobile number and email."));
    const apiMissing = await rpc("lookup_food_order", { _reference: restrictedRef, _mobile: GUEST.mobile, _email: "" });
    check("32. Lookup needs reference + mobile + email; failures stay generic", prefill === restrictedRef && generic && apiMissing.body === null);
    await page.getByLabel("Email").fill(GUEST.email);
    await page.getByRole("button", { name: "Find order" }).click();
    const found = await seen(page.getByTestId("order-reference"));
    check("33. Correct details open the guest's order", found && (await page.getByText("Delivery quote required").first().isVisible()));
    await shot(page, "18-guest-lookup-mobile");
    await page.context().close();
  }

  // ===== Staff: permissions =====
  {
    const { page } = await newPage(browser, USERS.rahim);
    await page.goto(`${APP}/admin`); await settle(page);
    const noLink = (await page.getByRole("link", { name: "Delivery & Takeaway" }).count()) === 0;
    await page.goto(`${APP}/admin/orders`); await settle(page);
    const denied = await seen(page.getByText("You don't have access to orders"));
    const o = (await db()).food_orders.find((x) => x.order_reference === specificRef);
    const api = await rpc("staff_approve_specific_time", { _order_id: o.id }, USERS.rahim);
    const anonPay = await rpc("record_food_order_payment", { _order_id: o.id, _outcome: "SUCCEEDED", _provider: "x", _provider_reference: "y" });
    check("34. Staff without orders permissions are refused (UI and database)", noLink && denied && api.status === 403);
    check("35. No browser path can mark an order paid (record_food_order_payment refused)", anonPay.status === 403);
    await page.context().close();
  }
  {
    const { page } = await newPage(browser, USERS.olive);
    await page.goto(`${APP}/admin/orders?view=review`); await settle(page);
    const listed = await seen(page.getByRole("link", { name: specificRef }));
    await page.getByRole("link", { name: specificRef }).click();
    await seen(page.getByTestId("review-specific"));
    const noButtons = (await page.getByRole("button", { name: /Approve|Reject|Cancel order|Confirm/ }).count()) === 0;
    const note = await page.getByText("Actions need the “Manage orders” permission").isVisible();
    check("36. orders.read can view the queue and details but gets no actions", listed && noButtons && note);
    await shot(page, "19-admin-readonly");
    await page.context().close();
  }

  // ===== Staff: orders.manage actions =====
  {
    const { page } = await newPage(browser, USERS.omar);
    await page.goto(`${APP}/admin/orders?view=review`); await settle(page);
    await seen(page.getByRole("link", { name: bothRef }));
    const row = page.getByRole("row").filter({ hasText: bothRef });
    const tags = (await row.getByText("Specific time").count()) === 1 && (await row.getByText("Delivery quote").count()) === 1;
    check("37. Needs Review distinguishes specific-time and delivery-quote reviews", tags);
    await shot(page, "20-admin-needs-review");

    // Specific-time approval -> payment opens.
    await page.getByRole("link", { name: specificRef }).click();
    await seen(page.getByTestId("review-specific"));
    const details = await page.getByTestId("review-specific").textContent();
    await shot(page, "21-admin-specific-review");
    await page.getByRole("button", { name: "Approve specific time" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Approve specific time" }).click();
    await seen(page.getByText("Ready for payment").or(page.getByText("Awaiting payment")));
    let o = (await db()).food_orders.find((x) => x.order_reference === specificRef);
    check("38. Approving a specific time opens payment (AWAITING_PAYMENT)", details.includes("3:10 PM") && o.status === "AWAITING_PAYMENT" && o.payment_status === "AWAITING_PAYMENT");

    // Restricted approval with a real surcharge -> totals update.
    const r = (await db()).food_orders.find((x) => x.order_reference === restrictedRef);
    await page.goto(`${APP}/admin/orders/${r.id}`); await settle(page);
    await seen(page.getByTestId("review-restricted"));
    const reason = await page.getByTestId("review-restricted").textContent();
    await page.getByRole("button", { name: "Approve with charge…" }).click();
    await page.getByLabel("Extra charge before GST (S$)").fill("15");
    await page.getByRole("dialog").getByRole("button", { name: "Approve quote" }).click();
    await page.waitForTimeout(1200);
    o = (await db()).food_orders.find((x) => x.order_reference === restrictedRef);
    const exp = 1000 + 1200 + 1500 + gst(1000 + 1200 + 1500);
    const shown = (await page.getByTestId("staff-order-total").textContent()).trim();
    check("39. Restricted approval records the real charge; GST and total recalculate", reason.includes("Marina Bay Sands") && o.extra_delivery_fee_cents === 1500 && o.total_cents === exp && shown === money(exp) && o.status === "AWAITING_PAYMENT", `${shown} vs ${money(exp)}`);
    await shot(page, "22-admin-restricted-approved");

    // Both reviews: approving one keeps it unpaid.
    const b = (await db()).food_orders.find((x) => x.order_reference === bothRef);
    await page.goto(`${APP}/admin/orders/${b.id}`); await settle(page);
    await page.getByRole("button", { name: "Approve specific time" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Approve specific time" }).click();
    await page.waitForTimeout(1000);
    let bo = (await db()).food_orders.find((x) => x.id === b.id);
    const stillWaiting = bo.status === "PENDING_REVIEW" && bo.payment_status === "NOT_REQUESTED" && bo.review_reason === "DELIVERY_QUOTE_REQUIRED";
    await page.getByRole("button", { name: "Approve with charge…" }).click();
    await page.getByLabel("Extra charge before GST (S$)").fill("0");
    await page.getByRole("dialog").getByRole("button", { name: "Approve quote" }).click();
    await page.waitForTimeout(1000);
    bo = (await db()).food_orders.find((x) => x.id === b.id);
    check("40. With both reviews, payment opens only after both are approved", stillWaiting && bo.status === "AWAITING_PAYMENT");

    // Customer side after approval: payment-ready.
    const { page: g } = await newPage(browser, null, PHONE);
    await g.goto(`${APP}/food-order?ref=${restrictedRef}`); await settle(g);
    await g.getByLabel("Mobile number").fill(GUEST.mobile);
    await g.getByLabel("Email").fill(GUEST.email);
    await g.getByRole("button", { name: "Find order" }).click();
    await seen(g.getByTestId("order-reference"));
    const extraRow = (await g.getByTestId("extra-fee-row").first().textContent()) ?? "";
    check("41. After approval the customer sees the final total, the $15 charge as $16.35 incl. GST, and the payment-ready state", (await g.getByText("Your order is ready for payment. Online card payment is being connected.").isVisible()) && (await g.getByTestId("order-total").first().textContent()).trim() === money(exp) && extraRow.includes("$16.35 incl. GST") && extraRow.includes("$15 before GST"), extraRow);
    await shot(g, "23-customer-after-approval-mobile");
    await g.context().close();

    // Reject a specific time -> cancelled, customer offered a standard-window order.
    const rej = await post("/__food_place", { order: { order_type: "DELIVERY", fulfilment_date: D3, specific_time: "16:40", delivery_address: "Blk 100 Tampines St 11", postal_code: "521100", items: [{ menu_item_id: item("Mee Goreng").id, quantity: 1, option_ids: [] }], guest_name: GUEST.name, guest_email: GUEST.email, guest_mobile: "98765432" } });
    await page.goto(`${APP}/admin/orders/${rej.body.id}`); await settle(page);
    await page.getByRole("button", { name: "Reject specific time" }).click();
    await page.getByLabel("Reason (required)").fill("No driver at that time");
    await page.getByRole("dialog").getByRole("button", { name: "Reject and cancel order" }).click();
    await page.waitForTimeout(1000);
    const { page: g2 } = await newPage(browser, null, PHONE);
    await g2.goto(`${APP}/food-order?ref=${rej.body.order.order_reference}`); await settle(g2);
    await g2.getByLabel("Mobile number").fill(GUEST.mobile);
    await g2.getByLabel("Email").fill(GUEST.email);
    await g2.getByRole("button", { name: "Find order" }).click();
    const link = await seen(g2.getByRole("link", { name: "Start a new order with a standard delivery window" }));
    check("42. A rejected specific time cancels the order and links to a new standard-window order", link && (await db()).food_orders.find((x) => x.id === rej.body.id).status === "CANCELLED");
    await shot(g2, "24-specific-rejected-mobile");
    await g2.context().close();

    // Paid -> confirm -> preparing -> ready -> out for delivery -> completed (no arbitrary dropdown).
    await post("/__food_pay", { reference: specificRef });
    o = (await db()).food_orders.find((x) => x.order_reference === specificRef);
    await page.goto(`${APP}/admin/orders/${o.id}`); await settle(page);
    const selects = await page.locator("select").count();
    await page.getByRole("button", { name: "Confirm order" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm order" }).click();
    for (const step of ["Start preparing", "Mark ready", "Out for delivery", "Mark completed"]) {
      await page.getByRole("button", { name: step }).click();
      await page.waitForTimeout(700);
    }
    o = (await db()).food_orders.find((x) => x.order_reference === specificRef);
    const hist = (await db()).food_order_status_history.filter((h) => h.order_id === o.id).map((h) => h.to_status).join(">");
    check("43. Only valid next steps are offered: confirm (when paid) through completed", selects === 0 && o.status === "COMPLETED", hist);
    await shot(page, "25-admin-completed-history");
    await page.context().close();
  }

  // ===== Cancellation outcomes (backend decides) =====
  {
    // Paid more than 24h ahead -> REFUND_ELIGIBLE.
    const far = await post("/__food_place", { order: { order_type: "TAKEAWAY", fulfilment_date: D3, pickup_time: "12:00", items: [{ menu_item_id: item("Mee Goreng").id, quantity: 1, option_ids: [] }], guest_name: GUEST.name, guest_email: GUEST.email, guest_mobile: "98765432" } });
    await post("/__food_pay", { reference: far.body.order.order_reference });
    // Paid less than 24h ahead -> CREDIT_NOTE_PREFERRED (mock clock 10:00 today, pickup 08:00 tomorrow).
    await post("/__food_time", { time: "10:00" });
    const near = await post("/__food_place", { order: { order_type: "TAKEAWAY", fulfilment_date: addDays(TODAY, 1), pickup_time: "08:00", items: [{ menu_item_id: item("Mee Goreng").id, quantity: 1, option_ids: [] }], guest_name: GUEST.name, guest_email: GUEST.email, guest_mobile: "98765432" } });
    await post("/__food_pay", { reference: near.body.order.order_reference });
    const outcomes = [];
    for (const [ref, expected, file] of [[far.body.order.order_reference, "Eligible for a monetary refund once payment processing is connected/processed.", "26-cancel-refund-eligible-mobile"], [near.body.order.order_reference, "PU3 will normally issue a credit note instead of a cash refund. Management may review exceptions.", "27-cancel-credit-note-mobile"]]) {
      const { page } = await newPage(browser, null, PHONE);
      await page.goto(`${APP}/food-order?ref=${ref}`); await settle(page);
      await page.getByLabel("Mobile number").fill(GUEST.mobile);
      await page.getByLabel("Email").fill(GUEST.email);
      await page.getByRole("button", { name: "Find order" }).click();
      await seen(page.getByTestId("order-reference"));
      await page.getByRole("button", { name: "Cancel order" }).click();
      await page.getByRole("button", { name: "Yes, cancel" }).click();
      await seen(page.getByTestId("cancellation-outcome"));
      outcomes.push(await page.getByText(expected).isVisible());
      await shot(page, file);
      await page.context().close();
    }
    const d = await db();
    const fo = d.food_orders.find((x) => x.order_reference === far.body.order.order_reference);
    const no = d.food_orders.find((x) => x.order_reference === near.body.order.order_reference);
    check("44. Paid cancellation >24h ahead shows the backend's REFUND_ELIGIBLE outcome", outcomes[0] && fo.cancellation_financial_outcome === "REFUND_ELIGIBLE");
    check("45. Paid cancellation <24h ahead shows the backend's CREDIT_NOTE_PREFERRED outcome", outcomes[1] && no.cancellation_financial_outcome === "CREDIT_NOTE_PREFERRED");
    await post("/__food_time", { time: null });

    // Signed-in unpaid cancellation from /account.
    const { page } = await newPage(browser, USERS.farah, PHONE);
    await page.goto(`${APP}/account`); await settle(page);
    await seen(page.getByRole("list", { name: "My food orders" }));
    await page.getByRole("button", { name: "View details" }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel order" }).click();
    await page.getByRole("button", { name: "Yes, cancel" }).click();
    await page.waitForTimeout(1000);
    const fr = (await db()).food_orders.find((x) => x.order_reference === farahRef);
    check("46. A signed-in customer can cancel their own unpaid order (no refund outcome)", fr.status === "CANCELLED" && fr.cancellation_financial_outcome === "NOT_APPLICABLE");
    await page.context().close();
  }

  // ===== Operations Home food queues =====
  {
    const extra = await post("/__food_place", { order: { order_type: "DELIVERY", fulfilment_date: D3, specific_time: "13:15", delivery_address: "10 Bayfront Avenue", postal_code: "018956", items: [{ menu_item_id: item("Mee Goreng").id, quantity: 1, option_ids: [] }], guest_name: "Queue Test", guest_email: "q@example.com", guest_mobile: "91112222" } });
    const fail = await post("/__food_place", { order: { order_type: "TAKEAWAY", fulfilment_date: D3, pickup_time: "13:00", items: [{ menu_item_id: item("Mee Goreng").id, quantity: 1, option_ids: [] }], guest_name: "Fail Test", guest_email: "f@example.com", guest_mobile: "91113333" } });
    await post("/__food_pay", { reference: fail.body.order.order_reference, outcome: "FAILED" });
    const paid = await post("/__food_place", { order: { order_type: "TAKEAWAY", fulfilment_date: D3, pickup_time: "13:15", items: [{ menu_item_id: item("Mee Goreng").id, quantity: 1, option_ids: [] }], guest_name: "Paid Test", guest_email: "p@example.com", guest_mobile: "91114444" } });
    await post("/__food_pay", { reference: paid.body.order.order_reference });
    const d = await db();
    const pr = d.food_orders.filter((o) => o.status === "PENDING_REVIEW").map((o) => d.food_order_delivery_details.find((x) => x.order_id === o.id));
    const specific = pr.filter((x) => x?.specific_time_status === "PENDING").length;
    const restricted = pr.filter((x) => x?.restricted_status === "PENDING").length;
    const awaiting = d.food_orders.filter((o) => o.status === "AWAITING_PAYMENT").length;

    const { page } = await newPage(browser, USERS.omar);
    await page.goto(`${APP}/admin`); await settle(page);
    const panel = page.getByRole("article", { name: "Delivery & Takeaway" });
    await seen(panel);
    await page.waitForTimeout(800);
    const s = await page.getByRole("link", { name: `Specific-time requests: ${specific} waiting` }).count();
    const r = await page.getByRole("link", { name: `Delivery quotes required: ${restricted} waiting` }).count();
    const paidN = d.food_orders.filter((o) => o.status === "PAID").length;
    const failN = d.food_orders.filter((o) => o.status === "PAYMENT_FAILED").length;
    const c = await page.getByRole("link", { name: `Paid orders to confirm: ${paidN} waiting` }).count();
    const f = await page.getByRole("link", { name: `Payment exceptions: ${failN} waiting` }).count();
    const aw = (await panel.textContent()).includes("Awaiting payment");
    const noRes = (await page.getByRole("article", { name: "Reservations" }).count()) === 0;
    check("47. Operations Home shows food queues from real counts (reviews, quotes, paid, exceptions)", s && r && c && f && aw && noRes, `spec ${specific} restr ${restricted} awaiting ${awaiting}`);
    await shot(page, "28-ops-home-orders-staff");
    await page.context().close();

    const { page: a } = await newPage(browser, USERS.admin);
    await a.goto(`${APP}/admin`); await settle(a);
    await seen(a.getByRole("article", { name: "Delivery & Takeaway" }));
    const res = await a.getByRole("article", { name: "Reservations" }).count();
    const ting = await a.getByRole("article", { name: "Tingkat" }).count();
    const nav = await a.getByRole("navigation").first().getByRole("link").allTextContents();
    check("48. Admin home keeps Reservations and Tingkat queues alongside food queues", res === 1 && ting === 1 && nav.join("|").includes("Delivery & Takeaway"), nav.join("|"));
    await shot(a, "29-ops-home-admin");
    await a.goto(`${APP}/admin/audit`); await settle(a);
    await a.getByRole("combobox").first().selectOption({ label: "Delivery / Takeaway order" }).catch(() => {});
    await settle(a);
    const audit = await seen(a.getByText(/New food order PU3[DT]-/));
    check("49. Audit Log describes food order events in plain words", audit);
    await a.context().close();
    void extra;
  }


  // ===== Stage 3C.1: minimum quantity (aggregate per item, backend-authoritative) =====
  {
    info = (await (await fetch(`${MOCK}/__food_info`)).json());
    const VEG = item("Vegetarian Set Meal");
    const WHITE = opt("White rice"); const BROWN = opt("Brown rice");
    const { page } = await newPage(browser, null, PHONE);
    await start(page, "Takeaway");
    const badge = await page.getByRole("button", { name: /^Vegetarian Set Meal,/ }).getByTestId("item-minimum").textContent().catch(() => "");
    const nasiNoBadge = (await page.getByRole("button", { name: /^Nasi Lemak,/ }).getByTestId("item-minimum").count()) === 0;
    check("M1. Customer menu shows 'Minimum 10 per order'; minimum-1 items show nothing extra", badge === "Minimum 10 per order" && nasiNoBadge, badge);
    await shot(page, "40-minimum-menu-mobile");

    // 5 white + 4 brown = 9: progress and warnings, order held back.
    await page.getByRole("button", { name: /^Vegetarian Set Meal,/ }).click();
    let dialog = page.getByRole("dialog");
    for (let i = 1; i < 5; i++) await dialog.getByRole("button", { name: /^One more/ }).click();
    const prog1 = (await dialog.getByTestId("minimum-progress").textContent()) ?? "";
    await shot(page, "41-minimum-dialog-progress-mobile", false);
    await dialog.getByRole("button", { name: /^Add to cart/ }).click();
    await dialog.waitFor({ state: "detached" }).catch(() => {});
    await page.getByRole("button", { name: /^Vegetarian Set Meal,/ }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("Brown rice").check();
    for (let i = 1; i < 4; i++) await dialog.getByRole("button", { name: /^One more/ }).click();
    const prog2 = (await dialog.getByTestId("minimum-progress").textContent()) ?? "";
    await dialog.getByRole("button", { name: /^Add to cart/ }).click();
    await dialog.waitFor({ state: "detached" }).catch(() => {});
    check("M2. Adding is allowed below the minimum, with progress counting the cart across options", prog1.includes("5 of 10 selected") && prog2.includes("9 of 10 selected") && prog2.includes("5 already in your cart"), `${prog1} | ${prog2}`);
    const barWarn = (await page.getByTestId("cart-minimum-warning").textContent().catch(() => "")) ?? "";
    check("M3. Cart bar flags 9 of 10 (4 + 5 split stays below the minimum)", barWarn.includes("Vegetarian Set Meal: 9 of 10 selected — add 1 more."), barWarn);
    await shot(page, "42-minimum-cart-bar-mobile", false);

    await checkoutAsGuest(page);
    await pickDate(page, D3);
    await page.locator("#pickup-time").selectOption("12:30");
    await waitQuote(page);
    const shortfall = (await page.getByTestId("minimum-shortfalls").textContent().catch(() => "")) ?? "";
    const placeBtn = page.getByRole("button", { name: /^(Place order|Send order for PU3 review)$/ });
    const blocked = await placeBtn.isDisabled();
    const refusal = (await page.getByTestId("quote-refusal").textContent().catch(() => "")) ?? "";
    check("M4. Quantity 9 shows the warning and blocks placing the order", shortfall.includes("9 of 10 selected") && blocked, shortfall);
    check("M5. Backend refusal is shown from structured below_minimum_items (no fake quote)", refusal.includes("Vegetarian Set Meal requires a minimum of 10 per order. You currently have 9.") && (await quoteBox(page).count()) === 0, refusal);
    await shot(page, "43-minimum-checkout-blocked-mobile");

    // One more white rice: 6 + 4 = 10 across two option combinations is valid.
    await page.getByRole("group", { name: "Quantity of Vegetarian Set Meal" }).first().getByRole("button", { name: /^One more/ }).click();
    await waitQuote(page);
    await seen(quoteBox(page));
    const cleared = (await page.getByTestId("minimum-shortfalls").count()) === 0;
    const enabled = await placeBtn.isEnabled();
    const sub = 800 * 6 + 850 * 4; const exp = sub + gst(sub);
    const t = await totalText(page);
    check("M6. Quantity 10 (6 + 4 split across rice options) clears the warning; backend quote returned", cleared && enabled && t === money(exp), `${t} vs ${money(exp)}`);
    await shot(page, "44-minimum-checkout-ok-mobile");
    const ref = await place(page);
    const saved = (await db()).food_orders.find((x) => x.order_reference === ref);
    const lines = (await db()).food_order_items.filter((l) => l.order_id === saved?.id);
    check("M7. The split order is placed with two lines of the same item", /^PU3T-/.test(ref) && lines.length === 2 && lines.reduce((n, l) => n + l.quantity, 0) === 10, `${ref} lines ${lines.length}`);
    await page.context().close();

    // Backend checks directly (what the browser can't bypass).
    const base = { order_type: "TAKEAWAY", fulfilment_date: D3, pickup_time: "12:00" };
    const q55 = await rpc("quote_food_order", { _order: { ...base, items: [{ menu_item_id: VEG.id, quantity: 5, option_ids: [WHITE.id] }, { menu_item_id: VEG.id, quantity: 5, option_ids: [BROWN.id] }] } });
    const q45 = await rpc("quote_food_order", { _order: { ...base, items: [{ menu_item_id: VEG.id, quantity: 4, option_ids: [WHITE.id] }, { menu_item_id: VEG.id, quantity: 5, option_ids: [BROWN.id] }] } });
    const qMix = await rpc("quote_food_order", { _order: { ...base, items: [{ menu_item_id: VEG.id, quantity: 5, option_ids: [WHITE.id] }, { menu_item_id: item("Mee Goreng").id, quantity: 5, option_ids: [] }] } });
    const c9 = await rpc("create_food_order", { _order: { ...base, guest_name: "Lina", guest_mobile: "98765432", guest_email: "l@x.co", items: [{ menu_item_id: VEG.id, quantity: 9, option_ids: [WHITE.id] }] }, _request_id: "99999999-9999-4999-8999-999999999999" });
    check("M8. Backend: 5+5 valid, 4+5 refused, different items don't aggregate, direct create refused", q55.body.ok === true && q45.body.reason === "below_minimum_quantity" && q45.body.below_minimum_items?.[0]?.quantity === 9 && qMix.body.reason === "below_minimum_quantity" && qMix.body.below_minimum_items?.[0]?.quantity === 5 && c9.body.created === false && c9.body.below_minimum_items?.length === 1);

    // Raise today's minimum to 20 (as staff would), then open the earlier order of 10.
    const patch = await fetch(`${MOCK}/rest/v1/menu_items?id=eq.${VEG.id}`, { method: "PATCH", headers: { "content-type": "application/json", apikey: "sb_publishable_mock", authorization: `Bearer ${session(USERS.admin).access_token}`, prefer: "return=representation" }, body: JSON.stringify({ minimum_quantity: 20 }) });
    const { page: p2 } = await newPage(browser, null, PHONE);
    await p2.goto(`${APP}/food-order?ref=${ref}`); await settle(p2);
    await p2.getByLabel("Mobile number").fill(GUEST.mobile);
    await p2.getByLabel("Email").fill(GUEST.email);
    await p2.getByRole("button", { name: "Find order" }).click();
    await seen(p2.getByTestId("order-reference"));
    const body = await p2.locator("main").innerText();
    const shownTotal = body.includes(money(exp));
    check("M9. A past order shows its stored lines and total, not re-checked against today's minimum (now 20)", patch.ok && shownTotal && /Vegetarian Set Meal/.test(body) && !/minimum/i.test(body), `patch ${patch.status}`);
    await shot(p2, "45-minimum-past-order-unaffected-mobile");
    await p2.context().close();
    await fetch(`${MOCK}/rest/v1/menu_items?id=eq.${VEG.id}`, { method: "PATCH", headers: { "content-type": "application/json", apikey: "sb_publishable_mock", authorization: `Bearer ${session(USERS.admin).access_token}` }, body: JSON.stringify({ minimum_quantity: 10 }) });
  }


  // ===== Signed-in: editing a saved address for one order =====
  {
    const { page } = await newPage(browser, USERS.farah, PHONE);
    await start(page, "Delivery");
    await addItem(page, "Mee Goreng");
    await page.getByRole("button", { name: "Review order" }).click();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await seen(page.getByRole("region", { name: "Order summary" }));
    await pickDate(page, D3);
    await page.getByLabel("5:00 PM – 6:00 PM").check({ force: true });
    await waitQuote(page);
    await page.getByLabel(/Unit number/).fill("#11-30");
    const editedNote = (await page.getByTestId("address-source").textContent()) ?? "";
    await waitQuote(page); await page.waitForTimeout(800);
    const quotedEdit = (await quoteBox(page).getByText(/#11-30/).count()) > 0;
    // Unrelated changes re-render and re-quote; the edit stays.
    await page.getByRole("textbox", { name: "Order notes" }).fill("Ring twice");
    await page.getByLabel("4:00 PM – 5:00 PM").check({ force: true });
    await waitQuote(page); await page.waitForTimeout(800);
    const kept = (await page.getByLabel(/Unit number/).inputValue()) === "#11-30";
    check("A4. A manual edit is quoted as typed and survives unrelated changes and re-quotes", editedNote.includes("Edited for this order only") && quotedEdit && kept, editedNote);
    await shot(page, "46-signed-in-address-edited-mobile");
    const ref = await place(page);
    const d1 = await db();
    const order = d1.food_orders.find((x) => x.order_reference === ref);
    const det = d1.food_order_delivery_details.find((x) => x.order_id === order?.id);
    const savedHome = d1.customer_addresses.find((a) => a.id === "dddddddd-0000-4000-8000-000000000001");
    check("A5. The order keeps the edited address for this order only; the saved address is unchanged", det?.unit_number === "#11-30" && det.saved_address_id == null && savedHome.unit_number === "#10-22", `${det?.unit_number} / saved ${savedHome.unit_number}`);
    await page.context().close();

    const { page: p2 } = await newPage(browser, USERS.farah, PHONE);
    await start(p2, "Delivery");
    await addItem(p2, "Mee Goreng");
    await p2.getByRole("button", { name: "Review order" }).click();
    await p2.getByRole("button", { name: "Continue", exact: true }).click();
    await seen(p2.getByRole("region", { name: "Order summary" }));
    await p2.getByLabel("Street address or block").fill("Edited street 9");
    await p2.getByRole("radio", { name: /Office/ }).check();
    const replaced = (await p2.getByLabel("Street address or block").inputValue()) === "10 Bayfront Avenue, Marina Bay Sands Tower 2";
    check("A6. Choosing another saved address replaces a manual edit", replaced);
    await p2.context().close();
  }


  // ===== Optional single-option modifier (e.g. Ambeng's "No Beef Option") =====
  {
    const SUB = "Change to Sambal Sotong and Sambal Telur";
    const { page } = await newPage(browser, null, PHONE);
    await start(page, "Takeaway");
    await page.getByRole("button", { name: /^Ambeng Royal - 2 Pax,/ }).click();
    let dialog = page.getByRole("dialog");
    const box = dialog.getByRole("checkbox", { name: SUB });
    const isBox = (await box.count()) === 1 && (await dialog.getByRole("radio").count()) === 0;
    const startsOff = !(await box.isChecked());
    const price0 = (await dialog.getByRole("button", { name: /^Add to cart/ }).textContent()).trim();
    await box.click(); const on1 = await box.isChecked();
    await box.click(); const off = !(await box.isChecked());
    await box.click(); const on2 = await box.isChecked();
    const price1 = (await dialog.getByRole("button", { name: /^Add to cart/ }).textContent()).trim();
    check("O1. 'No Beef Option' is a clear checkbox, unchecked by default, that toggles on, off and on", isBox && startsOff && on1 && off && on2);
    check("O2. Ticking the $0 substitution leaves the price unchanged", price0 === price1 && price0 === "Add to cart · $54.50 incl. GST", `${price0} → ${price1}`);
    await shot(page, "47-optional-single-modifier-mobile", false);
    await dialog.getByRole("button", { name: /^Add to cart/ }).click();
    await dialog.waitFor({ state: "detached" }).catch(() => {});
    // A second Ambeng without the substitution: a separate line with no modifier.
    await addItem(page, "Ambeng Royal - 2 Pax");
    // Required choices are unchanged: Fish Ambeng one of two, Executive Bento main + side.
    await page.getByRole("button", { name: /^Fish Ambeng,/ }).click();
    dialog = page.getByRole("dialog");
    const fishRadios = await dialog.getByRole("radio").count();
    const fishPre = await dialog.getByRole("radio", { name: "Fried Fish" }).isChecked();
    await dialog.getByRole("button", { name: /^Add to cart/ }).click();
    await page.getByRole("button", { name: /^Executive Bento,/ }).click();
    dialog = page.getByRole("dialog");
    const bentoRadios = await dialog.getByRole("radio").count();
    await dialog.getByLabel("Beef Rendang").check();
    await dialog.getByLabel("Begedil").check();
    await dialog.getByRole("button", { name: /^Add to cart/ }).click();
    check("O3. Required choices stay compulsory single choices (Fish Ambeng, Executive Bento main and side)", fishRadios === 2 && fishPre && bentoRadios === 4);

    await checkoutAsGuest(page);
    const cartText = await page.getByRole("list", { name: "Cart" }).innerText();
    const ambengLines = await page.getByRole("group", { name: "Quantity of Ambeng Royal - 2 Pax" }).count();
    check("O4. The cart shows the substitution on its own Ambeng line, apart from the plain one", cartText.includes(SUB) && ambengLines === 2);
    await pickDate(page, D3);
    await page.locator("#pickup-time").selectOption("12:30");
    await waitQuote(page);
    const reviewText = await quoteBox(page).innerText();
    const sub = 5000 * 2 + 4500 + 1500; const exp = sub + gst(sub);
    check("O5. Checkout review shows the substitution; the backend total is unchanged by it", reviewText.includes(SUB) && (await totalText(page)) === money(exp), `${await totalText(page)} vs ${money(exp)}`);
    await shot(page, "48-optional-modifier-checkout-mobile");
    const ref = await place(page);
    const d = await db();
    const o = d.food_orders.find((x) => x.order_reference === ref);
    const lines = d.food_order_items.filter((l) => l.order_id === o.id && l.item_name === "Ambeng Royal - 2 Pax");
    const withSub = lines.filter((l) => l.modifiers.some((m) => m.name === SUB && m.group === "No Beef Option" && m.price_delta_cents === 0));
    const plain = lines.filter((l) => l.modifiers.length === 0);
    const bentoLine = d.food_order_items.find((l) => l.order_id === o.id && l.item_name === "Executive Bento");
    check("O6. The order snapshot keeps the substitution on one line and none on the other", withSub.length === 1 && plain.length === 1 && bentoLine.modifiers.map((m) => m.name).join(",") === "Beef Rendang,Begedil");
    await page.context().close();

    const { page: a } = await newPage(browser, USERS.admin);
    await a.goto(`${APP}/admin/orders/${o.id}`); await settle(a);
    await seen(a.getByText(ref));
    const adminText = await a.locator("main").innerText();
    check("O7. Admin order detail shows the substitution", adminText.includes(SUB) && adminText.includes("Ambeng Royal - 2 Pax"));
    await shot(a, "49-optional-modifier-admin-detail");
    await a.context().close();
  }

  // ===== Tablet admin layout =====
  {
    const { page } = await newPage(browser, USERS.admin, { width: 820, height: 1180 });
    await page.goto(`${APP}/admin/orders?view=closed`); await settle(page);
    check("50. Admin Orders works on a tablet viewport", await seen(page.getByRole("navigation", { name: "Order views" })));
    await shot(page, "30-admin-orders-tablet");
    await page.context().close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  fs.writeFileSync(path.join(OUT, "e2e-food-results.json"), JSON.stringify(results, null, 2));
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
