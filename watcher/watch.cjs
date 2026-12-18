// watch.cjs — alpha.date notification watcher.
// Polls the docked Notifications panel on /chat and logs new notifications,
// classifying red vs plain by colour. dryRun (config) only logs what it
// WOULD do; it never clicks, opens or sends anything.
//
// Config: ../config.json — the shared section deep-merged with the watcher
// section. Env vars override config for infra/secrets: PROXY,
// BROWSER_PATH, HEADLESS, POLL_MS, DRY_RUN. Credentials: ALPHA_EMAIL /
// ALPHA_PASSWORD from alpha.env (repo root first, then ~/alpha.env,
// ./alpha.env, ./.env). Never printed, never logged.
const path = require('path');
const os = require('os');
const fs = require('fs');
const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const { loadConfig, resolveProxy } = require('../lib/config.cjs');

puppeteer.use(StealthPlugin());

const CONFIG = loadConfig(__dirname);
const T = CONFIG.timeouts;
const POLL_MS = process.env.POLL_MS ? parseInt(process.env.POLL_MS, 10) : CONFIG.pollMs;
const DRY_RUN = process.env.DRY_RUN !== undefined ? process.env.DRY_RUN.toLowerCase() !== 'false' : CONFIG.dryRun;
const BROWSER_PATH = require('../lib/browser-path.cjs').resolveBrowserPath(CONFIG.browser.path);
const HEADLESS = process.env.HEADLESS !== undefined ? process.env.HEADLESS === 'true' : CONFIG.browser.headless;
const PROXY = resolveProxy(process.env.PROXY, CONFIG.proxy);
const RESEND_WINDOW_MS = CONFIG.resendWindowMin * 60 * 1000; // don't send a 2nd opener to the same man within the window — the site can emit two "View profile" rows for one visit (mordab b, 2026-11-16), and the 2nd must not retry as a phantom failure
const CHAT_URL = CONFIG.baseUrl + CONFIG.loginPath;
const EVENTS_FILE = path.join(__dirname, CONFIG.stateFiles.events);
const DUMP_FILE = path.join(__dirname, CONFIG.stateFiles.panelDump);
const SENT_FILE = path.join(__dirname, CONFIG.stateFiles.sentOpeners);
const PROFILE_DIR = path.join(__dirname, CONFIG.stateFiles.profileDir);
const LIKE_OPENERS = CONFIG.openers.like;
const VIEW_OPENERS = CONFIG.openers.view;
const NOTIF_TYPES = CONFIG.notificationTypes; // { like, view }

// --- env loading: repo-root alpha.env first, then ~/alpha.env, ./alpha.env, ./.env ---
for (const p of [
  path.join(__dirname, '..', CONFIG.envFile),
  path.join(os.homedir(), 'alpha.env'),
  path.join(__dirname, 'alpha.env'),
  path.join(__dirname, '.env'),
]) {
  if (fs.existsSync(p)) {
    require('dotenv').config({ path: p });
    log('env loaded from ' + p);
    break;
  }
}

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// An evaluate with its own deadline. Puppeteer's protocolTimeout (600s) is
// the only bound on page.evaluate, so a wedged renderer hangs the whole
// login for 10 minutes before FATAL — exactly the 13:01 -> 13:11 and
// 13:11 -> 13:21 crash loop on 2026-11-26. Race it so a stuck evaluate
// fails fast (30s) and the caller can relaunch a fresh browser instead.
// NOTE: after a timeout the underlying CDP call may still be pending, so
// never reuse that page/browser — relaunch (see main() login retry).
function evalWithTimeout(page, fn, ms, label) {
  return Promise.race([
    page.evaluate(fn),
    sleep(ms).then(() => { throw new Error(label + ' timed out after ' + (ms / 1000) + 's'); }),
  ]);
}

function isReddish(rgb) {
  if (!rgb) return false;
  const m = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return false;
  const r = +m[1], g = +m[2], b = +m[3];
  return r > 150 && g < 120 && b < 120;
}

// Safe flirty openers for likes and profile views: flirt only, no erotica, no
// off-platform talk. Used only when DRY_RUN=false. {name} is replaced with
// the man's display name, so every message reads personal. Separate pools
// per notification type so a man who both likes and views never gets the
// same line twice in a row — and per-man tracking (sent-openers.json)
// avoids repeating a template to the same man until the pool is exhausted.
let sentOpeners = {}; // manKey "Name|age" -> [opener indexes already sent]
function loadSentOpeners() {
  try {
    if (fs.existsSync(SENT_FILE)) sentOpeners = JSON.parse(fs.readFileSync(SENT_FILE, 'utf8'));
  } catch { sentOpeners = {}; }
}
function saveSentOpeners() {
  try { fs.writeFileSync(SENT_FILE, JSON.stringify(sentOpeners)); } catch { /* non-fatal */ }
}
// Pick a random opener from the pool for this notification type, avoiding
// templates already sent to this man. Personalises with his name.
function pickOpener(item) {
  const pool = item.msg === NOTIF_TYPES.like ? LIKE_OPENERS : VIEW_OPENERS;
  const manKey = `${item.name}|${item.age}`;
  const used = sentOpeners[manKey] || [];
  let available = pool.map((_, i) => i).filter((i) => !used.includes(i));
  if (available.length === 0) available = pool.map((_, i) => i); // pool exhausted, start over
  const idx = available[Math.floor(Math.random() * available.length)];
  sentOpeners[manKey] = [...used, idx].slice(-CONFIG.sentHistoryMax);
  saveSentOpeners();
  return pool[idx].replace('{name}', item.name);
}

// Read the notifications panel (column 4, clmn_4) ONLY. The chat list lives
// in column 2 and its rows look similar ("Name, age + text"), so a
// body-wide scan matches chat rows instead of notifications.
//
// Real structure (from panel-dump.html, 2026-11-14):
//   panel: [data-testid="notification-block"]
//   item:  [data-testid="notification-<userId>"]  (stable id per notification)
//   name:  [data-testid="notification-user-name"]     "Antonio, 60"
//   text:  [data-testid="notification-content"]       "Liked your profile"
//   time:  [data-testid="notification-date"]          "2:05 pm"
//   photo wrap carries class "online-*" when the man is online.
// A text-pattern fallback covers notification types without that structure
// (e.g. the "Please write him letter" system prompts).
async function readNotifications(page) {
  return page.evaluate(() => {
    const panel = document.querySelector('[data-testid="notification-block"]');
    if (!panel) return { panelFound: false, items: [] };
    const out = [];
    for (const item of panel.querySelectorAll('[data-testid^="notification-"]')) {
      const tid = item.getAttribute('data-testid');
      if (!/^notification-\d+$/.test(tid)) continue;
      const nameEl = item.querySelector('[data-testid="notification-user-name"]');
      const contentEl = item.querySelector('[data-testid="notification-content"]');
      const timeEl = item.querySelector('[data-testid="notification-date"]');
      if (!nameEl || !contentEl) continue;
      const nameAge = (nameEl.innerText || '').trim();
      const m = nameAge.match(/^(.+?),\s*(\d{2,3})$/);
      const msg = (contentEl.innerText || '').trim().replace(/\s+/g, ' ');
      const cs = getComputedStyle(item);
      const photo = item.querySelector('[data-testid="notification-user-photo"]');
      out.push({
        key: tid + '|' + msg,
        notifId: tid.replace('notification-', ''),
        name: m ? m[1].trim() : nameAge,
        age: m ? m[2] : '',
        msg,
        time: timeEl ? (timeEl.innerText || '').trim() : '',
        online: !!(photo && /online/i.test(photo.className || '')),
        cls: String(item.className || '').slice(0, 120),
        border: cs.borderTopColor,
        bg: cs.backgroundColor,
        color: cs.color,
        nameColor: getComputedStyle(nameEl).color,
        contentColor: getComputedStyle(contentEl).color,
      });
    }
    const els = Array.from(panel.querySelectorAll('*'));
    for (const el of els) {
      const _anc = el.closest('[data-testid]');
      if (_anc && /^notification-\d+$/.test(_anc.getAttribute('data-testid'))) continue;
      const t = (el.innerText || '').trim();
      if (!t || t.length > 200) continue;
      const m = t.match(/^(.{1,40}?),\s*(\d{2,3})[\s\n]+([\s\S]{3,120})$/);
      if (!m) continue;
      let dup = false;
      for (const d of el.querySelectorAll('*')) {
        if ((d.innerText || '').trim() === t) { dup = true; break; }
      }
      if (dup) continue;
      const cs = getComputedStyle(el);
      let nameColor = '';
      const first = el.querySelector('*');
      if (first) nameColor = getComputedStyle(first).color;
      out.push({
        key: `${m[1].trim()}|${m[2]}|${m[3].replace(/\s+/g, ' ').trim()}`,
        name: m[1].trim(), age: m[2], msg: m[3].replace(/\s+/g, ' ').trim(), time: '',
        cls: (el.className && el.className.baseVal !== undefined) ? '' : String(el.className || '').slice(0, 120),
        border: cs.borderTopColor,
        bg: cs.backgroundColor,
        color: cs.color,
        nameColor,
      });
    }
    return { panelFound: true, items: out };
  });
}

function classify(item) {
  const red = [item.border, item.bg, item.color, item.nameColor, item.contentColor].some(isReddish);
  return red ? 'RED' : 'plain';
}

// What the watcher replies to (Benson rule, 2026-12-18): liked
// ("Liked your profile") and winked ("Sent a wink") ONLY.
// Profile views ("View profile") are IGNORED permanently — view
// openers fired wrongly (incl. for male models, browser watcher
// cannot tell which model). API watcher already handles likes/winks.
// Blue users ("please write him a letter/message") are IGNORED completely.
// Even if we've interacted with the man before, still send the opener.
function shouldSend(item, kind) {
  // Blue users: "please write him a letter/message" — IGNORE completely.
  if (/please write him/i.test(item.msg)) return false;
  if (item.msg === NOTIF_TYPES.view) return false; // ignore profile views
  return item.msg === NOTIF_TYPES.like || item.msg === NOTIF_TYPES.wink;
}

async function dumpPanel(page) {
  try {
    const html = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll('*'));
      const head = els.find((e) => (e.innerText || '').trim() === 'Notifications' && e.children.length < 3);
      if (!head || !head.parentElement) return '';
      return head.parentElement.outerHTML.slice(0, 200000);
    });
    if (html) {
      fs.writeFileSync(DUMP_FILE, html);
      log('panel DOM dumped to panel-dump.html (' + html.length + ' chars)');
    } else {
      log('WARN: could not find Notifications header for DOM dump');
    }
  } catch (e) {
    log('WARN: panel dump failed:', e.message);
  }
}

async function pageState(page) {
  return evalWithTimeout(page, () => {
    const text = document.body.innerText || '';
    return {
      hasPw: !!document.querySelector('input[type="password"]'),
      hasNotif: text.includes('Notifications'),
      hasNav: /All chats/.test(text),
      challenge: /performing security verification|verify you are human/i.test(text),
      url: location.href,
    };
  }, 30000, 'pageState');
}

async function waitForDashboard(page, secs, label) {
  await sleep(T.dashboardInitialWaitMs); // let the navigation start; the form is still visible at first
  for (let i = 0; i < secs / (T.dashboardPollMs / 1000); i++) {
    const st = await pageState(page);
    if (st.challenge) { log(`${label}: security check present, waiting...`); }
    else if (st.hasNotif && st.hasNav) return true;
    await sleep(T.dashboardPollMs);
  }
  const st = await pageState(page);
  const snippet = await evalWithTimeout(page, () => (document.body.innerText || '').slice(0, 300).replace(/\s+/g, ' '), 30000, 'pageState');
  log(`${label}: timed out (hasPw=${st.hasPw}, hasNotif=${st.hasNotif}, hasNav=${st.hasNav}, url=${st.url}) page: "${snippet}"`);
  return false;
}

async function ensureLoggedIn(page) {
  await page.goto(CHAT_URL, { waitUntil: 'domcontentloaded', timeout: T.navigation });
  // Wait up to 120s for the dashboard, the login form, or the security
  // check to clear. Logged in is only concluded when dashboard markers
  // (Notifications + All chats) are actually visible.
  // Two attempts: if neither the dashboard nor the login form appears, the
  // page may be blank from a stale cached build (alpha.date deploys
  // invalidate the JS bundles the cached HTML references — 2026-11-24).
  // One hard reload fetches fresh HTML, then the check runs once more.
  for (let attempt = 0; attempt < 2; attempt++) {
    for (let i = 0; i < T.loginFormPolls; i++) {
      const st = await pageState(page);
      if (st.challenge) { log('security check present, waiting...'); await sleep(T.dashboardPollMs); continue; }
      if (st.hasNotif && st.hasNav) { log('already logged in, dashboard visible'); return; }
      if (st.hasPw) break;
      await sleep(T.dashboardPollMs);
    }
    const st = await pageState(page);
    if (st.hasPw) break;
    if (attempt === 0) {
      log('no dashboard and no login form — hard-reloading (stale cached build?) and re-checking once...');
      try {
        await page.setCacheEnabled(false);
        await page.reload({ waitUntil: 'domcontentloaded', timeout: T.navigation });
      } catch (e) { log('hard reload warn:', e.message); }
      finally { await page.setCacheEnabled(true); }
    } else {
      throw new Error('timed out: no login form and no dashboard (url=' + st.url + ')');
    }
  }
  const st = await pageState(page);
  if (!st.hasPw) throw new Error('timed out: no login form and no dashboard (url=' + st.url + ')');
  const email = process.env.ALPHA_EMAIL;
  const pass = process.env.ALPHA_PASSWORD;
  if (!email || !pass) {
    throw new Error('login form present but ALPHA_EMAIL/ALPHA_PASSWORD missing from env');
  }
  log('logging in as ' + email.replace(/(.{2}).*(@.*)/, '$1***$2'));
  const emailInput = await page.$('input[type="email"], input[name="email"], input[placeholder*="email" i], input[placeholder*="Email" i]');
  if (!emailInput) throw new Error('email field not found on login page');
  await emailInput.click({ clickCount: 3 });
  await emailInput.type(email, { delay: CONFIG.loginTypingDelayMs });
  const pw = await page.$('input[type="password"]');
  await pw.click({ clickCount: 3 });
  await pw.type(pass, { delay: CONFIG.loginTypingDelayMs });
  const btn = await page.$('button[type="submit"]');
  if (btn) await btn.click();
  else await page.keyboard.press('Enter');
  const ok = await waitForDashboard(page, T.loginWaitSecs, 'after login');
  if (!ok) throw new Error('login failed: dashboard never appeared after submit');
  log('login OK, on /chat');
}

// Open the chat for a notification we reply to (like or profile view) and send a flirty opener.
// Returns true only when the opener text is confirmed in the chat.
// Openers are flirt-only (no erotica, no off-platform talk) per his
// red-men rules. Selectors proven by the automate bots.
async function sendOpener(page, item) {
  if (!item.notifId) { log('send: no notification id for', item.name, ', skipping'); return false; }
  const sel = `[data-testid="notification-${item.notifId}"]`;
  const el = await page.$(sel);
  if (!el) { log(`send: notification ${item.notifId} no longer in panel, skipping`); return false; }
  await el.click();
  let composer = false;
  try {
    await page.waitForSelector('textarea[data-testid="message"]', { visible: true, timeout: T.composer });
    composer = true;
  } catch {
    // Slow network: one retry click, then give up (caller retries next poll).
    const el2 = await page.$(sel);
    if (el2) {
      await el2.click();
      try {
        await page.waitForSelector('textarea[data-testid="message"]', { visible: true, timeout: T.composer });
        composer = true;
      } catch { /* fall through */ }
    }
  }
  if (!composer) {
    log(`send: composer never appeared for ${item.name}`);
    return false;
  }
  await sleep(T.composerSettleMs);
  const opener = pickOpener(item);
  const box = await page.$('textarea[data-testid="message"]');
  await box.click(); // focus, then select-all + delete (triple-click doesn't select in this composer)
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await box.type(opener, { delay: CONFIG.typingDelayMs });
  await sleep(T.afterTypeMs);
  await page.click('div[data-testid="send-btn"]');
  // The message can take a few seconds to appear over the proxy — check up
  // to 3 times (~5.5s) before declaring failure, so a slow render doesn't
  // trigger a retry that sends a duplicate opener.
  let confirmed = false;
  for (let i = 0; i < CONFIG.confirmChecks && !confirmed; i++) {
    await sleep(i === 0 ? T.confirmFirstMs : T.confirmNextMs);
    confirmed = await page.evaluate((text) => (document.body.innerText || '').includes(text), opener);
  }
  if (confirmed) { log(`SENT opener to ${item.name}, ${item.age}: "${opener}"`); return true; }
  log(`send: opener not found in chat after send for ${item.name} — may have failed`);
  return false;
}

async function launchBrowser() {
  const args = [...CONFIG.browser.args];
  if (PROXY) args.push('--proxy-server=' + PROXY);
  const browser = await puppeteer.launch({
    headless: HEADLESS ? 'new' : false,
    executablePath: BROWSER_PATH,
    userDataDir: PROFILE_DIR,
    protocolTimeout: 600000,
    args,
  });
  // A crash leaves the browser orphaned, and the next launch restores its
  // tabs — attaching to a stale tab can wedge every evaluate until the
  // 10-min protocolTimeout (watcher crash loop, 2026-11-26: login never
  // completed, FATAL every 10 min). Always start on one brand-new tab and
  // close the rest, so a restart never inherits a wedged tab.
  const page = await browser.newPage();
  for (const p of (await browser.pages()).filter((p) => p !== page)) {
    await p.close().catch(() => {});
  }
  await page.setViewport(CONFIG.browser.viewport);
  return { browser, page };
}

async function main() {
  log(`starting watcher (DRY_RUN=${DRY_RUN}, POLL_MS=${POLL_MS}, PROXY=${PROXY || 'none'})`);
  let { browser, page } = await launchBrowser();

  // Login can wedge on a stuck evaluate (see evalWithTimeout): retry on a
  // fresh browser instead of dying — a wedged renderer never recovers,
  // and the old failure mode burned 10 min per crash loop. After 3
  // failed attempts the FATAL exit lets PM2 restart cleanly.
  let loggedIn = false;
  for (let attempt = 1; attempt <= 3 && !loggedIn; attempt++) {
    try {
      await ensureLoggedIn(page);
      loggedIn = true;
    } catch (e) {
      log(`login attempt ${attempt}/3 failed:`, e.message);
      if (attempt === 3) throw e;
      await Promise.race([browser.close(), sleep(15000)]).catch(() => {});
      ({ browser, page } = await launchBrowser());
    }
  }
  await dumpPanel(page);

  const known = new Map(); // key -> { firstSeen, kind }
  const sendAttempts = new Map(); // key -> failed send attempts (cap 3)
  const lastSentTo = new Map(); // manKey "Name|age" -> ms timestamp of last successful opener
  // Load already-seen keys so a restart does not re-announce old items.
  if (fs.existsSync(EVENTS_FILE)) {
    for (const line of fs.readFileSync(EVENTS_FILE, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try { const e = JSON.parse(line); known.set(e.key, { firstSeen: e.ts, kind: e.kind }); }
      catch { /* ignore bad lines */ }
    }
    log(`loaded ${known.size} known notification keys from events.jsonl`);
  }
  loadSentOpeners();

  let polls = 0;
  for (;;) {
    polls++;
    try {
      if (polls % CONFIG.reloadEveryPolls === 0) {
        log('refreshing page (periodic reload)');
        await page.reload({ waitUntil: 'domcontentloaded', timeout: T.navigation }).catch((e) => log('reload warn:', e.message));
        await sleep(T.afterReloadMs);
        await ensureLoggedIn(page).catch((e) => log('re-login warn:', e.message));
      }
      const { panelFound, items } = await readNotifications(page);
      if (!panelFound) log('WARN: notifications panel not found on this poll');
      for (const item of items) {
        const kind = classify(item);
        if (!known.has(item.key)) {
          let sent = null; // null = not attempted (plain/dry-run), true/false = send outcome
          if (shouldSend(item, kind) && !DRY_RUN) {
            const manKey = `${item.name}|${item.age}`;
            const lastSent = lastSentTo.get(manKey) || 0;
            if (Date.now() - lastSent < RESEND_WINDOW_MS) {
              // Duplicate notification for a man we just messaged — the site
              // can emit two "View profile" rows for one visit. Skip the
              // send and mark known below so it never retries as a phantom
              // failure (mordab b, 2026-11-16: ...511 sent, ...486 retried).
              log(`send skipped for ${item.name} — opener already sent ${Math.round((Date.now() - lastSent) / 1000)}s ago (duplicate notification)`);
            } else {
              sent = await sendOpener(page, item).catch((e) => { log('send error:', e.message); return false; });
              if (!sent) {
                const n = (sendAttempts.get(item.key) || 0) + 1;
                sendAttempts.set(item.key, n);
                if (n < CONFIG.maxSendAttempts) {
                  log(`send failed for ${item.name} (attempt ${n}/${CONFIG.maxSendAttempts}), will retry next poll`);
                  continue; // don't mark known yet; retry next poll
                }
                log(`send failed for ${item.name} after ${CONFIG.maxSendAttempts} attempts, giving up`);
              } else {
                lastSentTo.set(manKey, Date.now());
              }
              // Back to the panel view so polling resumes.
              await page.goto(CHAT_URL, { waitUntil: 'domcontentloaded', timeout: T.navigation }).catch(() => {});
              await sleep(T.afterReloadMs);
            }
          }
          known.set(item.key, { firstSeen: new Date().toISOString(), kind });
          const rec = { ts: new Date().toISOString(), kind, sent, ...item };
          fs.appendFileSync(EVENTS_FILE, JSON.stringify(rec) + '\n');
          log(`NEW ${kind} notification: ${item.name}, ${item.age} — "${item.msg}"${item.time ? ' (' + item.time + ')' : ''}${item.online ? ' [online]' : ''}${sent === true ? ' [OPENER SENT]' : sent === false ? ' [SEND FAILED]' : ''}`);
          if (shouldSend(item, kind) && DRY_RUN) {
            log(`  DRY-RUN: would send opener to ${item.name} (no action taken)`);
          }
        }
      }
      if (polls % CONFIG.heartbeatEveryPolls === 0) log(`heartbeat: poll #${polls}, ${items.length} notifications in panel, ${known.size} known`);
    } catch (e) {
      log('poll error:', e.message);
    }
    await sleep(POLL_MS);
  }
}

main().catch((e) => { log('FATAL:', e.message); process.exit(1); });
