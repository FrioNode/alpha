// Seed sent-state.json from the chance-bot PM2 log (one-off utility).
// Extracts every man messaged since the shift-start line so the bot
// never re-messages them this shift. CLI overrides: [logFile] [stateFile].
const fs = require('fs');
const os = require('os');
const path = require('path');
const config = require('./config.json');
const expandHome = (p) => p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p;
const logFile = process.argv[2] || expandHome(config.seedLogFile);
const stateFile = process.argv[3] || path.join(__dirname, config.sentStateFile);
const log = fs.readFileSync(logFile, 'utf-8');
const lines = log.split('\n');
const today = new Date().toLocaleDateString('en-CA', { timeZone: config.timezone });
const names = new Set();
for (let i = config.seedStartLine; i < lines.length; i++) {
  const m = lines[i].match(/→\s*(.+?): Message sent/);
  if (m) names.add(m[1].toLowerCase().trim());
}
const state = { shiftDate: today, sentTo: [...names].sort() };
fs.writeFileSync(stateFile, JSON.stringify(state));
console.log('SEEDED', state.sentTo.length, 'men for', today, ':', state.sentTo.join(' | '));
