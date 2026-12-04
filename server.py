import http.server
import json
import os
import socketserver
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent


def load_env():
    env_path = BASE_DIR / ".env"
    if env_path.exists():
        for line in env_path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k and k not in os.environ:
                os.environ[k] = v


load_env()

PORT = int(os.environ.get("PORT", "8086"))
COINGECKO_API_KEY = os.environ.get("COINGECKO_API_KEY", "").strip()
CG_PRO_BASE = "https://pro-api.coingecko.com/api/v3"
CG_PUBLIC_BASE = "https://api.coingecko.com/api/v3"
GT_PUBLIC_BASE = "https://api.geckoterminal.com/api/v2"

_CACHE = {}


def cache_get(key, ttl=45):
    item = _CACHE.get(key)
    if not item:
        return None
    ts, val = item
    if time.time() - ts > ttl:
        return None
    return val


def cache_set(key, val):
    _CACHE[key] = (time.time(), val)


def http_json(url, headers=None, timeout=15):
    req_headers = {"User-Agent": "SolPulse-Analytics/1.0", "Accept": "application/json"}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, headers=req_headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def cg_request(path, params=None):
    qs = f"?{urllib.parse.urlencode(params)}" if params else ""
    if COINGECKO_API_KEY:
        try:
            return http_json(f"{CG_PRO_BASE}{path}{qs}", headers={"x-cg-pro-api-key": COINGECKO_API_KEY}), "coingecko-analyst"
        except Exception:
            pass
    if path.startswith("/onchain/"):
        gt_path = path.replace("/onchain", "", 1)
        return http_json(f"{GT_PUBLIC_BASE}{gt_path}{qs}"), "geckoterminal-public"
    return http_json(f"{CG_PUBLIC_BASE}{path}{qs}"), "coingecko-public"


def safe_float(v, default=0.0):
    try:
        if v is None or v == "":
            return default
        return float(v)
    except (ValueError, TypeError):
        return default


def fmt_usd(n):
    n = safe_float(n)
    if n >= 1e9:
        return f"${n / 1e9:.2f}B"
    if n >= 1e6:
        return f"${n / 1e6:.2f}M"
    if n >= 1e3:
        return f"${n / 1e3:.1f}K"
    if n >= 1:
        return f"${n:.2f}"
    if n >= 0.0001:
        return f"${n:.5f}"
    if n > 0:
        return f"${n:.2e}"
    return "$0.00"


def parse_pools(payload, source, category):
    included = {}
    for inc in payload.get("included", []) or []:
        if inc.get("type") == "token":
            included[inc.get("id")] = inc.get("attributes", {})

    rows = []
    for row in payload.get("data", []) or []:
        attrs = row.get("attributes", {}) or {}
        rels = row.get("relationships", {}) or {}
        base_id = ((rels.get("base_token") or {}).get("data") or {}).get("id", "")
        meta = included.get(base_id, {})

        mint = meta.get("address") or (base_id.split("_", 1)[1] if "_" in base_id else "")
        pair = attrs.get("name") or "TOKEN/SOL"
        symbol = meta.get("symbol") or pair.split("/")[0].strip()
        price = safe_float(attrs.get("base_token_price_usd"))
        ch1h = safe_float((attrs.get("price_change_percentage") or {}).get("h1"))
        ch24h = safe_float((attrs.get("price_change_percentage") or {}).get("h24"))
        liq = safe_float(attrs.get("reserve_in_usd"))
        vol24 = safe_float((attrs.get("volume_usd") or {}).get("h24"))
        vol1h = safe_float((attrs.get("volume_usd") or {}).get("h1"))
        fdv = safe_float(attrs.get("fdv_usd"))

        tx24 = (attrs.get("transactions") or {}).get("h24") or {}
        buys = int(safe_float(tx24.get("buys")))
        sells = int(safe_float(tx24.get("sells")))
        total_tx = buys + sells
        buy_pct = round((buys / total_tx * 100.0), 1) if total_tx > 0 else 50.0
        vol_liq = round(vol24 / liq, 2) if liq > 0 else 0.0

        signals = []
        if vol_liq >= 3.0:
            signals.append("High Turnover")
        if ch1h >= 5.0:
            signals.append("1h Breakout")
        if liq >= 250_000:
            signals.append("Deep Liquidity")
        if buy_pct >= 60.0 and total_tx >= 50:
            signals.append("Buy Accumulation")
        if not signals:
            signals.append("Steady Flow")

        rows.append({
            "pool_address": attrs.get("address") or "",
            "mint": mint,
            "symbol": symbol,
            "name": meta.get("name") or symbol,
            "pair": pair,
            "image_url": meta.get("image_url") or "",
            "category": category,
            "price_usd": price,
            "change_1h": round(ch1h, 2),
            "change_24h": round(ch24h, 2),
            "liquidity_usd": round(liq, 2),
            "volume_24h": round(vol24, 2),
            "volume_1h": round(vol1h, 2),
            "fdv_usd": round(fdv, 2),
            "vol_liq_ratio": vol_liq,
            "buys_24h": buys,
            "sells_24h": sells,
            "buy_pct": buy_pct,
            "signals": signals,
            "source": source,
        })
    return rows


def build_media_digest(eco_coins, pools, sol_price, sol_ch, eco_mcap, eco_vol):
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    top_gainers = sorted([c for c in eco_coins if c["market_cap"] > 0], key=lambda x: x["change_24h"], reverse=True)[:3]
    top_turnover = sorted([p for p in pools if p["liquidity_usd"] >= 20_000], key=lambda x: x["vol_liq_ratio"], reverse=True)[:3]
    deepest_active = sorted(pools, key=lambda x: x["volume_24h"], reverse=True)[:3]

    gainer_lines = "\n".join(
        f"- {c['symbol']} ({c['name']}): {fmt_usd(c['price_usd'])} ({c['change_24h']:+.2f}% 24h | Vol {fmt_usd(c['volume_24h'])})"
        for c in top_gainers
    )
    pool_lines = "\n".join(
        f"- {p['symbol']} ({p['pair']}): Vol/Liq {p['vol_liq_ratio']}x | Buy Pressure {p['buy_pct']}% | 24h {p['change_24h']:+.2f}%"
        for p in top_turnover
    )

    tweet_thread = (
        f"1/ Solana Market Digest ({now_str})\n\n"
        f"SOL: {fmt_usd(sol_price)} ({sol_ch:+.2f}% 24h)\n"
        f"Top-25 Solana Ecosystem MCap: {fmt_usd(eco_mcap)}\n"
        f"24h Spot Volume: {fmt_usd(eco_vol)}\n\n"
        f"Live data via @coingecko Analyst API\n\n"
        f"---\n"
        f"2/ Ecosystem Leaders (24h Momentum):\n"
        + "\n".join(f"• ${c['symbol']}: {c['change_24h']:+.2f}% ({fmt_usd(c['price_usd'])})" for c in top_gainers)
        + "\n\n---\n"
        f"3/ Highest On-Chain Capital Efficiency (Vol/Liq >= $20K):\n"
        + "\n".join(f"• ${p['symbol']}: {p['vol_liq_ratio']}x turnover | {p['buy_pct']}% buyers" for p in top_turnover)
        + "\n\n---\n"
        f"4/ Most Liquid Active DEX Pools:\n"
        + "\n".join(f"• ${p['symbol']}: {fmt_usd(p['volume_24h'])} 24h vol / {fmt_usd(p['liquidity_usd'])} liq" for p in deepest_active)
    )

    markdown_brief = (
        f"# Solana On-Chain & Ecosystem Digest\n"
        f"*Generated {now_str} via CoinGecko Analyst API*\n\n"
        f"## Macro Snapshot\n"
        f"- **SOL Price:** {fmt_usd(sol_price)} ({sol_ch:+.2f}% 24h)\n"
        f"- **Top-25 Ecosystem Market Cap:** {fmt_usd(eco_mcap)}\n"
        f"- **Top-25 24h Volume:** {fmt_usd(eco_vol)}\n\n"
        f"## Top Ecosystem Movers\n{gainer_lines}\n\n"
        f"## On-Chain DEX Flow Leaders (Volume/Liquidity Ratio)\n{pool_lines}\n"
    )

    return {
        "generated_at": now_str,
        "top_gainers": top_gainers,
        "top_turnover": top_turnover,
        "deepest_active": deepest_active,
        "tweet_thread": tweet_thread,
        "markdown_brief": markdown_brief,
    }


def get_analytics():
    cached = cache_get("analytics", ttl=45)
    if cached:
        return cached

    eco_raw, eco_src = cg_request(
        "/coins/markets",
        params={
            "vs_currency": "usd",
            "category": "solana-ecosystem",
            "order": "market_cap_desc",
            "per_page": "25",
            "page": "1",
            "sparkline": "false",
            "price_change_percentage": "24h",
        },
    )
    trend_raw, trend_src = cg_request("/onchain/networks/solana/trending_pools", params={"include": "base_token", "page": "1"})
    new_raw, _ = cg_request("/onchain/networks/solana/new_pools", params={"include": "base_token", "page": "1"})

    eco_coins = []
    sol_price = 0.0
    sol_ch = 0.0
    eco_mcap = 0.0
    eco_vol = 0.0
    for c in eco_raw or []:
        cid = c.get("id", "")
        p = safe_float(c.get("current_price"))
        ch = safe_float(c.get("price_change_percentage_24h"))
        mc = safe_float(c.get("market_cap"))
        vol = safe_float(c.get("total_volume"))
        eco_mcap += mc
        eco_vol += vol
        if cid == "solana":
            sol_price = p
            sol_ch = ch
        eco_coins.append({
            "id": cid,
            "symbol": (c.get("symbol") or "").upper(),
            "name": c.get("name") or "",
            "image": c.get("image") or "",
            "price_usd": p,
            "change_24h": round(ch, 2),
            "market_cap": mc,
            "volume_24h": vol,
            "turnover_pct": round((vol / mc * 100.0), 2) if mc > 0 else 0.0,
        })

    trending_pools = parse_pools(trend_raw, trend_src, "Trending")
    new_pools = parse_pools(new_raw, trend_src, "New Pool")

    # Combine & deduplicate by pool_address
    seen = set()
    all_pools = []
    for p in trending_pools + new_pools:
        key = p["pool_address"] or p["mint"]
        if key in seen:
            continue
        seen.add(key)
        all_pools.append(p)

    digest = build_media_digest(eco_coins, all_pools, sol_price, sol_ch, eco_mcap, eco_vol)

    result = {
        "ok": True,
        "source": eco_src,
        "macro": {
            "sol_price": sol_price,
            "sol_change_24h": round(sol_ch, 2),
            "eco_market_cap": round(eco_mcap, 2),
            "eco_volume_24h": round(eco_vol, 2),
            "advancers": len([c for c in eco_coins if c["change_24h"] > 0]),
            "decliners": len([c for c in eco_coins if c["change_24h"] < 0]),
        },
        "ecosystem": eco_coins,
        "pools": all_pools[:30],
        "digest": digest,
        "updated_at": int(time.time()),
    }
    cache_set("analytics", result)
    return result


def get_pool_ohlcv(pool_addr):
    pool_addr = (pool_addr or "").strip()
    if not pool_addr:
        return {"ok": False, "error": "Missing pool address"}
    cache_key = f"ohlcv:{pool_addr}"
    cached = cache_get(cache_key, ttl=60)
    if cached:
        return cached
    payload, source = cg_request(
        f"/onchain/networks/solana/pools/{pool_addr}/ohlcv/minute",
        params={"aggregate": "15", "limit": "48"},
    )
    raw_list = (((payload.get("data") or {}).get("attributes") or {}).get("ohlcv_list")) or []
    candles = []
    for row in reversed(raw_list):
        if len(row) >= 6:
            candles.append({
                "time": int(row[0]),
                "open": safe_float(row[1]),
                "high": safe_float(row[2]),
                "low": safe_float(row[3]),
                "close": safe_float(row[4]),
                "volume": safe_float(row[5]),
            })
    res = {"ok": True, "source": source, "pool": pool_addr, "candles": candles}
    cache_set(cache_key, res)
    return res


class SolPulseHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def send_json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/api/health":
            self.send_json({
                "ok": True,
                "app": "SolPulse Analytics & Media",
                "coingecko_analyst_key": bool(COINGECKO_API_KEY),
                "timestamp": int(time.time()),
            })
            return

        if path == "/api/analytics":
            try:
                self.send_json(get_analytics())
            except Exception as e:
                self.send_json({"ok": False, "error": str(e)}, status=502)
            return

        if path == "/api/ohlcv":
            pool = (qs.get("pool") or [""])[0]
            try:
                self.send_json(get_pool_ohlcv(pool))
            except Exception as e:
                self.send_json({"ok": False, "error": str(e)}, status=502)
            return

        if path in ("/.env", "/server.py", "/.env.example"):
            self.send_error(403, "Forbidden")
            return

        if path == "/":
            self.path = "/index.html"
        super().do_GET()

    def log_message(self, format, *args):
        return


class ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


if __name__ == "__main__":
    with ThreadingHTTPServer(("0.0.0.0", PORT), SolPulseHandler) as httpd:
        print(f"SolPulse Analytics & Media listening on http://0.0.0.0:{PORT}")
        httpd.serve_forever()
