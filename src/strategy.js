function ema(values, period) {
  if (values.length < period) return null;
  const k = 2 / (period + 1);
  let result = values.slice(0, period).reduce((a,b)=>a+b,0) / period;
  for (let i=period;i<values.length;i++) result = values[i]*k + result*(1-k);
  return result;
}
function analyze(raw, symbol, timeframe) {
  const candles = raw.slice(0,-1).map(k => ({
    openTime:+k[0], open:+k[1], high:+k[2], low:+k[3], close:+k[4], volume:+k[5]
  }));
  if (candles.length < 60) return { symbol, timeframe, signal:'WAIT', reason:'Not enough candles' };
  const closes = candles.map(c=>c.close), last = candles.at(-1);
  const e20=ema(closes,20), e50=ema(closes,50);
  const prior = candles.slice(-21,-1);
  const swingHigh = Math.max(...prior.map(c=>c.high));
  const swingLow = Math.min(...prior.map(c=>c.low));
  const bosUp = last.close > swingHigh;
  const bosDown = last.close < swingLow;
  const a=candles.at(-3), c=candles.at(-1);
  const bullFvg = c.low > a.high;
  const bearFvg = c.high < a.low;
  const lookback = candles.slice(-12,-1);
  const liquiditySweepLow = last.low < Math.min(...lookback.map(x=>x.low)) && last.close > last.open;
  const liquiditySweepHigh = last.high > Math.max(...lookback.map(x=>x.high)) && last.close < last.open;
  const bullish = e20 > e50 && bosUp && (bullFvg || liquiditySweepLow);
  const bearish = e20 < e50 && bosDown && (bearFvg || liquiditySweepHigh);
  let signal='WAIT', reason='No complete ICT/SMC setup';
  if (bullish) { signal='BUY'; reason='EMA bullish + structure break + FVG/liquidity confirmation'; }
  if (bearish) { signal='SELL'; reason='EMA bearish + structure break + FVG/liquidity confirmation'; }
  const atr = candles.slice(-14).reduce((sum,x)=>sum+(x.high-x.low),0)/14;
  const stopDistance = Math.max(atr*1.5, last.close*0.002);
  const stopLoss = signal==='BUY' ? last.close-stopDistance : signal==='SELL' ? last.close+stopDistance : null;
  const takeProfit = signal==='BUY' ? last.close+stopDistance*2 : signal==='SELL' ? last.close-stopDistance*2 : null;
  return {
    symbol, timeframe, signal, reason, price:last.close, ema20:e20, ema50:e50,
    structure: bosUp?'BOS_UP':bosDown?'BOS_DOWN':'RANGE',
    bullFvg, bearFvg, liquiditySweepLow, liquiditySweepHigh,
    stopLoss, takeProfit, riskReward:2, candleTime:last.openTime
  };
}
module.exports = { analyze };
