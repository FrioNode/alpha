// ecosystem.config.cjs — PM2 definitions for a fresh machine (any OS).
// First time:  pnpm run setup
// After that:  pnpm run bots / pnpm run stop / pm2 list
// alpha2 copy uses names with a 2 suffix (api-letter2, watcher2, ...).
const path = require("path");
const root = __dirname;
// windowsHide: no black console windows popping up on Windows.
// Watcher browser runs headless on Windows (hidden screen); on Linux it
// stays headed under Xvfb as before.
const app = (name, script) => ({
  name, script: path.join(root, script), cwd: root, autorestart: true, windowsHide: true,
  ...(name.startsWith("watcher") && process.platform === "win32" ? { env: { HEADLESS: "true" } } : {}),
});
module.exports = {
  apps: [
    app("api-letter", "api-letter-bot/api-letter.mjs"),
    app("api-chance", "api-chance-bot/api-chance.mjs"),
    app("api-watcher", "api-watcher/api-watcher.mjs"),
    app("watcher", "watcher/watch.cjs"),
  ],
};
