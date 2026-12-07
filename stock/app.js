/* 红利量化助手：个人用、安卓优先的 PWA。
 * 数据直接从前端请求腾讯日线/行情（带 CORS），不需要后端。
 * 不推送、不自动交易。
 */

const SYMBOLS = [
  {
    code: "sh515080", short: "515080", name: "中证红利ETF",
    type: "ETF", divTtm: 0.07, divLabel: "TTM 0.07",
    plan: true
  },
  {
    code: "sh600177", short: "600177", name: "雅戈尔",
    type: "STOCK", divTtm: 0.56, divLabel: "2025 0.44 / TTM 0.56"
  },
  {
    code: "sh510880", short: "510880", name: "上证红利ETF",
    type: "ETF"
  },
  {
    code: "sh512890", short: "512890", name: "红利低波ETF",
    type: "ETF"
  },
  {
    code: "sh510300", short: "510300", name: "沪深300ETF",
    type: "ETF"
  },
  {
    code: "sh513390", short: "513390", name: "纳指100ETF博时",
    type: "ETF"
  },
  {
    code: "sh518880", short: "518880", name: "黄金ETF",
    type: "ETF", hidden: true
  },
  {
    code: "sh511880", short: "511880", name: "银华日利",
    type: "ETF", hidden: true
  }
];

const PLAN = { cash: 100000, core: 0.7, rsiPeriod: 6, oversold: 20, overbought: 70 };
const DEFAULT_POSITION = { account: 100000, entry: 1.536, stop: 1.498, risk: 1, max: 30, lot: 100 };
const POS_KEY = "hongli_position_v1";
const CHAN_CODES = new Set(["515080", "600177", "510880", "512890", "510300", "513390"]);
const BASKET_CODES = new Set(["515080", "510880", "512890", "510300", "513390"]);
const FUND_CODES = new Set(["515080", "600177", "513390"]);
const BASKET_CACHE_PREFIX = "hongli_basket_v1_";
const FUND_CACHE_PREFIX = "hongli_fund_v1_";
const BREADTH_CACHE_KEY = "hongli_breadth_v1";
const EXPECTANCY_KEY = "hongli_expectancy_v1";
const DEFAULT_EXPECTANCY = { win: 55, avgWin: 1.0, avgLoss: 1.0, cost: 0.2, trades: 20 };

/* ETF 轮动：60 日动量，周度调仓，正动量才持有，不足名额转防守资产 */
const ROTATION = {
  pool: ["sh515080", "sh512890", "sh510300", "sh518880"],
  safe: "sh511880",
  lookback: 60,
  topN: 2
};
const CACHE_PREFIX = "hongli_quant_v1_";
const CHAN_CACHE_PREFIX = "hongli_chan_v1_";
const REFRESH_MS = 15 * 60 * 1000;

const state = {
  items: [],
  chan: {},
  basket: {},
  fund: {},
  breadth: null,
  position: null,
  loading: false,
  lastUpdated: 0,
  installPrompt: null,
  fromCache: false
};

const $ = (id) => document.getElementById(id);

function escapeHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function fmt(v, d) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return "--";
  return Number(v).toFixed(d === undefined ? 2 : d);
}

function fmtPct(v, d) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return "--";
  const n = Number(v);
  return (n >= 0 ? "+" : "") + n.toFixed(d === undefined ? 2 : d) + "%";
}

function fmtAmount(v) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return "--";
  const n = Number(v);
  if (Math.abs(n) >= 10000) return (n / 10000).toFixed(2) + " 亿";
  return n.toFixed(0) + " 万";
}

function changeClass(v) {
  if (!Number.isFinite(Number(v)) || Number(v) === 0) return "flat";
  return Number(v) > 0 ? "up" : "down";
}

function scoreClass(v) {
  if (!Number.isFinite(Number(v))) return "bad";
  if (Number(v) >= 70) return "good";
  if (Number(v) >= 45) return "mid";
  return "bad";
}

function readCache(code) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + code);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || !Array.isArray(obj.bars) || obj.bars.length < 80) return null;
    return obj;
  } catch (e) {
    return null;
  }
}

function saveCache(code, bars, quote) {
  try {
    localStorage.setItem(CACHE_PREFIX + code, JSON.stringify({
      ts: Date.now(), bars, quote: quote || null
    }));
  } catch (e) {
    /* 手机存储满时忽略 */
  }
}

function readChanCache(short) {
  try {
    const raw = localStorage.getItem(CHAN_CACHE_PREFIX + short);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function saveChanCache(short, data) {
  try {
    localStorage.setItem(CHAN_CACHE_PREFIX + short, JSON.stringify(data));
  } catch (e) {
    /* ignore */
  }
}

async function fetchChan(short) {
  const res = await fetch("data/chan_" + short + ".json", { cache: "no-store" });
  if (!res.ok) throw new Error("缠论 JSON HTTP " + res.status);
  return await res.json();
}

function readBasketCache(short) {
  try {
    const raw = localStorage.getItem(BASKET_CACHE_PREFIX + short);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function saveBasketCache(short, data) {
  try {
    localStorage.setItem(BASKET_CACHE_PREFIX + short, JSON.stringify(data));
  } catch (e) { /* ignore */ }
}

async function fetchBasket(short) {
  const res = await fetch("data/basket_" + short + ".json", { cache: "no-store" });
  if (!res.ok) throw new Error("篮子 JSON HTTP " + res.status);
  return await res.json();
}

function readFundCache(short) {
  try {
    const raw = localStorage.getItem(FUND_CACHE_PREFIX + short);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function saveFundCache(short, data) {
  try {
    localStorage.setItem(FUND_CACHE_PREFIX + short, JSON.stringify(data));
  } catch (e) { /* ignore */ }
}

async function fetchFund(short) {
  const res = await fetch("data/fund_" + short + ".json", { cache: "no-store" });
  if (!res.ok) throw new Error("基本面 JSON HTTP " + res.status);
  return await res.json();
}

function readBreadthCache() {
  try {
    const raw = localStorage.getItem(BREADTH_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

async function fetchBreadth() {
  const res = await fetch("data/breadth.json", { cache: "no-store" });
  if (!res.ok) throw new Error("广度 JSON HTTP " + res.status);
  return await res.json();
}

/* ---------------- 数据源 ---------------- */

async function fetchBars(code) {
  const url = "https://proxy.finance.qq.com/ifzqgtimg/appstock/app/fqkline/get?param=" +
    code + ",day,,,640,qfq";
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error("日线 HTTP " + res.status);
  const json = await res.json();
  const node = json && json.data && json.data[code];
  const rows = node && (node.qfqday || node.day);
  if (!rows || !rows.length) throw new Error("没有日线数据");
  return rows.map((r) => ({
    date: String(r[0]),
    open: Number(r[1]),
    close: Number(r[2]),
    high: Number(r[3]),
    low: Number(r[4]),
    volume: Number(r[5]) || 0
  })).filter((b) => Number.isFinite(b.close) && b.close > 0);
}

async function fetchQuote(code) {
  const res = await fetch("https://qt.gtimg.cn/q=" + encodeURIComponent(code), { cache: "no-store" });
  if (!res.ok) throw new Error("行情 HTTP " + res.status);
  const buf = await res.arrayBuffer();
  let text;
  try { text = new TextDecoder("gbk").decode(buf); }
  catch (e) { text = new TextDecoder().decode(buf); }
  const m = text.match(/="([^"]*)"/);
  const f = (m ? m[1] : text).split("~");
  const num = (i) => {
    const v = Number(f[i]);
    return Number.isFinite(v) ? v : null;
  };
  return {
    price: num(3), prev: num(4), open: num(5), volume: num(6),
    time: f[30] || "", change: num(31), pct: num(32),
    high: num(33), low: num(34), amount: num(37), turnover: num(38),
    pe: num(39), amplitude: num(43), floatCap: num(44), totalCap: num(45),
    pb: num(46), volumeRatio: num(49), nav: num(78), premium: num(80)
  };
}

/* ---------------- 计算 ---------------- */

function rsiTrigger(closes, period, target) {
  if (!closes || closes.length <= period) return { price: null, dropPct: null };
  let g = 0;
  let l = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) g += d; else l -= d;
  }
  g /= period;
  l /= period;
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    g = (g * (period - 1) + Math.max(d, 0)) / period;
    l = (l * (period - 1) + Math.max(-d, 0)) / period;
  }
  const rsi = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  const last = closes[closes.length - 1];
  if (rsi <= target) return { price: last, dropPct: 0, rsi, already: true };
  const rs = target / (100 - target);
  const drop = (period - 1) * g / rs - (period - 1) * l;
  return { price: last - drop, dropPct: -drop / last * 100, rsi, already: false };
}

function satState(rsiValues) {
  let state = 0;
  let lastChange = null;
  for (let i = 1; i < rsiValues.length; i++) {
    const v = rsiValues[i];
    if (v === null || !Number.isFinite(v)) continue;
    let next = state;
    if (v < PLAN.oversold) next = 1;
    else if (v > PLAN.overbought) next = 0;
    if (next !== state) {
      state = next;
      lastChange = { index: i, side: next ? "buy" : "sell", rsi: v };
    }
  }
  return { state, lastChange };
}

function analyze(bars, quote, meta) {
  const s = techPrepare(bars);
  const i = bars.length - 1;
  const t = techScoreAt(i, s, null);
  const closes = bars.map((b) => b.close);
  const ma = (p) => btRollingMean(closes, p)[i];

  const rsi6 = s.rsi6[i];
  const rsi14 = s.rsi14[i];
  const sat = satState(s.rsi6);
  const trigger = rsiTrigger(closes, PLAN.rsiPeriod, PLAN.oversold);

  const price = quote && Number.isFinite(quote.price) ? quote.price : closes[i];
  const prev = quote && Number.isFinite(quote.prev) ? quote.prev : (closes[i - 1] || price);
  const changePct = quote && Number.isFinite(quote.pct) ? quote.pct : (price / prev - 1) * 100;

  const slice = (n) => bars.slice(Math.max(0, bars.length - n));
  const low20 = Math.min.apply(null, slice(20).map((b) => b.low));
  const high20 = Math.max.apply(null, slice(20).map((b) => b.high));
  const low60 = Math.min.apply(null, slice(60).map((b) => b.low));
  const high60 = Math.max.apply(null, slice(60).map((b) => b.high));
  const closeLow60 = Math.min.apply(null, slice(60).map((b) => b.close));
  const closeHigh60 = Math.max.apply(null, slice(60).map((b) => b.close));
  const high252 = Math.max.apply(null, slice(242).map((b) => b.high));
  const low252 = Math.min.apply(null, slice(242).map((b) => b.low));

  const divYield = meta.divTtm ? (meta.divTtm / price * 100) : null;

  return {
    meta, bars, quote, scoreData: t, series: s,
    latestDate: bars[i].date,
    price, changePct,
    closes60: closes.slice(-60),
    rsi6, rsi14,
    ma5: ma(5), ma10: ma(10), ma20: ma(20), ma60: ma(60),
    ma120: ma(120), ma250: ma(250),
    low20, high20, low60, high60, closeLow60, closeHigh60,
    high252, low252, divYield,
    satState: sat.state,
    lastChange: sat.lastChange ? {
      date: bars[sat.lastChange.index].date,
      side: sat.lastChange.side,
      close: bars[sat.lastChange.index].close,
      rsi: sat.lastChange.rsi
    } : null,
    trigger
  };
}

/* ---------------- 绘图 ---------------- */

function sparkline(values) {
  if (!values || values.length < 2) return "";
  const w = 320;
  const h = 64;
  const pad = 4;
  const min = Math.min.apply(null, values);
  const max = Math.max.apply(null, values);
  const range = max - min || 1;
  const pts = values.map((v, idx) => {
    const x = pad + idx * (w - pad * 2) / (values.length - 1);
    const y = h - pad - (v - min) / range * (h - pad * 2);
    return [x, y];
  });
  const d = pts.map((p, idx) => (idx ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  const area = d + " L " + (w - pad) + " " + (h - pad) + " L " + pad + " " + (h - pad) + " Z";
  const up = values[values.length - 1] >= values[0];
  const color = up ? "#34d399" : "#f87171";
  return '<svg viewBox="0 0 ' + w + " " + h + '" preserveAspectRatio="none" class="spark-svg">' +
    '<path d="' + area + '" fill="' + color + '22"></path>' +
    '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linejoin="round"></path>' +
    "</svg>";
}

/* ---------------- 均值回归 / ETF 轮动 ---------------- */

function rollingStd(values, period) {
  if (values.length < period) return null;
  const slice = values.slice(-period);
  const mean = slice.reduce((a, b) => a + b, 0) / period;
  const variance = slice.reduce((a, b) => a + (b - mean) * (b - mean), 0) / period;
  return Math.sqrt(variance);
}

function bollLast(closes, period, k) {
  const p = period || 20;
  const mult = k || 2;
  if (closes.length < p) return { mid: null, upper: null, lower: null, pctB: null };
  const slice = closes.slice(-p);
  const mid = slice.reduce((a, b) => a + b, 0) / p;
  const sd = rollingStd(slice, p) || 0;
  const upper = mid + mult * sd;
  const lower = mid - mult * sd;
  const close = closes[closes.length - 1];
  const width = upper - lower;
  return { mid, upper, lower, pctB: width > 0 ? (close - lower) / width : 0.5 };
}

function adxLast(bars, period) {
  const p = period || 14;
  const n = bars.length;
  if (n < p * 2 + 2) return { adx: null, plusDI: null, minusDI: null };
  const tr = [];
  const pdm = [];
  const mdm = [];
  for (let i = 1; i < n; i++) {
    const cur = bars[i];
    const prev = bars[i - 1];
    const up = cur.high - prev.high;
    const down = prev.low - cur.low;
    tr.push(Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close)));
    pdm.push(up > down && up > 0 ? up : 0);
    mdm.push(down > up && down > 0 ? down : 0);
  }
  let atr = 0;
  let plus = 0;
  let minus = 0;
  for (let i = 0; i < p; i++) {
    atr += tr[i];
    plus += pdm[i];
    minus += mdm[i];
  }
  atr /= p;
  plus /= p;
  minus /= p;
  let adx = null;
  let dxSum = 0;
  let dxCount = 0;
  for (let i = p; i < tr.length; i++) {
    atr = (atr * (p - 1) + tr[i]) / p;
    plus = (plus * (p - 1) + pdm[i]) / p;
    minus = (minus * (p - 1) + mdm[i]) / p;
    const pdi = atr ? 100 * plus / atr : 0;
    const mdi = atr ? 100 * minus / atr : 0;
    const dx = (pdi + mdi) ? 100 * Math.abs(pdi - mdi) / (pdi + mdi) : 0;
    if (i < p * 2) {
      dxSum += dx;
      dxCount += 1;
    } else {
      adx = adx === null ? dxSum / Math.max(1, dxCount) : (adx * (p - 1) + dx) / p;
    }
  }
  const pdi = atr ? 100 * plus / atr : 0;
  const mdi = atr ? 100 * minus / atr : 0;
  return {
    adx: adx === null ? dxSum / Math.max(1, dxCount) : adx,
    plusDI: pdi,
    minusDI: mdi
  };
}

function meanReversionSignal(a) {
  const s = a.series;
  const i = a.bars.length - 1;
  const close = a.price;
  const boll = bollLast(a.bars.map((b) => b.close), 20, 2);
  const adx = adxLast(a.bars, 14);
  const rsi6 = s.rsi6[i];
  const k = s.k[i];
  const d = s.d[i];
  const j = s.j[i];
  const prevK = i > 0 ? s.k[i - 1] : null;
  const prevD = i > 0 ? s.d[i - 1] : null;
  const atr = s.atr14[i];
  const strongBear = adx.adx !== null && adx.adx >= 28 && adx.plusDI !== null &&
    adx.minusDI !== null && adx.minusDI > adx.plusDI;
  const oversold = (rsi6 !== null && rsi6 < 30) ||
    (j !== null && j < 15) ||
    (boll.pctB !== null && boll.pctB <= 0.10);
  const nearOversold = (rsi6 !== null && rsi6 < 35) ||
    (j !== null && j < 22) ||
    (boll.pctB !== null && boll.pctB <= 0.15);
  const lowGolden = k !== null && d !== null && prevK !== null && prevD !== null &&
    k > d && prevK <= prevD && Math.min(k, d) < 40;
  let status = "观望";
  let tone = "";
  if (strongBear) {
    status = "不参与（强空头）";
    tone = "sell";
  } else if (oversold && lowGolden) {
    status = "触发";
    tone = "buy";
  } else if (oversold) {
    status = "接近（等金叉）";
  } else if (nearOversold) {
    status = "观察区";
  } else if (rsi6 !== null && rsi6 > 70) {
    status = "过热，不追";
    tone = "sell";
  }
  const stop = atr ? close - 2 * atr : null;
  const target = boll.mid;
  const rr = stop && target && close > stop ? (target - close) / (close - stop) : null;
  return { status, tone, boll, adx, rsi6, k, d, j, lowGolden, oversold, nearOversold, strongBear, stop, target, rr };
}

function rotationData() {
  const byCode = new Map(state.items.map((it) => [it.meta.code, it]));
  const rows = ROTATION.pool.map((code) => {
    const it = byCode.get(code);
    if (!it || !it.analysis || !it.bars) return null;
    const closes = it.bars.map((b) => b.close);
    if (closes.length <= ROTATION.lookback) return null;
    const last = closes.length - 1;
    const ret = closes[last] / closes[last - ROTATION.lookback] - 1;
    const daily = [];
    for (let i = Math.max(1, last - 20); i <= last; i++) daily.push(closes[i] / closes[i - 1] - 1);
    const vol = daily.length > 2
      ? Math.sqrt(daily.reduce((acc, x) => acc + x * x, 0) / daily.length) * Math.sqrt(252)
      : null;
    return {
      code, short: it.meta.short, name: it.meta.name,
      ret, vol, close: closes[last], date: it.bars[last].date
    };
  }).filter(Boolean).sort((a, b) => b.ret - a.ret);

  const selected = rows.filter((r) => r.ret > 0).slice(0, ROTATION.topN);
  const safeItem = byCode.get(ROTATION.safe);
  let safe = null;
  if (safeItem && safeItem.analysis) {
    const closes = safeItem.bars.map((b) => b.close);
    const last = closes.length - 1;
    safe = {
      code: ROTATION.safe, short: safeItem.meta.short, name: safeItem.meta.name,
      ret: last > ROTATION.lookback ? closes[last] / closes[last - ROTATION.lookback] - 1 : null,
      close: closes[last], date: safeItem.bars[last].date
    };
  }
  return { rows, selected, safe, fillSafe: selected.length < ROTATION.topN };
}

/* ---------------- 仓位计算 ---------------- */

function loadSavedPosition() {
  try {
    const raw = localStorage.getItem(POS_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (!p || !Number.isFinite(+p.account) || !Number.isFinite(+p.entry) ||
        !Number.isFinite(+p.stop)) return null;
    return p;
  } catch (e) {
    return null;
  }
}

function positionDefaults(a) {
  const base = Object.assign({}, DEFAULT_POSITION);
  if (a) {
    const atrPct = a.scoreData && a.scoreData.indicators ? a.scoreData.indicators.atr_pct : null;
    base.entry = Number(a.price.toFixed(3));
    base.stop = Number((a.price - (atrPct ? a.price * atrPct / 100 * 2 : a.price * 0.03)).toFixed(3));
    if (base.stop >= base.entry) base.stop = Number((base.entry * 0.97).toFixed(3));
  }
  return base;
}

function positionCardHtml(planItem) {
  const a = planItem && planItem.analysis;
  const p = state.position || positionDefaults(a);
  return '<section class="card calc">' +
    '<div class="plan-head"><div><h2>仓位计算</h2><small>A股 / ETF · 100 份/手 · 不自动交易</small></div>' +
    '<span class="pill">风险优先</span></div>' +
    '<div class="calc-grid">' +
    '<label>本金<input id="posAccount" type="number" step="1000" value="' + p.account + '"></label>' +
    '<label>入场价<input id="posEntry" type="number" step="0.001" value="' + p.entry + '"></label>' +
    '<label>止损价<input id="posStop" type="number" step="0.001" value="' + p.stop + '"></label>' +
    '<label>单笔风险 %<input id="posRisk" type="number" step="0.1" value="' + p.risk + '"></label>' +
    '<label>单票上限 %<input id="posMax" type="number" step="1" value="' + p.max + '"></label>' +
    '<label>每手份数<input id="posLot" type="number" step="100" value="' + p.lot + '"></label>' +
    "</div>" +
    '<button id="posCalcBtn" class="calc-btn" type="button">计算仓位</button>' +
    '<div id="posResult" class="pos-result"></div>' +
    '<p class="plan-note">ETF 免印花税/过户费，佣金按万 2.5、最低 5 元估算；结果不构成建议。</p>' +
    "</section>";
}

function calcPositionFromForm() {
  const account = Number($("posAccount").value);
  const entry = Number($("posEntry").value);
  const stop = Number($("posStop").value);
  const riskPct = Number($("posRisk").value);
  const maxPct = Number($("posMax").value);
  const lot = Math.max(1, Math.floor(Number($("posLot").value) || 100));
  const out = $("posResult");
  if (!out) return;
  if (!(account > 0) || !(entry > 0) || !(stop > 0) || stop >= entry ||
      !(riskPct > 0) || !(maxPct > 0)) {
    out.innerHTML = '<div class="warn-line">请输入有效参数：止损价必须低于入场价。</div>';
    return;
  }

  const perShareRisk = entry - stop;
  const riskBudget = account * riskPct / 100;
  const maxValue = account * maxPct / 100;
  const byRisk = Math.floor(riskBudget / perShareRisk / lot) * lot;
  const byPosition = Math.floor(maxValue / entry / lot) * lot;
  const byCash = Math.floor(account / entry / lot) * lot;
  let shares = Math.max(0, Math.min(byRisk, byPosition, byCash));

  const feeOf = (qty) => qty > 0 ? Math.max(5, qty * entry * 0.00025) : 0;
  while (shares > 0 && shares * entry + feeOf(shares) > account) shares -= lot;
  const fee = feeOf(shares);
  const value = shares * entry;
  const actualRisk = shares * perShareRisk;
  const actualRiskPct = account ? actualRisk / account * 100 : 0;
  const lots = Math.floor(shares / lot);

  let binding = "风险预算";
  if (shares === byPosition && byPosition <= byRisk && byPosition <= byCash) binding = "单票上限";
  else if (shares === byCash && byCash <= byRisk && byCash <= byPosition) binding = "现金上限";

  state.position = { account, entry, stop, risk: riskPct, max: maxPct, lot };
  try { localStorage.setItem(POS_KEY, JSON.stringify(state.position)); } catch (e) { /* ignore */ }

  out.innerHTML = '<div class="pos-grid">' +
    '<div><span>建议买入</span><b>' + lots.toLocaleString("zh-CN") + " 手</b></div>" +
    '<div><span>持仓市值</span><b>' + fmt(value, 0) + "</b></div>" +
    '<div><span>实际风险</span><b>' + fmt(actualRisk, 0) + " (" + fmt(actualRiskPct, 2) + "%)</b></div>" +
    '<div><span>约束</span><b>' + binding + "</b></div>" +
    "</div>" +
    '<p class="plan-note">约 ' + shares.toLocaleString("zh-CN") + " 份 · 每股风险 " + fmt(perShareRisk, 3) + " (" + fmt(perShareRisk / entry * 100, 2) +
    "%) · 风险预算 " + fmt(riskBudget, 0) + " · 买入费用约 " + fmt(fee, 2) +
    " · 现金占用约 " + fmt(value + fee, 0) + "。</p>";
}

function setupPositionCalculator() {
  const btn = $("posCalcBtn");
  if (!btn) return;
  btn.addEventListener("click", calcPositionFromForm);
  calcPositionFromForm();
}

/* ---------------- 渲染 ---------------- */

function kpi(label, value) {
  return '<div class="kpi"><span>' + escapeHtml(label) + "</span><b>" + escapeHtml(value) + "</b></div>";
}

function detailRow(label, value) {
  return '<div class="detail-row"><span>' + escapeHtml(label) + "</span><b>" + escapeHtml(value) + "</b></div>";
}

function planHtml(item) {
  const a = item && item.analysis;
  const sat = a ? a.satState : null;
  const trig = a && a.trigger && Number.isFinite(a.trigger.price) ? a.trigger.price : null;
  const status = sat === 1 ? "持仓" : sat === 0 ? "空仓" : "--";
  const statusColor = sat === 1 ? "var(--green)" : "var(--amber)";
  const note = sat === 1
    ? "卫星已持仓，等待 RSI6 > 70 卖出；核心仓继续持有。"
    : (a && a.trigger && a.trigger.already
      ? "RSI6 已低于 20，卫星可买入；买入后等 RSI6 > 70 卖出。"
      : "卫星空仓，等待 RSI6 < 20；参考触发价 " + (trig ? fmt(trig, 3) : "--") + "。");

  return '<section class="card plan">' +
    '<div class="plan-head"><div><h2>70 / 30 核心-卫星</h2><small>本金 10 万 · 不推送 · 不自动交易</small></div>' +
    '<span class="pill ' + (sat === 1 ? "ok" : "warn") + '">RSI6 ' + (a ? fmt(a.rsi6, 1) : "--") + "</span></div>" +
    '<div class="plan-grid">' +
    '<div class="plan-cell"><span>核心</span><b>7.0 万</b><small>长期持有，分红再投</small></div>' +
    '<div class="plan-cell"><span>卫星</span><b>3.0 万</b><small>RSI6 &lt;20 买 / &gt;70 卖</small></div>' +
    '<div class="plan-cell"><span>卫星状态</span><b style="color:' + statusColor + '">' + status + "</b><small>" +
    (sat === 1 ? "等 RSI6 &gt; 70" : "等 RSI6 &lt; 20") + "</small></div>" +
    "</div>" +
    '<p class="plan-note">' + escapeHtml(note) + "</p>" +
    (a && a.lastChange
      ? '<p class="plan-note">最近信号：' + escapeHtml(a.lastChange.date) + " " +
        (a.lastChange.side === "buy" ? "买入" : "卖出") + "，收盘 " + fmt(a.lastChange.close, 3) +
        "，RSI6 " + fmt(a.lastChange.rsi, 1) + "。</p>"
      : "") +
    "</section>";
}

function meanReversionHtml(a) {
  const m = meanReversionSignal(a);
  const pctB = m.boll.pctB === null ? "--" : fmt(m.boll.pctB * 100, 0) + "%";
  const adxTxt = m.adx.adx === null ? "--" : fmt(m.adx.adx, 1) +
    (m.adx.adx < 20 ? " 震荡" : (m.adx.adx >= 28 && m.adx.minusDI > m.adx.plusDI ? " 强空头" : " 趋势"));
  const kdjTxt = (m.k === null || m.d === null) ? "--" : fmt(m.k, 0) + "/" + fmt(m.d, 0);
  const actionable = !m.status.includes("过热") && !m.status.includes("不参与") &&
    (m.rr === null || m.rr > 0.1);
  const stopTxt = actionable && m.stop ? fmt(m.stop, 3) : "不适用";
  const targetTxt = actionable && m.target ? fmt(m.target, 3) : "不适用";
  const rrTxt = actionable && m.rr !== null ? fmt(m.rr, 2) : "--";
  const toneClass = m.tone === "buy" ? " buy" : (m.tone === "sell" ? " sell" : "");
  return '<div class="mean-box' + toneClass + '">' +
    '<div class="mean-head"><b>均值回归</b><span class="pill ' + (m.tone === "buy" ? "ok" : (m.tone === "sell" ? "err" : "")) +
    '">' + escapeHtml(m.status) + "</span></div>" +
    '<div class="mean-grid">' +
    '<span>ADX14 <b>' + adxTxt + "</b></span>" +
    '<span>布林 %B <b>' + pctB + "</b></span>" +
    '<span>RSI6 <b>' + fmt(m.rsi6, 1) + "</b></span>" +
    '<span>KDJ <b>' + kdjTxt + "</b></span>" +
    "</div>" +
    '<p>参考止损 <b>' + stopTxt + "</b> · 目标 <b>" + targetTxt +
    "</b> · 盈亏比 <b>" + rrTxt + "</b></p>" +
    "</div>";
}

function chanHtml(short) {
  const c = state.chan[short];
  if (!c) return "";
  const posLabel = { below: "中枢下方", inside: "中枢内", above: "中枢上方" }[c.position] || "--";
  const z = c.last_zs;
  const zsTxt = z ? fmt(z.low, 3) + " – " + fmt(z.high, 3) : "--";
  const zsState = z ? (z.is_sure ? "确认" : "未确认") : "--";
  const b = c.latest_confirmed_bsp;
  const latest = c.latest_bsp;
  const unconfirmed = latest && !latest.is_sure && (!b || latest.date !== b.date);
  const bi = c.last_bi;
  const biTxt = bi ? (bi.direction === "up" ? "向上" : "向下") + " " + bi.start + "→" + bi.end : "--";
  const counts = c.counts || {};
  const bspTxt = b
    ? b.date + " " + (b.is_buy ? "买" : "卖") + " " + b.type + " @" + fmt(b.price, 3)
    : "暂无确认买卖点";
  const unconfirmedTxt = unconfirmed
    ? '<div class="warn-line">⚠ 未确认：' + latest.date + " " + (latest.is_buy ? "买" : "卖") + " " +
      latest.type + " @" + fmt(latest.price, 3) + "，可能随新K线消失</div>"
    : "";
  return '<div class="chan-box">' +
    '<div class="mean-head"><b>缠论结构</b><span class="pill">' + escapeHtml(c.asof || "--") + "</span></div>" +
    '<div class="chan-line">最新确认：<b>' + escapeHtml(bspTxt) + "</b></div>" +
    '<div class="chan-grid">' +
    '<span>中枢 <b>' + zsTxt + "</b></span>" +
    '<span>位置 <b>' + posLabel + " · " + zsState + "</b></span>" +
    '<span>上一笔 <b>' + escapeHtml(biTxt) + "</b></span>" +
    '<span>结构 <b>' + fmt(counts.bi, 0) + "笔 / " + fmt(counts.seg, 0) + "段 / " + fmt(counts.zs, 0) + "中枢</b></span>" +
    "</div>" + unconfirmedTxt +
    '<p>缠论买卖点会重绘；只把 is_sure=true 当参考，不构成建议。</p>' +
    "</div>";
}

function basketHtml(short) {
  const b = state.basket[short];
  if (!b) return "";
  const br = b.breadth || {};
  const sh = b.shares || {};
  const sectors = (b.sectors || []).slice(0, 3)
    .map((s) => s.name + " " + fmt(s.weight, 1) + "%").join(" · ");
  const breadthTxt = br.weighted_above_ma20 === null || br.weighted_above_ma20 === undefined
    ? "海外成分股，暂无 A 股 breadth"
    : fmt(br.weighted_above_ma20, 1) + "% 前十大在 MA20 上";
  const sharesTxt = sh.change_pct === null || sh.change_pct === undefined
    ? "暂无"
    : fmtPct(sh.change_pct, 1) + "（" + (sh.date || "--") + "）";
  const rows = (b.holdings || []).slice(0, 10).map((h, idx) => {
    const ma = h.above_ma20 === null || h.above_ma20 === undefined ? "--" : (h.above_ma20 ? "↑" : "↓");
    const ret = h.ret20 === null || h.ret20 === undefined ? "--" : fmtPct(h.ret20, 1);
    return '<div class="basket-row"><span>' + (idx + 1) + "</span><b>" +
      escapeHtml(h.name) + "</b><span>" + fmt(h.weight, 2) + "%</span><span>" +
      escapeHtml(h.industry || "--") + "</span><span>" + ma + " / " + ret + "</span></div>";
  }).join("");
  return '<div class="basket-box">' +
    '<div class="mean-head"><b>篮子层</b><span class="pill">' + escapeHtml(b.asof || "--") + "</span></div>" +
    '<div class="basket-grid">' +
    '<span>前十大 <b>' + fmt(b.top10_weight, 1) + "%</b></span>" +
    '<span>集中度 HHI <b>' + fmt(b.hhi, 0) + "</b></span>" +
    '<span>breadth <b>' + breadthTxt + "</b></span>" +
    '<span>份额 QoQ <b>' + sharesTxt + "</b></span>" +
    "</div>" +
    '<div class="basket-sectors">行业：' + escapeHtml(sectors || "--") + "</div>" +
    "<details><summary>前十大持仓</summary>" +
    '<div class="basket-table"><div class="basket-head"><span>#</span><span>名称</span><span>权重</span><span>行业</span><span>MA20 / 20日</span></div>' +
    rows + "</div></details>" +
    '<p>仅统计前十大；前十大之外的成分和 ETF 溢价同样会影响价格。</p>' +
    "</div>";
}

function fundHtml(short) {
  const f = state.fund[short];
  if (!f) return "";
  const isEtf = f.type === "ETF";
  const metrics = [];
  if (isEtf) {
    metrics.push(["溢价", f.premium === null || f.premium === undefined ? "--" : fmtPct(f.premium, 2)]);
    metrics.push(["规模", f.fund_size ? fmt(f.fund_size, 1) + " 亿" : "--"]);
    metrics.push(["跟踪误差", f.tracking_error === null || f.tracking_error === undefined ? "--" : fmt(f.tracking_error, 2) + "%"]);
    metrics.push(["股息率", f.dividend_yield_ttm === null || f.dividend_yield_ttm === undefined ? "--" : fmt(f.dividend_yield_ttm, 2) + "%"]);
  } else {
    metrics.push(["PE", fmt(f.pe, 2)]);
    metrics.push(["PB", fmt(f.pb, 2)]);
    metrics.push(["股息率", f.dividend_yield_ttm === null || f.dividend_yield_ttm === undefined ? "--" : fmt(f.dividend_yield_ttm, 2) + "%"]);
    metrics.push(["DPS(TTM)", fmt(f.dps_ttm, 3)]);
  }
  const fin = (f.financials || []).slice(0, 3).map((r) =>
    '<div class="fund-row"><span>' + escapeHtml(r.period) + "</span><span>营收 " +
    fmt(r.revenue, 2) + "亿</span><span>净利 " + fmt(r.profit, 2) + "亿</span><span>同比 " +
    fmtPct(r.profit_yoy, 1) + "</span><span>ROE " + fmt(r.roe, 1) + "%</span></div>"
  ).join("");
  const divs = (f.dividends || []).slice(0, 3).map((d) =>
    '<div class="fund-row"><span>' + escapeHtml(d.date) + "</span><span>每份 " +
    fmt(d.dps, 3) + "</span><span>" + escapeHtml(d.plan || "") + "</span></div>"
  ).join("");
  return '<div class="fund-box">' +
    '<div class="mean-head"><b>基本面</b><span class="pill">' + escapeHtml(f.asof || "--") + "</span></div>" +
    '<div class="fund-grid">' + metrics.map(([k, v]) =>
      "<span>" + k + " <b>" + v + "</b></span>").join("") + "</div>" +
    (isEtf
      ? '<p>管理人 ' + escapeHtml(f.manager || "--") + " · 跟踪 " + escapeHtml(f.tracking_index || "--") +
        " · 费率 " + escapeHtml(f.fee || "--") + "</p>"
      : "") +
    (fin ? "<details><summary>最近财报</summary>" + fin + "</details>" : "") +
    (divs ? "<details><summary>最近分红</summary>" + divs + "</details>" : "") +
    "</div>";
}

function breadthHtml() {
  const b = state.breadth;
  if (!b) return "";
  const label = b.up_ratio <= 20 ? "普跌" : b.up_ratio >= 80 ? "普涨" : "分化";
  const cls = b.up_ratio <= 20 ? "err" : b.up_ratio >= 80 ? "ok" : "warn";
  const top = (b.top_gainers || []).slice(0, 3).map((s) =>
    escapeHtml(s.name) + " " + fmtPct(s.pct, 1)).join(" · ");
  const bottom = (b.top_losers || []).slice(0, 3).map((s) =>
    escapeHtml(s.name) + " " + fmtPct(s.pct, 1)).join(" · ");
  return '<section class="card breadth">' +
    '<div class="plan-head"><div><h2>市场广度</h2><small>全 A 快照 · 涨跌家数/涨跌停/成交额</small></div>' +
    '<span class="pill ' + cls + '">' + label + "</span></div>" +
    '<div class="breadth-grid">' +
    '<div><span>上涨 / 下跌</span><b>' + fmt(b.up, 0) + " / " + fmt(b.down, 0) + "</b></div>" +
    '<div><span>上涨占比</span><b>' + fmt(b.up_ratio, 1) + "%</b></div>" +
    '<div><span>涨停≈ / 跌停≈</span><b>' + fmt(b.limit_up_approx, 0) + " / " + fmt(b.limit_down_approx, 0) + "</b></div>" +
    '<div><span>中位涨跌</span><b>' + fmtPct(b.median_pct, 2) + "</b></div>" +
    '<div><span>成交额</span><b>' + fmt(b.total_amount_yi, 0) + " 亿</b></div>" +
    '<div><span>覆盖</span><b>' + fmt(b.coverage, 0) + " 只</b></div>" +
    "</div>" +
    '<p class="plan-note">领涨：' + (top || "--") + "<br>领跌：" + (bottom || "--") +
    "<br>" + escapeHtml(b.source || "") + "</p>" +
    "</section>";
}

function pctRank(values, current) {
  const vals = values.filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v)));
  if (!vals.length || current === null || current === undefined) return null;
  let count = 0;
  for (const v of vals) if (Number(v) <= Number(current)) count += 1;
  return count / vals.length * 100;
}

function crowdingData(item) {
  const a = item && item.analysis;
  if (!a) return null;
  const q = a.quote || {};
  const premium = q.nav && q.nav > 0 ? (a.price / q.nav - 1) * 100 : null;
  const closed = a.bars.map((b) => b.close);
  const last = closed.length - 1;
  const vols = a.bars.slice(-250).map((b) => b.volume);
  const avg5 = a.bars.slice(-5).reduce((s, b) => s + b.volume, 0) / 5;
  const volPct = pctRank(vols, avg5);
  const rsiVals = (a.series.rsi6 || []).slice(-250);
  const rsiPct = pctRank(rsiVals, a.rsi6);
  const rets = [];
  for (let i = Math.max(21, last - 249); i <= last; i++) {
    if (closed[i - 20] > 0) rets.push(closed[i] / closed[i - 20] - 1);
  }
  const ret20 = last >= 20 ? closed[last] / closed[last - 20] - 1 : null;
  const retPct = pctRank(rets, ret20);

  let score = 35;
  if (premium !== null) {
    if (premium > 5) score += 40;
    else if (premium > 2) score += 22;
    else if (premium > 0.5) score += 8;
    else if (premium < -2) score -= 5;
  }
  if (volPct !== null) score += volPct > 90 ? 15 : volPct > 75 ? 8 : volPct < 25 ? -5 : 0;
  if (rsiPct !== null) score += rsiPct > 90 ? 12 : rsiPct > 75 ? 6 : rsiPct < 25 ? -6 : 0;
  if (retPct !== null) score += retPct > 90 ? 10 : retPct > 75 ? 5 : retPct < 25 ? -5 : 0;
  score = Math.max(0, Math.min(100, score));
  let label = score >= 65 ? "拥挤" : score >= 40 ? "正常" : "冷清";
  if (premium !== null && premium > 5) label = "高溢价";
  return { premium, volPct, rsiPct, retPct, ret20, score, label };
}

function crowdingHtml() {
  const rows = state.items.filter((it) => !it.meta.hidden && it.meta.type === "ETF" && it.analysis)
    .map((it) => {
      const c = crowdingData(it);
      if (!c) return "";
      const cls = c.label === "高溢价" || c.label === "拥挤" ? "err" : c.label === "正常" ? "warn" : "ok";
      return '<div class="crowd-row">' +
        '<span class="rot-name">' + escapeHtml(it.meta.short) + "<small>" + escapeHtml(it.meta.name) + "</small></span>" +
        '<span class="' + (c.premium > 2 ? "warn-line" : "") + '">' + (c.premium === null ? "--" : fmtPct(c.premium, 1)) + "</span>" +
        '<span>' + (c.retPct === null ? "--" : fmt(c.retPct, 0) + "%") + "</span>" +
        '<span>' + (c.volPct === null ? "--" : fmt(c.volPct, 0) + "%") + "</span>" +
        '<span>' + (c.rsiPct === null ? "--" : fmt(c.rsiPct, 0) + "%") + "</span>" +
        '<span class="pill ' + cls + '">' + c.label + "</span>" +
        "</div>";
    }).join("");
  if (!rows) return "";
  return '<section class="card crowd">' +
    '<div class="plan-head"><div><h2>拥挤层</h2><small>溢价优先 · 成交额/RSI/20日分位</small></div>' +
    '<span class="pill">分位 0–100</span></div>' +
    '<div class="crowd-head"><span>标的</span><span>溢价</span><span>20日分位</span><span>量分位</span><span>RSI分位</span><span>状态</span></div>' +
    rows +
    '<p class="plan-note">溢价 &gt;5% 直接回避；2–5% 减半；高溢价不是技术买点。分位越高越拥挤。</p>' +
    "</section>";
}

function loadExpectancy() {
  try {
    const raw = localStorage.getItem(EXPECTANCY_KEY);
    if (!raw) return Object.assign({}, DEFAULT_EXPECTANCY);
    return Object.assign({}, DEFAULT_EXPECTANCY, JSON.parse(raw));
  } catch (e) {
    return Object.assign({}, DEFAULT_EXPECTANCY);
  }
}

function expectancyCardHtml() {
  const e = loadExpectancy();
  return '<section class="card expectancy">' +
    '<div class="plan-head"><div><h2>短线期望值</h2><small>扣完成本后是否值得做</small></div>' +
    '<span class="pill">E = pW − (1−p)L − C</span></div>' +
    '<div class="calc-grid">' +
    '<label>胜率 %<input id="expWin" type="number" step="1" value="' + e.win + '"></label>' +
    '<label>平均盈利 %<input id="expWinAmt" type="number" step="0.1" value="' + e.avgWin + '"></label>' +
    '<label>平均亏损 %<input id="expLossAmt" type="number" step="0.1" value="' + e.avgLoss + '"></label>' +
    '<label>单次成本 %<input id="expCost" type="number" step="0.05" value="' + e.cost + '"></label>' +
    '<label>每年交易次数<input id="expTrades" type="number" step="1" value="' + e.trades + '"></label>' +
    "</div>" +
    '<button id="expCalcBtn" class="calc-btn" type="button">计算期望</button>' +
    '<div id="expResult" class="pos-result"></div>' +
    '<p class="plan-note">单笔赚不等于有 edge；至少看几十到上百笔样本。</p>' +
    "</section>";
}

function calcExpectancy() {
  const win = Number($("expWin").value) / 100;
  const avgWin = Number($("expWinAmt").value) / 100;
  const avgLoss = Number($("expLossAmt").value) / 100;
  const cost = Number($("expCost").value) / 100;
  const trades = Number($("expTrades").value);
  const out = $("expResult");
  if (!out) return;
  if (!(win > 0 && win < 1) || !(avgWin > 0) || !(avgLoss > 0) || cost < 0) {
    out.innerHTML = '<div class="warn-line">请输入有效参数：胜率 0–100，盈亏和成本 ≥0。</div>';
    return;
  }
  const E = win * avgWin - (1 - win) * avgLoss - cost;
  const annual = E * trades * 100;
  const breakeven = (avgLoss + cost) / (avgWin + avgLoss) * 100;
  try {
    localStorage.setItem(EXPECTANCY_KEY, JSON.stringify({
      win: win * 100, avgWin: avgWin * 100, avgLoss: avgLoss * 100,
      cost: cost * 100, trades
    }));
  } catch (e) { /* ignore */ }
  out.innerHTML = '<div class="pos-grid">' +
    '<div><span>单笔期望</span><b class="' + (E > 0 ? "up" : "down") + '">' + fmtPct(E * 100, 3) + "</b></div>" +
    '<div><span>年化期望</span><b class="' + (annual > 0 ? "up" : "down") + '">' + fmtPct(annual, 1) + "</b></div>" +
    '<div><span>保本胜率</span><b>' + fmt(breakeven, 1) + "%</b></div>" +
    '<div><span>结论</span><b>' + (E > 0 ? "正期望" : "负期望") + "</b></div>" +
    "</div>" +
    '<p class="plan-note">当前胜率 ' + fmt(win * 100, 1) + "%，需要至少 " + fmt(breakeven, 1) +
    "% 才保本；成本越高，要求越高。</p>";
}

function setupExpectancy() {
  const btn = $("expCalcBtn");
  if (!btn) return;
  btn.addEventListener("click", calcExpectancy);
  calcExpectancy();
}

function rotationHtml() {
  const r = rotationData();
  if (!r.rows.length) {
    return '<section class="card rotation"><div class="plan-head"><h2>ETF 60 日动量轮动</h2></div>' +
      '<p class="plan-note">等待轮动资产数据。配置：515080 / 512890 / 510300 / 518880，防守 511880。</p></section>';
  }
  const held = new Set(r.selected.map((x) => x.code));
  const rows = r.rows.map((x, idx) => {
    const isHeld = held.has(x.code);
    return '<div class="rot-row' + (isHeld ? " held" : "") + '">' +
      '<span class="rot-rank">' + (idx + 1) + "</span>" +
      '<span class="rot-name">' + escapeHtml(x.short) + "<small>" + escapeHtml(x.name) + "</small></span>" +
      '<span class="rot-ret ' + changeClass(x.ret) + '">' + fmtPct(x.ret * 100, 1) + "</span>" +
      '<span class="rot-vol">' + (x.vol === null ? "--" : fmt(x.vol * 100, 1) + "%") + "</span>" +
      '<span class="rot-badge">' + (isHeld ? "持有" : "观察") + "</span>" +
      "</div>";
  }).join("");

  const selectedNames = r.selected.map((x) => x.short).join(" + ");
  const safeTxt = r.fillSafe && r.safe
    ? "；空缺名额转防守 " + r.safe.short +
      (r.safe.ret === null ? "" : "（60日 " + fmtPct(r.safe.ret * 100, 1) + "）")
    : "";
  return '<section class="card rotation">' +
    '<div class="plan-head"><div><h2>ETF 60 日动量轮动</h2>' +
    '<small>周度 · 正动量才持有 · 前 ' + ROTATION.topN + ' 名</small></div>' +
    '<span class="pill">' + (r.rows[0] ? r.rows[0].date : "--") + "</span></div>" +
    '<div class="rot-table"><div class="rot-head"><span>#</span><span>标的</span><span>60日</span><span>波动</span><span>状态</span></div>' +
    rows + "</div>" +
    '<p class="plan-note">当前组合：<b>' + (selectedNames || "现金") + "</b>" + escapeHtml(safeTxt) +
    "。周度信号，周五收盘后更新；不构成建议。</p>" +
    "</section>";
}

function cardHtml(item) {
  const meta = item.meta;
  if (item.error && !item.analysis) {
    return '<article class="card error-card"><b>' + escapeHtml(meta.name) + " " + escapeHtml(meta.short) +
      "</b><br>读取失败：" + escapeHtml(item.error) + "</article>";
  }
  const a = item.analysis;
  const t = a.scoreData;
  const dims = t.dimensions;
  const ind = t.indicators;
  const score = t.score;
  const warnings = (t.warnings || []).slice(0, 4);

  let signal = "";
  if (meta.plan) {
    if (a.satState === 1) {
      signal = '<div class="signal-box buy"><b>卫星持仓中</b> · 等待 RSI6 &gt; 70 卖出。' +
        '<span class="muted"> 核心 70% 继续持有。</span></div>';
    } else {
      signal = '<div class="signal-box"><b>卫星空仓</b> · 等待 RSI6 &lt; 20。' +
        '<span class="muted"> 当前 RSI6 ' + fmt(a.rsi6, 1) +
        "，距 20 还差 " + fmt(Math.max(0, a.rsi6 - 20), 1) + "；参考触发价 " +
        (Number.isFinite(a.trigger.price) ? fmt(a.trigger.price, 3) : "--") + "。</span></div>";
    }
  } else {
    signal = '<div class="signal-box"><b>' + escapeHtml(t.label) + "</b> · 趋势评分 " + fmt(score, 1) +
      '<span class="muted"> RSI6 ' + fmt(a.rsi6, 1) + " / RSI14 " + fmt(a.rsi14, 1) + "。</span></div>";
  }

  const warningHtml = warnings.length
    ? warnings.map((w) => '<div class="warn-line">⚠ ' + escapeHtml(w) + "</div>").join("")
    : '<div class="warn-line good">✓ 暂无极端超买/超卖或破位警告</div>';

  return '<article class="card" id="card-' + meta.short + '">' +
    '<div class="card-head"><div><div class="symbol">' + escapeHtml(meta.short) + "</div><h2>" +
    escapeHtml(meta.name) + '</h2></div><div class="score ' + scoreClass(score) + '"><b>' +
    fmt(score, 1) + "</b><span>" + escapeHtml(t.label) + "</span></div></div>" +
    '<div class="price-row"><div class="price">' + fmt(a.price, 3) + "</div>" +
    '<div class="chg ' + changeClass(a.changePct) + '">' + fmtPct(a.changePct, 2) + "</div>" +
    '<div class="price-meta">' + escapeHtml(a.latestDate) + " · " + escapeHtml(meta.type) +
    (a.divYield ? " · 股息率(TTM) " + fmt(a.divYield, 2) + "%" : "") + "</div></div>" +
    '<div class="spark">' + sparkline(a.closes60) + "</div>" +
    '<div class="kpis">' +
    kpi("RSI6", fmt(a.rsi6, 1)) + kpi("RSI14", fmt(a.rsi14, 1)) +
    kpi("MA20", fmt(a.ma20, 3)) + kpi("MA60", fmt(a.ma60, 3)) +
    kpi("20日低", fmt(a.low20, 3)) + kpi("60日低", fmt(a.low60, 3)) +
    kpi("60日回撤", fmt(ind.drawdown60, 1) + "%") + kpi("量比", fmt(ind.volume_ratio, 2)) +
    "</div>" + signal + meanReversionHtml(a) + chanHtml(meta.short) + basketHtml(meta.short) +
    fundHtml(meta.short) +
    '<div class="warnings">' + warningHtml + "</div>" +
    "<details><summary>详细指标</summary>" +
    '<div class="dims">' +
    '<div class="dim"><span>趋势</span><b>' + fmt(dims.trend.score, 0) + "</b></div>" +
    '<div class="dim"><span>动量</span><b>' + fmt(dims.momentum.score, 0) + "</b></div>" +
    '<div class="dim"><span>资金</span><b>' + fmt(dims.capital.score, 0) + "</b></div>" +
    '<div class="dim"><span>结构</span><b>' + fmt(dims.structure.score, 0) + "</b></div>" +
    "</div>" +
    '<div class="detail-grid">' +
    detailRow("MA5 / MA10", fmt(a.ma5, 3) + " / " + fmt(a.ma10, 3)) +
    detailRow("MA120 / MA250", fmt(a.ma120, 3) + " / " + fmt(a.ma250, 3)) +
    detailRow("BIAS 6/12/24", fmt(ind.bias6, 2) + " / " + fmt(ind.bias12, 2) + " / " + fmt(ind.bias24, 2)) +
    detailRow("PSY 12/24", fmt(ind.psy12, 1) + " / " + fmt(ind.psy24, 1)) +
    detailRow("MACD DIF/DEA/HIST", fmt(ind.dif, 4) + " / " + fmt(ind.dea, 4) + " / " + fmt(ind.hist, 4)) +
    detailRow("KDJ K/D/J", fmt(ind.k, 1) + " / " + fmt(ind.d, 1) + " / " + fmt(ind.j, 1)) +
    detailRow("ATR%", fmt(ind.atr_pct, 2) + "%") +
    detailRow("20日高/低", fmt(a.high20, 3) + " / " + fmt(a.low20, 3)) +
    detailRow("60日高/低", fmt(a.high60, 3) + " / " + fmt(a.low60, 3)) +
    detailRow("52周高/低", fmt(a.high252, 3) + " / " + fmt(a.low252, 3)) +
    detailRow("60日收盘低", fmt(a.closeLow60, 3)) +
    (meta.quote !== false && a.quote
      ? detailRow("成交额 / 换手", fmtAmount(a.quote.amount) + " / " + fmt(a.quote.turnover, 2) + "%") +
        (Number.isFinite(a.quote.premium) && meta.type === "ETF"
          ? detailRow("溢折价", fmt(a.quote.premium, 2) + "%")
          : "")
      : "") +
    "</div></details></article>";
}

function render() {
  const content = $("content");
  const planItem = state.items.find((it) => it.meta.plan);
  const cards = state.items.filter((it) => !it.meta.hidden).map(cardHtml).join("");
  content.innerHTML = planHtml(planItem) + positionCardHtml(planItem) + rotationHtml() +
    crowdingHtml() + breadthHtml() + expectancyCardHtml() + cards;
  setupPositionCalculator();
  setupExpectancy();
  const latest = planItem && planItem.analysis ? planItem.analysis.latestDate : "";
  const fetched = state.lastUpdated
    ? new Date(state.lastUpdated).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })
    : "";
  $("dataTime").textContent = latest
    ? "数据：" + latest + " 收盘" + (fetched ? " · " + fetched + " 更新" : "") +
      (state.fromCache ? "（缓存）" : "")
    : (state.lastUpdated ? "数据：" + new Date(state.lastUpdated).toLocaleString("zh-CN", { hour12: false }) : "数据：等待更新");
  $("netState").textContent = state.loading ? "更新中" : (state.fromCache ? "离线缓存" : "在线");
  $("netState").className = "pill " + (state.loading ? "warn" : (state.fromCache ? "warn" : "ok"));
}

function setLoading(on) {
  state.loading = on;
  const btn = $("refreshBtn");
  btn.classList.toggle("loading", on);
  btn.disabled = on;
  $("netState").textContent = on ? "更新中" : (state.fromCache ? "离线缓存" : "在线");
  $("netState").className = "pill " + (on ? "warn" : (state.fromCache ? "warn" : "ok"));
}

function itemFromCache(meta) {
  const c = readCache(meta.code);
  if (!c) return { meta, error: "暂无缓存，点右上角刷新" };
  try {
    return { meta, bars: c.bars, quote: c.quote, analysis: analyze(c.bars, c.quote, meta), ts: c.ts, cached: true };
  } catch (e) {
    return { meta, error: "缓存解析失败：" + e.message };
  }
}

function loadChanFromCache() {
  state.chan = {};
  CHAN_CODES.forEach((short) => {
    const c = readChanCache(short);
    if (c) state.chan[short] = c;
  });
}

function loadBasketFromCache() {
  state.basket = {};
  BASKET_CODES.forEach((short) => {
    const b = readBasketCache(short);
    if (b) state.basket[short] = b;
  });
}

function loadFundFromCache() {
  state.fund = {};
  FUND_CODES.forEach((short) => {
    const f = readFundCache(short);
    if (f) state.fund[short] = f;
  });
  state.breadth = readBreadthCache();
}

function loadFromCache() {
  state.items = SYMBOLS.map(itemFromCache);
  loadChanFromCache();
  loadBasketFromCache();
  loadFundFromCache();
  state.lastUpdated = Math.max.apply(null, state.items.map((it) => it.ts || 0)) || 0;
  state.fromCache = true;
  render();
}

async function refreshAll() {
  if (state.loading) return;
  setLoading(true);
  const results = await Promise.allSettled(SYMBOLS.map(async (meta) => {
    const bars = await fetchBars(meta.code);
    let quote = null;
    try { quote = await fetchQuote(meta.code); } catch (e) { /* 行情失败不影响日线 */ }
    return { meta, bars, quote };
  }));

  const items = results.map((r, idx) => {
    const meta = SYMBOLS[idx];
    if (r.status === "fulfilled") {
      const v = r.value;
      try {
        const analysis = analyze(v.bars, v.quote, meta);
        saveCache(meta.code, v.bars, v.quote);
        return { meta, bars: v.bars, quote: v.quote, analysis, ts: Date.now() };
      } catch (e) {
        return { meta, error: "计算失败：" + e.message };
      }
    }
    const cached = itemFromCache(meta);
    if (cached.analysis) {
      cached.error = "在线更新失败，显示缓存：" + (r.reason && r.reason.message ? r.reason.message : r.reason);
      return cached;
    }
    return { meta, error: String(r.reason && r.reason.message ? r.reason.message : r.reason) };
  });

  const chanResults = await Promise.allSettled(Array.from(CHAN_CODES).map(async (short) => {
    return { short, data: await fetchChan(short) };
  }));
  chanResults.forEach((r) => {
    if (r.status === "fulfilled") {
      state.chan[r.value.short] = r.value.data;
      saveChanCache(r.value.short, r.value.data);
    }
  });

  const basketResults = await Promise.allSettled(Array.from(BASKET_CODES).map(async (short) => {
    return { short, data: await fetchBasket(short) };
  }));
  basketResults.forEach((r) => {
    if (r.status === "fulfilled") {
      state.basket[r.value.short] = r.value.data;
      saveBasketCache(r.value.short, r.value.data);
    }
  });

  const fundResults = await Promise.allSettled(Array.from(FUND_CODES).map(async (short) => {
    return { short, data: await fetchFund(short) };
  }));
  fundResults.forEach((r) => {
    if (r.status === "fulfilled") {
      state.fund[r.value.short] = r.value.data;
      saveFundCache(r.value.short, r.value.data);
    }
  });
  try {
    const breadth = await fetchBreadth();
    state.breadth = breadth;
    localStorage.setItem(BREADTH_CACHE_KEY, JSON.stringify(breadth));
  } catch (e) { /* 保留缓存 */ }

  state.items = items;
  state.lastUpdated = Date.now();
  state.fromCache = items.some((it) => it.cached);
  setLoading(false);
  render();
}

/* ---------------- 安装 / 离线 ---------------- */

function setupInstall() {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.installPrompt = e;
    $("installBtn").classList.remove("hidden");
  });
  $("installBtn").addEventListener("click", async () => {
    if (!state.installPrompt) return;
    state.installPrompt.prompt();
    await state.installPrompt.userChoice;
    state.installPrompt = null;
    $("installBtn").classList.add("hidden");
  });
  window.addEventListener("appinstalled", () => {
    $("installBtn").classList.add("hidden");
  });
}

function setupServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  if (location.protocol !== "https:" && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
    return;
  }
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

/* ---------------- 启动 ---------------- */

function boot() {
  setupInstall();
  setupServiceWorker();
  $("refreshBtn").addEventListener("click", refreshAll);
  state.position = loadSavedPosition();

  loadFromCache();
  refreshAll();

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && Date.now() - state.lastUpdated > REFRESH_MS) {
      refreshAll();
    }
  });
}

document.addEventListener("DOMContentLoaded", boot);
