/**
 * CryptoLens — chart.js
 * Full-screen price chart page
 *
 * Features:
 *  - Coin selector dropdown (loads top 100 coins from CoinGecko)
 *  - URL params: ?id=bitcoin&name=Bitcoin&symbol=BTC (from Market page links)
 *  - Time range selector: 1D / 7D / 30D / 3M / 1Y
 *  - Full-screen canvas chart with gradient fill
 *  - Interactive crosshair + tooltip on hover
 *  - Price axis (Y) and time axis (X) labels
 *  - Auto-refresh every 60 seconds
 *  - Loading, error, and empty prompt states
 */

'use strict';

const API_BASE = 'https://api.coingecko.com/api/v3';

// ── State ────────────────────────────────────────────────────────────────────
const state = {
  coins: [],           // top 100 coins list
  selectedId: null,
  selectedName: '',
  selectedSymbol: '',
  selectedImg: '',
  days: 7,
  chartData: [],       // [{x: timestamp_ms, y: price}]
  refreshTimer: null,
  animFrame: null,
  hovering: false,
  hoverX: 0,
  hoverY: 0,
};

// ── DOM ──────────────────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);

const DOM = {
  selDisplay:     $('selected-coin-display'),
  selImg:         $('sel-img'),
  selName:        $('sel-name'),
  selSymbol:      $('sel-symbol'),
  dropdown:       $('coin-dropdown'),
  dropSearch:     $('dropdown-search'),
  coinList:       $('coin-list'),
  updateTime:     $('chart-update-time'),
  // Stat pills
  cpPrice:        $('cp-price'),
  cpChange:       $('cp-change'),
  cpMcap:         $('cp-mcap'),
  cpVol:          $('cp-vol'),
  // Chart area
  canvas:         $('price-chart'),
  chartLoading:   $('chart-loading'),
  chartError:     $('chart-error'),
  chartErrorMsg:  $('chart-error-msg'),
  chartPrompt:    $('chart-prompt'),
  chartRetry:     $('chart-retry'),
  tooltip:        $('chart-tooltip'),
  ttDate:         $('tt-date'),
  ttPrice:        $('tt-price'),
  crossX:         $('crosshair-x'),
  crossY:         $('crosshair-y'),
};

// ── Formatters ───────────────────────────────────────────────────────────────
function fmtPrice(n) {
  if (n == null) return '—';
  if (n < 0.001) return '$' + n.toFixed(8);
  if (n < 1)     return '$' + n.toFixed(6);
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtCompact(n) {
  if (n == null) return '—';
  if (n >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
  if (n >= 1e9)  return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6)  return '$' + (n / 1e6).toFixed(2) + 'M';
  return '$' + n.toLocaleString();
}

function fmtPct(n) {
  if (n == null) return '—';
  return (n >= 0 ? '+' : '') + n.toFixed(2) + '%';
}

function fmtDate(ts, days) {
  const d = new Date(ts);
  if (days <= 1) {
    return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: days > 90 ? '2-digit' : undefined });
}

// ── Chart States ─────────────────────────────────────────────────────────────
function showChartState(view) {
  // view: 'loading' | 'error' | 'prompt' | 'chart'
  DOM.chartLoading.style.display  = view === 'loading' ? 'flex' : 'none';
  DOM.chartError.style.display    = view === 'error'   ? 'flex' : 'none';
  DOM.chartPrompt.style.display   = view === 'prompt'  ? 'flex' : 'none';
  DOM.canvas.classList.toggle('hidden', view !== 'chart');
}

// ── Fetch Coin List ───────────────────────────────────────────────────────────
async function fetchCoinList() {
  try {
    const res = await fetch(
      `${API_BASE}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=100&page=1&sparkline=false`
    );
    if (!res.ok) throw new Error('Failed');
    const data = await res.json();
    state.coins = data;
    populateCoinList(data);
  } catch {
    // silently ignore; user can still type
  }
}

function populateCoinList(coins) {
  renderCoinListItems(coins);
}

function renderCoinListItems(coins) {
  DOM.coinList.innerHTML = coins.map(c => `
    <li class="coin-list-item ${c.id === state.selectedId ? 'selected' : ''}"
        data-id="${c.id}"
        data-name="${c.name}"
        data-symbol="${c.symbol.toUpperCase()}"
        data-img="${c.image}"
        data-price="${c.current_price}"
        data-change="${c.price_change_percentage_24h ?? 0}"
        data-mcap="${c.market_cap}"
        data-vol="${c.total_volume}">
      <span class="cli-rank">${c.market_cap_rank}</span>
      <img src="${c.image}" alt="${c.name}" loading="lazy" />
      <span class="cli-name">${c.name}</span>
      <span class="cli-sym">${c.symbol.toUpperCase()}</span>
    </li>
  `).join('');

  DOM.coinList.querySelectorAll('.coin-list-item').forEach(li => {
    li.addEventListener('click', () => {
      selectCoin({
        id:     li.dataset.id,
        name:   li.dataset.name,
        symbol: li.dataset.symbol,
        img:    li.dataset.img,
        price:  parseFloat(li.dataset.price),
        change: parseFloat(li.dataset.change),
        mcap:   parseFloat(li.dataset.mcap),
        vol:    parseFloat(li.dataset.vol),
      });
      closeDropdown();
    });
  });
}

// ── Dropdown ──────────────────────────────────────────────────────────────────
function openDropdown() {
  DOM.dropdown.classList.remove('hidden');
  DOM.selDisplay.classList.add('open');
  DOM.dropSearch.value = '';
  renderCoinListItems(state.coins);
  DOM.dropSearch.focus();
}

function closeDropdown() {
  DOM.dropdown.classList.add('hidden');
  DOM.selDisplay.classList.remove('open');
}

function toggleDropdown() {
  if (DOM.dropdown.classList.contains('hidden')) openDropdown();
  else closeDropdown();
}

DOM.selDisplay.addEventListener('click', toggleDropdown);

DOM.dropSearch.addEventListener('input', () => {
  const q = DOM.dropSearch.value.trim().toLowerCase();
  const filtered = q
    ? state.coins.filter(c =>
        c.name.toLowerCase().includes(q) ||
        c.symbol.toLowerCase().includes(q)
      )
    : state.coins;
  renderCoinListItems(filtered);
});

// Close when clicking outside
document.addEventListener('click', e => {
  if (!DOM.selDisplay.contains(e.target) && !DOM.dropdown.contains(e.target)) {
    closeDropdown();
  }
});

// ── Select Coin ───────────────────────────────────────────────────────────────
function selectCoin({ id, name, symbol, img, price, change, mcap, vol }) {
  state.selectedId     = id;
  state.selectedName   = name;
  state.selectedSymbol = symbol;
  state.selectedImg    = img;

  // Update selector display
  DOM.selImg.src                  = img;
  DOM.selImg.alt                  = name;
  DOM.selName.textContent         = name;
  DOM.selSymbol.textContent       = symbol;

  // Update stat pills
  DOM.cpPrice.textContent = fmtPrice(price);
  DOM.cpChange.textContent = fmtPct(change);
  DOM.cpChange.className = 'pill-value ' + (change >= 0 ? 'pos' : 'neg');
  DOM.cpMcap.textContent  = fmtCompact(mcap);
  DOM.cpVol.textContent   = fmtCompact(vol);

  // Update URL without reload
  const url = new URL(window.location.href);
  url.searchParams.set('id', id);
  url.searchParams.set('name', name);
  url.searchParams.set('symbol', symbol);
  window.history.replaceState({}, '', url);

  // Fetch chart
  fetchChartData();
}

// ── Fetch Chart Data ──────────────────────────────────────────────────────────
async function fetchChartData() {
  if (!state.selectedId) return;

  showChartState('loading');
  clearCrosshair();

  try {
    const res = await fetch(
      `${API_BASE}/coins/${state.selectedId}/market_chart?vs_currency=usd&days=${state.days}`
    );

    if (res.status === 429) throw new Error('Rate limit hit. Please wait a moment and retry.');
    if (!res.ok) throw new Error(`API error ${res.status}`);

    const json = await res.json();

    if (!json.prices || json.prices.length === 0) throw new Error('No price data returned.');

    // json.prices = [[timestamp_ms, price], ...]
    state.chartData = json.prices.map(([ts, price]) => ({ x: ts, y: price }));

    DOM.updateTime.textContent = 'Updated ' + new Date().toLocaleTimeString();

    drawChart();
    showChartState('chart');

    // Auto-refresh
    clearTimeout(state.refreshTimer);
    state.refreshTimer = setTimeout(fetchChartData, 60_000);

  } catch (err) {
    DOM.chartErrorMsg.textContent = err.message;
    showChartState('error');
  }
}

// ── Canvas Chart ──────────────────────────────────────────────────────────────

// Padding around the chart draw area (for axes)
const PAD = { top: 24, right: 24, bottom: 52, left: 80 };

function drawChart() {
  const canvas = DOM.canvas;
  const parent = canvas.parentElement;

  // Resize canvas to fill parent
  canvas.width  = parent.clientWidth;
  canvas.height = parent.clientHeight;

  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;

  const drawW = W - PAD.left - PAD.right;
  const drawH = H - PAD.top  - PAD.bottom;

  const data  = state.chartData;
  if (!data.length) return;

  const prices = data.map(d => d.y);
  const times  = data.map(d => d.x);
  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);
  const rangeP = maxP - minP || 1;
  const minT = times[0];
  const maxT = times[times.length - 1];
  const rangeT = maxT - minT || 1;

  const isUp = prices[prices.length - 1] >= prices[0];
  const lineColor   = isUp ? '#22c55e' : '#ef4444';
  const gradColorT  = isUp ? 'rgba(34,197,94,0.25)' : 'rgba(239,68,68,0.25)';
  const gradColorB  = 'rgba(0,0,0,0)';

  // Map data to canvas coords
  function toX(ts)    { return PAD.left + ((ts - minT) / rangeT) * drawW; }
  function toY(price) { return PAD.top  + (1 - (price - minP) / rangeP) * drawH; }

  ctx.clearRect(0, 0, W, H);

  // ── Y Axis gridlines + labels ──
  const yTicks = 6;
  ctx.font = '11px "Space Mono", monospace';
  ctx.textAlign = 'right';

  for (let i = 0; i <= yTicks; i++) {
    const price = minP + (i / yTicks) * rangeP;
    const y = toY(price);

    // Gridline
    ctx.beginPath();
    ctx.moveTo(PAD.left, y);
    ctx.lineTo(W - PAD.right, y);
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Label
    ctx.fillStyle = '#4a5568';
    ctx.fillText(fmtPriceShort(price), PAD.left - 8, y + 4);
  }

  // ── X Axis labels ──
  const xTicks = Math.min(6, data.length - 1);
  ctx.textAlign = 'center';

  for (let i = 0; i <= xTicks; i++) {
    const idx = Math.round((i / xTicks) * (data.length - 1));
    const d   = data[idx];
    const x   = toX(d.x);
    const y   = H - PAD.bottom + 20;

    ctx.fillStyle = '#4a5568';
    ctx.fillText(fmtDate(d.x, state.days), x, y);
  }

  // ── Gradient fill ──
  const grad = ctx.createLinearGradient(0, PAD.top, 0, PAD.top + drawH);
  grad.addColorStop(0, gradColorT);
  grad.addColorStop(1, gradColorB);

  ctx.beginPath();
  data.forEach((d, i) => {
    const x = toX(d.x);
    const y = toY(d.y);
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.lineTo(toX(data[data.length - 1].x), PAD.top + drawH);
  ctx.lineTo(toX(data[0].x), PAD.top + drawH);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // ── Price line ──
  ctx.beginPath();
  data.forEach((d, i) => {
    const x = toX(d.x);
    const y = toY(d.y);
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // ── Glow effect on line ──
  ctx.beginPath();
  data.forEach((d, i) => {
    const x = toX(d.x);
    const y = toY(d.y);
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 4;
  ctx.globalAlpha = 0.15;
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Store for hover
  canvas._toX    = toX;
  canvas._toY    = toY;
  canvas._data   = data;
  canvas._minP   = minP;
  canvas._maxP   = maxP;
  canvas._rangeP = rangeP;
  canvas._minT   = minT;
  canvas._maxT   = maxT;
  canvas._rangeT = rangeT;
  canvas._drawW  = drawW;
  canvas._drawH  = drawH;
  canvas._lineColor = lineColor;
}

// Short price format for Y axis
function fmtPriceShort(n) {
  if (n >= 1_000_000) return '$' + (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000)     return '$' + n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (n < 0.01)       return '$' + n.toFixed(6);
  return '$' + n.toFixed(2);
}

// ── Hover / Crosshair ─────────────────────────────────────────────────────────
function clearCrosshair() {
  DOM.tooltip.classList.add('hidden');
  DOM.crossX.classList.add('hidden');
  DOM.crossY.classList.add('hidden');
}

DOM.canvas.addEventListener('mousemove', e => {
  const canvas = DOM.canvas;
  if (!canvas._data || !canvas._data.length) return;

  const rect = canvas.getBoundingClientRect();
  const mx   = e.clientX - rect.left;
  const my   = e.clientY - rect.top;

  // Only react inside draw area
  if (mx < PAD.left || mx > canvas.width - PAD.right || my < PAD.top || my > canvas.height - PAD.bottom) {
    clearCrosshair();
    return;
  }

  // Find closest data point to mouse X
  const data   = canvas._data;
  const minT   = canvas._minT;
  const rangeT = canvas._rangeT;
  const drawW  = canvas._drawW;

  const tFraction = (mx - PAD.left) / drawW;
  const tTarget   = minT + tFraction * rangeT;

  let closest = data[0];
  let closestDist = Infinity;
  for (const d of data) {
    const dist = Math.abs(d.x - tTarget);
    if (dist < closestDist) { closestDist = dist; closest = d; }
  }

  const cx = canvas._toX(closest.x);
  const cy = canvas._toY(closest.y);

  // Position crosshair
  const areaRect = DOM.canvas.parentElement.getBoundingClientRect();
  const canRect  = canvas.getBoundingClientRect();
  const offsetLeft = canRect.left - areaRect.left;
  const offsetTop  = canRect.top  - areaRect.top;

  DOM.crossX.style.left = (offsetLeft + cx) + 'px';
  DOM.crossY.style.top  = (offsetTop  + cy) + 'px';
  DOM.crossX.classList.remove('hidden');
  DOM.crossY.classList.remove('hidden');

  // Tooltip
  DOM.ttDate.textContent  = fmtDate(closest.x, state.days);
  DOM.ttPrice.textContent = fmtPrice(closest.y);
  DOM.tooltip.classList.remove('hidden');

  // Position tooltip (keep inside bounds)
  const ttW = 140, ttH = 56;
  let ttLeft = cx + offsetLeft + 14;
  let ttTop  = cy + offsetTop  - ttH / 2;
  if (ttLeft + ttW > areaRect.width - 10) ttLeft = cx + offsetLeft - ttW - 14;
  if (ttTop < 8) ttTop = 8;
  if (ttTop + ttH > areaRect.height - 8) ttTop = areaRect.height - ttH - 8;

  DOM.tooltip.style.left = ttLeft + 'px';
  DOM.tooltip.style.top  = ttTop  + 'px';

  // Draw hover dot — only redraw base chart when the snapped point changes
  if (canvas._lastDotX !== cx || canvas._lastDotY !== cy) {
    canvas._lastDotX = cx;
    canvas._lastDotY = cy;
    drawChart(); // redraw base to erase previous dot
    const ctx = canvas.getContext('2d');
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fillStyle = canvas._lineColor;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
  }
});

DOM.canvas.addEventListener('mouseleave', () => {
  clearCrosshair();
  drawChart(); // clean redraw
});

// ── Range Buttons ────────────────────────────────────────────────────────────
document.querySelectorAll('.range-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.range-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.days = parseInt(btn.dataset.days, 10);
    if (state.selectedId) fetchChartData();
  });
});

// ── Retry ────────────────────────────────────────────────────────────────────
DOM.chartRetry.addEventListener('click', fetchChartData);

// ── Resize ───────────────────────────────────────────────────────────────────
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (state.chartData.length) drawChart();
  }, 120);
});

// ── Init ─────────────────────────────────────────────────────────────────────
async function init() {
  showChartState('prompt');

  // Load coin list
  await fetchCoinList();

  // Check URL params (coming from Market page)
  const params = new URLSearchParams(window.location.search);
  const paramId     = params.get('id');
  const paramName   = params.get('name');
  const paramSymbol = params.get('symbol');

  if (paramId && state.coins.length) {
    const coin = state.coins.find(c => c.id === paramId);
    if (coin) {
      selectCoin({
        id:     coin.id,
        name:   coin.name,
        symbol: coin.symbol.toUpperCase(),
        img:    coin.image,
        price:  coin.current_price,
        change: coin.price_change_percentage_24h ?? 0,
        mcap:   coin.market_cap,
        vol:    coin.total_volume,
      });
    } else if (paramId) {
      // Coin not in top 100 list but ID was passed — still select it
      selectCoin({
        id:     paramId,
        name:   paramName || paramId,
        symbol: paramSymbol || '',
        img:    '',
        price:  null,
        change: null,
        mcap:   null,
        vol:    null,
      });
    }
  } else {
    // Default: show Bitcoin
    const btc = state.coins.find(c => c.id === 'bitcoin');
    if (btc) {
      selectCoin({
        id:     btc.id,
        name:   btc.name,
        symbol: btc.symbol.toUpperCase(),
        img:    btc.image,
        price:  btc.current_price,
        change: btc.price_change_percentage_24h ?? 0,
        mcap:   btc.market_cap,
        vol:    btc.total_volume,
      });
    }
  }
}

document.addEventListener('DOMContentLoaded', init);