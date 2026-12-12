// browser-path.cjs — find Brave/Chrome on Linux, Windows, or macOS.
// Order: BROWSER_PATH env -> config path (if it exists) -> known install
// locations for this OS. Set BROWSER_PATH in alpha.env if your browser
// lives somewhere unusual:
//   Windows: BROWSER_PATH=C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe
//   Linux:   BROWSER_PATH=/usr/bin/brave-browser
const fs = require("fs");
const path = require("path");

function candidates() {
  if (process.platform === "win32") {
    const roots = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA].filter(Boolean);
    const rels = [
      "BraveSoftware\\Brave-Browser\\Application\\brave.exe",
      "Google\\Chrome\\Application\\chrome.exe",
      "Chromium\\Application\\chrome.exe",
    ];
    return roots.flatMap((r) => rels.map((rel) => path.join(r, rel)));
  }
  if (process.platform === "darwin") {
    return [
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ];
  }
  return [
    "/usr/bin/brave-browser", "/usr/bin/brave", "/snap/bin/brave",
    "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium",
  ];
}

function resolveBrowserPath(configPath) {
  if (process.env.BROWSER_PATH) return process.env.BROWSER_PATH;
  if (configPath && fs.existsSync(configPath)) return configPath;
  const found = candidates().find((p) => fs.existsSync(p));
  if (found) return found;
  throw new Error(
    "No Brave/Chrome browser found. Install Brave, or set BROWSER_PATH in alpha.env to your browser executable."
  );
}

module.exports = { resolveBrowserPath };
