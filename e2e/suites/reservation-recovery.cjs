// 0012 follow-up: earlier guest bookings in My account, and the durable /reservation?ref= page.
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


USERS.farah = { id: "aaaaaaaa-0000-4000-8000-000000000009", email: "farah@example.com" }; // linked, mobile 9333 4444
const FARAH_MOBILE = "93334444";
const find = async (ref) => (await db()).reservations.find((x) => x.reservation_reference === ref);
const guestBooking = async (fields) => (await post("/__add_reservation", { guest_name: "Farah G", reservation_date: D20, start_time: "12:00:00", pax: 4, status: "CONFIRMED", ...fields })).body;
const holdFields = (ms) => ({ pax: 12, status: "AWAITING_DEPOSIT", requires_deposit: true, deposit_amount_cents: 5000, deposit_status: "PENDING", hold_expires_at: new Date(Date.now() + ms).toISOString() });

// Records the app's own server-function calls, so one can be replayed with another identity.
function recordServerCalls(page) {
  const calls = [];
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().includes("/_serverFn/")) {
      const body = req.postData() ?? "";
      calls.push({ url: () => req.url(), headers: req.headers(), postData: () => body });
    }
  });
  return calls;
}
async function replay(req, { ref, newRef, user }) {
  const headers = { ...req.headers };
  for (const h of ["host", "content-length", "connection", "cookie"]) delete headers[h];
  for (const k of Object.keys(headers)) if (k.startsWith(":")) delete headers[k];
  headers.authorization = `Bearer ${session(user).access_token}`;
  const body = req.postData().split(ref).join(newRef);
  const r = await fetch(req.url(), { method: "POST", headers, body });
  return { status: r.status, text: await r.text() };
}

async function openMine(page, ref) {
  await page.goto(`${APP}/account`); await settle(page);
  const row = page.locator("li", { hasText: ref });
  await row.waitFor({ timeout: 15000 });
  await row.getByRole("button", { name: "View details" }).click();
  const details = page.getByRole("article", { name: `Reservation ${ref}` });
  await details.waitFor({ timeout: 10000 });
  return { row, details };
}

(async () => {
  const browser = await chromium.launch();

  // Bookings made as a guest before signing in, with Farah's account email + profile mobile.
  const active = await guestBooking({ guest_email: "Farah@Example.com", guest_mobile: "+65 9333 4444", ...holdFields(14 * 60_000) });
  const toCancel = await guestBooking({ guest_email: "farah@example.com", guest_mobile: FARAH_MOBILE });
  const expired = await guestBooking({ guest_email: "farah@example.com", guest_mobile: FARAH_MOBILE, ...holdFields(-60_000) });
  const emailOnly = await guestBooking({ guest_email: "farah@example.com", guest_mobile: "90007777", ...holdFields(14 * 60_000) });
  const mobileOnly = await guestBooking({ guest_email: "other@example.com", guest_mobile: FARAH_MOBILE, ...holdFields(14 * 60_000) });
  const linked = await rpc("create_reservation", { _reservation_date: D20, _start_time: "13:00", _pax: 2, _request_id: "11111111-2222-4333-8444-555555555555" }, USERS.farah);
  const linkedRef = linked.body.reservation_reference;

  // ===== 1, 2: My account lists the earlier guest booking like any other =====
  let cancelReq, uploadReq, submitReq;
  {
    const { context, page } = await newPage(browser, USERS.farah);
    const calls = recordServerCalls(page);
    await page.goto(`${APP}/account`); await settle(page);
    const list = page.getByRole("region", { name: "Reservations" }).or(page.locator('section[aria-labelledby="reservations-heading"]'));
    await list.getByText(active.reservation_reference).waitFor({ timeout: 15000 });
    const text = await list.first().innerText();
    check("R1. Recovered guest booking appears in My account", text.includes(active.reservation_reference) && text.includes(toCancel.reservation_reference));
    check("R1b. Email-only / mobile-only matches are not listed", !text.includes(emailOnly.reservation_reference) && !text.includes(mobileOnly.reservation_reference));
    check("R1c. No internal wording on the list", !/unlinked|recover|customer_id|guest booking/i.test(text));
    await shot(page, "rr01-account-list", true);

    // 2. Linked booking: still opens and cancels on the account alone.
    let { details } = await openMine(page, linkedRef);
    await details.getByRole("button", { name: "Cancel reservation" }).click();
    await page.getByRole("button", { name: "Yes, cancel" }).click();
    await page.getByText("This reservation was cancelled.").first().waitFor({ timeout: 10000 });
    let r = await find(linkedRef);
    check("R2. Linked booking still works (cancel on the account)", r.status === "CANCELLED" && r.customer_id === "cccccccc-0000-4000-8000-000000000003");
    await page.keyboard.press("Escape");

    // 3. Recovered cancellation.
    ({ details } = await openMine(page, toCancel.reservation_reference));
    const before = calls.length;
    await details.getByRole("button", { name: "Cancel reservation" }).click();
    await page.getByRole("button", { name: "Yes, cancel" }).click();
    await page.getByText("This reservation was cancelled.").first().waitFor({ timeout: 10000 });
    r = await find(toCancel.reservation_reference);
    check("R3. Recovered cancellation succeeds (account email + profile mobile)", r.status === "CANCELLED" && r.cancelled_by_customer === true && r.customer_id === null, `customer_id stays ${r.customer_id}`);
    cancelReq = calls.slice(before).find((q) => (q.postData() ?? "").includes(toCancel.reservation_reference));
    const sent = cancelReq?.postData() ?? "";
    check("R3b. Browser sends only the reference and reason (no email or mobile)", !!cancelReq && !sent.includes("farah@example.com") && !sent.includes(FARAH_MOBILE));
    await page.keyboard.press("Escape");

    // 4. Recovered proof upload.
    ({ details } = await openMine(page, active.reservation_reference));
    check("R4a. Active recovered booking shows the deposit timer and upload", await details.getByRole("timer").isVisible() && await details.getByRole("form", { name: "Deposit payment proof" }).isVisible());
    await shot(page, "rr02-recovered-deposit", true);
    const b2 = calls.length;
    await details.locator('input[type="file"]').setInputFiles({ name: "paynow.png", mimeType: "image/png", buffer: PNG });
    await details.getByLabel(/Transaction reference/).fill("PAYNOW-RR4");
    await details.getByRole("button", { name: "Submit payment proof" }).click();
    await details.getByText("Payment proof received. PU3 will verify your deposit.").waitFor({ timeout: 15000 });
    const state = await db();
    r = state.reservations.find((x) => x.reservation_reference === active.reservation_reference);
    check("R4. Recovered proof upload succeeds with the same identity", r.status === "DEPOSIT_SUBMITTED" && r.deposit_proof_reference === "PAYNOW-RR4" && state.storage_objects.some((o) => o.name === r.deposit_proof_path) && r.customer_id === null);
    check("R4b. Proof shows as received, no upload form afterwards", await details.getByText(/proof received, being checked/).isVisible() && !(await details.getByRole("form", { name: "Deposit payment proof" }).isVisible()));
    const mine = calls.slice(b2).filter((q) => (q.postData() ?? "").includes(active.reservation_reference));
    uploadReq = mine.find((q) => (q.postData() ?? "").includes("image/png"));
    submitReq = mine.find((q) => (q.postData() ?? "").includes("PAYNOW-RR4"));
    await shot(page, "rr03-recovered-proof-received", true);
    await page.keyboard.press("Escape");

    // 8, 9. Expired recovered booking.
    ({ details } = await openMine(page, expired.reservation_reference));
    const row = page.locator("li", { hasText: expired.reservation_reference });
    check("R8. Expired recovered booking shows Expired", await row.getByText("Expired", { exact: true }).isVisible() && await details.getByText("Expired", { exact: true }).isVisible() && await details.getByText(/Your reservation hold has expired/).isVisible());
    check("R9. Expired has no active countdown, no upload, and links to a new booking", !(await details.getByRole("timer").count()) && !(await details.getByText("Time left").count()) && !(await details.getByRole("form", { name: "Deposit payment proof" }).count()) && (await details.getByRole("link", { name: "Make a new booking" }).getAttribute("href")) === "/reserve");
    await shot(page, "rr04-recovered-expired", true);
    await context.close();
  }

  // ===== 5, 6, 7: nobody else can act =====
  {
    const fresh = await guestBooking({ guest_email: "farah@example.com", guest_mobile: FARAH_MOBILE, ...holdFields(14 * 60_000) });
    const tries = [
      ["R5. Unrelated account cannot act on Farah's booking", USERS.aisha, fresh.reservation_reference],
      ["R6. Email-only match cannot act", USERS.farah, emailOnly.reservation_reference],
      ["R7. Mobile-only match cannot act", USERS.farah, mobileOnly.reservation_reference],
    ];
    for (const [name, user, ref] of tries) {
      const c = await replay(cancelReq, { ref: toCancel.reservation_reference, newRef: ref, user });
      const u = await replay(uploadReq, { ref: active.reservation_reference, newRef: ref, user });
      const s = await replay(submitReq, { ref: active.reservation_reference, newRef: ref, user });
      const r = await find(ref);
      check(name, c.status === 200 && /can't be cancelled online/.test(c.text) && u.text.includes("not_available") && !u.text.includes("token") && r.status === "AWAITING_DEPOSIT" && !r.deposit_proof_path, `cancel ${c.status}, upload ${u.status}, submit ${s.status}`);
    }
    // The genuine owner can still act on the untouched booking (the replays were well formed).
    const ok = await replay(cancelReq, { ref: toCancel.reservation_reference, newRef: fresh.reservation_reference, user: USERS.farah });
    check("R5b. Same replayed call works for the matching account (control)", ok.status === 200 && ok.text.includes('"CANCELLED"') && (await find(fresh.reservation_reference)).status === "CANCELLED");
    const fresh2 = await guestBooking({ guest_email: "farah@example.com", guest_mobile: FARAH_MOBILE, ...holdFields(14 * 60_000) });
    const up = await replay(uploadReq, { ref: active.reservation_reference, newRef: fresh2.reservation_reference, user: USERS.farah });
    check("R5c. Same replayed upload request is allowed for the matching account (control)", up.status === 200 && up.text.includes("\"path\"") && up.text.includes("\"token\""));
  }

  // ===== 10, 11, 12, 13: durable confirmation page =====
  {
    const { context, page } = await newPage(browser, null, PHONE);
    await startGuest(page, { name: "Farah Durable", mobile: "9333 4444", email: "farah@example.com" });
    await choose(page, { date: D20, pax: 2, time: "6:00 PM" });
    await seen(panel(page).getByText("Available."));
    await page.getByRole("button", { name: "Confirm booking" }).click();
    await page.waitForURL(/\/reservation\?ref=PU3R-/, { timeout: 15000 });
    const ref = new URL(page.url()).searchParams.get("ref");
    await page.getByText(/your table is confirmed/i).waitFor({ timeout: 10000 });
    check("R10. Creation navigates to /reservation?ref=<reference> and shows the booking", ref && (await page.locator("article p.font-mono").first().textContent()).trim() === ref && await page.getByText("Farah Durable").isVisible(), ref);
    await shot(page, "rr05-durable-confirmation", true);

    await page.reload(); await settle(page);
    const body = await page.locator("main").innerText();
    check("R11. Reload keeps the reference", page.url().endsWith(`/reservation?ref=${ref}`) && body.includes(ref) && await page.getByLabel("Booking reference").inputValue() === ref);
    check("R13. The reference alone shows no private details", !body.includes("Farah Durable") && !/Guests|6:00 PM|confirmed/i.test(body) && !(await page.getByRole("article").count()));
    await shot(page, "rr06-reference-only", true);
    await page.getByLabel("Mobile number").fill("9333 4444");
    await page.getByLabel("Email").fill("farah@example.com");
    await page.getByRole("button", { name: "Find booking" }).click();
    check("R11b. Guest lookup on the reloaded page still needs (and accepts) mobile + email", await seen(page.getByText("Farah Durable")));

    // 12. Sign in right after booking: Google sign-in, then back to the same booking.
    await page.reload(); await settle(page);
    await context.route(/accounts\.google\.com|lovable|oauth/, (r) => (r.request().url().startsWith(APP) && !r.request().url().includes("~oauth") ? r.continue() : r.abort()));
    await page.getByRole("button", { name: /Google/ }).first().click();
    await page.waitForTimeout(800);
    if (!page.url().startsWith(APP)) await page.goto(`${APP}/`);
    const saved = await page.evaluate(() => sessionStorage.getItem("pu3:after-sign-in"));
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), ["sb-localhost-auth-token", JSON.stringify(session(USERS.farah))]);
    await page.goto(`${APP}/sign-in`);
    await page.waitForURL(/\/reservation\?ref=/, { timeout: 15000 }).catch(() => {});
    const back = await seen(page.getByText("Farah Durable"), 15000);
    check("R12. Sign-in round trip returns to the same reservation", saved === `/reservation?ref=${ref}` && page.url().endsWith(`/reservation?ref=${ref}`) && back && await page.getByRole("link", { name: "See all my reservations" }).isVisible(), `saved=${saved}`);
    check("R12b. Contact details were never stored in the browser", !(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).includes("93334444"));
    await shot(page, "rr07-after-sign-in", true);
    await context.close();

    // 13b. Another signed-in account with only the reference sees no details.
    const other = await newPage(browser, USERS.aisha);
    await other.page.goto(`${APP}/reservation?ref=${ref}`); await settle(other.page);
    await other.page.getByLabel("Mobile number").waitFor({ timeout: 15000 });
    const t2 = await other.page.locator("main").innerText();
    check("R13b. An unrelated signed-in account with the reference sees no details", !t2.includes("Farah Durable") && !(await other.page.getByRole("article").count()));
    await other.context.close();

    // Signed-in account booking also lands on its durable page and survives reload.
    const me = await newPage(browser, USERS.farah);
    await me.page.goto(`${APP}/reservation?ref=${linkedRef}`); await settle(me.page);
    check("R11c. Signed-in owner reloading the page sees their booking", await seen(me.page.getByRole("article", { name: `Reservation ${linkedRef}` })));
    await me.context.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
