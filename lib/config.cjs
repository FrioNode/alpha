// Shared config loader: reads the single ../config.json and deep-merges
// its "shared" section with the service's own section (service wins;
// arrays replace, not merge). One file for all services, committed to git.
// CommonJS so both the CJS watcher and the ESM bots can use it.
const fs = require('fs');
const path = require('path');

function deepMerge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const bothObj = v && typeof v === 'object' && !Array.isArray(v)
      && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k]);
    out[k] = bothObj ? deepMerge(out[k], v) : v;
  }
  return out;
}

function loadConfig(serviceDir) {
  const rootPath = path.join(serviceDir, '..', 'config.json');
  if (!fs.existsSync(rootPath)) throw new Error('config not found: ' + rootPath);
  const all = JSON.parse(fs.readFileSync(rootPath, 'utf8'));
  const service = path.basename(serviceDir).replace(/-bot$/, ''); // letter-bot -> letter, watcher -> watcher
  return deepMerge(all.shared || {}, all[service] || {});
}

// Proxy resolution: the PROXY env var is the switch, config.proxy is only
// the fallback when the env var is unset. Set PROXY=none (or empty, or
// "direct") in alpha.env to run direct with no proxy; set a URL to use one.
// Empty / "none" / "direct" / the example placeholder all mean no proxy.
function resolveProxy(envProxy, configProxy) {
  const raw = envProxy !== undefined ? envProxy : configProxy;
  if (!raw) return '';
  const v = String(raw).trim();
  if (!v) return '';
  const low = v.toLowerCase();
  if (low === 'none' || low === 'direct') return '';
  if (v.includes('YOUR_PROXY_HOST')) return ''; // template placeholder, never a real proxy
  return v;
}

module.exports = { loadConfig, deepMerge, resolveProxy };
