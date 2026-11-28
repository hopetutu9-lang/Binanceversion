const express=require('express');
const helmet=require('helmet');
const cors=require('cors');
const bcrypt=require('bcryptjs');
const jwt=require('jsonwebtoken');
const fs=require('fs');
const path=require('path');
const {getConfig}=require('./config');
const store=require('./store');
const {encrypt}=require('./crypto');
const {Engine}=require('./engine');

const cfg=getConfig();
store.init(cfg);
const app=express();
app.use(helmet({contentSecurityPolicy:false}));
app.use(cors({origin:false}));
app.use(express.json({limit:'20kb'}));
app.use(express.static(path.join(process.cwd(),'public')));
const engine=new Engine(cfg);
function auth(req,res,next){
  const token=(req.headers.authorization||'').replace(/^Bearer\s+/,'');
  try { req.user=jwt.verify(token,cfg.jwtSecret); next(); }
  catch { res.status(401).json({error:'Unauthorized'}); }
}
function admin(req,res,next){ if(req.user?.role!=='admin') return res.status(403).json({error:'Forbidden'}); next(); }
app.get('/api/health',(req,res)=>res.json({ok:true,service:'binance-ict-smc',time:new Date().toISOString()}));
app.post('/api/login',async(req,res)=>{
  const {username,password}=req.body||{};
  if(username!==cfg.adminUsername || typeof password!=='string' || !(await bcrypt.compare(password,await bcrypt.hash(cfg.adminPassword,10)))) {
    return res.status(401).json({error:'Invalid username or password'});
  }
  const token=jwt.sign({sub:username,role:'admin'},cfg.jwtSecret,{expiresIn:'12h'});
  res.json({token,username});
});
app.get('/api/status',auth,(req,res)=>{
  const s=store.get();
  res.json({environment:s.environment,running:s.running,settings:s.settings,lastScan:s.lastScan,signals:s.signals,
    trades:s.trades.slice(0,50),logs:s.logs.slice(0,80),liveEnabled:cfg.enableLiveTrading});
});
app.post('/api/environment',auth,admin,(req,res)=>{
  const env=req.body?.environment;
  if(!['testnet','real'].includes(env)) return res.status(400).json({error:'Invalid environment'});
  if(env==='real'&&!cfg.enableLiveTrading) return res.status(403).json({error:'Set ENABLE_LIVE_TRADING=true in Railway before enabling Real'});
  if(store.get().running) return res.status(409).json({error:'Stop bot before changing environment'});
  store.get().environment=env; store.save(); store.log(`Environment changed to ${env}`);
  res.json({ok:true,environment:env});
});
app.post('/api/credentials',auth,admin,(req,res)=>{
  const {apiKey,apiSecret,environment}=req.body||{};
  if(!['testnet','real'].includes(environment)||typeof apiKey!=='string'||typeof apiSecret!=='string'||apiKey.length<10||apiSecret.length<10)
    return res.status(400).json({error:'Valid API key, secret and environment required'});
  if(environment==='real'&&!cfg.enableLiveTrading) return res.status(403).json({error:'Live trading is disabled by server configuration'});
  const encrypted=encrypt(JSON.stringify({apiKey,apiSecret}),cfg.encryptionKey);
  fs.writeFileSync(path.join(cfg.dataDir,`credentials-${environment}.enc`),encrypted,{mode:0o600});
  store.log(`${environment} API credentials updated`);
  res.json({ok:true,message:'Credentials encrypted and saved'});
});
app.post('/api/test-connection',auth,admin,async(req,res)=>{
  try { res.json(await engine.testConnection(req.body?.environment||store.get().environment)); }
  catch(e) { res.status(400).json({error:e.message}); }
});
app.get('/api/balance',auth,async(req,res)=>{
  try { res.json(await engine.balance()); } catch(e) { res.status(400).json({error:e.message}); }
});
app.post('/api/settings',auth,admin,(req,res)=>{
  const x=req.body||{}, s=store.get();
  const num=(v,min,max)=>Number.isFinite(Number(v))&&Number(v)>=min&&Number(v)<=max;
  if(x.riskPercent!==undefined){if(!num(x.riskPercent,0.1,2))return res.status(400).json({error:'Risk must be 0.1–2%'});s.settings.riskPercent=Number(x.riskPercent);}
  if(x.maxDailyLossPercent!==undefined){if(!num(x.maxDailyLossPercent,0.5,5))return res.status(400).json({error:'Daily loss must be 0.5–5%'});s.settings.maxDailyLossPercent=Number(x.maxDailyLossPercent);}
  if(x.maxOpenPositions!==undefined){if(!num(x.maxOpenPositions,1,10))return res.status(400).json({error:'Max positions must be 1–10'});s.settings.maxOpenPositions=Number(x.maxOpenPositions);}
  if(x.leverage!==undefined){if(!num(x.leverage,1,10))return res.status(400).json({error:'Leverage must be 1–10'});s.settings.leverage=Number(x.leverage);}
  if(x.minRiskReward!==undefined){if(!num(x.minRiskReward,1,5))return res.status(400).json({error:'RR must be 1–5'});s.settings.minRiskReward=Number(x.minRiskReward);}
  if(x.symbols!==undefined){if(!Array.isArray(x.symbols)||!x.symbols.length||x.symbols.length>cfg.maxSymbols||!x.symbols.every(v=>/^[A-Z0-9]{5,20}$/.test(v)))return res.status(400).json({error:'Invalid symbols'});s.settings.symbols=[...new Set(x.symbols)];}
  if(x.timeframe!==undefined){if(!['1m','3m','5m','15m','30m','1h','2h','4h','1d'].includes(x.timeframe))return res.status(400).json({error:'Invalid timeframe'});s.settings.timeframe=x.timeframe;}
  store.save();res.json({ok:true,settings:s.settings});
});
app.post('/api/scan',auth,async(req,res)=>{try{res.json({signals:await engine.scan()});}catch(e){res.status(400).json({error:e.message});}});
app.post('/api/start',auth,admin,async(req,res)=>{
  try {
    if(store.get().environment==='real'&&!cfg.enableLiveTrading) return res.status(403).json({error:'Real trading disabled on server'});
    await engine.testConnection(store.get().environment);
    engine.start(); res.json({ok:true,running:true});
  }catch(e){res.status(400).json({error:e.message});}
});
app.post('/api/stop',auth,admin,(req,res)=>{engine.stop();res.json({ok:true,running:false});});
app.post('/api/emergency-stop',auth,admin,async(req,res)=>{
  engine.stop();
  store.log('EMERGENCY STOP pressed. Existing positions remain open; inspect Binance immediately.','error');
  res.json({ok:true,message:'New trading stopped. Existing positions are not closed automatically.'});
});
app.get('*',(req,res)=>res.sendFile(path.join(process.cwd(),'public','index.html')));
app.listen(cfg.port,'0.0.0.0',()=>store.log(`Server listening on ${cfg.port}`));
process.on('SIGTERM',()=>{engine.stop();process.exit(0);});
