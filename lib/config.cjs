// Shared config loader: deep-merges ../config.json (shared) with the
// service's own config.json (service wins; arrays replace, not merge).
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
  const sharedPath = path.join(serviceDir, '..', 'config.json');
  const servicePath = path.join(serviceDir, 'config.json');
  if (!fs.existsSync(sharedPath)) throw new Error('shared config not found: ' + sharedPath);
  let cfg = JSON.parse(fs.readFileSync(sharedPath, 'utf8'));
  if (fs.existsSync(servicePath)) {
    cfg = deepMerge(cfg, JSON.parse(fs.readFileSync(servicePath, 'utf8')));
  }
  return cfg;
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
