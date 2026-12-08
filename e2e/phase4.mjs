// Phase 4 browser flow: furnish the sample model, save, room view, quick preview, photoreal render
// (runs the Blender worker once), site photo upload, before/after on the Renders tab.
// Needs: API on :8000 started with RENDER_WORKER_TOKEN, web on :3000, render-worker venv.
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";
const B = process.env.BASE_URL ?? "http://localhost:3000";
const ROOT = new URL("../", import.meta.url).pathname;
const shot = (p, n) => p.screenshot({ path: `/tmp/shots/${n}.png` });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const step = async (name, fn) => { try { await fn(); console.log("✓", name); } catch (e) { console.log("✗", name, e.message.split("\n")[0]); await shot(page, "FAIL4-" + name.replace(/\W+/g, "_")); await browser.close(); process.exit(1); } };
let projectUrl = "";

await step("signup + sample model", async () => {
  await page.goto(B + "/signup");
  await page.fill("input[name=company_name]", "Phase Four Interiors");
  await page.fill("input[name=full_name]", "Sam Render");
  await page.fill("input[name=email]", `p4-${Date.now()}@phase-four.com`);
  await page.fill("input[name=password]", "a-strong-password");
  await page.click("button:has-text('Create workspace')");
  await page.waitForSelector("text=Recent projects");
  await page.click("button:has-text('New project')");
  await page.fill("input[name=name]", "Park Loft");
  await page.click("button:has-text('Create project')");
  await page.waitForSelector("button:has-text('Add sample model')");
  projectUrl = page.url();
  await page.click("button:has-text('Add sample model')");
  await page.click("button:has-text('Open latest in 3D Studio')");
  await page.waitForSelector("text=Walls");
  await page.waitForTimeout(2000);
});

await step("add + edit furniture", async () => {
  await page.click("button:has-text('Add furniture')");
  await page.selectOption("select[aria-label='Furniture category']", "sofas");
  await page.click("button:has-text('Three-seat sofa')");
  await page.waitForSelector("text=Finishes");
  const x = page.locator("label:has(span:text-is('X (m)')) input"), y = page.locator("label:has(span:text-is('Y (m)')) input");
  await x.fill("3"); await y.fill("5.6");
  await page.locator("label:has(span:text-is('Fabric')) select").selectOption("fabric_sage");
  await page.selectOption("select[aria-label='Furniture category']", "tables");
  await page.click("button:has-text('Coffee table')");
  await page.locator("label:has(span:text-is('X (m)')) input").fill("3");
  await page.locator("label:has(span:text-is('Y (m)')) input").fill("4.4");
  await page.selectOption("select[aria-label='Furniture category']", "lighting");
  await page.click("button:has-text('Floor lamp')");
  await page.locator("label:has(span:text-is('X (m)')) input").fill("0.6");
  await page.locator("label:has(span:text-is('Y (m)')) input").fill("6.3");
  await page.click("button:has-text('⟳ 90°')");
  await page.waitForSelector("text=Furniture & fixtures · 3 placed");
  await page.waitForTimeout(1500);
  await shot(page, "40-furnished");
});

await step("save revision", async () => {
  await page.click("button:has-text('Save as new revision')");
  await page.fill("textarea", "Living room furnished");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForSelector("text=Living room furnished");
  await page.waitForSelector("text=Furniture & fixtures · 3 placed");
  await page.waitForTimeout(2500);
});

await step("room view + quick preview", async () => {
  await page.locator("section:has-text('Room views') button:has-text('Living / Kitchen')").click();
  await page.waitForTimeout(1500);
  await shot(page, "41-room-view");
  await page.selectOption("select[aria-label='Resolution']", "720p");
  await page.fill("input[placeholder^='Label']", "Living room preview");
  await page.click("button:has-text('Quick preview')");
  await page.waitForSelector("img[alt='Living room preview']");
});

await step("photoreal render via Blender worker", async () => {
  await page.selectOption("select[aria-label='Quality']", "draft");
  await page.fill("input[placeholder^='Label']", "Living room photoreal");
  await page.click("button:has-text('Photoreal render')");
  await page.waitForSelector("text=Queued");
  const out = execFileSync(ROOT + "services/render-worker/.venv/bin/python", ["worker.py", "--once"], {
    cwd: ROOT + "services/render-worker", env: { ...process.env, RENOVIZ_API: "http://127.0.0.1:8000" }, encoding: "utf8", timeout: 600000,
  });
  if (!/done in/.test(out)) throw new Error("worker did not finish: " + out.slice(-400));
  await page.waitForSelector("img[alt='Living room photoreal']", { timeout: 20000 });
  await page.click("img[alt='Living room photoreal']");
  await page.waitForSelector("text=Blender Cycles · 32 samples");
  await shot(page, "42-photoreal-viewer");
  await page.click("button:has-text('Close')");
});

await step("site photo + before/after", async () => {
  await page.goto(projectUrl);
  await page.click("button:has-text('Documents & photos')");
  await page.setInputFiles("input[name=file]", ROOT + "e2e/files/site_photo.jpg");
  await page.fill("input[name=title]", "Living room today");
  await page.selectOption("select[name=doc_type]", "site_photo");
  await page.click("button:has-text('Upload')");
  await page.waitForSelector("img[alt='Living room today']");
  await page.click("button:has-text('Renders')");
  await page.waitForSelector("text=Before & after");
  await page.waitForSelector("input[aria-label='Before / after position']");
  await page.locator("input[aria-label='Before / after position']").fill("30");
  await page.waitForTimeout(800);
  await shot(page, "43-before-after");
  const n = await page.locator("text=Photoreal").count();
  if (n < 1) throw new Error("photoreal render missing from gallery");
});

if (errors.length) { console.log("page errors:", errors); process.exit(1); }
console.log("phase 4 e2e passed");
await browser.close();
