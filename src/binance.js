const crypto = require('crypto');
const https = require('https');
const BASE = { testnet: 'https://demo-fapi.binance.com', real: 'https://fapi.binance.com' };

function request(url, options={}) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method: options.method || 'GET', headers: options.headers || {}, timeout: 12000 }, res => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        let parsed;
        try { parsed = body ? JSON.parse(body) : {}; } catch { parsed = { raw: body }; }
        if (res.statusCode >= 400) {
          const error = new Error(parsed.msg || `Binance HTTP ${res.statusCode}`);
          error.status = res.statusCode; error.binance = parsed; return reject(error);
        }
        resolve(parsed);
      });
    });
    req.on('timeout', () => req.destroy(new Error('Binance request timeout')));
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}
class Binance {
  constructor(environment, credentials) {
    if (!BASE[environment]) throw new Error('Invalid Binance environment');
    this.base = BASE[environment];
    this.key = credentials?.apiKey;
    this.secret = credentials?.apiSecret;
  }
  async publicGet(path, params={}) {
    const q = new URLSearchParams(params).toString();
    return request(`${this.base}${path}${q ? `?${q}` : ''}`);
  }
  async signed(method, path, params={}) {
    if (!this.key || !this.secret) throw new Error('Binance API credentials are not configured');
    const p = { ...params, timestamp: Date.now(), recvWindow: 5000 };
    const query = new URLSearchParams(p).toString();
    const signature = crypto.createHmac('sha256', this.secret).update(query).digest('hex');
    const url = `${this.base}${path}?${query}&signature=${signature}`;
    return request(url, { method, headers: { 'X-MBX-APIKEY': this.key } });
  }
  exchangeInfo() { return this.publicGet('/fapi/v1/exchangeInfo'); }
  klines(symbol, interval, limit=150) { return this.publicGet('/fapi/v1/klines', { symbol, interval, limit }); }
  ticker24h() { return this.publicGet('/fapi/v1/ticker/24hr'); }
  account() { return this.signed('GET', '/fapi/v2/account'); }
  positions() { return this.signed('GET', '/fapi/v2/positionRisk'); }
  setLeverage(symbol, leverage) { return this.signed('POST', '/fapi/v1/leverage', { symbol, leverage }); }
  order(params) { return this.signed('POST', '/fapi/v1/order', params); }
  openOrders(symbol) { return this.signed('GET', '/fapi/v1/openOrders', symbol ? { symbol } : {}); }
  cancelAll(symbol) { return this.signed('DELETE', '/fapi/v1/allOpenOrders', { symbol }); }
}
module.exports = { Binance };
