# Binance ICT + SMC Futures Auto Trader

Node.js starter project for Binance USDⓈ-M Futures, with a web dashboard, ICT/SMC-style market scanner, risk sizing, and automated order execution.

## Important safety notice
- The bot starts **STOPPED** and defaults to **Binance Futures Testnet**.
- This is software, not a profit guarantee or investment advice. ICT/SMC signals are heuristic and require extensive validation.
- Do not enable live trading until you have tested the system, reviewed the code, and verified every order on Testnet.
- Use an API key with **Futures trading only**, no withdrawals, and IP restrictions where possible.
- Live trading additionally requires `ENABLE_LIVE_TRADING=true` in Railway variables and explicitly selecting Real in the dashboard.
- The app submits entry, stop-loss and take-profit orders. Exchange filters, network failures, partial fills, and API limitations can still cause execution failures. Monitor the account.

## Deploy to Railway
1. Extract this ZIP.
2. Upload the extracted project to a new GitHub repository.
3. In Railway, create a project and deploy from that GitHub repository.
4. Add the variables from `.env.example` in Railway Variables.
5. Generate strong secrets:
   - `JWT_SECRET`: long random string (at least 32 characters).
   - `ENCRYPTION_KEY`: exactly 64 hexadecimal characters (32 bytes). Example generation: `openssl rand -hex 32`.
   - Set a strong `ADMIN_PASSWORD`.
6. Add a Railway Volume mounted at `/app/data`. This stores encrypted API credentials and runtime state persistently.
7. Open the Railway public domain. Sign in with `ADMIN_USERNAME` and `ADMIN_PASSWORD`.

## Connect Binance Testnet
1. Create a USDⓈ-M Futures Testnet API key using Binance's official Demo/Testnet environment.
2. In the dashboard, choose Testnet and save the Testnet API key and secret.
3. Click Test API Connection.
4. Start the bot only after reviewing risk settings and scanner output.

Official API references:
- https://developers.binance.com/docs/derivatives/usds-margined-futures/general-info
- https://developers.binance.com/docs/derivatives/usds-margined-futures/trade/rest-api
- Testnet REST base URL: https://demo-fapi.binance.com
- Production REST base URL: https://fapi.binance.com

## Dashboard features
- Login-protected dashboard
- Testnet / Real environment selection
- Encrypted API credential storage
- API connection test and account balance
- USDT-M symbol scanner
- EMA trend, swing structure, BOS, FVG and liquidity-sweep heuristics
- Risk-based quantity calculation
- Stop-loss and take-profit conditional orders
- Daily loss guard, max open positions, max leverage
- Start / stop controls and activity log

## Strategy notes
The included strategy is a transparent, rule-based ICT/SMC-inspired example, not a trained AI model and not a validated profitable strategy. It uses:
- EMA 20 / EMA 50 directional context
- Recent swing high/low breaks as BOS-like structure
- Three-candle fair value gap detection
- Recent swing liquidity sweep heuristic
- Entry only when a directional setup passes the combined rule checks

You should backtest and paper trade before using real funds. The default scan timeframe is 15m.

## Operational notes
- State and encrypted credentials are stored in `data/`; persist `/app/data` with a Railway Volume.
- Keep one instance running unless you implement distributed locking. Multiple replicas can duplicate orders.
- Do not expose the admin password, JWT secret, encryption key, or API secret.
- This starter uses a local JSON state file; it is intended for a single Railway replica.
