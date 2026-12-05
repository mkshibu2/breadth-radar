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

  function saveMradarChartSettings(next) {
    const merged = Object.assign({}, MRADAR_CHART_SETTINGS_DEFAULTS, next || {});
    try {
      localStorage.setItem(LS_MRADAR_CHART_SETTINGS, JSON.stringify(merged));
    } catch (e) { }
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
        timeVisible: timeframe === '1H' || timeframe === '15m',
        secondsVisible: false,
        rightOffset: Math.max(0, Number(cs.marginRight != null ? cs.marginRight : 5)),
      },
    };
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

  function renderMradarVolumeOverlay(chart, cleanCandles, volScaleId, cs, priceSeries, containerEl) {
    const s = cs || getMradarChartSettings();
    if (containerEl) {
      containerEl.querySelectorAll('.mradar-rvol-badge').forEach(el => el.remove());
    }
    const volSeries = chart.addHistogramSeries({
      priceFormat: { type: 'volume' },
      priceScaleId: volScaleId,
      visible: s.showVolume !== false,
    });
    chart.priceScale(volScaleId).applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
      visible: false,
    });

    if (s.showVolume === false || !cleanCandles || !cleanCandles.length) {
      volSeries.setData([]);
      return volSeries;
    }

    const avgVol50 = _ccCalcAvgVol(cleanCandles, 50);

    const renderRvolBadge = () => {
      if (s.showVolRvol === false || !containerEl || !cleanCandles.length) return;
      const n = cleanCandles.length;
      const lastVol = Number(cleanCandles[n - 1].volume || 0);
      const lookback = Math.min(50, n - 1);
      if (lookback <= 0) return;
      let volSum = 0;
      for (let idx = n - 1 - lookback; idx < n - 1; idx++) {
        volSum += Number(cleanCandles[idx].volume || 0);
      }
      const avg = volSum / lookback;
      if (avg <= 0) return;
      if (getComputedStyle(containerEl).position === 'static') {
        containerEl.style.position = 'relative';
      }
      const rvolPct = Math.round((lastVol / avg) * 100);
      const bg = rvolPct >= 150 ? 'rgba(29, 78, 216, 0.9)' : (rvolPct >= 100 ? 'rgba(21, 128, 61, 0.9)' : 'rgba(153, 27, 27, 0.9)');
      const badge = document.createElement('div');
      badge.className = 'mradar-rvol-badge';
      badge.textContent = `RVol: ${rvolPct} %`;
      const posCss = (typeof window !== 'undefined' && window.innerWidth <= 768) ? 'right:6px;bottom:44px;' : 'right:65px;bottom:114px;';
      badge.style.cssText = `position:absolute;${posCss}z-index:19;pointer-events:none;padding:2px 8px;border-radius:3px;font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:700;color:#f8fafc;background:${bg};border:1px solid rgba(255,255,255,0.16);box-shadow:0 2px 6px rgba(0,0,0,0.45);letter-spacing:0.2px;`;
      containerEl.appendChild(badge);
    };

    if (s.volumeMode === 'classic') {
      volSeries.setData(cleanCandles.map(c => ({
        time: c.time,
        value: c.volume,
        color: c.close >= c.open
          ? _ccHexToRgba(s.upColor || '#26a69a', 0.45)
          : _ccHexToRgba(s.downColor || '#ef5350', 0.45),
      })));
      renderRvolBadge();
      return volSeries;
    }

    const markers = [];
    const blueBarIndices = new Set();
    let runningMaxAll = 0;
    let lastHvMarkerIdx = -99;

    const volData = cleanCandles.map((c, i) => {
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

      // Driest Volume (VDU): Lowest volume in prior 20 bars and below 50-bar average
      let minVol20 = Infinity;
      const vduStart = Math.max(0, i - 19);
      for (let j = vduStart; j <= i; j++) {
        const v = cleanCandles[j].volume || 0;
        if (v > 0 && v < minVol20) minVol20 = v;
      }
      const isDryVol = s.showVolVdu !== false && i >= 19 && curVol > 0 && curVol <= minVol20 && curVol < avg;

      let col;
      if (isPocketPivot) {
        col = '#2196f3'; // Blue: Pocket Pivot Volume
        blueBarIndices.add(i);
      } else if (curVol >= avg) {
        col = isUpBar ? '#22c55e' : '#ef4444'; // Green / Red: Above-avg Up / Down
      } else if (isDryVol) {
        col = '#facc15'; // Yellow: Driest volume (20-bar low & below avg)
      } else {
        col = 'rgba(100, 116, 139, 0.35)'; // Dark Grey: Below-avg noise
      }

      // HVE / HVY / HVQ labels (above average volume, spaced >= 10 bars to keep clean)
      if (s.showVolHvLabels !== false && curVol >= avg && curVol > 0 && i >= 20) {
        const isHve = curVol > runningMaxAll && i >= 63;
        let max252 = 0;
        for (let j = Math.max(0, i - 251); j < i; j++) {
          if ((cleanCandles[j].volume || 0) > max252) max252 = cleanCandles[j].volume || 0;
        }
        let max63 = 0;
        for (let j = Math.max(0, i - 62); j < i; j++) {
          if ((cleanCandles[j].volume || 0) > max63) max63 = cleanCandles[j].volume || 0;
        }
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

      return { time: c.time, value: curVol, color: col };
    });

    volSeries.setData(volData);
    if (s.volBarColor && priceSeries && blueBarIndices.size > 0) {
      priceSeries.setData(cleanCandles.map((c, idx) => (
        blueBarIndices.has(idx)
          ? Object.assign({}, c, { color: '#2196f3', wickColor: '#2196f3', borderColor: '#2196f3' })
          : c
      )));
    }
    renderRvolBadge();
    if (s.showVolHvLabels !== false && markers.length && typeof volSeries.setMarkers === 'function') {
      volSeries.setMarkers(markers);
    }

    if (s.showVolMa !== false) {
      const volMaSeries = chart.addLineSeries({
        color: s.theme === 'light' ? 'rgba(71, 85, 105, 0.55)' : 'rgba(203, 213, 225, 0.55)',
        lineWidth: 1,
        priceScaleId: volScaleId,
        priceLineVisible: false,
        lastValueVisible: false,
        title: '',
      });
      const maData = [];
      for (let i = 0; i < cleanCandles.length; i++) {
        if (avgVol50[i] != null) maData.push({ time: cleanCandles[i].time, value: avgVol50[i] });
      }
      volMaSeries.setData(maData);
    }

    return volSeries;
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

    if (chartsMap && mapKey != null && chartsMap[mapKey]) {
      try { chartsMap[mapKey].remove(); } catch (e) { }
      delete chartsMap[mapKey];
    }
    container.innerHTML = '';

    const rect = container.getBoundingClientRect();
    const width = rect.width || container.clientWidth || 300;
    const height = rect.height || container.clientHeight || 200;

    const sorted = [...candles].sort((a, b) => a.time - b.time);
    const seenTimes = new Set();
    const cleanCandles = [];
    for (const c of sorted) {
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
    if (updateGlobalMaxPriceSeries) global._maxCleanCandles = cleanCandles;

    const cs = getMradarChartSettings();
    const chart = LightweightCharts.createChart(container, getMradarLwChartOptions(width, height, timeframe));

    if (chartsMap && mapKey != null) chartsMap[mapKey] = chart;

    let priceSeries;
    if (chartType === 'ohlc') {
      priceSeries = chart.addBarSeries({
        upColor: cs.upColor || '#26a69a',
        downColor: cs.downColor || '#ef5350',
        wickVisible: true,
        priceLineVisible: cs.showLastPriceLine !== false,
        lastValueVisible: cs.showLastPriceLine !== false,
      });
    } else {
      priceSeries = chart.addCandlestickSeries({
        upColor: cs.upColor || '#26a69a',
        downColor: cs.downColor || '#ef5350',
        borderVisible: !!cs.borderVisible,
        borderUpColor: cs.upColor || '#26a69a',
        borderDownColor: cs.downColor || '#ef5350',
        wickUpColor: cs.wickUpColor || cs.upColor || '#26a69a',
        wickDownColor: cs.wickDownColor || cs.downColor || '#ef5350',
        priceLineVisible: cs.showLastPriceLine !== false,
        lastValueVisible: cs.showLastPriceLine !== false,
      });
    }
    priceSeries.setData(cleanCandles);
    if (updateGlobalMaxPriceSeries) global._maxLwPriceSeries = priceSeries;

    const volScaleId = `${scalePrefix}vol_scale`;
    const volSeries = renderMradarVolumeOverlay(chart, cleanCandles, volScaleId, cs, priceSeries, container);

    const tf = timeframe || 'D';
    const isWeekly = (tf === 'W');
    const isDaily = (tf === 'D');

    const cfg = global._winConfig || WIN_CORE_DEFAULTS;
    const inp = cfg.inputs || WIN_CORE_DEFAULTS.inputs;
    const st = cfg.style || WIN_CORE_DEFAULTS.style;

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
    for (let i = 0; i < cleanCandles.length; i++) {
      const t = cleanCandles[i].time;
      if (ema10Vals[i] != null) maMaps.ema10.set(t, ema10Vals[i]);
      if (ema20Vals[i] != null) maMaps.ema20.set(t, ema20Vals[i]);
      if (sma50Vals[i] != null) maMaps.sma50.set(t, sma50Vals[i]);
      if (sma200Vals[i] != null) maMaps.sma200.set(t, sma200Vals[i]);
    }

    const addMaSeries = (key, lineCfg, vals, defaultColor, defaultWidth, cond = true) => {
      if (!cond || !lineCfg || !lineCfg.visible) return null;
      const isVisible = !(maVisibility && maVisibility[key] === false);
      const data = [];
      if (isVisible) {
        for (let i = 0; i < cleanCandles.length; i++) {
          if (vals[i] != null) data.push({ time: cleanCandles[i].time, value: vals[i] });
        }
      }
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
      ema10: addMaSeries('ema10', st.ema10, ema10Vals, '#3b82f6', 1, true),
      ema20: addMaSeries('ema20', st.ema20, ema20Vals, '#ef4444', 1, true),
      sma50: addMaSeries('sma50', st.sma50, sma50Vals, '#06b6d4', 1, !isWeekly),
      sma200: addMaSeries('sma200', st.sma200, sma200Vals, '#22c55e', 1.5, !isWeekly),
      sma30w: addMaSeries('sma30w', st.sma30w, sma30wVals, '#f97316', 1, isWeekly),
    };

    if (cs.showRsLine !== false && st.rs && st.rs.visible && niftyCandles && niftyCandles.length > 0) {
      const nMap = new Map();
      for (const nc of niftyCandles) {
        const ncMs = nc.time > 1e11 ? nc.time : nc.time * 1000;
        nMap.set(new Date(ncMs).toISOString().split('T')[0], nc.close);
      }
      const rsData = [];
      for (const c of cleanCandles) {
        const dStr = new Date(c.time * 1000).toISOString().split('T')[0];
        const nClose = nMap.get(dStr);
        if (nClose != null && nClose > 0) {
          rsData.push({ time: c.time, value: (c.close / nClose) * 1000 });
        }
      }
      if (rsData.length > 0) {
        const rsScaleId = `${scalePrefix}rs_scale`;
        const rsSeries = chart.addLineSeries({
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
    }

    if (cs.showWinMarkers !== false && st.dots && st.dots.visible && typeof global.calculateWinMarkers === 'function') {
      const markers = global.calculateWinMarkers(cleanCandles, ema10Vals, avgVolVals, isDaily);
      priceSeries.setMarkers(markers);
    } else {
      priceSeries.setMarkers([]);
    }

    let vt = null;
    if (typeof global.calcVolumeTrigger === 'function') {
      vt = global.calcVolumeTrigger(cleanCandles, inp.vtLookback, inp.vtRows, inp.vtHvnPct, inp.vtLvnPct);
      if (cs.showVtLine !== false && st.vt && st.vt.visible && isDaily && vt && vt.isAboveClose) {
        priceSeries.createPriceLine({
          price: vt.price,
          color: _ccHexToRgba(st.vt.color || '#4863fc', (st.vt.opacity != null ? st.vt.opacity : 100) / 100),
          lineWidth: st.vt.width || 1.2,
          lineStyle: st.vt.lineStyle != null ? st.vt.lineStyle : LightweightCharts.LineStyle.Dashed,
          axisLabelVisible: false,
          title: '',
        });
      }
    }

    if (tableEl && symbol && typeof global.renderWinHudTableHtml === 'function') {
      const details = typeof global.getStockDetails === 'function' ? global.getStockDetails(symbol) : { symbol };
      tableEl.innerHTML = global.renderWinHudTableHtml(cleanCandles, details, vt);
    }

    const ctx = { chart, priceSeries, volSeries, maSeries, maMaps, cleanCandles, vt };

    if (typeof onCrosshairMove === 'function') {
      chart.subscribeCrosshairMove(param => onCrosshairMove(param, ctx));
    } else if (statsEl) {
      let _lastStatsKey = null;
      const updateStats = (bar) => {
        if (!statsEl || !bar) return;
        const barKey = `${bar.time}|${bar.open}|${bar.close}`;
        if (barKey === _lastStatsKey) return;
        _lastStatsKey = barKey;
        const isUp = bar.close >= bar.open;
        const color = isUp ? 'var(--lime)' : 'var(--red)';
        const pct = (((bar.close - bar.open) / bar.open) * 100).toFixed(1);
        const sign = isUp ? '+' : '';
        statsEl.innerHTML = `<span style="font-family:var(--mono);font-weight:600;margin-right:2px">${bar.close.toFixed(1)}</span>
                             <span style="color:${color};font-family:var(--mono);font-weight:600;margin-right:2px">${sign}${pct}%</span>`;
      };
      chart.subscribeCrosshairMove(param => {
        if (!param || !param.time || !param.seriesData.get(priceSeries)) {
          updateStats(cleanCandles[cleanCandles.length - 1]);
          return;
        }
        updateStats(param.seriesData.get(priceSeries));
      });
    }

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
          global.saveUserChartZoomPreference(range, cleanCandles.length, tf);
        }, 250);
      }
    });

    chart.subscribeDblClick(() => {
      if (typeof global.resetChartPriceScale === 'function') global.resetChartPriceScale(chart, 'right');
      if (typeof global.applyPreservedChartZoom === 'function') {
        if (global.applyPreservedChartZoom.length === 2) {
          global.applyPreservedChartZoom(cleanCandles.length, isWeekly);
        } else {
          global.applyPreservedChartZoom(chart, cleanCandles.length, tf);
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
        const activeChart = chartsMap ? chartsMap[mapKey] : chart;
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
          const liveChart = chartsMap ? chartsMap[mapKey] : chart;
          if (!liveChart) return;
          liveChart.applyOptions({ width: cr.width, height: cr.height });
          if (typeof global.resetChartPriceScale === 'function') global.resetChartPriceScale(liveChart, 'right');
          const cached = candlesMap ? candlesMap[mapKey] : cleanCandles;
          if (cached && cached.length > 0 && typeof global.applyPreservedChartZoom === 'function') {
            if (global.applyPreservedChartZoom.length === 2) {
              global.applyPreservedChartZoom(cached.length, isWeekly);
            } else {
              global.applyPreservedChartZoom(liveChart, cached.length, tf);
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

  global.getMradarChartSettings = getMradarChartSettings;
  global.getMradarLwChartOptions = getMradarLwChartOptions;
  global.renderMradarVolumeOverlay = renderMradarVolumeOverlay;
  global.applyChartUiVisibilityFromSettings = applyChartUiVisibilityFromSettings;
  global.openChartSettingsModal = openChartSettingsModal;
  global.renderLwCardChart = renderLwCardChart;
  global.renderHighlightedStatPill = renderHighlightedStatPill;
  global.getRsHighlightTone = getRsHighlightTone;
  global.getRvolHighlightTone = getRvolHighlightTone;
  global.computeMarketSmithRsMap = computeMarketSmithRsMap;
})(window);
