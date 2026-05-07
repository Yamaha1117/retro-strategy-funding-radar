const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT || 4173);
const ROOT = __dirname;
const CACHE_MS = 30_000;
const REQUEST_TIMEOUT_MS = 8_000;

const REFRESHED_EVERY_MS = 30_000;
const SYMBOLS = ["BTC", "ETH", "SOL", "HYPE", "ENA"];

let fundingCache = {
  updatedAt: null,
  nextRefreshAt: null,
  rates: [],
  sources: [],
};

function annualizedFromHourly(hourlyPercent) {
  return hourlyPercent * 24 * 365;
}

function compactMarket(symbol) {
  return `${symbol}-PERP`;
}

function minutesUntil(timestamp) {
  if (!timestamp) return "--";
  const ms = timestamp instanceof Date ? timestamp.getTime() : Number(timestamp);
  if (!Number.isFinite(ms)) return "--";
  const minutes = Math.max(0, Math.round((ms - Date.now()) / 60_000));
  return `${minutes}m`;
}

function numberOrZero(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value && Array.isArray(value.data)) return value.data;
  if (value && Array.isArray(value.result)) return value.result;
  if (value && Array.isArray(value.r)) return value.r;
  return [];
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        "accept": "application/json",
        "user-agent": "RetroStrategyFundingRadar/1.0",
        ...(options.headers || {}),
      },
    });

    const text = await response.text();
    if (!response.ok) {
      throw new Error(`${response.status} ${text.slice(0, 120)}`);
    }
    return text ? JSON.parse(text) : null;
  } finally {
    clearTimeout(timeout);
  }
}

async function sourceResult(name, loader) {
  const startedAt = Date.now();
  try {
    const rates = await loader();
    return {
      name,
      status: rates.length ? "live" : "empty",
      count: rates.length,
      latencyMs: Date.now() - startedAt,
      rates,
    };
  } catch (error) {
    return {
      name,
      status: "error",
      count: 0,
      latencyMs: Date.now() - startedAt,
      error: error.message,
      rates: [],
    };
  }
}

async function loadHyperliquid() {
  const payload = await fetchJson("https://api.hyperliquid.xyz/info", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "metaAndAssetCtxs" }),
  });

  const [meta, contexts] = payload;
  const markets = meta.universe || [];
  return markets
    .map((market, index) => {
      const ctx = contexts[index] || {};
      const symbol = market.name;
      if (!SYMBOLS.includes(symbol) || market.isDelisted) return null;
      const hourlyPercent = numberOrZero(ctx.funding) * 100;
      return {
        market: compactMarket(symbol),
        exchange: "Hyperliquid",
        funding: hourlyPercent,
        annualized: annualizedFromHourly(hourlyPercent),
        next: minutesUntil(Math.ceil(Date.now() / 3_600_000) * 3_600_000),
        volume: numberOrZero(ctx.dayNtlVlm),
        source: "live",
      };
    })
    .filter(Boolean);
}

async function load01() {
  const [info, live] = await Promise.all([
    fetchJson("https://zo-mainnet.n1.xyz/info"),
    fetchJson("https://zo-mainnet.n1.xyz/markets/live"),
  ]);
  const idToSymbol = new Map((info.markets || []).map((market) => [market.marketId, market.symbol.replace("USD", "")]));

  return (live.markets || [])
    .map((market) => {
      const symbol = idToSymbol.get(market.marketId);
      if (!SYMBOLS.includes(symbol)) return null;
      const hourlyPercent = numberOrZero(market.perpetuals?.projectedFundingRate) * 100;
      return {
        market: compactMarket(symbol),
        exchange: "01.xyz",
        funding: hourlyPercent,
        annualized: annualizedFromHourly(hourlyPercent),
        next: minutesUntil(new Date(market.perpetuals?.nextFundingTime)),
        volume: numberOrZero(market.perpetuals?.openInterest) * numberOrZero(market.indexPrice),
        source: "live",
      };
    })
    .filter(Boolean);
}

async function loadExtended() {
  const payload = await fetchJson("https://api.starknet.extended.exchange/api/v1/info/markets");
  return asArray(payload)
    .filter((market) => market.type === "PERPETUAL" && market.active && SYMBOLS.includes(market.assetName))
    .map((market) => {
      const hourlyPercent = numberOrZero(market.marketStats?.fundingRate) * 100;
      return {
        market: compactMarket(market.assetName),
        exchange: "Extended",
        funding: hourlyPercent,
        annualized: annualizedFromHourly(hourlyPercent),
        next: minutesUntil(market.marketStats?.nextFundingRate),
        volume: numberOrZero(market.marketStats?.dailyVolume),
        source: "live",
      };
    });
}

async function loadLighter() {
  const payload = await fetchJson("https://mainnet.zklighter.elliot.ai/api/v1/funding-rates");
  return (payload.funding_rates || [])
    .filter((rate) => rate.exchange === "lighter" && SYMBOLS.includes(rate.symbol))
    .map((rate) => {
      const hourlyPercent = numberOrZero(rate.rate) * 100;
      return {
        market: compactMarket(rate.symbol),
        exchange: "Lighter",
        funding: hourlyPercent,
        annualized: annualizedFromHourly(hourlyPercent),
        next: minutesUntil(Math.ceil(Date.now() / 3_600_000) * 3_600_000),
        volume: 0,
        source: "live",
      };
    });
}

async function loadPacifica() {
  const rows = await Promise.all(SYMBOLS.map(async (symbol) => {
    const payload = await fetchJson(`https://api.pacifica.fi/api/v1/funding_rate/history?symbol=${symbol}&limit=1`);
    const latest = payload.data?.[0];
    if (!latest) return null;
    const hourlyPercent = numberOrZero(latest.next_funding_rate || latest.funding_rate) * 100;
    return {
      market: compactMarket(symbol),
      exchange: "Pacifica",
      funding: hourlyPercent,
      annualized: annualizedFromHourly(hourlyPercent),
      next: minutesUntil(Math.ceil(Date.now() / 3_600_000) * 3_600_000),
      volume: 0,
      source: "live",
    };
  }));
  return rows.filter(Boolean);
}

async function loadEthereal() {
  const payload = await fetchJson("https://api.ethereal.trade/v1/product");
  return asArray(payload)
    .filter((product) => product.status === "ACTIVE" && SYMBOLS.includes(product.baseTokenName))
    .map((product) => {
      const hourlyPercent = numberOrZero(product.fundingRate1h) * 100;
      return {
        market: compactMarket(product.baseTokenName),
        exchange: "Ethereal",
        funding: hourlyPercent,
        annualized: annualizedFromHourly(hourlyPercent),
        next: minutesUntil(Math.ceil(Date.now() / 3_600_000) * 3_600_000),
        volume: numberOrZero(product.volume24h) * numberOrZero(product.markPrice || product.oraclePrice),
        source: "live",
      };
    });
}

async function loadVariational() {
  const payload = await fetchJson("https://omni-client-api.prod.ap-northeast-1.variational.io/metadata/stats");
  return (payload.listings || [])
    .filter((listing) => SYMBOLS.includes(listing.ticker))
    .map((listing) => {
      const intervalHours = Math.max(1, numberOrZero(listing.funding_interval_s) / 3600 || 1);
      const hourlyPercent = numberOrZero(listing.funding_rate) * 100 / intervalHours;
      return {
        market: compactMarket(listing.ticker),
        exchange: "Variational",
        funding: hourlyPercent,
        annualized: annualizedFromHourly(hourlyPercent),
        next: minutesUntil(Math.ceil(Date.now() / (intervalHours * 3_600_000)) * intervalHours * 3_600_000),
        volume: numberOrZero(listing.volume_24h),
        source: "live",
      };
    });
}

async function loadGRVT() {
  const rows = await Promise.all(SYMBOLS.map(async (symbol) => {
    const payload = await fetchJson("https://market-data.grvt.io/full/v1/ticker", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instrument: `${symbol}_USDT_Perp` }),
    });
    const ticker = payload.result;
    if (!ticker) return null;
    const intervalHours = Math.max(1, numberOrZero(ticker.funding_interval_hours) || 1);
    const hourlyPercent = numberOrZero(ticker.funding_rate) / intervalHours;
    return {
      market: compactMarket(symbol),
      exchange: "GRVT",
      funding: hourlyPercent,
      annualized: annualizedFromHourly(hourlyPercent),
      next: minutesUntil(Number(ticker.next_funding_time || 0) / 1_000_000),
      volume: numberOrZero(ticker.buy_volume_24h_q) + numberOrZero(ticker.sell_volume_24h_q),
      source: "live",
    };
  }));
  return rows.filter(Boolean);
}

async function loadNado() {
  const symbolsPayload = await fetchJson("https://gateway.prod.nado.xyz/v1/query?type=symbols", {
    headers: { "accept-encoding": "gzip, br, deflate" },
  });
  const symbols = symbolsPayload.data?.symbols || {};
  const selected = Object.values(symbols)
    .filter((item) => item.type === "perp" && SYMBOLS.includes(item.symbol.replace("-PERP", "")));
  const productIds = selected.map((item) => item.product_id);
  if (!productIds.length) return [];

  const fundingPayload = await fetchJson("https://archive.prod.nado.xyz/v1", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "accept-encoding": "gzip, br, deflate",
    },
    body: JSON.stringify({ funding_rates: { product_ids: productIds } }),
  });

  return selected
    .map((item) => {
      const symbol = item.symbol.replace("-PERP", "");
      const funding = fundingPayload[String(item.product_id)];
      if (!funding) return null;
      const hourlyPercent = (numberOrZero(funding.funding_rate_x18) / 1e18) * 100 / 24;
      return {
        market: compactMarket(symbol),
        exchange: "Nado",
        funding: hourlyPercent,
        annualized: annualizedFromHourly(hourlyPercent),
        next: minutesUntil(Math.ceil(Date.now() / 3_600_000) * 3_600_000),
        volume: 0,
        source: "live",
      };
    })
    .filter(Boolean);
}

const SOURCES = [
  ["Hyperliquid", loadHyperliquid],
  ["01.xyz", load01],
  ["Extended", loadExtended],
  ["Lighter", loadLighter],
  ["Pacifica", loadPacifica],
  ["Ethereal", loadEthereal],
  ["Variational", loadVariational],
  ["GRVT", loadGRVT],
  ["Nado", loadNado],
];

async function refreshFunding() {
  const results = await Promise.all(SOURCES.map(([name, loader]) => sourceResult(name, loader)));
  const rates = results.flatMap((result) => result.rates)
    .sort((a, b) => a.market.localeCompare(b.market) || a.exchange.localeCompare(b.exchange));

  fundingCache = {
    updatedAt: new Date().toISOString(),
    nextRefreshAt: new Date(Date.now() + REFRESHED_EVERY_MS).toISOString(),
    rates,
    sources: results.map(({ rates: _rates, ...meta }) => meta),
  };

  return fundingCache;
}

async function getFunding() {
  if (!fundingCache.updatedAt || Date.now() - new Date(fundingCache.updatedAt).getTime() > CACHE_MS) {
    return refreshFunding();
  }
  return fundingCache;
}

function sendJson(response, data, status = 200) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(data));
}

function serveStatic(request, response) {
  const url = new URL(request.url, `http://${request.headers.host}`);
  const safePath = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
  const requestedPath = safePath === "/" ? "/index.html" : safePath;
  const filePath = path.join(ROOT, requestedPath);

  if (!filePath.startsWith(ROOT)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      response.writeHead(404);
      response.end("Not found");
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentTypes = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".svg": "image/svg+xml",
      ".jpeg": "image/jpeg",
      ".jpg": "image/jpeg",
      ".png": "image/png",
      ".md": "text/markdown; charset=utf-8",
    };

    response.writeHead(200, {
      "content-type": contentTypes[ext] || "application/octet-stream",
    });
    response.end(content);
  });
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);

  if (url.pathname === "/api/funding") {
    try {
      sendJson(response, await getFunding());
    } catch (error) {
      sendJson(response, { error: error.message, ...fundingCache }, 500);
    }
    return;
  }

  serveStatic(request, response);
});

server.listen(PORT, () => {
  console.log(`Retro Strategy Funding Radar running at http://localhost:${PORT}`);
  refreshFunding().catch((error) => {
    console.error("Initial funding refresh failed:", error);
  });
});
