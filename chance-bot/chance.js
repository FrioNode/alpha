// Chance bot (reimplemented 2026-11-18 per Benson's specs):
// collect all chats -> take LAST 5 -> skip any whose last message is
// younger than 7 minutes -> send each remaining man a message ->
// repeat forever until the shift-stop kills the process.
// Persistence: sent-state.json (per-shift, date-keyed) so a restart
// never re-messages a man already messaged this shift.
// All settings live in ../config.json (shared + chance sections).
import puppeteer from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import dotenv from "dotenv";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import configLib from "../lib/config.cjs";
import timeLib from "../lib/time.cjs";

puppeteer.use(StealthPlugin());

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const config = configLib.loadConfig(__dirname);

// Secrets from ../alpha.env (run.sh sources it; dotenv is the fallback).
dotenv.config({ path: path.join(__dirname, "..", config.envFile) });

const mail = process.env.ALPHA_EMAIL;
const pass = process.env.ALPHA_PASSWORD;
if (!mail || !pass) throw new Error("ALPHA_EMAIL and ALPHA_PASSWORD must be set (source ../alpha.env).");

const BASE_URL = config.baseUrl;
const TIMEOUTS = config.timeouts;
const DELAYS = config.delays;
const TYPING = config.typing;
const WINDOWS = config.windows;
const LOAD_MORE = config.loadMore;
const CHATS_PER_ROUND = config.chatsPerRound;
const MIN_MINUTES_SINCE_LAST_MSG = config.minMinutesSinceLast;
const MAX_RETRIES = config.maxRetries;

// Env overrides (config is the default). PROXY=none (or empty) in alpha.env = direct, no proxy.
const PROXY = configLib.resolveProxy(process.env.PROXY, config.proxy);
console.log(`🌐 Proxy: ${PROXY || 'none (direct)'}`);
const BROWSER_PATH = process.env.BROWSER_PATH || config.browser.path;
const HEADLESS = process.env.HEADLESS !== undefined ? process.env.HEADLESS === "true" : config.browser.headless;

// Proxy: bare host:port in --proxy-server, user/pass via page.authenticate().
let PROXY_HOST = "";
let PROXY_AUTH = null;
if (PROXY) {
    try {
        const u = new URL(PROXY);
        PROXY_HOST = `${u.protocol}//${u.hostname}:${u.port}`;
        if (u.username) PROXY_AUTH = { username: decodeURIComponent(u.username), password: decodeURIComponent(u.password) };
    } catch { PROXY_HOST = PROXY; }
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

// ============ MESSAGES ARRAY ============
import messages from "./messages.js"; // data file; config.messagesFile documents it

// ============ SENT STATE (persistent, per-window, no repeats) ============
// Tracks men already messaged so a restart never sends a second message
// to the same man in the same window. The shift (16:00-00:00 EAT) is split
// into windows from config.windows — each with its own sent list, so the
// list resets at each window boundary. A man can be messaged once per
// window. State lives in sent-state.json next to this script:
// { shiftDate, windows: { "0": [...], "1": [...], "2": [...] } }.
// Windows hold lowercased man names. The date is the EAT calendar date;
// a new date resets all windows, so each shift starts fresh.
const SENT_STATE_FILE = path.join(__dirname, config.sentStateFile);
const WINDOW_KEYS = WINDOWS.map((_, i) => String(i));
function todayEAT() {
    return new Date().toLocaleDateString("en-CA", { timeZone: config.timezone });
}
function eatHour() {
    // Current hour (0-23) in EAT. % 24 guards against locales that return 24 for midnight.
    return parseInt(new Date().toLocaleString("en-US", { timeZone: config.timezone, hour: "numeric", hour12: false }), 10) % 24;
}
function currentWindow() {
    const h = eatHour();
    const idx = WINDOWS.findIndex(w => h >= w.start && h < w.end);
    return idx === -1 ? 0 : idx; // outside all windows — treat as window 0
}
let sentState = { shiftDate: todayEAT(), windows: Object.fromEntries(WINDOW_KEYS.map(k => [k, []])) };
try {
    const raw = fs.readFileSync(SENT_STATE_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    if (parsed.shiftDate === todayEAT()) {
        if (parsed.windows && typeof parsed.windows === "object") {
            sentState.windows = { ...Object.fromEntries(WINDOW_KEYS.map(k => [k, []])), ...parsed.windows };
            for (const k of WINDOW_KEYS) {
                if (!Array.isArray(sentState.windows[k])) sentState.windows[k] = [];
            }
            const total = WINDOW_KEYS.reduce((n, k) => n + sentState.windows[k].length, 0);
            console.log(`📬 Sent state loaded: ${total} men messaged this shift (${sentState.shiftDate}), window ${currentWindow()} (${WINDOWS[currentWindow()].label}): ${sentState.windows[String(currentWindow())].length} men`);
        } else if (Array.isArray(parsed.sentTo)) {
            // Old format (flat sentTo list): migrate into the current window.
            sentState.windows[String(currentWindow())] = parsed.sentTo;
            console.log(`📬 Migrated old sent state: ${parsed.sentTo.length} men into window ${currentWindow()} (${WINDOWS[currentWindow()].label}).`);
        } else {
            console.log("📬 Sent state file has no usable lists, starting fresh.");
        }
    } else {
        console.log(`📬 New shift (${todayEAT()}), sent list reset (was ${parsed.shiftDate}).`);
    }
} catch (_) {
    console.log("📬 No sent state file, starting fresh.");
}
function saveSentState() {
    try {
        fs.writeFileSync(SENT_STATE_FILE, JSON.stringify(sentState));
    } catch (e) {
        console.log(`⚠️ Could not save sent state: ${e.message}`);
    }
}
let lastWindowIdx = currentWindow();
function currentWindowIdx() {
    const w = currentWindow();
    if (w !== lastWindowIdx) {
        console.log(`🔄 New sending window (${WINDOWS[w].label} EAT), sent list reset (was window ${lastWindowIdx}).`);
        lastWindowIdx = w;
    }
    if (!Array.isArray(sentState.windows[String(w)])) {
        sentState.windows[String(w)] = [];
    }
    return w;
}
function manKey(chat) {
    return (chat.manNameClean || chat.manName || "Man").toLowerCase().trim();
}
function hasMessaged(chat) {
    const w = String(currentWindowIdx());
    return (sentState.windows[w] || []).includes(manKey(chat));
}
function recordMessaged(chat) {
    const key = manKey(chat);
    const w = String(currentWindowIdx());
    if (!Array.isArray(sentState.windows[w])) sentState.windows[w] = [];
    if (!sentState.windows[w].includes(key)) {
        sentState.windows[w].push(key);
        saveSentState();
    }
}

// Timestamp parser lives in ../lib/time.cjs (shared with letter-bot).
const { parseLastMessageMinutes } = timeLib;

// Pick the last N chats (bottom of list = least recently touched),
// then drop any whose last message is younger than minMinutes.
function pickEligibleChats(chats, lastN, minMinutes) {
    if (!chats || chats.length === 0) return [];

    const tail = chats.slice(-lastN);
    const eligible = [];

    for (const c of tail) {
        const mins = parseLastMessageMinutes(c.lastMessageTime);
        if (mins < minMinutes) {
            console.log(`⏭️  Skip ${c.womanNameClean || c.woman} → ${c.manNameClean || 'Man'} (last msg ${c.lastMessageTime} ≈ ${Math.round(mins)}m ago)`);
            continue;
        }
        if (hasMessaged(c)) {
            console.log(`⏭️  Skip ${c.womanNameClean || c.woman} → ${c.manNameClean || 'Man'} (already messaged this shift)`);
            continue;
        }
        eligible.push(c);
    }
    return eligible;
}

// ============ UTILITY FUNCTIONS ============
async function humanType(page, selector, text) {
    await page.waitForSelector(selector, { visible: true, timeout: TIMEOUTS.selector });
    // Click the field like a human (mouse move + click) instead of a bare
    // programmatic focus — the site can tell the difference. Verify focus
    // actually landed; if the click missed (layout shift), fall back to
    // page.focus so typing still goes somewhere.
    let focused = false;
    try {
        const el = await page.$(selector);
        const box = el ? await el.boundingBox() : null;
        if (box) {
            const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
            await page.mouse.move(cx, cy, { steps: TYPING.mouseMoveSteps });
            await sleep(rand(TYPING.clickPause.min, TYPING.clickPause.max));
            await page.mouse.click(cx, cy);
            await sleep(TYPING.afterClick);
            focused = await page.evaluate((sel) => {
                const a = document.activeElement;
                return !!a && (a.matches(sel) || a.tagName === 'TEXTAREA' || a.tagName === 'INPUT');
            }, selector);
        }
    } catch (_) { /* fall through to focus */ }
    if (!focused) await page.focus(selector);
    await sleep(rand(TYPING.preTypePause.min, TYPING.preTypePause.max));
    // Type like a person composing: bursts with pauses at word and sentence
    // ends, plus the odd longer thinking pause.
    for (const ch of text) {
        await page.keyboard.type(ch);
        await sleep(rand(TYPING.keystroke.min, TYPING.keystroke.max));
        if (ch === ' ' && Math.random() < TYPING.spacePause.probability) await sleep(rand(TYPING.spacePause.min, TYPING.spacePause.max));
        if ('.!?'.includes(ch)) await sleep(rand(TYPING.sentencePause.min, TYPING.sentencePause.max));
        if (Math.random() < TYPING.thinkPause.probability) await sleep(rand(TYPING.thinkPause.min, TYPING.thinkPause.max));
    }
    await sleep(rand(TYPING.postTypePause.min, TYPING.postTypePause.max));
}
// ============ ZOOM FUNCTION ============
async function setZoom(page, level = config.zoom) {
    await page.evaluate((zoomLevel) => {
        document.body.style.zoom = zoomLevel;
    }, level);
    console.log(`🔍 Zoom set to ${Math.round(level * 100)}%`);
}

// ============ MODULAR FUNCTIONS ============

async function login(page) {
    console.log("🔐 Checking session...");
    try {
        await page.goto(BASE_URL, {
            waitUntil: "networkidle2",
            timeout: TIMEOUTS.navigation
        });
        await sleep(DELAYS.loginAfterGoto);
        const loginForm = await page.$('[data-testid="login-form"]');
        if (!loginForm) {
            console.log("✅ Already logged in");
            return true;
        }
        console.log("🔑 Login required");
        await humanType(page, 'input[data-testid="email"]', mail);
        await sleep(rand(DELAYS.loginBetweenFields.min, DELAYS.loginBetweenFields.max));
        await humanType(page, 'input[data-testid="password"]', pass);
        await sleep(rand(DELAYS.loginBeforeSubmit.min, DELAYS.loginBeforeSubmit.max));
        // Submit up to 3 times: the site sometimes rejects the first attempt
        // with a "Login failed" modal even when the credentials are correct
        // (the captcha re-scores each submit — a retry usually passes). The
        // old code waited a flat 60s staring at the failed modal and never
        // retried.
        for (let attempt = 1; attempt <= 3; attempt++) {
            await page.locator('button[data-testid="submit-btn"]').click();
            const outcome = await page.waitForFunction(() => {
                if (!document.querySelector('[data-testid="login-form"]')) return 'ok';
                if (document.body.innerText.includes('Login failed')) return 'failed';
                return false;
            }, { timeout: 20000, polling: 500 }).then(h => h.jsonValue()).catch(() => 'timeout');
            if (outcome === 'ok') {
                console.log("✅ Login successful!");
                return true;
            }
            console.log(`⚠️ Login attempt ${attempt} ${outcome === 'failed' ? 'rejected by site' : 'timed out'}${attempt < 3 ? ', retrying...' : ''}`);
            if (attempt < 3) {
                await page.evaluate(() => {
                    const gotIt = [...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Got it');
                    if (gotIt) gotIt.click();
                }).catch(() => {});
                await page.waitForFunction(() => !document.body.innerText.includes('Login failed'), { timeout: 5000, polling: 500 }).catch(() => {});
                await sleep(5000);
            }
        }
        console.log("❌ Login failed after 3 attempts");
        return false;
    } catch (error) {
        console.log(`❌ Login failed: ${error.message}`);
        try {
            const diag = await page.evaluate(() => {
                const form = document.querySelector('[data-testid="login-form"]');
                const email = document.querySelector('input[data-testid="email"]');
                const pass = document.querySelector('input[data-testid="password"]');
                const btn = document.querySelector('button[data-testid="submit-btn"]');
                return {
                    url: location.href,
                    formPresent: !!form,
                    emailLen: email ? email.value.length : -1,
                    passLen: pass ? pass.value.length : -1,
                    btnDisabled: btn ? btn.disabled : null,
                    btnVisible: btn ? !!(btn.offsetWidth || btn.offsetHeight) : null,
                    turnstile: !!document.querySelector('.cf-turnstile, iframe[src*="challenges.cloudflare"]'),
                    bodyText: document.body ? document.body.innerText.slice(0, 400) : ''
                };
            });
            console.log('🔍 Login diag: ' + JSON.stringify(diag));
            await page.screenshot({ path: '/tmp/chance-login-fail.png' });
            console.log('🔍 Screenshot saved: /tmp/chance-login-fail.png');
        } catch (d) { console.log('🔍 Diag failed: ' + d.message); }
        return false;
    }
}

async function goToChance(page) {
    console.log("📍 Navigating to Chance...");
    try {
        await page.goto(`${BASE_URL}${config.paths.chance}`, { timeout: TIMEOUTS.navigation });
        await sleep(DELAYS.afterChanceNavigation);
        console.log("✅ Navigated to Chance");
        return true;
    } catch (error) {
        console.log(`❌ Navigation to Chance failed: ${error.message}`);
        return false;
    }
}

async function filterByMessagesAttempt(page) {
    console.log("📧 Filtering by Messages...");
    try {
        await page.waitForSelector('[data-testid="messages-button"]', {
            visible: true,
            timeout: TIMEOUTS.filter
        });
        // Only click if the filter is off — clicking again would toggle it off.
        const wasChecked = await page.$eval('input[name="messages"]', el => el.checked).catch(() => false);
        if (!wasChecked) {
            // The label can sit off-viewport, so page.click() throws
            // "not clickable"; a DOM click works.
            const clicked = await page.$eval('[data-testid="messages-button"]', el => { el.click(); return true; }).catch(() => false);
            if (!clicked) {
                await page.click('[data-testid="messages-button"]');
            }
        }
        // The checkbox toggles instantly but the filtered list reloads async.
        // Await the list itself: cards present.
        await page.waitForFunction(() => {
            return document.querySelectorAll('div.clmn_2_chat_block_item-aYZSKz[data-testid]').length > 0;
        }, { timeout: TIMEOUTS.navigation });
        const isChecked = await page.$eval('input[name="messages"]', el => el.checked).catch(() => false);
        console.log(`✅ Filtered by Messages (checked: ${isChecked})`);
        return true;
    } catch (error) {
        console.log(`❌ Filter failed: ${error.message}`);
        return false;
    }
}

// Wrapper: one hard reload + retry on failure. alpha.date deploys
// invalidate the JS bundles the cached HTML references, so a stale cached
// page renders blank and the filter button never appears (2026-11-24 —
// every round failed until the profile cache was cleared). Bypassing the
// cache fetches fresh HTML and the retry succeeds. The cache stays enabled
// for normal loads; only this recovery reload bypasses it.
async function filterByMessages(page) {
    if (await filterByMessagesAttempt(page)) return true;
    console.log('🔄 Filter failed — hard-reloading (stale cached build?) and retrying once...');
    try {
        await page.setCacheEnabled(false);
        await page.reload({ waitUntil: 'networkidle2', timeout: TIMEOUTS.navigation });
    } catch (e) {
        console.log(`⚠️ Hard reload failed: ${e.message}`);
    } finally {
        await page.setCacheEnabled(true);
    }
    return filterByMessagesAttempt(page);
}

async function loadMoreChats(page, times) {
    const itemSelector = 'div.clmn_2_chat_block_item-aYZSKz[data-testid]';
    let previousCount = await page.$$eval(itemSelector, els => els.length);
    console.log(`Initial chats: ${previousCount}`);
    for (let i = 0; i < times; i++) {
        await page.evaluate(() => {
            const list = document.querySelector('[data-testid="chat-list"]');
            if (list) {
                list.scrollTop = list.scrollHeight;
            }
        });
        await sleep(DELAYS.loadMore.scrollSettle);
        await page.evaluate(() => {
            [...document.querySelectorAll("span")]
                .find(s => s.textContent.trim() === "Load more")
                ?.click();
        });
        await sleep(DELAYS.loadMore.afterClick);
        const currentCount = await page.$$eval(itemSelector, els => els.length);
        const added = currentCount - previousCount;
        console.log(`Load ${i + 1}/${times}: +${added} chats (${currentCount} total)`);
        previousCount = currentCount;
    }
}

async function extractChatLinks(page) {
    console.log("🔗 Extracting chat links...");
    try {
        await sleep(DELAYS.beforeExtract);
        const chats = await page.$$eval(
            'div.clmn_2_chat_block_item-aYZSKz[data-testid]',
            (cards, baseUrl, chatPath) => cards.map(card => {
                const manName = card.querySelector('[data-testid="man-name"]')?.textContent?.trim() ?? "";
                const manPhoto = card.querySelector('[data-testid="man-photo"] img')?.getAttribute('src') ?? "";
                const isManOnline = !!card.querySelector('[data-testid="man-photo"].online-nD6EbO');

                const messagePreview = card.querySelector('[data-testid="content"]')?.textContent?.trim() ?? "";
                const timeEl = card.querySelector('[data-testid="date"] span');
                const lastMessageTime = timeEl?.textContent?.trim() ?? "";

                const womanName = card.querySelector('[data-testid="woman-name"]')?.textContent?.trim() ?? "";
                const womanExternalId = card.querySelector('[data-testid="woman-external_id"]')?.textContent?.trim() ?? "";

                const placeEl = card.querySelector('[data-testid="woman-place"]');
                const womanCountry = placeEl?.querySelector('img')?.getAttribute('alt') ?? "";
                const womanCity = placeEl?.querySelector('span')?.textContent?.trim() ?? "";

                const womanPhoto = card.querySelector('[data-testid="woman-photo"] img')?.getAttribute('src') ?? "";
                const isWomanOnline = !!card.querySelector('[data-testid="woman-photo"].online-nD6EbO');

                const isFavorited = !!card.querySelector('.clmn_2_chat_block_item_profile_photo_fav-ZcO7X1');
                const chatId = card.dataset.testid;
                const isActive = card.classList.contains('in_active-Belx79');

                return {
                    chatId,
                    url: `${baseUrl}${chatPath}/${chatId}`,
                    isActive,
                    manName,
                    manPhoto,
                    isManOnline,
                    messagePreview,
                    lastMessageTime,
                    womanName,
                    womanExternalId,
                    womanPhoto,
                    isWomanOnline,
                    womanCity,
                    womanCountry,
                    isFavorited,
                    womanAge: womanName.includes(',') ? parseInt(womanName.split(',')[1]?.trim()) || 0 : 0,
                    manAge: manName.includes(',') ? parseInt(manName.split(',')[1]?.trim()) || 0 : 0,
                    womanNameClean: womanName.includes(',') ? womanName.split(',')[0].trim() : womanName,
                    manNameClean: manName.includes(',') ? manName.split(',')[0].trim() : manName,
                    id: chatId,
                    woman: womanName,
                    city: womanCity,
                    online: isWomanOnline,
                };
            }),
            BASE_URL, config.paths.chance
        );

        const unique = [...new Map(chats.map(c => [c.chatId, c])).values()];
        console.log(`✅ Collected ${unique.length} unique chats`);
        if (unique.length > 0) {
            console.table(unique.slice(0, config.display.sampleRows).map(c => ({
                'Woman': `${c.womanNameClean}, ${c.womanAge}`,
                'From': c.womanCity,
                'Online': c.isWomanOnline ? '✅' : '❌',
                'Man': `${c.manNameClean}, ${c.manAge}`,
                'Last Msg': c.lastMessageTime
            })));
            const onlineWomen = unique.filter(c => c.isWomanOnline).length;
            const favorited = unique.filter(c => c.isFavorited).length;
            const withMessages = unique.filter(c => c.messagePreview.length > 0).length;
            console.log(`📊 Stats:`);
            console.log(`   - ${onlineWomen} women online`);
            console.log(`   - ${favorited} favorited profiles`);
            console.log(`   - ${withMessages} have message previews`);
            console.log(`   - ${unique.length} total chats`);
        }
        return unique;
    } catch (error) {
        console.log(`❌ Failed to extract chats: ${error.message}`);
        return [];
    }
}

async function sendMessageToChat(page, chat, message, maxRetries = MAX_RETRIES) {
    let attempts = 0;

    while (attempts < maxRetries) {
        try {
            attempts++;
            const displayName = chat.womanNameClean || chat.woman || 'Unknown';
            console.log(`💬 ${displayName} → ${chat.manNameClean || 'Man'} (Attempt ${attempts}/${maxRetries})`);

            await page.goto(chat.url, {
                waitUntil: "networkidle2",
                timeout: TIMEOUTS.navigation
            });

            // Await the composer (no fixed sleep): waitForSelector resolves
            // the moment the chat box appears. If the list rendered but the
            // detail pane didn't open (direct URL loads don't reliably open
            // the conversation), click the chat card in the list the way a
            // human opens it, then await the composer again.
            let composer = await page.waitForSelector('textarea[data-testid="message"]', {
                timeout: TIMEOUTS.waitFor,
                visible: true
            }).catch(() => null);
            if (!composer) {
                const clicked = await page.evaluate((id) => {
                    const card = document.querySelector(`div.clmn_2_chat_block_item-aYZSKz[data-testid="${id}"]`);
                    if (card) { card.click(); return true; }
                    return false;
                }, chat.chatId).catch(() => false);
                if (clicked) {
                    composer = await page.waitForSelector('textarea[data-testid="message"]', {
                        timeout: TIMEOUTS.waitFor,
                        visible: true
                    }).catch(() => null);
                }
            }

            if (!composer) {
                console.log(`⚠️ Not on chat page for ${displayName}`);
                if (attempts < maxRetries) {
                    await sleep(rand(DELAYS.composerRetry.min, DELAYS.composerRetry.max));
                    continue;
                }
                return false;
            }

            await sleep(DELAYS.beforeType);
            await humanType(page, 'textarea[data-testid="message"]', message);
            await sleep(DELAYS.afterType);
            await page.click('div[data-testid="send-btn"]');
            await sleep(DELAYS.afterSend);

            console.log(`✅ ${displayName} → ${chat.manNameClean || 'Man'}: Message sent`);
            return true;

        } catch (error) {
            const errorMessage = error.message || '';

            const isRealNetworkError =
                errorMessage.includes('ERR_CONNECTION_CLOSED') ||
                errorMessage.includes('ERR_CONNECTION_RESET') ||
                errorMessage.includes('ERR_SSL_PROTOCOL_ERROR') ||
                errorMessage.includes('ECONNRESET') ||
                errorMessage.includes('ETIMEDOUT') ||
                (errorMessage.includes('net::ERR_') && !errorMessage.includes('ERR_BLOCKED_BY_CLIENT'));

            if (isRealNetworkError) {
                const displayName = chat.womanNameClean || chat.woman || 'Unknown';
                console.log(`🌐 Network error for ${displayName}: ${errorMessage}`);
                if (attempts < maxRetries) {
                    const backoffTime = Math.min(config.retryBackoff.base * Math.pow(config.retryBackoff.factor, attempts), config.retryBackoff.cap);
                    console.log(`🔄 Retry ${attempts}/${maxRetries} in ${backoffTime/1000}s...`);
                    await sleep(backoffTime);
                    try {
                        await page.reload({ timeout: TIMEOUTS.retryReload });
                        await sleep(DELAYS.afterReload);
                    } catch (reloadError) {
                        console.log(`⚠️ Page reload failed: ${reloadError.message}`);
                    }
                    continue;
                }
            } else {
                if (!errorMessage.includes('304') && !errorMessage.includes('404') && !errorMessage.includes('ERR_BLOCKED_BY_CLIENT')) {
                    const displayName = chat.womanNameClean || chat.woman || 'Unknown';
                    console.log(`❌ Failed to send from ${displayName}: ${errorMessage}`);
                }
                return false;
            }
        }
    }

    const displayName = chat.womanNameClean || chat.woman || 'Unknown';
    console.log(`❌ Failed after ${maxRetries} attempts for ${displayName}`);
    return false;
}

async function sendMessagesToAllChats(page, chats, maxRetries = MAX_RETRIES) {
    if (chats.length === 0) {
        console.log("⚠️ No chats to send messages to");
        return { success: 0, fail: 0 };
    }

    console.log(`\n💬 Sending messages FROM women TO men...`);
    console.log("=".repeat(60));
    console.log("TIME:", new Date().toLocaleString());

    let successCount = 0;
    let failCount = 0;
    let networkErrorCount = 0;
    let consecutiveFailures = 0;

    for (let i = 0; i < chats.length; i++) {
        const chat = chats[i];
        const womanName = chat.womanNameClean || chat.woman?.split(',')[0] || 'Unknown';
        const manName = chat.manNameClean || 'Man';

        // Never message the same man twice in one shift (survives restarts).
        if (hasMessaged(chat)) {
            console.log(`⏭️  Skip ${womanName} → ${manName} (already messaged this shift)`);
            continue;
        }

        console.log(`\n--- ${i + 1}/${chats.length} - ${womanName} → ${manName} ---`);
        console.log(`📍 ${chat.womanCity || 'Unknown city'}`);

        const messageFn = messages[Math.floor(Math.random() * messages.length)];
        const message = messageFn(womanName);

        const sent = await sendMessageToChat(page, chat, message, maxRetries);

        if (sent) {
            successCount++;
            consecutiveFailures = 0;
            recordMessaged(chat);
        } else {
            failCount++;
            consecutiveFailures++;
            networkErrorCount++;
        }

        if (consecutiveFailures >= DELAYS.extendedWait.threshold) {
            console.log(`⚠️ ${consecutiveFailures} consecutive failures detected`);
            console.log(`⏳ Pausing for ${DELAYS.extendedWait.pause / 1000} seconds...`);
            await sleep(DELAYS.extendedWait.pause);

            try {
                console.log("🔄 Attempting page recovery...");
                await page.reload({ timeout: TIMEOUTS.reload });
                await sleep(DELAYS.afterRecovery);
                console.log("✅ Page recovered");
            } catch (reloadError) {
                console.log(`❌ Recovery failed: ${reloadError.message}`);
                console.log("⚠️ Stopping round due to persistent failures");
                break;
            }
        }

        if (i < chats.length - 1) {
            let delay = consecutiveFailures >= DELAYS.extendedWait.threshold ?
                rand(DELAYS.interMessageExtended.min, DELAYS.interMessageExtended.max) :
                rand(DELAYS.interMessage.min, DELAYS.interMessage.max);

            if (consecutiveFailures >= DELAYS.extendedWait.threshold) {
                console.log(`⚠️ Extended wait: ${delay/1000}s`);
            }
            console.log(`⏳ Waiting ${delay/1000}s before next...`);
            await sleep(delay);
        }
    }

    console.log("\n📊 Sending Summary:");
    console.log(`✅ Successful: ${successCount} women sent messages`);
    console.log(`❌ Failed: ${failCount}`);
    console.log(`🌐 Network errors: ${networkErrorCount}`);
    console.log(`📊 Total: ${successCount + failCount}`);
    return { success: successCount, fail: failCount };
}

// ============ MAIN EXECUTION ============
(async () => {
    const browser = await puppeteer.launch({
        executablePath: BROWSER_PATH,
        headless: HEADLESS,
        userDataDir: path.join(__dirname, config.profileDir),
        defaultViewport: null,
        args: [
            ...config.browser.args,
            ...(PROXY_HOST ? [`--proxy-server=${PROXY_HOST}`] : [])
        ]
    });

    // A crash leaves the browser orphaned, and the next launch restores its
    // tabs — attaching to a stale tab can wedge every evaluate until the
    // 10-min protocolTimeout (watcher crash loop, 2026-11-26). Always start
    // on one brand-new tab and close the rest, so a restart never inherits
    // a wedged tab. Always exactly one tab.
    const page = await browser.newPage();
    const staleTabs = (await browser.pages()).filter((p) => p !== page);
    for (const p of staleTabs) await p.close().catch(() => {});
    if (PROXY_AUTH) await page.authenticate(PROXY_AUTH);
    if (staleTabs.length > 0) console.log(`📑 Closed ${staleTabs.length} stale tab(s), using one fresh tab.`);

    // ============ SILENT NETWORK MONITORING (only logs real errors) ============
    page.on('requestfailed', request => {
        const failure = request.failure();
        if (failure && failure.errorText) {
            if (!failure.errorText.includes('ERR_BLOCKED_BY_CLIENT') &&
                !failure.errorText.includes('ERR_ABORTED')) {
                console.log(`🌐 Request failed: ${failure.errorText}`);
            }
        }
    });

    console.log("🚀 STARTING ALPHA.DATE BOT (loop: last-5, 7-min rule)");
    console.log("=".repeat(60));
    console.log(`Settings: loadMore=${LOAD_MORE}, chatsPerRound=${CHATS_PER_ROUND}, minMinutesSinceLast=${MIN_MINUTES_SINCE_LAST_MSG}`);

    async function main() {
        const loggedIn = await login(page);
        if (!loggedIn) {
            console.log("❌ Login failed, stopping...");
            return;
        }

        // NOTE: toggleOffline intentionally NOT called.
        // Default page state = online only (matches the original).

        let round = 0;
        while (true) {
            round++;
            console.log(`\n${"█".repeat(60)}`);
            console.log(`🔄 ROUND ${round} — ${new Date().toLocaleString()}`);
            console.log(`${"█".repeat(60)}`);

            const inChance = await goToChance(page);
            if (!inChance) {
                console.log(`⚠️ Could not reach Chance, retrying in ${DELAYS.retryChance / 1000}s...`);
                await sleep(DELAYS.retryChance);
                continue;
            }

            const filtered = await filterByMessages(page);
            if (!filtered) {
                console.log("⚠️ Filter failed, skipping round — collecting now would queue ineligible chats...");
                await sleep(DELAYS.retryFilter);
                continue;
            }

            await loadMoreChats(page, LOAD_MORE);

            const chats = await extractChatLinks(page);
            if (chats.length === 0) {
                console.log(`⚠️ No chats found. Waiting ${DELAYS.noChats / 1000}s and retrying...`);
                await sleep(DELAYS.noChats);
                continue;
            }

            const eligible = pickEligibleChats(chats, CHATS_PER_ROUND, MIN_MINUTES_SINCE_LAST_MSG);

            if (eligible.length === 0) {
                console.log(`⚠️ No eligible chats (last ${CHATS_PER_ROUND} all too recent or already messaged). Waiting ${DELAYS.noEligible / 1000}s...`);
                await sleep(DELAYS.noEligible);
                continue;
            }

            console.log(`\n🎯 Sending to ${eligible.length} chat(s) from bottom of list:`);
            eligible.forEach((c, i) => {
                console.log(`   ${i + 1}. ${c.womanNameClean} → ${c.manNameClean} (last: ${c.lastMessageTime || 'n/a'})`);
            });

            await sendMessagesToAllChats(page, eligible, MAX_RETRIES);

            const pause = rand(DELAYS.roundPause.min, DELAYS.roundPause.max);
            console.log(`\n⏸️  Round ${round} complete. Next round in ${pause / 1000}s...`);
            await sleep(pause);
        }
    }

    await main();

    if (HEADLESS) {
        console.log("Browser is headless, manual inspection not possible");
    } else {
        console.log("\n⏸️  Browser open for inspection. Press Ctrl+C to exit.");
    }

    await new Promise(() => {});
})();
