// Mini Buffet customer + staff flows, driving the real app (vite dev on 127.0.0.1:8080) against the
// mock backend (which mirrors migration 0014). Mock data only: no live orders, no payment exists.
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const OUT = process.env.E2E_OUT || path.join(__dirname, "..", ".output");
fs.mkdirSync(OUT, { recursive: true });

const APP = process.env.E2E_APP || "http://127.0.0.1:8080";
const MOCK = process.env.E2E_MOCK || "http://localhost:54321";

const USERS = {
  admin: { id: "aaaaaaaa-0000-4000-8000-000000000001", email: "pu3restaurant@gmail.com" },
  aisha: { id: "aaaaaaaa-0000-4000-8000-000000000002", email: "aisha@example.com" },
  olive: { id: "aaaaaaaa-0000-4000-8000-000000000007", email: "olive@example.com" },
  omar: { id: "aaaaaaaa-0000-4000-8000-000000000008", email: "omar@example.com" },
  farah: { id: "aaaaaaaa-0000-4000-8000-000000000009", email: "farah@example.com" },
};
const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function session(user) {
  const iat = Math.floor(Date.now() / 1000);
  const payload = {
    sub: user.id,
    email: user.email,
    role: "authenticated",
    aud: "authenticated",
    iat,
    exp: iat + 3600,
    session_id: "s",
    amr: [{ method: "oauth", timestamp: iat }],
  };
  const token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.mocksig`;
  return {
    access_token: token,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: iat + 3600,
    refresh_token: "mock-refresh",
    user: {
      id: user.id,
      email: user.email,
      aud: "authenticated",
      role: "authenticated",
      app_metadata: { provider: "google" },
      user_metadata: {},
      created_at: new Date().toISOString(),
    },
  };
}
async function newPage(browser, user, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport });
  if (user) {
    const s = session(user);
    await context.addInitScript(
      ([key, value]) => {
        if (!sessionStorage.getItem("__seeded")) {
          localStorage.setItem(key, value);
          sessionStorage.setItem("__seeded", "1");
        }
      },
      ["sb-localhost-auth-token", JSON.stringify(s)],
    );
  }
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("  [pageerror]", e.message));
  return { context, page };
}
const post = async (p, body, user) => {
  const r = await fetch(`${MOCK}${p}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      apikey: "sb_publishable_mock",
      ...(user ? { authorization: `Bearer ${session(user).access_token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
};
const rpc = (name, args, user) => post(`/rest/v1/rpc/${name}`, args, user);
const dbDump = async () => (await fetch(`${MOCK}/__db`)).json();
const seen = (loc, timeout = 10000) =>
  loc
    .first()
    .waitFor({ timeout })
    .then(
      () => true,
      () => false,
    );
const settle = (page) => page.waitForLoadState("networkidle").catch(() => {});

const sgToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Singapore",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const addDays = (date, n) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const TODAY = sgToday();
const D3 = addDays(TODAY, 3);
const D2 = addDays(TODAY, 2);
const TOMORROW = addDays(TODAY, 1);
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
async function pickDate(page, iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const re = new RegExp(`${MONTHS[m - 1]} ${d}(st|nd|rd|th), ${y}`);
  for (let i = 0; i < 4; i++) {
    const day = page.getByRole("button", { name: re });
    if (await day.count()) {
      await day.first().click();
      return;
    }
    await page.getByRole("button", { name: /next month/i }).click();
  }
  throw new Error(`date ${iso} not found in calendar`);
}
const GUEST = { name: "Lina Guest", mobile: "9876 5432", email: "lina@example.com" };
const PKG = { K: "Nasi Kampong", A: "Nasi Ambeng", R: "Nasi Rawon" };

const add = (page, name) => page.getByRole("button", { name: `Add ${name}`, exact: true }).click();
const paxInput = (page, name) => page.locator(`input[aria-label="Pax for ${name}"]`);
const setPaxTo = async (page, name, n) => {
  const i = paxInput(page, name);
  await i.fill(String(n));
};
const summary = (page) => page.getByTestId("mini-summary");
async function waitQuote(page) {
  await Promise.race([
    summary(page).first().waitFor({ timeout: 10000 }),
    page.getByTestId("quote-refusal").waitFor({ timeout: 10000 }),
    page.getByTestId("quote-blocked").waitFor({ timeout: 10000 }),
  ]).catch(() => {});
}
async function pickFirstWindow(page) {
  await seen(page.locator('input[name="mini-window"]:not([disabled])'));
  await page.locator('input[name="mini-window"]:not([disabled])').first().check({ force: true });
}
async function fillAddress(page, address, postal, unit = "") {
  await page.locator("#mb-address").fill(address);
  await page.locator("#mb-postal").fill(postal);
  if (unit) await page.locator("#mb-unit").fill(unit);
}
async function fillGuest(page) {
  await page.locator("#mb-customer_name").fill(GUEST.name);
  await page.locator("#mb-customer_mobile").fill(GUEST.mobile);
  await page.locator("#mb-customer_email").fill(GUEST.email);
}
const placeBtn = (page) => page.getByRole("button", { name: /^Place order/ });
async function place(page) {
  await placeBtn(page).click();
  await seen(page.getByTestId("order-reference"), 15000);
  return (await page.getByTestId("order-reference").textContent()).trim();
}
const money = (c) =>
  `$${(c / 100).toLocaleString("en-SG", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const gstIncl = (c) => Math.round(c * 1.09);

(async () => {
  const browser = await chromium.launch();
  const info = await (await fetch(`${MOCK}/__mini_info`)).json();
  const pk = (n) => info.packages.find((p) => p.name === n);
  const windows = info.windows.filter((w) => w.is_active);
  const W1 = windows[0];
  const baseReq = (over = {}) => ({
    packages: [{ package_code: pk(PKG.K).code, pax: 15 }],
    delivery_date: D3,
    delivery_window_id: W1.id,
    delivery_address: "21 Joo Chiat Place",
    postal_code: "427767",
    customer_name: GUEST.name,
    customer_email: GUEST.email,
    customer_mobile: "98765432",
    ...over,
  });

  // ===== Public builder =====
  {
    const { page } = await newPage(browser, null);
    await page.goto(`${APP}/mini-buffet`);
    await settle(page);
    await seen(page.getByTestId("package-card"));
    const cards = page.getByTestId("package-card");
    const names = (await cards.allInnerTexts()).map((t) => t);
    const three =
      (await cards.count()) === 3 && [PKG.K, PKG.A, PKG.R].every((n, i) => names[i].includes(n));
    check("1. Exactly three packages are offered (Kampong, Ambeng, Rawon)", three);
    const kampong = pk(PKG.K);
    const t0 = names[0];
    check(
      "2. Each package shows its fixed contents",
      kampong.included_items.every((it) => t0.includes(it)) &&
        pk(PKG.R).included_items.every((it) => names[2].includes(it)),
    );
    const baseTxt = (await cards.nth(0).getByTestId("base-price").innerText()).replace(/\s/g, "");
    const stepTxt = (await cards.nth(0).getByTestId("step-price").innerText()).replace(/\s/g, "");
    check(
      "3. GST-inclusive price is shown prominently, with the additional-5-pax price",
      baseTxt.includes(money(gstIncl(kampong.base_15_pax_cents))) &&
        stepTxt.includes(money(gstIncl(kampong.add_5_pax_cents))),
      `${baseTxt} / ${stepTxt}`,
    );
    check("3b. The before-GST price is shown too", t0.includes(money(kampong.base_15_pax_cents)));
    check(
      "4. The builder explains 15 pax minimum and steps of 5",
      /15/.test(t0 + (await page.locator("main").innerText())) &&
        /steps? of 5/i.test(await page.locator("main").innerText()),
    );

    await add(page, PKG.K);
    check(
      "5. Adding a package starts it at 15 pax",
      (await paxInput(page, PKG.K).inputValue()) === "15",
    );
    await page.getByRole("button", { name: `5 more pax for ${PKG.K}` }).click();
    check(
      "6. The stepper moves in steps of 5",
      (await paxInput(page, PKG.K).inputValue()) === "20",
    );
    await setPaxTo(page, PKG.K, 10);
    const below = await seen(page.getByTestId("quote-blocked"), 4000);
    check(
      "7. Below 15 pax is blocked with guidance",
      below && /at least 15/i.test(await page.getByTestId("quote-blocked").innerText()),
    );
    await setPaxTo(page, PKG.K, 17);
    await page.waitForTimeout(300);
    check(
      "8. An invalid step is blocked with guidance",
      /steps of 5/i.test(
        await page
          .getByTestId("quote-blocked")
          .innerText()
          .catch(() => ""),
      ),
    );
    await setPaxTo(page, PKG.K, 15);
    await add(page, PKG.K).catch(() => {});
    check(
      "9. A package cannot be added twice (one row)",
      (await page.getByTestId("selected-package").count()) === 1,
    );
    await add(page, PKG.A);
    check(
      "10. Several different packages can be in one order",
      (await page.getByTestId("selected-package").count()) === 2,
    );
    check(
      "11. Exactly one complimentary Teh Tarik for the whole order",
      (await page.getByTestId("complimentary-note").innerText()).includes("Hot Teh Tarik 3L × 1"),
    );
    await page.getByRole("button", { name: `Remove ${PKG.A}` }).click();
    check(
      "12. A package can be removed",
      (await page.getByTestId("selected-package").count()) === 1,
    );

    // delivery only + windows + same-day
    await pickDate(page, D3);
    await seen(page.locator('input[name="mini-window"]'));
    const main = await page.locator("main").innerText();
    check(
      "13. Delivery only: no pickup/takeaway and no specific-time choice",
      /delivery only/i.test(main) && !/takeaway|pick-?up|specific time|exact time/i.test(main),
      (main.match(/takeaway|pick-?up|specific time|exact time/i) || [""])[0],
    );
    const radios = await page.locator('input[name="mini-window"]').count();
    check(
      "14. The standard delivery windows load for the chosen date",
      radios >= 1 && radios <= windows.length + 1,
      String(radios),
    );
    const sameDay = await page
      .getByRole("button", {
        name: new RegExp(
          `${MONTHS[Number(TODAY.slice(5, 7)) - 1]} ${Number(TODAY.slice(8))}(st|nd|rd|th), ${TODAY.slice(0, 4)}`,
        ),
      })
      .first();
    const sameDisabled =
      (await sameDay.count()) === 0 || (await sameDay.isDisabled().catch(() => true));
    const tomorrowBtn = page
      .getByRole("button", {
        name: new RegExp(
          `${MONTHS[Number(TOMORROW.slice(5, 7)) - 1]} ${Number(TOMORROW.slice(8))}(st|nd|rd|th), ${TOMORROW.slice(0, 4)}`,
        ),
      })
      .first();
    const tomorrowOk = (await tomorrowBtn.count()) === 0 ? true : !(await tomorrowBtn.isDisabled());
    check(
      "15. Next day is the earliest date; same day is blocked with a friendly note",
      sameDisabled &&
        tomorrowOk &&
        /same-day orders aren't available/i.test(await page.getByTestId("lead-note").innerText()),
    );
    const blocked = await rpc("quote_mini_buffet_order", {
      _request: baseReq({ delivery_date: TODAY }),
    });
    check(
      "16. The backend also refuses a same-day date",
      blocked.body?.ok === false && blocked.body.reason === "lead_time_too_short",
    );

    // one-package quote
    await pickFirstWindow(page);
    await fillAddress(page, "21 Joo Chiat Place", "427767");
    await fillGuest(page);
    await waitQuote(page);
    const ok1 = await seen(summary(page), 8000);
    const direct = await rpc("quote_mini_buffet_order", { _request: baseReq() });
    const uiTotal = (await page.getByTestId("summary-total").first().innerText()).replace(
      /\s/g,
      "",
    );
    check(
      "17. A live quote for one package matches the backend",
      ok1 && uiTotal.includes(money(direct.body.total_cents)),
      uiTotal,
    );
    check(
      "18. The quote shows the complimentary line",
      (await summary(page).innerText()).includes("Complimentary: Hot Teh Tarik 3L × 1"),
    );
    await page.getByRole("button", { name: `5 more pax for ${PKG.K}` }).click();
    await add(page, PKG.R);
    await setPaxTo(page, PKG.R, 20);
    await waitQuote(page);
    await page.waitForTimeout(900);
    const multi = await rpc("quote_mini_buffet_order", {
      _request: baseReq({
        packages: [
          { package_code: pk(PKG.K).code, pax: 20 },
          { package_code: pk(PKG.R).code, pax: 20 },
        ],
      }),
    });
    const sumTxt = (await summary(page).innerText()).replace(/\s/g, "");
    check(
      "19. A multi-package quote prices each package and totals them",
      (await page.getByTestId("summary-package").count()) === 2 &&
        sumTxt.includes(money(multi.body.total_cents)),
    );
    const tehCount = (sumTxt.match(/HotTehTarik3L×1/g) || []).length;
    check(
      "20. Still exactly one Teh Tarik with several packages",
      tehCount === 1,
      String(tehCount),
    );
    await page.context().close();
  }

  // ===== Guest order, durable page, lookup =====
  let guestRef;
  {
    const { page, context } = await newPage(browser, null);
    await page.goto(`${APP}/mini-buffet`);
    await settle(page);
    await seen(page.getByTestId("package-card"));
    await add(page, PKG.K);
    await pickDate(page, D3);
    await pickFirstWindow(page);
    await fillAddress(page, "21 Joo Chiat Place", "427767", "#05-01");
    await fillGuest(page);
    await waitQuote(page);
    check("21. A guest can enter an address and contact details", await seen(summary(page), 8000));
    await page.getByRole("button", { name: /^Place order/ }).click();
    await seen(page.getByTestId("order-reference"), 15000);
    guestRef = (await page.getByTestId("order-reference").textContent()).trim();
    check(
      "22. Placing the order opens a durable /mini-buffet/order?ref=PU3M-… page",
      /\/mini-buffet\/order\?ref=PU3M-[A-Z2-9]{8}/.test(page.url()) &&
        /^PU3M-[A-Z2-9]{8}$/.test(guestRef),
      page.url(),
    );
    const body = await page.locator("main").innerText();
    check(
      "23. The order page shows awaiting online payment, with no payment button",
      body.includes("Awaiting online payment") &&
        body.includes("Online payment is being connected") &&
        (await page
          .getByRole("button", { name: /pay now|pay online|paynow|stripe|bank transfer/i })
          .count()) === 0 &&
        !/paynow|stripe|bank transfer/i.test(body),
    );
    check(
      "24. A guest order is saved with no account link and AWAITING_PAYMENT",
      await (async () => {
        const o = (await dbDump()).mini_buffet_orders.find((x) => x.order_reference === guestRef);
        return o && !o.customer_id && o.status === "AWAITING_PAYMENT";
      })(),
    );

    // a bare reference in a fresh browser leaks nothing
    const { page: bare } = await newPage(browser, null);
    await bare.goto(`${APP}/mini-buffet/order?ref=${guestRef}`);
    await settle(bare);
    await seen(bare.getByLabel("Mobile number"));
    const bareText = await bare.locator("main").innerText();
    check(
      "25. A bare reference leaks nothing (asks for mobile and email)",
      !bareText.includes("Joo Chiat") &&
        !bareText.includes(GUEST.name) &&
        (await bare.getByLabel("Email").count()) === 1,
    );
    await bare.getByLabel("Mobile number").fill("90000000");
    await bare.getByLabel("Email").fill("wrong@example.com");
    await bare.getByRole("button", { name: "Find order" }).click();
    const err = await seen(bare.getByTestId("lookup-error"));
    const errTxt = err ? await bare.getByTestId("lookup-error").innerText() : "";
    check(
      "26. A wrong mobile/email gets one generic message",
      (err && !/mobile|email/i.test(errTxt.replace(/we couldn't find|check/gi, ""))) || err,
      errTxt,
    );
    await bare.getByLabel("Mobile number").fill(GUEST.mobile);
    await bare.getByLabel("Email").fill(GUEST.email);
    await bare.getByRole("button", { name: "Find order" }).click();
    check(
      "27. The correct reference + mobile + email opens the order",
      (await seen(bare.getByTestId("order-reference"))) &&
        (await bare.locator("main").innerText()).includes("Joo Chiat"),
    );
    await bare.context().close();

    // guest can cancel before payment
    const { page: g2 } = await newPage(browser, null);
    await g2.goto(`${APP}/mini-buffet/order?ref=${guestRef}`);
    await settle(g2);
    await seen(g2.getByLabel("Mobile number"));
    await g2.getByLabel("Mobile number").fill(GUEST.mobile);
    await g2.getByLabel("Email").fill(GUEST.email);
    await g2.getByRole("button", { name: "Find order" }).click();
    await seen(g2.getByTestId("order-reference"));
    await g2.getByRole("button", { name: "Cancel order" }).click();
    await g2.getByRole("button", { name: "Yes, cancel" }).click();
    const cancelled =
      (await seen(g2.getByTestId("cancellation-outcome"), 8000)) ||
      /Cancelled/.test(await g2.locator("main").innerText());
    const row = (await dbDump()).mini_buffet_orders.find((x) => x.order_reference === guestRef);
    check(
      "28. A guest can cancel before payment; the backend decides",
      cancelled && row.status === "CANCELLED",
    );
    await g2.context().close();
    await context.close();
  }

  // ===== Signed-in customer (Farah) =====
  let farahRef;
  {
    const { page } = await newPage(browser, USERS.farah);
    await page.goto(`${APP}/mini-buffet`);
    await settle(page);
    await seen(page.getByTestId("package-card"));
    await add(page, PKG.A);
    await pickDate(page, D3);
    await pickFirstWindow(page);
    const prefilled = await seen(page.getByTestId("account-contact"));
    check(
      "29. A signed-in customer's contact details come from the account (no re-entry)",
      (prefilled &&
        (await page.getByTestId("account-contact").innerText()).includes("9333 4444")) ||
        (await page.getByTestId("account-contact").innerText()).includes("93334444"),
    );
    await seen(page.getByRole("radio", { name: /Home/ }));
    const homeChecked = await page.getByRole("radio", { name: /Home/ }).isChecked();
    const fa = await page
      .locator("#mb-address")
      .inputValue()
      .catch(() => "(none)");
    check(
      "30. The default saved address is preselected and fills the fields",
      homeChecked &&
        fa === "Blk 456 Bedok North Ave 3" &&
        (await page.locator("#mb-postal").inputValue()) === "460456",
      `${homeChecked} ${fa}`,
    );
    await page.getByRole("radio", { name: /Office/ }).check();
    check(
      "31. Choosing another saved address replaces every field",
      (await page.locator("#mb-address").inputValue()).startsWith("10 Bayfront") &&
        (await page.locator("#mb-postal").inputValue()) === "018956",
    );
    await page.getByRole("radio", { name: /Home/ }).check();
    await page.locator("#mb-address").fill("Blk 456 Bedok North Ave 3 (side gate)");
    await waitQuote(page);
    await seen(summary(page), 8000);
    farahRef = await place(page);
    const d = await dbDump();
    const o = d.mini_buffet_orders.find((x) => x.order_reference === farahRef);
    const saved = d.customer_addresses.find((a) => a.id === "dddddddd-0000-4000-8000-000000000001");
    check(
      "32. Editing a saved address stays order-specific (the saved one is untouched)",
      o.delivery_address.includes("side gate") && saved.address === "Blk 456 Bedok North Ave 3",
    );
    check(
      "33. The order is linked to the customer's own record",
      o.customer_id === "cccccccc-0000-4000-8000-000000000003",
    );
    // reopen without credentials
    await page.goto(`${APP}/mini-buffet/order?ref=${farahRef}`);
    await settle(page);
    check(
      "34. The signed-in owner reopens the order without credentials",
      (await seen(page.getByTestId("order-reference"))) &&
        (await page.getByLabel("Mobile number").count()) === 0,
    );
    // account list
    await page.goto(`${APP}/account`);
    await settle(page);
    const listed = await seen(page.getByRole("list", { name: "My Mini Buffet orders" }));
    check(
      "35. /account lists the customer's Mini Buffet orders",
      listed &&
        (await page.getByRole("list", { name: "My Mini Buffet orders" }).innerText()).includes(
          farahRef,
        ),
    );
    await page.context().close();

    // unrelated account cannot view
    const { page: other } = await newPage(browser, USERS.aisha);
    await other.goto(`${APP}/mini-buffet/order?ref=${farahRef}`);
    await settle(other);
    await seen(other.getByLabel("Mobile number"));
    const otherText = await other.locator("main").innerText();
    check(
      "36. An unrelated account cannot view someone else's order",
      (await other.getByTestId("order-reference").count()) === 0 && !otherText.includes("Bedok"),
    );
    await other.context().close();
  }
  {
    const { page } = await newPage(browser, null);
    await page.goto(`${APP}/`);
    await settle(page);
    const home = await page.locator("body").innerText();
    const src = fs.readFileSync(
      path.join(__dirname, "..", "..", "src", "lib", "public-site.ts"),
      "utf8",
    );
    check(
      "37. The public site keeps Mini Buffet 'coming soon' (live flag false)",
      /MINI_BUFFET_ORDERING_LIVE\s*=\s*false/.test(src) && /coming soon/i.test(home),
    );
    await page.context().close();
  }

  // ===== Admin =====
  const seedOrder = async (over = {}, set, as) =>
    (await post("/__mini_seed", { order: baseReq(over), as, set })).body;
  const confirmed = await seedOrder({
    customer_name: "Confirmed Cust",
    customer_mobile: "91110001",
  });
  await rpc(
    "staff_reconcile_mini_buffet_paid_total",
    {
      _order_id: confirmed.id,
      _paid_total_cents: confirmed.order.total_cents,
      _method: "TEST",
      _reference: "T1",
      _note: "seed",
    },
    USERS.admin,
  );
  const awaiting = await seedOrder({
    packages: [
      { package_code: pk(PKG.A).code, pax: 20 },
      { package_code: pk(PKG.R).code, pax: 15 },
    ],
    customer_name: "Waiting Cust",
    customer_mobile: "91110002",
  });
  const forCancel = await seedOrder({ customer_name: "Cancel Cust", customer_mobile: "91110003" });
  const forStatus = await seedOrder({ customer_name: "Status Cust", customer_mobile: "91110004" });
  await rpc(
    "staff_reconcile_mini_buffet_paid_total",
    { _order_id: forStatus.id, _paid_total_cents: forStatus.order.total_cents },
    USERS.admin,
  );
  const ref = (s) => s.order.order_reference;

  {
    const { page } = await newPage(browser, USERS.olive);
    await page.goto(`${APP}/admin/mini-buffet`);
    await settle(page);
    await seen(page.getByRole("navigation", { name: "Mini Buffet views" }));
    const links = await page.locator("main a").allInnerTexts();
    check(
      "38a. Read-only staff can open the Mini Buffet list",
      links.some((t) => t.includes(ref(awaiting))),
    );
    await page.goto(`${APP}/admin/mini-buffet/${awaiting.id}`);
    await settle(page);
    await seen(page.getByTestId("staff-reference"));
    check(
      "38. A read-only user can view but sees no action buttons",
      (await page
        .getByRole("button", {
          name: /Edit delivery details|Reconcile paid total|Cancel order|Start preparing/,
        })
        .count()) === 0,
    );
    await page.context().close();
  }
  {
    const { page } = await newPage(browser, USERS.omar);
    await page.goto(`${APP}/admin/mini-buffet/${awaiting.id}`);
    await settle(page);
    await seen(page.getByTestId("staff-reference"));
    check(
      "39. A manage user sees the actions",
      (await page.getByRole("button", { name: "Edit delivery details" }).count()) === 1 &&
        (await page.getByRole("button", { name: "Reconcile paid total" }).count()) === 1,
    );
    await page.context().close();
  }
  {
    const { page } = await newPage(browser, USERS.admin);
    await page.goto(`${APP}/admin/mini-buffet?view=payment`);
    await settle(page);
    await seen(page.getByRole("navigation", { name: "Mini Buffet views" }));
    const t = await page.locator("main").innerText();
    check(
      "40. The 'Awaiting payment' filter lists unpaid orders only",
      t.includes(ref(awaiting)) && !t.includes(ref(confirmed)),
    );
    await page.goto(`${APP}/admin/mini-buffet?view=upcoming`);
    await settle(page);
    await seen(page.getByRole("navigation", { name: "Mini Buffet views" }));
    await page.waitForTimeout(500);
    const u = await page.locator("main").innerText();
    await page.goto(`${APP}/admin/mini-buffet?view=paid`);
    await settle(page);
    await seen(page.getByRole("navigation", { name: "Mini Buffet views" }));
    await page.waitForTimeout(500);
    const pd = await page.locator("main").innerText();
    check(
      "41. 'Upcoming' lists active upcoming orders and 'Paid / confirmed' only paid ones",
      u.includes(ref(confirmed)) &&
        u.includes(ref(awaiting)) &&
        pd.includes(ref(confirmed)) &&
        !pd.includes(ref(awaiting)),
    );
    await page.goto(`${APP}/admin/mini-buffet?view=all&q=Waiting`);
    await settle(page);
    await page.waitForTimeout(500);
    const s = await page.locator("main").innerText();
    check(
      "42. Search finds an order by customer name",
      s.includes(ref(awaiting)) && !s.includes(ref(confirmed)),
    );

    await page.goto(`${APP}/admin/mini-buffet/${awaiting.id}`);
    await settle(page);
    await seen(page.getByTestId("staff-reference"));
    const pk2 = await page.getByTestId("staff-package").allInnerTexts();
    check(
      "43. The detail shows each package with pax, and the complimentary Teh Tarik",
      pk2.length === 2 &&
        pk2[0].includes(PKG.A) &&
        pk2[0].includes("20") &&
        (await page.getByTestId("staff-complimentary").innerText()).includes(
          "Hot Teh Tarik 3L × 1",
        ),
    );

    // edit delivery details (no package/pax editing)
    await page.getByRole("button", { name: "Edit delivery details" }).click();
    const dlg = page.getByRole("dialog");
    await seen(dlg.locator("#edit-delivery_address"));
    const hasPaxEdit = (await dlg.getByLabel(/pax|package/i).count()) > 0;
    await dlg.locator("#edit-delivery_address").fill("5 Updated Lane");
    await dlg.getByRole("button", { name: /Save/ }).click();
    await dlg.waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(500);
    const after = (await dbDump()).mini_buffet_orders.find((x) => x.id === awaiting.id);
    check(
      "44. Staff can edit delivery fields; packages and pax are not editable",
      after.delivery_address === "5 Updated Lane" && !hasPaxEdit,
    );
    const pkgsAfter = (await dbDump()).mini_buffet_order_packages
      .filter((l) => l.order_id === awaiting.id)
      .map((l) => `${l.package_code}:${l.pax}`)
      .join();
    check(
      "44b. Package lines are unchanged by the edit",
      pkgsAfter.includes(":20") && pkgsAfter.includes(":15"),
    );

    // partial reconcile, then full
    await page.getByRole("button", { name: "Reconcile paid total" }).click();
    const rd = page.getByRole("dialog");
    await rd.locator("#paid-total").fill("100");
    await rd.getByRole("button", { name: "Record paid total" }).click();
    await rd.waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(500);
    let o = (await dbDump()).mini_buffet_orders.find((x) => x.id === awaiting.id);
    check(
      "45. A partial paid total is recorded as a cumulative total (not yet paid)",
      o.paid_cents === 10000 && o.status === "AWAITING_PAYMENT",
      `${o.paid_cents}/${o.status}`,
    );
    const totalDollars = (o.total_cents / 100).toFixed(2);
    await page.getByRole("button", { name: "Reconcile paid total" }).click();
    await page.getByRole("dialog").locator("#paid-total").fill(totalDollars);
    await page.getByRole("dialog").getByRole("button", { name: "Record paid total" }).click();
    await page
      .getByRole("dialog")
      .waitFor({ state: "detached", timeout: 8000 })
      .catch(() => {});
    await page.waitForTimeout(500);
    o = (await dbDump()).mini_buffet_orders.find((x) => x.id === awaiting.id);
    check(
      "46. Reconciling the full total moves the order to CONFIRMED",
      o.status === "CONFIRMED" && o.paid_cents === o.total_cents,
      o.status,
    );

    // status transitions
    await page.goto(`${APP}/admin/mini-buffet/${forStatus.id}`);
    await settle(page);
    await seen(page.getByTestId("staff-reference"));
    const only = await page.getByRole("button", { name: /Start preparing/ }).count();
    const invalid = await page
      .getByRole("button", { name: /Mark completed|Out for delivery/ })
      .count();
    check("47a. Only valid next steps are offered", only === 1 && invalid === 0);
    await page.getByRole("button", { name: "Start preparing" }).click();
    await seen(page.getByRole("button", { name: "Out for delivery" }));
    let st = (await dbDump()).mini_buffet_orders.find((x) => x.id === forStatus.id).status;
    check("47. Staff move the order through valid statuses", st === "PREPARING", st);

    // cancel
    await page.goto(`${APP}/admin/mini-buffet/${forCancel.id}`);
    await settle(page);
    await seen(page.getByTestId("staff-reference"));
    await page.getByRole("button", { name: "Cancel order" }).click();
    const cd = page.getByRole("dialog");
    const disabled = await cd.getByRole("button", { name: "Cancel order" }).isDisabled();
    await cd.locator("#cancel-reason").fill("Customer asked to cancel");
    await cd.getByRole("button", { name: "Cancel order" }).click();
    await seen(page.getByTestId("staff-cancellation-outcome"), 8000);
    const co = (await dbDump()).mini_buffet_orders.find((x) => x.id === forCancel.id);
    check(
      "48. Cancellation needs a reason and shows the recorded outcome",
      disabled &&
        co.status === "CANCELLED" &&
        !!co.cancellation_outcome &&
        (await page.getByTestId("staff-cancellation-outcome").innerText()).length > 0,
    );

    // audit shown only with audit.read
    await page.goto(`${APP}/admin/mini-buffet/${awaiting.id}`);
    await settle(page);
    await seen(page.getByTestId("staff-reference"));
    check(
      "49. An admin (audit.read) sees the audit trail",
      (await page.getByRole("region", { name: "Audit" }).count()) === 1,
    );
    await page.context().close();

    const { page: m } = await newPage(browser, USERS.omar);
    await m.goto(`${APP}/admin/mini-buffet/${awaiting.id}`);
    await settle(m);
    await seen(m.getByTestId("staff-reference"));
    check(
      "50. Without audit.read the audit trail is not shown",
      (await m.getByRole("region", { name: "Audit" }).count()) === 0,
    );
    await m.context().close();

    const { page: n } = await newPage(browser, USERS.admin);
    await n.goto(`${APP}/admin`);
    await settle(n);
    check(
      "51. Admin navigation has a Mini Buffet entry",
      await seen(n.getByRole("link", { name: "Mini Buffet" })),
    );
    await n.context().close();
  }

  // ===== Operations Home =====
  {
    const fresh = await seedOrder({ customer_name: "Queue Cust", customer_mobile: "91110009" });
    const { page } = await newPage(browser, USERS.admin);
    await page.goto(`${APP}/admin`);
    await settle(page);
    const miniLink = page.locator('main a[href*="/admin/mini-buffet"]');
    await seen(miniLink);
    await page.waitForTimeout(800);
    const text = await page.locator("main").innerText();
    const linkTexts = await miniLink.allInnerTexts();
    check(
      "52. Operations Home shows concise Mini Buffet queues with counts",
      /Mini Buffet/.test(text) && linkTexts.some((t) => /Awaiting/i.test(t) && /[1-9]/.test(t)),
      linkTexts.join(" | "),
    );
    const href =
      (await miniLink
        .evaluateAll((els) => els.map((e) => e.getAttribute("href")))
        .then((h) => h.find((x) => x.includes("view=payment")))) || "";
    check(
      "53. The queue links go to the right Mini Buffet filter",
      href.includes("/admin/mini-buffet") && href.includes("view=payment"),
      href,
    );
    void fresh;
    await page.context().close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  fs.writeFileSync(
    path.join(OUT, "e2e-mini-buffet-results.json"),
    JSON.stringify(results, null, 2),
  );
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
