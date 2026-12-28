// Drives the real app (vite dev on 127.0.0.1:8080) against the mock backend.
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
  newbie: { id: "aaaaaaaa-0000-4000-8000-000000000004", email: "newbie@example.com" },
};

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function session(user, { oauth = true } = {}) {
  const iat = Math.floor(Date.now() / 1000);
  const payload = { sub: user.id, email: user.email, role: "authenticated", aud: "authenticated", iat, exp: iat + 3600, session_id: "s" };
  if (oauth) payload.amr = [{ method: "oauth", timestamp: iat }];
  const token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.mocksig`;
  return { access_token: token, token_type: "bearer", expires_in: 3600, expires_at: iat + 3600, refresh_token: "mock-refresh", user: { id: user.id, email: user.email, aud: "authenticated", role: "authenticated", app_metadata: { provider: "google" }, user_metadata: {}, created_at: new Date().toISOString() } };
}

async function newPage(browser, user, opts = {}) {
  const context = await browser.newContext({ viewport: opts.viewport ?? { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  if (user) {
    const s = session(user, opts);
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
const seen = (loc) => loc.waitFor({ timeout: 10000 }).then(() => true, () => false);
const settle = (page) => page.waitForLoadState("networkidle").catch(() => {});

(async () => {
  const browser = await chromium.launch();

  // ===== 1-4: existing Tingkat customer pages =====
  {
    const { context, page } = await newPage(browser, null);
    await page.goto(`${APP}/ramadan-tingkat`); await settle(page);
    check("1. Tingkat landing page loads", await page.getByRole("heading", { name: /Ramadan Tingkat, delivered/ }).isVisible());
    await shot(page, "01-landing", false);

    await page.goto(`${APP}/order`); await settle(page);
    await page.getByRole("radio", { name: /^3 pax/ }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Full name").fill("Test Guest");
    await page.getByLabel("Mobile number").fill("+65 9876 5432");
    await page.getByLabel("Email").fill("guest@example.com");
    await page.getByLabel("Delivery address").fill("Blk 9 Bedok North");
    await page.getByLabel("Postal code").fill("460009");
    await page.getByRole("button", { name: "Review order" }).click();
    await page.getByRole("button", { name: "Place order" }).click();
    await page.waitForURL(/\/confirmation\//, { timeout: 15000 });
    await settle(page);
    const orderNumber = await page.getByTestId("order-number").textContent();
    check("2. Tingkat order flow works (mock backend, no live order)", /^RT27-\d{4}$/.test(orderNumber ?? ""), orderNumber);
    const confirmationUrl = page.url();
    await page.goto(confirmationUrl); await settle(page);
    check("3. Tingkat confirmation link reopens", (await page.getByTestId("order-number").textContent()) === orderNumber);
    await shot(page, "02-confirmation", false);

    await page.goto(`${APP}/change-request`); await settle(page);
    await page.getByLabel("Order number").fill(` ${orderNumber.toLowerCase()} `);
    await page.getByLabel("Mobile number used for the order").fill("+65 9876 5432");
    await page.getByLabel("What would you like to change?").fill("Please ring the bell twice.");
    await page.getByRole("button", { name: /send|submit/i }).click();
    await page.getByText(/review your request/).waitFor({ timeout: 10000 });
    check("4a. Change request accepted with lowercase order no. and +65 mobile", true);
    await page.goto(`${APP}/change-request`); await settle(page);
    await page.getByLabel("Order number").fill(orderNumber);
    await page.getByLabel("Mobile number used for the order").fill("9000 0000");
    await page.getByLabel("What would you like to change?").fill("x");
    await page.getByRole("button", { name: /send|submit/i }).click();
    await page.getByText(/couldn't match that order number and mobile number/).waitFor({ timeout: 10000 });
    check("4b. Wrong mobile gets the generic 'couldn't match' message", true);

    await page.goto(`${APP}/auth`); await settle(page);
    check("5a. Staff /auth page loads with Google button", await page.getByRole("button", { name: "Continue with Google" }).isVisible());
    await page.goto(`${APP}/admin`); await settle(page);
    check("5b. Signed-out /admin goes to staff /auth", page.url().endsWith("/auth"));
    await page.goto(`${APP}/sign-in`); await settle(page);
    check("7a. Signed-out /sign-in shows the customer Google sign-in", await page.getByRole("heading", { name: "Sign in" }).isVisible());
    await shot(page, "03-sign-in", false);
    await page.goto(`${APP}/account`); await settle(page);
    check("7b. Signed-out /account goes to /sign-in (not /auth)", page.url().endsWith("/sign-in"));
    await context.close();
  }

  // ===== 10: new Google customer with no guest record =====
  {
    const { context, page } = await newPage(browser, USERS.newbie);
    await page.goto(`${APP}/sign-in`); await settle(page);
    await page.getByRole("heading", { name: "One last step" }).waitFor();
    await shot(page, "04-mobile-step", false);
    await page.getByLabel("Mobile number").fill("12");
    await page.getByRole("button", { name: "Continue" }).click();
    check("7c. Invalid mobile is caught with a plain message", await page.getByText("Enter a valid 8-digit Singapore mobile number").isVisible());
    await page.getByLabel("Mobile number").fill("8123 4567");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.waitForURL(/\/account$/, { timeout: 15000 }); await settle(page);
    const state = await db();
    const link = state.customer_accounts.find((a) => a.user_id === USERS.newbie.id);
    const c = state.customers.find((x) => x.id === link?.customer_id);
    check("10. No safe match: a new customer record is created and linked", c && c.email === "newbie@example.com" && c.phone === "81234567");
    check("7d. After linking, customer lands on /account (never /admin)", await seen(page.getByRole("heading", { name: "My account" })) && !page.url().includes("/admin"));
    await context.close();
  }

  // ===== non-Google session is refused politely =====
  {
    const { context, page } = await newPage(browser, USERS.siti, { oauth: false });
    await page.goto(`${APP}/sign-in`); await settle(page);
    await page.getByLabel("Mobile number").fill("9111 2222");
    await page.getByRole("button", { name: "Continue" }).click();
    const msg = page.getByText("Please sign in with your Google account to set up your PU3 account.");
    await msg.waitFor({ timeout: 10000 });
    check("Non-Google session gets a friendly message, no database wording", await msg.isVisible());
    await context.close();
  }

  // ===== 9, 11-15, 8: Aisha links her guest record and manages her account =====
  {
    const { context, page } = await newPage(browser, USERS.aisha);
    await page.goto(`${APP}/sign-in`); await settle(page);
    await page.getByLabel("Mobile number").fill("+65 9123 4567");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.waitForURL(/\/account$/); await settle(page);
    const state = await db();
    check("9. Guest record linked on verified email + mobile", state.customer_accounts.some((a) => a.user_id === USERS.aisha.id && a.customer_id === "cccccccc-0000-4000-8000-000000000001"));
    check("9b. Account shows the linked guest record's details", await seen(page.getByText("Aisha R (guest order)").first()));

    const addAddress = async (opts) => {
      await page.getByRole("button", { name: "Add address" }).click();
      const dialog = page.getByRole("dialog");
      if (opts.label) await dialog.getByRole("radio", { name: opts.label }).click();
      if (opts.custom) await dialog.getByLabel("Name this address").fill(opts.custom);
      await dialog.getByLabel("Street address or block").fill(opts.address);
      await dialog.getByLabel("Postal code").fill(opts.postal);
      if (opts.unit) await dialog.getByLabel("Unit number").fill(opts.unit);
      if (opts.recipient) await dialog.getByLabel("Recipient name").fill(opts.recipient);
      if (opts.recipientPhone) await dialog.getByLabel("Recipient mobile").fill(opts.recipientPhone);
      if (opts.instructions) await dialog.getByLabel("Delivery instructions").fill(opts.instructions);
      if (opts.makeDefault) await dialog.getByLabel("Make this my default address").check();
      if (opts.screenshot) await shot(page, opts.screenshot, false);
      await dialog.getByRole("button", { name: "Save address" }).click();
      await dialog.waitFor({ state: "detached" });
      await settle(page);
    };
    await addAddress({ address: "Blk 123 Tampines St 11", postal: "521123", unit: "#08-45", instructions: "Leave at the door" });
    await addAddress({ label: "Office", address: "1 Raffles Place", postal: "048616", unit: "#20-01", recipient: "Aisha (reception)", recipientPhone: "+65 6123 4567", makeDefault: true, screenshot: "05-add-address-dialog" });
    await addAddress({ label: "Other", custom: "Mum's place", address: "Blk 456 Jurong West St 42", postal: "640456" });
    const cards = page.getByRole("article");
    check("11. Customer can add multiple addresses", (await cards.count()) === 3);
    check("12. Exactly one address shows as Default", (await page.getByText("Default", { exact: true }).count()) === 1);
    check("12b. The newly chosen default (Office) is shown first", (await cards.first().getAttribute("aria-label")) === "Office, default address");

    // bad postal code is caught in the form
    await page.getByRole("button", { name: "Add address" }).click();
    await page.getByRole("dialog").getByLabel("Street address or block").fill("x");
    await page.getByRole("dialog").getByLabel("Postal code").fill("12");
    await page.getByRole("dialog").getByRole("button", { name: "Save address" }).click();
    check("Form explains a bad postal code", await page.getByText("Enter a 6-digit postal code").isVisible());
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

    // edit
    const home = page.getByRole("article", { name: "Home" });
    await home.getByRole("button", { name: "Edit" }).click();
    await page.getByRole("dialog").getByLabel("Delivery instructions").fill("Call on arrival");
    await page.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" }); await settle(page);
    check("13a. Customer can edit their address", await page.getByRole("article", { name: "Home" }).getByText("Note: Call on arrival").isVisible());
    // set default
    await page.getByRole("article", { name: "Home" }).getByRole("button", { name: "Set as default" }).click(); await settle(page);
    await page.waitForTimeout(300);
    check("13b. Set as default moves the single Default badge", (await page.getByRole("article").first().getAttribute("aria-label")) === "Home, default address" && (await page.getByText("Default", { exact: true }).count()) === 1);
    // delete default -> another promoted
    await page.getByRole("article", { name: "Home, default address" }).getByRole("button", { name: "Delete" }).click();
    await shot(page, "06-delete-confirm", false);
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await page.getByRole("alertdialog").waitFor({ state: "detached" }); await settle(page); await page.waitForTimeout(300);
    check("13c. Customer can delete; another address becomes default", (await page.getByRole("article").count()) === 2 && (await page.getByText("Default", { exact: true }).count()) === 1);

    // preferences
    await page.getByRole("switch", { name: "WhatsApp / SMS promotions" }).click();
    await page.getByText("Preferences saved").waitFor({ timeout: 10000 }); await settle(page);
    await page.reload(); await settle(page);
    const wa = await page.getByRole("switch", { name: "WhatsApp / SMS promotions" }).getAttribute("aria-checked");
    const em = await page.getByRole("switch", { name: "Email promotions" }).getAttribute("aria-checked");
    check("15a. Preference persists after reload (WhatsApp on, email still off)", wa === "true" && em === "false");
    await shot(page, "07-account", true);

    // customer cannot use admin
    await page.goto(`${APP}/admin/customers`); await settle(page);
    await page.getByRole("heading", { name: "No access yet" }).waitFor();
    check("8. Customer opening /admin/customers gets 'No access yet' and no customer data", !(await page.getByText("Ben Tan").isVisible()));
    await shot(page, "08-customer-at-admin", false);

    // sign out and back in
    await page.goto(`${APP}/account`); await settle(page);
    await page.getByRole("button", { name: "Sign out" }).first().click();
    await page.waitForURL(/\/sign-in$/); await settle(page);
    check("Sign-out returns to /sign-in", await seen(page.getByRole("heading", { name: "Sign in" })));
    await context.close();

    const again = await newPage(browser, USERS.aisha);
    await again.page.goto(`${APP}/sign-in`); await settle(again.page);
    await again.page.waitForURL(/\/account$/, { timeout: 15000 }); await settle(again.page);
    const wa2 = await again.page.getByRole("switch", { name: "WhatsApp / SMS promotions" }).getAttribute("aria-checked");
    check("15b/20. New session: already-linked customer skips the mobile step; addresses and preferences kept", wa2 === "true" && (await again.page.getByRole("article").count()) === 2);
    await again.context.close();
  }

  // ===== 14: another customer's addresses are not visible =====
  {
    const { context, page } = await newPage(browser, USERS.newbie);
    await page.goto(`${APP}/account`); await settle(page);
    await page.getByRole("heading", { name: "My account" }).waitFor();
    check("14. Another customer's account shows none of Aisha's addresses", (await page.getByRole("article").count()) === 0 && !(await page.getByText("Raffles Place").isVisible()));
    await shot(page, "09-account-empty-mobile", true);
    await context.close();
  }

  // ===== 6, 16, 17, 19: admin =====
  {
    const { context, page } = await newPage(browser, USERS.admin);
    await page.goto(`${APP}/admin`); await settle(page);
    await page.getByRole("heading", { name: "PU3 Operations Home" }).waitFor({ timeout: 15000 });
    const tingkatPanel = page.getByRole("article", { name: "Ramadan Tingkat" });
    await seen(tingkatPanel.getByRole("link", { name: /Active Tingkat orders/ }), 15000);
    check("H1. /admin opens PU3 Operations Home with a Tingkat summary, not the Tingkat dashboard", await tingkatPanel.isVisible() && !(await page.getByText("Package quantities").isVisible()) && (await page.getByRole("table").count()) === 0 && (await page.getByRole("combobox").count()) === 0);
    await shot(page, "h01-operations-home-admin", false);
    await tingkatPanel.getByRole("link", { name: /Open Tingkat Orders/ }).click(); await settle(page);
    await page.getByRole("heading", { name: "Orders" }).waitFor({ timeout: 15000 });
    check("6a. Tingkat dashboard renders at /admin/tingkat inside the admin shell", page.url().endsWith("/admin/tingkat") && await page.getByText("Package quantities").isVisible() && await page.getByText("Total orders").isVisible());
    const navLinks = await page.getByRole("navigation", { name: "Admin sections" }).getByRole("link").allInnerTexts();
    check("6b. Admin sidebar: Home, Reservations, Delivery & Takeaway, Mini Buffet, Catering, Menu & Catalogue, Tingkat, Customers, Staff & Permissions, Audit Log", navLinks.map((l) => l.trim()).join("|") === "Home|Reservations|Delivery & Takeaway|Mini Buffet|Catering|Menu & Catalogue|Tingkat|Customers|Staff & Permissions|Audit Log", navLinks.join("|"));
    await shot(page, "h02-admin-tingkat", false);
    await page.getByRole("combobox", { name: /Order status for RT27-0001/ }).selectOption("CONFIRMED");
    await page.getByText("Order status updated").waitFor({ timeout: 10000 });
    await page.getByRole("combobox", { name: /Payment status for RT27-0001/ }).selectOption("PAID");
    await page.getByText("Payment status updated").waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: "Mark resolved" }).first().click(); await settle(page);
    await page.waitForTimeout(500);
    const st = await db();
    console.log("  [debug]", st.tingkat_orders.map((o) => `${o.order_number}:${o.status}`).join(" "), st.payments.map((p) => p.status).join(" "), st.change_requests.map((c) => c.status).join(" "));
    check("6c. Order status, payment status and change-request resolve still work", st.tingkat_orders[0].status === "CONFIRMED" && st.payments[0].status === "PAID" && st.change_requests.some((c) => c.status === "RESOLVED"));
    await page.waitForTimeout(800);
    await shot(page, "10-admin-tingkat", true);

    await page.getByRole("link", { name: "Customers" }).click(); await settle(page);
    await page.getByRole("searchbox").or(page.getByLabel("Search customers")).fill("+65 9123 4567");
    await page.getByRole("button", { name: "Search" }).click(); await settle(page);
    await page.getByRole("link", { name: "Aisha R (guest order)" }).waitFor();
    check("16a. Admin finds a customer by +65 mobile; login shown as Linked", await page.getByText("Linked").first().isVisible());
    await shot(page, "11-admin-customers", false);
    await page.getByRole("link", { name: "Aisha R (guest order)" }).click(); await settle(page);
    await page.getByRole("heading", { name: "Saved addresses" }).waitFor();
    check("16b. Customer view shows login, addresses, preferences and Tingkat orders",
      await page.getByText(/Linked Google login \(aisha@example.com\)/).isVisible() &&
      (await page.getByRole("article").count()) === 2 &&
      await page.getByText("Opted in", { exact: true }).isVisible() &&
      await page.getByText("RT27-0001").isVisible());
    await shot(page, "12-admin-customer-detail", true);

    await page.getByRole("link", { name: "Staff & permissions" }).click(); await settle(page);
    await page.getByLabel("Search accounts").fill("siti");
    await page.getByRole("button", { name: "Find" }).click();
    await page.getByRole("button", { name: "Add" }).click();
    const card = page.getByRole("article").filter({ hasText: "Siti Staff" });
    await card.getByRole("checkbox", { name: /View the audit log/ }).check();
    await page.getByText("Permission granted").waitFor({ timeout: 10000 });
    await card.getByRole("checkbox", { name: /View customer records/ }).check();
    await page.getByText("Permission granted").nth(0).waitFor();
    await settle(page); await page.waitForTimeout(500);
    let perms = (await db()).staff_permissions.filter((p) => p.user_id === USERS.siti.id).map((p) => p.permission).sort();
    check("17a. Admin grants permissions from the catalogue", JSON.stringify(perms) === JSON.stringify(["audit.read", "customers.read"]), perms.join(","));
    await card.getByRole("checkbox", { name: /View customer records/ }).uncheck();
    await page.getByText("Permission revoked").waitFor({ timeout: 10000 }); await settle(page); await page.waitForTimeout(300);
    perms = (await db()).staff_permissions.filter((p) => p.user_id === USERS.siti.id).map((p) => p.permission);
    check("17b. Admin revokes a permission", JSON.stringify(perms) === JSON.stringify(["audit.read"]));
    await shot(page, "13-admin-staff", true);

    await page.getByRole("link", { name: "Audit log" }).click(); await settle(page);
    await page.getByRole("heading", { name: "Audit log" }).waitFor();
    await page.getByText(/Granted "View the audit log"/).first().waitFor({ timeout: 15000 });
    const text = await page.locator("main").innerText(); fs.writeFileSync(path.join(OUT, "audit-text.txt"), text);
    check("19. Audit log shows login link, address, preference and permission events in plain words",
      text.includes('Granted "View the audit log" to Siti Staff') &&
      text.includes('Revoked "View customer records" from Siti Staff') &&
      text.includes("Linked a Google login to a customer record") &&
      /Added saved address "Office" for Aisha R \(guest order\)/.test(text) &&
      text.includes("Changed marketing preferences") || text.includes("Set marketing preferences"));
    check("19b. Audit log has no edit or delete controls", (await page.getByRole("button", { name: /delete|edit/i }).count()) === 0);
    await shot(page, "14-admin-audit", true);
    await context.close();
  }

  // ===== 18: staff with audit.read only =====
  {
    const { context, page } = await newPage(browser, USERS.siti);
    await page.goto(`${APP}/admin`); await settle(page);
    await page.getByRole("navigation", { name: "Admin sections" }).waitFor();
    const links = await page.getByRole("navigation", { name: "Admin sections" }).getByRole("link").allInnerTexts();
    check("Staff menu shows only what they hold (Home, Audit Log)", links.map((l) => l.trim()).join("|") === "Home|Audit Log", links.join("|"));
    check("H2. Operations Home for audit-only staff shows no queues and no Tingkat summary", await seen(page.getByText(/No operational queues are assigned to you/)) && !(await page.getByText(/Open Tingkat Orders/).isVisible()));
    await page.goto(`${APP}/admin/tingkat`); await settle(page);
    check("Tingkat page tells non-admin staff it's admin-only", await seen(page.getByText("Tingkat orders are for admins")));
    await page.goto(`${APP}/admin/staff`); await settle(page);
    check("18a. Non-admin opening /admin/staff directly is refused by the server", await page.getByText("You don't have access to staff permissions").isVisible());
    await page.goto(`${APP}/admin/customers`); await settle(page);
    check("Non-admin without customers.read is refused customer records", await page.getByText("You don't have access to customer records").isVisible());
    // Call the grant RPC straight at the backend with Siti's token: the database refuses.
    const token = session(USERS.siti).access_token;
    const r = await fetch(`${MOCK}/rest/v1/rpc/grant_staff_permission`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ _user_id: USERS.siti.id, _permission: "users.manage" }) });
    check("18b. Non-admin calling grant_staff_permission directly is refused (mock of DB rule)", r.status === 403);
    await page.goto(`${APP}/admin/audit`); await settle(page);
    check("Staff with audit.read can read the audit log", await page.getByRole("heading", { name: "Audit log" }).isVisible());
    await shot(page, "15-staff-audit-only", false);
    await context.close();
  }

  // ===== 0005: non-admin staff with customers.read sees customer records =====
  {
    const adminToken = session(USERS.admin).access_token;
    const g = await fetch(`${MOCK}/rest/v1/rpc/grant_staff_permission`, { method: "POST", headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" }, body: JSON.stringify({ _user_id: USERS.siti.id, _permission: "customers.read" }) });
    check("Admin grants customers.read to non-admin Siti", g.ok);
    const { context, page } = await newPage(browser, USERS.siti);
    await page.goto(`${APP}/admin/customers`); await settle(page);
    const links = await page.getByRole("navigation", { name: "Admin sections" }).getByRole("link").allInnerTexts();
    check("Siti's menu now shows Home, Customers and Audit Log only", links.map((l) => l.trim()).join("|") === "Home|Customers|Audit Log", links.join("|"));
    await page.getByLabel("Search customers").fill("+65 9123 4567");
    await page.getByRole("button", { name: "Search" }).click(); await settle(page);
    await page.getByRole("link", { name: "Aisha R (guest order)" }).waitFor({ timeout: 10000 });
    const row = await page.locator("main").innerText();
    check("0005a. Non-admin with customers.read sees name, email and mobile in the lookup", row.includes("Aisha R (guest order)") && row.includes("aisha@example.com") && row.includes("9123 4567") && !row.includes("visible to admins only"));
    await shot(page, "16-staff-customers-read", false);
    await page.getByRole("link", { name: "Aisha R (guest order)" }).click(); await settle(page);
    await page.getByRole("heading", { name: "Saved addresses" }).waitFor();
    check("0005b. Non-admin customer view shows contact, addresses and preferences; Tingkat orders stay admin-only",
      await page.getByText("aisha@example.com").first().isVisible() &&
      (await page.getByRole("article").count()) === 2 &&
      await page.getByText("Tingkat orders are visible to admins only.").isVisible() &&
      !(await page.getByText("RT27-0001").isVisible()));
    await shot(page, "17-staff-customer-detail", true);
    await page.goto(`${APP}/admin/tingkat`); await settle(page);
    check("0005c. customers.read does not open the Tingkat dashboard", await seen(page.getByText("Tingkat orders are for admins")));
    await context.close();
  }
  {
    // A signed-in customer (no staff permission) still gets nothing from customers.
    const r = await fetch(`${MOCK}/rest/v1/customers?select=id`, { headers: { apikey: "sb_publishable_mock", authorization: `Bearer ${session(USERS.newbie).access_token}` } });
    const rows = await r.json();
    check("0005d. Ordinary customer still cannot browse customers", Array.isArray(rows) && rows.length === 0, JSON.stringify(rows).slice(0, 80));
  }

  // ===== Public site: Delivery gated while online payment isn't connected =====
  {
    const { context, page } = await newPage(browser, null);
    await page.goto(`${APP}/`); await settle(page);
    const orderLinks = await page.locator('a[href="/order-food"]').count();
    const soon = await page.getByRole("banner").getByRole("link", { name: "Delivery & Takeaway — Coming Soon" }).isVisible();
    const manage = await page.getByRole("region", { name: "Manage an existing booking or order" }).locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href")).join(","));
    check("PUB1. Homepage has no live Delivery ordering link; header marks it Coming Soon", orderLinks === 0 && soon, `links=${orderLinks}`);
    check("PUB2. Homepage offers find-a-reservation / order / catering request", manage === "/reservation,/food-order,/catering/request", manage);
    await page.goto(`${APP}/order-food`); await settle(page);
    check("PUB3. /order-food still opens directly, marked coming soon", await page.getByText(/online payment isn't connected yet/).isVisible());
    await context.close();
  }

  // ===== Staff deep link survives sign-in =====
  {
    const target = "/admin/orders/11111111-2222-4333-8444-555555555555";
    const { context, page } = await newPage(browser, null);
    await page.goto(`${APP}${target}`); await settle(page);
    await page.waitForURL(/\/auth$/, { timeout: 10000 }).catch(() => {});
    const atAuth = new URL(page.url()).pathname === "/auth";
    // Sign in (the mock's Google step), then come back to /auth as the OAuth return does.
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), ["sb-localhost-auth-token", JSON.stringify(session(USERS.admin))]);
    await page.goto(`${APP}/auth`);
    await page.waitForURL((u) => u.pathname !== "/auth", { timeout: 10000 }).catch(() => {});
    check("PUB4. Signed-out admin deep link -> /auth -> back to the same admin page", atAuth && new URL(page.url()).pathname === target, page.url());
    await page.goto(`${APP}/`);
    await page.evaluate(() => sessionStorage.setItem("pu3:after-staff-sign-in", "//evil.example/admin"));
    await page.goto(`${APP}/auth`);
    await page.waitForURL((u) => u.pathname !== "/auth", { timeout: 10000 }).catch(() => {});
    check("PUB5. A tampered return path is ignored (lands on /admin)", page.url() === `${APP}/admin`, page.url());
    await context.close();
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  fs.writeFileSync(path.join(OUT, "e2e-results.json"), JSON.stringify(results, null, 2));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
