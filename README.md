# SolPulse — Solana On-Chain Analytics & Media Digest

Built for **Long Tail: Analytics, Data & Media with CoinGecko Data** on Superteam Earn.

**SolPulse** combines CoinGecko Analyst API market data and on-chain DEX pool telemetry into an interactive analytics dashboard and automated media publishing engine.

## Features
1. **📊 Ecosystem Heatmap:** Top 25 Solana ecosystem tokens sized and colored by 24h momentum, market cap, and turnover.
2. **🌊 On-Chain DEX Flow Matrix:** Ranks Trending & New Solana DEX pools by **Volume/Liquidity capital efficiency**, buy-pressure %, and automated flow signals (`High Turnover`, `1h Breakout`, `Deep Liquidity`, `Buy Accumulation`) with interactive **15m OHLCV candlestick charts**.
3. **⚖️ Token Compare:** Side-by-side comparison of market cap, price, 24h change, and turnover between any two Solana tokens.
4. **📰 Auto Media Digest & Infographic Studio:** Generates a ready-to-publish **4-part X Thread**, **Markdown Newsletter Brief**, and **16:9 Infographic PNG** directly from live CoinGecko data.

## Quick Start
```bash
cp .env.example .env
# Add COINGECKO_API_KEY in .env
python server.py
# Open http://localhost:8086
```
