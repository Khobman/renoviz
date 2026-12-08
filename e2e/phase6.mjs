// Phase 6 browser flow: designer builds a presentation (render, before/after, 3D) → client opens the
// link in a fresh browser context (no account) → walks the 3D model, comments, requests changes →
// designer sees the feedback, replies, turns the link off → client link stops working.
import { chromium } from "playwright-core";
const B = process.env.BASE_URL ?? "http://localhost:3000";
const ROOT = new URL("../", import.meta.url).pathname;
const shot = (p, n) => p.screenshot({ path: `/tmp/shots/${n}.png`, fullPage: n.includes("full") });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => d.accept());
let cur = page;
const step = async (name, fn) => { try { await fn(); console.log("✓", name); } catch (e) { console.log("✗", name, e.message.split("\n")[0]); await shot(cur, "FAIL6-" + name.replace(/\W+/g, "_")); await browser.close(); process.exit(1); } };
let projectUrl = "", link = "";

await step("designer: project with sample model, preview render and site photo", async () => {
  await page.goto(B + "/signup");
  await page.fill("input[name=company_name]", "Maple & Stone Renovations");
  await page.fill("input[name=full_name]", "Alex Designer");
  await page.fill("input[name=email]", `p6-${Date.now()}@maple-stone.com`);
  await page.fill("input[name=password]", "a-strong-password");
  await page.click("button:has-text('Create workspace')");
  await page.waitForSelector("text=Recent projects");
  await page.click("button:has-text('New project')");
  await page.fill("input[name=name]", "Nguyen Kitchen");
  await page.click("button:has-text('Create project')");
  await page.waitForSelector("button:has-text('Add sample model')");
  projectUrl = page.url();
  await page.click("button:has-text('Add sample model')");
  await page.click("button:has-text('Open latest in 3D Studio')");
  await page.waitForSelector("text=Walls");
  await page.waitForTimeout(2000);
  await page.locator("section:has-text('Room views') button:has-text('Living / Kitchen')").click();
  await page.selectOption("select[aria-label='Resolution']", "720p");
  await page.fill("input[placeholder^='Label']", "Open-plan kitchen");
  await page.click("button:has-text('Quick preview')");
  await page.waitForSelector("img[alt='Open-plan kitchen']");
  await page.goto(projectUrl);
  await page.click("button:has-text('Documents & photos')");
  await page.setInputFiles("input[name=file]", ROOT + "e2e/files/site_photo.jpg");
  await page.fill("input[name=title]", "Kitchen today");
  await page.selectOption("select[name=doc_type]", "site_photo");
  await page.click("button:has-text('Upload')");
  await page.waitForSelector("img[alt='Kitchen today']");
});

await step("designer: create presentation", async () => {
  await page.click("button:has-text('Client presentations')");
  await page.click("button:has-text('New client presentation')");
  await page.fill("textarea", "Hi Mai, here is the open-plan kitchen we discussed.");
  await page.click("button[aria-pressed=false]:has(img[alt='Open-plan kitchen'])");
  await page.selectOption("select[aria-label='Revision of Sample apartment']", { index: 1 });
  await page.click("button:has-text('Add comparison')");
  await shot(page, "60-create-presentation");
  await page.click("button:has-text('Create link')");
  await page.waitForSelector("text=Client link ready");
  link = await page.inputValue("input[aria-label='Client link']");
  if (!/\/p\/[\w-]{30,}$/.test(link)) throw new Error("bad link " + link);
});

const client = await browser.newContext({ viewport: { width: 1280, height: 900 } }); // separate cookies: an anonymous client
const cp = await client.newPage();
cp.on("pageerror", (e) => errors.push("client: " + e.message));
await step("client: open link without an account", async () => {
  cur = cp;
  await cp.goto(link);
  await cp.waitForSelector("text=Hi Mai, here is the open-plan kitchen");
  await cp.waitForSelector("text=Maple & Stone Renovations");
  await cp.waitForSelector("img[alt='Open-plan kitchen']");
  await cp.waitForSelector("text=Before & after");
  await cp.waitForSelector("text=This is a sample model used for demonstration");
  await cp.waitForTimeout(3000);
  await shot(cp, "61-client-page-full");
});
await step("client: 3D room view + walk", async () => {
  await cp.locator("button:has-text('Living / Kitchen')").last().click();
  await cp.waitForTimeout(1200);
  await cp.locator("section:has-text('Explore in 3D')").screenshot({ path: "/tmp/shots/62-client-3d.png" });
  await cp.click("button:has-text('Walk through')");
  await cp.waitForSelector("text=Click to walk through");
});
await step("client: comment + request changes", async () => {
  await cp.click("button:has-text('Overview')");
  await cp.fill("input[placeholder='Your name']>>nth=0", "Mai Nguyen");
  await cp.fill("textarea[placeholder^='Ask a question']", "Could the island be a bit longer?");
  await cp.click("button:has-text('Send comment')");
  await cp.waitForSelector("li:has-text('Could the island be a bit longer?')");
  await cp.fill("textarea[placeholder^='Notes']", "Please try a darker floor");
  await cp.click("button:has-text('Request changes')");
  await cp.waitForSelector("text=Changes requested");
});
await step("designer: sees feedback, replies, turns link off", async () => {
  cur = page;
  await page.reload();
  await page.click("button:has-text('Client presentations')");
  await page.waitForSelector("text=Changes requested");
  await page.click("text=Nguyen Kitchen: design proposal");
  await page.waitForSelector("text=Could the island be a bit longer?");
  await page.waitForSelector("text=Please try a darker floor");
  await page.fill("input[placeholder^='Reply to your client']", "Sure, I will send a new version tomorrow.");
  await page.click("button:has-text('Reply')");
  await page.waitForSelector("text=Sure, I will send a new version tomorrow.");
  await shot(page, "63-designer-feedback");
  await cp.reload();
  await cp.waitForSelector("li:has-text('Sure, I will send a new version tomorrow.')");
  await page.click("button:has-text('Turn off link')");
  await page.waitForSelector("text=Turned off");
  await cp.reload();
  await cp.waitForSelector("text=This link isn’t available");
});
if (errors.length) { console.log("page errors:", errors); process.exit(1); }
console.log("phase 6 e2e passed");
await browser.close();
