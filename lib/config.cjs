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

module.exports = { loadConfig, deepMerge };
