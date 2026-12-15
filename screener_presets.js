// Shared Screener Preset definitions used by both screener.html and Chart Watchlists (index.js).
(function (global) {
  'use strict';

  const MRADAR_FAVORITE_PRESETS = {
    'Momentum-Leaders': {
      id: 'Momentum-Leaders',
      shortName: 'Mom Leaders',
      name: 'Momentum Leaders',
      desc: 'Find stocks already exhibiting strong momentum, suitable for breakout entries and continuation trades.',
      filters: [
        { id: 'price', label: 'Price', type: 'numeric', op: 'gte', val: 30, unit: 'INR', enabled: true },
        { id: 'f_ma1', label: 'Price ≥ EMA, 20', type: 'compare', left: 'price', op: 'gte', right: 'ema_20', enabled: true },
        { id: 'f_ma2', label: 'EMA, 20 ≥ EMA, 50', type: 'compare', left: 'ema_20', op: 'gte', right: 'ema_50', enabled: true },
        { id: 'f_ma3', label: 'EMA, 50 ≥ SMA, 200', type: 'compare', left: 'ema_50', op: 'gte', right: 'sma_200', enabled: true },
        { id: 'mkt_cap_inr', label: 'Mkt cap', type: 'numeric', op: 'gte', val: 1000000000, displayVal: '1 B INR', enabled: true },
        { id: 'f_perf_1m', label: 'Perf, 1M', type: 'perf', period: '1m', op: 'gte', val: 5, unit: '%', enabled: true },
        { id: 'f_perf_3m', label: 'Perf, 3M', type: 'perf', period: '3m', op: 'gte', val: 20, unit: '%', enabled: true },
        { id: 'f_perf_6m', label: 'Perf, 6M', type: 'perf', period: '6m', op: 'gte', val: 30, unit: '%', enabled: true },
        { id: 'dist_52w_high', label: 'Price below High, 52W', type: 'numeric', op: 'between', val: 0, val2: 15, unit: '%', enabled: true },
        { id: 'turnover_inr', label: 'Price × vol', type: 'numeric', op: 'gte', val: 10000000, displayVal: '10 M INR', enabled: true },
        { id: 'avg_vol_30d', label: 'Avg vol, 30D', type: 'numeric', op: 'gte', val: 200000, displayVal: '200 K', enabled: true }
      ]
    },
    'Post-Advance-Base': {
      id: 'Post-Advance-Base',
      shortName: 'Post-Adv Base',
      name: 'VCP / Post-Advance Base',
      desc: 'Identify stocks that have already made a substantial advance but are now consolidating.',
      filters: [
        { id: 'price', label: 'Price', type: 'numeric', op: 'gte', val: 30, unit: 'INR', enabled: true },
        { id: 'f_ma_pr_sma50', label: 'Price ≥ SMA, 50', type: 'compare', left: 'price', op: 'gte', right: 'sma_50', enabled: true },
        { id: 'f_ma_pr_sma200', label: 'Price ≥ SMA, 200', type: 'compare', left: 'price', op: 'gte', right: 'sma_200', enabled: true },
        { id: 'f_ma_ema20_50', label: 'EMA, 20 ≥ EMA, 50', type: 'compare', left: 'ema_20', op: 'gte', right: 'ema_50', enabled: true },
        { id: 'f_ma_ema50_sma200', label: 'EMA, 50 ≥ SMA, 200', type: 'compare', left: 'ema_50', op: 'gte', right: 'sma_200', enabled: true },
        { id: 'mkt_cap_inr', label: 'Mkt cap', type: 'numeric', op: 'gte', val: 1000000000, displayVal: '1 B INR', enabled: true },
        { id: 'f_perf_3m_base', label: 'Perf, 3M', type: 'perf', period: '3m', op: 'between', val: -10, val2: 15, unit: '%', enabled: true },
        { id: 'f_perf_6m', label: 'Perf, 6M', type: 'perf', period: '6m', op: 'gte', val: 25, unit: '%', enabled: true },
        { id: 'dist_52w_high', label: 'Price below High, 52W', type: 'numeric', op: 'between', val: 0, val2: 25, unit: '%', enabled: true },
        { id: 'turnover_inr', label: 'Price × vol', type: 'numeric', op: 'gte', val: 10000000, displayVal: '10 M INR', enabled: true },
        { id: 'avg_vol_30d', label: 'Avg vol, 30D', type: 'numeric', op: 'gte', val: 200000, displayVal: '200 K', enabled: true }
      ]
    },
    'IPO-Bases': {
      id: 'IPO-Bases',
      shortName: 'IPO Bases',
      name: 'IPO Primary Bases',
      desc: 'Identify newly listed stocks developing their first proper bases (with at least 40 sessions of history).',
      filters: [
        { id: 'price', label: 'Price', type: 'numeric', op: 'gte', val: 30, unit: 'INR', enabled: true },
        { id: 'is_ipo', label: 'IPO / New Listing (≤ 2 Years)', type: 'bool', val: true, enabled: true },
        { id: 'f_ma_pr_ema20', label: 'Price ≥ EMA, 20', type: 'compare', left: 'price', op: 'gte', right: 'ema_20', enabled: true },
        { id: 'f_ma_pr_sma50', label: 'Price ≥ SMA, 50', type: 'compare', left: 'price', op: 'gte', right: 'sma_50', enabled: true },
        { id: 'f_ma_ema20_sma50', label: 'EMA, 20 ≥ SMA, 50 (Rising 50)', type: 'compare', left: 'ema_20', op: 'gte', right: 'sma_50', enabled: true },
        { id: 'mkt_cap_inr', label: 'Mkt cap', type: 'numeric', op: 'gte', val: 1000000000, displayVal: '1 B INR', enabled: true },
        { id: 'f_perf_3m_ipo', label: 'Perf, 3M', type: 'perf', period: '3m', op: 'gte', val: 0, unit: '%', enabled: true },
        { id: 'dist_high_1m_pct', label: 'Price below Listing/1M High', type: 'numeric', op: 'between', val: 0, val2: 25, unit: '%', enabled: true },
        { id: 'turnover_inr', label: 'Price × vol', type: 'numeric', op: 'gte', val: 10000000, displayVal: '10 M INR', enabled: true },
        { id: 'avg_vol_30d', label: 'Avg vol, 30D', type: 'numeric', op: 'gte', val: 200000, displayVal: '200 K', enabled: true }
      ]
    },
    'Stage2-Transition': {
      id: 'Stage2-Transition',
      shortName: 'Stage2 Turn',
      name: 'Stage 2 Earnings Turn',
      desc: 'Tightened Minervini Stage 2 & Earnings Leaders: within 15% of 52W High (12% of 1M High), >=30% off 52W Low, 3M >= 15%, 6M >= 25%, EPS >= 25%, Sales >= 15%.',
      filters: [
        { id: 'price', label: 'Price', type: 'numeric', op: 'gte', val: 30, unit: 'INR', enabled: true },
        { id: 'f_ma_pr_ema20_stg2', label: 'Price ≥ EMA, 20', type: 'compare', left: 'price', op: 'gte', right: 'ema_20', enabled: true },
        { id: 'f_ma_pr_sma50', label: 'Price ≥ SMA, 50', type: 'compare', left: 'price', op: 'gte', right: 'sma_50', enabled: true },
        { id: 'f_ma_pr_sma200', label: 'Price ≥ SMA, 200', type: 'compare', left: 'price', op: 'gte', right: 'sma_200', enabled: true },
        { id: 'f_ma_sma50_200', label: 'SMA, 50 ≥ SMA, 200', type: 'compare', left: 'sma_50', op: 'gte', right: 'sma_200', enabled: true },
        { id: 'f_ma_ema50_200', label: 'EMA, 50 ≥ SMA, 200 (Rising 200)', type: 'compare', left: 'ema_50', op: 'gte', right: 'sma_200', enabled: true },
        { id: 'mkt_cap_inr', label: 'Mkt cap', type: 'numeric', op: 'gte', val: 5000000000, displayVal: '5 B INR', enabled: true },
        { id: 'f_perf_3m_stg2', label: 'Perf, 3M', type: 'perf', period: '3m', op: 'gte', val: 15, unit: '%', enabled: true },
        { id: 'f_perf_6m_stg2', label: 'Perf, 6M', type: 'perf', period: '6m', op: 'gte', val: 25, unit: '%', enabled: true },
        { id: 'dist_high_1m_pct', label: 'Price below High, 1M', type: 'numeric', op: 'between', val: 0, val2: 12, unit: '%', enabled: true },
        { id: 'dist_52w_high', label: 'Price below High, 52W', type: 'numeric', op: 'between', val: 0, val2: 15, unit: '%', enabled: true },
        { id: 'dist_52w_low', label: 'Price above Low, 52W', type: 'numeric', op: 'gte', val: 30, unit: '%', enabled: true },
        { id: 'eps_growth_fq', label: 'EPS Growth (FQ)', type: 'numeric', op: 'gte', val: 25, unit: '%', enabled: true },
        { id: 'sales_growth_fq', label: 'Sales Growth (FQ)', type: 'numeric', op: 'gte', val: 15, unit: '%', enabled: true },
        { id: 'turnover_inr', label: 'Price × vol', type: 'numeric', op: 'gte', val: 30000000, displayVal: '30 M INR', enabled: true },
        { id: 'avg_vol_30d', label: 'Avg vol, 30D', type: 'numeric', op: 'gte', val: 200000, displayVal: '200 K', enabled: true }
      ]
    }
  };

  const MRADAR_FACTORY_PRESETS = {
    'PrimaryScan-PowerPlay': {
      id: 'PrimaryScan-PowerPlay',
      shortName: 'PowerPlay',
      name: '⚡ PowerPlay Leaders',
      desc: 'Matches your TradingView setup: 3M >= 30%, near 1M High (0-20%), EMA stack, liquidity filters',
      filters: [
        { id: 'price', label: 'Price', type: 'numeric', op: 'gte', val: 30, unit: 'INR', enabled: true },
        { id: 'f_ma1', label: 'Price ≥ EMA, 20', type: 'compare', left: 'price', op: 'gte', right: 'ema_20', enabled: true },
        { id: 'f_ma2', label: 'EMA, 20 ≥ EMA, 50', type: 'compare', left: 'ema_20', op: 'gte', right: 'ema_50', enabled: true },
        { id: 'f_ma3', label: 'EMA, 50 ≥ SMA, 200', type: 'compare', left: 'ema_50', op: 'gte', right: 'sma_200', enabled: true },
        { id: 'mkt_cap_inr', label: 'Mkt cap', type: 'numeric', op: 'gte', val: 1000000000, displayVal: '1 B INR', enabled: true },
        { id: 'f_perf', label: 'Perf, 3M', type: 'perf', period: '3m', op: 'gte', val: 30, unit: '%', enabled: true },
        { id: 'dist_high_1m_pct', label: 'Price below High, 1M', type: 'numeric', op: 'between', val: 0, val2: 20, unit: '%', enabled: true },
        { id: 'turnover_inr', label: 'Price × vol', type: 'numeric', op: 'gte', val: 10000000, displayVal: '10 M INR', enabled: true },
        { id: 'avg_vol_30d', label: 'Avg vol, 30D', type: 'numeric', op: 'gt', val: 200000, displayVal: '200 K', enabled: true }
      ]
    },
    'Tight-1M-Consolidation': {
      id: 'Tight-1M-Consolidation',
      shortName: 'Tight Highs',
      name: '🎯 Tight Near Highs (< 5%)',
      desc: 'Stage 2 leaders resting within 5% of 1M High, 15% of 52W High, and 0-7% above 20 EMA with 3M >= 15% & 6M >= 25%',
      filters: [
        { id: 'dist_high_1m_pct', label: 'Price below High, 1M', type: 'numeric', op: 'between', val: 0, val2: 5, unit: '%', enabled: true },
        { id: 'dist_52w_high', label: 'Price below High, 52W', type: 'numeric', op: 'between', val: 0, val2: 15, unit: '%', enabled: true },
        { id: 'dist_ema20_pct', label: 'Price vs EMA, 20', type: 'numeric', op: 'between', val: 0, val2: 7, unit: '%', enabled: true },
        { id: 'f_perf_3m_tight', label: 'Perf, 3M', type: 'perf', period: '3m', op: 'gte', val: 15, unit: '%', enabled: true },
        { id: 'f_perf_6m_tight', label: 'Perf, 6M', type: 'perf', period: '6m', op: 'gte', val: 25, unit: '%', enabled: true },
        { id: 'f_ma_tight', label: 'Price ≥ EMA, 20', type: 'compare', left: 'price', op: 'gte', right: 'ema_20', enabled: true },
        { id: 'f_ma_tight2', label: 'EMA, 20 ≥ EMA, 50', type: 'compare', left: 'ema_20', op: 'gte', right: 'ema_50', enabled: true },
        { id: 'f_ma_tight3', label: 'EMA, 50 ≥ SMA, 200', type: 'compare', left: 'ema_50', op: 'gte', right: 'sma_200', enabled: true },
        { id: 'price', label: 'Price', type: 'numeric', op: 'gte', val: 40, unit: 'INR', enabled: true },
        { id: 'avg_vol_30d', label: 'Avg vol, 30D', type: 'numeric', op: 'gt', val: 100000, displayVal: '100 K', enabled: true }
      ]
    },
    'Volume-Expansion-BO': {
      id: 'Volume-Expansion-BO',
      shortName: 'S2 Vol BO',
      name: '🔥 Stage 2 Volume Breakout',
      desc: 'Uptrending Stage 2 stocks breaking out near highs with Rel Vol >= 2x and Chg >= 3%',
      filters: [
        { id: 'rel_vol', label: 'Relative Vol', type: 'numeric', op: 'gte', val: 2.0, enabled: true },
        { id: 'change_pct', label: 'Change %', type: 'numeric', op: 'gte', val: 3.0, unit: '%', enabled: true },
        { id: 'f_ma_vbo1', label: 'Price ≥ EMA, 20', type: 'compare', left: 'price', op: 'gte', right: 'ema_20', enabled: true },
        { id: 'f_ma_vbo2', label: 'Price ≥ SMA, 50', type: 'compare', left: 'price', op: 'gte', right: 'sma_50', enabled: true },
        { id: 'dist_52w_high', label: 'Price below High, 52W', type: 'numeric', op: 'between', val: 0, val2: 25, unit: '%', enabled: true },
        { id: 'turnover_inr', label: 'Price × vol', type: 'numeric', op: 'gte', val: 10000000, displayVal: '10 M INR', enabled: true }
      ]
    }
  };

  const LS_SCREEN_OVERRIDES = 'nse_mradar_screen_overrides_v1';
  const clone = obj => JSON.parse(JSON.stringify(obj));

  const MRADAR_BUILTIN_PRESETS = {
    favorite: clone(MRADAR_FAVORITE_PRESETS),
    factory: clone(MRADAR_FACTORY_PRESETS),
  };

  function _loadOverrides() {
    try { return JSON.parse(localStorage.getItem(LS_SCREEN_OVERRIDES) || '{}') || {}; } catch (e) { return {}; }
  }

  function _applyOverrides() {
    const ov = _loadOverrides();
    Object.keys(ov).forEach(id => {
      if (!Array.isArray(ov[id])) return;
      if (MRADAR_FAVORITE_PRESETS[id]) MRADAR_FAVORITE_PRESETS[id].filters = clone(ov[id]);
      if (MRADAR_FACTORY_PRESETS[id]) MRADAR_FACTORY_PRESETS[id].filters = clone(ov[id]);
    });
  }
  _applyOverrides();

  function saveMradarScreenOverride(id, filters) {
    const ov = _loadOverrides();
    ov[id] = clone(filters);
    try { localStorage.setItem(LS_SCREEN_OVERRIDES, JSON.stringify(ov)); } catch (e) { }
    _applyOverrides();
  }

  function restoreMradarScreenDefault(id) {
    const ov = _loadOverrides();
    delete ov[id];
    try { localStorage.setItem(LS_SCREEN_OVERRIDES, JSON.stringify(ov)); } catch (e) { }
    if (MRADAR_BUILTIN_PRESETS.favorite[id]) MRADAR_FAVORITE_PRESETS[id].filters = clone(MRADAR_BUILTIN_PRESETS.favorite[id].filters);
    if (MRADAR_BUILTIN_PRESETS.factory[id]) MRADAR_FACTORY_PRESETS[id].filters = clone(MRADAR_BUILTIN_PRESETS.factory[id].filters);
    return (MRADAR_FAVORITE_PRESETS[id] || MRADAR_FACTORY_PRESETS[id]);
  }

  function getMradarBuiltinPreset(id) {
    return clone(MRADAR_BUILTIN_PRESETS.favorite[id] || MRADAR_BUILTIN_PRESETS.factory[id] || null);
  }

  global.MRADAR_FAVORITE_PRESETS = MRADAR_FAVORITE_PRESETS;
  global.MRADAR_FACTORY_PRESETS = MRADAR_FACTORY_PRESETS;
  global.MRADAR_BUILTIN_PRESETS = MRADAR_BUILTIN_PRESETS;
  global.saveMradarScreenOverride = saveMradarScreenOverride;
  global.restoreMradarScreenDefault = restoreMradarScreenDefault;
  global.getMradarBuiltinPreset = getMradarBuiltinPreset;
})(window);
