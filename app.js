const state = {
  data: null,
  chart: null,
  series: null,
};

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add("hidden"), 2500);
}

function fmtUsd(n) {
  const v = Number(n || 0);
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  if (v >= 1) return `$${v.toFixed(2)}`;
  if (v >= 0.0001) return `$${v.toFixed(5)}`;
  if (v > 0) return `$${v.toExponential(2)}`;
  return "$0.00";
}

function esc(s) {
  return String(s || "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[m]));
}

function switchTab(target) {
  document.querySelectorAll(".tab-btn").forEach((b) => {
    const active = b.dataset.tab === target;
    b.classList.toggle("nav-active", active);
    b.classList.toggle("text-slate-300", !active);
  });
  ["heatmap", "flow", "compare", "media"].forEach((t) => {
    $(`tab-${t}`).classList.toggle("hidden", t !== target);
  });
}

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

async function loadAnalytics() {
  try {
    const res = await fetch("/api/analytics");
    const d = await res.json();
    if (!d.ok) throw new Error(d.error || "Analytics fetch failed");
    state.data = d;
    $("sourceBadge").textContent = d.source;

    // Macro KPIs
    const m = d.macro;
    $("kpiSol").textContent = fmtUsd(m.sol_price);
    $("kpiSolCh").textContent = `${m.sol_change_24h >= 0 ? "+" : ""}${m.sol_change_24h}% (24h)`;
    $("kpiSolCh").className = `text-xs font-semibold mt-0.5 ${m.sol_change_24h >= 0 ? "text-emerald-400" : "text-rose-400"}`;
    $("kpiMcap").textContent = fmtUsd(m.eco_market_cap);
    $("kpiVol").textContent = fmtUsd(m.eco_volume_24h);
    $("kpiBreadth").textContent = `${m.advancers} Up / ${m.decliners} Down`;

    renderHeatmap();
    renderFlowTable();
    setupCompare();
    renderMedia();
  } catch (err) {
    showToast(`Error: ${err.message}`);
  }
}

function renderHeatmap() {
  const coins = state.data?.ecosystem || [];
  $("heatmapGrid").innerHTML = coins.map((c) => {
    const ch = c.change_24h;
    const bg = ch >= 5
      ? "bg-emerald-500/25 border-emerald-400/40"
      : ch >= 0
        ? "bg-emerald-500/10 border-emerald-400/20"
        : ch <= -5
          ? "bg-rose-500/25 border-rose-400/40"
          : "bg-rose-500/10 border-rose-400/20";
    return `
      <button data-cid="${esc(c.id)}" class="heat-tile text-left rounded-2xl p-3 border ${bg} hover:scale-[1.02] transition">
        <div class="flex items-center justify-between gap-1">
          <div class="flex items-center gap-1.5 min-w-0">
            ${c.image ? `<img src="${esc(c.image)}" class="w-5 h-5 rounded-full" />` : ""}
            <span class="font-extrabold text-sm truncate">${esc(c.symbol)}</span>
          </div>
          <span class="text-xs font-bold ${ch >= 0 ? "text-emerald-300" : "text-rose-300"}">${ch >= 0 ? "+" : ""}${ch}%</span>
        </div>
        <div class="text-xs font-semibold text-slate-200 mt-2">${fmtUsd(c.price_usd)}</div>
        <div class="text-[10px] text-slate-400 mt-0.5">MCap ${fmtUsd(c.market_cap)} • Turn ${c.turnover_pct}%</div>
      </button>
    `;
  }).join("");

  document.querySelectorAll(".heat-tile").forEach((tile) => {
    tile.addEventListener("click", () => {
      $("compareSelectA").value = tile.dataset.cid;
      renderCompare();
      switchTab("compare");
    });
  });
}

function renderFlowTable() {
  const filter = $("flowFilter").value;
  let pools = state.data?.pools || [];
  if (filter !== "all") pools = pools.filter((p) => p.category === filter);

  pools = [...pools].sort((a, b) => b.vol_liq_ratio - a.vol_liq_ratio);

  $("flowTableBody").innerHTML = pools.map((p) => `
    <tr class="hover:bg-white/5 cursor-pointer pool-row" data-pool="${esc(p.pool_address)}" data-label="${esc(p.symbol)} (${esc(p.pair)})">
      <td class="py-2.5 pr-3">
        <div class="font-bold text-white">${esc(p.symbol)} <span class="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-slate-300">${esc(p.category)}</span></div>
        <div class="text-[11px] text-slate-400">${esc(p.pair)}</div>
      </td>
      <td class="py-2.5 px-2 font-semibold">${fmtUsd(p.price_usd)}</td>
      <td class="py-2.5 px-2">
        <span class="${p.change_1h >= 0 ? "text-emerald-400" : "text-rose-400"}">${p.change_1h >= 0 ? "+" : ""}${p.change_1h}%</span>
        <span class="text-slate-500"> / </span>
        <span class="${p.change_24h >= 0 ? "text-emerald-400" : "text-rose-400"}">${p.change_24h >= 0 ? "+" : ""}${p.change_24h}%</span>
      </td>
      <td class="py-2.5 px-2">${fmtUsd(p.liquidity_usd)}</td>
      <td class="py-2.5 px-2">${fmtUsd(p.volume_24h)}</td>
      <td class="py-2.5 px-2 font-bold text-cyan-300">${p.vol_liq_ratio}x</td>
      <td class="py-2.5 px-2">${p.buy_pct}%</td>
      <td class="py-2.5 pl-2">
        ${(p.signals || []).map((s) => `<span class="inline-block mr-1 mb-0.5 px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 text-[10px] font-semibold">${esc(s)}</span>`).join("")}
      </td>
    </tr>
  `).join("");

  document.querySelectorAll(".pool-row").forEach((row) => {
    row.addEventListener("click", () => loadPoolChart(row.dataset.pool, row.dataset.label));
  });
}

$("flowFilter").addEventListener("change", renderFlowTable);

async function loadPoolChart(poolAddr, label) {
  if (!poolAddr) return;
  $("poolChartCard").classList.remove("hidden");
  $("poolChartTitle").textContent = `${label} — 15m OHLCV`;
  const container = $("ohlcvChart");
  container.innerHTML = "";

  try {
    const res = await fetch(`/api/ohlcv?pool=${encodeURIComponent(poolAddr)}`);
    const d = await res.json();
    if (!d.ok || !d.candles?.length) throw new Error("No OHLCV candles available");

    const chart = LightweightCharts.createChart(container, {
      layout: { background: { color: "#090f1d" }, textColor: "#94a3b8" },
      grid: { vertLines: { color: "rgba(255,255,255,0.05)" }, horzLines: { color: "rgba(255,255,255,0.05)" } },
      width: container.clientWidth,
      height: 280,
      timeScale: { timeVisible: true },
    });
    const candleSeries = chart.addCandlestickSeries({
      upColor: "#14f195", downColor: "#fb7185",
      borderUpColor: "#14f195", borderDownColor: "#fb7185",
      wickUpColor: "#14f195", wickDownColor: "#fb7185",
    });
    candleSeries.setData(d.candles);
    chart.timeScale().fitContent();
  } catch (err) {
    container.innerHTML = `<div class="text-xs text-rose-300 p-4">${esc(err.message)}</div>`;
  }
}

function setupCompare() {
  const coins = state.data?.ecosystem || [];
  const opts = coins.map((c) => `<option value="${esc(c.id)}">${esc(c.symbol)} — ${esc(c.name)}</option>`).join("");
  $("compareSelectA").innerHTML = opts;
  $("compareSelectB").innerHTML = opts;
  if (coins.length >= 2) {
    $("compareSelectA").value = coins[0].id;
    $("compareSelectB").value = coins[1].id;
  }
  renderCompare();
}

function renderCompare() {
  const coins = state.data?.ecosystem || [];
  const a = coins.find((c) => c.id === $("compareSelectA").value);
  const b = coins.find((c) => c.id === $("compareSelectB").value);
  if (!a || !b) return;

  $("compareCards").innerHTML = [a, b].map((c, idx) => `
    <div class="rounded-2xl bg-slate-900/80 border border-white/10 p-5 space-y-3">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2.5">
          ${c.image ? `<img src="${esc(c.image)}" class="w-9 h-9 rounded-full" />` : ""}
          <div>
            <div class="text-lg font-black">${esc(c.symbol)}</div>
            <div class="text-xs text-slate-400">${esc(c.name)}</div>
          </div>
        </div>
        <span class="text-xs px-2.5 py-1 rounded-full bg-white/10 font-bold">Asset ${idx === 0 ? "A" : "B"}</span>
      </div>
      <div class="grid grid-cols-2 gap-3 text-xs pt-2">
        <div class="p-3 rounded-xl bg-white/5"><div class="text-slate-400">Price</div><div class="text-base font-bold mt-0.5">${fmtUsd(c.price_usd)}</div></div>
        <div class="p-3 rounded-xl bg-white/5"><div class="text-slate-400">24h Change</div><div class="text-base font-bold mt-0.5 ${c.change_24h >= 0 ? "text-emerald-400" : "text-rose-400"}">${c.change_24h >= 0 ? "+" : ""}${c.change_24h}%</div></div>
        <div class="p-3 rounded-xl bg-white/5"><div class="text-slate-400">Market Cap</div><div class="text-base font-bold mt-0.5">${fmtUsd(c.market_cap)}</div></div>
        <div class="p-3 rounded-xl bg-white/5"><div class="text-slate-400">24h Turnover</div><div class="text-base font-bold mt-0.5 text-cyan-300">${c.turnover_pct}%</div></div>
      </div>
    </div>
  `).join("");
}

$("compareSelectA").addEventListener("change", renderCompare);
$("compareSelectB").addEventListener("change", renderCompare);

function renderMedia() {
  const dig = state.data?.digest;
  if (!dig) return;
  $("threadTextarea").value = dig.tweet_thread;
  $("markdownTextarea").value = dig.markdown_brief;
}

$("copyThreadBtn").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("threadTextarea").value);
  showToast("Copied 4-part X Thread to clipboard!");
});

$("copyMarkdownBtn").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("markdownTextarea").value);
  showToast("Copied Markdown Brief to clipboard!");
});

$("downloadInfographicBtn").addEventListener("click", () => {
  const d = state.data;
  if (!d) return;
  const canvas = $("infographicCanvas");
  const ctx = canvas.getContext("2d");

  const grad = ctx.createLinearGradient(0, 0, 1280, 720);
  grad.addColorStop(0, "#0f172a");
  grad.addColorStop(0.6, "#1e1b4b");
  grad.addColorStop(1, "#064e3b");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1280, 720);

  ctx.strokeStyle = "rgba(255,255,255,0.16)";
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, 1208, 648);

  ctx.fillStyle = "#14f195";
  ctx.font = "bold 28px sans-serif";
  ctx.fillText("SOLPULSE • DAILY SOLANA ANALYTICS BRIEF", 72, 100);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "22px sans-serif";
  ctx.fillText(`Generated ${d.digest.generated_at} • CoinGecko Analyst API`, 72, 136);

  // Macro row
  const m = d.macro;
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fillRect(72, 170, 355, 125);
  ctx.fillRect(462, 170, 355, 125);
  ctx.fillRect(852, 170, 355, 125);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "20px sans-serif";
  ctx.fillText("SOL PRICE (24H)", 96, 208);
  ctx.fillText("ECOSYSTEM MCAP", 486, 208);
  ctx.fillText("24H SPOT VOLUME", 876, 208);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 44px sans-serif";
  ctx.fillText(`${fmtUsd(m.sol_price)} (${m.sol_change_24h >= 0 ? "+" : ""}${m.sol_change_24h}%)`, 96, 266);
  ctx.fillText(fmtUsd(m.eco_market_cap), 486, 266);
  ctx.fillText(fmtUsd(m.eco_volume_24h), 876, 266);

  // Top Movers & On-chain Leaders
  ctx.fillStyle = "#14f195";
  ctx.font = "bold 26px sans-serif";
  ctx.fillText("TOP ECOSYSTEM MOVERS", 72, 360);
  ctx.fillText("HIGHEST DEX TURNOVER (VOL/LIQ)", 660, 360);

  ctx.fillStyle = "#e2e8f0";
  ctx.font = "24px sans-serif";
  (d.digest.top_gainers || []).forEach((g, i) => {
    ctx.fillText(`${i + 1}. ${g.symbol}  ${fmtUsd(g.price_usd)}  (${g.change_24h >= 0 ? "+" : ""}${g.change_24h}%)`, 72, 415 + i * 48);
  });
  (d.digest.top_turnover || []).forEach((p, i) => {
    ctx.fillText(`${i + 1}. ${p.symbol}  ${p.vol_liq_ratio}x Vol/Liq  (${p.buy_pct}% buyers)`, 660, 415 + i * 48);
  });

  ctx.fillStyle = "#64748b";
  ctx.font = "20px sans-serif";
  ctx.fillText("SolPulse Analytics & Media  |  CoinGecko Analyst API × Solana", 72, 650);

  const link = document.createElement("a");
  link.download = "solpulse-market-brief.png";
  link.href = canvas.toDataURL("image/png");
  link.click();
  showToast("Downloaded 16:9 Infographic PNG!");
});

$("refreshBtn").addEventListener("click", loadAnalytics);
loadAnalytics();
