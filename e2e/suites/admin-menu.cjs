// Stage 3C Admin Menu & Catalogue, driving the real app (vite dev on 127.0.0.1:8080) against the
// mock backend (menu tables with the 0008 row rules, constraints and cascades). Mock data only.
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const OUT = process.env.E2E_OUT || path.join(__dirname, "..", ".output");
fs.mkdirSync(OUT, { recursive: true });

const APP = process.env.E2E_APP || "http://127.0.0.1:8080";
const MOCK = process.env.E2E_MOCK || "http://localhost:54321";
const SHOTS = path.join(OUT, "shots", "menu");
fs.mkdirSync(SHOTS, { recursive: true });

const USERS = {
  admin: { id: "aaaaaaaa-0000-4000-8000-000000000001", email: "pu3restaurant@gmail.com" },
  rahim: { id: "aaaaaaaa-0000-4000-8000-000000000005", email: "rahim@example.com" },
  omar: { id: "aaaaaaaa-0000-4000-8000-000000000008", email: "omar@example.com" },
  farah: { id: "aaaaaaaa-0000-4000-8000-000000000009", email: "farah@example.com" },
  sam: { id: "aaaaaaaa-0000-4000-8000-000000000010", email: "sam@example.com" },
  mia: { id: "aaaaaaaa-0000-4000-8000-000000000011", email: "mia@example.com" },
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
async function newPage(browser, user, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, acceptDownloads: true });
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
const call = async (method, p, body, user) => {
  const r = await fetch(`${MOCK}${p}`, { method, headers: { "content-type": "application/json", apikey: "sb_publishable_mock", prefer: "return=representation", ...(user ? { authorization: `Bearer ${session(user).access_token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
};
const post = (p, body, user) => call("POST", p, body, user);
const rpc = (name, args, user) => post(`/rest/v1/rpc/${name}`, args, user);
const seen = (loc, timeout = 10000) => loc.first().waitFor({ timeout }).then(() => true, () => false);
const settle = (page) => page.waitForLoadState("networkidle").catch(() => {});
const customerMenu = async () => (await rpc("get_food_menu", {})).body;
const menuItem = (menu, name) => menu.flatMap((c) => c.items).find((i) => i.name === name);
const row = async (table, name) => (await db())[table].find((r) => r.name === name);

async function openMenu(page, tab) {
  await page.goto(`${APP}/admin/menu${tab ? `?tab=${tab}` : ""}`); await settle(page);
  await seen(page.getByRole("heading", { name: "Menu & Catalogue" }));
}
async function toast(page, text) { return seen(page.getByText(text), 8000); }
const dialog = (page) => page.getByRole("dialog");
async function saveDialog(page, label) {
  await dialog(page).getByRole("button", { name: label }).click();
  await dialog(page).waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  await settle(page);
}
const card = (page, name) => page.getByRole("listitem", { name: `Category ${name}` });
const itemRow = (page, name) => page.getByRole("listitem", { name: `Item ${name}` });

(async () => {
  const browser = await chromium.launch();
  const csvPath = path.join(OUT, "menu-import-test.csv");

  // ===== 1–3. Who can open Menu & Catalogue =====
  {
    const { page } = await newPage(browser, USERS.sam);
    await page.goto(`${APP}/admin`); await settle(page);
    const link = await seen(page.getByRole("link", { name: "Menu & Catalogue" }));
    await openMenu(page);
    const listed = await seen(card(page, "Mains"));
    check("1. settings.manage sees Menu & Catalogue in the sidebar and opens the catalogue", link && listed);
    await shot(page, "01-catalogue-settings-manager");
    await page.context().close();
  }
  {
    const { page } = await newPage(browser, USERS.omar);
    await page.goto(`${APP}/admin`); await settle(page);
    await seen(page.getByRole("link", { name: "Delivery & Takeaway" }));
    const noLink = (await page.getByRole("link", { name: "Menu & Catalogue" }).count()) === 0;
    await page.goto(`${APP}/admin/menu`); await settle(page);
    const denied = await seen(page.getByText("You don't have access to the menu"));
    const noEditor = (await page.getByRole("button", { name: "Add category" }).count()) === 0;
    // And the database itself refuses: direct writes as Omar are rejected by the row rules.
    const cat = (await db()).menu_categories[0];
    const ins = await post("/rest/v1/menu_items", { category_id: cat.id, name: "Sneaky", base_price_cents: 1 }, USERS.omar);
    const upd = await call("PATCH", `/rest/v1/menu_items?id=eq.${(await db()).menu_items[0].id}`, { base_price_cents: 1 }, USERS.omar);
    const unchanged = (await db()).menu_items[0].base_price_cents !== 1 && !(await row("menu_items", "Sneaky"));
    check("2. orders.manage alone: no menu link, no access, and the database refuses direct writes", noLink && denied && noEditor && ins.status === 403 && (upd.body ?? []).length === 0 && unchanged, `insert ${ins.status}`);
    await shot(page, "02-orders-manager-denied");
    await page.context().close();
  }
  {
    const { page } = await newPage(browser, USERS.rahim);
    await page.goto(`${APP}/admin/menu`); await settle(page);
    const staffDenied = await seen(page.getByText("You don't have access to the menu"));
    await page.context().close();
    const { page: c } = await newPage(browser, USERS.farah);
    await c.goto(`${APP}/admin/menu`); await settle(c);
    const customerOut = (await c.getByRole("button", { name: "Add category" }).count()) === 0;
    await c.context().close();
    check("3. Other staff and customers can't reach the management UI", staffDenied && customerOut);
  }

  const { page } = await newPage(browser, USERS.sam);
  await openMenu(page);

  // ===== 4. Category: create, rename, describe, deactivate =====
  await page.getByRole("button", { name: "Add category" }).click();
  await dialog(page).getByLabel("Category name").fill("Desserts");
  await dialog(page).getByLabel("Description (optional)").fill("Sweet things");
  await saveDialog(page, "Add category");
  let cat = await row("menu_categories", "Desserts");
  const created = cat && cat.description === "Sweet things" && cat.is_active;
  await card(page, "Desserts").getByRole("button", { name: "Edit Desserts" }).click();
  await dialog(page).getByLabel("Category name").fill("Sweets");
  await saveDialog(page, "Save category");
  cat = await row("menu_categories", "Sweets");
  await card(page, "Sweets").getByRole("button", { name: "Deactivate Sweets" }).click();
  await toast(page, "Sweets deactivated");
  const deactivated = (await row("menu_categories", "Sweets"))?.is_active === false;
  const hiddenFromCustomers = !(await customerMenu()).some((c) => c.name === "Sweets");
  await card(page, "Sweets").getByRole("button", { name: "Activate Sweets" }).click();
  await toast(page, "Sweets activated");
  check("4. Category created, renamed and deactivated (hidden from customers), then reactivated", created && cat?.id && deactivated && hiddenFromCustomers && (await row("menu_categories", "Sweets"))?.is_active);

  // ===== 5–7. Item: create, edit, GST survives, cents format =====
  await card(page, "Sweets").getByRole("button", { name: "Add item to Sweets" }).click();
  await dialog(page).getByLabel("Item name").fill("Chendol");
  await dialog(page).getByLabel("Description (optional)").fill("Shaved ice, gula melaka");
  await dialog(page).getByLabel("Base price before GST (S$)").fill("4.50");
  const incl = (await dialog(page).getByTestId("item-price-incl").textContent()).trim();
  await shot(page, "03-item-dialog");
  await saveDialog(page, "Add item");
  let chendol = await row("menu_items", "Chendol");
  check("6. Price is entered before GST and stored as integer cents (4.50 → 450; customers see $4.91)", chendol?.base_price_cents === 450 && incl === "Customers see $4.91 incl. GST", incl);
  await itemRow(page, "Chendol").getByRole("button", { name: "Edit Chendol" }).click();
  await dialog(page).getByLabel("Base price before GST (S$)").fill("4.80");
  await dialog(page).getByLabel("GST applies").uncheck();
  await saveDialog(page, "Save item");
  await itemRow(page, "Chendol").getByRole("button", { name: "Edit Chendol" }).click();
  const gstStillOff = !(await dialog(page).getByLabel("GST applies").isChecked());
  await dialog(page).getByLabel("Description (optional)").fill("Shaved ice, gula melaka, coconut milk");
  await dialog(page).getByLabel("Available today").uncheck();
  await saveDialog(page, "Save item");
  chendol = await row("menu_items", "Chendol");
  check("5. Item created and edited (description, price, availability)", chendol?.base_price_cents === 480 && chendol.description.endsWith("coconut milk") && chendol.is_available === false && chendol.category_id === cat.id);
  const custChendol = menuItem(await customerMenu(), "Chendol");
  check("7. GST applicability survives later edits (and reaches the customer menu)", gstStillOff && chendol.gst_applicable === false && custChendol?.gst_applicable === false && custChendol.is_available === false);


  // ===== Stage 3C.1: minimum quantity in the item form =====
  {
    await card(page, "Mains").getByRole("button", { name: "Add item to Mains" }).click();
    const minField = dialog(page).getByLabel("Minimum quantity");
    const defaultMin = await minField.inputValue();
    const help = (await dialog(page).getByTestId("item-min-qty-help").textContent()) ?? "";
    await dialog(page).getByLabel("Item name").fill("Party Set");
    await dialog(page).getByLabel("Base price before GST (S$)").fill("8.00");
    await minField.fill("10");
    await shot(page, "20-item-dialog-minimum");
    await saveDialog(page, "Add item");
    let party = await row("menu_items", "Party Set");
    const badge = (await itemRow(page, "Party Set").getByTestId("item-minimum-badge").textContent().catch(() => "")) ?? "";
    const cust = menuItem(await customerMenu(), "Party Set");
    check("M1. New items default to minimum 1; staff create one with minimum 10 (saved, badged, on the customer menu)", defaultMin === "1" && help.includes("Quantities across different options for the same item are combined") && party?.minimum_quantity === 10 && badge.includes("Minimum 10 per order") && cust?.minimum_quantity === 10, `${defaultMin} ${badge}`);
    await shot(page, "21-catalogue-minimum-badge");

    await itemRow(page, "Party Set").getByRole("button", { name: "Edit Party Set" }).click();
    const loaded = await dialog(page).getByLabel("Minimum quantity").inputValue();
    await dialog(page).getByLabel("Minimum quantity").fill("12");
    await saveDialog(page, "Save item");
    party = await row("menu_items", "Party Set");
    check("M2. Staff change the minimum from 10 to another valid value (12)", loaded === "10" && party?.minimum_quantity === 12);

    const refused = [];
    await itemRow(page, "Party Set").getByRole("button", { name: "Edit Party Set" }).click();
    for (const bad of ["0", "-1", "2.5", ""]) {
      await dialog(page).getByLabel("Minimum quantity").fill(bad);
      await dialog(page).getByRole("button", { name: "Save item" }).click();
      const msg = await seen(dialog(page).getByText("Enter a whole number from 1 to 99"), 3000);
      refused.push(msg && (await dialog(page).count()) === 1);
      if (bad === "0") await shot(page, "22-item-dialog-minimum-refused");
    }
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    const unchanged = (await row("menu_items", "Party Set"))?.minimum_quantity === 12;
    const direct = await call("PATCH", `/rest/v1/menu_items?id=eq.${party.id}`, { minimum_quantity: 0 }, USERS.sam);
    check("M3. The form refuses 0, negative, non-integer and blank minimums; the database also refuses 0", refused.every(Boolean) && unchanged && direct.status === 400 && direct.body?.code === "23514", `${refused.join(",")} direct ${direct.status}`);
  }

  // ===== 8. Display ordering =====
  const order0 = (await customerMenu()).map((c) => c.name);
  await card(page, "Sweets").getByRole("button", { name: "Move Sweets up" }).click();
  await toast(page, "Order saved");
  const order1 = (await customerMenu()).map((c) => c.name);
  const i0 = order0.indexOf("Sweets"); const i1 = order1.indexOf("Sweets");
  const uiFirst = await page.getByRole("listitem", { name: /^Category / }).nth(i1).getAttribute("aria-label");
  check("8. Moving a category up changes the order customers see", i1 === i0 - 1 && uiFirst === "Category Sweets", `${order0.join(">")} → ${order1.join(">")}`);

  // ===== 9. Modifier groups and options =====
  await itemRow(page, "Chendol").getByRole("button", { name: /Modifiers for Chendol/ }).click();
  await itemRow(page, "Chendol").getByRole("button", { name: "Add modifier group" }).click();
  await dialog(page).getByLabel("Group name").fill("Toppings");
  await dialog(page).getByLabel("Fewest choices").fill("0");
  await dialog(page).getByLabel("Most choices").fill("2");
  const rule = (await dialog(page).getByTestId("group-rule").textContent()).trim();
  await saveDialog(page, "Add group");
  for (const [name, price] of [["Red beans", "0.50"], ["Durian", "2.00"], ["Attap seeds", "0.80"]]) {
    await itemRow(page, "Chendol").getByRole("button", { name: "Add option to Toppings" }).click();
    await dialog(page).getByLabel("Option name").fill(name);
    await dialog(page).getByLabel("Price adjustment before GST (S$)").fill(price);
    await saveDialog(page, "Add option");
  }
  await itemRow(page, "Chendol").getByRole("button", { name: "Deactivate Attap seeds" }).click();
  await toast(page, "Attap seeds deactivated");
  await itemRow(page, "Chendol").getByRole("button", { name: "Move Durian up" }).click();
  await toast(page, "Order saved");
  await itemRow(page, "Chendol").getByRole("button", { name: "Edit Toppings" }).click();
  await dialog(page).getByLabel("Fewest choices").fill("3");
  await dialog(page).getByLabel("Most choices").fill("2");
  await dialog(page).getByRole("button", { name: "Save group" }).click();
  const rangeRefused = await seen(dialog(page).getByText("The most choices can't be fewer than the fewest."));
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  const grp = await row("menu_modifier_groups", "Toppings");
  const opts = (await db()).menu_modifier_options.filter((o) => o.group_id === grp.id);
  const custGroup = menuItem(await customerMenu(), "Chendol").option_groups[0];
  await shot(page, "04-modifiers");
  check("9. Modifier group (0–2) and options (cents, active, order) are managed; invalid range refused", rule === "Customers see: Optional · up to 2" && grp.min_select === 0 && grp.max_select === 2 && opts.find((o) => o.name === "Durian").price_delta_cents === 200 && custGroup.options.map((o) => o.name).join(",") === "Durian,Red beans" && rangeRefused, custGroup.options.map((o) => o.name).join(","));

  // ===== 10. Inactive item disappears from the customer catalogue =====
  await itemRow(page, "Chendol").getByRole("button", { name: "Deactivate Chendol" }).click();
  await toast(page, "Chendol deactivated");
  const goneFromApi = !menuItem(await customerMenu(), "Chendol");
  const { page: cust } = await newPage(browser, null, { width: 390, height: 844 });
  await cust.goto(`${APP}/order-food`); await settle(cust);
  await cust.getByRole("button", { name: /^Takeaway/ }).click();
  await seen(cust.getByRole("navigation", { name: "Menu categories" }));
  const goneFromPage = (await cust.getByRole("button", { name: /^Chendol,/ }).count()) === 0;
  check("10. A deactivated item disappears from the customer menu (get_food_menu and /order-food)", goneFromApi && goneFromPage);
  await cust.context().close();

  // ===== 11. Historical order snapshot unaffected by a price change =====
  const info = await (await fetch(`${MOCK}/__food_info`)).json();
  const mee = info.items.find((i) => i.name === "Mee Goreng");
  const D5 = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
  const placed = await post("/__food_place", { order: { order_type: "TAKEAWAY", fulfilment_date: D5, pickup_time: "12:00", guest_name: "Hist Guest", guest_mobile: "91112222", guest_email: "hist@example.com", items: [{ menu_item_id: mee.id, quantity: 2, option_ids: [] }] } });
  const ref = placed.body.order.order_reference;
  const before = (await db()).food_orders.find((o) => o.order_reference === ref);
  await itemRow(page, "Mee Goreng").getByRole("button", { name: "Edit Mee Goreng" }).click();
  await dialog(page).getByLabel("Base price before GST (S$)").fill("11.00");
  await saveDialog(page, "Save item");
  const state = await db();
  const after = state.food_orders.find((o) => o.order_reference === ref);
  const line = state.food_order_items.find((l) => l.order_id === after.id);
  const lookup = await rpc("lookup_food_order", { _reference: ref, _mobile: "91112222", _email: "hist@example.com" });
  const newQuote = await rpc("quote_food_order", { _order: { order_type: "TAKEAWAY", fulfilment_date: D5, pickup_time: "12:00", items: [{ menu_item_id: mee.id, quantity: 1, option_ids: [] }] } });
  check("11. A past order keeps its price after the menu price changes; new quotes use the new price", (await row("menu_items", "Mee Goreng")).base_price_cents === 1100 && after.total_cents === before.total_cents && line.unit_price_cents === 1000 && lookup.body.total_cents === before.total_cents && newQuote.body.subtotal_cents === 1100, `${before.total_cents} → ${after.total_cents}; quote ${newQuote.body.subtotal_cents}`);

  // ===== Removal guards =====
  const noHistory = await itemRow(page, "Mee Goreng").getByRole("button", { name: "Remove Mee Goreng" }).isDisabled();
  const mainsFull = await card(page, "Mains").getByRole("button", { name: "Remove Mains" }).isDisabled();
  await page.context().close();
  const { page: mia } = await newPage(browser, USERS.mia);
  await openMenu(mia);
  const ordered = await itemRow(mia, "Mee Goreng").getByRole("button", { name: "Remove Mee Goreng" }).isDisabled();
  const badge = await seen(itemRow(mia, "Mee Goreng").getByText(/On \d+ past order/));
  await itemRow(mia, "Chendol").getByRole("button", { name: "Remove Chendol" }).click();
  await mia.getByRole("button", { name: "Yes, remove" }).click();
  await toast(mia, "Chendol removed");
  const s2 = await db();
  const chendolGone = !s2.menu_items.some((i) => i.name === "Chendol") && !s2.menu_modifier_groups.some((g) => g.name === "Toppings") && !s2.menu_modifier_options.some((o) => o.name === "Durian");
  const blocked = await call("DELETE", `/rest/v1/menu_categories?id=eq.${s2.menu_categories.find((c) => c.name === "Mains").id}`, null, USERS.mia);
  check("Removal is refused where it could break history or constraints (ordered item, no order access, non-empty category); a never-ordered item is removed with its modifiers", noHistory && mainsFull && ordered && badge && chendolGone && blocked.status === 400 && blocked.body.code === "23503", JSON.stringify({ noHistory, mainsFull, ordered, badge, chendolGone, s: blocked.status }));
  await shot(mia, "05-removal-guards");
  await mia.context().close();

  // ===== 12–15. Bulk import =====
  const { page: imp } = await newPage(browser, USERS.sam);
  await openMenu(imp, "import");
  const [download] = await Promise.all([imp.waitForEvent("download"), imp.getByRole("button", { name: "Download example CSV" }).click()]);
  const example = fs.readFileSync(await download.path(), "utf8");
  const exampleOk = download.suggestedFilename() === "pu3-menu-import-example.csv" && example.startsWith("category,item,description,price,gst_applicable");

  const bad = [
    "category,item,description,price,gst_applicable,available,modifier_group,min_select,max_select,option,option_price",
    "Noodles,Laksa,Spicy coconut noodle soup,9.50,yes,yes,Size,1,1,Regular,0",
    "Noodles,Laksa,,,,,Size,,,Large,2.00",
    "Mains,Mee Goreng,,10.00,yes,yes,,,,,",
    "Noodles,Bad Price,,12.345,yes,yes,,,,,",
    "Noodles,,,5,yes,yes,,,,,",
  ].join("\n");
  fs.writeFileSync(csvPath, bad);
  await imp.locator('input[type="file"]').setInputFiles(csvPath);
  await imp.getByRole("button", { name: "Preview import" }).click();
  await seen(imp.getByTestId("import-errors"));
  const errText = await imp.getByTestId("import-errors").textContent();
  const noImportButton = (await imp.getByRole("button", { name: /^Import \d+ item/ }).count()) === 0;
  const nothingWritten = !(await row("menu_items", "Laksa"));
  await shot(imp, "06-import-errors");
  check("13. Malformed rows are rejected with row numbers, and nothing can be imported while any remain", errText.includes("Row 5") && errText.includes("12.345") && errText.includes("Row 6") && errText.includes("Item is required") && noImportButton && nothingWritten);

  const good = bad.split("\n").slice(0, 4).join("\n") + "\nDrinks,Milo Ais,,3.00,yes,no,,,,,";
  await imp.getByLabel("Or paste the CSV here").fill(good);
  await imp.getByRole("button", { name: "Preview import" }).click();
  await seen(imp.getByTestId("import-counts"));
  const counts = (await imp.getByTestId("import-counts").textContent()).replace(/\s+/g, " ");
  const newTable = await imp.getByTestId("import-new").textContent();
  const dupText = await imp.getByTestId("import-duplicates").textContent();
  check("12. Preview lists rows read, new items, items already on the menu and errors before anything is written", counts.includes("4 rows read") && counts.includes("2 new items") && counts.includes("1 already on the menu") && counts.includes("0 errors") && newTable.includes("Laksa") && newTable.includes("Milo Ais") && dupText.includes("Mee Goreng") && dupText.includes("will be skipped") && !(await row("menu_items", "Laksa")), counts);
  await shot(imp, "07-import-preview");

  const importBtn = imp.getByRole("button", { name: "Import 2 items" });
  const disabledUntilTicked = await importBtn.isDisabled();
  await imp.getByLabel(/I've checked the preview/).check();
  await importBtn.click();
  const confirmShown = await seen(imp.getByRole("alertdialog").getByText("Import into the live menu?"));
  const stillNothing = !(await row("menu_items", "Laksa"));
  await imp.getByRole("button", { name: "Yes, import" }).click();
  await seen(imp.getByTestId("import-summary"));
  const summary = (await imp.getByTestId("import-summary").textContent()).replace(/\s+/g, " ");
  const s3 = await db();
  const laksa = s3.menu_items.find((i) => i.name === "Laksa");
  const sizeGroup = s3.menu_modifier_groups.find((g) => g.menu_item_id === laksa?.id);
  const sizeOpts = s3.menu_modifier_options.filter((o) => o.group_id === sizeGroup?.id);
  const meeAfter = s3.menu_items.find((i) => i.name === "Mee Goreng");
  check("15. Import needs a tick and a final confirmation; nothing is written before 'Yes, import'", disabledUntilTicked && confirmShown && stillNothing && laksa?.base_price_cents === 950 && sizeGroup?.min_select === 1 && sizeOpts.map((o) => o.price_delta_cents).join(",") === "0,200" && s3.menu_categories.some((c) => c.name === "Noodles") && s3.menu_items.find((i) => i.name === "Milo Ais")?.is_available === false, summary);
  await shot(imp, "08-import-summary");

  // Duplicate chosen for update the second time; still nothing silently overwritten the first time.
  const skippedFirst = meeAfter.base_price_cents === 1100;
  await imp.getByLabel("Or paste the CSV here").fill(good);
  await imp.getByRole("button", { name: "Preview import" }).click();
  await seen(imp.getByTestId("import-counts"));
  const allDup = (await imp.getByTestId("import-counts").textContent()).replace(/\s+/g, " ");
  const nothingToDo = await seen(imp.getByText(/Nothing to import/));
  await imp.getByLabel("Update Mee Goreng in Mains").check();
  await imp.getByLabel(/I've checked the preview/).check();
  await imp.getByRole("button", { name: "Import 1 item" }).click();
  await imp.getByRole("button", { name: "Yes, import" }).click();
  await seen(imp.getByTestId("import-summary"));
  const s4 = await db();
  const laksaCount = s4.menu_items.filter((i) => i.name === "Laksa").length;
  check("14. Duplicates are skipped by default (Mee Goreng kept $11), re-importing creates no copies, and an update happens only when ticked", skippedFirst && allDup.includes("0 new items") && nothingToDo && laksaCount === 1 && s4.menu_items.find((i) => i.name === "Mee Goreng").base_price_cents === 1000, allDup);
  await imp.context().close();


  // ===== Stage 3C.1: minimum_quantity in the CSV importer =====
  {
    const { page: mi } = await newPage(browser, USERS.sam);
    await openMenu(mi, "import");
    const header = "category,item,description,price,gst_applicable,available,minimum_quantity,modifier_group,min_select,max_select,option,option_price";
    const rows = [
      header,
      "Mains,Mee Goreng,,10.00,yes,yes,5,,,,,",
      "Sets,Vegetarian Tray,Rice and vegetables,8.00,yes,yes,10,Rice,1,1,White rice,0",
      "Sets,Vegetarian Tray,,,,,,Rice,,,Brown rice,0.50",
      "Drinks,Kopi,,2.00,yes,yes,,,,,,",
    ];
    const withBad = [...rows, "Drinks,Bad Min,,2.00,yes,yes,0,,,,,", "Drinks,Half Min,,2.00,yes,yes,2.5,,,,,"].join("\n");
    await mi.getByLabel("Or paste the CSV here").fill(withBad);
    await mi.getByRole("button", { name: "Preview import" }).click();
    await seen(mi.getByTestId("import-errors"));
    const errs = (await mi.getByTestId("import-errors").textContent()) ?? "";
    const blocked = (await mi.getByRole("button", { name: /^Import \d+ item/ }).count()) === 0;
    check("M4. A malformed minimum_quantity (0, 2.5) is reported by row and blocks the import", errs.includes("Row 6") && errs.includes("Row 7") && errs.includes("minimum_quantity") && blocked && !(await row("menu_items", "Vegetarian Tray")), errs.slice(0, 160));
    await shot(mi, "23-import-minimum-errors");

    await mi.getByLabel("Or paste the CSV here").fill(rows.join("\n"));
    await mi.getByRole("button", { name: "Preview import" }).click();
    await seen(mi.getByTestId("import-counts"));
    const newMins = await mi.getByTestId("import-new").getByTestId("import-new-minimum").allTextContents();
    const change = (await mi.getByTestId("import-minimum-change").textContent().catch(() => "")) ?? "";
    check("M5. Preview shows each new item's minimum (blank = 1) and flags the duplicate's minimum change", newMins.join(",") === "10,1" && change.includes("Minimum quantity changes: 1 → 5"), `${newMins.join(",")} | ${change}`);
    await shot(mi, "24-import-minimum-preview");

    await mi.getByLabel("Update Mee Goreng in Mains").check();
    await mi.getByLabel(/I've checked the preview/).check();
    await mi.getByRole("button", { name: "Import 3 items" }).click();
    await mi.getByRole("button", { name: "Yes, import" }).click();
    await seen(mi.getByTestId("import-summary"));
    const s5 = await db();
    const tray = s5.menu_items.find((i) => i.name === "Vegetarian Tray");
    const kopi = s5.menu_items.find((i) => i.name === "Kopi");
    const mee = s5.menu_items.find((i) => i.name === "Mee Goreng");
    const custTray = menuItem(await customerMenu(), "Vegetarian Tray");
    check("M6. CSV minimum 10 imports, a blank minimum becomes 1, and a ticked update applies the new minimum", tray?.minimum_quantity === 10 && kopi?.minimum_quantity === 1 && mee?.minimum_quantity === 5 && custTray?.minimum_quantity === 10, `${tray?.minimum_quantity}/${kopi?.minimum_quantity}/${mee?.minimum_quantity}`);
    await mi.context().close();
  }

  // ===== 16. Customer menu still works with Admin changes =====
  {
    const { page: c } = await newPage(browser, null, { width: 390, height: 844 });
    await c.goto(`${APP}/order-food`); await settle(c);
    await c.evaluate(() => sessionStorage.removeItem("pu3:food-cart"));
    await c.goto(`${APP}/order-food`); await settle(c);
    await c.getByRole("button", { name: /^Takeaway/ }).click();
    await seen(c.getByRole("navigation", { name: "Menu categories" }));
    const laksaBtn = c.getByRole("button", { name: /^Laksa, \$10\.36 incl\. GST/ });
    const shown = await laksaBtn.isVisible();
    const bandungSoldOut = await c.getByRole("button", { name: /^Milo Ais,.*sold out/ }).isDisabled();
    await laksaBtn.click();
    const d = c.getByRole("dialog");
    await d.getByRole("radio", { name: /Large/ }).check();
    await d.getByRole("button", { name: /^Add to cart/ }).click();
    const bar = await seen(c.getByText(/1 item · \$12\.54 incl\. GST/));
    await shot(c, "09-customer-menu-after-import");
    check("16. /order-food shows the imported item GST-inclusive ($9.50 → $10.36), its modifiers and sold-out state", shown && bandungSoldOut && bar);
    await c.context().close();
  }

  // ===== Admin inherits access; audit trail records menu changes =====
  {
    const { page: a } = await newPage(browser, USERS.admin);
    await openMenu(a);
    const ok = await seen(card(a, "Noodles"));
    const audit = (await db()).audit_log.filter((r) => r.entity_type?.startsWith("menu_"));
    check("Admin inherits Menu & Catalogue; menu changes are in the audit log", ok && audit.some((r) => r.action === "menu_items.created") && audit.some((r) => r.action === "menu_items.deleted"), `${audit.length} audit rows`);
    await a.context().close();
  }

  await browser.close();
  fs.writeFileSync(path.join(OUT, "e2e-menu-results.json"), JSON.stringify(results, null, 2));
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
