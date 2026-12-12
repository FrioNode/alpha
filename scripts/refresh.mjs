// refresh.mjs — cross-platform token refresh launcher.
// Linux without a display needs Xvfb; Windows/macOS run the browser
// directly. Usage: pnpm run refresh
import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = path.join(root, "api-lib", "auth-refresh.mjs");
const needXvfb = process.platform === "linux" && !process.env.DISPLAY;
const [cmd, args] = needXvfb
  ? ["xvfb-run", ["-a", process.execPath, target]]
  : [process.execPath, [target]];
const child = spawn(cmd, args, { stdio: "inherit", cwd: root });
child.on("exit", (code) => process.exit(code ?? 1));
child.on("error", (e) => { console.error("refresh launcher failed:", e.message); process.exit(1); });
