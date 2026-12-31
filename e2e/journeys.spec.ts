import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

/** The six main journeys from docs/JOURNEYS.md, in order, on one empty installation with the internet blocked. */
test.describe.configure({ mode: "serial" });
let context: BrowserContext, page: Page;
const problems: string[] = [], outside: string[] = [], OWNER = "owner-pass-1", later = "12/" + (new Date().getFullYear() + 2), soon = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
const go = (name: string) => page.getByRole("navigation", { name: "Main menu" }).first().getByRole("link", { name }).click();
const title = (name: string | RegExp) => expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
const search = () => page.getByRole("combobox", { name: "Add medicine (F2)" });

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext();
  await context.route((u) => u.hostname !== "localhost", (r) => { outside.push(r.request().url()); return r.abort(); });
  await context.addInitScript(() => { (window as unknown as { prints: number }).prints = 0; window.print = () => { (window as unknown as { prints: number }).prints++; }; });
  page = await context.newPage();
  page.on("console", (m) => { if (m.type() === "error" && !/status of 4\d\d/.test(m.text())) problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(e.message));
});
test.afterAll(() => context.close());

test("6. first-time setup and import", async () => {
  await page.goto("/"); await title("Set up your pharmacy");
  await page.getByRole("button", { name: "Create owner account" }).click(); await expect(page.getByText("This field is required.").first()).toBeVisible();
  await page.getByLabel("Your name").fill("Asha"); await page.getByLabel("Username").fill("owner"); await page.getByLabel("Password", { exact: false }).first().fill(OWNER); await page.getByLabel("Confirm password").fill(OWNER);
  await page.getByRole("button", { name: "Create owner account" }).click(); await expect(page.getByTestId("recovery-code")).toHaveText(/^(\w{5}-){3}\w{5}$/);
  await page.getByLabel("I have written it down").check(); await page.getByRole("button", { name: "Continue" }).click(); await title("Dashboard");
  await page.getByRole("link", { name: "Enter shop details" }).click(); await page.getByLabel("Shop name").fill("Journey Pharmacy"); await page.getByRole("button", { name: "Save settings" }).click(); await expect(page.getByText("Settings saved")).toBeVisible();
  await page.getByRole("link", { name: "Import and export" }).click();
  const head = "brand_name,generic_name,strength,form,units_per_pack,reorder_level,prescription_required,shelf_location,batch_no,expiry,quantity_units,cost_per_pack,mrp_per_pack,supplier\n";
  await page.getByLabel("CSV file").setInputFiles({ name: "bad.csv", mimeType: "text/csv", buffer: Buffer.from(head + "Alpha,Paracetamol,500 mg,tablet,ten,0,no,A1,A-1,13/2027,100,16,20,Dist\n") });
  await expect(page.getByText(/2 problems found/)).toBeVisible();
  await page.getByLabel("CSV file").setInputFiles({ name: "good.csv", mimeType: "text/csv", buffer: Buffer.from(head + `Alpha,Paracetamol,500 mg,tablet,10,0,no,A1,A-1,${soon},15,16,20,Dist\nAlpha,Paracetamol,500 mg,tablet,10,0,no,A1,A-2,${later},100,16,20,Dist\nBravo,Ibuprofen,400 mg,tablet,15,30,no,B1,B-1,${later},60,32,40,Dist\nCharlie,Amoxicillin,500 mg,capsule,10,0,yes,C1,C-1,${later},50,80,100,Dist\n`) });
  await expect(page.getByText("The file is ready: 3 new medicines and 4 batches.")).toBeVisible(); await page.getByRole("button", { name: "Import now" }).click(); await expect(page.getByText("Import finished")).toBeVisible();
});

test("3. receive stock", async () => {
  await go("Purchases"); await page.getByRole("link", { name: "Receive stock" }).click();
  await page.getByRole("button", { name: "Add Supplier" }).click(); await page.getByRole("dialog").getByLabel("Name").fill("Everest Distributors"); await page.getByRole("button", { name: "Save supplier" }).click(); await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByLabel("Supplier's bill number").fill("EV-1");
  await page.getByRole("combobox", { name: "Add medicine" }).fill("brav"); await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(1); await page.keyboard.press("Enter");
  await expect(page.getByLabel("Batch")).toBeFocused(); await page.keyboard.type("B-2"); await page.keyboard.press("Tab"); await page.keyboard.type(later.replace("/", "")); await expect(page.getByLabel("Expiry")).toHaveValue(later);
  await page.getByLabel("Packs", { exact: false }).first().fill("10"); await page.getByLabel("Free packs").fill("1"); await page.getByLabel("Rate per pack").fill("32"); await page.getByLabel("MRP per pack").fill("x");
  await page.getByRole("button", { name: "Save purchase" }).click(); await expect(page.getByText("Enter an amount such as 125.50.")).toBeVisible(); await expect(page.getByLabel("Rate per pack")).toHaveValue("32");
  await page.getByLabel("MRP per pack").fill("40"); await page.getByLabel("Paid now (Rs)").fill("100"); await expect(page.getByTestId("purchase-total")).toHaveText("Rs 320.00");
  await page.getByRole("button", { name: "Save purchase" }).click(); await title("Supplier bill EV-1"); await expect(page.getByText("11 packs").or(page.getByText("10 packs")).first()).toBeVisible();
});

test("1. three-item cash sale with the keyboard alone in under 30 seconds", async () => {
  await go("New Sale"); await expect(search()).toBeFocused(); const start = Date.now(), type = (s: string) => page.keyboard.type(s, { delay: 60 }), press = (k: string) => page.keyboard.press(k, { delay: 40 });
  await type("alph"); await press("Enter"); await type("2"); await press("Enter"); // 2 strips: 15 tablets from A-1, then 5 from A-2
  await type("bravo"); await press("Enter"); await type("0"); await press("Tab"); await type("7"); await press("Enter"); // 7 loose tablets
  await type("bravo"); await press("Enter"); await press("Enter");
  await expect(page.getByTestId("total")).toHaveText("Rs 98.66"); await press("F9"); await press("Control+Enter");
  await expect(page.getByText(/^Bill \d{4}\/\d\d-000001 was saved\.$/)).toBeVisible(); expect(Date.now() - start).toBeLessThan(30_000);
  await expect.poll(() => page.evaluate(() => (window as unknown as { prints: number }).prints)).toBe(1); await expect(search()).toBeFocused();
  const receipt = page.locator("#print"); for (const s of ["Journey Pharmacy", "Internal record, not a tax invoice", "Rs 98.66", "A-1", "A-2"]) await expect(receipt).toContainText(s);
  await page.getByRole("link", { name: "Open bill" }).click(); await expect(page.getByRole("row", { name: /A-1/ })).toContainText("1 pack + 5 loose"); await expect(page.getByRole("row", { name: /A-2/ })).toContainText("5 loose");
});

test("2. udharo sale with a prescription, payment, return and void", async () => {
  await go("New Sale"); await search().fill("char"); await page.keyboard.press("Enter"); await expect(page.getByRole("heading", { name: "Prescription" })).toBeVisible();
  await page.getByRole("radio", { name: "Credit (Udharo)" }).check(); await page.getByRole("button", { name: "Save without printing" }).click(); await expect(page.getByText("Confirm the prescription for Charlie 500 mg capsule.")).toBeVisible();
  await page.getByLabel("I have seen the prescription").check(); await page.getByLabel("Prescriber's name").fill("Dr. Test"); await page.keyboard.press("F8");
  await page.getByRole("dialog").getByRole("searchbox").fill("Bimala"); await page.getByRole("button", { name: "Add a customer" }).click(); await page.getByLabel("Phone").fill("9800000001"); await page.getByRole("button", { name: "Save customer" }).click();
  await expect(page.getByText("New balance")).toBeVisible(); await go("Stock"); await go("New Sale"); await expect(page.getByText("Charlie 500 mg capsule")).toBeVisible(); // an unfinished bill is kept
  await page.getByRole("button", { name: "Save without printing" }).click(); await page.getByRole("link", { name: "Open bill" }).click(); await expect(page.getByText(/Prescribed by Dr. Test/)).toBeVisible();
  const bill = page.url(); await page.getByRole("link", { name: "Bimala" }).click(); await expect(page.getByTestId("balance")).toHaveText("Rs 100.00");
  await page.getByRole("button", { name: "Take payment" }).click(); await page.getByLabel("Amount (Rs)").fill("500"); await page.getByRole("button", { name: "Save payment" }).click(); await expect(page.getByText("This is more than the customer owes.").first()).toBeVisible();
  await page.getByLabel("Amount (Rs)").fill("40"); await page.getByRole("button", { name: "Save payment" }).click(); await expect(page.getByTestId("balance")).toHaveText("Rs 60.00");
  await page.goto(bill); await page.getByRole("button", { name: "Return items" }).click(); await page.getByLabel("Single units").fill("8"); await page.getByRole("button", { name: "Save return" }).click(); await expect(page.getByText("This field is required.").first()).toBeVisible();
  await page.getByLabel("Condition").selectOption("sellable"); await page.getByLabel("Reason").fill("Changed medicine"); await page.getByRole("button", { name: "Save return" }).click(); await expect(page.getByRole("heading", { name: "Returns" })).toBeVisible(); await expect(page.getByRole("row", { name: /Changed medicine/ })).toContainText("Rs 20.00 Cash");
  await page.goto("/bills"); await page.getByRole("link", { name: /-000001/ }).click(); await page.getByRole("button", { name: "Void bill" }).click(); await page.getByLabel("Reason").fill("Test void"); await page.getByRole("dialog").getByRole("button", { name: "Void bill" }).click(); await expect(page.getByText("This bill was voided. Reason: Test void")).toBeVisible();
});

test("4. expiry check", async () => {
  await go("Dashboard"); await page.getByRole("link", { name: /Expiring within 30 days/ }).click(); await expect(page.getByRole("heading", { name: "Dist" })).toBeVisible();
  await page.getByLabel("Select Alpha, batch A-1").check(); await page.getByRole("button", { name: "Return to supplier" }).click(); await expect(page.getByLabel("Credit (Rs)")).toHaveValue("24.00"); await page.getByRole("dialog").getByRole("button", { name: "Save return" }).click(); await expect(page.getByText("Nothing here. No stock is expired or close to expiry.")).toBeVisible();
});

test("5. daily closing", async () => {
  await go("Reports"); await page.getByRole("link", { name: "Daily closing" }).click(); await expect(page.getByTestId("expected")).toHaveText("Rs 20.00"); // 98.66 sold and voided, 40 paid, 20 refunded
  await page.getByLabel("Counted cash (Rs)").fill("15"); await page.getByRole("button", { name: "Close the day" }).click(); await expect(page.getByText("Write a note to explain the difference.")).toBeVisible(); await page.getByLabel("Note").fill("Rs 5 short"); await page.getByRole("button", { name: "Close the day" }).click(); await expect(page.getByTestId("expected")).toHaveText("Rs 15.00");
});

test("keeps typed data when the server cannot be reached", async () => {
  await go("Credit (Udharo)"); await page.getByRole("button", { name: "Add a customer" }).click(); await page.getByLabel("Name", { exact: false }).last().fill("Kept Name"); await context.route("**/api/customers", (r) => (r.request().method() === "POST" ? r.abort() : r.fallback()));
  await page.getByRole("button", { name: "Save customer" }).click(); await expect(page.getByText(/Cannot reach Arogya/)).toBeVisible(); await expect(page.getByLabel("Name", { exact: false }).last()).toHaveValue("Kept Name"); await context.unroute("**/api/customers"); await page.getByRole("button", { name: "Save customer" }).click(); await expect(page.getByRole("link", { name: "Kept Name" })).toBeVisible();
  problems.splice(0, problems.length, ...problems.filter((p) => !/ERR_FAILED/.test(p)));
});

test("lock, staff limits and Nepali", async () => {
  await page.goto("/settings/users"); await page.getByRole("button", { name: "Add a user" }).click(); await page.getByRole("dialog").getByLabel("Name", { exact: false }).first().fill("Sita"); await page.getByRole("dialog").getByLabel("Username").fill("sita"); await page.getByRole("dialog").getByLabel("Password").fill("staff-pass-1"); await page.getByRole("button", { name: "Save user" }).click(); await expect(page.getByRole("cell", { name: "sita", exact: true })).toBeVisible();
  await page.locator("header summary").click(); await page.getByRole("button", { name: "Lock screen" }).click(); await expect(page.getByRole("heading", { name: "Screen locked" })).toBeVisible(); await page.getByRole("dialog").getByLabel("Password").fill(OWNER); await page.keyboard.press("Enter"); await expect(page.getByRole("heading", { name: "Screen locked" })).toHaveCount(0); await expect(page.getByRole("cell", { name: "sita", exact: true })).toBeVisible();
  const staff = await context.browser()!.newContext(), p = await staff.newPage(); await p.goto("/"); await p.getByLabel("Username").fill("sita"); await p.getByLabel("Password").fill("staff-pass-1"); await p.keyboard.press("Enter"); await expect(p.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(p.getByText("The shop owes suppliers")).toHaveCount(0); await p.goto("/sale"); await p.getByRole("combobox", { name: "Add medicine (F2)" }).fill("bravo"); await p.keyboard.press("Enter"); await expect(p.getByText("You can give up to Rs 2.00 (5%).")).toBeVisible(); await p.getByLabel("Discount (Rs)").fill("3"); await expect(p.getByText(/Staff can give up to 5% discount.*Rs 2\.00/)).toBeVisible(); await p.getByRole("button", { name: "Save without printing" }).click(); await expect(p.getByRole("alert")).toContainText("Staff can give up to 5% discount"); p.on("dialog", (x) => x.accept());
  await p.goto("/settings/shop"); await expect(p.getByRole("heading", { name: "Page not found" })).toBeVisible(); await p.goto("/reports"); await expect(p.getByRole("heading", { name: "Daily closing", level: 1 })).toBeVisible();
  await p.goto("/account"); await p.getByLabel("Language").selectOption("ne"); await expect(p.getByRole("heading", { name: "मेरो खाता" })).toBeVisible(); expect(await p.evaluate(() => document.documentElement.lang)).toBe("ne"); await staff.close();
});

test("the shop logo is printed, reports explain themselves, and logging out opens the login page", async () => {
  await page.goto("/settings/shop"); await page.getByLabel("Choose a picture").setInputFiles("client/public/app-icon-512.png"); await expect(page.getByRole("img", { name: "Your shop logo" })).toBeVisible();
  await page.getByLabel("Choose a picture").setInputFiles({ name: "bad.png", mimeType: "image/png", buffer: Buffer.from("not a picture") }); await expect(page.getByText(/This picture cannot be used/)).toBeVisible();
  await page.goto("/bills/2"); await page.getByRole("button", { name: "Print receipt" }).click(); await expect(page.locator("#print img").first()).toHaveAttribute("src", /\/api\/logo/); expect(await page.locator("#print img").first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(320);
  await page.goto("/reports/sales"); await expect(page.getByTestId("highlight")).toHaveText("Rs 20.00"); await page.getByRole("group", { name: "Net sales each day (Rs)" }).focus(); await page.keyboard.press("ArrowLeft"); await expect(page.getByRole("status").filter({ hasText: "Rs 20.00" })).toBeVisible();
  await page.locator("header summary").click(); await page.getByRole("button", { name: "Log out" }).click(); await expect(page.getByRole("button", { name: "Log in" })).toBeVisible(); await expect(page.getByText(/session ended/)).toHaveCount(0); await expect(page.getByRole("navigation")).toHaveCount(0); expect(new URL(page.url()).pathname).toBe("/");
  await page.getByLabel("Username").fill("owner"); await page.getByLabel("Password").fill(OWNER); await page.keyboard.press("Enter"); await title("Dashboard");
});

test("cash of 0 is credit, sales open from the sale page, filters and Back work, and files download", async () => {
  await go("New Sale"); await search().fill("bravo"); await page.keyboard.press("Enter"); await expect(page.getByTestId("total")).toHaveText("Rs 40.00"); await expect(page.getByTestId("credit")).toHaveCount(0);
  await page.getByLabel("Cash received (Rs)").fill("0"); await expect(page.getByTestId("credit")).toContainText("Rs 40.00"); await page.getByRole("button", { name: "Save without printing" }).click();
  await expect(page.getByRole("dialog", { name: "Choose a customer" })).toBeVisible(); await page.getByRole("dialog").getByRole("button", { name: /Kept Name/ }).click(); await expect(page.getByTestId("credit")).toContainText("New balance");
  await page.getByLabel("Cash received (Rs)").fill("50"); await expect(page.getByText("Change to give")).toBeVisible(); await expect(page.getByTestId("credit")).toHaveCount(0); await page.getByLabel("Cash received (Rs)").fill("15"); await expect(page.getByTestId("credit")).toContainText("Rs 25.00");
  await page.getByLabel("Cash received (Rs)").fill("0"); await page.getByRole("button", { name: "Save without printing" }).click(); await expect(page.getByText(/^Bill .* was saved\.$/)).toBeVisible();
  await page.getByRole("button", { name: /View details of bill .*-000003/ }).click(); const box = page.getByRole("dialog", { name: "Sale details" }); await expect(box).toContainText("Bravo 400 mg tablet"); await expect(box.getByText("Credit (Udharo)").first()).toBeVisible(); await page.keyboard.press("Escape");
  await go("Credit (Udharo)"); await expect(page.getByTestId("credit-total")).toHaveText("Rs 40.00"); await page.getByLabel("Show").selectOption("owes"); await expect(page.getByRole("link", { name: "Bimala" })).toHaveCount(0); await page.getByRole("link", { name: "Kept Name" }).click(); await expect(page.getByTestId("balance")).toHaveText("Rs 40.00");
  await page.getByRole("button", { name: "Back", exact: true }).click(); await expect(page.getByLabel("Show")).toHaveValue("owes"); await page.getByRole("button", { name: "Clear filters" }).click(); await expect(page.getByRole("link", { name: "Bimala" })).toBeVisible();
  await go("Stock"); await page.getByLabel("Show").selectOption("rx"); await expect(page.getByText("Medicines found: 1")).toBeVisible();
  await page.getByRole("button", { name: "Download" }).click(); const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /PDF file/ }).click()]); expect(file.suggestedFilename()).toMatch(/^arogya-stock-.*\.pdf$/);
});

const PAGES = ["/", "/sale", "/bills", "/bills/2", "/stock", "/stock/1", "/stock/expiry", "/stock/reorder", "/purchases", "/purchases/1", "/purchases/new", "/purchases/suppliers", "/purchases/suppliers/1", "/udharo", "/udharo/1", "/reports/closing", "/reports/sales", "/reports/profit", "/reports/stock-value", "/reports/losses", "/reports/dues", "/reports/udharo", "/reports/closings", "/settings/shop", "/settings/users", "/settings/backup", "/settings/data", "/settings/audit", "/settings/licence", "/account", "/more"];
test("every page is accessible, and fits a 360 px phone", async () => {
  test.setTimeout(240_000);
  const found: string[] = [];
  for (const width of [1366, 1024, 360]) { await page.setViewportSize({ width, height: 740 });
    for (const url of PAGES) { await page.goto(url); await expect(page.getByRole("heading", { level: 1 })).toBeVisible(); await expect(page.getByText("Loading", { exact: true })).toHaveCount(0);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); if (over > 0) found.push(`${url} is ${over} px too wide at ${width}`);
      const wide = await page.locator("table.tbl").evaluateAll((all) => all.filter((x) => x.parentElement!.scrollWidth > x.parentElement!.clientWidth + 1).length); if (wide) found.push(`${url}: a table does not fit at ${width}`);
      const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze(); for (const v of r.violations) found.push(`${url} ${width}: ${v.id} ${v.nodes.slice(0, 2).map((n) => n.target.join(" ") + " " + (n.any[0]?.message ?? "")).join(" | ")}`); } }
  await page.setViewportSize({ width: 1366, height: 768 }); expect(found).toEqual([]);
});
test("loads quickly and without layout jumps", async () => {
  await page.goto("/stock"); const v = await page.evaluate(() => new Promise<{ lcp: number; cls: number }>((done) => { const o = { lcp: 0, cls: 0 }; new PerformanceObserver((l) => l.getEntries().forEach((e) => { o.lcp = e.startTime; })).observe({ type: "largest-contentful-paint", buffered: true }); new PerformanceObserver((l) => l.getEntries().forEach((e) => { const s = e as unknown as { value: number; hadRecentInput: boolean }; if (!s.hadRecentInput) o.cls += s.value; })).observe({ type: "layout-shift", buffered: true }); setTimeout(() => done(o), 1500); }));
  console.log(`LCP ${Math.round(v.lcp)} ms, CLS ${v.cls.toFixed(3)}`); expect(v.lcp).toBeLessThan(2500); expect(v.cls).toBeLessThan(0.1);
});
test("used no internet address and logged no browser errors", () => { expect(outside).toEqual([]); expect(problems).toEqual([]); });
