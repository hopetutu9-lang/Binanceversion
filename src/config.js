const path = require('path');
require('dotenv').config();

function required(name, min = 1) {
  const value = process.env[name];
  if (!value || value.length < min) throw new Error(`Missing or too-short environment variable: ${name}`);
  return value;
}
function getConfig() {
  const encryptionKey = required('ENCRYPTION_KEY', 64);
  if (!/^[0-9a-fA-F]{64}$/.test(encryptionKey)) throw new Error('ENCRYPTION_KEY must be exactly 64 hexadecimal characters');
  return {
    port: Number(process.env.PORT || 3000),
    jwtSecret: required('JWT_SECRET', 32),
    encryptionKey: Buffer.from(encryptionKey, 'hex'),
    adminUsername: required('ADMIN_USERNAME'),
    adminPassword: required('ADMIN_PASSWORD', 12),
    defaultEnvironment: process.env.DEFAULT_ENVIRONMENT === 'real' ? 'real' : 'testnet',
    enableLiveTrading: process.env.ENABLE_LIVE_TRADING === 'true',
    scanIntervalSeconds: Math.max(30, Number(process.env.SCAN_INTERVAL_SECONDS || 60)),
    defaultRiskPercent: Number(process.env.DEFAULT_RISK_PERCENT || 0.5),
    maxDailyLossPercent: Number(process.env.MAX_DAILY_LOSS_PERCENT || 2),
    maxOpenPositions: Number(process.env.MAX_OPEN_POSITIONS || 3),
    defaultLeverage: Number(process.env.DEFAULT_LEVERAGE || 3),
    minRiskReward: Number(process.env.MIN_RISK_REWARD || 2),
    maxSymbols: Math.min(100, Math.max(1, Number(process.env.MAX_SYMBOLS || 30))),
    timeframe: process.env.TIMEFRAME || '15m',
    dataDir: path.join(process.cwd(), 'data')
  };
}
module.exports = { getConfig };
