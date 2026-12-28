// Catering V1 frontend, end to end against the mock backend (which mirrors migration 0013).
const { chromium } = require("playwright");

const APP = process.env.E2E_APP || "http://127.0.0.1:8080";
const MOCK = process.env.E2E_MOCK || "http://localhost:54321";
const USERS = {
  admin: { id: "aaaaaaaa-0000-4000-8000-000000000001", email: "pu3restaurant@gmail.com" },
  aisha: { id: "aaaaaaaa-0000-4000-8000-000000000002", email: "aisha@example.com" },
  siti: { id: "aaaaaaaa-0000-4000-8000-000000000003", email: "siti@example.com" },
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
  const payload = { sub: user.id, email: user.email, role: "authenticated", aud: "authenticated", iat, exp: iat + 3600, session_id: "s", amr: [{ method: "oauth", timestamp: iat }] };
  const token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.mocksig`;
  return { access_token: token, token_type: "bearer", expires_in: 3600, expires_at: iat + 3600, refresh_token: "mock-refresh", user: { id: user.id, email: user.email, aud: "authenticated", role: "authenticated", app_metadata: { provider: "google" }, user_metadata: {}, created_at: new Date().toISOString() } };
}
async function newPage(browser, user, viewport = { width: 1280, height: 1000 }) {
  const context = await browser.newContext({ viewport });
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
const post = async (p, body, user) => {
  const r = await fetch(`${MOCK}${p}`, { method: "POST", headers: { "content-type": "application/json", apikey: "sb_publishable_mock", ...(user ? { authorization: `Bearer ${session(user).access_token}` } : {}) }, body: JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
};
const dbDump = async () => (await fetch(`${MOCK}/__db`)).json();
const settle = (page) => page.waitForLoadState("networkidle").catch(() => {});
const sgToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const TODAY = sgToday();
const FAR = addDays(TODAY, 30), CAP = addDays(TODAY, 7), URGENT = addDays(TODAY, 1);
const has = async (loc, timeout = 8000) => loc.first().waitFor({ timeout }).then(() => true, () => false);
const bodyText = (page) => page.locator("body").innerText();

let INFO;
function selectionsFor(pkg, pick = {}) {
  return pkg.courses.map((c) => ({ course_id: c.id, option_ids: c.options.slice(0, c.choose_count).map((o) => o.id) }));
}
function baseOrder(over = {}) {
  const pkg = INFO.packages[0];
  return { package_code: pkg.code, pax: 60, selections: selectionsFor(pkg), event_date: FAR, serve_time: "12:00", collection_time: "16:00", collection_next_day: false, venue_name: "Office", venue_address: "10 Anson Road", postal_code: "079903", setup_type: "STANDARD", extra_tables_requested: 0, extra_chairs_requested: 0, has_direct_lift: true, unloading_distance: "UNDER_20M", difficult_access: false, security_check: false, pass_exchange: false, escort_required: false, corporate_needs: [], contact_name: "Seed Contact", contact_email: "seed@example.com", contact_mobile: "81112222", ...over };
}
const seed = (order, as, set) => post("/__cat_seed", { order: baseOrder(order), as, set }).then((r) => r.body);

async function fillMenu(page) {
  const groups = page.locator("#catering-menu fieldset");
  const n = await groups.count();
  for (let i = 0; i < n; i++) {
    const g = groups.nth(i);
    if (await g.locator("input[type=checkbox]").count()) {
      await g.locator("input[type=checkbox]").nth(0).check(); await g.locator("input[type=checkbox]").nth(1).check();
    } else await g.locator("input[type=radio]").first().check();
  }
}
async function openBuilder(page, pkgName = "Nusantara Heritage") {
  await page.goto(`${APP}/catering`); await settle(page);
  await page.getByRole("article", { name: pkgName }).getByRole("button", { name: "Start a request" }).click();
}
async function fillBuilder(page, o = {}) {
  await openBuilder(page);
  await page.locator("#catering-pax-input").fill(String(o.pax ?? 60));
  if (!o.skipMenu) await fillMenu(page);
  await page.locator("#catering-date").fill(o.date ?? FAR);
  await page.locator("#catering-serve").fill(o.serve ?? "12:00");
  await page.locator("#catering-collect").fill(o.collect ?? "16:00");
  if (o.nextDay) await page.getByLabel("Collect the next day").check();
  if (!o.keepVenue) {
    await page.locator("#catering-venue-name").fill(o.venue ?? "Event Hall");
    await page.locator("#catering-address").fill(o.address ?? "10 Anson Road");
    await page.locator("#catering-postal").fill(o.postal ?? "079903");
  }
  await page.getByRole("group", { name: /direct lift/ }).getByText("Yes", { exact: true }).click();
  if (o.guest) {
    await page.locator("#catering-name").fill(o.guest.name);
    await page.locator("#catering-email").fill(o.guest.email);
    await page.locator("#catering-mobile").fill(o.guest.mobile);
  }
}
const aside = (page) => page.locator("aside");
async function totalText(page) {
  const t = aside(page).getByTestId("catering-total");
  await t.waitFor({ timeout: 10000 });
  return (await t.textContent()).trim();
}
const refFromUrl = (page) => new URL(page.url()).searchParams.get("ref");

(async () => {
  INFO = await (await fetch(`${MOCK}/__cat_info`)).json();
  const browser = await chromium.launch();

  // ===== Customer 1-2 =====
  let { page } = await newPage(browser, null);
  await page.goto(`${APP}/catering`); await settle(page);
  const articles = page.getByRole("region", { name: "Packages" }).getByRole("article");
  check("1 catalogue renders the three packages", (await articles.count()) === 3 && (await bodyText(page)).includes("Nusantara Heritage") && (await bodyText(page)).includes("SG Delights"));
  const card = page.getByRole("article", { name: "Nusantara Heritage" });
  const ct = await card.innerText();
  check("2 GST-inclusive price is prominent, pre-GST secondary", /From \$21\.80\/pax/.test(ct) && /\$20\.00\/pax before GST/.test(ct) && /Minimum 50 pax/.test(ct) && /8 \+ 1 course/.test(ct), ct.replace(/\n/g, " | ").slice(0, 120));

  // 3 below 50
  await openBuilder(page);
  await page.locator("#catering-pax-input").fill("40");
  const belowMsg = await has(page.getByText("Catering packages start from 50 guests.").first());
  await page.getByRole("button", { name: "Send catering request" }).click();
  const before = (await dbDump()).catering_orders.length;
  check("3 below-50 pax is blocked with a clear message", belowMsg && before === 0 && !(await has(aside(page).getByTestId("catering-total"), 1500)));

  // 4 choose-1, 5 choose-2
  const rice = page.getByRole("group", { name: "Rice" });
  await rice.getByLabel("Nasi Putih").check();
  check("4 choose-1 course is a radio with selected/required count", (await rice.locator("input[type=radio]").count()) === 4 - 1 && (await rice.innerText()).includes("Selected 1 of 1"));
  const veg = page.getByRole("group", { name: "Vegetables" });
  const boxes = veg.locator("input[type=checkbox]");
  await boxes.nth(0).check(); await boxes.nth(1).check();
  check("5 choose-2 course is capped at two with count shown", (await boxes.nth(2).isDisabled()) && (await veg.innerText()).includes("Selected 2 of 2"));

  // 6 surcharge quote (Nasi Kuning +$1)
  await page.locator("#catering-pax-input").fill("60");
  await fillMenu(page);
  await rice.getByLabel("Nasi Kuning").check();
  await page.locator("#catering-date").fill(FAR);
  await page.locator("#catering-serve").fill("12:00"); await page.locator("#catering-collect").fill("16:00");
  await page.locator("#catering-venue-name").fill("Event Hall"); await page.locator("#catering-address").fill("10 Anson Road"); await page.locator("#catering-postal").fill("079903");
  const t6 = await totalText(page);
  const a6 = await aside(page).innerText();
  check("6 surcharge is quoted GST-inclusive and in the total", t6 === "$1536.90" && /\+\$1\.09\/pax/.test(a6), `${t6}`);

  // 7 normal quote
  await rice.getByLabel("Nasi Putih").check();
  await page.waitForTimeout(700);
  const t7 = await totalText(page); const a7 = await aside(page).innerText();
  check("7 normal quote shows total, 50% deposit, balance and due date", t7 === "$1471.50" && /\$735\.75/.test(a7) && /Balance due by/.test(a7) && !/confirmed/i.test(a7.replace(/not a confirmed/i, "")), t7);

  // 8 capacity, 9 urgent
  await page.locator("#catering-date").fill(CAP);
  check("8 capacity-review notice appears", await has(aside(page).getByText("Your event is within our preferred 2-week notice period. PU3 will confirm availability after reviewing your request.")));
  await page.locator("#catering-date").fill(URGENT);
  check("9 urgent notice appears", await has(aside(page).getByText("This is a short-notice request. PU3 will review availability as soon as possible.")));
  await page.locator("#catering-date").fill(FAR);

  // 10 corporate
  await page.getByLabel("Ordering for a company or organisation?").check();
  await page.getByLabel("Company or organisation name").fill("Acme Pte Ltd");
  await page.getByLabel("Purchase order required").check();
  check("10 corporate quote shows the corporate review notice", await has(aside(page).getByText("PU3 will review the company requirements and prepare the appropriate quotation/payment arrangement.")) && (await bodyText(page)).includes("PU3 will review your procurement requirements and contact you with the next steps."));
  await page.getByLabel("Ordering for a company or organisation?").uncheck();

  // 11-13 setup fee
  await page.locator("#catering-collect").fill("16:00");
  await page.waitForTimeout(700); await totalText(page);
  const a11 = await aside(page).innerText();
  check("11 setup before 9 PM is $150", /Setup and teardown\s*\$150\.00 before GST/.test(a11.replace(/\n/g, " ")) , a11.replace(/\n/g, " ").match(/Setup and teardown[^G]*/)?.[0]);
  await page.locator("#catering-collect").fill("21:00");
  await page.waitForTimeout(700); await totalText(page);
  const a12 = (await aside(page).innerText()).replace(/\n/g, " ");
  check("12 setup at or after 9 PM is $200", /Setup and teardown\s*\$200\.00 before GST/.test(a12));
  await page.locator("#catering-collect").fill("09:00"); await page.getByLabel("Collect the next day").check();
  await page.waitForTimeout(700); await totalText(page);
  const a13 = (await aside(page).innerText()).replace(/\n/g, " ");
  check("13 next-day collection is $200 and the same-day rule is explained", /Setup and teardown\s*\$200\.00 before GST/.test(a13) && (await bodyText(page)).includes("Collection is after serving time on the same day, unless you choose next-day collection."));
  await page.context().close();

  // 14-15 signed-in saved address, 17 signed-in submission
  ({ page } = await newPage(browser, USERS.farah));
  await openBuilder(page); await settle(page);
  const addrVal = await page.locator("#catering-address").inputValue().catch(() => "");
  const nameVal = await page.locator("#catering-name").inputValue().catch(() => "");
  check("14 signed-in customer gets saved address and profile prefilled", /Bedok North/.test(addrVal) && /Farah/.test(nameVal) && (await bodyText(page)).includes("Use a saved address"), `${addrVal} / ${nameVal}`);
  // 17 first: submit unedited
  await page.locator("#catering-pax-input").fill("60"); await fillMenu(page);
  await page.locator("#catering-date").fill(FAR); await page.locator("#catering-serve").fill("12:00"); await page.locator("#catering-collect").fill("16:00");
  await page.locator("#catering-venue-name").fill("Home");
  await page.getByRole("group", { name: /direct lift/ }).getByText("Yes", { exact: true }).click();
  await totalText(page);
  await page.getByRole("button", { name: "Send catering request" }).click();
  await page.waitForURL(/\/catering\/request\?ref=PU3C-/, { timeout: 15000 }).catch(() => {});
  const farahRef = refFromUrl(page);
  let d = await dbDump(); const fo = d.catering_orders.find((o) => o.order_reference === farahRef);
  check("17 signed-in submission is linked to the account and goes to the durable URL", fo && fo.customer_id === "cccccccc-0000-4000-8000-000000000003" && /^PU3C-[A-Z0-9]{8}$/.test(farahRef) && (await has(page.getByRole("article", { name: `Catering request ${farahRef}` }))), farahRef);
  // 15 edited address
  await openBuilder(page); await settle(page);
  await page.locator("#catering-address").fill("77 Edited Street");
  const edMsg = await has(page.getByText("You've changed this address for this request only."));
  await page.locator("#catering-pax-input").fill("60"); await fillMenu(page);
  await page.locator("#catering-date").fill(FAR); await page.locator("#catering-serve").fill("12:00"); await page.locator("#catering-collect").fill("16:00");
  await page.locator("#catering-venue-name").fill("Office");
  await page.getByRole("group", { name: /direct lift/ }).getByText("Yes", { exact: true }).click();
  await totalText(page);
  await page.getByRole("button", { name: "Send catering request" }).click();
  await page.waitForURL(/\/catering\/request\?ref=PU3C-/, { timeout: 15000 }).catch(() => {});
  d = await dbDump(); const eo = d.catering_orders.find((o) => o.order_reference === refFromUrl(page));
  const home = d.customer_addresses.find((a) => a.id === "dddddddd-0000-4000-8000-000000000001");
  check("15 an edited saved address applies to this order only", edMsg && eo?.venue_address === "77 Edited Street" && home.address === "Blk 456 Bedok North Ave 3");
  await page.context().close();

  // 16 guest submission, 18 durable URL
  ({ page } = await newPage(browser, null));
  const GUEST = { name: "Guest Gina", email: "gina@example.com", mobile: "9555 1234" };
  await fillBuilder(page, { guest: GUEST, venue: "Gina Secret Hall" });
  await totalText(page);
  await page.getByRole("button", { name: "Send catering request" }).click();
  await page.waitForURL(/\/catering\/request\?ref=PU3C-/, { timeout: 15000 }).catch(() => {});
  const ginaRef = refFromUrl(page);
  d = await dbDump(); const go = d.catering_orders.find((o) => o.order_reference === ginaRef);
  const art = page.getByRole("article", { name: `Catering request ${ginaRef}` });
  const gt = (await has(art)) ? await art.innerText() : "";
  check("16 guest submission creates a review request, never a confirmed one", go && go.customer_id === null && go.status === "PENDING_REVIEW" && /Under review/.test(gt) && !/Your catering is confirmed/.test(gt));
  check("18 the durable reference URL is /catering/request?ref=PU3C-…", /\/catering\/request\?ref=PU3C-[A-Z0-9]{8}$/.test(page.url()) && gt.includes(ginaRef));
  await page.context().close();

  // 19 bare ref leaks nothing, 20 lookup, 21 wrong details
  ({ page } = await newPage(browser, null));
  await page.goto(`${APP}/catering/request?ref=${ginaRef}`); await settle(page);
  const bare = await bodyText(page);
  check("19 a bare reference reveals nothing private", bare.includes(ginaRef) && !/Gina|Secret Hall|Nusantara|\$\d|Anson|60 pax/.test(bare) && (await page.getByLabel("Mobile number").count()) === 1);
  await page.getByLabel("Mobile number").fill("95551234"); await page.getByLabel("Email").fill("wrong@example.com");
  await page.getByRole("button", { name: "Find request" }).click();
  const wrongEmail = await has(page.getByText("We couldn't find a request with those details."));
  await page.getByLabel("Email").fill("gina@example.com"); await page.getByLabel("Mobile number").fill("81119999");
  await page.getByRole("button", { name: "Find request" }).click();
  const wrongMobile = await has(page.getByText("We couldn't find a request with those details."));
  check("21 wrong email or mobile is refused with the same message", wrongEmail && wrongMobile && !/Gina Secret/.test(await bodyText(page)));
  await page.getByLabel("Mobile number").fill("9555 1234"); await page.getByRole("button", { name: "Find request" }).click();
  const unlocked = await has(page.getByRole("article", { name: `Catering request ${ginaRef}` }));
  check("20 correct reference + mobile + email unlocks the request", unlocked && /Gina Secret Hall/.test(await bodyText(page)));
  // 24 pre-confirmation cancel (on this unlocked guest page)
  await page.getByRole("button", { name: "Cancel request" }).click();
  await page.getByRole("button", { name: "Yes, cancel" }).click();
  const cancelled = await has(page.getByText("This request was cancelled."));
  d = await dbDump();
  check("24 pre-confirmation cancel works and is a label only", cancelled && d.catering_orders.find((o) => o.order_reference === ginaRef).status === "CANCELLED");
  await page.context().close();

  // 22 unrelated signed-in account cannot view
  ({ page } = await newPage(browser, USERS.aisha));
  await page.goto(`${APP}/catering/request?ref=${farahRef}`); await settle(page);
  const unrelated = await bodyText(page);
  check("22 an unrelated signed-in account cannot view someone else's request", !/Farah|Bedok|Nusantara|\$\d/.test(unrelated) && (await page.getByLabel("Mobile number").count()) === 1);
  await page.context().close();

  // 23 My Account list + 25 confirmed has no cancel
  const conf = await seed({ event_date: FAR }, "farah", { status: "CONFIRMED", paid_cents: 73575 });
  ({ page } = await newPage(browser, USERS.farah));
  await page.goto(`${APP}/account`); await settle(page);
  const sec = page.getByRole("region", { name: "Catering" }).or(page.locator("section[aria-labelledby=catering-heading]"));
  await has(sec.getByText(farahRef));
  const st = await sec.innerText();
  check("23 My Account lists catering requests with status, total and a link", st.includes(farahRef) && st.includes(conf.reference) && /Under review/.test(st) && /incl\. GST/.test(st) && (await sec.getByRole("link", { name: "View details" }).first().getAttribute("href")).includes("/catering/request?ref=PU3C-"));
  await page.goto(`${APP}/catering/request?ref=${conf.reference}`); await settle(page);
  const ct25 = await bodyText(page);
  check("25 a confirmed request has no self-service cancel", (await page.getByRole("button", { name: "Cancel request" }).count()) === 0 && ct25.includes("Please contact PU3 if you need to discuss changes or cancellation.") && /Confirmed/.test(ct25));
  await page.context().close();

  // ===== Admin seed =====
  const A = await seed({ pax: 60 });                                    // pending standard: approval flow
  const U = await seed({ event_date: URGENT, contact_name: "Urgent Uma" });
  const C = await seed({ corporate_needs: ["PURCHASE_ORDER"], company_name: "Acme Pte Ltd", contact_name: "Corp Chan", event_date: addDays(TODAY, 40) });
  const D = await seed({ event_date: addDays(TODAY, 20) }, null, { status: "CONFIRMED", paid_cents: 0 });
  const E = await seed({ event_date: addDays(TODAY, 21) }, null, { status: "CONFIRMED", paid_cents: 70000 });
  const F = await seed({ has_direct_lift: false, contact_name: "Lift Lee", event_date: addDays(TODAY, 35) });
  const G = await seed({ event_date: addDays(TODAY, 25), serve_time: "12:00", collection_time: "16:00" });
  const H = await seed({ event_date: addDays(TODAY, 25), serve_time: "14:00", collection_time: "18:00" });
  const I = await seed({ event_date: TODAY, serve_time: "06:00", collection_time: "07:00", contact_name: "Today Tia" }, null, { status: "CONFIRMED", paid_cents: 999999 });

  // ===== Admin 26-42 =====
  ({ page } = await newPage(browser, USERS.admin));
  await page.goto(`${APP}/admin/catering?view=new`); await settle(page);
  await has(page.getByRole("link", { name: A.reference }), 15000);
  const newT = await bodyText(page);
  check("26 the New queue lists standard pending requests", newT.includes(A.reference) && newT.includes(F.reference) && !newT.includes(U.reference) && !newT.includes(C.reference) && /Total incl\. GST/i.test(newT));
  await page.goto(`${APP}/admin/catering?view=urgent`); await settle(page);
  const urgT = await bodyText(page);
  check("27 Urgent / capacity shows the urgent request with its badge", urgT.includes(U.reference) && /Urgent/.test(urgT) && !urgT.includes(A.reference));
  await page.goto(`${APP}/admin/catering?view=corporate`); await settle(page);
  const corT = await bodyText(page);
  check("28 Corporate view shows the company request", corT.includes(C.reference) && corT.includes("Acme Pte Ltd"));

  // 29 approve (+30, 31, 32, 33 on the same order A)
  await page.goto(`${APP}/admin/catering?view=new`); await settle(page);
  await page.getByRole("link", { name: A.reference }).click();
  await page.getByRole("heading", { name: A.reference }).waitFor();
  const totalA = async () => (await page.getByTestId("admin-total").first().textContent()).trim();
  const baseTotal = await totalA();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  const dlg = page.getByRole("dialog");
  const approveText = await dlg.innerText();
  await dlg.getByRole("button", { name: "Approve", exact: true }).click();
  const awaiting = await has(page.locator("span", { hasText: /^Awaiting deposit$/ }));
  check("29 approve warns it locks pricing, then moves to Awaiting deposit", /locks the price/.test(approveText) && awaiting && (await dbDump()).catering_orders.find((o) => o.id === A.id).status === "AWAITING_DEPOSIT");

  // 30 invoice with mismatch warning
  await page.getByRole("button", { name: "Record invoice" }).click();
  const inv = page.getByRole("dialog");
  await inv.getByLabel(/Invoice number/).fill("INV-0001");
  await inv.getByLabel(/Invoice total/).fill("1.00");
  const warned = await has(inv.getByText(/differs from the order total/));
  await inv.getByLabel(/Invoice total/).fill((Number(baseTotal.replace("$", "")) ).toFixed(2));
  await inv.getByRole("button", { name: "Record invoice" }).click();
  await has(page.getByText("INV-0001").first());
  const od = (await dbDump()).catering_orders.find((o) => o.id === A.id);
  check("30 invoice recording warns on a total mismatch and saves the number", warned && od.xero_invoice_number === "INV-0001" && od.xero_invoice_total_cents === od.total_cents);

  // 31 adjustment add (discount $100)
  await page.getByRole("button", { name: "Add adjustment" }).click();
  const adj = page.getByRole("dialog");
  await adj.getByLabel(/^Type/).selectOption("DISCOUNT");
  await adj.getByLabel(/Label shown to the customer/).fill("Friends discount");
  await adj.getByLabel(/Amount before GST/).fill("100");
  await adj.getByLabel(/Internal reason/).fill("Regular customer");
  await adj.getByRole("button", { name: "Add adjustment" }).click();
  await has(page.getByText("Friends discount").first());
  const afterAdj = await totalA();
  const od2 = (await dbDump()).catering_orders.find((o) => o.id === A.id);
  const dbAdj = (await dbDump()).catering_order_adjustments.find((a) => a.order_id === A.id);
  check("31 adding a discount stores a negative amount and reprices (invoice flagged)", dbAdj.amount_cents === -10000 && afterAdj !== baseTotal && od2.invoice_needs_update === true, `${baseTotal} -> ${afterAdj}`);
  // 32 void
  await page.locator("li[data-voided=false]").getByRole("button", { name: "Void" }).click();
  await page.getByRole("dialog").getByLabel(/Reason/).fill("Entered in error");
  await page.getByRole("dialog").getByRole("button", { name: "Void adjustment" }).click();
  await page.locator("li[data-voided=true]").first().waitFor();
  check("32 voiding keeps the adjustment visible as voided and restores the total", (await totalA()) === baseTotal && /Voided by/.test(await page.locator("li[data-voided=true]").innerText()));

  // 33 reconcile to deposit
  await page.getByRole("button", { name: "Reconcile payment" }).click();
  const rec = page.getByRole("dialog");
  const recText = await rec.innerText();
  const dep = ((await dbDump()).catering_orders.find((o) => o.id === A.id).deposit_due_cents / 100).toFixed(2);
  await rec.getByLabel(/Total received so far/).fill(dep);
  await rec.getByLabel(/Method/).fill("Bank transfer");
  await rec.getByRole("button", { name: "Save paid total" }).click();
  const confirmed = await has(page.locator("span", { hasText: /^Confirmed$/ }));
  check("33 reconciling the cumulative total to the deposit confirms the order", /total received so far/i.test(recText) && /manual/i.test(recText) && confirmed && (await dbDump()).catering_orders.find((o) => o.id === A.id).status === "CONFIRMED");

  // 34 payment attention (D confirmed, unpaid)
  await page.goto(`${APP}/admin/catering?view=balances`); await settle(page);
  const balT = await bodyText(page);
  await page.getByRole("link", { name: D.reference }).click();
  await page.getByRole("heading", { name: D.reference }).waitFor();
  check("34 payment attention shows in Balances and on the order", balT.includes(D.reference) && (await has(page.getByText(/Payment needs attention/))));
  // 38 pax decrease refusal on D
  await page.getByRole("button", { name: "Edit details" }).click();
  const ed = page.getByRole("dialog");
  await ed.getByLabel("Pax").fill("55");
  await ed.getByLabel(/Reason for this change/).fill("Customer asked");
  await ed.getByRole("button", { name: "Save changes" }).click();
  const refused = await has(ed.getByText("Pax cannot be reduced after confirmation"));
  check("38 reducing pax after confirmation is refused with the database's message", refused && (await dbDump()).catering_orders.find((o) => o.id === D.id).pax === 60);
  await ed.getByRole("button", { name: "Cancel" }).click();

  // 35 corporate confirmation
  await page.goto(`${APP}/admin/catering?view=corporate`); await settle(page);
  await page.getByRole("link", { name: C.reference }).click();
  await page.getByRole("heading", { name: C.reference }).waitFor();
  await page.getByRole("button", { name: "Confirm corporate order" }).click();
  const cc = page.getByRole("dialog");
  const ccText = await cc.innerText();
  await cc.getByLabel(/Payment due date/).fill(addDays(TODAY, 70));
  await cc.getByLabel(/Quote reference/).fill("Q-2027-01");
  await cc.getByLabel(/PO number/).fill("PO-555");
  await cc.getByRole("button", { name: "Confirm on credit terms" }).click();
  await has(page.getByText("On credit terms").first());
  const co = (await dbDump()).catering_orders.find((o) => o.id === C.id);
  check("35 corporate confirmation bypasses the deposit flow on credit terms", /skips the standard 50% deposit/.test(ccText) && co.status === "CONFIRMED" && co.payment_terms === "CREDIT_TERMS" && co.quote_reference === "Q-2027-01" && co.po_number === "PO-555");

  // 36 logistics flag, 37 overlap
  await page.goto(`${APP}/admin/catering?view=new`); await settle(page);
  const row = (ref) => page.locator("tr", { hasText: ref });
  const fRow = await row(F.reference).innerText();
  await page.getByRole("link", { name: F.reference }).click();
  check("36 logistics access warning shows in the list and on the order", /Access check/.test(fRow) && (await has(page.getByText("Access or logistics need checking before this event."))));
  await page.goto(`${APP}/admin/catering?view=new`); await settle(page);
  const gRow = await row(G.reference).innerText(); const hRow = await row(H.reference).innerText();
  await page.getByRole("link", { name: G.reference }).click();
  check("37 overlapping events show an advisory warning that blocks nothing", /Overlap/.test(gRow) && /Overlap/.test(hRow) && (await has(page.getByText(new RegExp(`Overlaps in time with .*${H.reference}`)))));

  // 39 valid update reprices (G: 60 -> 70)
  const g0 = await totalA();
  await page.getByRole("button", { name: "Edit details" }).click();
  const eg = page.getByRole("dialog");
  await eg.getByLabel("Pax").fill("70"); await eg.getByLabel(/Reason for this change/).fill("Guest count grew");
  await eg.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" }).catch(() => {});
  const g1 = await totalA();
  check("39 a valid staff update re-prices from the database", g1 !== g0 && (await dbDump()).catering_orders.find((o) => o.id === G.id).pax === 70, `${g0} -> ${g1}`);

  // 40 cancellation outcome (E confirmed, far away => 50%)
  await page.goto(`${APP}/admin/catering?view=upcoming`); await settle(page);
  await page.getByRole("link", { name: E.reference }).click();
  await page.getByRole("heading", { name: E.reference }).waitFor();
  await page.getByRole("button", { name: "Cancel order" }).click();
  await page.getByRole("dialog").getByLabel(/Reason/).fill("Customer cancelled");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel order" }).click();
  const outcome = await has(page.getByText(/Outcome: 50% of the invoice payable/));
  check("40 cancelling shows the backend-calculated outcome as a label", outcome && /nothing is refunded here/.test(await bodyText(page)));

  // 41 completion (I: event today)
  await page.goto(`${APP}/admin/catering?view=upcoming`); await settle(page);
  await page.getByRole("link", { name: I.reference }).click();
  await page.getByRole("heading", { name: I.reference }).waitFor();
  await page.getByRole("button", { name: "Mark completed" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Mark completed" }).click();
  await has(page.locator("span", { hasText: /^Completed$/ }));
  check("41 completing a confirmed event marks it completed", (await dbDump()).catering_orders.find((o) => o.id === I.id).status === "COMPLETED");
  await page.context().close();

  // 42 permissions
  await post("/rest/v1/rpc/grant_staff_permission", { _user_id: USERS.olive.id, _permission: "catering.read" }, USERS.admin);
  await post("/rest/v1/rpc/grant_staff_permission", { _user_id: USERS.omar.id, _permission: "catering.manage" }, USERS.admin);
  ({ page } = await newPage(browser, USERS.olive));
  await page.goto(`${APP}/admin/catering/${F.id}`); await settle(page);
  await has(page.getByRole("heading", { name: F.reference }));
  const readOnly = (await page.getByRole("button", { name: "Approve", exact: true }).count()) === 0 && /Changing it needs/.test(await bodyText(page));
  await page.context().close();
  ({ page } = await newPage(browser, USERS.omar));
  await page.goto(`${APP}/admin/catering/${F.id}`); await settle(page);
  const canAct = await has(page.getByRole("button", { name: "Approve", exact: true }));
  await page.context().close();
  ({ page } = await newPage(browser, USERS.siti));
  await page.goto(`${APP}/admin/catering`); await settle(page);
  const none = !(await bodyText(page)).includes(F.reference);
  // direct RPC without permission is refused by the backend
  const direct = await post("/rest/v1/rpc/staff_approve_catering_order", { _order_id: F.id }, USERS.siti);
  check("42 read-only staff see requests without actions; manage can act; no permission sees nothing", readOnly && canAct && none && direct.status >= 400, `readOnly=${readOnly} canAct=${canAct} none=${none} rpc=${direct.status}`);
  await page.context().close();

  // ===== Ops Home 43-44 =====
  ({ page } = await newPage(browser, USERS.admin));
  await page.goto(`${APP}/admin`); await settle(page);
  const mod = page.getByRole("region", { name: /Catering/ }).or(page.locator("section", { hasText: "Open Catering" }));
  const homeT = await bodyText(page);
  const dbNow = (await dbDump()).catering_orders;
  const fresh = dbNow.filter((o) => o.status === "PENDING_REVIEW" && o.review_priority === "STANDARD").length;
  const newCard = page.getByRole("link", { name: /New catering requests/ });
  await has(newCard);
  const newCardText = await newCard.first().innerText();
  check("43 Operations Home shows Catering queue counts without private details", /Catering/.test(homeT) && new RegExp(`\\b${fresh}\\b`).test(newCardText) && !/Acme|Corp Chan|Urgent Uma|gina|seed@/i.test(homeT), `fresh=${fresh} card=${newCardText.replace(/\n/g, " ")}`);
  await newCard.first().click(); await settle(page);
  const url44 = page.url();
  await page.goto(`${APP}/admin`); await settle(page);
  const urgentCard = page.getByRole("link", { name: /Urgent or capacity requests/ });
  const hasUrgent = await has(urgentCard, 4000);
  if (hasUrgent) { await urgentCard.first().click(); await settle(page); }
  check("44 queue links open the matching Catering filters", /\/admin\/catering\?view=new/.test(url44) && (!hasUrgent || /view=urgent/.test(page.url())), `${url44} ${page.url()}`);
  await page.context().close();

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) { console.log("FAILED:", failed.map((f) => f.name).join("; ")); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(2); });
