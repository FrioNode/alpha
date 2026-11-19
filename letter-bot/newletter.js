import puppeteer from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import dotenv from "dotenv";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Config: shared ../config.json + local config.json, deep-merged (local wins).
function deepMerge(base, over) {
    const out = { ...base };
    for (const [k, v] of Object.entries(over)) {
        const bothObjects = v && typeof v === "object" && !Array.isArray(v)
            && out[k] && typeof out[k] === "object" && !Array.isArray(out[k]);
        out[k] = bothObjects ? deepMerge(out[k], v) : v;
    }
    return out;
}
function loadConfig() {
    const shared = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "config.json"), "utf-8"));
    const service = JSON.parse(fs.readFileSync(path.join(__dirname, "config.json"), "utf-8"));
    return deepMerge(shared, service);
}
const config = loadConfig();

// Secrets from alpha.env (run.sh sources it too); never in config files.
dotenv.config({ path: path.join(__dirname, "..", config.envFile) });

const EMAIL = process.env.ALPHA_EMAIL;
const PASSWORD = process.env.ALPHA_PASSWORD;
if (!EMAIL || !PASSWORD) {
    throw new Error("ALPHA_EMAIL and ALPHA_PASSWORD must be set — source alpha.env first.");
}

// Env vars override config.
const PROXY = process.env.PROXY || config.proxy;
const BROWSER_PATH = process.env.BROWSER_PATH || config.browser.path;
const HEADLESS = process.env.HEADLESS !== undefined
    ? process.env.HEADLESS === "true"
    : config.browser.headless;

puppeteer.use(StealthPlugin());

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const randRange = (r) => rand(r.min, r.max);

// ============ MESSAGES ARRAY ============
import messages from "./collect.js"; // data file; see letterFile in config.json

// ============ LETTER QUEUE (persistent, no repeats) ============
// Letters sent in order from a persistent queue (index 0..N-1, then wrap).
// State lives in queue-state.json next to this script: { nextIndex, sentTo }.
// sentTo maps "ManName|Age" -> [letter indices already sent to him].
// A man never gets the same letter twice; his list resets once exhausted.
const QUEUE_STATE_FILE = path.join(__dirname, config.queueStateFile);
let queueState = { nextIndex: 0, sentTo: {} };
try {
    const raw = fs.readFileSync(QUEUE_STATE_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    if (typeof parsed.nextIndex === "number" && parsed.sentTo && typeof parsed.sentTo === "object") {
        queueState = parsed;
        console.log(`📬 Queue state loaded: nextIndex=${queueState.nextIndex}, men tracked=${Object.keys(queueState.sentTo).length}`);
    }
} catch (_) {
    console.log("📬 No queue state file, starting fresh (index 0).");
}
function saveQueueState() {
    try {
        fs.writeFileSync(QUEUE_STATE_FILE, JSON.stringify(queueState));
    } catch (e) {
        console.log(`⚠️ Could not save queue state: ${e.message}`);
    }
}
function manKey(chat) {
    const name = chat.manNameClean || "Man";
    const age = (chat.manAge !== undefined && chat.manAge !== null) ? String(chat.manAge) : "?";
    return `${name}|${age}`;
}
function pickLetterIndex(chat) {
    const key = manKey(chat);
    let sent = queueState.sentTo[key];
    if (!Array.isArray(sent)) { sent = []; queueState.sentTo[key] = sent; }
    const total = messages.length;
    if (sent.length >= total) {
        queueState.sentTo[key] = [];
        sent = queueState.sentTo[key];
        console.log(`🔁 ${key} has all ${total} letters, resetting his list.`);
    }
    const sentSet = new Set(sent);
    let idx = queueState.nextIndex % total;
    for (let t = 0; t < total; t++) {
        const cand = (queueState.nextIndex + t) % total;
        if (!sentSet.has(cand)) { idx = cand; break; }
    }
    return idx;
}
function recordLetterSent(chat, letterIndex) {
    const key = manKey(chat);
    if (!Array.isArray(queueState.sentTo[key])) queueState.sentTo[key] = [];
    if (!queueState.sentTo[key].includes(letterIndex)) queueState.sentTo[key].push(letterIndex);
    queueState.nextIndex = (letterIndex + 1) % messages.length;
    saveQueueState();
}

// ============ UTILITY FUNCTIONS ============
async function humanType(page, selector, text) {
    await page.waitForSelector(selector, { visible: true, timeout: config.timeouts.selector });
    // Mouse click like a human; verify focus landed, else fall back to page.focus.
    let focused = false;
    try {
        const el = await page.$(selector);
        const box = el ? await el.boundingBox() : null;
        if (box) {
            const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
            await page.mouse.move(cx, cy, { steps: config.typing.mouseMoveSteps });
            await sleep(randRange(config.typing.clickPause));
            await page.mouse.click(cx, cy);
            await sleep(config.delays.afterClick);
            focused = await page.evaluate((sel) => {
                const a = document.activeElement;
                return !!a && (a.matches(sel) || a.tagName === 'TEXTAREA' || a.tagName === 'INPUT');
            }, selector);
        }
    } catch (_) { /* fall through to focus */ }
    if (!focused) await page.focus(selector);
    await sleep(randRange(config.typing.settle));
    // Bursts with pauses at word/sentence ends + occasional thinking pause.
    for (const ch of text) {
        await page.keyboard.type(ch);
        await sleep(randRange(config.typing.keystroke));
        if (ch === ' ' && Math.random() < config.typing.wordPauseChance) await sleep(randRange(config.typing.wordPause));
        if ('.!?'.includes(ch)) await sleep(randRange(config.typing.sentencePause));
        if (Math.random() < config.typing.thinkingPauseChance) await sleep(randRange(config.typing.thinkingPause));
    }
    await sleep(randRange(config.typing.settle));
}

async function setZoom(page, level = config.zoomLevel) {
    await page.evaluate((zoomLevel) => {
        document.body.style.zoom = zoomLevel;
    }, level);
    console.log(`🔍 Zoom set to ${Math.round(level * 100)}%`);
}

// ============ TIMESTAMP PARSER ============
// Returns approx minutes since last message. Infinity if unparseable.
function parseLastMessageMinutes(timeStr) {
    if (!timeStr) return Infinity;
    const s = String(timeStr).toLowerCase().trim();
    if (!s) return Infinity;

    if (s.includes("just now") || s === "now" || s === "a moment ago") return 0;

    let m = s.match(/(\d+)\s*m(in|inute|inutes)?\b/);
    if (m) return parseInt(m[1], 10);

    m = s.match(/(\d+)\s*h(our|ours|r|rs)?\b/);
    if (m) return parseInt(m[1], 10) * 60;

    m = s.match(/(\d+)\s*d(ay|ays)?\b/);
    if (m) return parseInt(m[1], 10) * 1440;

    if (s.includes("yesterday")) return 1440;

    m = s.match(/^(\d{1,2}):(\d{2})/);
    if (m) {
        const now = new Date();
        const then = new Date();
        then.setHours(parseInt(m[1], 10), parseInt(m[2], 10), 0, 0);
        let diff = (now - then) / 60000;
        if (diff < 0) diff += 1440;
        return diff;
    }

    return Infinity;
}

// ============ MODULAR FUNCTIONS ============
async function login(page) {
    console.log("🔐 Checking session...");
    try {
        await page.goto(config.baseUrl, {
            waitUntil: "networkidle2",
            timeout: config.timeouts.navigation
        });
        await sleep(config.delays.afterLoginPageLoad);
        const loginForm = await page.$('[data-testid="login-form"]');
        if (!loginForm) {
            console.log("✅ Already logged in");
            return true;
        }
        console.log("🔑 Login required");
        await humanType(page, 'input[data-testid="email"]', EMAIL);
        await sleep(randRange(config.delays.afterEmail));
        await humanType(page, 'input[data-testid="password"]', PASSWORD);
        await sleep(randRange(config.delays.afterPassword));
        await page.locator('button[data-testid="submit-btn"]').click();
        await page.waitForFunction(() => {
            return !document.querySelector('[data-testid="login-form"]');
        }, { timeout: config.timeouts.loginWait });
        console.log("✅ Login successful!");
        return true;
    } catch (error) {
        console.log(`❌ Login failed: ${error.message}`);
        return false;
    }
}

async function goToChance(page) {
    console.log("📍 Navigating to Chance...");
    try {
        await page.goto(config.baseUrl + config.paths.chance, { timeout: config.timeouts.navigation });
        await sleep(config.delays.afterChanceNav);
        console.log("✅ Navigated to Chance");
        return true;
    } catch (error) {
        console.log(`❌ Navigation to Chance failed: ${error.message}`);
        return false;
    }
}

async function filterByLetters(page) {
    console.log("📧 Filtering by Letters...");
    try {
        await page.waitForSelector('[data-testid="letters-button"]', { visible: true, timeout: config.timeouts.filterButton });
        // Only click if the filter is off — clicking again would toggle it off.
        const wasChecked = await page.$eval('input[name="letters"]', el => el.checked).catch(() => false);
        if (!wasChecked) {
            // The label sits off-viewport (x<0), so page.click() throws "not clickable"; DOM click works.
            await page.$eval('[data-testid="letters-button"]', el => el.click());
        }
        // The checkbox toggles instantly but the filtered list reloads async
        // (live scrape 2026-11-16: the list sat EMPTY for ~28s after the
        // click on a slow connection). Await the list itself: cards present
        // AND carrying the letter icon (envelope svg).
        await page.waitForFunction(() => {
            const cards = document.querySelectorAll('div.clmn_2_chat_block_item-aYZSKz[data-testid]');
            if (cards.length === 0) return false;
            return !!cards[0].querySelector('svg[viewBox="0 0 10 9"]');
        }, { timeout: config.timeouts.filterWait });
        const isChecked = await page.$eval('input[name="letters"]', el => el.checked).catch(() => false);
        const count = await page.$$eval('div.clmn_2_chat_block_item-aYZSKz[data-testid]', els => els.length);
        console.log(`✅ Filtered by Letters (checked: ${isChecked}, ${count} chats)`);
        return isChecked && count > 0;
    } catch (error) {
        console.log(`❌ Filter failed: ${error.message}`);
        return false;
    }
}

async function loadMoreChats(page, times) {
    const itemSelector = 'div.clmn_2_chat_block_item-aYZSKz[data-testid]';
    let previousCount = await page.$$eval(itemSelector, els => els.length);
    console.log(`Initial chats: ${previousCount}`);

    for (let i = 0; i < times; i++) {
        await page.evaluate(() => {
            const list = document.querySelector('[data-testid="chat-list"]');
            if (list) list.scrollTop = list.scrollHeight;
        });
        await sleep(config.delays.afterScroll);

        const clicked = await page.evaluate(() => {
            const btn = [...document.querySelectorAll("span")]
                .find(s => s.textContent.trim() === "Load more");
            if (btn) { btn.click(); return true; }
            return false;
        });

        if (!clicked) {
            console.log(`🛑 No "Load more" button — stopping load at ${previousCount} chats`);
            break;
        }

        await sleep(config.delays.afterLoadMore);
        const currentCount = await page.$$eval(itemSelector, els => els.length);
        const added = currentCount - previousCount;
        console.log(`Load ${i + 1}/${times}: +${added} chats (${currentCount} total)`);

        if (added === 0) {
            console.log("🛑 No new chats added — stopping load");
            break;
        }
        previousCount = currentCount;
    }
}

async function extractChatLinks(page) {
    console.log("🔗 Extracting chat links...");
    try {
        await sleep(config.delays.beforeExtract);
        const chats = await page.$$eval(
            'div.clmn_2_chat_block_item-aYZSKz[data-testid]',
            (cards, letterBase) => cards.map(card => {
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
                const hasLetterIcon = !!card.querySelector('svg[viewBox="0 0 10 9"]');
                const chatId = card.dataset.testid;
                const isActive = card.classList.contains('in_active-Belx79');

                return {
                    chatId,
                    url: `${letterBase}/${chatId}`,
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
                    hasLetterIcon,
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
            config.baseUrl + config.paths.letter
        );

        const unique = [...new Map(chats.map(c => [c.chatId, c])).values()];
        // Keep only cards carrying the letter icon (envelope svg) — the
        // per-card proof of a letter threshold. The filter can lag or the
        // list can go stale; the icon never lies.
        const withLetters = unique.filter(c => c.hasLetterIcon);
        const dropped = unique.length - withLetters.length;
        if (dropped > 0) console.log(`⏭️ Dropped ${dropped} chats without the letter icon`);
        console.log(`✅ Collected ${withLetters.length} unique chats`);
        if (withLetters.length > 0) {
            console.table(withLetters.slice(0, config.logPreviewRows).map(c => ({
                'Woman': `${c.womanNameClean}, ${c.womanAge}`,
                'From': c.womanCity,
                'Online': c.isWomanOnline ? '✅' : '❌',
                'Man': `${c.manNameClean}, ${c.manAge}`,
                'Last': c.lastMessageTime || 'n/a',
            })));
            const onlineWomen = withLetters.filter(c => c.isWomanOnline).length;
            const favorited = withLetters.filter(c => c.isFavorited).length;
            const withMessages = withLetters.filter(c => c.messagePreview.length > 0).length;
            console.log(`📊 Stats:`);
            console.log(`   - ${onlineWomen} women online`);
            console.log(`   - ${favorited} favorited profiles`);
            console.log(`   - ${withMessages} have message previews`);
            console.log(`   - ${withLetters.length} total chats`);
        }
        return withLetters;
    } catch (error) {
        console.log(`❌ Failed to extract chats: ${error.message}`);
        return [];
    }
}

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
        eligible.push(c);
    }
    return eligible;
}

async function sendLetterToChat(page, chat, letterText, maxRetries = config.maxRetries) {
    let attempts = 0;
    while (attempts < maxRetries) {
        try {
            attempts++;
            const displayName = chat.womanNameClean || chat.woman || 'Unknown';
            console.log(`💬 ${displayName} → ${chat.manNameClean || 'Man'} (Attempt ${attempts}/${maxRetries})`);

            await page.goto(chat.url, { waitUntil: "networkidle2", timeout: config.timeouts.navigation });
            await sleep(config.delays.afterChatNav);

            const isChatPage = await page.evaluate(() => {
                return !!document.querySelector('textarea[data-testid="message"]');
            });
            await sleep(config.delays.afterChatCheck);
            if (!isChatPage) {
                console.log(`⚠️ Not on chat page for ${displayName}`);
                if (attempts < maxRetries) {
                    await sleep(randRange(config.delays.notOnChatPageRetry));
                    continue;
                }
                return false;
            }

            await page.waitForSelector('textarea[data-testid="message"]', {
                timeout: config.timeouts.selector,
                visible: true
            });

            // Letters eligibility: the site's letters filter does NOT exclude
            // chats with 0 letters left. The count only exists in the detail
            // view: <span data-testid="letters-limit">N letters left</span>.
            // Skip the chat when it reads 0. Only positive evidence of 0
            // skips — a missing indicator sends as normal.
            const limitEl = await page.waitForSelector('span[data-testid="letters-limit"]', { timeout: config.timeouts.lettersLimit }).catch(() => null);
            if (limitEl) {
                const lettersLeft = await page.evaluate((el) => {
                    const m = (el.textContent || '').match(/(\d+)/);
                    return m ? parseInt(m[1], 10) : null;
                }, limitEl).catch(() => null);
                if (lettersLeft === 0) {
                    console.log(`⏭️ Skip ${displayName} → ${chat.manNameClean || 'Man'} (0 letters left)`);
                    return 'skipped';
                }
            }

            await humanType(page, 'textarea[data-testid="message"]', letterText);
            await sleep(config.delays.beforeSendClick);
            await page.click('div[data-testid="send-btn"]');
            await sleep(config.delays.afterSendClick);

            console.log(`✅ ${displayName} → ${chat.manNameClean || 'Man'}: Letter sent`);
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
                    const backoff = config.delays.retryBackoff;
                    const backoffTime = Math.min(backoff.base * Math.pow(backoff.factor, attempts), backoff.max);
                    console.log(`🔄 Retry ${attempts}/${maxRetries} in ${backoffTime / 1000}s...`);
                    await sleep(backoffTime);
                    try {
                        await page.reload({ timeout: config.timeouts.reload });
                        await sleep(config.delays.afterReload);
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

async function sendLettersToAllChats(page, chats, maxRetries = config.maxRetries) {
    if (chats.length === 0) {
        console.log("⚠️ No chats to send letters to");
        return { successCount: 0, failCount: 0 };
    }

    console.log(`\n💬 Sending letters FROM women TO men...`);
    console.log("=".repeat(60));
    console.log("TIME:", new Date().toLocaleString());

    let successCount = 0;
    let failCount = 0;
    let skipCount = 0;
    let networkErrorCount = 0;
    let consecutiveFailures = 0;

    for (let i = 0; i < chats.length; i++) {
        const chat = chats[i];
        const womanName = chat.womanNameClean || chat.woman?.split(',')[0] || 'Unknown';
        const manName = chat.manNameClean || 'Man';

        console.log(`\n--- ${i + 1}/${chats.length} - ${womanName} → ${manName} ---`);
        console.log(`📍 ${chat.womanCity || 'Unknown city'}`);

        const letterIndex = pickLetterIndex(chat);
        const messageFn = messages[letterIndex];
        const message = messageFn(womanName);
        console.log(`📝 Letter #${letterIndex + 1}/${messages.length}`);

        const sent = await sendLetterToChat(page, chat, message, maxRetries);

        if (sent === 'skipped') {
            skipCount++;
            consecutiveFailures = 0;
        } else if (sent) {
            successCount++;
            consecutiveFailures = 0;
            recordLetterSent(chat, letterIndex);
        } else {
            failCount++;
            consecutiveFailures++;
            networkErrorCount++;
        }

        if (consecutiveFailures >= config.failureThreshold) {
            console.log(`⚠️ ${consecutiveFailures} consecutive failures detected`);
            console.log(`⏳ Pausing for ${config.delays.failurePause / 1000} seconds...`);
            await sleep(config.delays.failurePause);

            try {
                console.log("🔄 Attempting page recovery...");
                await page.reload({ timeout: config.timeouts.reload });
                await sleep(config.delays.afterRecoveryReload);
                console.log("✅ Page recovered");
            } catch (reloadError) {
                console.log(`❌ Recovery failed: ${reloadError.message}`);
                console.log("⚠️ Stopping due to persistent failures");
                break;
            }
        }

        if (i < chats.length - 1) {
            let delay = consecutiveFailures >= config.failureThreshold ?
                randRange(config.delays.betweenLettersExtended) :
                randRange(config.delays.betweenLetters);

            if (consecutiveFailures >= config.failureThreshold) {
                console.log(`⚠️ Extended wait: ${delay / 1000}s`);
            }
            console.log(`⏳ Waiting ${delay / 1000}s before next...`);
            await sleep(delay);
        }
    }

    console.log("\n📊 Sending Summary:");
    console.log(`✅ Successful: ${successCount} women sent letters`);
    console.log(`❌ Failed: ${failCount}`);
    console.log(`⏭️ Skipped (0 letters left): ${skipCount}`);
    console.log(`🌐 Network errors: ${networkErrorCount}`);
    console.log(`📊 Total: ${successCount + failCount + skipCount}`);

    return { successCount, failCount, skipCount };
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
            "--proxy-server=" + PROXY
        ]
    });

    // Reuse the first tab and close any stale ones from earlier launches,
    // so tabs never pile up. Always exactly one tab.
    const pages = await browser.pages();
    for (const p of pages.slice(1)) await p.close().catch(() => {});
    const page = pages[0] || await browser.newPage();
    if (pages.length > 1) console.log(`📑 Closed ${pages.length - 1} stale tab(s), reusing one tab.`);

    page.on('requestfailed', request => {
        const failure = request.failure();
        if (failure && failure.errorText) {
            if (!failure.errorText.includes('ERR_BLOCKED_BY_CLIENT') &&
                !failure.errorText.includes('ERR_ABORTED')) {
                console.log(`🌐 Request failed: ${failure.errorText}`);
            }
        }
    });

    console.log("🚀 STARTING ALPHA.DATE LETTERS BOT (online-only, last-N rotation)");
    console.log("=".repeat(60));
    console.log(`Settings: loadMore=${config.loadMore}, chatsPerRound=${config.chatsPerRound}, minMinutesSinceLast=${config.minMinutesSinceLast}`);
    console.log(`📬 Letters loaded: ${messages.length} (queue mode, nextIndex=${queueState.nextIndex})`);

    async function main() {
        const loggedIn = await login(page);
        if (!loggedIn) {
            console.log("❌ Login failed, stopping...");
            return;
        }

        let round = 0;
        while (true) {
            round++;
            console.log(`\n${"█".repeat(60)}`);
            console.log(`🔄 ROUND ${round} — ${new Date().toLocaleString()}`);
            console.log(`${"█".repeat(60)}`);

            const inChance = await goToChance(page);
            if (!inChance) {
                console.log(`⚠️ Could not reach Chance, retrying in ${config.delays.chanceRetry / 1000}s...`);
                await sleep(config.delays.chanceRetry);
                continue;
            }

            // NOTE: toggleOffline intentionally NOT called.
            // Default page state = online only.

            const filtered = await filterByLetters(page);
            if (!filtered) {
                console.log("⚠️ Filter failed, skipping round — collecting now would queue ineligible chats...");
                await sleep(config.delays.filterRetry);
                continue;
            }

            await loadMoreChats(page, config.loadMore);

            const chats = await extractChatLinks(page);
            if (chats.length === 0) {
                console.log(`⚠️ No chats found. Waiting ${config.delays.noChatsRetry / 1000}s and retrying...`);
                await sleep(config.delays.noChatsRetry);
                continue;
            }

            const eligible = pickEligibleChats(chats, config.chatsPerRound, config.minMinutesSinceLast);

            if (eligible.length === 0) {
                console.log(`⚠️ No eligible chats (last ${config.chatsPerRound} all too recent). Waiting ${config.delays.noEligibleRetry / 1000}s...`);
                await sleep(config.delays.noEligibleRetry);
                continue;
            }

            console.log(`\n🎯 Sending to ${eligible.length} chat(s) from bottom of list:`);
            eligible.forEach((c, i) => {
                console.log(`   ${i + 1}. ${c.womanNameClean} → ${c.manNameClean} (last: ${c.lastMessageTime || 'n/a'})`);
            });

            await sendLettersToAllChats(page, eligible, config.maxRetries);

            const pause = randRange(config.delays.betweenRounds);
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
