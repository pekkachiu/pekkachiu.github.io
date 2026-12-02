/* QQQ / TQQQ / 現金 輪動：純計算邏輯（瀏覽器與 node 共用）。
 * 對應 freqtrade/user_data/research/lev_blog_data.py；狀態 0 = 現金、1 = QQQ、3 = TQQQ。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.QqqCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ANN = 252;
  const COST = 0.001;           // 單邊 0.1%
  const PRESETS = {
    max:      { label: '最高報酬', ddOut: 20, ddIn: 20, vIn: 999, vOut: 999, v2: 999, confirm: 3,
                note: '只在 TQQQ 與現金之間切換，回撤最大' },
    return:   { label: '報酬優先', ddOut: 15, ddIn: 15, vIn: 30, vOut: 30, v2: 999, confirm: 3,
                note: '波動 ≥ 30% 時退回 QQQ' },
    balanced: { label: '平衡', ddOut: 20, ddIn: 15, vIn: 18, vOut: 20, v2: 999, confirm: 1,
                note: '低波動才用 TQQQ，換倉約每年 4 次' },
    safe:     { label: '1 倍穩健', ddOut: 15, ddIn: 15, vIn: 0, vOut: 0, v2: 999, confirm: 1,
                note: '只持 QQQ 或現金，回撤最小' },
  };
  // 回測結果（訓練 1986~2018 / 驗證 2019~，NDX 合成；見部落格文章）
  const PRESET_STATS = {
    max:      { train: [26.1, 0.69, -87], valid: [37.0, 0.82, -68], switches: 0.8 },
    return:   { train: [24.7, 0.70, -80], valid: [30.1, 0.77, -58], switches: 2.7 },
    balanced: { train: [21.4, 0.71, -59], valid: [27.1, 0.81, -43], switches: 4.4 },
    safe:     { train: [14.4, 0.82, -35], valid: [15.1, 0.84, -25], switches: null },
    qqq:      { train: [12.8, 0.59, -83], valid: [21.2, 0.91, -35], switches: 0 },
  };
  const STATE_NAME = { 0: '現金', 1: 'QQQ', 3: 'TQQQ' };

  /** 距 252 日最高收盤（%，至少 20 筆）與 20 日年化波動（%，樣本標準差）。 */
  function features(close) {
    const n = close.length;
    const dd = new Array(n).fill(NaN);
    const vol = new Array(n).fill(NaN);
    const hi = new Array(n).fill(NaN);
    const dq = [];                      // 單調遞減佇列，求滾動最大值
    for (let i = 0; i < n; i++) {
      while (dq.length && close[dq[dq.length - 1]] <= close[i]) dq.pop();
      dq.push(i);
      if (dq[0] <= i - 252) dq.shift();
      if (i >= 19) {
        hi[i] = close[dq[0]];
        dd[i] = (close[i] / hi[i] - 1) * 100;
      }
      if (i >= 20) {
        let s = 0, s2 = 0;
        for (let k = i - 19; k <= i; k++) {
          const r = close[k] / close[k - 1] - 1;
          s += r; s2 += r * r;
        }
        const varS = (s2 - s * s / 20) / 19;
        vol[i] = Math.sqrt(Math.max(varS, 0) * ANN) * 100;
      }
    }
    return { dd, vol, hi };
  }

  /** 每天收盤後的確認狀態，與 raw（未確認）訊號。 */
  function states(dd, vol, p) {
    const n = dd.length;
    const st = new Array(n).fill(0);
    const raw = new Array(n).fill(0);
    let trendOn = false, lev3 = false, cur = 0, cand = null, cnt = 0;
    for (let i = 0; i < n; i++) {
      if (Number.isNaN(dd[i]) || Number.isNaN(vol[i])) continue;
      trendOn = trendOn ? dd[i] > -p.ddOut : dd[i] > -p.ddIn;
      lev3 = lev3 ? vol[i] <= p.vOut : vol[i] < p.vIn;
      const r = trendOn ? (vol[i] >= p.v2 ? 0 : lev3 ? 3 : 1) : 0;
      cnt = r === cand ? cnt + 1 : 1;
      cand = r;
      if (r !== cur && cnt >= p.confirm) cur = r;
      st[i] = cur;
      raw[i] = r;
    }
    return { st, raw };
  }

  function switches(st) {
    const out = [];
    for (let i = 1; i < st.length; i++) if (st[i] !== st[i - 1]) out.push(i);
    return out;
  }

  /** lag1：第 D 天收盤決定，D+1 收盤換倉。回傳每日報酬。 */
  function backtest(st, q, t, rf, cost = COST) {
    const n = st.length;
    const ret = new Array(n).fill(0);
    for (let i = 1; i < n; i++) {
      const held = i >= 2 ? st[i - 2] : 0;
      const nxt = st[i - 1];
      const g = held === 3 ? t[i] / t[i - 1] - 1 : held === 1 ? q[i] / q[i - 1] - 1 : rf[i];
      const sides = nxt !== held ? (nxt !== 0 ? 1 : 0) + (held !== 0 ? 1 : 0) : 0;
      ret[i] = g - sides * cost;
    }
    return ret;
  }

  function cumulate(ret, from = 0) {
    const eq = new Array(ret.length).fill(NaN);
    let v = 1;
    for (let i = from; i < ret.length; i++) {
      if (i > from) v *= 1 + ret[i];
      eq[i] = v;
    }
    return eq;
  }

  function stats(ret, from, to) {
    const xs = ret.slice(from + 1, to + 1);
    const n = xs.length;
    if (n < 2) return null;
    let v = 1, peak = 1, mdd = 0, s = 0, s2 = 0;
    for (const x of xs) {
      v *= 1 + x; peak = Math.max(peak, v); mdd = Math.min(mdd, v / peak - 1);
      s += x; s2 += x * x;
    }
    const mean = s / n;
    const sd = Math.sqrt((s2 - s * s / n) / (n - 1));
    return { total: v - 1, cagr: Math.pow(v, ANN / n) - 1, sharpe: sd > 0 ? mean / sd * Math.sqrt(ANN) : 0, mdd };
  }

  function seriesReturns(px) {
    const r = new Array(px.length).fill(0);
    for (let i = 1; i < px.length; i++) r[i] = px[i] / px[i - 1] - 1;
    return r;
  }

  /** 每月第一個交易日投入 amount（一到就買），回傳期末市值、總投入。 */
  function dca(ret, dates, from, amount) {
    let value = 0, invested = 0;
    for (let i = from; i < ret.length; i++) {
      if (i > from) value *= 1 + ret[i];
      if (i === from || dates[i].slice(0, 7) !== dates[i - 1].slice(0, 7)) {
        value += amount * (1 - COST);
        invested += amount;
      }
    }
    return { value, invested };
  }

  // ---- 幣安 QQQ 永續補資料 ----
  // NYSE 休市日（永續 24/7 交易，需排除）
  const HOLIDAYS = new Set([
    '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03',
    '2026-09-07', '2026-11-26', '2026-12-25',
    '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05',
    '2027-09-06', '2027-11-25', '2027-12-24',
    '2028-01-17', '2028-02-21', '2028-04-14', '2028-05-29', '2028-06-19', '2028-07-04',
    '2028-09-04', '2028-11-23', '2028-12-25',
  ]);
  const nyFmt = typeof Intl !== 'undefined' ? new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hour12: false, weekday: 'short',
  }) : null;

  function nyParts(ms) {
    const o = {};
    for (const p of nyFmt.formatToParts(new Date(ms))) o[p.type] = p.value;
    return { date: `${o.year}-${o.month}-${o.day}`, hour: Number(o.hour) % 24, weekday: o.weekday };
  }

  /** 1h K 線 → 美股收盤價：取紐約 15:00 開盤那根（16:00 收）的收盤，只留已收完的交易日。 */
  function usCloses(klines, nowMs) {
    const out = [];
    for (const k of klines) {
      const openMs = Number(k[0]), closeMs = Number(k[6]);
      if (closeMs >= nowMs) continue;
      const p = nyParts(openMs);
      if (p.hour !== 15 || p.weekday === 'Sat' || p.weekday === 'Sun' || HOLIDAYS.has(p.date)) continue;
      out.push({ date: p.date, close: Number(k[4]) });
    }
    return out;
  }

  /** 把永續收盤接在歷史資料後面；用重疊日把永續價格換算成 ETF 價格（永續通常略高）。 */
  function extend(base, perp) {
    const last = base.dates[base.dates.length - 1];
    const overlap = perp.filter((x) => x.date <= last);
    let scale = 1;
    if (overlap.length) {
      const o = overlap[overlap.length - 1];
      const bi = base.dates.lastIndexOf(o.date);
      if (bi >= 0) scale = base.close[bi] / o.close;
    }
    const out = { dates: base.dates.slice(), close: base.close.slice(), q: base.q.slice(),
                  t: base.t.slice(), rf: base.rf.slice(), extra: 0, scale };
    for (const x of perp) {
      if (x.date <= out.dates[out.dates.length - 1]) continue;
      const px = x.close * scale;
      const r = px / out.close[out.close.length - 1] - 1;
      const rf = out.rf[out.rf.length - 1];
      out.dates.push(x.date);
      out.close.push(Math.round(px * 100) / 100);
      out.q.push(out.q[out.q.length - 1] * (1 + r));
      out.t.push(out.t[out.t.length - 1] * (1 + 3 * r - 2 * rf));   // 3 倍近似（借款成本）
      out.rf.push(rf);
      out.extra += 1;
    }
    return out;
  }

  /** 對一組參數算出今天的完整摘要。 */
  function analyze(data, p) {
    const f = features(data.close);
    const s = states(f.dd, f.vol, p);
    const n = data.close.length;
    const sw = switches(s.st);
    let streak = 0;
    for (let i = n - 1; i >= 0 && s.raw[i] === s.raw[n - 1]; i--) streak++;
    const last = n - 1;
    return {
      ...f, ...s, sw,
      state: s.st[last], raw: s.raw[last], rawStreak: streak,
      exitPrice: f.hi[last] * (1 - p.ddOut / 100),
      entryPrice: f.hi[last] * (1 - p.ddIn / 100),
      lastSwitch: sw.length ? sw[sw.length - 1] : null,
    };
  }

  return { ANN, COST, PRESETS, PRESET_STATS, STATE_NAME, HOLIDAYS, features, states, switches, backtest,
           cumulate, stats, seriesReturns, dca, usCloses, extend, analyze };
});
