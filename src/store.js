const fs = require('fs');
const path = require('path');
let config;
let state;
function init(cfg) {
  config = cfg;
  fs.mkdirSync(config.dataDir, { recursive: true });
  const file = path.join(config.dataDir, 'state.json');
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { state = null; }
  if (!state) state = {
    environment: config.defaultEnvironment,
    running: false,
    settings: {
      riskPercent: config.defaultRiskPercent,
      maxDailyLossPercent: config.maxDailyLossPercent,
      maxOpenPositions: config.maxOpenPositions,
      leverage: config.defaultLeverage,
      minRiskReward: config.minRiskReward,
      symbols: ['BTCUSDT','ETHUSDT','BNBUSDT','SOLUSDT','XRPUSDT'],
      timeframe: config.timeframe
    },
    daily: { date: new Date().toISOString().slice(0,10), startingBalance: null, realizedPnl: 0 },
    lastScan: null,
    signals: [],
    trades: [],
    logs: []
  };
  save();
}
function save() {
  const file = path.join(config.dataDir, 'state.json');
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}
function get() { return state; }
function log(message, level='info') {
  state.logs.unshift({ at: new Date().toISOString(), level, message: String(message).slice(0,500) });
  state.logs = state.logs.slice(0,300);
  save();
}
module.exports = { init, get, save, log };
