// Shared LightweightCharts renderer for Chart Studio (index.html), Sector Command (sectors.html), and Screener Split Chart (screener.html).

(function (global) {
  'use strict';

  const LS_MRADAR_CHART_SETTINGS = 'nse_mradar_chart_settings_v1';
  const MRADAR_CHART_SETTINGS_DEFAULTS = {
    // Symbol
    upColor: '#26a69a',
    downColor: '#ef5350',
    wickUpColor: '#26a69a',
    wickDownColor: '#ef5350',
    borderVisible: false,
    boldBars: false,
    showVolume: true,
    volumeMode: 'simple',
    showVolMa: true,
    showVolVdu: true,
    showVolHvLabels: true,
    volBarColor: false,
    showVolRvol: true,
    // Status line & Overlays
    showLegend: true,
    showHud: true,
    showQuarterly: true,
    showMsRatings: true,
    showRsLine: true,
    showWinMarkers: true,
    showVtLine: true,
    // Scales and lines
    crosshairMode: 'normal',
    crosshairColor: '#5ba3f5',
    crosshairStyle: 2,
    showRightScale: true,
    showLastPriceLine: true,
    autoScale: true,
    // Canvas
    theme: 'dark',
    bgColor: '#090b10',
    gridMode: 'both',
    gridColor: '#1e293b',
    marginTop: 8,
    marginBottom: 22,
    marginRight: 5,
  };

  function getMradarChartSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(LS_MRADAR_CHART_SETTINGS) || 'null');
      return Object.assign({}, MRADAR_CHART_SETTINGS_DEFAULTS, saved || {});
    } catch (e) {
      return Object.assign({}, MRADAR_CHART_SETTINGS_DEFAULTS);
    }
  }

  const _ccRenderCache = new Map();
  const _CC_RENDER_CACHE_MAX = 60;
  const _ccNiftyDayMapCache = new WeakMap();

  function clearChartComputedCache() {
    _ccRenderCache.clear();
  }

  function _ccGetCached(key) {
    if (!_ccRenderCache.has(key)) return null;
    const val = _ccRenderCache.get(key);
    _ccRenderCache.delete(key);
    _ccRenderCache.set(key, val);
    return val;
  }

  function _ccSetCached(key, val) {
    if (_ccRenderCache.has(key)) _ccRenderCache.delete(key);
    else if (_ccRenderCache.size >= _CC_RENDER_CACHE_MAX) {
      const oldest = _ccRenderCache.keys().next().value;
      if (oldest !== undefined) _ccRenderCache.delete(oldest);
    }
    _ccRenderCache.set(key, val);
  }

  function _ccGetNiftyDayMap(niftyCandles) {
    if (!niftyCandles || !niftyCandles.length) return null;
    const cached = _ccNiftyDayMapCache.get(niftyCandles);
    if (cached && cached.len === niftyCandles.length && cached.lastT === niftyCandles[niftyCandles.length - 1].time) {
      return cached.map;
    }
    const nMap = new Map();
    for (let i = 0; i < niftyCandles.length; i++) {
      const nc = niftyCandles[i];
      const tSec = nc.time > 1e11 ? Math.floor(nc.time / 1000) : Math.floor(nc.time);
      nMap.set(Math.floor(tSec / 86400), nc.close);
    }
    _ccNiftyDayMapCache.set(niftyCandles, { len: niftyCandles.length, lastT: niftyCandles[niftyCandles.length - 1].time, map: nMap });
    return nMap;
  }

  function saveMradarChartSettings(next) {
    const merged = Object.assign({}, MRADAR_CHART_SETTINGS_DEFAULTS, next || {});
    try {
      localStorage.setItem(LS_MRADAR_CHART_SETTINGS, JSON.stringify(merged));
    } catch (e) { }
    clearChartComputedCache();
    if (typeof global.markChartWorkspaceDirty === 'function') global.markChartWorkspaceDirty();
    if (typeof global.saveChartStudioLayoutLocal === 'function') global.saveChartStudioLayoutLocal();
    return merged;
  }

  function getMradarLwChartOptions(width, height, timeframe) {
    const cs = getMradarChartSettings();
    const isLight = cs.theme === 'light';
    const bgColor = cs.bgColor || (isLight ? '#ffffff' : '#090b10');
    const textColor = isLight ? '#1e293b' : '#94a3b8';
    const borderColor = isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.08)';
    const gridCol = cs.gridColor ? _ccHexToRgba(cs.gridColor, isLight ? 0.16 : 0.28) : (isLight ? 'rgba(15,23,42,0.06)' : 'rgba(255,255,255,0.03)');
    const showVert = cs.gridMode === 'both' || cs.gridMode === 'vert';
    const showHorz = cs.gridMode === 'both' || cs.gridMode === 'horz';
    const chColor = _ccHexToRgba(cs.crosshairColor || '#5ba3f5', 0.4);
    const chMode = (typeof LightweightCharts !== 'undefined' && cs.crosshairMode === 'magnet')
      ? LightweightCharts.CrosshairMode.Magnet
      : (typeof LightweightCharts !== 'undefined' ? LightweightCharts.CrosshairMode.Normal : 0);

    return {
      width: width,
      height: height,
      layout: {
        background: { color: bgColor },
        textColor: textColor,
        fontFamily: "'Inter', sans-serif",
        fontSize: 10,
      },
      grid: {
        vertLines: { visible: showVert, color: gridCol },
        horzLines: { visible: showHorz, color: gridCol },
      },
      crosshair: {
        mode: chMode,
        vertLine: { color: chColor, width: 1, style: Number(cs.crosshairStyle != null ? cs.crosshairStyle : 2) },
        horzLine: { color: chColor, width: 1, style: Number(cs.crosshairStyle != null ? cs.crosshairStyle : 2) },
      },
      rightPriceScale: {
        visible: cs.showRightScale !== false,
        borderColor: borderColor,
        scaleMargins: {
          top: Math.max(0, Math.min(0.45, (cs.marginTop != null ? Number(cs.marginTop) : 8) / 100)),
          bottom: Math.max(0, Math.min(0.45, (cs.marginBottom != null ? Number(cs.marginBottom) : 22) / 100)),
        },
        autoScale: cs.autoScale !== false,
        alignLabels: true,
      },
      timeScale: {
        borderColor: borderColor,
        timeVisible: _ccIsIntradayTf(timeframe),
        secondsVisible: false,
        rightOffset: Math.max(0, Number(cs.marginRight != null ? cs.marginRight : 5)),
      },
    };
  }

  function _ccIsIntradayTf(tf) {
    return tf === '1m' || tf === '2m' || tf === '3m' || tf === '5m' || tf === '10m' ||
      tf === '15m' || tf === '30m' || tf === '45m' || tf === '1H' || tf === '60m' ||
      tf === '2H' || tf === '4H';
  }

  function _ccTfToFetchSpec(tf) {
    switch (tf) {
      case '1m':  return { yfRange: '7d',   yfInterval: '1m',  fyersRes: '1',   resampleMins: 0 };
      case '2m':  return { yfRange: '60d',  yfInterval: '2m',  fyersRes: '2',   resampleMins: 0 };
      case '3m':  return { yfRange: '7d',   yfInterval: '1m',  fyersRes: '3',   resampleMins: 3 };
      case '5m':  return { yfRange: '60d',  yfInterval: '5m',  fyersRes: '5',   resampleMins: 0 };
      case '10m': return { yfRange: '60d',  yfInterval: '5m',  fyersRes: '10',  resampleMins: 10 };
      case '15m': return { yfRange: '60d',  yfInterval: '15m', fyersRes: '15',  resampleMins: 0 };
      case '30m': return { yfRange: '60d',  yfInterval: '30m', fyersRes: '30',  resampleMins: 0 };
      case '45m': return { yfRange: '60d',  yfInterval: '15m', fyersRes: '45',  resampleMins: 45 };
      case '1H':
      case '60m': return { yfRange: '730d', yfInterval: '60m', fyersRes: '60',  resampleMins: 0 };
      case '2H':  return { yfRange: '730d', yfInterval: '60m', fyersRes: '120', resampleMins: 120 };
      case '4H':  return { yfRange: '730d', yfInterval: '60m', fyersRes: '240', resampleMins: 240 };
      case 'W':   return { yfRange: '10y',  yfInterval: '1wk', fyersRes: '1W',  resampleMins: 0 };
      case 'M':   return { yfRange: 'max',  yfInterval: '1mo', fyersRes: '1M',  resampleMins: 0 };
      default:    return { yfRange: '5y',   yfInterval: '1d',  fyersRes: 'D',   resampleMins: 0 };
    }
  }

  function _ccResampleCandles(candles, targetMins) {
    if (!candles || !candles.length || !targetMins || targetMins <= 0) return candles;
    const isMs = candles[0].time > 1e11;
    const stepSec = targetMins * 60;
    // Align intraday NSE bars to 09:15 IST (03:45 UTC -> 13500s; offset by 13500 % stepSec)
    const anchorOffset = 13500 % stepSec;
    const buckets = new Map();
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      if (!c || c.open == null || c.high == null || c.low == null || c.close == null) continue;
      const tSec = isMs ? Math.floor(c.time / 1000) : Math.floor(c.time);
      const dayBase = Math.floor(tSec / 86400) * 86400;
      const rel = tSec - dayBase;
      const bSec = dayBase + Math.floor((rel - anchorOffset) / stepSec) * stepSec + anchorOffset;
      const key = isMs ? bSec * 1000 : bSec;
      const prev = buckets.get(key);
      if (!prev) {
        buckets.set(key, {
          time: key,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume || 0,
        });
      } else {
        if (c.high > prev.high) prev.high = c.high;
        if (c.low < prev.low) prev.low = c.low;
        prev.close = c.close;
        prev.volume += (c.volume || 0);
      }
    }
    return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
  }

  function applyChartUiVisibilityFromSettings() {
    const cs = getMradarChartSettings();
    const toggle = (el, show) => { if (el) el.style.display = show ? '' : 'none'; };
    toggle(document.getElementById('chart-sub-bar'), cs.showLegend !== false);
    toggle(document.getElementById('max-chart-tv-legend'), cs.showLegend !== false);
    toggle(document.getElementById('sc-chart-hud-container'), cs.showHud !== false);
    toggle(document.getElementById('max-chart-table-container'), cs.showHud !== false);
    if (cs.showQuarterly === false) {
      const qb = document.getElementById('chart-quarterly-box');
      if (qb) qb.style.display = 'none';
      const eb = document.getElementById('max-chart-eps-table');
      if (eb) eb.style.display = 'none';
    }
    if (cs.showMsRatings === false) {
      const ms = document.getElementById('max-chart-ms-bar');
      if (ms) ms.style.display = 'none';
    }
  }

  const WIN_CORE_DEFAULTS = {
    inputs: {
      ema1Period: 10,
      ema2Period: 20,
      sma1Period: 50,
      sma2Period: 200,
      sma30wPeriod: 30,
      volLen: 50,
      vtLookback: 25,
      vtRows: 30,
      vtHvnPct: 60,
      vtLvnPct: 40,
      purpleRoc: 5.0,
      purpleVol: 1000000,
      vcpRangePct: 2.0,
      powerPocketVolMult: 1.5,
    },
    style: {
      ema10: { visible: true, color: '#3b82f6', opacity: 85, width: 1, lineStyle: 0 },
      ema20: { visible: true, color: '#ef4444', opacity: 85, width: 1, lineStyle: 0 },
      sma50: { visible: true, color: '#06b6d4', opacity: 85, width: 1, lineStyle: 0 },
      sma200: { visible: true, color: '#22c55e', opacity: 85, width: 1.5, lineStyle: 0 },
      sma30w: { visible: true, color: '#f97316', opacity: 85, width: 1, lineStyle: 0 },
      rs: { visible: true, color: '#38bdf8', opacity: 100, width: 1.4, lineStyle: 0 },
      dots: { visible: true },
      vt: { visible: true, color: '#4863fc', opacity: 100, width: 1.2, lineStyle: 2 },
      purpleDot: { visible: true, color: '#d203f7' },
      vcp: { visible: true, color: '#ffffff' },
      powerPocket: { visible: true, color: '#94a3b8' },
    },
  };

  function _ccHexToRgba(hex, opacity) {
    if (typeof global.hexToRgba === 'function') return global.hexToRgba(hex, opacity);
    if (!hex) return hex;
    if (hex.startsWith('rgba') || hex.startsWith('rgb')) return hex;
    const clean = hex.replace('#', '');
    let r = 0, g = 0, b = 0;
    if (clean.length === 3) {
      r = parseInt(clean[0] + clean[0], 16);
      g = parseInt(clean[1] + clean[1], 16);
      b = parseInt(clean[2] + clean[2], 16);
    } else if (clean.length >= 6) {
      r = parseInt(clean.substring(0, 2), 16);
      g = parseInt(clean.substring(2, 4), 16);
      b = parseInt(clean.substring(4, 6), 16);
    }
    const a = opacity != null ? opacity : 1;
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }

  function _ccCalcEMA(candles, period) {
    if (typeof global.calculateEMA === 'function') return global.calculateEMA(candles, period);
    const k = 2 / (period + 1);
    const ema = [];
    let prev = null;
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i].close;
      if (prev === null) {
        if (i >= period - 1) {
          let sum = 0;
          for (let j = i - period + 1; j <= i; j++) sum += candles[j].close;
          prev = sum / period;
          ema.push(prev);
        } else {
          ema.push(null);
        }
      } else {
        prev = c * k + prev * (1 - k);
        ema.push(prev);
      }
    }
    return ema;
  }

  function _ccCalcSMA(candles, period) {
    if (typeof global.calculateSMA === 'function') return global.calculateSMA(candles, period);
    const sma = [];
    let sum = 0;
    for (let i = 0; i < candles.length; i++) {
      sum += candles[i].close;
      if (i >= period) sum -= candles[i - period].close;
      sma.push(i >= period - 1 ? sum / period : null);
    }
    return sma;
  }

  function _ccCalcAvgVol(candles, period) {
    if (typeof global.calculateAvgVol === 'function') return global.calculateAvgVol(candles, period);
    const p = period || 50;
    const avgVol = [];
    let sum = 0;
    for (let i = 0; i < candles.length; i++) {
      sum += (candles[i].volume || 0);
      if (i >= p) sum -= (candles[i - p].volume || 0);
      avgVol.push(i >= p - 1 ? sum / p : null);
    }
    return avgVol;
  }

  function _ccComputeVolumeOverlayData(cleanCandles, cs) {
    const s = cs || getMradarChartSettings();
    const avgVol50 = _ccCalcAvgVol(cleanCandles, 50);

    if (s.volumeMode === 'classic') {
      const upCol = _ccHexToRgba(s.upColor || '#26a69a', 0.45);
      const downCol = _ccHexToRgba(s.downColor || '#ef5350', 0.45);
      const volData = cleanCandles.map(c => ({
        time: c.time,
        value: c.volume,
        color: c.close >= c.open ? upCol : downCol,
      }));
      return { isClassic: true, volData, markers: [], bluePriceCandles: null, maData: null };
    }

    const n = cleanCandles.length;
    const markers = [];
    const blueBarIndices = new Set();
    let runningMaxAll = 0;
    let lastHvMarkerIdx = -99;

    // Monotone deques for O(N) sliding window VDU (20 bars) & HVY/HVQ (252 / 63 bars)
    const qVdu = [];
    let qVduHead = 0;
    const q252 = [];
    let q252Head = 0;
    const q63 = [];
    let q63Head = 0;
    const vduOn = s.showVolVdu !== false;
    const hvOn = s.showVolHvLabels !== false;

    const volData = new Array(n);
    for (let i = 0; i < n; i++) {
      const c = cleanCandles[i];
      const curVol = c.volume || 0;
      const avg = avgVol50[i] != null ? avgVol50[i] : (curVol || 1);
      const prevC = i > 0 ? cleanCandles[i - 1] : c;
      const isUpBar = c.close >= c.open;
      const isUpClose = i > 0 ? (c.close >= prevC.close) : isUpBar;

      // Pocket Pivot: Up day with volume > highest down-day volume in prior 10 bars
      let maxDownVol10 = 0;
      const ppStart = Math.max(0, i - 10);
      for (let j = ppStart; j < i; j++) {
        if (cleanCandles[j].close < cleanCandles[j].open && (cleanCandles[j].volume || 0) > maxDownVol10) {
          maxDownVol10 = cleanCandles[j].volume || 0;
        }
      }
      const isPocketPivot = isUpClose && curVol > 0 && maxDownVol10 > 0 && curVol > maxDownVol10;

      // Driest Volume (VDU): Lowest positive volume in [i-19 .. i] and below 50-bar average
      while (qVduHead < qVdu.length && qVdu[qVduHead] < i - 19) qVduHead++;
      if (curVol > 0) {
        while (qVdu.length > qVduHead && (cleanCandles[qVdu[qVdu.length - 1]].volume || 0) >= curVol) qVdu.pop();
        qVdu.push(i);
      }
      const minVol20 = qVduHead < qVdu.length ? (cleanCandles[qVdu[qVduHead]].volume || 0) : Infinity;
      const isDryVol = vduOn && i >= 19 && curVol > 0 && curVol <= minVol20 && curVol < avg;

      let col;
      if (isPocketPivot) {
        col = '#2196f3';
        blueBarIndices.add(i);
      } else if (curVol >= avg) {
        col = isUpBar ? '#22c55e' : '#ef4444';
      } else if (isDryVol) {
        col = '#facc15';
      } else {
        col = 'rgba(100, 116, 139, 0.35)';
      }

      // Evict prior-window maxes before inspecting [i-251..i-1] and [i-62..i-1]
      while (q252Head < q252.length && q252[q252Head] < i - 251) q252Head++;
      while (q63Head < q63.length && q63[q63Head] < i - 62) q63Head++;
      const max252 = q252Head < q252.length ? (cleanCandles[q252[q252Head]].volume || 0) : 0;
      const max63 = q63Head < q63.length ? (cleanCandles[q63[q63Head]].volume || 0) : 0;

      if (hvOn && curVol >= avg && curVol > 0 && i >= 20) {
        const isHve = curVol > runningMaxAll && i >= 63;
        const isHvy = !isHve && i >= 126 && curVol > max252;
        const isHvq = !isHve && !isHvy && i >= 62 && curVol > max63;

        if ((isHve || isHvy || isHvq) && (i - lastHvMarkerIdx >= 10 || isHve)) {
          const tag = isHve ? 'HVE' : (isHvy ? 'HVY' : 'HVQ');
          markers.push({
            time: c.time,
            position: 'aboveBar',
            color: isHve ? '#38bdf8' : (isHvy ? '#a78bfa' : '#94a3b8'),
            shape: 'circle',
            size: 0.4,
            text: tag,
          });
          lastHvMarkerIdx = i;
        }
      }
      if (curVol > runningMaxAll) runningMaxAll = curVol;

      while (q252.length > q252Head && (cleanCandles[q252[q252.length - 1]].volume || 0) <= curVol) q252.pop();
      q252.push(i);
      while (q63.length > q63Head && (cleanCandles[q63[q63.length - 1]].volume || 0) <= curVol) q63.pop();
      q63.push(i);

      volData[i] = { time: c.time, value: curVol, color: col };
    }

    const bluePriceCandles = (s.volBarColor && blueBarIndices.size > 0)
      ? cleanCandles.map((c, idx) => (
        blueBarIndices.has(idx)
          ? Object.assign({}, c, { color: '#2196f3', wickColor: '#2196f3', borderColor: '#2196f3' })
          : c
      ))
      : null;

    let maData = null;
    if (s.showVolMa !== false) {
      maData = [];
      for (let i = 0; i < n; i++) {
        if (avgVol50[i] != null) maData.push({ time: cleanCandles[i].time, value: avgVol50[i] });
      }
    }

    return { isClassic: false, volData, markers, bluePriceCandles, maData };
  }

  function renderMradarVolumeOverlay(chart, cleanCandles, volScaleId, cs, priceSeries, containerEl, precomputedVol, reuseHandles) {
    const s = cs || getMradarChartSettings();
    const isReusing = Boolean(reuseHandles && reuseHandles.volSeries);
    const volSeries = isReusing
      ? reuseHandles.volSeries
      : chart.addHistogramSeries({
          priceFormat: { type: 'volume' },
          priceScaleId: volScaleId,
          visible: s.showVolume !== false,
        });
    if (!isReusing) {
      chart.priceScale(volScaleId).applyOptions({
        scaleMargins: { top: 0.82, bottom: 0 },
        visible: false,
      });
    } else if (typeof volSeries.applyOptions === 'function') {
      volSeries.applyOptions({ visible: s.showVolume !== false });
    }

    const updateRvolBadge = () => {
      if (!containerEl) return;
      let existing = containerEl.querySelector('.mradar-rvol-badge');
      if (s.showVolume === false || s.showVolRvol === false || !cleanCandles || !cleanCandles.length) {
        if (existing) existing.style.display = 'none';
        return;
      }
      const n = cleanCandles.length;
      const lastVol = Number(cleanCandles[n - 1].volume || 0);
      const lookback = Math.min(50, n - 1);
      if (lookback <= 0) {
        if (existing) existing.style.display = 'none';
        return;
      }
      let volSum = 0;
      for (let idx = n - 1 - lookback; idx < n - 1; idx++) {
        volSum += Number(cleanCandles[idx].volume || 0);
      }
      const avg = volSum / lookback;
      if (avg <= 0) {
        if (existing) existing.style.display = 'none';
        return;
      }
      if (!existing) {
        if (getComputedStyle(containerEl).position === 'static') {
          containerEl.style.position = 'relative';
        }
        existing = document.createElement('div');
        existing.className = 'mradar-rvol-badge';
        const posCss = (typeof window !== 'undefined' && window.innerWidth <= 768) ? 'right:6px;bottom:44px;' : 'right:65px;bottom:114px;';
        existing.style.cssText = `position:absolute;${posCss}z-index:19;pointer-events:none;padding:2px 8px;border-radius:3px;font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:700;color:#f8fafc;border:1px solid rgba(255,255,255,0.16);box-shadow:0 2px 6px rgba(0,0,0,0.45);letter-spacing:0.2px;`;
        containerEl.appendChild(existing);
      }
      const rvolPct = Math.round((lastVol / avg) * 100);
      const bg = rvolPct >= 150 ? 'rgba(29, 78, 216, 0.9)' : (rvolPct >= 100 ? 'rgba(21, 128, 61, 0.9)' : 'rgba(153, 27, 27, 0.9)');
      existing.textContent = `RVol: ${rvolPct} %`;
      existing.style.background = bg;
      existing.style.display = '';
    };

    if (s.showVolume === false || !cleanCandles || !cleanCandles.length) {
      volSeries.setData([]);
      if (typeof volSeries.setMarkers === 'function') volSeries.setMarkers([]);
      if (reuseHandles && reuseHandles.volMaSeries) reuseHandles.volMaSeries.setData([]);
      updateRvolBadge();
      return volSeries;
    }

    const volInfo = precomputedVol || _ccComputeVolumeOverlayData(cleanCandles, s);
    volSeries.setData(volInfo.volData);
    if (!volInfo.isClassic) {
      if (volInfo.bluePriceCandles && priceSeries) {
        priceSeries.setData(volInfo.bluePriceCandles);
      }
      if (typeof volSeries.setMarkers === 'function') {
        volSeries.setMarkers((s.showVolHvLabels !== false && volInfo.markers.length) ? volInfo.markers : []);
      }
      if (s.showVolMa !== false && volInfo.maData) {
        let volMaSeries = (reuseHandles && reuseHandles.volMaSeries) ? reuseHandles.volMaSeries : null;
        if (!volMaSeries) {
          volMaSeries = chart.addLineSeries({
            color: s.theme === 'light' ? 'rgba(71, 85, 105, 0.55)' : 'rgba(203, 213, 225, 0.55)',
            lineWidth: 1,
            priceScaleId: volScaleId,
            priceLineVisible: false,
            lastValueVisible: false,
            title: '',
          });
        }
        volMaSeries.setData(volInfo.maData);
        volSeries._volMaSeries = volMaSeries;
      } else if (reuseHandles && reuseHandles.volMaSeries) {
        reuseHandles.volMaSeries.setData([]);
        volSeries._volMaSeries = reuseHandles.volMaSeries;
      }
    } else {
      if (typeof volSeries.setMarkers === 'function') volSeries.setMarkers([]);
      if (reuseHandles && reuseHandles.volMaSeries) {
        reuseHandles.volMaSeries.setData([]);
        volSeries._volMaSeries = reuseHandles.volMaSeries;
      }
    }
    updateRvolBadge();

    return volSeries;
  }

  function _ccDrawVolumeCandlesOverlay(state) {
    if (!state || state.chartType !== 'volcandles' || !state.volCandleCanvas || !state.chart || !state.priceSeries) return;
    const canvas = state.volCandleCanvas;
    const chart = state.chart;
    const priceSeries = state.priceSeries;
    const candles = (state.ctx && state.ctx.cleanCandles) || (state.curCtx && state.curCtx.cleanCandles) || [];
    const chartEl = state.chartEl;
    if (!chartEl) return;

    const totalW = chartEl.clientWidth || state.width || 0;
    const totalH = chartEl.clientHeight || state.height || 0;
    if (totalW <= 0 || totalH <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(totalW * dpr);
    const targetH = Math.round(totalH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      canvas.style.width = totalW + 'px';
      canvas.style.height = totalH + 'px';
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, totalW, totalH);
    if (!candles.length) return;

    let rightAxisW = 65;
    let timeAxisH = 26;
    try {
      const ps = chart.priceScale('right');
      if (ps && typeof ps.width === 'function') {
        const pw = ps.width();
        if (isFinite(pw) && pw > 0) rightAxisW = pw;
      }
      const ts = chart.timeScale();
      if (ts && typeof ts.height === 'function') {
        const th = ts.height();
        if (isFinite(th) && th > 0) timeAxisH = th;
      }
    } catch (_) {}

    const plotW = Math.max(10, totalW - rightAxisW);
    const plotH = Math.max(10, totalH - timeAxisH);

    const ts = chart.timeScale();
    const logicalRange = ts.getVisibleLogicalRange();
    const fromIdx = logicalRange ? Math.max(0, Math.floor(logicalRange.from) - 2) : 0;
    const toIdx = logicalRange ? Math.min(candles.length - 1, Math.ceil(logicalRange.to) + 2) : candles.length - 1;
    if (toIdx < fromIdx) return;

    const visibleBars = [];
    let volSum = 0;
    let volCount = 0;
    for (let i = fromIdx; i <= toIdx; i++) {
      const c = candles[i];
      if (!c) continue;
      const x = ts.timeToCoordinate(c.time);
      if (x == null || !isFinite(x)) continue;
      const v = Number(c.volume) || 0;
      if (v > 0) {
        volSum += v;
        volCount++;
      }
      visibleBars.push({ c, x, v });
    }
    if (!visibleBars.length) return;

    let barSpacing = plotW / Math.max(10, visibleBars.length);
    if (visibleBars.length >= 2) {
      let minDx = Infinity;
      for (let i = 1; i < visibleBars.length; i++) {
        const dx = visibleBars[i].x - visibleBars[i - 1].x;
        if (dx > 0.5 && dx < minDx) minDx = dx;
      }
      if (isFinite(minDx)) barSpacing = minDx;
    }

    const refVol = volCount > 0 ? (volSum / volCount) : 1;
    const baseW = Math.max(2, barSpacing * 0.72);
    const minW = Math.max(1.5, Math.min(baseW, barSpacing * 0.18));
    const maxW = Math.max(baseW, Math.min(barSpacing * 1.85, 42));

    const cs = state.cs || {};
    const upColor = cs.upColor || '#26a69a';
    const downColor = cs.downColor || '#ef5350';
    const wickUpColor = cs.wickUpColor || upColor;
    const wickDownColor = cs.wickDownColor || downColor;
    const wickW = Math.max(1, Math.min(2, barSpacing * 0.12));

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, plotW, plotH);
    ctx.clip();

    for (let i = 0; i < visibleBars.length; i++) {
      const { c, x, v } = visibleBars[i];
      const yO = priceSeries.priceToCoordinate(c.open);
      const yH = priceSeries.priceToCoordinate(c.high);
      const yL = priceSeries.priceToCoordinate(c.low);
      const yC = priceSeries.priceToCoordinate(c.close);
      if (yO == null || yH == null || yL == null || yC == null) continue;

      const isUp = c.close >= c.open;
      const bodyCol = isUp ? upColor : downColor;
      const wickCol = isUp ? wickUpColor : wickDownColor;

      let w = baseW;
      if (volCount > 0) {
        const ratio = v > 0 ? (v / refVol) : 0;
        w = ratio > 0 ? baseW * Math.pow(ratio, 0.6) : minW;
        w = Math.max(minW, Math.min(maxW, w));
      }

      const cx = Math.round(x) + (wickW % 2 === 1 ? 0.5 : 0);
      ctx.fillStyle = wickCol;
      ctx.fillRect(Math.round(x - wickW / 2), Math.round(yH), Math.max(1, Math.round(wickW)), Math.max(1, Math.round(yL - yH)));

      const topY = Math.min(yO, yC);
      const bodyH = Math.max(1.5, Math.abs(yC - yO));
      const leftX = Math.round(cx - w / 2);
      ctx.fillStyle = bodyCol;
      ctx.fillRect(leftX, Math.round(topY), Math.max(1, Math.round(w)), Math.round(bodyH));
    }

    ctx.restore();
  }

  function _ccScheduleVolumeCandlesDraw(state) {
    if (!state || state.chartType !== 'volcandles') return;
    if (state._vcRaf) return;
    state._vcRaf = requestAnimationFrame(() => {
      state._vcRaf = null;
      _ccDrawVolumeCandlesOverlay(state);
    });
  }

  function _ccAttachVolumeCandlesOverlay(state) {
    if (!state || state.chartType !== 'volcandles' || !state.chartEl || !state.chart) return;
    if (getComputedStyle(state.chartEl).position === 'static') {
      state.chartEl.style.position = 'relative';
    }
    const canvas = document.createElement('canvas');
    canvas.className = 'cc-vol-candles-canvas';
    canvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:2;';
    state.chartEl.appendChild(canvas);
    state.volCandleCanvas = canvas;

    state.chart.timeScale().subscribeVisibleLogicalRangeChange(() => {
      _ccScheduleVolumeCandlesDraw(state);
    });

    if (state.priceSeries && typeof state.priceSeries.update === 'function') {
      const origUpdate = state.priceSeries.update.bind(state.priceSeries);
      state.priceSeries.update = (bar) => {
        origUpdate(bar);
        _ccScheduleVolumeCandlesDraw(state);
      };
    }

    _ccScheduleVolumeCandlesDraw(state);
  }

  function createMradarPriceSeries(chart, chartType, cs) {
    const cfg = cs || {};
    if (chartType === 'ohlc') {
      return chart.addBarSeries({
        upColor: cfg.upColor || '#26a69a',
        downColor: cfg.downColor || '#ef5350',
        wickVisible: true,
        thinBars: !cfg.boldBars,
        priceLineVisible: cfg.showLastPriceLine !== false,
        lastValueVisible: cfg.showLastPriceLine !== false,
      });
    }
    if (chartType === 'volcandles') {
      return chart.addCandlestickSeries({
        upColor: 'rgba(0,0,0,0)',
        downColor: 'rgba(0,0,0,0)',
        borderVisible: false,
        borderUpColor: 'rgba(0,0,0,0)',
        borderDownColor: 'rgba(0,0,0,0)',
        wickUpColor: 'rgba(0,0,0,0)',
        wickDownColor: 'rgba(0,0,0,0)',
        priceLineVisible: cfg.showLastPriceLine !== false,
        lastValueVisible: cfg.showLastPriceLine !== false,
      });
    }
    return chart.addCandlestickSeries({
      upColor: cfg.upColor || '#26a69a',
      downColor: cfg.downColor || '#ef5350',
      borderVisible: !!cfg.borderVisible,
      borderUpColor: cfg.upColor || '#26a69a',
      borderDownColor: cfg.downColor || '#ef5350',
      wickUpColor: cfg.wickUpColor || cfg.upColor || '#26a69a',
      wickDownColor: cfg.wickDownColor || cfg.downColor || '#ef5350',
      priceLineVisible: cfg.showLastPriceLine !== false,
      lastValueVisible: cfg.showLastPriceLine !== false,
    });
  }

  function renderLwCardChart({
    container,
    candles,
    niftyCandles = null,
    timeframe = 'D',
    chartType = 'candles',
    scalePrefix = 'card_',
    statsEl = null,
    tableEl = null,
    symbol = '',
    chartsMap = null,
    observersMap = null,
    candlesMap = null,
    mapKey = null,
    updateGlobalMaxPriceSeries = false,
    maVisibility = null,
    onCrosshairMove = null,
  }) {
    if (!container || !candles || candles.length === 0 || typeof LightweightCharts === 'undefined') return null;

    const rect = container.getBoundingClientRect();
    const width = rect.width || container.clientWidth || 300;
    const height = rect.height || container.clientHeight || 200;

    const tf = timeframe || 'D';
    const isWeekly = (tf === 'W');
    const isDaily = (tf === 'D');
    const isIntraday = _ccIsIntradayTf(tf);
    const cs = getMradarChartSettings();
    const cfg = global._winConfig || WIN_CORE_DEFAULTS;
    const inp = cfg.inputs || WIN_CORE_DEFAULTS.inputs;
    const st = cfg.style || WIN_CORE_DEFAULTS.style;

    const styleSig = JSON.stringify([
      chartType, scalePrefix,
      cs.upColor, cs.downColor, cs.wickUpColor, cs.wickDownColor, cs.borderVisible, cs.boldBars, cs.showLastPriceLine,
      cs.showVolume, cs.volumeMode, cs.showVolMa, cs.showRightScale, cs.theme, cs.bgColor, cs.gridMode, cs.gridColor,
      cs.marginTop, cs.marginBottom, cs.marginRight, cs.crosshairMode, cs.crosshairColor, cs.crosshairStyle, cs.autoScale,
      st.ema10, st.ema20, st.sma50, st.sma200, st.sma30w, st.rs
    ]);

    const firstRaw = candles[0];
    const lastRaw = candles[candles.length - 1];
    const niftySig = niftyCandles && niftyCandles.length
      ? `${niftyCandles.length}:${niftyCandles[niftyCandles.length - 1].time}`
      : '0';
    const cacheKey = [
      symbol || scalePrefix || 'anon',
      tf,
      candles.length,
      firstRaw ? `${firstRaw.time}:${firstRaw.close}` : '0',
      lastRaw ? `${lastRaw.time}:${lastRaw.close}:${lastRaw.volume || 0}` : '0',
      niftySig,
      `${cs.volumeMode}|${cs.showVolume}|${cs.showVolVdu}|${cs.showVolHvLabels}|${cs.volBarColor}|${cs.showVolMa}|${cs.upColor}|${cs.downColor}|${cs.theme}|${cs.showRsLine}|${cs.showWinMarkers}`,
      `${inp.ema1Period}|${inp.ema2Period}|${inp.sma1Period}|${inp.sma2Period}|${inp.sma30wPeriod}|${inp.volLen}|${inp.vtLookback}|${inp.vtRows}|${inp.vtHvnPct}|${inp.vtLvnPct}`,
      `${st.dots && st.dots.visible}|${st.rs && st.rs.visible}|${st.ema10 && st.ema10.visible}|${st.ema20 && st.ema20.visible}|${st.sma50 && st.sma50.visible}|${st.sma200 && st.sma200.visible}|${st.sma30w && st.sma30w.visible}`
    ].join('|');

    let computed = _ccGetCached(cacheKey);
    if (!computed) {
      let alreadySorted = true;
      for (let i = 1; i < candles.length; i++) {
        if (candles[i].time < candles[i - 1].time) { alreadySorted = false; break; }
      }
      const ordered = alreadySorted ? candles : [...candles].sort((a, b) => a.time - b.time);
      const seenTimes = new Set();
      const cleanCandles = [];
      for (let i = 0; i < ordered.length; i++) {
        const c = ordered[i];
        const tSec = c.time > 1e11 ? Math.floor(c.time / 1000) : Math.floor(c.time);
        if (!seenTimes.has(tSec) && c.open != null && c.high != null && c.low != null && c.close != null) {
          seenTimes.add(tSec);
          cleanCandles.push({
            time: tSec,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            volume: c.volume || 0,
          });
        }
      }
      if (cleanCandles.length === 0) return null;

      const ema10Vals = _ccCalcEMA(cleanCandles, inp.ema1Period || 10);
      const ema20Vals = _ccCalcEMA(cleanCandles, inp.ema2Period || 20);
      const sma50Vals = _ccCalcSMA(cleanCandles, inp.sma1Period || 50);
      const sma200Vals = _ccCalcSMA(cleanCandles, inp.sma2Period || 200);
      const sma30wVals = _ccCalcSMA(cleanCandles, inp.sma30wPeriod || 30);
      const avgVolVals = _ccCalcAvgVol(cleanCandles, inp.volLen || 50);

      const maMaps = {
        ema10: new Map(),
        ema20: new Map(),
        sma50: new Map(),
        sma200: new Map(),
      };
      const maDataByKey = {
        ema10: [],
        ema20: [],
        sma50: [],
        sma200: [],
        sma30w: [],
      };
      for (let i = 0; i < cleanCandles.length; i++) {
        const t = cleanCandles[i].time;
        if (ema10Vals[i] != null) { maMaps.ema10.set(t, ema10Vals[i]); maDataByKey.ema10.push({ time: t, value: ema10Vals[i] }); }
        if (ema20Vals[i] != null) { maMaps.ema20.set(t, ema20Vals[i]); maDataByKey.ema20.push({ time: t, value: ema20Vals[i] }); }
        if (sma50Vals[i] != null) { maMaps.sma50.set(t, sma50Vals[i]); if (!isWeekly) maDataByKey.sma50.push({ time: t, value: sma50Vals[i] }); }
        if (sma200Vals[i] != null) { maMaps.sma200.set(t, sma200Vals[i]); if (!isWeekly) maDataByKey.sma200.push({ time: t, value: sma200Vals[i] }); }
        if (isWeekly && sma30wVals[i] != null) { maDataByKey.sma30w.push({ time: t, value: sma30wVals[i] }); }
      }

      const volOverlayCache = cs.showVolume !== false ? _ccComputeVolumeOverlayData(cleanCandles, cs) : null;

      let rsData = null;
      if (cs.showRsLine !== false && st.rs && st.rs.visible && niftyCandles && niftyCandles.length > 0) {
        const nMap = _ccGetNiftyDayMap(niftyCandles);
        if (nMap) {
          rsData = [];
          for (let i = 0; i < cleanCandles.length; i++) {
            const c = cleanCandles[i];
            const nClose = nMap.get(Math.floor(c.time / 86400));
            if (nClose != null && nClose > 0) {
              rsData.push({ time: c.time, value: (c.close / nClose) * 1000 });
            }
          }
        }
      }

      const winMarkers = (cs.showWinMarkers !== false && st.dots && st.dots.visible && typeof global.calculateWinMarkers === 'function')
        ? global.calculateWinMarkers(cleanCandles, ema10Vals, avgVolVals, isDaily)
        : [];

      const vt = (typeof global.calcVolumeTrigger === 'function')
        ? global.calcVolumeTrigger(cleanCandles, inp.vtLookback, inp.vtRows, inp.vtHvnPct, inp.vtLvnPct)
        : null;

      computed = { cleanCandles, maMaps, maDataByKey, volOverlayCache, rsData, winMarkers, vt };
      _ccSetCached(cacheKey, computed);
    }

    const { cleanCandles, maMaps, maDataByKey, volOverlayCache, rsData, winMarkers, vt } = computed;
    if (updateGlobalMaxPriceSeries) global._maxCleanCandles = cleanCandles;

    let state = container._ccReuseState;
    const externalChartMismatch = (chartsMap && mapKey != null && state && chartsMap[mapKey] !== state.chart);
    const canReuse = Boolean(
      state &&
      state.chart &&
      state.chartEl &&
      container.contains(state.chartEl) &&
      !externalChartMismatch &&
      state.styleSig === styleSig &&
      state.chartType === chartType
    );

    const volScaleId = `${scalePrefix}vol_scale`;
    const rsScaleId = `${scalePrefix}rs_scale`;

    if (canReuse) {
      const chart = state.chart;
      const priceSeries = state.priceSeries;
      if (Math.round(width) !== Math.round(state.width) || Math.round(height) !== Math.round(state.height) || state.isIntraday !== isIntraday) {
        chart.applyOptions({ width, height, timeScale: { timeVisible: isIntraday } });
        state.width = width;
        state.height = height;
        state.isIntraday = isIntraday;
      }

      if (state.vtPriceLine) {
        try { priceSeries.removePriceLine(state.vtPriceLine); } catch (_) {}
        state.vtPriceLine = null;
      }

      priceSeries.setData(cleanCandles);
      if (updateGlobalMaxPriceSeries) global._maxLwPriceSeries = priceSeries;
      if (state.ctx) state.ctx.cleanCandles = cleanCandles;
      state.cs = cs;
      if (chartType === 'volcandles') _ccScheduleVolumeCandlesDraw(state);

      const volSeries = renderMradarVolumeOverlay(chart, cleanCandles, volScaleId, cs, priceSeries, container, volOverlayCache, {
        volSeries: state.volSeries,
        volMaSeries: state.volMaSeries,
      });
      state.volSeries = volSeries;
      if (volSeries && volSeries._volMaSeries) state.volMaSeries = volSeries._volMaSeries;

      const setMaData = (key, cond) => {
        const s = state.maSeries[key];
        if (!s) return;
        const isVisible = cond && !(maVisibility && maVisibility[key] === false);
        s.setData(isVisible ? (maDataByKey[key] || []) : []);
      };
      setMaData('ema10', true);
      setMaData('ema20', true);
      setMaData('sma50', !isWeekly);
      setMaData('sma200', !isWeekly);
      setMaData('sma30w', isWeekly);

      if (rsData && rsData.length > 0 && st.rs) {
        if (!state.rsSeries) {
          state.rsSeries = chart.addLineSeries({
            color: _ccHexToRgba(st.rs.color || '#38bdf8', (st.rs.opacity != null ? st.rs.opacity : 100) / 100),
            lineWidth: st.rs.width || 1.4,
            lineStyle: st.rs.lineStyle || 0,
            priceScaleId: rsScaleId,
            priceLineVisible: false,
            lastValueVisible: false,
            title: '',
          });
          chart.priceScale(rsScaleId).applyOptions({ scaleMargins: { top: 0.05, bottom: 0.70 }, visible: false });
        }
        state.rsSeries.setData(rsData);
      } else if (state.rsSeries) {
        state.rsSeries.setData([]);
      }

      priceSeries.setMarkers(winMarkers && winMarkers.length ? winMarkers : []);

      if (vt && cs.showVtLine !== false && st.vt && st.vt.visible && isDaily && vt.isAboveClose) {
        state.vtPriceLine = priceSeries.createPriceLine({
          price: vt.price,
          color: _ccHexToRgba(st.vt.color || '#4863fc', (st.vt.opacity != null ? st.vt.opacity : 100) / 100),
          lineWidth: st.vt.width || 1.2,
          lineStyle: st.vt.lineStyle != null ? st.vt.lineStyle : LightweightCharts.LineStyle.Dashed,
          axisLabelVisible: false,
          title: '',
        });
      }

      if (tableEl && symbol && typeof global.renderWinHudTableHtml === 'function') {
        const details = typeof global.getStockDetails === 'function' ? global.getStockDetails(symbol) : { symbol };
        tableEl.innerHTML = global.renderWinHudTableHtml(cleanCandles, details, vt);
      }

      state.ctx.cleanCandles = cleanCandles;
      state.ctx.maMaps = maMaps;
      state.ctx.vt = vt;
      state.ctx.timeframe = tf;
      state.ctx.isWeekly = isWeekly;
      state.ctx.onCrosshairMove = onCrosshairMove;
      state.ctx.statsEl = statsEl;
      state.lastStatsKey = null;
      if (state.updateStats && !onCrosshairMove && statsEl) {
        state.updateStats(cleanCandles[cleanCandles.length - 1]);
      }

      if (chartsMap && mapKey != null) chartsMap[mapKey] = chart;
      if (candlesMap && mapKey != null) candlesMap[mapKey] = cleanCandles;
      if (typeof global.resetChartPriceScale === 'function') global.resetChartPriceScale(chart, 'right');
      if (typeof global.applyPreservedChartZoom === 'function') {
        if (global.applyPreservedChartZoom.length === 2) {
          global.applyPreservedChartZoom(cleanCandles.length, isWeekly);
        } else {
          global.applyPreservedChartZoom(chart, cleanCandles.length, tf);
        }
      }
      applyChartUiVisibilityFromSettings();
      return state.ctx;
    }

    // Full chart creation path (first render or theme/chartType changed)
    if (chartsMap && mapKey != null && chartsMap[mapKey]) {
      try { chartsMap[mapKey].remove(); } catch (e) { }
      delete chartsMap[mapKey];
    } else if (state && state.chart) {
      try { state.chart.remove(); } catch (e) { }
    }
    container.innerHTML = '';

    const chart = LightweightCharts.createChart(container, getMradarLwChartOptions(width, height, timeframe));
    if (chartsMap && mapKey != null) chartsMap[mapKey] = chart;

    const priceSeries = createMradarPriceSeries(chart, chartType, cs);
    priceSeries.setData(cleanCandles);
    if (updateGlobalMaxPriceSeries) global._maxLwPriceSeries = priceSeries;

    const volSeries = renderMradarVolumeOverlay(chart, cleanCandles, volScaleId, cs, priceSeries, container, volOverlayCache);

    const addMaSeries = (key, lineCfg, defaultColor, defaultWidth, cond = true) => {
      if (!lineCfg || !lineCfg.visible) return null;
      const isVisible = cond && !(maVisibility && maVisibility[key] === false);
      const data = isVisible ? (maDataByKey[key] || []) : [];
      const s = chart.addLineSeries({
        color: _ccHexToRgba(lineCfg.color || defaultColor, (lineCfg.opacity != null ? lineCfg.opacity : 85) / 100),
        lineWidth: lineCfg.width != null ? Number(lineCfg.width) : defaultWidth,
        lineStyle: lineCfg.lineStyle || 0,
        priceLineVisible: false,
        lastValueVisible: false,
        title: ''
      });
      s.setData(data);
      return s;
    };

    const maSeries = {
      ema10: addMaSeries('ema10', st.ema10, '#3b82f6', 1, true),
      ema20: addMaSeries('ema20', st.ema20, '#ef4444', 1, true),
      sma50: addMaSeries('sma50', st.sma50, '#06b6d4', 1, !isWeekly),
      sma200: addMaSeries('sma200', st.sma200, '#22c55e', 1.5, !isWeekly),
      sma30w: addMaSeries('sma30w', st.sma30w, '#f97316', 1, isWeekly),
    };

    let rsSeries = null;
    if (rsData && rsData.length > 0 && st.rs) {
      rsSeries = chart.addLineSeries({
        color: _ccHexToRgba(st.rs.color || '#38bdf8', (st.rs.opacity != null ? st.rs.opacity : 100) / 100),
        lineWidth: st.rs.width || 1.4,
        lineStyle: st.rs.lineStyle || 0,
        priceScaleId: rsScaleId,
        priceLineVisible: false,
        lastValueVisible: false,
        title: '',
      });
      chart.priceScale(rsScaleId).applyOptions({
        scaleMargins: { top: 0.05, bottom: 0.70 },
        visible: false,
      });
      rsSeries.setData(rsData);
    }

    if (winMarkers && winMarkers.length) {
      priceSeries.setMarkers(winMarkers);
    } else {
      priceSeries.setMarkers([]);
    }

    let vtPriceLine = null;
    if (vt && cs.showVtLine !== false && st.vt && st.vt.visible && isDaily && vt.isAboveClose) {
      vtPriceLine = priceSeries.createPriceLine({
        price: vt.price,
        color: _ccHexToRgba(st.vt.color || '#4863fc', (st.vt.opacity != null ? st.vt.opacity : 100) / 100),
        lineWidth: st.vt.width || 1.2,
        lineStyle: st.vt.lineStyle != null ? st.vt.lineStyle : LightweightCharts.LineStyle.Dashed,
        axisLabelVisible: false,
        title: '',
      });
    }

    if (tableEl && symbol && typeof global.renderWinHudTableHtml === 'function') {
      const details = typeof global.getStockDetails === 'function' ? global.getStockDetails(symbol) : { symbol };
      tableEl.innerHTML = global.renderWinHudTableHtml(cleanCandles, details, vt);
    }

    const ctx = { chart, priceSeries, volSeries, maSeries, maMaps, cleanCandles, vt, timeframe: tf, isWeekly, onCrosshairMove, statsEl };
    const chartEl = container.firstElementChild;

    state = {
      chart,
      chartEl,
      priceSeries,
      volSeries,
      volMaSeries: (volSeries && volSeries._volMaSeries) || null,
      maSeries,
      rsSeries,
      vtPriceLine,
      chartType,
      cs,
      styleSig,
      width,
      height,
      isIntraday,
      lastStatsKey: null,
      updateStats: null,
      ctx,
    };
    container._ccReuseState = state;
    if (chartType === 'volcandles') {
      _ccAttachVolumeCandlesOverlay(state);
    }

    const updateStats = (bar) => {
      const targetEl = state.ctx.statsEl;
      if (!targetEl || !bar) return;
      const barKey = `${bar.time}|${bar.open}|${bar.close}`;
      if (barKey === state.lastStatsKey) return;
      state.lastStatsKey = barKey;
      const isUp = bar.close >= bar.open;
      const color = isUp ? 'var(--lime)' : 'var(--red)';
      const pct = (((bar.close - bar.open) / bar.open) * 100).toFixed(1);
      const sign = isUp ? '+' : '';
      targetEl.innerHTML = `<span style="font-family:var(--mono);font-weight:600;margin-right:2px">${bar.close.toFixed(1)}</span>
                            <span style="color:${color};font-family:var(--mono);font-weight:600;margin-right:2px">${sign}${pct}%</span>`;
    };
    state.updateStats = updateStats;

    chart.subscribeCrosshairMove(param => {
      if (typeof state.ctx.onCrosshairMove === 'function') {
        state.ctx.onCrosshairMove(param, state.ctx);
      } else if (state.ctx.statsEl) {
        const curCandles = state.ctx.cleanCandles;
        if (!param || !param.time || !param.seriesData.get(state.priceSeries)) {
          if (curCandles && curCandles.length) updateStats(curCandles[curCandles.length - 1]);
          return;
        }
        updateStats(param.seriesData.get(state.priceSeries));
      }
    });

    if (candlesMap && mapKey != null) candlesMap[mapKey] = cleanCandles;

    if (typeof global.resetChartPriceScale === 'function') global.resetChartPriceScale(chart, 'right');
    if (typeof global.applyPreservedChartZoom === 'function') {
      if (global.applyPreservedChartZoom.length === 2) {
        global.applyPreservedChartZoom(cleanCandles.length, isWeekly);
      } else {
        global.applyPreservedChartZoom(chart, cleanCandles.length, tf);
      }
    }

    let _zoomSaveTimer = null;
    chart.timeScale().subscribeVisibleLogicalRangeChange(range => {
      if (typeof global.saveUserChartZoomPreference === 'function') {
        if (_zoomSaveTimer) clearTimeout(_zoomSaveTimer);
        _zoomSaveTimer = setTimeout(() => {
          _zoomSaveTimer = null;
          const cc = state.ctx.cleanCandles;
          global.saveUserChartZoomPreference(range, cc ? cc.length : 0, state.ctx.timeframe);
        }, 250);
      }
    });

    chart.subscribeDblClick(() => {
      const cc = state.ctx.cleanCandles;
      if (typeof global.resetChartPriceScale === 'function') global.resetChartPriceScale(chart, 'right');
      if (typeof global.applyPreservedChartZoom === 'function' && cc && cc.length) {
        if (global.applyPreservedChartZoom.length === 2) {
          global.applyPreservedChartZoom(cc.length, state.ctx.isWeekly);
        } else {
          global.applyPreservedChartZoom(chart, cc.length, state.ctx.timeframe);
        }
      }
    });

    if (observersMap && mapKey != null && typeof ResizeObserver !== 'undefined') {
      if (observersMap[mapKey]) {
        try { observersMap[mapKey].disconnect(); } catch (e) { }
      }
      let _resizeRaf = null;
      let _lastW = 0;
      let _lastH = 0;
      observersMap[mapKey] = new ResizeObserver(entries => {
        const activeChart = chartsMap ? chartsMap[mapKey] : state.chart;
        if (!entries || !entries.length || !activeChart) return;
        const cr = entries[0].contentRect;
        const nextW = Math.round(cr.width);
        const nextH = Math.round(cr.height);
        if (nextW <= 0 || nextH <= 0 || (nextW === _lastW && nextH === _lastH)) return;
        _lastW = nextW;
        _lastH = nextH;
        if (_resizeRaf) cancelAnimationFrame(_resizeRaf);
        _resizeRaf = requestAnimationFrame(() => {
          _resizeRaf = null;
          const liveChart = chartsMap ? chartsMap[mapKey] : state.chart;
          if (!liveChart) return;
          liveChart.applyOptions({ width: cr.width, height: cr.height });
          state.width = cr.width;
          state.height = cr.height;
          if (state.chartType === 'volcandles') _ccScheduleVolumeCandlesDraw(state);
          if (typeof global.resetChartPriceScale === 'function') global.resetChartPriceScale(liveChart, 'right');
          const cached = candlesMap ? candlesMap[mapKey] : state.ctx.cleanCandles;
          if (cached && cached.length > 0 && typeof global.applyPreservedChartZoom === 'function') {
            if (global.applyPreservedChartZoom.length === 2) {
              global.applyPreservedChartZoom(cached.length, state.ctx.isWeekly);
            } else {
              global.applyPreservedChartZoom(liveChart, cached.length, state.ctx.timeframe);
            }
          }
        });
      });
      observersMap[mapKey].observe(container);
    }

    applyChartUiVisibilityFromSettings();
    return ctx;
  }

  function renderHighlightedStatPill(label, valueText, tone) {
    const t = tone || {};
    const col = t.col || '#f8fafc';
    const bg = t.bg || 'rgba(56,189,248,0.14)';
    const bdr = t.bdr || 'rgba(56,189,248,0.42)';
    return `<span style="background:${bg};border:1px solid ${bdr};padding:1px 7px;border-radius:4px;white-space:nowrap;box-shadow:0 0 8px ${bg};"><span style="color:#e2e8f0;font-weight:700;">${label}:</span> <b style="color:${col};margin-left:3px;font-weight:800;">${valueText}</b></span>`;
  }

  function getRsHighlightTone(rsVal) {
    if (rsVal == null || isNaN(rsVal)) return { col: '#94a3b8', bg: 'rgba(148,163,184,0.10)', bdr: 'rgba(148,163,184,0.30)' };
    if (rsVal >= 90) return { col: '#4ade80', bg: 'rgba(74,222,128,0.18)', bdr: 'rgba(74,222,128,0.50)' };
    if (rsVal >= 80) return { col: '#2dd4bf', bg: 'rgba(45,212,191,0.18)', bdr: 'rgba(45,212,191,0.48)' };
    if (rsVal >= 60) return { col: '#fbbf24', bg: 'rgba(251,191,36,0.16)', bdr: 'rgba(251,191,36,0.45)' };
    return { col: '#f87171', bg: 'rgba(248,113,113,0.16)', bdr: 'rgba(248,113,113,0.45)' };
  }

  function getRvolHighlightTone(rVol) {
    if (rVol == null || isNaN(rVol)) return { col: '#94a3b8', bg: 'rgba(148,163,184,0.10)', bdr: 'rgba(148,163,184,0.30)' };
    if (rVol >= 110) return { col: '#4ade80', bg: 'rgba(34,197,94,0.18)', bdr: 'rgba(34,197,94,0.50)' };
    if (rVol >= 80) return { col: '#fb923c', bg: 'rgba(251,146,60,0.16)', bdr: 'rgba(251,146,60,0.45)' };
    return { col: '#f87171', bg: 'rgba(239,68,68,0.16)', bdr: 'rgba(239,68,68,0.45)' };
  }

  /**
   * Computes MarketSmith / IBD-style 1-99 RS percentile across a stock universe
   * using weighted multi-quarter performance (40% 3M + 20% 6M + 20% 9M + 20% 12M).
   */
  function computeMarketSmithRsMap(stocks) {
    const entries = [];
    for (let i = 0; i < (stocks || []).length; i++) {
      const s = stocks[i];
      if (!s || !s.symbol) continue;
      const p3 = s.perf_3m != null ? Number(s.perf_3m) : null;
      const p6 = s.perf_6m != null ? Number(s.perf_6m) : null;
      const p1y = s.perf_1y != null ? Number(s.perf_1y) : null;
      if (p3 == null && p6 == null && p1y == null) continue;
      const r3 = p3 != null ? p3 : (p6 != null ? p6 * 0.5 : (p1y || 0) * 0.25);
      const r6 = p6 != null ? p6 : (p3 != null ? p3 : (p1y || 0) * 0.5);
      const r12 = p1y != null ? p1y : r6;
      const r9 = (r6 + r12) / 2;
      const comp = r3 * 0.4 + r6 * 0.2 + r9 * 0.2 + r12 * 0.2;
      if (isFinite(comp)) {
        entries.push({ sym: String(s.symbol).toUpperCase().replace(/\.(NS|BO)$/i, '').trim(), comp });
      }
    }
    const sorted = entries.map(e => e.comp).sort((a, b) => a - b);
    const n = sorted.length;
    const map = {};
    if (!n) return map;
    for (let i = 0; i < entries.length; i++) {
      const val = entries[i].comp;
      let lo = 0, hi = n;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (sorted[mid] <= val) lo = mid + 1;
        else hi = mid;
      }
      const pct = n > 1 ? Math.min(99, Math.max(1, Math.round((lo / n) * 98) + 1)) : 99;
      map[entries[i].sym] = pct;
    }
    return map;
  }

  // ── TV-STYLE CHART SETTINGS MODAL (SHARED ACROSS ALL CHARTS) ────────────
  function _ensureChartSettingsStyles() {
    if (document.getElementById('mradar-cs-styles')) return;
    const style = document.createElement('style');
    style.id = 'mradar-cs-styles';
    style.textContent = `
      #mradar-cs-overlay {
        position: fixed; inset: 0; z-index: 999998; background: rgba(0,0,0,0.68);
        display: none; align-items: center; justify-content: center; backdrop-filter: blur(4px);
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
      }
      #mradar-cs-modal {
        width: 640px; max-width: 95vw; height: 480px; max-height: 90vh;
        background: #1a1d26; border: 1px solid #2e3342; border-radius: 10px;
        box-shadow: 0 20px 56px rgba(0,0,0,0.75); color: #e2e8f0;
        display: flex; flex-direction: column; overflow: hidden;
      }
      .mcs-hdr {
        display: flex; align-items: center; justify-content: space-between;
        padding: 14px 18px; border-bottom: 1px solid #2a2e39; font-size: 16px; font-weight: 700;
      }
      .mcs-hdr-close {
        background: none; border: none; color: #94a3b8; font-size: 18px; cursor: pointer;
        width: 28px; height: 28px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center;
      }
      .mcs-hdr-close:hover { background: rgba(255,255,255,0.08); color: #fff; }
      .mcs-body { flex: 1; display: flex; min-height: 0; }
      .mcs-nav {
        width: 185px; flex-shrink: 0; border-right: 1px solid #2a2e39; padding: 10px 0;
        display: flex; flex-direction: column; gap: 2px; background: #161922;
      }
      .mcs-nav-btn {
        display: flex; align-items: center; gap: 10px; padding: 10px 16px;
        background: transparent; border: none; color: #cbd5e1; font-size: 13px; font-weight: 500;
        cursor: pointer; text-align: left; transition: background 0.12s, color 0.12s;
      }
      .mcs-nav-btn:hover { background: rgba(255,255,255,0.05); color: #fff; }
      .mcs-nav-btn.active { background: #262b38; color: #fff; font-weight: 600; }
      .mcs-content { flex: 1; padding: 18px 22px; overflow-y: auto; display: flex; flex-direction: column; gap: 14px; }
      .mcs-sec-title { font-size: 10px; font-weight: 700; letter-spacing: 0.7px; color: #94a3b8; text-transform: uppercase; margin-top: 4px; }
      .mcs-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 30px; font-size: 13px; color: #e2e8f0; }
      .mcs-row label { display: flex; align-items: center; gap: 9px; cursor: pointer; user-select: none; }
      .mcs-row input[type="checkbox"] { width: 15px; height: 15px; accent-color: #2962ff; cursor: pointer; }
      .mcs-row input[type="color"] { width: 32px; height: 26px; padding: 1px; border: 1px solid #363c4e; border-radius: 5px; background: #131722; cursor: pointer; }
      .mcs-row select {
        background: #232734; border: 1px solid #363c4e; color: #f1f5f9; font-size: 12px;
        padding: 5px 10px; border-radius: 6px; outline: none; min-width: 145px; cursor: pointer;
      }
      .mcs-themes { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
      .mcs-theme-card {
        border: 1.5px solid #2e3342; border-radius: 8px; padding: 8px; cursor: pointer;
        background: #131722; transition: border-color 0.15s;
      }
      .mcs-theme-card.active { border-color: #f8fafc; }
      .mcs-theme-preview {
        height: 46px; border-radius: 5px; display: flex; align-items: flex-end; gap: 5px; padding: 8px 14px; margin-bottom: 6px;
      }
      .mcs-theme-preview.light { background: #ffffff; }
      .mcs-theme-preview.dark { background: #090b10; }
      .mcs-bar { width: 5px; border-radius: 1px; }
      .mcs-ftr {
        display: flex; align-items: center; justify-content: space-between;
        padding: 12px 18px; border-top: 1px solid #2a2e39; background: #161922;
      }
      .mcs-btn {
        padding: 7px 14px; border-radius: 6px; font-size: 12.5px; font-weight: 600; cursor: pointer;
        border: 1px solid #363c4e; background: #232734; color: #e2e8f0;
      }
      .mcs-btn:hover { background: #2d3343; }
      .mcs-btn-primary { background: #f8fafc; color: #0f172a; border-color: #f8fafc; }
      .mcs-btn-primary:hover { background: #e2e8f0; }
      @media (max-width: 640px) {
        #mradar-cs-modal { height: 86vh; }
        .mcs-body { flex-direction: column; }
        .mcs-nav { width: 100%; flex-direction: row; overflow-x: auto; border-right: none; border-bottom: 1px solid #2a2e39; padding: 6px; gap: 4px; scrollbar-width: none; }
        .mcs-nav-btn { padding: 7px 11px; white-space: nowrap; border-radius: 6px; font-size: 12px; }
        .mcs-content { padding: 14px; }
      }
    `;
    document.head.appendChild(style);
  }

  let _mcsDraft = null;
  let _mcsTab = 'canvas';

  function _refreshAllActiveCharts() {
    applyChartUiVisibilityFromSettings();
    if (typeof global.updateChartPanel === 'function' && global.ACTIVE_STOCK_SYMBOL) {
      global.updateChartPanel(global.ACTIVE_STOCK_SYMBOL);
    }
    if (typeof global.maxChartRefresh === 'function') {
      const ov = document.getElementById('max-chart-overlay');
      if (ov && (ov.classList.contains('open') || ov.style.display === 'flex' || ov.style.display === 'block')) {
        global.maxChartRefresh();
      }
    }
    if (typeof global.sccChartRebuildGrid === 'function') {
      const p = document.getElementById('scc-pane-chart');
      if (p && p.style.display !== 'none') global.sccChartRebuildGrid();
    }
    if (typeof global.sdRenderCharts === 'function' && global._sdCurrentSector && global._sdActiveTab === 'charts') {
      const ov = document.getElementById('sector-drill-overlay');
      if (ov && ov.style.display !== 'none') global.sdSwitchTab('charts');
    }
  }

  function _renderChartSettingsBody() {
    const body = document.getElementById('mcs-content');
    if (!body || !_mcsDraft) return;
    const d = _mcsDraft;
    const chk = (key, label) => `<div class="mcs-row"><label><input type="checkbox" data-cs-key="${key}" ${d[key] ? 'checked' : ''}><span>${label}</span></label></div>`;
    const colRow = (key, label) => `<div class="mcs-row"><span>${label}</span><input type="color" data-cs-key="${key}" value="${d[key]}"></div>`;

    if (_mcsTab === 'symbol') {
      body.innerHTML = `
        <div class="mcs-sec-title">Candles &amp; Bars</div>
        ${colRow('upColor', 'Up body color')}
        ${colRow('downColor', 'Down body color')}
        ${colRow('wickUpColor', 'Up wick color')}
        ${colRow('wickDownColor', 'Down wick color')}
        ${chk('borderVisible', 'Show candle borders')}
        ${chk('boldBars', 'Bold bars')}
      `;
    } else if (_mcsTab === 'volume') {
      body.innerHTML = `
        <div class="mcs-sec-title">Simple Volume &amp; Pocket Pivots</div>
        ${chk('showVolume', 'Show volume histogram')}
        <div class="mcs-row"><span>Volume mode</span>
          <select data-cs-key="volumeMode">
            <option value="simple" ${d.volumeMode !== 'classic' ? 'selected' : ''}>Simple Volume (PP + VDU + HVE)</option>
            <option value="classic" ${d.volumeMode === 'classic' ? 'selected' : ''}>Classic Up / Down</option>
          </select>
        </div>
        ${chk('showVolMa', 'Show 50-bar volume average line')}
        ${chk('showVolVdu', 'Highlight driest volume (Yellow VDU)')}
        ${chk('showVolHvLabels', 'Show HVE / HVY / HVQ labels')}
        ${chk('volBarColor', 'Bar Colour (color price candle on Blue High-Vol bars)')}
        ${chk('showVolRvol', 'Show RVol % badge on volume area')}
        <div class="mcs-sec-title">Color Key (Simple Volume)</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11.5px;color:#cbd5e1;background:#131722;padding:10px;border-radius:6px;border:1px solid #2a2e39;">
          <div><span style="color:#2196f3;font-weight:700;">● Blue</span> — Pocket Pivot (10d)</div>
          <div><span style="color:#22c55e;font-weight:700;">● Green</span> — Above-Avg Up</div>
          <div><span style="color:#ef4444;font-weight:700;">● Red</span> — Above-Avg Down</div>
          <div><span style="color:#facc15;font-weight:700;">● Yellow</span> — Driest Vol (20d)</div>
          <div><span style="color:#64748b;font-weight:700;">● Grey</span> — Below-Avg Noise</div>
        </div>
      `;
    } else if (_mcsTab === 'status') {
      body.innerHTML = `
        <div class="mcs-sec-title">Top Status &amp; Ratings</div>
        ${chk('showLegend', 'Show OHLC / P-MA legend')}
        ${chk('showMsRatings', 'Show MarketSmith 4-Score bar')}
        <div class="mcs-sec-title">Chart Overlays</div>
        ${chk('showRsLine', 'Show RS line vs Nifty 50')}
        ${chk('showWinMarkers', 'Show WIN signal markers (Purple / VCP / PP)')}
        ${chk('showVtLine', 'Show Volume Trigger line')}
        <div class="mcs-sec-title">Bottom Panels</div>
        ${chk('showHud', 'Show TECH &amp; FUNDA table')}
        ${chk('showQuarterly', 'Show Quarterly EPS / Sales table')}
      `;
    } else if (_mcsTab === 'scales') {
      body.innerHTML = `
        <div class="mcs-sec-title">Crosshair</div>
        <div class="mcs-row"><span>Crosshair mode</span>
          <select data-cs-key="crosshairMode">
            <option value="normal" ${d.crosshairMode === 'normal' ? 'selected' : ''}>Normal (Free)</option>
            <option value="magnet" ${d.crosshairMode === 'magnet' ? 'selected' : ''}>Magnet (OHLC Snap)</option>
          </select>
        </div>
        ${colRow('crosshairColor', 'Crosshair color')}
        <div class="mcs-row"><span>Crosshair line style</span>
          <select data-cs-key="crosshairStyle" data-cs-type="number">
            <option value="0" ${Number(d.crosshairStyle) === 0 ? 'selected' : ''}>Solid</option>
            <option value="2" ${Number(d.crosshairStyle) === 2 ? 'selected' : ''}>Dashed</option>
            <option value="3" ${Number(d.crosshairStyle) === 3 ? 'selected' : ''}>Dotted</option>
          </select>
        </div>
        <div class="mcs-sec-title">Price Scale</div>
        ${chk('showRightScale', 'Show right price scale')}
        ${chk('showLastPriceLine', 'Show last price line &amp; tag')}
        ${chk('autoScale', 'Auto-scale price axis')}
      `;
    } else {
      body.innerHTML = `
        <div class="mcs-sec-title">Theme</div>
        <div class="mcs-themes">
          <div class="mcs-theme-card ${d.theme === 'light' ? 'active' : ''}" data-cs-theme="light">
            <div class="mcs-theme-preview light">
              <div class="mcs-bar" style="height:18px;background:#089981;"></div>
              <div class="mcs-bar" style="height:14px;background:#089981;"></div>
              <div class="mcs-bar" style="height:26px;background:#f23645;"></div>
              <div class="mcs-bar" style="height:16px;background:#089981;"></div>
              <div class="mcs-bar" style="height:24px;background:#089981;"></div>
            </div>
            <div style="font-size:12px;font-weight:600;color:#e2e8f0;">Light</div>
          </div>
          <div class="mcs-theme-card ${d.theme !== 'light' ? 'active' : ''}" data-cs-theme="dark">
            <div class="mcs-theme-preview dark">
              <div class="mcs-bar" style="height:18px;background:#26a69a;"></div>
              <div class="mcs-bar" style="height:14px;background:#26a69a;"></div>
              <div class="mcs-bar" style="height:26px;background:#ef5350;"></div>
              <div class="mcs-bar" style="height:16px;background:#26a69a;"></div>
              <div class="mcs-bar" style="height:24px;background:#26a69a;"></div>
            </div>
            <div style="font-size:12px;font-weight:600;color:#e2e8f0;">Dark</div>
          </div>
        </div>
        <div class="mcs-sec-title">Chart Basic Styles</div>
        ${colRow('bgColor', 'Background')}
        <div class="mcs-row"><span>Grid lines</span>
          <select data-cs-key="gridMode">
            <option value="none" ${d.gridMode === 'none' ? 'selected' : ''}>None</option>
            <option value="both" ${d.gridMode === 'both' ? 'selected' : ''}>Vertical &amp; Horizontal</option>
            <option value="horz" ${d.gridMode === 'horz' ? 'selected' : ''}>Horizontal only</option>
            <option value="vert" ${d.gridMode === 'vert' ? 'selected' : ''}>Vertical only</option>
          </select>
        </div>
        ${colRow('gridColor', 'Grid line color')}
        <div class="mcs-sec-title">Margins</div>
        <div class="mcs-row"><span>Top</span>
          <div style="display:flex;align-items:center;gap:6px;">
            <input type="number" min="0" max="45" step="1" data-cs-key="marginTop" data-cs-type="number" value="${d.marginTop != null ? d.marginTop : 8}" style="width:68px;background:#131722;border:1px solid #363c4e;color:#e2e8f0;border-radius:5px;padding:4px 8px;font-size:12px;">
            <span style="font-size:11px;color:#94a3b8;width:24px;">%</span>
          </div>
        </div>
        <div class="mcs-row"><span>Bottom</span>
          <div style="display:flex;align-items:center;gap:6px;">
            <input type="number" min="0" max="45" step="1" data-cs-key="marginBottom" data-cs-type="number" value="${d.marginBottom != null ? d.marginBottom : 22}" style="width:68px;background:#131722;border:1px solid #363c4e;color:#e2e8f0;border-radius:5px;padding:4px 8px;font-size:12px;">
            <span style="font-size:11px;color:#94a3b8;width:24px;">%</span>
          </div>
        </div>
        <div class="mcs-row"><span>Right</span>
          <div style="display:flex;align-items:center;gap:6px;">
            <input type="number" min="0" max="50" step="1" data-cs-key="marginRight" data-cs-type="number" value="${d.marginRight != null ? d.marginRight : 5}" style="width:68px;background:#131722;border:1px solid #363c4e;color:#e2e8f0;border-radius:5px;padding:4px 8px;font-size:12px;">
            <span style="font-size:11px;color:#94a3b8;width:24px;">bars</span>
          </div>
        </div>
      `;
    }

    body.querySelectorAll('[data-cs-key]').forEach(el => {
      el.addEventListener('change', () => {
        const k = el.getAttribute('data-cs-key');
        if (el.type === 'checkbox') _mcsDraft[k] = el.checked;
        else if (el.getAttribute('data-cs-type') === 'number') _mcsDraft[k] = Number(el.value);
        else _mcsDraft[k] = el.value;
      });
    });
    body.querySelectorAll('[data-cs-theme]').forEach(card => {
      card.addEventListener('click', () => {
        const t = card.getAttribute('data-cs-theme');
        _mcsDraft.theme = t;
        _mcsDraft.bgColor = t === 'light' ? '#ffffff' : '#090b10';
        _mcsDraft.gridColor = t === 'light' ? '#cbd5e1' : '#1e293b';
        _renderChartSettingsBody();
      });
    });
  }

  function openChartSettingsModal() {
    _ensureChartSettingsStyles();
    let overlay = document.getElementById('mradar-cs-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'mradar-cs-overlay';
      overlay.innerHTML = `
        <div id="mradar-cs-modal" onclick="event.stopPropagation()">
          <div class="mcs-hdr">
            <span>Settings</span>
            <button class="mcs-hdr-close" id="mcs-close-btn" title="Close">✕</button>
          </div>
          <div class="mcs-body">
            <div class="mcs-nav">
              <button class="mcs-nav-btn" data-mcs-tab="symbol">🕯 Symbol</button>
              <button class="mcs-nav-btn" data-mcs-tab="volume">📊 Volume</button>
              <button class="mcs-nav-btn" data-mcs-tab="status">☰ Status line</button>
              <button class="mcs-nav-btn" data-mcs-tab="scales">⇵ Scales and lines</button>
              <button class="mcs-nav-btn active" data-mcs-tab="canvas">✎ Canvas</button>
            </div>
            <div class="mcs-content" id="mcs-content"></div>
          </div>
          <div class="mcs-ftr">
            <button class="mcs-btn" id="mcs-defaults-btn">Apply defaults</button>
            <div style="display:flex;gap:8px;">
              <button class="mcs-btn" id="mcs-cancel-btn">Cancel</button>
              <button class="mcs-btn mcs-btn-primary" id="mcs-save-btn">Save</button>
            </div>
          </div>
        </div>
      `;
      overlay.addEventListener('click', () => { overlay.style.display = 'none'; });
      document.body.appendChild(overlay);

      overlay.querySelectorAll('[data-mcs-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
          _mcsTab = btn.getAttribute('data-mcs-tab');
          overlay.querySelectorAll('[data-mcs-tab]').forEach(b => b.classList.toggle('active', b === btn));
          _renderChartSettingsBody();
        });
      });
      document.getElementById('mcs-close-btn').addEventListener('click', () => { overlay.style.display = 'none'; });
      document.getElementById('mcs-cancel-btn').addEventListener('click', () => { overlay.style.display = 'none'; });
      document.getElementById('mcs-defaults-btn').addEventListener('click', () => {
        _mcsDraft = Object.assign({}, MRADAR_CHART_SETTINGS_DEFAULTS);
        _renderChartSettingsBody();
      });
      document.getElementById('mcs-save-btn').addEventListener('click', () => {
        saveMradarChartSettings(_mcsDraft);
        overlay.style.display = 'none';
        _refreshAllActiveCharts();
      });
    }
    _mcsDraft = getMradarChartSettings();
    overlay.style.display = 'flex';
    _renderChartSettingsBody();
  }

  // ── TRADINGVIEW QUICK INTERVAL SWITCHER MODAL (0-9 on Chart) ──
  const TV_INTERVAL_OPTIONS = [
    { tf: '1m',  short: '1m',  label: '1 minute',      aliases: ['1m', '1min', '1'] },
    { tf: '2m',  short: '2m',  label: '2 minutes',     aliases: ['2', '2m', '2min'] },
    { tf: '3m',  short: '3m',  label: '3 minutes',     aliases: ['3', '3m', '3min'] },
    { tf: '5m',  short: '5m',  label: '5 minutes',     aliases: ['5', '5m', '5min'] },
    { tf: '10m', short: '10m', label: '10 minutes',    aliases: ['10', '10m', '10min'] },
    { tf: '15m', short: '15m', label: '15 minutes',    aliases: ['15', '15m', '15min'] },
    { tf: '30m', short: '30m', label: '30 minutes',    aliases: ['30', '30m', '30min'] },
    { tf: '45m', short: '45m', label: '45 minutes',    aliases: ['45', '45m', '45min'] },
    { tf: '1H',  short: '1H',  label: '1 hour (60m)',  aliases: ['60', '60m', '1h', 'h', '1hr'] },
    { tf: '2H',  short: '2H',  label: '2 hours',       aliases: ['120', '2h', '2hr'] },
    { tf: '4H',  short: '4H',  label: '4 hours',       aliases: ['240', '4h', '4hr'] },
    { tf: 'D',   short: '1D',  label: '1 day',         aliases: ['d', '1d', 'day'] },
    { tf: 'W',   short: '1W',  label: '1 week',        aliases: ['w', '1w', 'wk', 'week'] },
    { tf: 'M',   short: '1M',  label: '1 month',       aliases: ['1mo', 'mo', 'm', 'month'] }
  ];

  function _ccResolveChartTarget() {
    const maxOverlay = document.getElementById('chart-max-overlay');
    if (maxOverlay && maxOverlay.style.display !== 'none') {
      const tfSel = document.getElementById('max-chart-timeframe');
      const curTf = (tfSel && tfSel.value) || global._sdChartsInterval || 'D';
      return {
        currentTf: curTf,
        apply: tf => {
          if (typeof global.maxChartChangeTimeframe === 'function') global.maxChartChangeTimeframe(tf);
        }
      };
    }
    const sccPane = document.getElementById('scc-pane-chart');
    if (sccPane && sccPane.style.display !== 'none' && typeof global.sccChartSetTimeframe === 'function') {
      const idx = global._sccActivePanelIndex || 0;
      const curTf = (global._sccChartTimeframes && global._sccChartTimeframes[idx]) || 'D';
      return {
        currentTf: curTf,
        apply: tf => global.sccChartSetTimeframe(idx, tf)
      };
    }
    const scContainer = document.getElementById('chart-lw-container');
    if (scContainer && scContainer.offsetParent !== null && typeof global.setChartTf === 'function') {
      return {
        currentTf: global.ACTIVE_CHART_TIMEFRAME || 'D',
        apply: tf => global.setChartTf(tf, document.getElementById('btn-tf-' + tf))
      };
    }
    return null;
  }

  function _ccMatchIntervals(rawInput) {
    const raw = String(rawInput || '').trim();
    const low = raw.toLowerCase();
    if (!raw) return TV_INTERVAL_OPTIONS.slice();

    // Exact uppercase "M" or "1M" means Monthly, lowercase "1m" means 1 minute
    if (raw === '1M' || raw === 'M' || low === 'mo' || low === '1mo') {
      return [TV_INTERVAL_OPTIONS.find(o => o.tf === 'M')];
    }
    if (raw === '1m') {
      return [TV_INTERVAL_OPTIONS.find(o => o.tf === '1m'), TV_INTERVAL_OPTIONS.find(o => o.tf === 'M')];
    }

    const scored = [];
    for (let i = 0; i < TV_INTERVAL_OPTIONS.length; i++) {
      const opt = TV_INTERVAL_OPTIONS[i];
      let score = 999;
      if (opt.tf.toLowerCase() === low || opt.short.toLowerCase() === low || opt.aliases.includes(low)) {
        score = 0;
      } else if (opt.aliases.some(a => a.startsWith(low)) || opt.short.toLowerCase().startsWith(low)) {
        score = 1;
      } else if (opt.label.toLowerCase().includes(low)) {
        score = 2;
      } else if (low === '1' && ['1m', '10m', '15m', '1H', 'D', 'W', 'M'].includes(opt.tf)) {
        score = opt.tf === '1m' ? 0 : (opt.tf === '10m' || opt.tf === '15m' ? 2 : 3);
      }
      if (score < 999) scored.push({ score, idx: i, opt });
    }
    scored.sort((a, b) => a.score - b.score || a.idx - b.idx);
    return scored.map(x => x.opt);
  }

  function openChartIntervalQuickModal(initialChar, onApplyOverride, currentTfOverride) {
    const target = onApplyOverride
      ? { apply: onApplyOverride, currentTf: currentTfOverride || 'D' }
      : _ccResolveChartTarget();
    if (!target) return;

    const existing = document.getElementById('tv-quick-interval-modal');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'tv-quick-interval-modal';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.45);z-index:10090;display:flex;align-items:center;justify-content:center;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;';

    const modal = document.createElement('div');
    modal.style.cssText = 'width:300px;max-width:92vw;background:#1e222d;border:1px solid #363a45;border-radius:10px;color:#d1d4dc;box-shadow:0 18px 46px rgba(0,0,0,0.72);overflow:hidden;';

    modal.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;padding:11px 16px;border-bottom:1px solid #2a2e39;">
        <span style="font-size:14px;font-weight:600;color:#f0f3fa;">Change interval</span>
        <button id="tvi-close" type="button" style="background:none;border:none;color:#868993;font-size:16px;cursor:pointer;line-height:1;">✕</button>
      </div>
      <div style="padding:14px 16px 8px;">
        <input id="tvi-input" type="text" autocomplete="off" spellcheck="false" placeholder="e.g. 60, 15, 1H, 1D, 1W, 1M"
          style="width:100%;box-sizing:border-box;text-align:center;font-size:18px;font-weight:600;background:#131722;color:#f0f3fa;border:1.5px solid #2962ff;border-radius:6px;padding:8px 10px;outline:none;font-family:'JetBrains Mono',monospace;">
        <div id="tvi-preview" style="margin-top:6px;min-height:16px;text-align:center;font-size:11px;color:#94a3b8;"></div>
      </div>
      <div id="tvi-list" style="max-height:220px;overflow-y:auto;padding:4px 8px 10px;"></div>
    `;

    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    const inputEl = modal.querySelector('#tvi-input');
    const previewEl = modal.querySelector('#tvi-preview');
    const listEl = modal.querySelector('#tvi-list');

    let matches = [];
    let activeIdx = 0;

    const closeModal = () => {
      document.removeEventListener('keydown', onModalDocKey, true);
      overlay.remove();
    };

    const commitSelection = opt => {
      if (!opt) return;
      closeModal();
      target.apply(opt.tf);
    };

    const renderMatches = () => {
      matches = _ccMatchIntervals(inputEl.value);
      if (activeIdx >= matches.length) activeIdx = 0;
      if (activeIdx < 0) activeIdx = Math.max(0, matches.length - 1);

      const selOpt = matches[activeIdx] || null;
      previewEl.textContent = selOpt ? `${selOpt.short}  •  ${selOpt.label}` : 'No matching interval (try 1, 3, 5, 10, 15, 30, 45, 60, D, W, M)';
      previewEl.style.color = selOpt ? '#38bdf8' : '#ef4444';

      listEl.innerHTML = '';
      matches.forEach((opt, i) => {
        const row = document.createElement('div');
        const isHighlighted = i === activeIdx;
        const isCurrent = opt.tf === target.currentTf;
        row.style.cssText = `display:flex;align-items:center;justify-content:space-between;padding:7px 10px;border-radius:6px;cursor:pointer;font-size:12px;margin-bottom:2px;background:${isHighlighted ? '#2962ff' : 'transparent'};color:${isHighlighted ? '#ffffff' : '#d1d4dc'};`;
        row.innerHTML = `
          <div style="display:flex;align-items:center;gap:10px;">
            <span style="min-width:34px;font-family:'JetBrains Mono',monospace;font-weight:700;">${opt.short}</span>
            <span>${opt.label}</span>
          </div>
          ${isCurrent ? `<span style="font-size:10px;padding:1px 6px;border-radius:4px;background:${isHighlighted ? 'rgba(255,255,255,0.22)' : '#2a2e39'};color:${isHighlighted ? '#ffffff' : '#94a3b8'};">Active</span>` : ''}
        `;
        row.addEventListener('mouseenter', () => {
          activeIdx = i;
          renderMatches();
        });
        row.addEventListener('click', e => {
          e.stopPropagation();
          commitSelection(opt);
        });
        listEl.appendChild(row);
      });
    };

    const onModalDocKey = e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
      }
    };
    document.addEventListener('keydown', onModalDocKey, true);

    inputEl.addEventListener('input', () => {
      activeIdx = 0;
      renderMatches();
    });
    inputEl.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (matches.length) { activeIdx = (activeIdx + 1) % matches.length; renderMatches(); }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (matches.length) { activeIdx = (activeIdx - 1 + matches.length) % matches.length; renderMatches(); }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (matches[activeIdx]) commitSelection(matches[activeIdx]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeModal();
      }
    });

    modal.querySelector('#tvi-close').addEventListener('click', closeModal);
    overlay.addEventListener('mousedown', e => {
      if (e.target === overlay) closeModal();
    });

    inputEl.value = initialChar != null ? String(initialChar) : '';
    renderMatches();
    inputEl.focus();
    const len = inputEl.value.length;
    try { inputEl.setSelectionRange(len, len); } catch (_) {}
  }

  if (!global._ccQuickIntervalListenerWired) {
    global._ccQuickIntervalListenerWired = true;
    document.addEventListener('keydown', e => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!/^[0-9]$/.test(e.key)) return;
      const t = e.target;
      const tag = t && t.tagName ? t.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
      if (document.getElementById('tv-quick-interval-modal')) return;
      if (document.getElementById('tv-pricenote-modal') || document.getElementById('tv-coords-modal')) return;
      const csOverlay = document.getElementById('mradar-cs-overlay');
      if (csOverlay && csOverlay.style.display !== 'none') return;

      const resolved = _ccResolveChartTarget();
      if (!resolved) return;
      e.preventDefault();
      e.stopPropagation();
      openChartIntervalQuickModal(e.key, resolved.apply, resolved.currentTf);
    });
  }

  global.chartTfToFetchSpec = _ccTfToFetchSpec;
  global.chartResampleCandles = _ccResampleCandles;
  global.openChartIntervalQuickModal = openChartIntervalQuickModal;
  global.clearChartComputedCache = clearChartComputedCache;
  global.getMradarChartSettings = getMradarChartSettings;
  global.saveMradarChartSettings = saveMradarChartSettings;
  global.LS_MRADAR_CHART_SETTINGS = LS_MRADAR_CHART_SETTINGS;
  global.getMradarLwChartOptions = getMradarLwChartOptions;
  global.renderMradarVolumeOverlay = renderMradarVolumeOverlay;
  global.applyChartUiVisibilityFromSettings = applyChartUiVisibilityFromSettings;
  global.openChartSettingsModal = openChartSettingsModal;
  global.renderLwCardChart = renderLwCardChart;
  global.createMradarPriceSeries = createMradarPriceSeries;
  global.attachMradarVolumeCandlesOverlay = _ccAttachVolumeCandlesOverlay;
  global.scheduleMradarVolumeCandlesDraw = _ccScheduleVolumeCandlesDraw;
  global.renderHighlightedStatPill = renderHighlightedStatPill;
  global.getRsHighlightTone = getRsHighlightTone;
  global.getRvolHighlightTone = getRvolHighlightTone;
  global.computeMarketSmithRsMap = computeMarketSmithRsMap;
})(window);
