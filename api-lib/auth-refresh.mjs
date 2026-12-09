// auth-refresh.mjs — refresh the JWT + cf_clearance for the API bots.
// The JWT lasts ~9h and can only be minted by a real browser login
// (reCAPTCHA v3 token is required by /api/login/login). The cf_clearance
// cookie lasts ~6 months. This helper launches a headless browser once,
// reuses the logged-in profile (or logs in with ALPHA_EMAIL/ALPHA_PASSWORD
// from alpha.env), extracts both values from the live session, and writes
// them to api-creds.json. Run it once per shift before starting the bots,
// or whenever the API client reports a Cloudflare 403 / expired token.
// Usage: node auth-refresh.mjs   (run from ~/x/alpha; needs xvfb-run)
import puppeteer from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

puppeteer.use(StealthPlugin());
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "..", "alpha.env") });
const EMAIL = process.env.ALPHA_EMAIL;
const PASSWORD = process.env.ALPHA_PASSWORD;
const BROWSER_PATH = process.env.BROWSER_PATH || "/usr/bin/brave-browser";
const OUT = path.join(__dirname, "..", "api-creds.json");

(async () => {
  const browser = await puppeteer.launch({
    executablePath: BROWSER_PATH,
    headless: false,
    userDataDir: "/tmp/alpha-api-probe",
    defaultViewport: null,
    args: ["--no-first-run", "--no-default-browser-check"],
  });
  const page = await browser.newPage();
  const stale = (await browser.pages()).filter(p => p !== page);
  for (const p of stale) await p.close().catch(() => {});
  await page.goto("https://alpha.date/chat", { waitUntil: "networkidle2", timeout: 60000 });
  await sleep(3000);
  const loginForm = await page.$('[data-testid="login-form"]');
  if (loginForm) {
    if (!EMAIL || !PASSWORD) throw new Error("Login required but ALPHA_EMAIL/ALPHA_PASSWORD not set in alpha.env");
    await page.type('input[data-testid="email"]', EMAIL, { delay: 30 });
    await sleep(500);
    await page.type('input[data-testid="password"]', PASSWORD, { delay: 30 });
    await sleep(500);
    await page.click('button[data-testid="submit-btn"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid="login-form"]'), { timeout: 30000 });
    console.log("LOGIN OK");
  } else console.log("ALREADY LOGGED IN");
  await sleep(2000);
  const cookies = await page.cookies();
  const cf = cookies.find(c => c.name === "cf_clearance");
  const token = await page.evaluate(() => localStorage.getItem("token"));
  if (!cf || !token) throw new Error("Could not read cf_clearance cookie or token from the session");
  const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64").toString("utf8"));
  fs.writeFileSync(OUT, JSON.stringify({ token, cf_clearance: cf.value, refreshed_at: new Date().toISOString(), token_expires_at: new Date(payload.exp * 1000).toISOString() }, null, 2));
  console.log("WROTE", OUT);
  console.log("token expires:", new Date(payload.exp * 1000).toISOString());
  console.log("cf_clearance expires:", new Date(cf.expires * 1000).toISOString());
  await browser.close();
})().catch(e => { console.error("AUTH REFRESH FAILED:", e.message); process.exit(1); });
