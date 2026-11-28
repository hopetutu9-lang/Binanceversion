const { Binance } = require('./binance');
const { analyze } = require('./strategy');
const store = require('./store');
const { decrypt } = require('./crypto');
const fs = require('fs');
const path = require('path');

class Engine {
  constructor(config) { this.cfg=config; this.timer=null; this.busy=false; }
  credentials(environment) {
    const file=path.join(this.cfg.dataDir, `credentials-${environment}.enc`);
    if (!fs.existsSync(file)) throw new Error(`${environment} API credentials not configured`);
    const data=JSON.parse(decrypt(fs.readFileSync(file,'utf8'),this.cfg.encryptionKey));
    return data;
  }
  client(environment=store.get().environment) { return new Binance(environment,this.credentials(environment)); }
  async scan() {
    const s=store.get(), client=this.client();
    const symbols=s.settings.symbols.slice(0,this.cfg.maxSymbols);
    const results=[];
    for (const symbol of symbols) {
      try {
        const klines=await client.klines(symbol,s.settings.timeframe,120);
        results.push(analyze(klines,symbol,s.settings.timeframe));
      } catch(e) { store.log(`Scan ${symbol}: ${e.message}`,'warn'); }
    }
    s.signals=results.sort((a,b)=>(b.signal!=='WAIT')-(a.signal!=='WAIT')).slice(0,100);
    s.lastScan=new Date().toISOString(); store.save();
    return s.signals;
  }
  async balance() {
    const a=await this.client().account();
    return { totalWalletBalance:Number(a.totalWalletBalance), availableBalance:Number(a.availableBalance),
      totalUnrealizedProfit:Number(a.totalUnrealizedProfit) };
  }
  async testConnection(environment) {
    const c=this.client(environment);
    const [account, info]=await Promise.all([c.account(),c.exchangeInfo()]);
    return { ok:true, canTrade:!!account.canTrade, assets:account.assets?.filter(x=>Number(x.walletBalance)>0).map(x=>({asset:x.asset,balance:x.walletBalance})), symbols:info.symbols?.length };
  }
  async openTrade(signal) {
    const s=store.get(), cfg=this.cfg;
    if (!['BUY','SELL'].includes(signal.signal)) return;
    if (s.environment==='real' && !cfg.enableLiveTrading) throw new Error('Live trading disabled: set ENABLE_LIVE_TRADING=true first');
    const client=this.client(), account=await client.account();
    const rr = Math.max(1, Number(s.settings.minRiskReward || cfg.minRiskReward));
    const stopDistanceForRR = Math.abs(signal.price - signal.stopLoss);
    signal.takeProfit = signal.signal === 'BUY'
      ? signal.price + stopDistanceForRR * rr
      : signal.price - stopDistanceForRR * rr;
    const balance=Number(account.availableBalance);
    if (!(balance>0)) throw new Error('No available USDT margin');
    const positions=await client.positions();
    const active=positions.filter(p=>Math.abs(Number(p.positionAmt))>0);
    if (active.length>=s.settings.maxOpenPositions) throw new Error('Maximum open positions reached');
    const date=new Date().toISOString().slice(0,10);
    if (s.daily.date!==date) s.daily={date,startingBalance:balance,realizedPnl:0};
    if (s.daily.startingBalance===null) s.daily.startingBalance=balance;
    // Approximate daily wallet PnL from the persisted start-of-day wallet balance.
    // This guard is intentionally conservative; it is not a substitute for exchange-side risk controls.
    s.daily.realizedPnl = balance - s.daily.startingBalance;
    const lossLimit=s.daily.startingBalance*s.settings.maxDailyLossPercent/100;
    if (s.daily.realizedPnl <= -lossLimit) throw new Error('Daily wallet loss limit reached; trading halted');
    if (active.some(p=>p.symbol===signal.symbol)) throw new Error(`Already have an open position on ${signal.symbol}`);
    const info=await client.exchangeInfo(), meta=info.symbols.find(x=>x.symbol===signal.symbol);
    if (!meta || meta.status!=='TRADING') throw new Error('Symbol not tradable');
    const filters=Object.fromEntries(meta.filters.map(f=>[f.filterType,f]));
    const tick=Number(filters.PRICE_FILTER.tickSize), step=Number(filters.LOT_SIZE.stepSize);
    const round=(n,unit)=>Math.floor(n/unit)*unit;
    const riskAmount=balance*s.settings.riskPercent/100;
    const distance=Math.abs(signal.price-signal.stopLoss);
    if (!(distance>0) || !(riskAmount>0)) throw new Error('Invalid risk or stop distance');
    let qty=round(riskAmount/distance,step);
    const maxQty=Number(filters.LOT_SIZE.maxQty);
    qty=Math.min(qty,maxQty);
    const minQty=Number(filters.LOT_SIZE.minQty);
    if (qty<minQty) throw new Error('Calculated quantity is below Binance minimum quantity');
    const notional=qty*signal.price;
    const minNotional=Number(filters.MIN_NOTIONAL?.notional || 5);
    if (notional<minNotional) throw new Error('Calculated order is below minimum notional');
    const precision=(n,unit)=>Number((Math.round(n/unit)*unit).toFixed(12));
    const entrySide=signal.signal==='BUY'?'BUY':'SELL';
    const exitSide=entrySide==='BUY'?'SELL':'BUY';
    const sl=precision(signal.stopLoss,tick), tp=precision(signal.takeProfit,tick);
    await client.setLeverage(signal.symbol,Math.min(10,Math.max(1,Number(s.settings.leverage))));
    const entry=await client.order({symbol:signal.symbol,side:entrySide,type:'MARKET',quantity:qty});
    // Confirm position exists before protective reduce-only orders.
    const updated=await client.positions();
    const pos=updated.find(p=>p.symbol===signal.symbol && Math.abs(Number(p.positionAmt))>0);
    if (!pos) throw new Error('Entry submitted but position not confirmed; inspect Binance immediately');
    try {
      await client.order({symbol:signal.symbol,side:exitSide,type:'STOP_MARKET',stopPrice:sl,closePosition:'true',workingType:'MARK_PRICE'});
      await client.order({symbol:signal.symbol,side:exitSide,type:'TAKE_PROFIT_MARKET',stopPrice:tp,closePosition:'true',workingType:'MARK_PRICE'});
    } catch(e) {
      store.log(`PROTECTION ORDER FAILED for ${signal.symbol}: ${e.message}; attempting emergency close`,'error');
      try { await client.order({symbol:signal.symbol,side:exitSide,type:'MARKET',quantity:Math.abs(Number(pos.positionAmt)),reduceOnly:'true'}); }
      catch(closeErr) { store.log(`CRITICAL: emergency close failed for ${signal.symbol}: ${closeErr.message}`,'error'); }
      throw new Error(`Could not place SL/TP safely: ${e.message}`);
    }
    s.trades.unshift({symbol:signal.symbol,side:entrySide,quantity:qty,entryPrice:entry.avgPrice||signal.price,stopLoss:sl,takeProfit:tp,at:new Date().toISOString(),status:'OPEN',environment:s.environment});
    s.trades=s.trades.slice(0,200); store.save();
    store.log(`Opened ${entrySide} ${signal.symbol}; qty=${qty}; SL=${sl}; TP=${tp}`);
  }
  async cycle() {
    if(this.busy || !store.get().running) return;
    this.busy=true;
    try {
      const signals=await this.scan();
      const candidates=signals.filter(x=>x.signal!=='WAIT');
      for(const signal of candidates) {
        if(!store.get().running) break;
        try { await this.openTrade(signal); }
        catch(e) { store.log(`Trade skipped ${signal.symbol}: ${e.message}`,'warn'); }
      }
    } catch(e) { store.log(`Engine cycle failed: ${e.message}`,'error'); }
    finally { this.busy=false; }
  }
  start() {
    if(this.timer) return;
    store.get().running=true; store.save(); store.log('Trading engine started');
    this.cycle();
    this.timer=setInterval(()=>this.cycle(),this.cfg.scanIntervalSeconds*1000);
  }
  stop() {
    store.get().running=false; store.save();
    if(this.timer) clearInterval(this.timer);
    this.timer=null; store.log('Trading engine stopped; existing positions are not automatically closed');
  }
}
module.exports={Engine};
