// auth-refresh.mjs — refresh the JWT + cf_clearance for the API bots.
// The JWT lasts ~9h and can only be minted by a real browser login
// (reCAPTCHA v3 token is required by /api/login/login). The cf_clearance
// cookie lasts ~6 months. This helper launches a browser once, reuses the
// logged-in profile (or logs in with ALPHA_EMAIL/ALPHA_PASSWORD from
// alpha.env), extracts both values, and writes them to api-creds.json.
// SAFETY (2026-12-12): the extracted JWT email MUST match ALPHA_EMAIL.
// A reused profile logged into the OTHER account once wrote alpha1's token
// into alpha2's api-creds.json. On mismatch: wipe session, log in fresh.
// Usage: xvfb-run -a node api-lib/auth-refresh.mjs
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
import { createRequire } from "module";
const { resolveBrowserPath } = createRequire(import.meta.url)("../lib/browser-path.cjs");
const BROWSER_PATH = resolveBrowserPath();
const OUT = path.join(__dirname, "..", "api-creds.json");
const ACCOUNT_DIR = path.basename(path.join(__dirname, ".."));
import os from "os";
const PROFILE = process.env.ALPHA_PROFILE || path.join(os.tmpdir(), ACCOUNT_DIR === "alpha2" ? "alpha2-api-probe" : "alpha-api-probe");

async function loginIfNeeded(page) {
  const loginForm = await page.$('[data-testid="login-form"]');
  if (!loginForm) { console.log("ALREADY LOGGED IN"); return; }
  if (!EMAIL || !PASSWORD) throw new Error("Login required but ALPHA_EMAIL/ALPHA_PASSWORD not set in alpha.env");
  await page.type('input[data-testid="email"]', EMAIL, { delay: 30 });
  await sleep(500);
  await page.type('input[data-testid="password"]', PASSWORD, { delay: 30 });
  await sleep(500);
  await page.click('button[data-testid="submit-btn"]');
  await page.waitForFunction(() => !document.querySelector('[data-testid="login-form"]'), { timeout: 30000 });
  console.log("LOGIN OK");
}

async function extract(page) {
  await sleep(2000);
  const cookies = await page.cookies();
  const cf = cookies.find(c => c.name === "cf_clearance");
  const token = await page.evaluate(() => localStorage.getItem("token"));
  if (!cf || !token) throw new Error("Could not read cf_clearance cookie or token from the session");
  const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64").toString("utf8"));
  return { cf, token, payload };
}

(async () => {
  const args = ["--no-first-run", "--no-default-browser-check", "--no-sandbox"];
  if (process.env.PROXY && process.env.PROXY !== "none" && process.env.PROXY !== "direct")
    args.push(`--proxy-server=${process.env.PROXY}`);
  const browser = await puppeteer.launch({
    executablePath: BROWSER_PATH,
    headless: process.env.HEADLESS === "true" ? "new" : false, // HEADLESS=true hides the login browser window
    userDataDir: PROFILE,
    defaultViewport: null,
    args,
  });
  const page = await browser.newPage();
  const stale = (await browser.pages()).filter(p => p !== page);
  for (const p of stale) await p.close().catch(() => {});
  await page.goto("https://alpha.date/chat", { waitUntil: "networkidle2", timeout: 60000 });
  await sleep(3000);
  await loginIfNeeded(page);
  let { cf, token, payload } = await extract(page);
  if (EMAIL && payload.email && payload.email.toLowerCase() !== EMAIL.toLowerCase()) {
    console.log(`ACCOUNT MISMATCH: session is ${payload.email}, alpha.env is ${EMAIL} - wiping session and logging in fresh`);
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    const client = await page.createCDPSession();
    await client.send("Network.clearBrowserCookies");
    await page.goto("https://alpha.date/chat", { waitUntil: "networkidle2", timeout: 60000 });
    await sleep(3000);
    await loginIfNeeded(page);
    ({ cf, token, payload } = await extract(page));
    if (payload.email && payload.email.toLowerCase() !== EMAIL.toLowerCase())
      throw new Error(`Still wrong account after fresh login: ${payload.email} != ${EMAIL} - NOT writing creds`);
  }
  fs.writeFileSync(OUT, JSON.stringify({ token, cf_clearance: cf.value, refreshed_at: new Date().toISOString(), token_expires_at: new Date(payload.exp * 1000).toISOString() }, null, 2));
  console.log("WROTE", OUT);
  console.log("account:", payload.email);
  console.log("token expires:", new Date(payload.exp * 1000).toISOString());
  console.log("cf_clearance expires:", new Date(cf.expires * 1000).toISOString());
  await browser.close();
})().catch(e => { console.error("AUTH REFRESH FAILED:", e.message); process.exit(1); });
