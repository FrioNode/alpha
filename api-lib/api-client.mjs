// api-client.mjs — alpha.date REST API client.
// WHY CURL: Cloudflare blocks plain Node.js fetch (TLS fingerprint) with a
// 403 "Just a moment..." page, even with a valid JWT + cf_clearance cookie.
// System curl uses a TLS stack Cloudflare accepts (verified 2026-12-09:
// curl -> HTTP 200 on chatListByUserID with the same token+cookie that
// Node fetch got 403 on). So every API call goes through curl.
// Credentials (JWT + cf_clearance) live in api-creds.json next to the bots
// (written by auth-refresh.mjs). Never print them.
import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CREDS_FILE = path.join(__dirname, "..", "api-creds.json");
const BASE = "https://alpha.date/api";

let creds = null;
export function loadCreds() {
  if (creds) return creds;
  const raw = fs.readFileSync(CREDS_FILE, "utf8");
  creds = JSON.parse(raw);
  if (!creds.token || !creds.cf_clearance) throw new Error("api-creds.json missing token or cf_clearance");
  return creds;
}

function curl(args) {
  // CURL_BIN env overrides the curl binary (Azure uses /opt/curl-8.14/bin/curl;
  // system curl there is 8.5.0/OpenSSL 3.0.13, whose TLS fingerprint Cloudflare blocks).
  const bin = process.env.CURL_BIN || "curl";
  return new Promise((resolve, reject) => {
    // windowsHide: no black console window per API call on Windows.
    execFile(bin, args, { maxBuffer: 10 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) return reject(new Error("curl failed: " + (stderr || err.message)));
      resolve(stdout);
    });
  });
}

// method: GET|POST. path: e.g. "/chatList/chatListByUserID" (no leading /api).
// body: JS object (JSON-encoded) or null for GET.
// Returns parsed JSON. Throws on non-2xx or non-JSON.
export async function apiCall(method, path, body = null) {
  const c = loadCreds();
  const url = BASE + path;
  const args = ["-s", "-X", method, url,
    "-H", "Authorization: Bearer " + c.token,
    "-H", "Content-Type: application/json",
    "-H", "Accept: application/json, text/plain, */*",
    "-H", "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
    "-H", "Referer: https://alpha.date/chat",
    "-H", "Cookie: cf_clearance=" + c.cf_clearance,
    "-w", "\n%{http_code}",
  ];
  // Proxy support: set PROXY env (e.g. socks5://127.0.0.1:1080) to route via a
  // residential exit. Empty / "none" / "direct" = direct (nagato default).
  const proxy = process.env.PROXY;
  if (proxy && proxy !== "none" && proxy !== "direct") args.push("--proxy", proxy);
  if (body !== null) args.push("-d", JSON.stringify(body));
  const out = await curl(args);
  const lastNl = out.lastIndexOf("\n");
  const httpCode = parseInt(out.slice(lastNl + 1).trim(), 10);
  const text = out.slice(0, lastNl);
  if (httpCode === 403 && text.includes("Just a moment")) {
    throw new Error("Cloudflare challenge (403) — cf_clearance expired or rejected; refresh credentials with auth-refresh.mjs");
  }
  if (httpCode < 200 || httpCode >= 300) {
    throw new Error(`API ${method} ${path} -> HTTP ${httpCode}: ${text.slice(0, 300)}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`API ${method} ${path} -> non-JSON response: ${text.slice(0, 300)}`);
  }
}

// Convenience wrappers.
export const apiGet = (path) => apiCall("GET", path, null);
export const apiPost = (path, body) => apiCall("POST", path, body);

// Check the JWT expiry (seconds since epoch in the payload). Returns true if
// the token is expired or expires within `marginSec`.
export function tokenExpiringSoon(marginSec = 600) {
  try {
    const c = loadCreds();
    const payload = JSON.parse(Buffer.from(c.token.split(".")[1], "base64").toString("utf8"));
    return Date.now() / 1000 > payload.exp - marginSec;
  } catch {
    return true;
  }
}
