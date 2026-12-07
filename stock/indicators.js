// 指标计算：从 index.html 抽取，和 techscore.py / 浏览器版保持一致

  function btEma(values, period) {
    const k = 2 / (period + 1);
    const out = [values[0]];
    for (let i = 1; i < values.length; i++) {
      out.push(out[i - 1] + k * (values[i] - out[i - 1]));
    }
    return out;
  }

  function btRollingMean(values, period) {
    const out = new Array(values.length).fill(null);
    let sum = 0;
    for (let i = 0; i < values.length; i++) {
      sum += values[i];
      if (i >= period) sum -= values[i - period];
      if (i >= period - 1) out[i] = sum / period;
    }
    return out;
  }

  function btRollingStd(values, period) {
    const out = new Array(values.length).fill(null);
    for (let i = period - 1; i < values.length; i++) {
      let mean = 0;
      for (let j = i - period + 1; j <= i; j++) mean += values[j];
      mean /= period;
      let acc = 0;
      for (let j = i - period + 1; j <= i; j++) acc += (values[j] - mean) ** 2;
      out[i] = Math.sqrt(acc / period);
    }
    return out;
  }

  function btRsi(closes, period) {
    const out = new Array(closes.length).fill(null);
    if (closes.length <= period) return out;
    let gains = 0;
    let losses = 0;
    for (let i = 1; i <= period; i++) {
      const d = closes[i] - closes[i - 1];
      if (d >= 0) gains += d; else losses -= d;
    }
    let avgGain = gains / period;
    let avgLoss = losses / period;
    const val = (ag, al) => {
      if (al === 0) return ag === 0 ? 50 : 100;
      return 100 - 100 / (1 + ag / al);
    };
    out[period] = val(avgGain, avgLoss);
    for (let i = period + 1; i < closes.length; i++) {
      const d = closes[i] - closes[i - 1];
      const gain = Math.max(d, 0);
      const loss = Math.max(-d, 0);
      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
      out[i] = val(avgGain, avgLoss);
    }
    return out;
  }

  function techRound(v, d) {
    const p = Math.pow(10, d === undefined ? 2 : d);
    return Math.round(v * p) / p;
  }

  function techClamp(v, low, high) {
    return Math.max(low, Math.min(high, v));
  }

  function techStatus(key, score, mode) {
    if (key === "trend") {
      if (score >= 80) return "多头排列";
      if (score >= 60) return "偏多";
      if (score >= 40) return "震荡";
      if (score >= 20) return "偏空";
      return "空头排列";
    }
    if (key === "momentum") {
      if (score >= 75) return "强";
      if (score >= 50) return "中性偏强";
      if (score >= 30) return "中性偏弱";
      return "弱";
    }
    if (key === "capital") {
      if (mode === "proxy") {
        if (score >= 65) return "量价健康";
        if (score >= 40) return "量价中性";
        return "量价走弱";
      }
      if (score >= 65) return "主力流入";
      if (score >= 40) return "资金中性";
      return "主力流出";
    }
    if (key === "structure") {
      if (score >= 75) return "结构健康";
      if (score >= 50) return "结构一般";
      return "破位风险";
    }
    return "";
  }

  function techKdj(highs, lows, closes, period) {
    const n = closes.length;
    const k = new Array(n).fill(null);
    const d = new Array(n).fill(null);
    const j = new Array(n).fill(null);
    let kp = 50;
    let dp = 50;
    for (let i = period - 1; i < n; i++) {
      let hh = -Infinity;
      let ll = Infinity;
      for (let t = i - period + 1; t <= i; t++) {
        hh = Math.max(hh, highs[t]);
        ll = Math.min(ll, lows[t]);
      }
      const rsv = hh <= ll ? 50 : (closes[i] - ll) / (hh - ll) * 100;
      const kv = (2 * kp + rsv) / 3;
      const dv = (2 * dp + kv) / 3;
      k[i] = kv;
      d[i] = dv;
      j[i] = 3 * kv - 2 * dv;
      kp = kv;
      dp = dv;
    }
    return { k, d, j };
  }

  function techPsy(closes, period) {
    const out = new Array(closes.length).fill(null);
    for (let i = period; i < closes.length; i++) {
      let ups = 0;
      for (let t = i - period + 1; t <= i; t++) {
        if (closes[t] > closes[t - 1]) ups++;
      }
      out[i] = ups / period * 100;
    }
    return out;
  }

  function techAtr(bars, period) {
    const n = bars.length;
    const out = new Array(n).fill(null);
    if (n === 0) return out;
    const trs = [];
    for (let i = 0; i < n; i++) {
      if (i === 0) trs.push(bars[i].high - bars[i].low);
      else {
        const prev = bars[i - 1].close;
        trs.push(Math.max(bars[i].high - bars[i].low,
          Math.abs(bars[i].high - prev), Math.abs(bars[i].low - prev)));
      }
    }
    if (n < period) return out;
    let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
    out[period - 1] = atr;
    for (let i = period; i < n; i++) {
      atr = (atr * (period - 1) + trs[i]) / period;
      out[i] = atr;
    }
    return out;
  }

  function techObv(closes, volumes) {
    const out = new Array(closes.length).fill(0);
    for (let i = 1; i < closes.length; i++) {
      if (closes[i] > closes[i - 1]) out[i] = out[i - 1] + volumes[i];
      else if (closes[i] < closes[i - 1]) out[i] = out[i - 1] - volumes[i];
      else out[i] = out[i - 1];
    }
    return out;
  }

  function techBias(closes, ma) {
    const out = new Array(closes.length).fill(null);
    for (let i = 0; i < closes.length; i++) {
      if (ma[i]) out[i] = (closes[i] - ma[i]) / ma[i] * 100;
    }
    return out;
  }

  function techPrepare(bars) {
    const closes = bars.map((b) => b.close);
    const highs = bars.map((b) => b.high);
    const lows = bars.map((b) => b.low);
    const volumes = bars.map((b) => b.volume || 0);
    const ma20 = btRollingMean(closes, 20);
    const ma60 = btRollingMean(closes, 60);
    const ema12 = btEma(closes, 12);
    const ema26 = btEma(closes, 26);
    const dif = ema12.map((v, i) => v - ema26[i]);
    const dea = btEma(dif, 9);
    const hist = dif.map((v, i) => 2 * (v - dea[i]));
    const kdj = techKdj(highs, lows, closes, 9);
    return {
      date: bars.map((b) => b.date),
      close: closes, high: highs, low: lows, volume: volumes,
      ma20, ma60, dif, dea, hist,
      k: kdj.k, d: kdj.d, j: kdj.j,
      rsi6: btRsi(closes, 6),
      rsi14: btRsi(closes, 14),
      rsi24: btRsi(closes, 24),
      psy12: techPsy(closes, 12),
      psy24: techPsy(closes, 24),
      bias6: techBias(closes, btRollingMean(closes, 6)),
      bias12: techBias(closes, btRollingMean(closes, 12)),
      bias24: techBias(closes, btRollingMean(closes, 24)),
      atr14: techAtr(bars, 14),
      volMa5: btRollingMean(volumes, 5),
      volMa20: btRollingMean(volumes, 20),
      obv: techObv(closes, volumes)
    };
  }

  function techScoreAt(i, s, flow) {
    const closes = s.close;
    const ma20 = s.ma20[i];
    const ma60 = s.ma60[i];
    const dif = s.dif[i];
    const dea = s.dea[i];
    const hist = s.hist[i];
    const rsi6 = s.rsi6[i];
    const rsi14 = s.rsi14[i];
    const rsi24 = s.rsi24[i];
    const k = s.k[i];
    const d = s.d[i];
    const j = s.j[i];
    const bias6 = s.bias6[i];
    const bias12 = s.bias12[i];
    const bias24 = s.bias24[i];
    const psy12 = s.psy12[i];
    const psy24 = s.psy24[i];
    const atr14 = s.atr14[i];
    const close = closes[i];
    const prevClose = closes[i - 1];
    const reasons = [];
    const warnings = [];

    let trend = 0;
    if (ma20 !== null && close > ma20) {
      trend += 20;
      reasons.push({ dim: "trend", text: "收盘价站上 MA20", points: 20 });
    }
    if (ma20 !== null && ma60 !== null && ma20 > ma60) {
      trend += 20;
      reasons.push({ dim: "trend", text: "MA20 在 MA60 上方", points: 20 });
    }
    if (ma20 !== null && i >= 5 && s.ma20[i - 5] !== null && ma20 > s.ma20[i - 5]) {
      trend += 20;
      reasons.push({ dim: "trend", text: "MA20 向上", points: 20 });
    }
    if (dif !== null && dif > 0) {
      trend += 20;
      reasons.push({ dim: "trend", text: "MACD DIF 在 0 轴上方", points: 20 });
    }
    if (ma60 !== null && close > ma60) {
      trend += 20;
      reasons.push({ dim: "trend", text: "收盘价站上 MA60", points: 20 });
    }
    if (ma20 !== null && close < ma20) warnings.push("收盘价跌破 MA20，短线转弱");

    let momentum = 0;
    if (dif !== null && dea !== null && dif > dea) {
      momentum += 30;
      reasons.push({ dim: "momentum", text: "MACD 金叉状态", points: 30 });
    }
    if (hist !== null && i >= 1 && s.hist[i - 1] !== null && hist > s.hist[i - 1]) {
      momentum += 20;
      reasons.push({ dim: "momentum", text: "MACD 柱体放大", points: 20 });
    }
    if (rsi14 !== null && rsi14 > 50) {
      momentum += 20;
      reasons.push({ dim: "momentum", text: "RSI14 在 50 上方", points: 20 });
    }
    if (k !== null && d !== null && k > d) {
      momentum += 20;
      reasons.push({ dim: "momentum", text: "KDJ 处于金叉状态", points: 20 });
    }
    if (rsi14 !== null && i >= 3 && s.rsi14[i - 3] !== null && rsi14 > s.rsi14[i - 3]) {
      momentum += 10;
      reasons.push({ dim: "momentum", text: "RSI14 近 3 日抬升", points: 10 });
    }

    let capital = 0;
    let capitalMode = "proxy";
    let flow3 = null;
    let flow5 = null;
    let flowPrev3 = null;
    if (flow && i >= 5) {
      const window = flow.slice(i - 4, i + 1);
      const prev = flow.slice(i - 7, i - 4);
      if (window.every((v) => v !== null && v !== undefined)
        && prev.every((v) => v !== null && v !== undefined)) {
        capitalMode = "flow";
        flow3 = flow.slice(i - 2, i + 1).reduce((a, b) => a + b, 0);
        flow5 = window.reduce((a, b) => a + b, 0);
        flowPrev3 = prev.reduce((a, b) => a + b, 0);
        if (flow3 > 0) {
          capital += 40;
          reasons.push({ dim: "capital", text: "近 3 日主力净流入", points: 40 });
        }
        if (flow5 > 0) {
          capital += 30;
          reasons.push({ dim: "capital", text: "近 5 日主力净流入", points: 30 });
        }
        if (flow3 > flowPrev3) {
          capital += 30;
          reasons.push({ dim: "capital", text: "近 3 日资金流改善", points: 30 });
        }
        if (flow3 < 0) warnings.push("近 3 日主力资金净流出");
      }
    }

    if (capitalMode === "proxy") {
      if (i >= 10 && s.obv[i] > s.obv[i - 10]) {
        capital += 40;
        reasons.push({ dim: "capital", text: "OBV 近 10 日向上", points: 40 });
      }
      let upVol = 0;
      let downVol = 0;
      for (let t = Math.max(1, i - 9); t <= i; t++) {
        if (closes[t] > closes[t - 1]) upVol += s.volume[t];
        else if (closes[t] < closes[t - 1]) downVol += s.volume[t];
      }
      const ratioOk = downVol <= 0 ? upVol > 0 : upVol / downVol > 1;
      if (ratioOk) {
        capital += 30;
        reasons.push({ dim: "capital", text: "近 10 日上涨量能占优", points: 30 });
      }
      const volMa20 = s.volMa20[i];
      if (volMa20 && s.volMa5[i] && s.volMa5[i] / volMa20 > 1 && close > prevClose) {
        capital += 30;
        reasons.push({ dim: "capital", text: "放量上涨（量价代理）", points: 30 });
      }
      if (s.volume[i] <= 0) {
        capital = 50;
        reasons.push({ dim: "capital", text: "无成交量数据，资金维度取中性", points: 0 });
      }
    }

    let structure = 0;
    const support20 = Math.min(...s.low.slice(Math.max(0, i - 19), i + 1));
    if (close > support20 * 1.05) {
      structure += 25;
      reasons.push({ dim: "structure", text: "价格在 20 日低点上方 5%", points: 25 });
    }
    const max60 = Math.max(...closes.slice(Math.max(0, i - 59), i + 1));
    const drawdown60 = max60 > 0 ? (close / max60 - 1) * 100 : 0;
    if (drawdown60 >= -10) {
      structure += 25;
      reasons.push({ dim: "structure", text: "距 60 日高点回撤小于 10%", points: 25 });
    }
    const atrPct = atr14 && close > 0 ? atr14 / close * 100 : 0;
    if (atrPct > 0 && atrPct < 5) {
      structure += 25;
      reasons.push({ dim: "structure", text: "ATR 波动处于可控区间", points: 25 });
    }
    if (ma20 !== null && close > ma20 * 0.97) {
      structure += 25;
      reasons.push({ dim: "structure", text: "未有效跌破 MA20", points: 25 });
    }
    if (ma20 !== null && close < ma20 * 0.97) warnings.push("价格低于 MA20 超过 3%，结构走弱");

    let penalty = 0;
    const overheatReasons = [];
    if (bias6 !== null && bias6 > 8) {
      penalty += 6;
      overheatReasons.push("BIAS6 " + bias6.toFixed(1) + "% 正乖离偏大");
    }
    if (psy12 !== null && psy12 > 75) {
      penalty += 4;
      overheatReasons.push("PSY12 " + psy12.toFixed(0) + " 进入拥挤区");
    }
    if (rsi14 !== null && rsi14 > 80) {
      penalty += 4;
      overheatReasons.push("RSI14 " + rsi14.toFixed(0) + " 超买");
    }
    if (j !== null && j > 100) {
      penalty += 3;
      overheatReasons.push("KDJ J " + j.toFixed(0) + " 超买");
    }
    penalty = Math.min(penalty, 17);

    const oversold = [];
    if (bias6 !== null && bias6 < -8) oversold.push("BIAS6 " + bias6.toFixed(1) + "% 负乖离偏大");
    if (psy12 !== null && psy12 < 25) oversold.push("PSY12 " + psy12.toFixed(0) + " 情绪冰点");
    if (rsi14 !== null && rsi14 < 20) oversold.push("RSI14 " + rsi14.toFixed(0) + " 严重超卖");
    if (j !== null && j < 0) oversold.push("KDJ J " + j.toFixed(0) + " 超卖");
    if (oversold.length) warnings.push("超卖信号：" + oversold.join("；"));

    const total = techClamp(0.40 * trend + 0.30 * momentum + 0.20 * capital
      + 0.10 * structure - penalty, 0, 100);
    let label;
    if (total >= 70) label = "强势看涨";
    else if (total >= 55) label = "偏多";
    else if (total >= 45) label = "中性";
    else if (total >= 30) label = "偏空";
    else label = "弱势看跌";
    const risk = penalty >= 10 ? "高" : penalty >= 4 ? "中" : "低";

    return {
      index: i,
      date: s.date[i],
      close: techRound(close, 3),
      change_pct: prevClose ? techRound((close / prevClose - 1) * 100, 2) : 0,
      score: techRound(total, 2),
      base_score: techRound(total + penalty, 2),
      label,
      dimensions: {
        trend: { score: techRound(trend, 2), weight: 0.40, status: techStatus("trend", trend) },
        momentum: { score: techRound(momentum, 2), weight: 0.30, status: techStatus("momentum", momentum) },
        capital: {
          score: techRound(capital, 2), weight: 0.20,
          status: techStatus("capital", capital, capitalMode), mode: capitalMode
        },
        structure: { score: techRound(structure, 2), weight: 0.10, status: techStatus("structure", structure) }
      },
      overheat: { penalty: techRound(penalty, 2), level: risk, reasons: overheatReasons },
      warnings,
      reasons,
      indicators: {
        ma20: ma20 === null ? null : techRound(ma20, 3),
        ma60: ma60 === null ? null : techRound(ma60, 3),
        bias6: bias6 === null ? null : techRound(bias6, 2),
        bias12: bias12 === null ? null : techRound(bias12, 2),
        bias24: bias24 === null ? null : techRound(bias24, 2),
        psy12: psy12 === null ? null : techRound(psy12, 2),
        psy24: psy24 === null ? null : techRound(psy24, 2),
        dif: dif === null ? null : techRound(dif, 4),
        dea: dea === null ? null : techRound(dea, 4),
        hist: hist === null ? null : techRound(hist, 4),
        k: k === null ? null : techRound(k, 2),
        d: d === null ? null : techRound(d, 2),
        j: j === null ? null : techRound(j, 2),
        rsi6: rsi6 === null ? null : techRound(rsi6, 2),
        rsi14: rsi14 === null ? null : techRound(rsi14, 2),
        rsi24: rsi24 === null ? null : techRound(rsi24, 2),
        atr_pct: techRound(atrPct, 2),
        volume_ratio: s.volMa20[i] && s.volMa5[i] !== null
          ? techRound(s.volMa5[i] / s.volMa20[i], 2) : null,
        drawdown60: techRound(drawdown60, 2),
        support20: techRound(support20, 3),
        flow_3d: flow3 === null ? null : techRound(flow3, 2),
        flow_5d: flow5 === null ? null : techRound(flow5, 2),
        capital_mode: capitalMode
      }
    };
  }
