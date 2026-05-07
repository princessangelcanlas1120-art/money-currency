/**
 * CryptoLens — app.js
 * IPT101 Final Project
 *
 * Uses CoinGecko Public API (no API key required):
 * https://www.coingecko.com/en/api/documentation
 *
 * Features:
 *  - Fetch top 50 coins with market data
 *  - USD / PHP currency toggle
 *  - Live search/filter
 *  - Sortable columns
 *  - Mini sparkline charts (7-day price trend)
 *  - USD ↔ PHP converter
 *  - Loading, error, and empty states
 *  - Auto-refresh every 60 seconds
 */

"use strict";

// ─── API Configuration ────────────────────────────────────────
const API_BASE = "https://api.coingecko.com/api/v3";

// ─── State ───────────────────────────────────────────────────
const state = {
  coins: [],          // raw API data
  filtered: [],       // after search filter
  currency: "usd",    // "usd" | "php"
  usdToPhp: 56,       // fallback exchange rate
  sortCol: "rank",    // current sort column
  sortDir: "asc",     // "asc" | "desc"
  refreshTimer: null,
};

// ─── DOM References ───────────────────────────────────────────
const $ = (id) => document.getElementById(id);

const DOM = {
  loadingState:   $("loading-state"),
  errorState:     $("error-state"),
  errorMessage:   $("error-message"),
  tableContainer: $("table-container"),
  coinsTbody:     $("coins-tbody"),
  searchInput:    $("search-input"),
  clearSearch:    $("clear-search"),
  updateTime:     $("update-time"),
  retryBtn:       $("retry-btn"),
  noResults:      $("no-results"),
  searchTerm:     $("search-term"),
  // Stats bar
  totalMcap:      $("total-mcap"),
  totalVol:       $("total-vol"),
  btcDom:         $("btc-dom"),
  activeCoins:    $("active-coins"),
  // Converter
  convUsd:        $("conv-usd"),
  convPhp:        $("conv-php"),
  convRate:       $("usd-php-rate"),
};

// ─── Utility: Number Formatting ───────────────────────────────
function formatCurrency(value, currency = "usd", compact = false) {
  if (value === null || value === undefined) return "—";
  const symbol = currency === "usd" ? "$" : "₱";
  const num = currency === "php" ? value * state.usdToPhp : value;

  if (compact) {
    if (Math.abs(num) >= 1e12) return `${symbol}${(num / 1e12).toFixed(2)}T`;
    if (Math.abs(num) >= 1e9)  return `${symbol}${(num / 1e9).toFixed(2)}B`;
    if (Math.abs(num) >= 1e6)  return `${symbol}${(num / 1e6).toFixed(2)}M`;
  }

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency === "php" ? "PHP" : "USD",
    minimumFractionDigits: num < 1 ? 6 : 2,
    maximumFractionDigits: num < 1 ? 6 : 2,
  }).format(num).replace("PHP", "₱");
}

function formatPercent(value) {
  if (value === null || value === undefined) return "—";
  const sign = value >= 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

function formatSupply(value, symbol) {
  if (!value) return "—";
  if (value >= 1e9) return `${(value / 1e9).toFixed(2)}B ${symbol.toUpperCase()}`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(2)}M ${symbol.toUpperCase()}`;
  return `${value.toLocaleString()} ${symbol.toUpperCase()}`;
}

// ─── UI State Helpers ─────────────────────────────────────────
function showLoading() {
  DOM.loadingState.classList.remove("hidden");
  DOM.errorState.classList.add("hidden");
  DOM.tableContainer.classList.add("hidden");
}

function showError(message) {
  DOM.loadingState.classList.add("hidden");
  DOM.errorState.classList.remove("hidden");
  DOM.tableContainer.classList.add("hidden");
  DOM.errorMessage.textContent = message;
  DOM.updateTime.textContent = "Failed to connect";
}

function showTable() {
  DOM.loadingState.classList.add("hidden");
  DOM.errorState.classList.add("hidden");
  DOM.tableContainer.classList.remove("hidden");
}

// ─── Global Market Stats ──────────────────────────────────────
async function fetchGlobalStats() {
  try {
    const res = await fetch(`${API_BASE}/global`);
    if (!res.ok) return;
    const { data } = await res.json();

    DOM.totalMcap.textContent = state.currency === "usd"
      ? `$${(data.total_market_cap.usd / 1e12).toFixed(2)}T`
      : `₱${(data.total_market_cap.usd * state.usdToPhp / 1e12).toFixed(2)}T`;

    DOM.totalVol.textContent = state.currency === "usd"
      ? `$${(data.total_volume.usd / 1e9).toFixed(2)}B`
      : `₱${(data.total_volume.usd * state.usdToPhp / 1e9).toFixed(2)}B`;

    DOM.btcDom.textContent = `${data.market_cap_percentage.btc.toFixed(1)}%`;
    DOM.activeCoins.textContent = data.active_cryptocurrencies.toLocaleString();
  } catch {
    // silently fail on stats
  }
}

// ─── Fetch Exchange Rate (USD → PHP) ─────────────────────────
async function fetchExchangeRate() {
  try {
    const phpRes = await fetch("https://open.er-api.com/v6/latest/USD");
    if (phpRes.ok) {
      const phpData = await phpRes.json();
      if (phpData.rates && phpData.rates.PHP) {
        state.usdToPhp = phpData.rates.PHP;
      }
    }
  } catch {
    // keep fallback rate (56)
  } finally {
    DOM.convRate.textContent = state.usdToPhp.toFixed(2);
  }
}

// ─── Fetch Coins ──────────────────────────────────────────────
async function fetchCoins() {
  try {
    const res = await fetch(
      `${API_BASE}/coins/markets?vs_currency=usd&order=market_cap_desc` +
      `&per_page=50&page=1&sparkline=true&price_change_percentage=24h`
    );

    if (!res.ok) {
      if (res.status === 429) throw new Error("Rate limit reached. Please wait a moment and retry.");
      if (res.status === 404) throw new Error("API endpoint not found (404). CoinGecko may have updated their API.");
      throw new Error(`API error: ${res.status} ${res.statusText}`);
    }

    const data = await res.json();

    if (!Array.isArray(data) || data.length === 0) {
      throw new Error("No data returned from API.");
    }

    state.coins = data;
    applyFilterAndSort();
    showTable();
    renderTable();

    // Update timestamp
    const now = new Date();
    DOM.updateTime.textContent = `Updated ${now.toLocaleTimeString()}`;

  } catch (err) {
    console.error("CryptoLens fetch error:", err);
    showError(err.message || "Unknown error occurred while fetching data.");
  }
}

// ─── Sorting ──────────────────────────────────────────────────
function sortCoins(coins) {
  const dir = state.sortDir === "asc" ? 1 : -1;
  return [...coins].sort((a, b) => {
    switch (state.sortCol) {
      case "rank":   return (a.market_cap_rank - b.market_cap_rank) * dir;
      case "price":  return ((a.current_price ?? 0) - (b.current_price ?? 0)) * dir;
      case "change": return ((a.price_change_percentage_24h ?? 0) - (b.price_change_percentage_24h ?? 0)) * dir;
      case "mcap":   return ((a.market_cap ?? 0) - (b.market_cap ?? 0)) * dir;
      default:       return 0;
    }
  });
}

function applyFilterAndSort() {
  const query = DOM.searchInput.value.trim().toLowerCase();
  let result = state.coins;

  if (query) {
    result = result.filter(c =>
      c.name.toLowerCase().includes(query) ||
      c.symbol.toLowerCase().includes(query)
    );
  }

  state.filtered = sortCoins(result);
}

// ─── Sparkline Mini Chart ─────────────────────────────────────
function drawSparkline(canvas, prices, isPositive) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  if (!prices || prices.length < 2) return;

  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const range = max - min || 1;
  const step = w / (prices.length - 1);

  const color = isPositive ? "#22c55e" : "#ef4444";

  // Draw gradient fill
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, isPositive ? "rgba(34,197,94,0.3)" : "rgba(239,68,68,0.3)");
  grad.addColorStop(1, "rgba(0,0,0,0)");

  ctx.beginPath();
  prices.forEach((p, i) => {
    const x = i * step;
    const y = h - ((p - min) / range) * h;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Draw line
  ctx.beginPath();
  prices.forEach((p, i) => {
    const x = i * step;
    const y = h - ((p - min) / range) * h;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

// ─── Render Table ─────────────────────────────────────────────
function renderTable() {
  const coins = state.filtered;
  const tbody = DOM.coinsTbody;

  // No results
  if (coins.length === 0) {
    tbody.innerHTML = "";
    DOM.noResults.classList.remove("hidden");
    DOM.searchTerm.textContent = DOM.searchInput.value;
    return;
  }

  DOM.noResults.classList.add("hidden");

  tbody.innerHTML = coins.map((coin, i) => {
    const change = coin.price_change_percentage_24h;
    const changeClass = change >= 0 ? "positive" : "negative";
    const priceStr = formatCurrency(coin.current_price, state.currency);
    const mcapStr  = formatCurrency(coin.market_cap, state.currency, true);
    const volStr   = formatCurrency(coin.total_volume, state.currency, true);
    const supplyStr = formatSupply(coin.circulating_supply, coin.symbol);

    return `
      <tr style="animation-delay: ${i * 0.02}s">
        <td class="td-rank">${coin.market_cap_rank}</td>
        <td class="td-coin">
          <a class="coin-cell" href="chart.html?id=${coin.id}&name=${encodeURIComponent(coin.name)}&symbol=${coin.symbol.toUpperCase()}" title="View ${coin.name} chart">
            <img class="coin-img" src="${coin.image}" alt="${coin.name}" loading="lazy" />
            <div>
              <span class="coin-name">${coin.name}</span>
              <span class="coin-symbol">${coin.symbol}</span>
            </div>
          </a>
        </td>
        <td class="td-price">${priceStr}</td>
        <td class="td-change ${changeClass}">${formatPercent(change)}</td>
        <td>${mcapStr}</td>
        <td>${volStr}</td>
        <td>${supplyStr}</td>
        <td class="sparkline-cell">
          <canvas class="spark-canvas" data-id="${coin.id}" width="90" height="36"></canvas>
        </td>
      </tr>
    `;
  }).join("");

  // Draw sparklines
  coins.forEach(coin => {
    const canvas = document.querySelector(`.spark-canvas[data-id="${coin.id}"]`);
    if (canvas && coin.sparkline_in_7d?.price) {
      const isPos = (coin.price_change_percentage_24h ?? 0) >= 0;
      drawSparkline(canvas, coin.sparkline_in_7d.price, isPos);
    }
  });
}

// ─── Sort Handlers ────────────────────────────────────────────
function initSortHeaders() {
  document.querySelectorAll("th.sortable").forEach(th => {
    th.addEventListener("click", () => {
      const col = th.dataset.col;
      if (state.sortCol === col) {
        state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
      } else {
        state.sortCol = col;
        state.sortDir = col === "change" ? "desc" : "asc";
      }

      // Update header styles
      document.querySelectorAll("th.sortable").forEach(h => {
        h.classList.remove("active-sort");
        h.querySelector(".sort-arrow").textContent = "↕";
      });
      th.classList.add("active-sort");
      th.querySelector(".sort-arrow").textContent = state.sortDir === "asc" ? "↑" : "↓";

      applyFilterAndSort();
      renderTable();
    });
  });
}

// ─── Currency Toggle ──────────────────────────────────────────
function initCurrencyToggle() {
  document.querySelectorAll(".cur-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".cur-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.currency = btn.dataset.currency;
      fetchGlobalStats();
      if (state.coins.length) {
        applyFilterAndSort();
        renderTable();
      }
      updateConverter();
    });
  });
}

// ─── Search ───────────────────────────────────────────────────
function initSearch() {
  let debounceTimer;
  DOM.searchInput.addEventListener("input", () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      applyFilterAndSort();
      renderTable();
    }, 250);
  });

  DOM.clearSearch.addEventListener("click", () => {
    DOM.searchInput.value = "";
    applyFilterAndSort();
    renderTable();
    DOM.searchInput.focus();
  });
}

// ─── PHP Converter ────────────────────────────────────────────
function updateConverter() {
  const usd = parseFloat(DOM.convUsd.value);
  if (!isNaN(usd) && usd >= 0) {
    DOM.convPhp.value = (usd * state.usdToPhp).toFixed(2);
  } else {
    DOM.convPhp.value = "";
  }
}

function initConverter() {
  DOM.convUsd.addEventListener("input", updateConverter);
  // Set initial rate display
  DOM.convRate.textContent = state.usdToPhp.toFixed(2);
}

// ─── Retry Button ─────────────────────────────────────────────
function initRetry() {
  DOM.retryBtn.addEventListener("click", () => {
    showLoading();
    fetchCoins();
  });
}

// ─── Auto Refresh ─────────────────────────────────────────────
function startAutoRefresh() {
  if (state.refreshTimer) clearInterval(state.refreshTimer);
  state.refreshTimer = setInterval(() => {
    fetchCoins();
    fetchGlobalStats();
  }, 60_000); // every 60 seconds
}

// ─── Bootstrap ───────────────────────────────────────────────
async function init() {
  showLoading();
  initSortHeaders();
  initCurrencyToggle();
  initSearch();
  initConverter();
  initRetry();

  // Fetch exchange rate first (for converter)
  await fetchExchangeRate();

  // Fetch coins and global stats concurrently
  await Promise.all([
    fetchCoins(),
    fetchGlobalStats(),
  ]);

  startAutoRefresh();
}

// Run when DOM is ready
document.addEventListener("DOMContentLoaded", init);
