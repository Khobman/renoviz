// Phase 3 browser flow: upload plan → Generate 3D → plan editor (calibrate, move wall, verify) → build 3D.
import { chromium } from "playwright-core";
const B = process.env.BASE_URL ?? "http://localhost:3000";
const DIR = new URL("./files/", import.meta.url).pathname;
const shot = (p, n) => p.screenshot({ path: `/tmp/shots/${n}.png` });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
let answer = "";
page.on("dialog", (d) => d.accept(answer));
const step = async (name, fn) => { try { await fn(); console.log("✓", name); } catch (e) { console.log("✗", name, e.message.split("\n")[0]); await shot(page, "FAIL3-" + name.replace(/\W+/g, "_")); await browser.close(); process.exit(1); } };

await step("signup + project", async () => {
  await page.goto(B + "/signup");
  await page.fill("input[name=company_name]", "Phase Three Builders");
  await page.fill("input[name=full_name]", "Pat Tester");
  await page.fill("input[name=email]", `p3-${Date.now()}@phase-three.com`);
  await page.fill("input[name=password]", "a-strong-password");
  await page.click("button:has-text('Create workspace')");
  await page.waitForSelector("text=Recent projects");
  await page.click("button:has-text('New project')");
  await page.fill("input[name=name]", "Lee Apartment");
  await page.click("button:has-text('Create project')");
  await page.waitForSelector("text=No blueprints in this area");
  await page.click("button:has-text('Upload blueprint')");
  await page.fill("input[name=name]", "Existing floor plan");
  await page.setInputFiles("input[name=file]", DIR + "synthetic_plan.png");
  await page.click("form button:has-text('Upload')");
  await page.click("text=Existing floor plan");
  await page.waitForSelector("text=Revision history");
});
await step("generate 3D", async () => {
  await page.click("button:has-text('Generate 3D model')");
  await page.waitForSelector("text=Floor plan editor");
  await page.waitForSelector("text=Estimated, not calibrated");
  await page.waitForTimeout(800);
  await shot(page, "20-plan-detected");
});
await step("calibrate", async () => {
  const top = await page.evaluate(() => {
    const walls = [...document.querySelectorAll("line[data-kind=wall]")].map((l) => ({ id: l.dataset.id, b: l.getBoundingClientRect() }));
    return walls.filter((w) => w.b.width > w.b.height).sort((a, b) => a.b.top - b.b.top)[0].b;
  });
  await page.click("button:has-text('Calibrate scale')");
  answer = "10";
  await page.mouse.click(top.left + top.height / 2, top.top + top.height / 2);
  await page.mouse.click(top.right - top.height / 2, top.top + top.height / 2);
  await page.waitForSelector("text=Calibrated by user");
});
await step("move wall + verify", async () => {
  const mid = page.locator("line[data-kind=wall]").nth(4);
  const b = await mid.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 25, b.y + b.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.waitForSelector("text=set manually");
  await page.click("button:has-text('Re-detect rooms from walls')");
  await page.waitForTimeout(800);
  await page.click("button:has-text('Mark all verified')");
  await page.waitForSelector("text=Everything verified");
  await shot(page, "21-plan-corrected");
});
await step("build 3D", async () => {
  answer = "Calibrated and verified";
  await page.click("button:has-text('Save & build 3D')");
  await page.waitForSelector("text=Reconstructed from blueprint");
  await page.waitForSelector("text=Walls");
  await page.waitForTimeout(2500);
  await shot(page, "22-studio-reconstructed");
  await page.click("button:has-text('Architectural')");
  await page.waitForTimeout(1500);
  await shot(page, "23-studio-reconstructed-arch");
});
console.log("page errors:", errors.length ? errors : "none");
await browser.close();
