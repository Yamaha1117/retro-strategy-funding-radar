const REFERRALS = {
  "01.xyz": "https://01.xyz/ref/019d07a0-5684-77f7-ac3a-2a3d89eaf3a9",
  Variational: "https://omni.variational.io/?ref=OMNIRETRO",
  Ethereal: "https://app.ethereal.trade/?ref=LU2SX3YC7QG5",
  Extended: "https://app.extended.exchange/join/RETROSTRATEGY",
  Hyperliquid: "https://app.hyperliquid.xyz/join/DROPHUNTER",
  Lighter: "https://app.lighter.xyz/?referral=RETROSTRATEGY",
  Nado: "https://app.nado.xyz?join=wawcdkj",
  Pacifica: "https://app.pacifica.fi?referral=retrostrategy",
  GRVT: "https://grvt.io/?ref=RETROSTRAT",
};

const offers = [
  { exchange: "01.xyz", deal: "Points boost и ранний доступ через твою ссылку" },
  { exchange: "Variational", deal: "Points boost для Omni / Variational" },
  { exchange: "Ethereal", deal: "Реферальный boost для Ethereal farming" },
  { exchange: "Extended", deal: "Points boost и trading rewards через реферальную ссылку" },
  { exchange: "Hyperliquid", deal: "Referral rebate / points boost для трейдинга" },
  { exchange: "Lighter", deal: "Points boost и zero-fee trading offer" },
  { exchange: "Nado", deal: "Boost для Nado points и trading activity" },
  { exchange: "Pacifica", deal: "Points boost для Pacifica farming" },
  { exchange: "GRVT", deal: "Trader points boost через реферальную ссылку" },
];

const FALLBACK_EXCHANGES = Object.keys(REFERRALS);
const periodMultipliers = {
  "1h": 1,
  "8h": 8,
  "1d": 24,
  "1w": 24 * 7,
  "1m": 24 * 30,
};

const state = {
  period: "1h",
  selectedExchanges: new Set(),
  search: "",
  rates: [],
  sources: [],
  updatedAt: null,
};

const formatPercent = (value) => `${value >= 0 ? "+" : ""}${value.toFixed(4)}%`;
const formatAnnual = (value) => `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
const formatVolume = (value) => value > 0
  ? `$${Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value)}`
  : "--";

function getRates() {
  const multiplier = periodMultipliers[state.period];
  return state.rates.map((rate) => ({
    ...rate,
    funding: rate.funding * multiplier,
    annualized: rate.annualized,
  }));
}

function getAvailableExchanges() {
  const fromRates = [...new Set(state.rates.map((rate) => rate.exchange))];
  return fromRates.length ? fromRates : FALLBACK_EXCHANGES;
}

function getFilteredRates() {
  const selected = state.selectedExchanges;
  return getRates().filter((rate) => {
    const matchesExchange = selected.size === 0 || selected.has(rate.exchange);
    const term = state.search.trim().toLowerCase();
    const matchesSearch = !term || `${rate.market} ${rate.exchange}`.toLowerCase().includes(term);
    return matchesExchange && matchesSearch;
  });
}

function computeSpreads(rates) {
  const grouped = rates.reduce((acc, rate) => {
    acc[rate.market] = acc[rate.market] || [];
    acc[rate.market].push(rate);
    return acc;
  }, {});

  return Object.entries(grouped)
    .map(([market, items]) => {
      const longLeg = [...items].sort((a, b) => a.funding - b.funding)[0];
      const shortLeg = [...items].sort((a, b) => b.funding - a.funding)[0];
      return {
        market,
        longLeg,
        shortLeg,
        spread: shortLeg.funding - longLeg.funding,
      };
    })
    .filter((item) => item.longLeg.exchange !== item.shortLeg.exchange)
    .sort((a, b) => b.spread - a.spread);
}

function renderExchangeChips() {
  const container = document.querySelector("#exchanges");
  const selected = new Set(state.selectedExchanges);
  container.innerHTML = '<button class="exchange-chip active" type="button" data-exchange="all">All DEX</button>';

  getAvailableExchanges().forEach((exchange) => {
    const button = document.createElement("button");
    button.className = "exchange-chip";
    button.type = "button";
    button.dataset.exchange = exchange;
    button.textContent = exchange;
    container.appendChild(button);
  });

  state.selectedExchanges = new Set([...selected].filter((exchange) => getAvailableExchanges().includes(exchange)));
  updateExchangeChips();
}

function updateExchangeChips() {
  const selected = state.selectedExchanges;
  const selectedCount = document.querySelector("#selectedExchangeCount");
  const allButton = document.querySelector('[data-exchange="all"]');

  allButton.classList.toggle("active", selected.size === 0);
  document.querySelectorAll(".exchange-chip:not([data-exchange='all'])").forEach((chip) => {
    chip.classList.toggle("active", selected.has(chip.dataset.exchange));
  });

  selectedCount.textContent = selected.size === 0
    ? "All DEX selected"
    : `${selected.size} DEX selected`;
}

function renderTable(rates) {
  const table = document.querySelector("#ratesTable");
  table.innerHTML = rates
    .sort((a, b) => Math.abs(b.funding) - Math.abs(a.funding))
    .map((rate) => {
      const rateClass = rate.funding >= 0 ? "rate-positive" : "rate-negative";
      return `
        <tr>
          <td class="market-cell">${rate.market}</td>
          <td>${rate.exchange}</td>
          <td class="${rateClass}">${formatPercent(rate.funding)}</td>
          <td class="${rateClass}">${formatAnnual(rate.annualized)}</td>
          <td>${rate.next}</td>
          <td>${formatVolume(rate.volume)}</td>
          <td><a class="trade-link" href="${REFERRALS[rate.exchange]}" target="_blank" rel="noreferrer">Trade</a></td>
        </tr>
      `;
    })
    .join("");

  if (!rates.length) {
    table.innerHTML = '<tr><td colspan="7" class="empty-cell">Нет live-данных по выбранным фильтрам</td></tr>';
  }

  document.querySelector("#marketCount").textContent = `${rates.length} markets`;
}

function renderOpportunities(spreads) {
  const container = document.querySelector("#opportunityList");
  container.innerHTML = spreads.slice(0, 5).map((item) => `
    <div class="opportunity-card">
      <div class="opportunity-top">
        <strong>${item.market}</strong>
        <span class="rate-positive">${formatPercent(item.spread)}</span>
      </div>
      <div class="opportunity-bottom">
        <small>Long ${item.longLeg.exchange}</small>
        <small>Short ${item.shortLeg.exchange}</small>
      </div>
    </div>
  `).join("");

  if (!spreads.length) {
    container.innerHTML = '<div class="opportunity-card"><strong>Нет спредов</strong><small>Выбери минимум две DEX с одинаковыми рынками.</small></div>';
  }
}

function renderStats(rates, spreads) {
  const bestLong = [...rates].sort((a, b) => a.funding - b.funding)[0];
  const bestShort = [...rates].sort((a, b) => b.funding - a.funding)[0];
  document.querySelector("#bestLong").textContent = bestLong ? formatPercent(bestLong.funding) : "--%";
  document.querySelector("#bestShort").textContent = bestShort ? formatPercent(bestShort.funding) : "--%";
  document.querySelector("#bestSpread").textContent = spreads[0] ? formatPercent(spreads[0].spread) : "--%";
}

function renderStatus() {
  const liveCount = state.sources.filter((source) => source.status === "live").length;
  const totalCount = state.sources.length || FALLBACK_EXCHANGES.length;
  const hasLive = state.rates.length > 0;
  document.querySelector("#connectionState").textContent = hasLive
    ? `Live data: ${liveCount}/${totalCount} sources`
    : "Waiting for live data";

  const updatedAt = state.updatedAt ? new Date(state.updatedAt) : null;
  document.querySelector("#lastUpdated").textContent = updatedAt
    ? `Last update: ${updatedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
    : "Last update: --:--";
}

function renderOffers() {
  const grid = document.querySelector("#offerGrid");
  grid.innerHTML = offers.map((offer) => `
    <article class="offer-card">
      <div class="offer-art">${offer.exchange}</div>
      <div class="offer-body">
        <strong>${offer.deal}</strong>
        <a href="${REFERRALS[offer.exchange]}" target="_blank" rel="noreferrer">Открыть биржу</a>
      </div>
    </article>
  `).join("");
}

function drawChart(spreads) {
  const canvas = document.querySelector("#spreadChart");
  const ctx = canvas.getContext("2d");
  const rect = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.floor(rect.width * ratio);
  canvas.height = Math.floor(rect.height * ratio);
  ctx.scale(ratio, ratio);

  const width = rect.width;
  const height = rect.height;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#11141b";
  ctx.fillRect(0, 0, width, height);

  const values = spreads.length
    ? spreads.slice(0, 12).map((spread) => spread.spread)
    : [0, 0, 0, 0, 0, 0];

  const max = Math.max(...values);
  const min = Math.min(...values);
  const pad = 24;
  const xStep = (width - pad * 2) / Math.max(values.length - 1, 1);

  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i += 1) {
    const y = pad + ((height - pad * 2) / 4) * i;
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(width - pad, y);
    ctx.stroke();
  }

  ctx.beginPath();
  values.forEach((value, index) => {
    const x = pad + xStep * index;
    const y = height - pad - ((value - min) / (max - min || 1)) * (height - pad * 2);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = "#a6ff38";
  ctx.lineWidth = 3;
  ctx.stroke();

  const gradient = ctx.createLinearGradient(0, pad, 0, height - pad);
  gradient.addColorStop(0, "rgba(166,255,56,0.28)");
  gradient.addColorStop(1, "rgba(166,255,56,0)");
  ctx.lineTo(width - pad, height - pad);
  ctx.lineTo(pad, height - pad);
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();
}

function render() {
  const rates = getFilteredRates();
  const spreads = computeSpreads(rates);
  renderTable(rates);
  renderOpportunities(spreads);
  renderStats(rates, spreads);
  renderStatus();
  drawChart(spreads);
}

async function loadFunding() {
  document.querySelector("#connectionState").textContent = "Loading live data...";
  try {
    const response = await fetch("/api/funding", { cache: "no-store" });
    if (!response.ok) throw new Error(`API ${response.status}`);
    const data = await response.json();
    state.rates = data.rates || [];
    state.sources = data.sources || [];
    state.updatedAt = data.updatedAt;
    renderExchangeChips();
    render();
  } catch (error) {
    document.querySelector("#connectionState").textContent = "Live API unavailable";
    document.querySelector("#lastUpdated").textContent = error.message;
  }
}

document.querySelector("#exchanges").addEventListener("click", (event) => {
  const button = event.target.closest("[data-exchange]");
  if (!button) return;
  const exchange = button.dataset.exchange;
  if (exchange === "all") {
    state.selectedExchanges.clear();
  } else if (state.selectedExchanges.has(exchange)) {
    state.selectedExchanges.delete(exchange);
  } else {
    state.selectedExchanges.add(exchange);
  }
  updateExchangeChips();
  render();
});

document.querySelector("#periodControl").addEventListener("click", (event) => {
  const button = event.target.closest("[data-period]");
  if (!button) return;
  state.period = button.dataset.period;
  document.querySelectorAll(".segment").forEach((segment) => segment.classList.toggle("active", segment === button));
  render();
});

document.querySelector("#marketSearch").addEventListener("input", (event) => {
  state.search = event.target.value;
  render();
});

document.querySelector("#refreshButton").addEventListener("click", () => {
  loadFunding();
});

window.addEventListener("resize", () => render());

renderExchangeChips();
renderOffers();
render();
loadFunding();
setInterval(loadFunding, 30_000);
