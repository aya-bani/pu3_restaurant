// Stage 2B reservation flows, driving the real app (vite dev on 127.0.0.1:8080) against the
// mock backend (which mirrors migrations 0006/0007). No live backend is touched.
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const OUT = process.env.E2E_OUT || path.join(__dirname, "..", ".output");
fs.mkdirSync(OUT, { recursive: true });

const APP = process.env.E2E_APP || "http://127.0.0.1:8080";
const MOCK = process.env.E2E_MOCK || "http://localhost:54321";
const SHOTS = path.join(OUT, "shots");
fs.mkdirSync(SHOTS, { recursive: true });

const USERS = {
  admin: { id: "aaaaaaaa-0000-4000-8000-000000000001", email: "pu3restaurant@gmail.com" },
  aisha: { id: "aaaaaaaa-0000-4000-8000-000000000002", email: "aisha@example.com" },
  siti: { id: "aaaaaaaa-0000-4000-8000-000000000003", email: "siti@example.com" },
  rahim: { id: "aaaaaaaa-0000-4000-8000-000000000005", email: "rahim@example.com" },
  maya: { id: "aaaaaaaa-0000-4000-8000-000000000006", email: "maya@example.com" },
};
const PHONE = { width: 390, height: 844 };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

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
const TODAY = sgToday();
const D2 = addDays(TODAY, 2), D3 = addDays(TODAY, 3), D4 = addDays(TODAY, 4), D20 = addDays(TODAY, 20);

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

async function startGuest(page, guest) {
  await page.goto(`${APP}/reserve`); await settle(page);
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await page.getByLabel("Name").fill(guest.name);
  await page.getByLabel("Singapore mobile number").fill(guest.mobile);
  await page.getByLabel("Email").fill(guest.email);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("region", { name: "Date" }).waitFor();
}
async function choose(page, { date, pax, time, other }) {
  await pickDate(page, date);
  await page.getByLabel("Number of guests").fill(String(pax));
  if (other) await page.getByLabel("Another time").selectOption(time);
  else await page.getByRole("radio", { name: time, exact: true }).click();
}
const panel = (page) => page.locator("div.sticky");

(async () => {
  const browser = await chromium.launch();
  const guestA = { name: "Farah Guest", mobile: "+65 9000 1111", email: "farah@example.com" };
  let refA, refDeposit, refReview, refLapsed;

  // ===== 1, 2, 4, 16: guest, small party, 6:00 PM =====
  {
    const { context, page } = await newPage(browser, null, PHONE);
    await page.goto(`${APP}/reserve`); await settle(page);
    check("1. /reserve opens", await page.getByRole("heading", { name: "Reserve a table" }).isVisible() && await page.getByRole("button", { name: "Continue as guest" }).isVisible());
    await shot(page, "r01-reserve-start-mobile", true);
    await startGuest(page, guestA);
    check("2. Guest can begin booking without Google", await page.getByText("Booking for Farah Guest").isVisible());
    await choose(page, { date: D3, pax: 2, time: "6:00 PM" });
    await seen(panel(page).getByText("Available."));
    check("16. 6:00 PM shows preorder optional", await panel(page).getByText("Food preorder is optional for 6:00 PM bookings.").isVisible());
    await shot(page, "r02-booking-form-mobile", true);
    await page.getByRole("button", { name: "Confirm booking" }).click();
    await page.getByText(/your table is confirmed/i).waitFor({ timeout: 15000 });
    refA = (await page.locator("article p.font-mono").first().textContent()).trim();
    const dbA = (await db()).reservations.find((r) => r.reservation_reference === refA);
    check("4. 1–9 guests confirm instantly without deposit", dbA?.status === "CONFIRMED" && dbA.deposit_status === "NOT_REQUIRED" && await page.getByText("No deposit is needed.").isVisible() && await page.getByText("Confirmed", { exact: true }).isVisible(), refA);
    await shot(page, "r03-confirmed-mobile", true);
    await context.close();
  }

  // ===== 17: 6:15 PM preorder required; 5: capacity unavailable; 6: same-day cutoffs =====
  {
    await post("/__add_reservation", { guest_name: "Seed Party", guest_email: "seed@example.com", guest_mobile: "91119999", reservation_date: D3, start_time: "12:00:00", pax: 48, status: "CONFIRMED" });
    const { context, page } = await newPage(browser, null);
    await startGuest(page, { name: "Gina", mobile: "90002222", email: "gina@example.com" });
    await choose(page, { date: D3, pax: 2, time: "18:15", other: true });
    await seen(panel(page).getByText("Available."));
    check("17. 6:15 PM+ shows preorder required", await panel(page).getByText(/Food preorder will be required/).isVisible());

    await page.getByRole("radio", { name: "12:00 PM", exact: true }).click();
    await page.getByLabel("Number of guests").fill("4");
    await seen(panel(page).getByText("Unavailable."));
    const txt = await panel(page).innerText();
    check("5. Capacity unavailable is handled safely (no other booking shown, button disabled)", /fully booked at this time for 4 guests/.test(txt) && !/Seed Party|48/.test(txt) && await page.getByRole("button", { name: "Confirm booking" }).isDisabled());
    await shot(page, "r04-unavailable", false);

    // Same day: move the mock's clock to 5:00 PM Singapore today so 6:00 PM is under 2 hours away.
    const sgNow = Date.now(); const fivePm = Date.parse(`${TODAY}T17:00:00+08:00`);
    await post("/__clock", { offsetMs: fivePm - sgNow });
    await pickDate(page, TODAY);
    await page.getByLabel("Number of guests").fill("2");
    await page.getByRole("radio", { name: "6:00 PM", exact: true }).click();
    await seen(panel(page).getByText(/at least 2 hours' notice/));
    const twoHours = await panel(page).getByText(/Same-day bookings need at least 2 hours' notice/).isVisible();
    await page.getByLabel("Number of guests").fill("12");
    await page.getByRole("radio", { name: "7:30 PM", exact: true }).click();
    await seen(panel(page).getByText(/at least one day ahead/));
    const oneDay = await panel(page).getByText(/Groups of 10 or more need to book at least one day ahead/).isVisible();
    check("6. Same-day cutoff errors appear (2-hour notice; one day for 10+)", twoHours && oneDay);
    await post("/__clock", { offsetMs: 0 });
    await context.close();
  }

  // ===== 7, 8, 9, 10, 11: deposit (10–25) =====
  {
    const guest = { name: "Hana Deposit", mobile: "90003333", email: "hana@example.com" };
    const { context, page } = await newPage(browser, null, PHONE);
    await startGuest(page, guest);
    await choose(page, { date: D3, pax: 12, time: "7:30 PM" });
    await seen(panel(page).getByText(/\$50 deposit secures this booking/));
    await page.getByRole("button", { name: "Book and pay deposit" }).click();
    await page.getByRole("heading", { name: /Pay the \$50 deposit/ }).waitFor({ timeout: 15000 });
    refDeposit = (await page.locator("article p.font-mono").first().textContent()).trim();
    let r = (await db()).reservations.find((x) => x.reservation_reference === refDeposit);
    check("7. 10–25 guests create the deposit step (AWAITING_DEPOSIT, 15-minute hold)", r?.status === "AWAITING_DEPOSIT" && Math.abs(Date.parse(r.hold_expires_at) - Date.now() - 15 * 60e3) < 30e3);
    const timer = await page.getByRole("timer").innerText();
    const [mm, ss] = timer.match(/(\d+):(\d\d)/).slice(1).map(Number);
    const shown = (mm * 60 + ss) * 1000, expected = Date.parse(r.hold_expires_at) - Date.now();
    check("8. Countdown displays from the backend hold expiry", Math.abs(shown - expected) < 5000, `${timer} vs ${Math.round(expected / 1000)}s`);
    {
      const howTo = page.getByRole("region", { name: "How to pay the deposit" });
      const t = (await howTo.innerText()).replace(/\s+/g, " ");
      check("D1. Deposit instructions show $50, PayNow UEN 201226420H and PU3 Restaurant Pte. Ltd.", /Deposit amount \$50/.test(t) && t.includes("UEN 201226420H") && t.includes("PU3 Restaurant Pte. Ltd."));
      check("D2. OCBC account 647-098508-001 is shown", t.includes("Account 647-098508-001"));
      check("D3. Payment reference instructions (name + date, example Sarah Tan 18 Dec)", t.includes("Customer name + reservation date") && t.includes("Example: Sarah Tan 18 Dec") && /Yours: \S.+ \d{1,2} [A-Z][a-z]{2}/.test(t));
      check("D4. Deposit is offset against the final restaurant bill", t.includes("Your $50 deposit will be offset against your final restaurant bill."));
      await shot(page, "r21-deposit-instructions-mobile", true);
    }
    const submit = page.getByRole("button", { name: "Submit payment proof" });
    check("9. Deposit requires a file (submit disabled without one)", await submit.isDisabled());
    await page.getByLabel(/Transaction reference/).fill("PAYNOW-12345");
    await submit.click({ force: true }).catch(() => {});
    await page.waitForTimeout(500);
    r = (await db()).reservations.find((x) => x.reservation_reference === refDeposit);
    check("10. A typed reference alone cannot submit", await submit.isDisabled() && r.status === "AWAITING_DEPOSIT");
    await shot(page, "r05-deposit-step-mobile", true);
    await page.locator('input[type="file"]').setInputFiles({ name: "paynow.png", mimeType: "image/png", buffer: PNG });
    await submit.click();
    await page.getByText("Payment proof received. PU3 will verify your deposit.").waitFor({ timeout: 15000 });
    const state = await db();
    r = state.reservations.find((x) => x.reservation_reference === refDeposit);
    check("11. Valid proof upload moves to DEPOSIT_SUBMITTED", r.status === "DEPOSIT_SUBMITTED" && r.deposit_proof_reference === "PAYNOW-12345" && state.storage_objects.some((o) => o.name === r.deposit_proof_path && o.mimetype === "image/png"));
    const html = await page.content();
    check("Customer page never shows the storage path or bucket", !html.includes(r.id + "/proof") && !html.includes("reservation-deposit-proofs"));
    await shot(page, "r06-deposit-submitted-mobile", true);
    await context.close();
  }

  // ===== 12: expired deposit hold (via guest lookup) =====
  {
    const c = await rpc("create_reservation", { _reservation_date: D4, _start_time: "14:00", _pax: 10, _guest_name: "Ivan Late", _guest_email: "ivan@example.com", _guest_mobile: "90004444" });
    const ref = c.body.reservation_reference;
    await post("/__patch", { reference: ref, set: { hold_expires_at: new Date(Date.now() + 6000).toISOString() } });
    const { context, page } = await newPage(browser, null);
    await page.goto(`${APP}/reservation?ref=${ref}`); await settle(page);
    await page.getByLabel("Mobile number").fill("90004444");
    await page.getByLabel("Email").fill("ivan@example.com");
    await page.getByRole("button", { name: "Find booking" }).click();
    const counting = await seen(page.getByRole("timer"));
    const expired = await seen(page.getByText(/Your reservation hold has expired/), 20000);
    const r = (await db()).reservations.find((x) => x.reservation_reference === ref);
    check("12. Expired deposit hold: countdown ends, booking refreshes and says it expired", counting && expired && !(await page.getByRole("button", { name: "Submit payment proof" }).isVisible()) && ["EXPIRED", "AWAITING_DEPOSIT"].includes(r.status));
    await shot(page, "r07-hold-expired", false);
    await context.close();
  }

  // ===== 13, 14: 26–50 review =====
  {
    const { context, page } = await newPage(browser, null, PHONE);
    await startGuest(page, { name: "Jamal Group", mobile: "90005555", email: "jamal@example.com" });
    await choose(page, { date: D3, pax: 30, time: "4:00 PM" });
    await seen(panel(page).getByText(/reviewed by PU3/));
    await page.getByRole("button", { name: "Send booking request" }).click();
    await page.getByText(/Your reservation request is being reviewed by PU3/).waitFor({ timeout: 15000 });
    refReview = (await page.locator("article p.font-mono").first().textContent()).trim();
    const r = (await db()).reservations.find((x) => x.reservation_reference === refReview);
    check("13. 26–50 shows pending review, not confirmed", r.status === "PENDING_REVIEW" && await page.getByText("Pending review", { exact: true }).isVisible() && !(await page.getByText("Your table is confirmed").isVisible()) && await page.getByText(/holding seats for you for the next (59|60) minutes/).isVisible());
    await shot(page, "r08-pending-review-mobile", true);
    await context.close();

    const c = await rpc("create_reservation", { _reservation_date: D4, _start_time: "18:00", _pax: 40, _guest_name: "Kiran Lapsed", _guest_email: "kiran@example.com", _guest_mobile: "90006666" });
    refLapsed = c.body.reservation_reference;
    await post("/__patch", { reference: refLapsed, set: { hold_expires_at: new Date(Date.now() - 60e3).toISOString() } });
    const p2 = await newPage(browser, null);
    await p2.page.goto(`${APP}/reservation?ref=${refLapsed}`); await settle(p2.page);
    await p2.page.getByLabel("Mobile number").fill("90006666");
    await p2.page.getByLabel("Email").fill("kiran@example.com");
    await p2.page.getByRole("button", { name: "Find booking" }).click();
    check("14. Expired review hold: still pending, says the hold ended and capacity will be re-checked", await seen(p2.page.getByText(/provisional seat hold has ended, but your request is still with PU3/)) && await p2.page.getByText("Pending review", { exact: true }).isVisible());
    await p2.context.close();
  }

  // ===== 15: 51+ =====
  {
    const { context, page } = await newPage(browser, null);
    await startGuest(page, { name: "Lina Wedding", mobile: "90007777", email: "lina@example.com" });
    await choose(page, { date: D20, pax: 60, time: "12:00 PM" });
    await seen(panel(page).getByText("Large-party inquiry."));
    await page.getByRole("button", { name: "Send large-party inquiry" }).click();
    await page.getByText(/groups of more than 50 need a manual review/).waitFor({ timeout: 15000 });
    const ref = (await page.locator("article p.font-mono").first().textContent()).trim();
    const r = (await db()).reservations.find((x) => x.reservation_reference === ref);
    check("15. 51+ shows a large-party inquiry", r.status === "LARGE_PARTY_INQUIRY" && await page.getByText("Large-party inquiry", { exact: true }).isVisible());
    await shot(page, "r09-large-party", false);
    await context.close();
  }

  // ===== 20, 21, 22 (guest): lookup and cancel =====
  {
    const { context, page } = await newPage(browser, null, PHONE);
    await page.goto(`${APP}/reservation`); await settle(page);
    const fill = async (ref, mobile, email) => {
      await page.getByLabel("Booking reference").fill(ref);
      await page.getByLabel("Mobile number").fill(mobile);
      await page.getByLabel("Email").fill(email);
      await page.getByRole("button", { name: "Find booking" }).click();
    };
    await fill(refA, "9000 1111", "wrong@example.com");
    await seen(page.getByRole("alert"));
    const wrongEmail = await page.getByRole("alert").innerText();
    await fill(refA, "90009999", "farah@example.com");
    await page.waitForTimeout(800);
    const wrongMobile = await page.getByRole("alert").innerText();
    await fill("PU3R-ZZZZZZZZ", "90001111", "farah@example.com");
    await page.waitForTimeout(800);
    const wrongRef = await page.getByRole("alert").innerText();
    check("21. Guest lookup failure stays generic (same message for any wrong value)", wrongEmail === wrongMobile && wrongMobile === wrongRef && /couldn.t find a booking/.test(wrongEmail), JSON.stringify([wrongEmail, wrongMobile, wrongRef]));
    await shot(page, "r10-lookup-mobile", true);
    await fill(refA.toLowerCase(), "+65 9000 1111", "FARAH@example.com");
    check("20. Guest lookup succeeds with correct reference, mobile and email", await seen(page.getByRole("article", { name: `Reservation ${refA}` })));
    await page.getByRole("button", { name: "Cancel reservation" }).click();
    const dialog = page.getByRole("alertdialog");
    check("Cancel dialog explains the consequence (no deposit)", await dialog.getByText(/released straight away. No deposit is involved/).isVisible());
    await dialog.getByRole("button", { name: "Yes, cancel" }).click();
    await page.getByText("This reservation was cancelled.").waitFor({ timeout: 10000 });
    const r = (await db()).reservations.find((x) => x.reservation_reference === refA);
    check("22a. Guest cancellation works and shows the outcome", r.status === "CANCELLED" && r.cancellation_financial_outcome === "NOT_APPLICABLE" && await page.getByText("No deposit involved.").isVisible());
    await context.close();
  }

  // ===== 3, 18, 19: signed-in customer =====
  let refMine, refMineDeposit;
  {
    await rpc("ensure_my_customer", { _mobile_number: "91234567" }, USERS.aisha);
    const { context, page } = await newPage(browser, USERS.aisha);
    await page.goto(`${APP}/reserve`); await settle(page);
    await page.getByRole("heading", { name: "Booking with your PU3 account" }).waitFor({ timeout: 15000 });
    check("3. Signed-in customer's linked details are reused", await page.getByText("Aisha R (guest order)").isVisible() && await page.getByText("9123 4567").isVisible());
    await shot(page, "r11-signed-in-start", false);
    await page.getByRole("button", { name: "Continue" }).click();
    await choose(page, { date: D2, pax: 4, time: "2:00 PM" });
    await seen(panel(page).getByText("Available."));
    await page.getByRole("button", { name: "Confirm booking" }).click();
    await page.getByText(/your table is confirmed/i).waitFor({ timeout: 15000 });
    refMine = (await page.locator("article p.font-mono").first().textContent()).trim();

    // A deposit booking with the signed-in upload path, for the admin and cancellation checks.
    await page.goto(`${APP}/reserve`); await settle(page);
    await page.getByRole("button", { name: "Continue" }).click();
    await choose(page, { date: D20, pax: 15, time: "12:00 PM" });
    await seen(panel(page).getByText(/deposit secures/));
    await page.getByRole("button", { name: "Book and pay deposit" }).click();
    await page.getByRole("heading", { name: /Pay the \$50 deposit/ }).waitFor({ timeout: 15000 });
    refMineDeposit = (await page.locator("article p.font-mono").first().textContent()).trim();
    await page.locator('input[type="file"]').setInputFiles({ name: "receipt.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%mock\n") });
    await page.getByRole("button", { name: "Submit payment proof" }).click();
    const signedInUpload = await seen(page.getByText("Payment proof received. PU3 will verify your deposit."), 15000);

    await page.goto(`${APP}/account`); await settle(page);
    await page.getByRole("heading", { name: "Reservations" }).waitFor({ timeout: 15000 });
    const section = page.getByRole("region", { name: "Reservations" }).or(page.locator("section[aria-labelledby=reservations-heading]"));
    const text = await section.first().innerText();
    const state = await db();
    const ben = state.reservations.find((r) => r.guest_name === "Ben Tan");
    check("18. Customer sees their own reservations in My account", text.includes(refMine) && text.includes(refMineDeposit) && signedInUpload);
    check("19. Customer cannot see another customer's reservation", !text.includes(ben.reservation_reference) && !text.includes(refDeposit) && !(await page.content()).includes("Ben Tan"));
    await shot(page, "r12-account-reservations", true);

    // 22 (signed in): cancel the small booking from My account.
    await page.getByRole("listitem").filter({ hasText: refMine }).getByRole("button", { name: "View details" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel reservation" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Yes, cancel" }).click();
    await seen(page.getByRole("dialog").getByText("This reservation was cancelled."));
    const mine = (await db()).reservations.find((x) => x.reservation_reference === refMine);
    check("22b. Signed-in cancellation works from My account", mine.status === "CANCELLED" && mine.cancelled_by_customer === true);
    await context.close();
  }

  // ===== 24, 26: read-only and unauthorised staff =====
  {
    const { context, page } = await newPage(browser, USERS.rahim);
    await page.goto(`${APP}/admin/reservations`); await settle(page);
    await page.getByRole("heading", { name: "Reservations" }).waitFor({ timeout: 15000 });
    const listText = await page.locator("main").innerText();
    await page.getByRole("link", { name: refReview }).click(); await settle(page);
    await page.getByRole("region", { name: "Customer" }).waitFor();
    check("24. reservations.read can view Admin Reservations and details", listText.includes(refReview) && await page.getByText("Jamal Group").first().isVisible());
    const noButtons = !(await page.getByRole("button", { name: "Approve" }).isVisible()) && await page.getByText(/Actions need the “Manage reservations” permission/).isVisible();
    const direct = await rpc("staff_approve_reservation_review", { _reservation_id: (await db()).reservations.find((r) => r.reservation_reference === refReview).id }, USERS.rahim);
    check("26a. Read-only staff get no actions, and the database refuses a direct approve", noButtons && direct.status === 403);
    await shot(page, "r13-admin-readonly-detail", true);
    await context.close();

    const s = await newPage(browser, USERS.siti);
    await s.page.goto(`${APP}/admin/reservations`); await settle(s.page);
    const refused = await seen(s.page.getByText("No access yet").or(s.page.getByText("You don't have access to reservations")));
    const rows = await rpc("lookup_reservation", { _reference: refReview, _contact: "x" }, USERS.siti);
    check("26b. Staff without reservation permissions are refused", refused && rows.body === null, JSON.stringify([refused, rows]));
    await s.context.close();
  }

  // ===== 25, 27, 28: reservations.manage =====
  {
    // A lapsed review whose seats were taken meanwhile: approval must fail with the backend's reason.
    const taken = await post("/__add_reservation", { guest_name: "Full House", guest_email: "full@example.com", guest_mobile: "91118888", reservation_date: D4, start_time: "13:00:00", pax: 20, status: "CONFIRMED" });
    const blocked = await post("/__add_reservation", { guest_name: "Mira Blocked", guest_email: "mira@example.com", guest_mobile: "91117777", reservation_date: D4, start_time: "13:00:00", pax: 40, status: "PENDING_REVIEW", requires_deposit: true, deposit_amount_cents: 5000, deposit_status: "PENDING", hold_expires_at: new Date(Date.now() - 120e3).toISOString() });
    void taken;

    const { context, page } = await newPage(browser, USERS.maya);
    await page.goto(`${APP}/admin/reservations`); await settle(page);
    await page.getByRole("heading", { name: "Reservations" }).waitFor({ timeout: 15000 });
    await shot(page, "r14-admin-needs-review", true);

    await page.getByRole("link", { name: refReview }).click(); await settle(page);
    await page.getByRole("button", { name: "Approve" }).click();
    const dlg = page.getByRole("dialog");
    const finalBtn = dlg.getByRole("button", { name: "Approve & Start 15-Min Deposit Window" });
    const warned = await seen(dlg.getByText("Approving this request starts the customer's 15-minute deposit window immediately."));
    const gated = await finalBtn.isDisabled();
    await finalBtn.click({ force: true, timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(500);
    const stillPending = (await db()).reservations.find((x) => x.reservation_reference === refReview).status === "PENDING_REVIEW";
    check("A1. Approving a pending review opens the 15-minute warning dialog", warned);
    check("A2. Approval cannot run before 'I have contacted the customer.'", gated && stillPending);
    const before = (await db()).reservations.find((x) => x.reservation_reference === refReview);
    const message = await dlg.getByLabel("Message for the customer").inputValue();
    const url = (message.match(/https?:\/\/\S+/) || [""])[0];
    check("A3. Copyable message has the real name, reference, date, time and guests", message.includes(`Hi ${before.guest_name},`) && message.includes(refReview) && message.includes(`for ${before.pax} guests`) && /at \d{1,2}:\d\d [AP]M/.test(message) && await dlg.getByRole("button", { name: /Copy message/ }).isVisible());
    check("A4. Message link has no mobile, email or sign-in data", url.endsWith(`/reservation?ref=${refReview}`) && !url.includes(before.guest_mobile) && !url.includes(encodeURIComponent(before.guest_email)) && !url.includes(before.guest_email) && !/token|access_token/i.test(url), url);
    await shot(page, "r22-admin-approve-dialog", false);
    await dlg.getByRole("checkbox", { name: "I have contacted the customer." }).check();
    await finalBtn.click();
    await seen(page.getByText(/Approved — the customer now has 15 minutes/));
    let r = (await db()).reservations.find((x) => x.reservation_reference === refReview);
    const approved = r.status === "AWAITING_DEPOSIT" && r.reviewed_by === USERS.maya.id;
    check("A5. After acknowledgement the existing approval runs (AWAITING_DEPOSIT, 15-minute hold)", approved && Math.abs(Date.parse(r.hold_expires_at) - Date.now() - 15 * 60e3) < 30e3);

    await page.goto(`${APP}/admin/reservations/${blocked.body.id}`); await settle(page);
    const lapsedShown = await seen(page.getByText(/60-minute hold has lapsed, so capacity will be re-checked/));
    await page.getByRole("button", { name: "Approve" }).click();
    await page.getByRole("dialog").getByRole("checkbox", { name: "I have contacted the customer." }).check();
    await page.getByRole("dialog").getByRole("button", { name: "Approve & Start 15-Min Deposit Window" }).click();
    const capacityError = await seen(page.getByRole("dialog").getByText(/Not enough capacity to approve this request/));
    await shot(page, "r15-admin-approve-capacity-error", false);
    await page.getByRole("dialog").getByRole("button", { name: "Back" }).click();

    const lapsedId = (await db()).reservations.find((x) => x.reservation_reference === refLapsed).id;
    await page.goto(`${APP}/admin/reservations/${lapsedId}`); await settle(page);
    await page.getByRole("button", { name: "Reject" }).click();
    const confirmBtn = page.getByRole("dialog").getByRole("button", { name: "Confirm" });
    const needsReason = await confirmBtn.isDisabled();
    await page.getByLabel("Reason (required)").fill("Fully booked for a private event");
    await confirmBtn.click();
    await seen(page.getByText("Request declined"));
    r = (await db()).reservations.find((x) => x.reservation_reference === refLapsed);
    check("25. reservations.manage can approve and reject; lapsed-hold approval shows the backend capacity error", approved && lapsedShown && capacityError && needsReason && r.status === "REJECTED" && r.review_reason === "Fully booked for a private event");

    // Deposit proofs to verify.
    await page.goto(`${APP}/admin/reservations?view=deposits`); await settle(page);
    await page.getByRole("link", { name: refDeposit }).click(); await settle(page);
    await page.getByRole("button", { name: "View payment proof" }).click();
    const img = page.getByRole("dialog").getByRole("img", { name: "Uploaded payment proof" });
    const opened = await seen(img);
    const src = opened ? await img.getAttribute("src") : "";
    const html = await page.content();
    const dep = (await db()).reservations.find((x) => x.reservation_reference === refDeposit);
    check("27. Authorised staff can securely open the deposit proof (blob from server, no storage path in page)", opened && src.startsWith("blob:") && !html.includes(`${dep.id}/proof`) && !html.includes("reservation-deposit-proofs") && await page.getByText("PAYNOW-12345").isVisible());
    await shot(page, "r16-admin-proof", false);
    await page.keyboard.press("Escape");
    // An unauthorised signed-in customer cannot read the file straight from storage.
    const steal = await fetch(`${MOCK}/storage/v1/object/reservation-deposit-proofs/${dep.deposit_proof_path}`, { headers: { authorization: `Bearer ${session(USERS.aisha).access_token}`, apikey: "sb_publishable_mock" } });
    check("27b. A customer who doesn't own the booking cannot fetch the proof file", steal.status !== 200);

    await page.getByRole("button", { name: "Verify deposit" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
    await seen(page.getByText(/Deposit verified — booking confirmed/));
    r = (await db()).reservations.find((x) => x.reservation_reference === refDeposit);
    await settle(page);
    check("28. Deposit can be verified and the page shows the result", r.status === "CONFIRMED" && r.deposit_status === "VERIFIED" && await seen(page.locator("h1 + span", { hasText: "Confirmed" }).or(page.getByText("Confirmed", { exact: true }))));
    await shot(page, "r17-admin-verified", true);

    // Verify Aisha's signed-in deposit too, for the credit-note cancellation below.
    const mineId = (await db()).reservations.find((x) => x.reservation_reference === refMineDeposit).id;
    await rpc("staff_verify_reservation_deposit", { _reservation_id: mineId }, USERS.maya);
    await context.close();
  }

  // ===== admin home to-do cards, audit =====
  {
    const { context, page } = await newPage(browser, USERS.admin);
    // A deposit-holding cancellation in the last 7 days, so the follow-up queue has one entry.
    await post("/__add_reservation", { guest_name: "Late Cancel", guest_email: "late@example.com", guest_mobile: "91116666", reservation_date: D4, start_time: "12:00:00", pax: 12, status: "CANCELLED", requires_deposit: true, deposit_amount_cents: 5000, deposit_status: "SUBMITTED", cancelled_at: new Date().toISOString(), cancelled_by_customer: true, cancellation_financial_outcome: "STAFF_REVIEW_REQUIRED" });
    await page.goto(`${APP}/admin`); await settle(page);
    await page.getByRole("heading", { name: "PU3 Operations Home" }).waitFor({ timeout: 15000 });
    const all = (await db()).reservations;
    const n = (st) => all.filter((x) => x.status === st).length;
    const followUps = all.filter((x) => x.status === "CANCELLED" && ["STAFF_REVIEW_REQUIRED", "CREDIT_NOTE_ELIGIBLE"].includes(x.cancellation_financial_outcome) && Date.parse(x.cancelled_at) > Date.now() - 7 * 864e5).length;
    const attention = page.getByRole("list", { name: "Needs attention" });
    await seen(attention, 15000);
    const cardCount = async (label) => {
      const card = attention.getByRole("link", { name: new RegExp(`^${label}: \\d+ waiting$`) });
      if (!(await card.count())) return 0;
      return Number((await card.getAttribute("aria-label")).match(/(\d+) waiting/)[1]);
    };
    const shown = { review: await cardCount("Requests awaiting review"), deposits: await cardCount("Deposit proofs to verify"), large: await cardCount("Large-party inquiries"), follow: await cardCount("Cancellations with a deposit") };
    const expected = { review: n("PENDING_REVIEW"), deposits: n("DEPOSIT_SUBMITTED"), large: n("LARGE_PARTY_INQUIRY"), follow: followUps };
    check("H3. Operations Home reservation cards match the backend counts", JSON.stringify(shown) === JSON.stringify(expected), `${JSON.stringify(shown)} vs ${JSON.stringify(expected)}`);
    check("H4. No full Tingkat dashboard on /admin", !(await page.getByText("Package quantities").isVisible()) && (await page.getByRole("table").count()) === 0);
    await shot(page, "r18-admin-home", false);
    const links = {};
    for (const [label, view] of [["Requests awaiting review", "review"], ["Deposit proofs to verify", "deposits"], ["Large-party inquiries", "large"], ["Cancellations with a deposit", "closed"]]) {
      const card = attention.getByRole("link", { name: new RegExp(`^${label}:`) });
      if (await card.count()) links[view] = await card.getAttribute("href");
    }
    const linksOk = Object.entries(links).every(([view, href]) => href === `/admin/reservations?view=${view}`) && Object.keys(links).length >= 2;
    await attention.getByRole("link", { name: /^Cancellations with a deposit:/ }).click(); await settle(page);
    const landed = page.url().includes("/admin/reservations?view=closed") && await seen(page.getByRole("link", { name: /^PU3R-/ }), 10000);
    check("H5. Each card links to its Reservations view (and the view opens)", linksOk && landed, JSON.stringify(links));
    await page.goto(`${APP}/admin/audit`); await settle(page);
    await seen(page.getByText(/New reservation PU3R-/), 15000);
    const text = await page.locator("main").innerText();
    check("Audit log describes reservation events in plain words", /New reservation PU3R-/.test(text) && /Deposit verified for PU3R-/.test(text) && /Customer cancelled PU3R-/.test(text) && !text.includes("/proof-"));
    await context.close();
  }

  // ===== 23: cancellation outcome for a verified deposit (24+ hours ahead) =====
  {
    const { context, page } = await newPage(browser, USERS.aisha);
    await page.goto(`${APP}/account`); await settle(page);
    await page.getByRole("heading", { name: "Reservations" }).waitFor({ timeout: 15000 });
    await page.getByRole("listitem").filter({ hasText: refMineDeposit }).getByRole("button", { name: "View details" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel reservation" }).click();
    const preview = await page.getByRole("alertdialog").getByText(/eligible for a PU3 credit note, subject to processing/).isVisible();
    await shot(page, "r19-cancel-dialog", false);
    await page.getByRole("alertdialog").getByRole("button", { name: "Yes, cancel" }).click();
    const shown = await seen(page.getByRole("dialog").getByText("Eligible for a credit note."));
    const r = (await db()).reservations.find((x) => x.reservation_reference === refMineDeposit);
    check("23. Cancellation outcome displays correctly (verified deposit, 24h+ → credit note eligible)", preview && shown && r.cancellation_financial_outcome === "CREDIT_NOTE_ELIGIBLE");
    await context.close();

    const a = await newPage(browser, USERS.admin);
    await a.page.goto(`${APP}/admin/reservations/${r.id}`); await settle(a.page);
    const cancelPanel = a.page.getByRole("region", { name: "Cancellation" });
    check("Admin sees who cancelled, when, and the deposit outcome in words", await seen(cancelPanel.getByText("Customer")) && await cancelPanel.getByText(/Credit note eligible/).isVisible());
    await shot(a.page, "r20-admin-cancelled-detail", true);
    await a.context.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  fs.writeFileSync(path.join(OUT, "e2e-reservations-results.json"), JSON.stringify(results, null, 2));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
