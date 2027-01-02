// Shared TradingView Drawing Tools & Editing Engine
// ── TRADINGVIEW DRAWING TOOLS & EDITING ENGINE ────────────────────────────
let _currentDrawTool = 'select'; // 'select' | 'trendline' | 'ray_h' | 'ray' | 'rect' | 'scale' | 'pricenote' | 'text'
let _drawStep = 0; // 0 = idle, 1 = first point placed, waiting for second point
let _drawStart = null; // { x, y, logical, price, time }
let _activeDrawing = null; // preview object while drawing
let _selectedDrawingIndex = null; // index of selected drawing in active symbol's list
let _hoveredDrawingIndex = null; // index of hovered drawing in select mode
let _dragMode = null; // null | 'handle' | 'move' | 'float_toolbar'
let _dragHandle = null; // 'p1' | 'p2' | 'nw' | 'ne' | 'se' | 'sw'
let _dragOrigin = null; // { x, y, logical, price }
let _dragStartDrawing = null; // clone of drawing at drag start
let _floatBarOffset = { x: 0, y: 0 };
let _floatBarCustomPos = null; // user-dragged toolbar position for current selection session
let _isDrawMouseDown = false;
let _lastForwardedLwTarget = null;

function getDefaultFibLevels() {
  return [
    { r: 0, c: '#787b86', enabled: true },
    { r: 0.236, c: '#f23645', enabled: true },
    { r: 0.382, c: '#ff9800', enabled: true },
    { r: 0.5, c: '#4caf50', enabled: true },
    { r: 0.618, c: '#089981', enabled: true },
    { r: 0.786, c: '#00bcd4', enabled: true },
    { r: 1.0, c: '#787b86', enabled: true },
    { r: 1.272, c: '#ab47bc', enabled: false },
    { r: 1.618, c: '#2962ff', enabled: true },
    { r: 2.618, c: '#ec4899', enabled: false },
    { r: 3.618, c: '#9c27b0', enabled: false },
    { r: 4.236, c: '#e91e63', enabled: false }
  ];
}
window.getDefaultFibLevels = getDefaultFibLevels;

function getDefaultFibExtLevels() {
  return [
    { r: 0, c: '#787b86', enabled: true },
    { r: 0.382, c: '#ff9800', enabled: true },
    { r: 0.5, c: '#4caf50', enabled: true },
    { r: 0.618, c: '#089981', enabled: true },
    { r: 0.786, c: '#00bcd4', enabled: false },
    { r: 1.0, c: '#787b86', enabled: true },
    { r: 1.272, c: '#ab47bc', enabled: true },
    { r: 1.618, c: '#2962ff', enabled: true },
    { r: 2.0, c: '#38bdf8', enabled: true },
    { r: 2.618, c: '#ec4899', enabled: true },
    { r: 3.618, c: '#9c27b0', enabled: false },
    { r: 4.236, c: '#e91e63', enabled: false }
  ];
}
window.getDefaultFibExtLevels = getDefaultFibExtLevels;

let _chartDrawings = {};
try {
  _chartDrawings = JSON.parse(localStorage.getItem('nse_chart_drawings_v2') || '{}');
} catch (e) {
  _chartDrawings = {};
}

let _cachedStageRect = null;
let _drawRedrawRaf = null;
let _drawRedrawToolbarPending = false;

function getCachedStageRect(forceMeasure) {
  const canvas = document.getElementById('max-chart-draw-canvas');
  if (!canvas) return null;
  const stage = document.getElementById('max-chart-stage') || canvas.parentElement;
  if (!stage) return null;
  if (forceMeasure || !_cachedStageRect || _cachedStageRect.width <= 0 || _cachedStageRect.height <= 0 || _cachedStageRect._stage !== stage) {
    const rect = stage.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      _cachedStageRect = null;
      return { width: 800, height: 500, left: 0, top: 0, right: 0, bottom: 0, dpr, _stage: stage, _hidden: true };
    }
    const W = Math.round(rect.width);
    const H = Math.round(rect.height);
    _cachedStageRect = {
      width: W,
      height: H,
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      dpr,
      _stage: stage
    };
  }
  return _cachedStageRect;
}

if (!window._drawRectScrollInvalidateWired) {
  window._drawRectScrollInvalidateWired = true;
  window.addEventListener('scroll', () => { _cachedStageRect = null; }, { passive: true, capture: true });
}

function syncCanvasSize(forceMeasure) {
  const canvas = document.getElementById('max-chart-draw-canvas');
  if (!canvas) return;
  const info = getCachedStageRect(Boolean(forceMeasure));
  if (!info) return;
  const tw = Math.round(info.width * info.dpr);
  const th = Math.round(info.height * info.dpr);
  if (canvas.width !== tw || canvas.height !== th) {
    canvas.width = tw;
    canvas.height = th;
    canvas.style.width = info.width + 'px';
    canvas.style.height = info.height + 'px';
  }
}
window.syncCanvasSize = syncCanvasSize;

function scheduleDrawingRedraw(alsoPositionToolbar) {
  if (alsoPositionToolbar) _drawRedrawToolbarPending = true;
  if (_drawRedrawRaf) return;
  _drawRedrawRaf = requestAnimationFrame(() => {
    _drawRedrawRaf = null;
    const doToolbar = _drawRedrawToolbarPending;
    _drawRedrawToolbarPending = false;
    redrawChartDrawings();
    if (doToolbar && typeof positionFloatingToolbar === 'function') {
      positionFloatingToolbar();
    }
  });
}
window.scheduleDrawingRedraw = scheduleDrawingRedraw;

let _lsSaveDrawingsTimer = null;
let _cloudPushDrawingsDebounce = null;

const _drawPxCache = new WeakMap();
let _lastProjFrameKey = null;

function getProjFrameKey(sym, timeScale, series, len) {
  const info = getCachedStageRect(false);
  const W = info ? info.width : 0;
  const H = info ? info.height : 0;
  let vrKey = 'na';
  if (timeScale && typeof timeScale.getVisibleLogicalRange === 'function') {
    try {
      const vr = timeScale.getVisibleLogicalRange();
      if (vr && isFinite(vr.from) && isFinite(vr.to)) vrKey = vr.from.toFixed(3) + ':' + vr.to.toFixed(3);
    } catch (_) {}
  }
  let pyKey = 'na';
  if (series && typeof series.coordinateToPrice === 'function' && H > 0) {
    try {
      const p0 = series.coordinateToPrice(0);
      const p1 = series.coordinateToPrice(H);
      if (p0 != null && p1 != null && isFinite(p0) && isFinite(p1)) pyKey = p0.toFixed(4) + ':' + p1.toFixed(4);
    } catch (_) {}
  }
  return `${sym}|${W}x${H}|${vrKey}|${pyKey}|${len}`;
}

function _getDrawingTimestampsMap() {
  try { return JSON.parse(localStorage.getItem('_chartDrawingsTimestamps') || '{}') || {}; } catch (e) { return {}; }
}
function _saveDrawingTimestampsMap(map) {
  try { localStorage.setItem('_chartDrawingsTimestamps', JSON.stringify(map || {})); } catch (e) { }
}
function flushLocalDrawingsSave(updatedSym) {
  if (_lsSaveDrawingsTimer) {
    clearTimeout(_lsSaveDrawingsTimer);
    _lsSaveDrawingsTimer = null;
  }
  try {
    localStorage.setItem('nse_chart_drawings_v2', JSON.stringify(_chartDrawings));
    if (updatedSym) {
      const now = Date.now();
      localStorage.setItem('_chartDrawingsUpdatedAt', now.toString());
      const tsMap = _getDrawingTimestampsMap();
      tsMap[updatedSym] = now;
      _saveDrawingTimestampsMap(tsMap);
    }
  } catch (e) { }
}
window.flushLocalDrawingsSave = flushLocalDrawingsSave;

function cancelPendingDrawingsSync() {
  if (_lsSaveDrawingsTimer) {
    clearTimeout(_lsSaveDrawingsTimer);
    _lsSaveDrawingsTimer = null;
  }
  if (_cloudPushDrawingsDebounce) {
    clearTimeout(_cloudPushDrawingsDebounce);
    _cloudPushDrawingsDebounce = null;
  }
}
window.cancelPendingDrawingsSync = cancelPendingDrawingsSync;

function saveChartDrawings(syncCloud = true) {
  _lastProjFrameKey = null;
  if (typeof window.markChartWorkspaceDirty === 'function') window.markChartWorkspaceDirty();
  try {
    const activeSym = (typeof getActiveDrawingSymbol === 'function') ? getActiveDrawingSymbol() : null;
    const now = Date.now();
    if (activeSym) {
      const tsMap = _getDrawingTimestampsMap();
      tsMap[activeSym] = now;
      _saveDrawingTimestampsMap(tsMap);
    }
    if (_lsSaveDrawingsTimer) clearTimeout(_lsSaveDrawingsTimer);
    _lsSaveDrawingsTimer = setTimeout(() => flushLocalDrawingsSave(activeSym), 200);
    if (syncCloud) {
      let pushedToD1 = false;
      if (activeSym) {
        if (typeof cfPushSymbolDrawings === 'function') {
          const cf = (typeof getCfCfg === 'function') ? getCfCfg() : null;
          if (cf && cf.url) pushedToD1 = true;
          cfPushSymbolDrawings(activeSym, _chartDrawings[activeSym] || [], now);
        } else {
          try {
            const cfUrl = (localStorage.getItem('nse_cf_worker_url') || '').trim().replace(/\/+$/, '');
            const cfToken = (localStorage.getItem('nse_cf_sync_token') || '').trim();
            if (cfUrl) {
              pushedToD1 = true;
              const headers = { 'Content-Type': 'application/json' };
              if (cfToken && cfToken !== 'cf-d1') headers['Authorization'] = `Bearer ${cfToken}`;
              fetch(`${cfUrl}/api/drawings/${encodeURIComponent(activeSym.toUpperCase())}`, {
                method: 'PUT',
                headers,
                keepalive: true,
                body: JSON.stringify({ drawings: _chartDrawings[activeSym] || [], updatedAt: now })
              }).catch(() => { });
            }
          } catch (e) { }
        }
      }
      // Only run full-blob pushToCloud for non-D1 backends (legacy JSONBin or Google Drive non-owner)
      if (!pushedToD1) {
        if (_cloudPushDrawingsDebounce) clearTimeout(_cloudPushDrawingsDebounce);
        _cloudPushDrawingsDebounce = setTimeout(() => {
          _cloudPushDrawingsDebounce = null;
          if (typeof pushToCloud === 'function') {
            pushToCloud().catch(e => console.warn('[Cloud Sync Drawings] push failed:', e.message));
          }
        }, 600);
      }
    }
  } catch (e) { }
}
window.addEventListener('pagehide', () => {
  if (_lsSaveDrawingsTimer) {
    const activeSym = (typeof getActiveDrawingSymbol === 'function') ? getActiveDrawingSymbol() : null;
    flushLocalDrawingsSave(activeSym);
  }
  if (_cloudPushDrawingsDebounce) {
    clearTimeout(_cloudPushDrawingsDebounce);
    _cloudPushDrawingsDebounce = null;
    if (typeof pushToCloud === 'function') {
      try { pushToCloud().catch(() => {}); } catch (e) { }
    }
  }
});

function getActiveDrawingSymbol() {
  if (window.CHART_DRAW_HOST && typeof window.CHART_DRAW_HOST.getSymbol === 'function') {
    return (window.CHART_DRAW_HOST.getSymbol() || 'DEFAULT').toUpperCase().replace(/\.(NS|BO)$/i, '');
  }
  return ((_maxChartLayout !== '1' && _layoutSymbols[_activeLayoutTile - 1]) || _sdMaximizedChartSymbol || 'DEFAULT').toUpperCase().replace('.NS', '');
}

let _drawMagnetMode = false;
const _drawUndoStack = {};
const _drawRedoStack = {};

function toggleDrawMagnetMode() {
  _drawMagnetMode = !_drawMagnetMode;
  const btn = document.getElementById('draw-tool-magnet');
  if (btn) btn.classList.toggle('active', _drawMagnetMode);
  if (typeof showChartToast === 'function') {
    showChartToast(_drawMagnetMode ? '🧲 Magnet Mode ON (Snaps to OHLC)' : 'Magnet Mode OFF', _drawMagnetMode ? '#38bdf8' : '#94a3b8');
  }
}
window.toggleDrawMagnetMode = toggleDrawMagnetMode;

function pushDrawHistory(sym, customSnap) {
  if (!sym) return;
  if (!_drawUndoStack[sym]) _drawUndoStack[sym] = [];
  const snap = customSnap || JSON.parse(JSON.stringify(_chartDrawings[sym] || []));
  _drawUndoStack[sym].push(snap);
  if (_drawUndoStack[sym].length > 50) _drawUndoStack[sym].shift();
  _drawRedoStack[sym] = [];
}

function undoChartDrawing() {
  const sym = getActiveDrawingSymbol();
  if (!sym || !_drawUndoStack[sym] || _drawUndoStack[sym].length === 0) {
    if (typeof showChartToast === 'function') showChartToast('Nothing to undo', '#94a3b8');
    return;
  }
  if (!_drawRedoStack[sym]) _drawRedoStack[sym] = [];
  _drawRedoStack[sym].push(JSON.parse(JSON.stringify(_chartDrawings[sym] || [])));
  _chartDrawings[sym] = _drawUndoStack[sym].pop();
  _selectedDrawingIndex = null;
  _lastProjFrameKey = null;
  hideFloatingToolbar();
  saveChartDrawings();
  redrawChartDrawings();
  if (typeof showChartToast === 'function') showChartToast('↶ Undid drawing change', '#38bdf8');
}
window.undoChartDrawing = undoChartDrawing;

function redoChartDrawing() {
  const sym = getActiveDrawingSymbol();
  if (!sym || !_drawRedoStack[sym] || _drawRedoStack[sym].length === 0) {
    if (typeof showChartToast === 'function') showChartToast('Nothing to redo', '#94a3b8');
    return;
  }
  if (!_drawUndoStack[sym]) _drawUndoStack[sym] = [];
  _drawUndoStack[sym].push(JSON.parse(JSON.stringify(_chartDrawings[sym] || [])));
  _chartDrawings[sym] = _drawRedoStack[sym].pop();
  _selectedDrawingIndex = null;
  _lastProjFrameKey = null;
  hideFloatingToolbar();
  saveChartDrawings();
  redrawChartDrawings();
  if (typeof showChartToast === 'function') showChartToast('↷ Redid drawing change', '#38bdf8');
}
window.redoChartDrawing = redoChartDrawing;

function clearChartDrawings() {
  const sym = getActiveDrawingSymbol();
  if (!sym) return;
  pushDrawHistory(sym);
  _chartDrawings[sym] = [];
  _selectedDrawingIndex = null;
  hideFloatingToolbar();
  saveChartDrawings();
  redrawChartDrawings();
  showChartToast('🗑 Drawings cleared for ' + sym, '#ef4444');
}
window.clearChartDrawings = clearChartDrawings;

function setDrawingTool(tool) {
  _lastProjFrameKey = null;
  _currentDrawTool = tool;
  _drawStep = 0;
  _drawStart = null;
  _activeDrawing = null;
  _isDrawMouseDown = false;
  _dragMode = null;

  if (tool !== 'select') {
    _selectedDrawingIndex = null;
    _hoveredDrawingIndex = null;
    hideFloatingToolbar();
  }

  initChartDrawingCanvas();
  syncCanvasSize(true);

  document.querySelectorAll('.tv-draw-btn').forEach(b => b.classList.remove('active'));
  const btn = document.getElementById('draw-tool-' + tool);
  if (btn) btn.classList.add('active');

  const canvas = document.getElementById('max-chart-draw-canvas');
  if (canvas) {
    canvas.style.display = 'block';
    if (tool === 'select') {
      canvas.style.pointerEvents = 'none';
      canvas.style.cursor = 'default';
      canvas.style.zIndex = '12';
    } else {
      canvas.style.pointerEvents = 'all';
      canvas.style.cursor = 'crosshair';
      canvas.style.zIndex = '35'; // elevated above legend & headers
      syncCanvasSize();
    }
  }
  redrawChartDrawings();

  if (tool === 'trendline') {
    showChartToast('✏ Trend Line active: Click 2 points or drag to draw', '#38bdf8');
  } else if (tool === 'scale') {
    showChartToast('📏 Price Range active: Click 2 points or drag across price levels', '#22c55e');
  } else if (tool === 'ray_h') {
    showChartToast('📍 Horizontal Ray: Click any price level to place', '#38bdf8');
  } else if (tool === 'ray') {
    showChartToast('↗ Arrow Ray: Click origin then target direction', '#eab308');
  } else if (tool === 'fib') {
    showChartToast('🔢 Fib Retracement: Click 2 swing points or drag', '#38bdf8');
  } else if (tool === 'fib_ext') {
    showChartToast('🔢 Fib Extension: Click 3 points (Origin, Peak, Pullback)', '#38bdf8');
  } else if (tool === 'curve') {
    showChartToast('〰 Curve: Click 2 endpoints then adjust bend', '#38bdf8');
  } else if (tool === 'rect') {
    showChartToast('▢ Rectangle: Click 2 corners or drag', '#38bdf8');
  } else if (tool === 'path') {
    showChartToast('〽 VCP Path: Click points, Esc / double-click / Enter to finish', '#38bdf8');
  } else if (tool === 'comment') {
    showChartToast('💬 Comment: Click to place callout balloon', '#38bdf8');
  }
}
window.setDrawingTool = setDrawingTool;

// Helper: distance from point (x,y) to line segment (x1,y1)-(x2,y2)
function distToSegment(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(x - x1, y - y1);
  let t = ((x - x1) * dx + (y - y1) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

// Resolve bounding rect (stage-relative) of active drawing tile in single or multi-pane layout
function getActiveDrawingTileBounds(stageW, stageH) {
  if (typeof window.CHART_DRAW_HOST === 'object' && window.CHART_DRAW_HOST) {
    return { tile: 1, left: 0, top: 0, width: stageW, height: stageH };
  }
  const tileIdx = (typeof _maxChartLayout !== 'undefined' && _maxChartLayout !== '1' && typeof _activeLayoutTile !== 'undefined' && _activeLayoutTile > 1)
    ? _activeLayoutTile
    : 1;
  const el = document.getElementById(tileIdx > 1 ? ('max-chart-lw-container-' + tileIdx) : 'max-chart-lw-container');
  if (el && el.style.display !== 'none' && el.clientWidth > 0 && el.clientHeight > 0) {
    return {
      tile: tileIdx,
      left: el.offsetLeft || 0,
      top: el.offsetTop || 0,
      width: el.clientWidth,
      height: el.clientHeight
    };
  }
  return { tile: 1, left: 0, top: 0, width: stageW, height: stageH };
}

function getVisibleDrawingTiles(stageW, stageH) {
  if (typeof window.CHART_DRAW_HOST === 'object' && window.CHART_DRAW_HOST) {
    const ctxObj = getDrawingContext();
    return [{
      tile: 1,
      sym: getActiveDrawingSymbol(),
      chart: ctxObj.chart,
      series: ctxObj.series,
      timeScale: ctxObj.timeScale,
      left: 0,
      top: 0,
      width: stageW,
      height: stageH,
      interactive: true
    }];
  }
  const layoutKey = (typeof _maxChartLayout !== 'undefined' && _maxChartLayout) ? _maxChartLayout : '1';
  if (layoutKey === '1' || typeof TV_LAYOUT_DEFS === 'undefined' || !TV_LAYOUT_DEFS[layoutKey]) {
    const ctxObj = getDrawingContext();
    return [{
      tile: 1,
      sym: getActiveDrawingSymbol(),
      chart: ctxObj.chart,
      series: ctxObj.series,
      timeScale: ctxObj.timeScale,
      left: 0,
      top: 0,
      width: stageW,
      height: stageH,
      interactive: true
    }];
  }
  const def = TV_LAYOUT_DEFS[layoutKey];
  const activeT = (typeof _activeLayoutTile !== 'undefined' && _activeLayoutTile) ? _activeLayoutTile : 1;
  const list = [];
  for (let t = 1; t <= def.count; t++) {
    const el = document.getElementById(t === 1 ? 'max-chart-lw-container' : ('max-chart-lw-container-' + t));
    if (!el || el.style.display === 'none' || el.clientWidth <= 0 || el.clientHeight <= 0) continue;
    const ch = (t === 1)
      ? (typeof _maxLwChart !== 'undefined' ? _maxLwChart : null)
      : (typeof _subLwCharts !== 'undefined' ? _subLwCharts[t] : null);
    const sr = (t === 1)
      ? (typeof _maxLwPriceSeries !== 'undefined' ? _maxLwPriceSeries : null)
      : (typeof _subLwSeries !== 'undefined' ? _subLwSeries[t] : null);
    const ts = ch ? ch.timeScale() : null;
    const rawSym = (typeof _layoutSymbols !== 'undefined' && _layoutSymbols[t - 1])
      ? _layoutSymbols[t - 1]
      : (typeof _sdMaximizedChartSymbol !== 'undefined' ? _sdMaximizedChartSymbol : 'DEFAULT');
    list.push({
      tile: t,
      sym: String(rawSym || 'DEFAULT').toUpperCase().replace(/\.(NS|BO)$/i, ''),
      chart: ch,
      series: sr,
      timeScale: ts,
      left: el.offsetLeft || 0,
      top: el.offsetTop || 0,
      width: el.clientWidth,
      height: el.clientHeight,
      interactive: t === activeT
    });
  }
  if (!list.length) {
    const ctxObj = getDrawingContext();
    return [{
      tile: 1,
      sym: getActiveDrawingSymbol(),
      chart: ctxObj.chart,
      series: ctxObj.series,
      timeScale: ctxObj.timeScale,
      left: 0,
      top: 0,
      width: stageW,
      height: stageH,
      interactive: true
    }];
  }
  return list;
}

// Coordinate mapping helper
function getDrawingContext() {
  if (window.CHART_DRAW_HOST && typeof window.CHART_DRAW_HOST.getContext === 'function') {
    return window.CHART_DRAW_HOST.getContext();
  }
  const chart = (_activeLayoutTile > 1 && _subLwCharts[_activeLayoutTile]) ? _subLwCharts[_activeLayoutTile] : _maxLwChart;
  const series = (_activeLayoutTile > 1 && _subLwSeries[_activeLayoutTile]) ? _subLwSeries[_activeLayoutTile] : _maxLwPriceSeries;
  const timeScale = chart ? chart.timeScale() : null;
  return { chart, series, timeScale };
}

const _candleTimeCache = new WeakMap();

function getActiveDrawingCandles() {
  if (window.CHART_DRAW_HOST && typeof window.CHART_DRAW_HOST.getCandles === 'function') {
    return window.CHART_DRAW_HOST.getCandles() || null;
  }
  if (typeof _activeLayoutTile !== 'undefined' && _activeLayoutTile > 1 && typeof _subLwCandles !== 'undefined' && _subLwCandles[_activeLayoutTile]) {
    return _subLwCandles[_activeLayoutTile];
  }
  return (typeof window._maxCleanCandles !== 'undefined' && window._maxCleanCandles) ? window._maxCleanCandles : (typeof _maxCandles !== 'undefined' ? _maxCandles : null);
}

function _normCandleSec(rawT) {
  if (rawT == null) return null;
  const n = Number(rawT);
  if (!isFinite(n) || n <= 0) return null;
  return n > 1e11 ? Math.round(n / 1000) : Math.round(n);
}

function _getCandleIndexMeta(candles) {
  if (!Array.isArray(candles) || candles.length === 0) return null;
  const n = candles.length;
  const firstT = _normCandleSec(candles[0] && candles[0].time);
  const lastT = _normCandleSec(candles[n - 1] && candles[n - 1].time);
  const cached = _candleTimeCache.get(candles);
  if (cached && cached.len === n && cached.firstT === firstT && cached.lastT === lastT) {
    return cached;
  }
  const times = new Array(n);
  const istDayMap = new Map();
  const diffs = [];
  for (let i = 0; i < n; i++) {
    const tSec = _normCandleSec(candles[i] && candles[i].time) || 0;
    times[i] = tSec;
    const istDay = Math.floor((tSec + 19800) / 86400);
    if (!istDayMap.has(istDay)) istDayMap.set(istDay, i);
    if (i > 0 && i >= n - 12) {
      const dt = tSec - times[i - 1];
      if (dt > 0) diffs.push(dt);
    }
  }
  diffs.sort((a, b) => a - b);
  const stepSec = diffs.length ? diffs[Math.floor(diffs.length / 2)] : 86400;
  const meta = { len: n, firstT, lastT, times, istDayMap, stepSec, isDailyOrHigher: stepSec >= 80000 };
  _candleTimeCache.set(candles, meta);
  return meta;
}

function logicalToBarAnchor(logical, candles) {
  if (logical == null || !isFinite(logical)) return null;
  const meta = _getCandleIndexMeta(candles || getActiveDrawingCandles());
  if (!meta || meta.len === 0) return null;
  const anchorIdx = Math.max(0, Math.min(meta.len - 1, Math.round(logical)));
  const rawOff = logical - anchorIdx;
  const barOffset = Math.abs(rawOff) < 1e-6 ? 0 : Number(rawOff.toFixed(4));
  return {
    barTime: meta.times[anchorIdx],
    barOffset,
    anchorIdx
  };
}
window.logicalToBarAnchor = logicalToBarAnchor;

function logicalToCandleTime(logical, candles) {
  const anchor = logicalToBarAnchor(logical, candles);
  return anchor ? anchor.barTime : null;
}
window.logicalToCandleTime = logicalToCandleTime;

function setPointLogicalAnchor(pt, logical, candles, tsOpt) {
  if (!pt || logical == null || !isFinite(logical)) return pt;
  const candlesArr = candles || getActiveDrawingCandles();
  pt.logical = logical;
  const anchor = logicalToBarAnchor(logical, candlesArr);
  if (anchor) {
    pt.barTime = anchor.barTime;
    pt.barOffset = anchor.barOffset;
  } else {
    delete pt.barOffset;
  }
  if (tsOpt && typeof tsOpt.logicalToCoordinate === 'function') {
    try {
      const nx = tsOpt.logicalToCoordinate(logical);
      if (nx != null && isFinite(nx)) pt.x = nx;
    } catch (e) { }
  }
  return pt;
}
window.setPointLogicalAnchor = setPointLogicalAnchor;

function candleTimeToLogical(barTime, candles, barOffsetOpt) {
  const tSec = _normCandleSec(barTime);
  if (tSec == null) return null;
  const meta = _getCandleIndexMeta(candles || getActiveDrawingCandles());
  if (!meta || meta.len === 0) return null;
  const { times, istDayMap, stepSec, isDailyOrHigher, len } = meta;
  const off = (barOffsetOpt != null && isFinite(barOffsetOpt)) ? Number(barOffsetOpt) : null;

  if (tSec < times[0]) {
    if (off != null && (times[0] - tSec) < stepSec * 0.5) return off;
    return ((tSec - times[0]) / stepSec) + (off || 0);
  }
  if (tSec > times[len - 1]) {
    if (isDailyOrHigher) {
      const targetDay = Math.floor((tSec + 19800) / 86400);
      if (istDayMap.has(targetDay)) {
        const idx = istDayMap.get(targetDay);
        if (Math.abs(tSec - times[idx]) < 54000) return idx + (off || 0);
      }
    }
    if (off != null && (tSec - times[len - 1]) < stepSec * 0.5) {
      return (len - 1) + off;
    }
    return (len - 1) + (tSec - times[len - 1]) / stepSec + (off || 0);
  }

  let lo = 0, hi = len - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] === tSec) return mid + (off || 0);
    if (times[mid] < tSec) lo = mid + 1;
    else hi = mid - 1;
  }

  const lowerIdx = Math.max(0, hi);
  const upperIdx = Math.min(len - 1, lo);
  const nearestIdx = Math.abs(tSec - times[lowerIdx]) <= Math.abs(times[upperIdx] - tSec) ? lowerIdx : upperIdx;
  if (Math.abs(tSec - times[nearestIdx]) < 1800) {
    return nearestIdx + (off || 0);
  }

  if (isDailyOrHigher) {
    const targetDay = Math.floor((tSec + 19800) / 86400);
    if (istDayMap.has(targetDay)) {
      return istDayMap.get(targetDay) + (off || 0);
    }
  }

  return nearestIdx + (off || 0);
}
window.candleTimeToLogical = candleTimeToLogical;

function resolvePointLogical(p, candles) {
  if (!p) return null;
  if (p.barTime != null) {
    const resolved = candleTimeToLogical(p.barTime, candles, p.barOffset);
    if (resolved != null && isFinite(resolved)) return resolved;
  }
  return (p.logical != null && isFinite(p.logical)) ? p.logical : null;
}
window.resolvePointLogical = resolvePointLogical;

function pointToPixels(p, timeScale, series, candlesOpt) {
  let px = p.x;
  let py = p.y;
  const effLogical = resolvePointLogical(p, candlesOpt);
  if (timeScale && typeof timeScale.logicalToCoordinate === 'function' && effLogical != null) {
    try {
      const cx = timeScale.logicalToCoordinate(effLogical);
      if (cx != null && isFinite(cx)) px = cx;
    } catch (e) { }
  }
  if (series && typeof series.priceToCoordinate === 'function' && p.price != null) {
    try {
      const cy = series.priceToCoordinate(p.price);
      if (cy != null && isFinite(cy)) py = cy;
    } catch (e) { }
  }
  return { x: px, y: py };
}

// Hit-testing drawings for selection & manipulation (reuses cached pixel projections when viewport unchanged)
function hitTestChartDrawings(x, y) {
  const sym = getActiveDrawingSymbol();
  const drawings = _chartDrawings[sym] || [];
  if (!drawings.length) return null;

  const { timeScale, series } = getDrawingContext();
  const curKey = _dragMode ? null : getProjFrameKey(sym, timeScale, series, drawings.length);
  const useCache = Boolean(curKey && curKey === _lastProjFrameKey);

  for (let i = drawings.length - 1; i >= 0; i--) {
    const d = drawings[i];
    if (!d || (!d.p1 && (!d.points || !d.points.length))) continue;
    if (typeof window.isReplayFutureDrawing === 'function' && window.isReplayFutureDrawing(d)) continue;

    const pxEntry = useCache ? _drawPxCache.get(d) : null;
    if (pxEntry && pxEntry.frameKey === curKey && pxEntry.culled) continue;

    // Multi-point tool: Path
    if (d.type === 'path' && d.points && d.points.length >= 2) {
      const pts = (pxEntry && pxEntry.frameKey === curKey && pxEntry.pts)
        ? pxEntry.pts
        : d.points.map(p => pointToPixels(p, timeScale, series));
      for (let k = 0; k < pts.length; k++) {
        if (Math.hypot(x - pts[k].x, y - pts[k].y) <= 10) {
          return { index: i, drawing: d, handle: 'pt_' + k, pt: pts[k] };
        }
      }
      for (let k = 0; k < pts.length - 1; k++) {
        if (distToSegment(x, y, pts[k].x, pts[k].y, pts[k + 1].x, pts[k + 1].y) <= 8) {
          return { index: i, drawing: d, handle: 'body' };
        }
      }
      continue;
    }

    const pt1 = (pxEntry && pxEntry.frameKey === curKey && pxEntry.pt1)
      ? pxEntry.pt1
      : pointToPixels(d.p1, timeScale, series);
    const pt2 = (pxEntry && pxEntry.frameKey === curKey && pxEntry.pt2)
      ? pxEntry.pt2
      : (d.p2 ? pointToPixels(d.p2, timeScale, series) : pt1);

    // 1. Check anchor handles first (tolerance 9px)
    if (d.type === 'trendline' || d.type === 'ray') {
      if (Math.hypot(x - pt1.x, y - pt1.y) <= 9) return { index: i, drawing: d, handle: 'p1', pt: pt1 };
      if (Math.hypot(x - pt2.x, y - pt2.y) <= 9) return { index: i, drawing: d, handle: 'p2', pt: pt2 };
      if (distToSegment(x, y, pt1.x, pt1.y, pt2.x, pt2.y) <= 7) return { index: i, drawing: d, handle: 'body' };
    } else if (d.type === 'curve') {
      const pt3 = (pxEntry && pxEntry.frameKey === curKey && pxEntry.pt3)
        ? pxEntry.pt3
        : (d.p3 ? pointToPixels(d.p3, timeScale, series) : { x: (pt1.x + pt2.x) / 2, y: (pt1.y + pt2.y) / 2 });
      if (Math.hypot(x - pt1.x, y - pt1.y) <= 10) return { index: i, drawing: d, handle: 'p1', pt: pt1 };
      if (Math.hypot(x - pt2.x, y - pt2.y) <= 10) return { index: i, drawing: d, handle: 'p2', pt: pt2 };
      if (Math.hypot(x - pt3.x, y - pt3.y) <= 10) return { index: i, drawing: d, handle: 'p3', pt: pt3 };
      const cpX = 2 * pt3.x - 0.5 * pt1.x - 0.5 * pt2.x;
      const cpY = 2 * pt3.y - 0.5 * pt1.y - 0.5 * pt2.y;
      for (let t = 0; t <= 1; t += 0.05) {
        const px = (1 - t) * (1 - t) * pt1.x + 2 * (1 - t) * t * cpX + t * t * pt2.x;
        const py = (1 - t) * (1 - t) * pt1.y + 2 * (1 - t) * t * cpY + t * t * pt2.y;
        if (Math.hypot(x - px, y - py) <= 8) return { index: i, drawing: d, handle: 'body' };
      }
    } else if (d.type === 'ray_h') {
      if (Math.hypot(x - pt1.x, y - pt1.y) <= 9) return { index: i, drawing: d, handle: 'p1', pt: pt1 };
      if (Math.abs(y - pt1.y) <= 7 && x >= pt1.x - 6) return { index: i, drawing: d, handle: 'body' };
    } else if (d.type === 'scale' || d.type === 'measure') {
      const minX = Math.min(pt1.x, pt2.x);
      const maxX = Math.max(pt1.x, pt2.x);
      const minY = Math.min(pt1.y, pt2.y);
      const maxY = Math.max(pt1.y, pt2.y);

      // 1. Check anchor handles p1 and p2 (TV Style)
      if (Math.hypot(x - pt1.x, y - pt1.y) <= 12) return { index: i, drawing: d, handle: 'p1', pt: pt1 };
      if (Math.hypot(x - pt2.x, y - pt2.y) <= 12) return { index: i, drawing: d, handle: 'p2', pt: pt2 };

      // 2. Check top line, bottom line, or middle vertical line
      const midX = (minX + maxX) / 2;
      if (distToSegment(x, y, minX, minY, maxX, minY) <= 8) return { index: i, drawing: d, handle: 'body' };
      if (distToSegment(x, y, minX, maxY, maxX, maxY) <= 8) return { index: i, drawing: d, handle: 'body' };
      if (distToSegment(x, y, midX, minY, midX, maxY) <= 8) return { index: i, drawing: d, handle: 'body' };

      // 3. Shaded interior area
      if (x >= minX - 4 && x <= maxX + 4 && y >= minY - 4 && y <= maxY + 4) {
        return { index: i, drawing: d, handle: 'body' };
      }
    } else if (d.type === 'rect') {
      const minX = Math.min(pt1.x, pt2.x);
      const maxX = Math.max(pt1.x, pt2.x);
      const minY = Math.min(pt1.y, pt2.y);
      const maxY = Math.max(pt1.y, pt2.y);

      if (Math.hypot(x - minX, y - minY) <= 9) return { index: i, drawing: d, handle: 'nw' };
      if (Math.hypot(x - maxX, y - minY) <= 9) return { index: i, drawing: d, handle: 'ne' };
      if (Math.hypot(x - maxX, y - maxY) <= 9) return { index: i, drawing: d, handle: 'se' };
      if (Math.hypot(x - minX, y - maxY) <= 9) return { index: i, drawing: d, handle: 'sw' };

      if (x >= minX - 5 && x <= maxX + 5 && y >= minY - 5 && y <= maxY + 5) {
        return { index: i, drawing: d, handle: 'body' };
      }
    } else if (d.type === 'fib') {
      if (Math.hypot(x - pt1.x, y - pt1.y) <= 10) return { index: i, drawing: d, handle: 'p1', pt: pt1 };
      if (Math.hypot(x - pt2.x, y - pt2.y) <= 10) return { index: i, drawing: d, handle: 'p2', pt: pt2 };
      if (distToSegment(x, y, pt1.x, pt1.y, pt2.x, pt2.y) <= 8) return { index: i, drawing: d, handle: 'body' };
      const p1Price = (d.p1 && d.p1.price != null) ? d.p1.price : 0;
      const p2Price = (d.p2 && d.p2.price != null) ? d.p2.price : 0;
      const fibLvls = (d.levels && d.levels.length) ? d.levels.filter(l => l.enabled !== false) : getDefaultFibLevels().filter(l => l.enabled !== false);
      const minX = Math.min(pt1.x, pt2.x) - 40;
      const isReverse = Boolean(d.reverse);
      for (const lvl of fibLvls) {
        const r = lvl.r;
        const lvlP = isReverse ? (p1Price + r * (p2Price - p1Price)) : (p2Price + r * (p1Price - p2Price));
        let lvlY = isReverse ? (pt1.y + r * (pt2.y - pt1.y)) : (pt2.y + r * (pt1.y - pt2.y));
        if (series && typeof series.priceToCoordinate === 'function') {
          const cy = series.priceToCoordinate(lvlP);
          if (cy != null && isFinite(cy)) lvlY = cy;
        }
        if (Math.abs(y - lvlY) <= 7 && x >= minX) return { index: i, drawing: d, handle: 'body' };
      }
    } else if (d.type === 'fib_ext') {
      const pt3 = (pxEntry && pxEntry.frameKey === curKey && pxEntry.pt3)
        ? pxEntry.pt3
        : (d.p3 ? pointToPixels(d.p3, timeScale, series) : pt2);
      if (Math.hypot(x - pt1.x, y - pt1.y) <= 10) return { index: i, drawing: d, handle: 'p1', pt: pt1 };
      if (Math.hypot(x - pt2.x, y - pt2.y) <= 10) return { index: i, drawing: d, handle: 'p2', pt: pt2 };
      if (Math.hypot(x - pt3.x, y - pt3.y) <= 10) return { index: i, drawing: d, handle: 'p3', pt: pt3 };
      if (distToSegment(x, y, pt1.x, pt1.y, pt2.x, pt2.y) <= 8) return { index: i, drawing: d, handle: 'body' };
      if (distToSegment(x, y, pt2.x, pt2.y, pt3.x, pt3.y) <= 8) return { index: i, drawing: d, handle: 'body' };
      const p1Price = (d.p1 && d.p1.price != null) ? d.p1.price : 0;
      const p2Price = (d.p2 && d.p2.price != null) ? d.p2.price : 0;
      const p3Price = (d.p3 && d.p3.price != null) ? d.p3.price : p2Price;
      const deltaP = p2Price - p1Price;
      const extLvls = (d.levels && d.levels.length) ? d.levels.filter(l => l.enabled !== false) : getDefaultFibExtLevels().filter(l => l.enabled !== false);
      const minX = pt3.x - 10;
      for (const lvl of extLvls) {
        const r = lvl.r;
        const lvlP = p3Price + r * deltaP;
        let lvlY = pt3.y;
        if (series && typeof series.priceToCoordinate === 'function') {
          const cy = series.priceToCoordinate(lvlP);
          if (cy != null && isFinite(cy)) lvlY = cy;
        }
        if (Math.abs(y - lvlY) <= 7 && x >= minX) return { index: i, drawing: d, handle: 'body' };
      }
    } else if (d.type === 'comment') {
      if (Math.hypot(x - pt1.x, y - pt1.y) <= 10) return { index: i, drawing: d, handle: 'p1', pt: pt1 };
      if (Math.hypot(x - pt2.x, y - pt2.y) <= 10) return { index: i, drawing: d, handle: 'p2', pt: pt2 };
      const txt = d.text || 'Comment';
      const bw = Math.max(65, (txt.length * 7.5) + 24);
      const bh = 28;
      const bx = pt2.x - bw / 2;
      const by = pt2.y - bh / 2;
      if (x >= bx - 4 && x <= bx + bw + 4 && y >= by - 4 && y <= by + bh + 4) {
        return { index: i, drawing: d, handle: 'p2', pt: pt2 };
      }
      if (distToSegment(x, y, pt1.x, pt1.y, pt2.x, pt2.y) <= 8) {
        return { index: i, drawing: d, handle: 'body' };
      }
    } else if (d.type === 'pricenote') {
      if (Math.hypot(x - pt1.x, y - pt1.y) <= 10) return { index: i, drawing: d, handle: 'p1', pt: pt1 };
      if (Math.hypot(x - pt2.x, y - pt2.y) <= 10) return { index: i, drawing: d, handle: 'p2', pt: pt2 };

      const pVal = d.p1 && d.p1.price != null ? Number(d.p1.price) : 0;
      const lblTxt = pVal.toLocaleString('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
      const bw = Math.max(54, (lblTxt.length * 7.5) + 18);
      const bh = 24;
      const bx = pt2.x - bw / 2;
      const by = pt2.y - bh / 2;
      if (x >= bx - 4 && x <= bx + bw + 4 && y >= by - 4 && y <= by + bh + 4) {
        return { index: i, drawing: d, handle: 'p2', pt: pt2 };
      }
      if (distToSegment(x, y, pt1.x, pt1.y, pt2.x, pt2.y) <= 8) {
        return { index: i, drawing: d, handle: 'body' };
      }
    } else if (d.type === 'text') {
      if (Math.hypot(x - pt1.x, y - pt1.y) <= 9) return { index: i, drawing: d, handle: 'p1' };
      const tw = (d.text ? d.text.length * 8 : 40) + 16;
      if (x >= pt1.x - 8 && x <= pt1.x + tw && y >= pt1.y - 22 && y <= pt1.y + 6) return { index: i, drawing: d, handle: 'body' };
    }
  }
  return null;
}

function initChartDrawingCanvas() {
  const canvas = document.getElementById('max-chart-draw-canvas');
  if (!canvas || canvas._wired) return;
  canvas._wired = true;
  canvas.style.display = 'block';
  syncCanvasSize(true);

  const getEventCoords = (e, opts = {}) => {
    const info = getCachedStageRect(false);
    const rect = (info && !info._hidden && info.width > 0) ? info : canvas.getBoundingClientRect();
    const clientX = e.clientX != null ? e.clientX : (e.touches && e.touches[0] ? e.touches[0].clientX : (window._lastTouchX || 0));
    const clientY = e.clientY != null ? e.clientY : (e.touches && e.touches[0] ? e.touches[0].clientY : (window._lastTouchY || 0));
    const stageX = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const stageY = Math.max(0, Math.min(rect.height, clientY - rect.top));
    const tBounds = getActiveDrawingTileBounds(rect.width, rect.height);
    const x = Math.max(0, Math.min(tBounds.width, stageX - tBounds.left));
    const y = Math.max(0, Math.min(tBounds.height, stageY - tBounds.top));

    const { chart, series, timeScale } = getDrawingContext();

    let logical = null;
    let price = null;
    if (chart && timeScale && typeof timeScale.coordinateToLogical === 'function') {
      try { logical = timeScale.coordinateToLogical(x); } catch (err) { }
    }
    if (series && typeof series.coordinateToPrice === 'function') {
      try { price = series.coordinateToPrice(y); } catch (err) { }
    }
    let finalX = x, finalY = y;
    const useSnapHL = !opts.bypassSnap && opts.snapHL === true;
    const useMagnet = !opts.bypassSnap && (_drawMagnetMode || useSnapHL);
    const snapBarCenter = !opts.bypassSnap && opts.snapBarCenter === true;
    const candlesArr = getActiveDrawingCandles();
    if (useMagnet && logical != null && price != null) {
      const barIdx = Math.round(logical);
      if (candlesArr && barIdx >= 0 && barIdx < candlesArr.length) {
        const bar = candlesArr[barIdx];
        if (bar && bar.open != null && bar.high != null && bar.low != null && bar.close != null) {
          const snapLevels = useSnapHL ? [bar.high, bar.low] : [bar.open, bar.high, bar.low, bar.close];
          let closestP = snapLevels[0];
          let minDiff = Math.abs(price - snapLevels[0]);
          for (let k = 1; k < snapLevels.length; k++) {
            const diff = Math.abs(price - snapLevels[k]);
            if (diff < minDiff) { minDiff = diff; closestP = snapLevels[k]; }
          }
          price = closestP;
          logical = barIdx;
          if (timeScale && typeof timeScale.logicalToCoordinate === 'function') {
            const sx = timeScale.logicalToCoordinate(barIdx);
            if (sx != null && isFinite(sx)) finalX = sx;
          }
          if (series && typeof series.priceToCoordinate === 'function') {
            const sy = series.priceToCoordinate(closestP);
            if (sy != null && isFinite(sy)) finalY = sy;
          }
        }
      }
    } else if (snapBarCenter && logical != null && isFinite(logical)) {
      const barIdx = Math.round(logical);
      logical = barIdx;
      if (timeScale && typeof timeScale.logicalToCoordinate === 'function') {
        const sx = timeScale.logicalToCoordinate(barIdx);
        if (sx != null && isFinite(sx)) finalX = sx;
      }
    }
    const anchor = logicalToBarAnchor(logical, candlesArr);
    const barTime = anchor ? anchor.barTime : null;
    const barOffset = anchor ? anchor.barOffset : undefined;
    return { x: finalX, y: finalY, logical, barTime, barOffset, price };
  };

  const pointFromCoords = (c, priceFallback) => {
    const pt = {
      x: c.x,
      y: c.y,
      logical: c.logical,
      barTime: c.barTime,
      price: c.price != null ? c.price : priceFallback
    };
    if (c.barOffset !== undefined) pt.barOffset = c.barOffset;
    return pt;
  };

  const commitNewDrawing = (drawing) => {
    const sym = getActiveDrawingSymbol();
    if (!sym) return;
    pushDrawHistory(sym);
    if (!_chartDrawings[sym]) _chartDrawings[sym] = [];
    _chartDrawings[sym].push(drawing);
    saveChartDrawings();
    _activeDrawing = null;
    _drawStep = 0;
    _drawStart = null;
    _isDrawMouseDown = false;
    _selectedDrawingIndex = _chartDrawings[sym].length - 1;
    setDrawingTool('select');
    updateFloatingToolbar();
    redrawChartDrawings();
  };

  /** Finish active Path drawing (keep placed points if >= 2 marked, else cancel cleanly). */
  const finishActivePathDrawing = () => {
    if (_currentDrawTool !== 'path' || !_activeDrawing || !Array.isArray(_activeDrawing.points) || _activeDrawing.points.length < 2) {
      return false;
    }
    _activeDrawing.points.pop();
    if (_activeDrawing.points.length >= 2) {
      commitNewDrawing(_activeDrawing);
      showChartToast('✔ Placed VCP Path', '#38bdf8');
    } else {
      _activeDrawing = null;
      _drawStep = 0;
      _drawStart = null;
      _isDrawMouseDown = false;
      setDrawingTool('select');
      redrawChartDrawings();
    }
    return true;
  };

  // Stage Mousemove: Dynamically grant pointer-events when hovering existing drawings in select mode
  const stage = document.getElementById('max-chart-stage') || canvas.parentElement;
  if (stage && !stage._dragScaleWired) {
    stage._dragScaleWired = true;
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => {
        getCachedStageRect(true);
        scheduleDrawingRedraw(true);
      });
      ro.observe(stage);
    }
    window.addEventListener('resize', () => {
      getCachedStageRect(true);
      scheduleDrawingRedraw(true);
    }, { passive: true });

    stage.addEventListener('wheel', () => {
      scheduleDrawingRedraw(true);
    }, { passive: true });

    let isPriceScaleDragging = false;
    stage.addEventListener('mousedown', e => {
      const info = getCachedStageRect(true);
      const x = info ? (e.clientX - info.left) : 0;
      const chartPlotW = (info ? info.width : 800) - 65;
      if (x >= chartPlotW || e.shiftKey || e.button === 0) {
        isPriceScaleDragging = true;
      }
    });
    window.addEventListener('mousemove', () => {
      if (isPriceScaleDragging) {
        scheduleDrawingRedraw(true);
      }
    });
    window.addEventListener('mouseup', () => {
      if (isPriceScaleDragging) {
        isPriceScaleDragging = false;
        scheduleDrawingRedraw(true);
      }
    });

    // Mobile pinch-zoom, touch-pan, and inertial scroll sync (capture phase so LWC child canvas cannot swallow it)
    let _touchInertiaRaf = null;
    const _stopTouchInertia = () => {
      if (_touchInertiaRaf) { cancelAnimationFrame(_touchInertiaRaf); _touchInertiaRaf = null; }
    };
    const _runTouchInertia = (durationMs) => {
      _stopTouchInertia();
      const endAt = performance.now() + durationMs;
      const tick = () => {
        redrawChartDrawings();
        if (typeof positionFloatingToolbar === 'function') positionFloatingToolbar();
        if (performance.now() < endAt) {
          _touchInertiaRaf = requestAnimationFrame(tick);
        } else {
          _touchInertiaRaf = null;
        }
      };
      _touchInertiaRaf = requestAnimationFrame(tick);
    };

    stage.addEventListener('touchstart', () => {
      _stopTouchInertia();
      scheduleDrawingRedraw(true);
    }, { passive: true, capture: true });

    stage.addEventListener('touchmove', () => {
      scheduleDrawingRedraw(true);
    }, { passive: true, capture: true });

    stage.addEventListener('touchend', () => {
      _runTouchInertia(400);
    }, { passive: true, capture: true });

    stage.addEventListener('touchcancel', () => {
      _runTouchInertia(200);
    }, { passive: true, capture: true });

    if (window.visualViewport && !window._drawViewportWired) {
      window._drawViewportWired = true;
      window.visualViewport.addEventListener('resize', () => {
        getCachedStageRect(true);
        scheduleDrawingRedraw(true);
      }, { passive: true });
    }
  }

  if (stage && !stage._hoverWired) {
    stage._hoverWired = true;
    let _hoverRaf = null;
    let _lastHoverClientX = 0;
    let _lastHoverClientY = 0;
    stage.addEventListener('mousemove', e => {
      if (_currentDrawTool !== 'select' || _dragMode) return;
      _lastHoverClientX = e.clientX;
      _lastHoverClientY = e.clientY;
      if (_hoverRaf) return;
      _hoverRaf = requestAnimationFrame(() => {
        _hoverRaf = null;
        if (_currentDrawTool !== 'select' || _dragMode) return;
        const rect = getCachedStageRect(false) || canvas.getBoundingClientRect();
        const stageX = _lastHoverClientX - rect.left;
        const stageY = _lastHoverClientY - rect.top;
        const tBounds = getActiveDrawingTileBounds(rect.width, rect.height);
        const overTileHeader = typeof _lastHoverTarget !== 'undefined' && _lastHoverTarget && _lastHoverTarget.closest && _lastHoverTarget.closest('.tv-tile-header, .tv-tile-picker-menu, .tv-drawing-float-bar, .tv-pn-float-popup');
        const insideActiveTile = stageX >= tBounds.left && stageX <= (tBounds.left + tBounds.width) && stageY >= tBounds.top && stageY <= (tBounds.top + tBounds.height);
        const hit = (!overTileHeader && insideActiveTile) ? hitTestChartDrawings(stageX - tBounds.left, stageY - tBounds.top) : null;
        const nextHover = hit ? hit.index : null;
        if (nextHover !== _hoveredDrawingIndex) {
          _hoveredDrawingIndex = nextHover;
          scheduleDrawingRedraw(false);
        }
        if (hit) {
          canvas.style.pointerEvents = 'all';
          canvas.style.zIndex = '25';
          if (hit.drawing && hit.drawing.locked) canvas.style.cursor = 'pointer';
          else if (hit.handle === 'body') canvas.style.cursor = 'move';
          else if (hit.handle === 'nw' || hit.handle === 'se') canvas.style.cursor = 'nwse-resize';
          else if (hit.handle === 'ne' || hit.handle === 'sw') canvas.style.cursor = 'nesw-resize';
          else if (hit.handle === 'p2' && hit.drawing.type === 'pricenote') canvas.style.cursor = 'move';
          else canvas.style.cursor = 'pointer';
        } else {
          canvas.style.pointerEvents = 'none';
          canvas.style.cursor = 'default';
          canvas.style.zIndex = '12';
        }
      });
    }, { passive: true });
    let _lastHoverTarget = null;
    stage.addEventListener('mousemove', e => { _lastHoverTarget = e.target; }, { passive: true, capture: true });
    stage.addEventListener('mousedown', e => {
      if (_currentDrawTool !== 'select' || _selectedDrawingIndex == null || _dragMode) return;
      if (e.target && e.target.closest && e.target.closest('.tv-tile-header, .tv-tile-picker-menu, .tv-drawing-float-bar, .tv-pn-float-popup')) return;
      const rect = getCachedStageRect(false) || canvas.getBoundingClientRect();
      const tBounds = getActiveDrawingTileBounds(rect.width, rect.height);
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const inside = sx >= tBounds.left && sx <= (tBounds.left + tBounds.width) && sy >= tBounds.top && sy <= (tBounds.top + tBounds.height);
      const hit = inside ? hitTestChartDrawings(sx - tBounds.left, sy - tBounds.top) : null;
      if (!hit) {
        _selectedDrawingIndex = null;
        hideFloatingToolbar();
        redrawChartDrawings();
      }
    }, true);
    stage.addEventListener('mouseleave', () => {
      if (_hoveredDrawingIndex != null) {
        _hoveredDrawingIndex = null;
        scheduleDrawingRedraw(false);
      }
    }, { passive: true });
  }

  // Touch Support for mobile / tablet / stylus
  const handleTouch = (e, syntheticType) => {
    if (!e.touches || !e.touches.length) {
      if (syntheticType === 'mouseup' && _isDrawMouseDown) {
        const mouseEvt = new MouseEvent('mouseup', {
          clientX: window._lastTouchX || 0,
          clientY: window._lastTouchY || 0,
          bubbles: true
        });
        window.dispatchEvent(mouseEvt);
      }
      return;
    }
    const touch = e.touches[0];
    window._lastTouchX = touch.clientX;
    window._lastTouchY = touch.clientY;
    const mouseEvt = new MouseEvent(syntheticType, {
      clientX: touch.clientX,
      clientY: touch.clientY,
      bubbles: true,
      cancelable: true
    });
    if (syntheticType === 'mousedown') canvas.dispatchEvent(mouseEvt);
    else window.dispatchEvent(mouseEvt);
    if (_currentDrawTool !== 'select' || _dragMode) {
      if (e.cancelable) e.preventDefault();
    }
  };

  canvas.addEventListener('touchstart', e => handleTouch(e, 'mousedown'), { passive: false });
  canvas.addEventListener('touchmove', e => handleTouch(e, 'mousemove'), { passive: false });
  canvas.addEventListener('touchend', e => handleTouch(e, 'mouseup'), { passive: false });

  // MOUSE DOWN on canvas
  canvas.addEventListener('mousedown', e => {
    if (e.button != null && e.button !== 0) return;
    const coords = getEventCoords(
      e,
      (_currentDrawTool === 'pricenote' && _drawStep === 0) ? { snapBarCenter: true, bypassSnap: e.altKey } : {}
    );
    const sym = getActiveDrawingSymbol();
    if (!sym) return;

    // ── SELECT / EDIT MODE ──
    if (_currentDrawTool === 'select') {
      const hit = hitTestChartDrawings(coords.x, coords.y);
      if (hit) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        if (_selectedDrawingIndex !== hit.index) _floatBarCustomPos = null;
        _selectedDrawingIndex = hit.index;
        const d = hit.drawing;
        if (!d.locked) {
          _dragStartDrawing = JSON.parse(JSON.stringify(d));
          const _dc = getActiveDrawingCandles();
          const _syncOrigBarTime = (pt) => {
            if (!pt) return;
            const rL = resolvePointLogical(pt, _dc);
            if (rL != null && isFinite(rL)) {
              setPointLogicalAnchor(pt, rL, _dc);
            }
          };
          _syncOrigBarTime(_dragStartDrawing.p1);
          _syncOrigBarTime(_dragStartDrawing.p2);
          _syncOrigBarTime(_dragStartDrawing.p3);
          if (Array.isArray(_dragStartDrawing.points)) _dragStartDrawing.points.forEach(_syncOrigBarTime);
          _dragOrigin = pointFromCoords(coords);

          if (hit.handle === 'body') {
            _dragMode = 'move';
          } else {
            _dragMode = 'handle';
            _dragHandle = hit.handle;
          }
        }
        updateFloatingToolbar();
        redrawChartDrawings();
      } else {
        // Clicked in empty chart space -> deselect
        if (_selectedDrawingIndex != null) {
          _selectedDrawingIndex = null;
          hideFloatingToolbar();
          canvas.style.pointerEvents = 'none';
          redrawChartDrawings();
        }
      }
      return;
    }

    // ── DRAWING CREATION MODE ──
    e.preventDefault();
    e.stopPropagation();

    // 1. Single-click tool: Horizontal Ray
    if (_currentDrawTool === 'ray_h') {
      const rayObj = applyDefaultDrawingTemplate({
        type: 'ray_h',
        p1: pointFromCoords(coords),
        color: '#38bdf8',
        width: 1,
        style: 'solid'
      });
      commitNewDrawing(rayObj);
      showChartToast('✔ Placed Horizontal Ray at ₹ ' + (coords.price != null ? coords.price.toFixed(1) : ''), rayObj.color || '#38bdf8');
      return;
    }

    // 2. Price Note (TradingView style: click #1 candle pin, click #2 label position)
    if (_currentDrawTool === 'pricenote') {
      if (_drawStep === 0) {
        const offsetLogical = coords.logical != null ? coords.logical - 5 : null;
        const offsetAnchor = offsetLogical != null ? logicalToBarAnchor(offsetLogical) : null;
        const offsetPrice = coords.price != null ? coords.price * 1.03 : null;
        const defStyle = getPriceNoteDefaultStyle();
        _drawStep = 1;
        _drawStart = pointFromCoords(coords);
        const p2Pt = { x: coords.x - 55, y: coords.y - 45, logical: offsetLogical, barTime: offsetAnchor ? offsetAnchor.barTime : null, price: offsetPrice };
        if (offsetAnchor) p2Pt.barOffset = offsetAnchor.barOffset;
        _activeDrawing = {
          type: 'pricenote',
          p1: pointFromCoords(coords),
          p2: p2Pt,
          noteText: '',
          ...defStyle
        };
        redrawChartDrawings();
        showChartToast('🏷 Click to place Price Note label', '#089981');
      } else if (_drawStep === 1 && _activeDrawing) {
        _activeDrawing.p2 = pointFromCoords(coords, _drawStart.price);
        commitNewDrawing({ ..._activeDrawing });
        showChartToast('✔ Placed Price Note', '#089981');
      }
      return;
    }

    // 3. Single-click tool: Comment Tool
    if (_currentDrawTool === 'comment') {
      const text = prompt('Enter comment:', 'Note');
      if (text && text.trim()) {
        const offsetLogical = coords.logical != null ? coords.logical + 4 : null;
        const offsetAnchor = offsetLogical != null ? logicalToBarAnchor(offsetLogical) : null;
        const offsetPrice = coords.price != null ? coords.price * 1.025 : null;
        const p2Pt = { x: coords.x + 45, y: coords.y - 40, logical: offsetLogical, barTime: offsetAnchor ? offsetAnchor.barTime : null, price: offsetPrice };
        if (offsetAnchor) p2Pt.barOffset = offsetAnchor.barOffset;
        commitNewDrawing(applyDefaultDrawingTemplate({
          type: 'comment',
          p1: pointFromCoords(coords),
          p2: p2Pt,
          text: text.trim(),
          color: '#38bdf8',
          width: 1,
          style: 'solid'
        }));
        showChartToast('✔ Placed Comment', '#38bdf8');
      } else {
        setDrawingTool('select');
      }
      return;
    }

    // 4. Single-click tool: Text Annotation
    if (_currentDrawTool === 'text') {
      const text = prompt('Enter annotation text:', 'Key Level / Breakout');
      if (text && text.trim()) {
        commitNewDrawing(applyDefaultDrawingTemplate({
          type: 'text',
          p1: pointFromCoords(coords),
          text: text.trim(),
          color: '#f0f3fa',
          width: 1,
          style: 'solid'
        }));
      } else {
        setDrawingTool('select');
      }
      return;
    }

    // 5. Multi-point tool: Path Tool (with VCP Auto-Snap H/L & Vertex % Move)
    if (_currentDrawTool === 'path') {
      const defPathTpl = getToolDefaultTemplate('path');
      const usePathSnap = (_activeDrawing ? _activeDrawing.autoSnap : (defPathTpl && defPathTpl.autoSnap)) !== false;
      const pCoords = getEventCoords(e, { snapHL: usePathSnap, bypassSnap: e.altKey });
      if (_drawStep === 0) {
        _drawStep = 1;
        _activeDrawing = applyDefaultDrawingTemplate({
          type: 'path',
          points: [
            pointFromCoords(pCoords),
            pointFromCoords(pCoords)
          ],
          color: '#38bdf8',
          width: 1,
          style: 'solid',
          showPercent: true,
          pctFilter: 'all',
          showBars: false,
          labelPosMode: 'auto',
          autoSnap: true
        });
        redrawChartDrawings();
        showChartToast('VCP Path: Click swing highs/lows (Alt bypasses snap), Esc / double-click / Enter to finish', '#38bdf8');
      } else if (_activeDrawing && _activeDrawing.points && _activeDrawing.points.length >= 2) {
        const lastPt = _activeDrawing.points[_activeDrawing.points.length - 2];
        const dist = lastPt ? Math.hypot(pCoords.x - lastPt.x, pCoords.y - lastPt.y) : 99;
        if (dist >= 5) {
          _activeDrawing.points[_activeDrawing.points.length - 1] = pointFromCoords(pCoords);
          _activeDrawing.points.push(pointFromCoords(pCoords));
          redrawChartDrawings();
        } else if (_activeDrawing.points.length >= 3) {
          _activeDrawing.points.pop();
          commitNewDrawing(_activeDrawing);
          showChartToast('✔ Placed VCP Path', '#38bdf8');
        }
      }
      return;
    }

    // 6. 3-point tools: Curve and Fibonacci Extension
    if (_currentDrawTool === 'curve' || _currentDrawTool === 'fib_ext') {
      if (_drawStep === 0) {
        _drawStep = 1;
        _drawStart = pointFromCoords(coords);
        _activeDrawing = applyDefaultDrawingTemplate({
          type: _currentDrawTool,
          p1: pointFromCoords(coords),
          p2: pointFromCoords(coords),
          p3: pointFromCoords(coords),
          color: '#38bdf8',
          width: 1,
          style: 'solid',
          levels: _currentDrawTool === 'fib_ext' ? getDefaultFibExtLevels() : undefined,
          showTrendline: true,
          showBackground: true,
          fillOpacity: 0.08,
          extend: 'right',
          showLabels: true,
          labelPos: 'left',
          levelsFormat: 'values'
        });
        redrawChartDrawings();
        const nextPrompt = _currentDrawTool === 'curve' ? '〰 Click 2nd endpoint' : '🔢 Click 2nd point (Peak)';
        showChartToast(nextPrompt, '#38bdf8');
      } else if (_drawStep === 1 && _activeDrawing) {
        _drawStep = 2;
        _activeDrawing.p2 = pointFromCoords(coords, _drawStart.price);
        _activeDrawing.p3 = pointFromCoords(coords, _drawStart.price);
        redrawChartDrawings();
        const nextPrompt = _currentDrawTool === 'curve' ? '〰 Move and click to set curve bend' : '🔢 Click 3rd point (Pullback)';
        showChartToast(nextPrompt, '#38bdf8');
      } else if (_drawStep === 2 && _activeDrawing) {
        const placedType = _activeDrawing.type;
        const fallbackP = _activeDrawing.p2 ? _activeDrawing.p2.price : _drawStart.price;
        _activeDrawing.p3 = pointFromCoords(coords, fallbackP);
        commitNewDrawing({ ..._activeDrawing });
        showChartToast('✔ Placed ' + (placedType === 'curve' ? 'Curve' : 'Fib Extension'), '#38bdf8');
      }
      return;
    }

    // 7. Two-point tools: trendline, ray, rect, scale, fib
    if (_drawStep === 0) {
      _drawStep = 1;
      _isDrawMouseDown = true;
      _drawStart = pointFromCoords(coords);
      _activeDrawing = applyDefaultDrawingTemplate({
        type: _currentDrawTool,
        p1: pointFromCoords(coords),
        p2: pointFromCoords(coords),
        color: _currentDrawTool === 'scale' ? '#089981' : _currentDrawTool === 'ray' ? '#eab308' : '#38bdf8',
        width: 1,
        style: 'solid',
        fillOpacity: _currentDrawTool === 'fib' ? 0.08 : 0,
        showBackground: true,
        extend: _currentDrawTool === 'fib' ? 'right' : 'none',
        levels: _currentDrawTool === 'fib' ? getDefaultFibLevels() : undefined,
        showTrendline: true,
        showLabels: true,
        labelPos: 'left',
        levelsFormat: 'values',
        statsType: 'percent',
        fontSize: 11,
        labelColor: '#868993',
        showLabelBg: false,
        showPrice: false,
        showPercent: true,
        showAngle: true,
        alwaysShowStats: false,
        showBars: false,
        showDate: false,
        showBorders: true,
        badgePos: 'auto'
      });
      redrawChartDrawings();
    } else if (_drawStep === 1) {
      // Second click in Click-Move-Click mode!
      const p2 = pointFromCoords(coords, _drawStart.price);
      const dist = Math.hypot(p2.x - _drawStart.x, p2.y - _drawStart.y);
      if (dist >= 4) {
        const placedType = _activeDrawing.type;
        const placedColor = _activeDrawing.color;
        commitNewDrawing({
          ..._activeDrawing,
          p1: _activeDrawing.p1,
          p2: p2,
        });
        showChartToast('✔ Placed ' + placedType, placedColor);
      } else {
        _activeDrawing = null;
        _drawStep = 0;
        _drawStart = null;
        _isDrawMouseDown = false;
        setDrawingTool('select');
        redrawChartDrawings();
      }
    }
  });

  // MOUSE MOVE on window (for smooth preview, native crosshair forwarding, and modifying drag)
  window.addEventListener('mousemove', e => {
    if (e._fromDrawForward) return;
    const drawCvs = document.getElementById('max-chart-draw-canvas');
    if (drawCvs && drawCvs.style.display !== 'none' && drawCvs.style.pointerEvents === 'all') {
      const cachedR = getCachedStageRect(false);
      const r = (cachedR && !cachedR._hidden && cachedR.right != null && cachedR.bottom != null)
        ? cachedR
        : drawCvs.getBoundingClientRect();
      if (r && r.width > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        try {
          const stack = document.elementsFromPoint(e.clientX, e.clientY);
          const lwEl = stack.find(el => el !== drawCvs && el.tagName === 'CANVAS' && el.closest && el.closest('#max-chart-stage'))
            || stack.find(el => el !== drawCvs && el.tagName === 'CANVAS' && el.closest && (el.closest('#max-chart-lw-container') || el.closest('#chart-lw-container')))
            || stack.find(el => el !== drawCvs && el.closest && (el.closest('#max-chart-lw-container') || el.closest('#chart-lw-container')));
          if (lwEl) {
            const evInit = {
              clientX: e.clientX,
              clientY: e.clientY,
              screenX: e.screenX,
              screenY: e.screenY,
              ctrlKey: e.ctrlKey,
              shiftKey: e.shiftKey,
              altKey: e.altKey,
              metaKey: e.metaKey,
              bubbles: true,
              cancelable: true
            };
            if (_lastForwardedLwTarget !== lwEl) {
              _lastForwardedLwTarget = lwEl;
              if (typeof PointerEvent !== 'undefined') {
                const peEnter = new PointerEvent('pointerenter', Object.assign({}, evInit, { pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: false }));
                peEnter._fromDrawForward = true;
                lwEl.dispatchEvent(peEnter);
              }
              const meEnter = new MouseEvent('mouseenter', Object.assign({}, evInit, { bubbles: false }));
              meEnter._fromDrawForward = true;
              lwEl.dispatchEvent(meEnter);
            }
            if (typeof PointerEvent !== 'undefined') {
              const pe = new PointerEvent('pointermove', Object.assign({}, evInit, { pointerId: 1, pointerType: 'mouse', isPrimary: true }));
              pe._fromDrawForward = true;
              lwEl.dispatchEvent(pe);
            }
            const fwd = new MouseEvent('mousemove', evInit);
            fwd._fromDrawForward = true;
            lwEl.dispatchEvent(fwd);
          }
        } catch (err) { }
        try {
          const { chart: fwChart, series: fwSeries, timeScale: fwTs } = getDrawingContext();
          if (fwChart && typeof fwChart.setCrosshairPosition === 'function' && fwSeries) {
            const mx = e.clientX - r.left;
            const my = e.clientY - r.top;
            const p = typeof fwSeries.coordinateToPrice === 'function' ? fwSeries.coordinateToPrice(my) : null;
            const t = fwTs && typeof fwTs.coordinateToTime === 'function' ? fwTs.coordinateToTime(mx) : null;
            if (p != null && isFinite(p) && t != null) {
              fwChart.setCrosshairPosition(p, t, fwSeries);
            }
          }
        } catch (err) { }
      } else if (_lastForwardedLwTarget) {
        try {
          if (typeof PointerEvent !== 'undefined') {
            const peLeave = new PointerEvent('pointerleave', { bubbles: false, pointerId: 1, pointerType: 'mouse' });
            peLeave._fromDrawForward = true;
            _lastForwardedLwTarget.dispatchEvent(peLeave);
          }
          const leaveEvt = new MouseEvent('mouseleave', { bubbles: false });
          leaveEvt._fromDrawForward = true;
          _lastForwardedLwTarget.dispatchEvent(leaveEvt);
          const { chart: fwChart } = getDrawingContext();
          if (fwChart && typeof fwChart.clearCrosshairPosition === 'function') {
            fwChart.clearCrosshairPosition();
          }
        } catch (err) { }
        _lastForwardedLwTarget = null;
      }
    }

    // A. Preview while drawing
    if (_drawStep === 1 && _activeDrawing && _activeDrawing.type === 'path' && _activeDrawing.points && _activeDrawing.points.length >= 2) {
      const coords = getEventCoords(e, { snapHL: _activeDrawing.autoSnap !== false, bypassSnap: e.altKey });
      _activeDrawing.points[_activeDrawing.points.length - 1] = pointFromCoords(coords);
      scheduleDrawingRedraw(false);
      return;
    }
    if (_drawStep === 1 && _activeDrawing && _drawStart) {
      const coords = getEventCoords(e);
      _activeDrawing.p2 = pointFromCoords(coords, _drawStart.price);
      if (_activeDrawing.type === 'curve' || _activeDrawing.type === 'fib_ext') {
        _activeDrawing.p3 = { ..._activeDrawing.p2 };
      }
      scheduleDrawingRedraw(false);
      return;
    }
    if (_drawStep === 2 && _activeDrawing && (_activeDrawing.type === 'curve' || _activeDrawing.type === 'fib_ext')) {
      const coords = getEventCoords(e);
      _activeDrawing.p3 = pointFromCoords(coords);
      scheduleDrawingRedraw(false);
      return;
    }

    // B. Live drag modifying existing selected drawing
    if (_dragMode && _selectedDrawingIndex != null) {
      const sym = getActiveDrawingSymbol();
      const drawings = _chartDrawings[sym] || [];
      const d = drawings[_selectedDrawingIndex];
      if (!d) return;
      const isPathHandle = (_dragMode === 'handle' && _dragHandle && _dragHandle.startsWith('pt_') && d.type === 'path');
      const isPnP1Handle = (_dragMode === 'handle' && _dragHandle === 'p1' && d.type === 'pricenote');
      const coords = getEventCoords(
        e,
        isPathHandle
          ? { snapHL: d.autoSnap !== false, bypassSnap: e.altKey }
          : (isPnP1Handle ? { snapBarCenter: true, bypassSnap: e.altKey } : {})
      );

      if (_dragMode === 'handle') {
        const h = _dragHandle;
        if (h === 'p1') {
          d.p1 = pointFromCoords(coords);
        } else if (h === 'p2') {
          d.p2 = pointFromCoords(coords);
        } else if (h === 'p3') {
          d.p3 = pointFromCoords(coords);
        } else if (h.startsWith('pt_')) {
          const pIdx = parseInt(h.split('_')[1], 10);
          if (d.points && d.points[pIdx]) {
            d.points[pIdx] = pointFromCoords(coords);
          }
        } else if (h === 'nw') {
          d.p1 = pointFromCoords(coords);
        } else if (h === 'se') {
          d.p2 = pointFromCoords(coords);
        } else if (h === 'ne') {
          if (!d.p2) d.p2 = { ...d.p1 };
          d.p2.x = coords.x; d.p2.logical = coords.logical; d.p2.barTime = coords.barTime;
          if (coords.barOffset !== undefined) d.p2.barOffset = coords.barOffset; else delete d.p2.barOffset;
          d.p1.y = coords.y; d.p1.price = coords.price;
        } else if (h === 'sw') {
          if (!d.p2) d.p2 = { ...d.p1 };
          d.p1.x = coords.x; d.p1.logical = coords.logical; d.p1.barTime = coords.barTime;
          if (coords.barOffset !== undefined) d.p1.barOffset = coords.barOffset; else delete d.p1.barOffset;
          d.p2.y = coords.y; d.p2.price = coords.price;
        }
      } else if (_dragMode === 'move' && _dragStartDrawing && _dragOrigin) {
        const dx = coords.x - _dragOrigin.x;
        const dy = coords.y - _dragOrigin.y;
        const dLogical = (coords.logical != null && _dragOrigin.logical != null) ? (coords.logical - _dragOrigin.logical) : 0;
        const dPrice = (coords.price != null && _dragOrigin.price != null) ? (coords.price - _dragOrigin.price) : 0;
        const dragCandles = getActiveDrawingCandles();
        const { timeScale: dragTs } = getDrawingContext();

        let appliedDLogical = dLogical;
        const snapPnMove = (d.type === 'pricenote' && !e.altKey && _dragStartDrawing.p1 && _dragStartDrawing.p1.logical != null);
        if (snapPnMove) {
          const snappedP1L = Math.round(_dragStartDrawing.p1.logical + dLogical);
          appliedDLogical = snappedP1L - _dragStartDrawing.p1.logical;
        }

        if (d.p1 && _dragStartDrawing.p1) {
          d.p1.x = _dragStartDrawing.p1.x + dx;
          d.p1.y = _dragStartDrawing.p1.y + dy;
          if (_dragStartDrawing.p1.logical != null) {
            setPointLogicalAnchor(d.p1, _dragStartDrawing.p1.logical + appliedDLogical, dragCandles, snapPnMove ? dragTs : null);
          }
          if (_dragStartDrawing.p1.price != null) d.p1.price = _dragStartDrawing.p1.price + dPrice;
        }

        if (d.p2 && _dragStartDrawing.p2) {
          d.p2.x = _dragStartDrawing.p2.x + dx;
          d.p2.y = _dragStartDrawing.p2.y + dy;
          if (_dragStartDrawing.p2.logical != null) {
            setPointLogicalAnchor(d.p2, _dragStartDrawing.p2.logical + appliedDLogical, dragCandles, snapPnMove ? dragTs : null);
          }
          if (_dragStartDrawing.p2.price != null) d.p2.price = _dragStartDrawing.p2.price + dPrice;
        }

        if (d.p3 && _dragStartDrawing.p3) {
          d.p3.x = _dragStartDrawing.p3.x + dx;
          d.p3.y = _dragStartDrawing.p3.y + dy;
          if (_dragStartDrawing.p3.logical != null) {
            setPointLogicalAnchor(d.p3, _dragStartDrawing.p3.logical + dLogical, dragCandles);
          }
          if (_dragStartDrawing.p3.price != null) d.p3.price = _dragStartDrawing.p3.price + dPrice;
        }

        if (d.points && _dragStartDrawing.points) {
          for (let k = 0; k < d.points.length; k++) {
            const origPt = _dragStartDrawing.points[k];
            if (origPt) {
              d.points[k].x = origPt.x + dx;
              d.points[k].y = origPt.y + dy;
              if (origPt.logical != null) {
                setPointLogicalAnchor(d.points[k], origPt.logical + dLogical, dragCandles);
              }
              if (origPt.price != null) d.points[k].price = origPt.price + dPrice;
            }
          }
        }
      }

      scheduleDrawingRedraw(true);
    }
  });

  // MOUSE UP on window (commit drag or finish drag-to-draw gesture)
  window.addEventListener('mouseup', e => {
    // 1. Commit drag modification of existing drawing
    if (_dragMode) {
      const sym = getActiveDrawingSymbol();
      const list = sym ? (_chartDrawings[sym] || []) : [];
      if (sym && _selectedDrawingIndex != null && list[_selectedDrawingIndex] && _dragStartDrawing) {
        const curD = list[_selectedDrawingIndex];
        if (JSON.stringify(curD) !== JSON.stringify(_dragStartDrawing)) {
          const preSnap = JSON.parse(JSON.stringify(list));
          preSnap[_selectedDrawingIndex] = _dragStartDrawing;
          pushDrawHistory(sym, preSnap);
        }
      }
      _dragMode = null;
      _dragHandle = null;
      _dragStartDrawing = null;
      _dragOrigin = null;
      saveChartDrawings();
      redrawChartDrawings();
      updateFloatingToolbar();
      return;
    }

    // 2. Drag-to-draw gesture for new drawing (Press-Drag-Release)
    if (_activeDrawing && (_activeDrawing.type === 'curve' || _activeDrawing.type === 'fib_ext' || _activeDrawing.type === 'path')) {
      return; // multi-step tools use click-based steps
    }

    if (_drawStep === 1 && _isDrawMouseDown && _drawStart && _activeDrawing) {
      _isDrawMouseDown = false;
      const coords = getEventCoords(e);
      const dist = Math.hypot(coords.x - _drawStart.x, coords.y - _drawStart.y);
      if (dist >= 6) {
        const p2 = pointFromCoords(coords, _drawStart.price);
        const placedType = _activeDrawing.type;
        const placedColor = _activeDrawing.color;
        commitNewDrawing({
          ..._activeDrawing,
          p1: _activeDrawing.p1,
          p2: p2,
          color: placedColor,
          width: _activeDrawing.width || 1,
          style: _activeDrawing.style || 'solid',
          fillOpacity: _activeDrawing.fillOpacity != null ? _activeDrawing.fillOpacity : (placedType === 'scale' ? 0.15 : 0),
          showPrice: _activeDrawing.showPrice !== false,
          showPercent: _activeDrawing.showPercent !== false,
          showBars: _activeDrawing.showBars !== false,
          showDate: _activeDrawing.showDate !== false,
          showBorders: _activeDrawing.showBorders !== false,
          badgePos: _activeDrawing.badgePos || 'auto'
        });
        showChartToast('✔ Placed ' + placedType, placedColor);
      }
      // If dist < 6, leave _drawStep = 1 waiting for 2nd click
    }
  });

  // KEYBOARD: ESC ends Path (>=2 points) or cancels/deselects, Delete removes, Enter finishes Path
  window.addEventListener('keydown', e => {
    const coordsDlg = document.getElementById('tv-coords-dialog');
    if (coordsDlg && coordsDlg.style.display !== 'none') return;
    if (document.getElementById('tv-pricenote-modal')) return;
    if (e.key === 'Enter') {
      if (finishActivePathDrawing()) {
        e.preventDefault();
        return;
      }
    }
    if (e.key === 'Escape') {
      if (_currentDrawTool === 'path' && _activeDrawing && Array.isArray(_activeDrawing.points) && _activeDrawing.points.length >= 3) {
        e.preventDefault();
        e.stopPropagation();
        finishActivePathDrawing();
        return;
      }
      if (_drawStep >= 1 || _currentDrawTool !== 'select') {
        _activeDrawing = null;
        _drawStep = 0;
        _drawStart = null;
        _isDrawMouseDown = false;
        setDrawingTool('select');
        redrawChartDrawings();
      } else if (_selectedDrawingIndex != null) {
        _selectedDrawingIndex = null;
        hideFloatingToolbar();
        redrawChartDrawings();
      }
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
      if (_selectedDrawingIndex != null) {
        const sym = getActiveDrawingSymbol();
        const curD = (_chartDrawings[sym] || [])[_selectedDrawingIndex];
        if (curD && curD.locked) {
          showChartToast('🔒 Drawing is locked', '#eab308');
          return;
        }
        e.preventDefault();
        deleteSelectedDrawing();
      }
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
      const overlay = document.getElementById('chart-max-overlay');
      const stageEl = document.getElementById('max-chart-stage');
      const isChartVisible = overlay ? (overlay.style.display !== 'none') : !!(stageEl && stageEl.offsetParent !== null);
      if (isChartVisible) {
        e.preventDefault();
        undoChartDrawing();
      }
    } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
      const overlay = document.getElementById('chart-max-overlay');
      const stageEl = document.getElementById('max-chart-stage');
      const isChartVisible = overlay ? (overlay.style.display !== 'none') : !!(stageEl && stageEl.offsetParent !== null);
      if (isChartVisible) {
        e.preventDefault();
        redoChartDrawing();
      }
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
      if (_selectedDrawingIndex != null) {
        const sym = getActiveDrawingSymbol();
        const list = _chartDrawings[sym] || [];
        const d = list[_selectedDrawingIndex];
        if (!d || d.locked) return;
        pushDrawHistory(sym);
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();

        const barStep = (e.key === 'ArrowLeft' || e.key === 'ArrowRight') ? ((e.shiftKey ? 5 : 1) * (e.key === 'ArrowRight' ? 1 : -1)) : 0;
        const pxStepY = (e.key === 'ArrowUp' || e.key === 'ArrowDown') ? ((e.shiftKey ? 10 : 2) * (e.key === 'ArrowDown' ? 1 : -1)) : 0;
        const { timeScale: ts, series: ps } = getDrawingContext();

        const nudgeCandles = getActiveDrawingCandles();
        const nudgePt = (pt) => {
          if (!pt) return;
          if (barStep !== 0) {
            const curLog = resolvePointLogical(pt, nudgeCandles);
            if (curLog != null) {
              const targetL = (d.type === 'pricenote' && pt === d.p1) ? Math.round(curLog + barStep) : (curLog + barStep);
              setPointLogicalAnchor(pt, targetL, nudgeCandles, ts);
            } else if (pt.x != null) {
              pt.x += barStep * 6;
            }
          }
          if (pxStepY !== 0) {
            let curY = pt.y;
            if (ps && pt.price != null && typeof ps.priceToCoordinate === 'function') {
              const py = ps.priceToCoordinate(pt.price);
              if (py != null && isFinite(py)) curY = py;
            }
            if (curY != null) {
              const nextY = curY + pxStepY;
              pt.y = nextY;
              if (ps && typeof ps.coordinateToPrice === 'function') {
                const np = ps.coordinateToPrice(nextY);
                if (np != null && isFinite(np)) pt.price = np;
              }
            }
          }
        };

        nudgePt(d.p1);
        nudgePt(d.p2);
        nudgePt(d.p3);
        if (Array.isArray(d.points)) d.points.forEach(nudgePt);

        saveChartDrawings();
        scheduleDrawingRedraw(true);
      }
    }
  }, true);

  // Double-click to edit text, price notes, comment, finish path, or open coordinates/properties
  canvas.addEventListener('dblclick', e => {
    if (_currentDrawTool === 'path' && _activeDrawing && _activeDrawing.points && _activeDrawing.points.length >= 2) {
      e.preventDefault();
      e.stopPropagation();
      finishActivePathDrawing();
      return;
    }

    const coords = getEventCoords(e);
    const hit = hitTestChartDrawings(coords.x, coords.y);
    if (hit) {
      _selectedDrawingIndex = hit.index;
      updateFloatingToolbar();
      if (hit.drawing.type === 'pricenote') {
        openPriceNoteDialog(hit.drawing);
      } else if (hit.drawing.type === 'text' || hit.drawing.type === 'comment') {
        editDrawingText(e);
      } else {
        openCoordsDialog(hit.drawing);
      }
    }
  });
}
window.initChartDrawingCanvas = initChartDrawingCanvas;

// ── DRAWING ANCHOR CIRCLE RENDERING ──
function drawAnchorHandle(ctx, x, y, isHovered = false) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
  ctx.shadowBlur = 4;
  // White outer ring
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(x, y, isHovered ? 6 : 5, 0, Math.PI * 2);
  ctx.fill();
  // Inner blue core (TV style)
  ctx.fillStyle = '#2962ff';
  ctx.beginPath();
  ctx.arc(x, y, isHovered ? 3.5 : 2.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// TradingView Price Range Anchor Handle: Blue circular ring with dark/transparent center
function drawTvAnchor(ctx, x, y) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.fillStyle = '#1e222d';
  ctx.strokeStyle = '#2962ff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
window.drawTvAnchor = drawTvAnchor;

function redrawChartDrawings() {
  const canvas = document.getElementById('max-chart-draw-canvas');
  if (!canvas) return;
  syncCanvasSize(false);

  const ctx = canvas.getContext('2d');
  const info = getCachedStageRect(false);
  const dpr = (info && info.dpr) || window.devicePixelRatio || 1;
  const stageW = (info && info.width) || canvas.clientWidth || 800;
  const stageH = (info && info.height) || canvas.clientHeight || 500;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, stageW, stageH);

  const visibleTiles = getVisibleDrawingTiles(stageW, stageH);
  for (let tIdx = 0; tIdx < visibleTiles.length; tIdx++) {
    const tCtx = visibleTiles[tIdx];
    const { sym, timeScale, series, left: tileLeft, top: tileTop, width: W, height: H, interactive } = tCtx;
    const saved = _chartDrawings[sym] || [];
    const drawings = saved.concat((interactive && _activeDrawing) ? [_activeDrawing] : []);
    if (!drawings.length) continue;

    ctx.save();
    ctx.translate(tileLeft, tileTop);
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();

    let visRange = null;
    if (timeScale && typeof timeScale.getVisibleLogicalRange === 'function') {
      try { visRange = timeScale.getVisibleLogicalRange(); } catch (_) {}
    }

    // Calculate actual plot area width inside THIS tile excluding its right price scale column
    let chartPlotW = W - 65;
    if (timeScale && typeof timeScale.width === 'function') {
      const tsw = timeScale.width();
      if (tsw > 40 && tsw < W) chartPlotW = tsw;
    }

    // Clip all drawings strictly to the tile's plot area so lines and labels never overlap the price scale!
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, chartPlotW, H);
    ctx.clip();

    const frameKey = getProjFrameKey(sym, timeScale, series, saved.length);
    if (interactive) _lastProjFrameKey = frameKey;
    let _curEntry = null;
    const toPx = p => {
      if (_curEntry) {
        if (p === _curEntry._p1 && _curEntry.pt1) return _curEntry.pt1;
        if (p === _curEntry._p2 && _curEntry.pt2) return _curEntry.pt2;
        if (p === _curEntry._p3 && _curEntry.pt3) return _curEntry.pt3;
      }
      return pointToPixels(p, timeScale, series);
    };

    for (let idx = 0; idx < drawings.length; idx++) {
      const d = drawings[idx];
      if (!d || (!d.p1 && (!d.points || !d.points.length))) continue;
      if (typeof window.isReplayFutureDrawing === 'function' && window.isReplayFutureDrawing(d)) continue;

      const isSelected = interactive && (idx === _selectedDrawingIndex);
      const isHovered = interactive && (idx === _hoveredDrawingIndex);
      // Viewport culling: skip bounded drawings strictly outside visible bar range (+15 bar margin for text/badges)
      if (!isSelected && d !== _activeDrawing && visRange && isFinite(visRange.from) && isFinite(visRange.to)
          && d.type !== 'ray_h' && d.type !== 'ray' && (!d.extend || d.extend === 'none')) {
        const logPts = d.points && d.points.length ? d.points : [d.p1, d.p2, d.p3].filter(Boolean);
        const effLogs = logPts.map(p => resolvePointLogical(p)).filter(v => v != null && isFinite(v));
        if (logPts.length > 0 && effLogs.length === logPts.length) {
          let minL = Infinity, maxL = -Infinity;
          for (let k = 0; k < effLogs.length; k++) {
            if (effLogs[k] < minL) minL = effLogs[k];
            if (effLogs[k] > maxL) maxL = effLogs[k];
          }
          if (maxL < visRange.from - 15 || minL > visRange.to + 15) {
            if (interactive) _drawPxCache.set(d, { frameKey, culled: true });
            continue;
          }
        }
      }

      if (d.type === 'path' && d.points && d.points.length >= 2) {
        const cachedPts = d.points.map(p => pointToPixels(p, timeScale, series));
        _curEntry = { frameKey, culled: false, pts: cachedPts };
        if (interactive) _drawPxCache.set(d, _curEntry);
      } else {
        const cPt1 = d.p1 ? pointToPixels(d.p1, timeScale, series) : null;
        const cPt2 = d.p2 ? pointToPixels(d.p2, timeScale, series) : null;
        const cPt3 = d.p3 ? pointToPixels(d.p3, timeScale, series) : null;
        _curEntry = { frameKey, culled: false, pt1: cPt1, pt2: cPt2, pt3: cPt3, _p1: d.p1, _p2: d.p2, _p3: d.p3 };
        if (interactive) _drawPxCache.set(d, _curEntry);
      }
    const color = d.color || '#38bdf8';
    const width = d.width || 1;
    const style = d.style || 'solid';

    ctx.save();

    // Path (Multi-point VCP polyline with vertex % moves from prior point & arrowhead)
    if (d.type === 'path' && d.points && d.points.length >= 2) {
      const pts = (_curEntry && _curEntry.pts ? _curEntry.pts : d.points.map(toPx)).filter(p => p.x != null && p.y != null);
      if (pts.length >= 2) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width || 2;
        if (style === 'dashed') ctx.setLineDash([6, 4]);
        else if (style === 'dotted') ctx.setLineDash([2, 3]);
        else ctx.setLineDash([]);

        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let k = 1; k < pts.length; k++) {
          ctx.lineTo(pts[k].x, pts[k].y);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        // Vertex dots on swing points before final arrowhead
        ctx.fillStyle = color;
        for (let k = 0; k < pts.length - 1; k++) {
          ctx.beginPath();
          ctx.arc(pts[k].x, pts[k].y, 3, 0, Math.PI * 2);
          ctx.fill();
        }

        // Directional arrowhead on final segment
        const last = pts[pts.length - 1];
        const prev = pts[pts.length - 2];
        const angle = Math.atan2(last.y - prev.y, last.x - prev.x);
        const arrowLen = 12;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(last.x, last.y);
        ctx.lineTo(last.x - arrowLen * Math.cos(angle - Math.PI / 6), last.y - arrowLen * Math.sin(angle - Math.PI / 6));
        ctx.lineTo(last.x - arrowLen * Math.cos(angle + Math.PI / 6), last.y - arrowLen * Math.sin(angle + Math.PI / 6));
        ctx.closePath();
        ctx.fill();

        // Exact % move pills at each vertex relative to previous vertex (M.Radar VCP Path feature)
        if (d.showPercent !== false) {
          const rawPts = d.points;
          const pctFilter = d.pctFilter || 'all'; // 'all' | 'drops'
          const showBars = d.showBars === true;
          let prevDropAbs = null;

          ctx.font = 'bold 10px -apple-system,BlinkMacSystemFont,sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';

          const usableCount = Math.min(pts.length, rawPts.length);
          for (let k = 1; k < usableCount; k++) {
            const pPrev = rawPts[k - 1];
            const pCur = rawPts[k];
            const pxPrev = pts[k - 1];
            const pxCur = pts[k];
            if (!pPrev || !pCur || pPrev.price == null || pCur.price == null || !isFinite(pPrev.price) || !isFinite(pCur.price) || pPrev.price === 0) continue;
            if (d === _activeDrawing && k === usableCount - 1 && Math.hypot(pxCur.x - pxPrev.x, pxCur.y - pxPrev.y) < 6) continue;

            const pct = ((Number(pCur.price) - Number(pPrev.price)) / Number(pPrev.price)) * 100;
            const isDrop = pct < 0;
            let isTighter = false;
            if (isDrop) {
              const absDrop = Math.abs(pct);
              if (prevDropAbs != null && absDrop < prevDropAbs) isTighter = true;
              prevDropAbs = absDrop;
            }
            if (pctFilter === 'drops' && !isDrop) continue;

            const sign = pct > 0 ? '+' : '';
            let label = `${sign}${pct.toFixed(1)}%`;
            if (isTighter) label += ' ✓';
            if (showBars) {
              const lCur = resolvePointLogical(pCur);
              const lPrev = resolvePointLogical(pPrev);
              if (lCur != null && lPrev != null && isFinite(lCur) && isFinite(lPrev)) {
                const bars = Math.abs(Math.round(lCur) - Math.round(lPrev));
                label += ` · ${bars}b`;
              }
            }

            const posMode = d.labelPosMode || ((d.autoSwapLabel === false && d.labelSide === 'below') ? 'below' : 'auto');
            const yOffset = (posMode === 'below')
              ? 18
              : (posMode === 'above')
                ? -18
                : ((pct >= 0) ? -18 : 18);
            drawPercentStatPill(
              ctx,
              pxCur.x,
              pxCur.y + yOffset,
              label,
              pct,
              chartPlotW,
              H,
              isTighter ? 'rgba(45, 212, 191, 0.78)' : null
            );
          }
        }

        if (isSelected) {
          for (let k = 0; k < pts.length; k++) {
            drawAnchorHandle(ctx, pts[k].x, pts[k].y);
          }
        }
      }
      ctx.restore();
      continue;
    }

    // Comment Callout Speech Bubble
    if (d.type === 'comment') {
      const pt1 = toPx(d.p1);
      const pt2 = d.p2 ? toPx(d.p2) : { x: pt1.x + 45, y: pt1.y - 40 };
      if (pt1.x != null && pt1.y != null && pt2.x != null && pt2.y != null) {
        const txt = d.text || 'Comment';
        ctx.font = 'bold 11px -apple-system,BlinkMacSystemFont,sans-serif';
        const tw = ctx.measureText(txt).width;
        const bw = Math.max(65, tw + 20);
        const bh = 26;
        const bx = pt2.x - bw / 2;
        const by = pt2.y - bh / 2;

        // Pointer line connecting pin to bubble
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(pt1.x, pt1.y);
        ctx.lineTo(pt2.x, pt2.y);
        ctx.stroke();

        // Pin dot on candle
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(pt1.x, pt1.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Speech bubble box
        ctx.fillStyle = '#1e222d';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 5);
        else ctx.rect(bx, by, bw, bh);
        ctx.fill();

        ctx.strokeStyle = isSelected ? '#ffffff' : color;
        ctx.lineWidth = isSelected ? 1.8 : 1.2;
        ctx.stroke();

        ctx.fillStyle = '#f0f3fa';
        ctx.textAlign = 'center';
        ctx.fillText(txt, bx + bw / 2, by + 17);
        ctx.textAlign = 'left';

        if (isSelected) {
          drawAnchorHandle(ctx, pt1.x, pt1.y);
          drawAnchorHandle(ctx, pt2.x, pt2.y);
        }
      }
      ctx.restore();
      continue;
    }

/** Render a compact % / bars pill clamped cleanly inside chartPlotW x H. */
function drawPercentStatPill(ctx, centerX, centerY, label, pctVal, chartPlotW, H, customBorder) {
  if (!label) return;
  ctx.save();
  ctx.font = 'bold 10px -apple-system,BlinkMacSystemFont,sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const tw = ctx.measureText(label).width;
  const bw = tw + 12;
  const bh = 18;
  const bx = Math.round(Math.max(4, Math.min(chartPlotW - bw - 4, centerX - bw / 2))) + 0.5;
  const by = Math.round(Math.max(4, Math.min(H - bh - 4, centerY - bh / 2))) + 0.5;

  const isDrop = pctVal != null && pctVal < 0;
  const isUp = pctVal != null && pctVal > 0;
  ctx.fillStyle = isDrop ? 'rgba(28, 16, 22, 0.92)' : (isUp ? 'rgba(11, 28, 24, 0.92)' : 'rgba(19, 23, 34, 0.92)');
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 4);
  else ctx.rect(bx, by, bw, bh);
  ctx.fill();

  ctx.strokeStyle = customBorder || (isDrop
    ? 'rgba(248, 113, 113, 0.70)'
    : (isUp ? 'rgba(52, 211, 153, 0.72)' : 'rgba(148, 163, 184, 0.5)'));
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = isDrop ? '#f87171' : (isUp ? '#34d399' : '#cbd5e1');
  ctx.fillText(label, bx + bw / 2, by + bh / 2 + 0.5);
  ctx.restore();
}

function applyCrispLineStyle(ctx, style, wNum) {
  const w = Number(wNum || 1);
  if (style === 'dashed') {
    ctx.lineCap = 'butt';
    ctx.setLineDash([7, 4]);
  } else if (style === 'dotted') {
    ctx.lineCap = 'round';
    ctx.setLineDash([Math.max(1.5, w * 0.8), Math.max(3.5, w * 2.2)]);
  } else {
    ctx.lineCap = 'butt';
    ctx.setLineDash([]);
  }
}

function getCrispHorzY(y, wNum) {
  const w = Number(wNum || 1);
  const iw = Math.round(w);
  const isEvenPx = Math.abs(w - iw) < 0.2 && (iw % 2 === 0);
  return Math.round(y) + (isEvenPx ? 0 : 0.5);
}

/** Return high-contrast text color (#131722 or #ffffff) for a hex background pill. */
function getPriceTagContrastText(hexColor) {
  const m = String(hexColor || '').trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return '#ffffff';
  let h = m[1];
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.62 ? '#131722' : '#ffffff';
}

/** Draw a filled price pill aligned on the right-hand Price Scale column. */
function drawPriceScaleTag(ctx, chartPlotW, scaleW, plotH, yCoord, priceVal, bgColor) {
  if (yCoord == null || !isFinite(yCoord) || priceVal == null || !isFinite(priceVal)) return;
  if (yCoord < 0 || yCoord > plotH) return;
  const txt = Number(priceVal).toFixed(2);
  const bh = 19;
  const by = Math.round(Math.max(0, Math.min(plotH - bh, yCoord - bh / 2)));
  ctx.fillStyle = bgColor || '#38bdf8';
  ctx.fillRect(chartPlotW, by, scaleW, bh);
  let fontSize = 10;
  ctx.font = `bold ${fontSize}px -apple-system,BlinkMacSystemFont,sans-serif`;
  if (ctx.measureText(txt).width > scaleW - 6) {
    fontSize = 9;
    ctx.font = `bold ${fontSize}px -apple-system,BlinkMacSystemFont,sans-serif`;
  }
  ctx.fillStyle = getPriceTagContrastText(bgColor);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(txt, chartPlotW + scaleW / 2, by + bh / 2 + 0.5);
}

    // 1. Horizontal Ray (ray_h)
    if (d.type === 'ray_h') {
      const pt = toPx(d.p1);
      const x = pt.x;
      const y = pt.y;
      if (y >= 0 && y <= H) {
        const wNum = Number(width || 1.5);
        const snapY = getCrispHorzY(y, wNum);
        const snapX = Math.round(x);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = color;
        ctx.lineWidth = wNum;
        applyCrispLineStyle(ctx, style, wNum);

        if (snapX < chartPlotW) {
          ctx.beginPath();
          ctx.moveTo(snapX, snapY);
          ctx.lineTo(chartPlotW, snapY);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.lineCap = 'butt';

        // Origin anchor dot
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(snapX, snapY, 4, 0, Math.PI * 2);
        ctx.fill();

        if (isSelected) {
          drawAnchorHandle(ctx, snapX, snapY);
        }
      }
      ctx.restore();
      continue;
    }

    // 2. Price Note (TradingView style: live price pill + leader line + note text along line)
    if (d.type === 'pricenote') {
      const pt1 = toPx(d.p1);
      const pt2 = d.p2 ? toPx(d.p2) : { x: pt1.x - 55, y: pt1.y - 45 };
      if (pt1.x != null && pt1.y != null && pt2.x != null && pt2.y != null) {
        const lineClr = d.color || '#089981';
        const lblBg = d.labelBg || '#065f5b';
        const lblBdr = d.labelBorder || lineClr;
        const lblTxtClr = d.labelTextColor || '#ffffff';
        const lblFs = Number(d.labelFontSize || 12);
        const lblWeight = d.labelBold !== false ? '700' : '400';
        const lblStyle = d.labelItalic ? 'italic ' : '';

        const pVal = d.p1 && d.p1.price != null ? Number(d.p1.price) : 0;
        const lblTxt = pVal.toLocaleString('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 2 });

        ctx.font = `${lblStyle}${lblWeight} ${lblFs}px -apple-system,BlinkMacSystemFont,sans-serif`;
        const tw = ctx.measureText(lblTxt).width;
        const bw = Math.max(46, tw + 18);
        const bh = Math.max(22, lblFs + 12);
        const bx = pt2.x - bw / 2;
        const by = pt2.y - bh / 2;

        // Leader line connecting candle pin (pt1) to label pill (pt2)
        ctx.strokeStyle = lineClr;
        ctx.lineWidth = width;
        if (style === 'dashed') ctx.setLineDash([5, 3]);
        else if (style === 'dotted') ctx.setLineDash([2, 2]);
        else ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(pt1.x, pt1.y);
        ctx.lineTo(pt2.x, pt2.y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Candle pin anchor dot
        ctx.fillStyle = lineClr;
        ctx.beginPath();
        ctx.arc(pt1.x, pt1.y, 3.5, 0, Math.PI * 2);
        ctx.fill();

        // Optional Note Text along the line (e.g. "61")
        const noteStr = (d.noteText != null ? String(d.noteText) : (d.text && !d.text.startsWith('₹') ? String(d.text) : '')).trim();
        if (noteStr) {
          const dx = pt2.x - pt1.x;
          const dy = pt2.y - pt1.y;
          let ang = Math.atan2(dy, dx);
          if (ang > Math.PI / 2) ang -= Math.PI;
          if (ang < -Math.PI / 2) ang += Math.PI;

          const alignH = d.textAlignH || 'Center';
          const alignV = d.textAlignV || 'Top';
          const tPos = alignH === 'Left' ? 0.3 : (alignH === 'Right' ? 0.7 : 0.5);
          const lx = pt1.x + dx * tPos;
          const ly = pt1.y + dy * tPos;
          const tFs = Number(d.textSize || 11);
          const tWt = d.textBold !== false ? '700' : '400';
          const tIt = d.textItalic ? 'italic ' : '';
          const vOff = alignV === 'Top' ? -(tFs * 0.75) : (alignV === 'Bottom' ? (tFs * 0.95) : 0);

          ctx.save();
          ctx.translate(lx, ly);
          ctx.rotate(ang);
          ctx.font = `${tIt}${tWt} ${tFs}px -apple-system,BlinkMacSystemFont,sans-serif`;
          ctx.fillStyle = d.textColor || '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const lines = noteStr.split('\n');
          lines.forEach((ln, idx) => {
            ctx.fillText(ln, 0, vOff + idx * (tFs + 3));
          });
          ctx.restore();
        }

        // Price Label Pill at pt2
        ctx.fillStyle = lblBg;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 5);
        else ctx.rect(bx, by, bw, bh);
        ctx.fill();

        ctx.strokeStyle = isSelected ? '#ffffff' : lblBdr;
        ctx.lineWidth = isSelected ? 1.8 : 1;
        ctx.stroke();

        ctx.font = `${lblStyle}${lblWeight} ${lblFs}px -apple-system,BlinkMacSystemFont,sans-serif`;
        ctx.fillStyle = lblTxtClr;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lblTxt, bx + bw / 2, by + bh / 2 + 0.5);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';

        if (isSelected) {
          drawAnchorHandle(ctx, pt1.x, pt1.y);
          drawAnchorHandle(ctx, pt2.x, pt2.y);
        }
      }
      ctx.restore();
      continue;
    }

    // 3. Text annotation
    if (d.type === 'text') {
      const pt = toPx(d.p1);
      const x = pt.x;
      const y = pt.y;
      if (x != null && y != null && d.text) {
        ctx.font = 'bold 11px -apple-system,BlinkMacSystemFont,sans-serif';
        const tw = ctx.measureText(d.text).width;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x - 4, y - 18, tw + 12, 22, 4);
        else ctx.rect(x - 4, y - 18, tw + 12, 22);
        ctx.fill();
        ctx.strokeStyle = isSelected ? '#ffffff' : color;
        ctx.lineWidth = isSelected ? 2 : 1;
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.fillText(d.text, x + 2, y - 3);

        if (isSelected) {
          drawAnchorHandle(ctx, x, y);
        }
      }
      ctx.restore();
      continue;
    }

    // 4. Two-point drawings: trendline, ray, rect, scale
    const pt1 = toPx(d.p1);
    const pt2 = d.p2 ? toPx(d.p2) : pt1;
    const x1 = pt1.x, y1 = pt1.y, x2 = pt2.x, y2 = pt2.y;
    if (x1 == null || y1 == null || x2 == null || y2 == null) {
      ctx.restore();
      continue;
    }

    ctx.globalAlpha = 1;
    applyCrispLineStyle(ctx, style, width);

    if (d.type === 'trendline') {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(x1, y1, 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x2, y2, 3.5, 0, Math.PI * 2); ctx.fill();

      if (isSelected) {
        drawAnchorHandle(ctx, x1, y1);
        drawAnchorHandle(ctx, x2, y2);
      }

      // % move, angle (deg) & optional bar count badge on mouse hover, while drawing, or permanently via settings
      const showTlStats = (d.alwaysShowStats === true || isHovered || d === _activeDrawing);
      const wantPct = d.showPercent !== false;
      const wantAngle = d.showAngle !== false;
      const wantBars = d.showBars === true;
      if (showTlStats && (wantPct || wantAngle || wantBars) && Math.hypot(x2 - x1, y2 - y1) >= 6) {
        const parts = [];
        let pctVal = null;
        if (wantPct && d.p1 && d.p2 && d.p1.price != null && d.p2.price != null && isFinite(d.p1.price) && isFinite(d.p2.price) && Number(d.p1.price) !== 0) {
          pctVal = ((Number(d.p2.price) - Number(d.p1.price)) / Number(d.p1.price)) * 100;
          parts.push((pctVal > 0 ? '+' : '') + pctVal.toFixed(1) + '%');
        }
        if (wantAngle) {
          const sDx = x2 >= x1 ? (x2 - x1) : (x1 - x2);
          const sDy = x2 >= x1 ? (y1 - y2) : (y2 - y1);
          let deg = Math.round(Math.atan2(sDy, sDx) * (180 / Math.PI));
          if (deg === 0) deg = 0;
          parts.push(deg + '\u00B0');
        }
        if (wantBars && d.p1 && d.p2) {
          const l1 = resolvePointLogical(d.p1);
          const l2 = resolvePointLogical(d.p2);
          if (l1 != null && l2 != null && isFinite(l1) && isFinite(l2)) {
            const bars = Math.abs(Math.round(l2) - Math.round(l1));
            parts.push(bars + 'b');
          }
        }
        if (parts.length) {
          const rightEnd = (x2 >= x1) ? { x: x2, y: y2 } : { x: x1, y: y1 };
          const pillY = rightEnd.y < 28 ? (rightEnd.y + 18) : (rightEnd.y - 18);
          drawPercentStatPill(ctx, rightEnd.x, pillY, parts.join(' · '), pctVal, chartPlotW, H);
        }
      }
    } else if (d.type === 'ray') {
      const rayW = Math.max(1.5, Number(width || 1.5));
      ctx.globalAlpha = 1;
      ctx.strokeStyle = color;
      ctx.lineWidth = rayW;
      applyCrispLineStyle(ctx, style, rayW);
      if (style === 'solid') ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineCap = 'butt';

      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = 11;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();

      ctx.beginPath(); ctx.arc(x1, y1, 3.5, 0, Math.PI * 2); ctx.fill();

      if (isSelected) {
        drawAnchorHandle(ctx, x1, y1);
        drawAnchorHandle(ctx, x2, y2);
      }
    } else if (d.type === 'rect') {
      const rx = Math.min(x1, x2);
      const ry = Math.min(y1, y2);
      const rw = Math.abs(x2 - x1);
      const rh = Math.abs(y2 - y1);
      const fillOp = d.fillOpacity != null ? d.fillOpacity : 0;

      if (fillOp > 0) {
        ctx.fillStyle = typeof hexToRgba === 'function' ? hexToRgba(color, fillOp) : 'rgba(56, 189, 248, 0.12)';
        ctx.fillRect(rx, ry, rw, rh);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.strokeRect(rx, ry, rw, rh);

      if (isSelected) {
        drawAnchorHandle(ctx, rx, ry);
        drawAnchorHandle(ctx, rx + rw, ry);
        drawAnchorHandle(ctx, rx + rw, ry + rh);
        drawAnchorHandle(ctx, rx, ry + rh);
      }
    } else if (d.type === 'scale' || d.type === 'measure') {
      const p1Price = (d.p1 && d.p1.price != null) ? d.p1.price : 0;
      const p2Price = (d.p2 && d.p2.price != null) ? d.p2.price : 0;
      const diffPrice = p2Price - p1Price;
      const pct = p1Price ? ((diffPrice / p1Price) * 100) : 0;
      const isUp = diffPrice >= 0;

      // Color selection: default TradingView green (#089981) for up, red (#f23645) for down
      const clr = (color && color !== '#22c55e' && color !== '#ef4444' && color !== '#089981' && color !== '#f23645')
        ? color
        : (isUp ? '#089981' : '#f23645');
      const width = d.width || 1; // Default 1px
      const style = d.style || 'solid';
      const fillOp = (d.fillOpacity != null) ? d.fillOpacity : 0; // Default 0%
      const showBg = (d.showBackground !== false && fillOp > 0);
      const extend = d.extend || 'none';
      const statsType = d.statsType || (d.showPrice && d.showPercent ? 'both' : (d.showPrice ? 'price' : (d.showPercent !== false ? 'percent' : 'none')));
      const fontSize = d.fontSize || 11;
      const labelColor = d.labelColor || '#868993';
      const showLabelBg = Boolean(d.showLabelBg);

      const yTop = Math.min(y1, y2);
      const yBtm = Math.max(y1, y2);
      const xLeft = Math.min(x1, x2);
      const xRight = Math.max(x1, x2);
      const rw = Math.max(2, xRight - xLeft);
      const rh = Math.max(2, yBtm - yTop);

      let lineLeft = xLeft;
      let lineRight = xRight;
      if (extend === 'left' || extend === 'both') lineLeft = 0;
      if (extend === 'right' || extend === 'both') lineRight = chartPlotW;
      else lineRight = Math.min(xRight, chartPlotW);

      // 1. Shaded Translucent Background Box (Default 5% transparency)
      if (showBg) {
        ctx.fillStyle = typeof hexToRgba === 'function' ? hexToRgba(clr, fillOp) : `rgba(8, 153, 129, ${fillOp})`;
        ctx.fillRect(xLeft, yTop, rw, rh);
      }

      // 2. Top and Bottom Horizontal Lines (TradingView Style)
      ctx.strokeStyle = clr;
      ctx.lineWidth = width;
      if (style === 'dashed') ctx.setLineDash([5, 4]);
      else if (style === 'dotted') ctx.setLineDash([2, 3]);
      else ctx.setLineDash([]);

      // Top Horizontal Line
      ctx.beginPath();
      ctx.moveTo(lineLeft, yTop);
      ctx.lineTo(lineRight, yTop);
      ctx.stroke();

      // Bottom Horizontal Line
      ctx.beginPath();
      ctx.moveTo(lineLeft, yBtm);
      ctx.lineTo(lineRight, yBtm);
      ctx.stroke();

      // NOTE: NO left or right vertical border lines (per TradingView and user requirement)

      // 3. Middle Vertical Line connecting top and bottom
      const midX = (x1 + x2) / 2;
      ctx.beginPath();
      ctx.moveTo(midX, y1);
      ctx.lineTo(midX, y2);
      ctx.stroke();

      // Directional arrowhead at end price level (midX, y2)
      // If y2 > y1 (downward move): points down onto bottom line
      // If y2 < y1 (upward move): points up onto top line
      const arrowLen = 9;
      const arrowW = 4.5;
      const dirY = (y2 >= y1) ? 1 : -1;

      ctx.fillStyle = clr;
      ctx.beginPath();
      ctx.moveTo(midX, y2);
      ctx.lineTo(midX - arrowW, y2 - (dirY * arrowLen));
      ctx.lineTo(midX + arrowW, y2 - (dirY * arrowLen));
      ctx.closePath();
      ctx.fill();

      // 4. Stats Text Label (TradingView Style, placed below bottom or above top line)
      if (statsType !== 'none') {
        const sign = isUp ? '+' : '';
        let statsStr = '';
        if (statsType === 'percent') {
          statsStr = `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`;
        } else if (statsType === 'price') {
          statsStr = `${sign}${diffPrice.toFixed(2)}`;
        } else if (statsType === 'both') {
          statsStr = `${sign}${diffPrice.toFixed(2)} (${pct > 0 ? '+' : ''}${pct.toFixed(2)}%)`;
        }

        if (statsStr) {
          ctx.font = `600 ${fontSize}px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';

          // Placement: below bottom line if downward move; above top line if upward move
          const textY = (y2 >= y1) ? (yBtm + 14) : (yTop - 14);

          if (showLabelBg) {
            const tw = ctx.measureText(statsStr).width;
            const th = fontSize + 4;
            ctx.fillStyle = d.labelBgColor || 'rgba(30, 34, 45, 0.9)';
            const bx = midX - tw / 2 - 4;
            const by = textY - th / 2 - 2;
            if (ctx.roundRect) ctx.roundRect(bx, by, tw + 8, th + 4, 3);
            else ctx.rect(bx, by, tw + 8, th + 4);
            ctx.fill();
          }

          ctx.fillStyle = labelColor;
          ctx.fillText(statsStr, midX, textY);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
        }
      }

      // 5. Two Anchor Handles when selected (TradingView blue circular handles)
      if (isSelected) {
        drawTvAnchor(ctx, x1, y1);
        drawTvAnchor(ctx, x2, y2);
      }
    } else if (d.type === 'fib') {
      const p1Price = (d.p1 && d.p1.price != null) ? d.p1.price : 0;
      const p2Price = (d.p2 && d.p2.price != null) ? d.p2.price : 0;
      const userLevels = (d.levels && d.levels.length) ? d.levels : getDefaultFibLevels();
      const activeLevels = userLevels.filter(l => l.enabled !== false);

      const xLeft = Math.min(x1, x2);
      const xRight = Math.max(x1, x2);
      let lineLeft = xLeft;
      let lineRight = xRight;
      const ext = d.extend || 'right';
      if (ext === 'left' || ext === 'both') lineLeft = 0;
      if (ext === 'right' || ext === 'both') lineRight = chartPlotW;
      else lineRight = Math.min(xRight, chartPlotW);
      lineLeft = Math.max(0, lineLeft);

      // TradingView Retracement Placement:
      // Point 1 is start of swing (Level 1.0), Point 2 is end of swing (Level 0.0)
      // Retracement calculates pullback from Point 2 back toward Point 1
      const isReverse = Boolean(d.reverse);
      const lvlPoints = activeLevels.map(l => {
        const priceLvl = isReverse
          ? (p1Price + l.r * (p2Price - p1Price))
          : (p2Price + l.r * (p1Price - p2Price));
        let yLvl = isReverse
          ? (y1 + l.r * (y2 - y1))
          : (y2 + l.r * (y1 - y2));
        if (series && typeof series.priceToCoordinate === 'function') {
          const cy = series.priceToCoordinate(priceLvl);
          if (cy != null && isFinite(cy)) yLvl = cy;
        }
        return { ...l, price: priceLvl, y: yLvl };
      });

      // Translucent bands between levels
      if (d.showBackground !== false && (d.fillOpacity == null || d.fillOpacity > 0)) {
        const fillOp = d.fillOpacity != null ? d.fillOpacity : 0.08;
        const sortedByY = [...lvlPoints].sort((a, b) => a.y - b.y);
        for (let i = 0; i < sortedByY.length - 1; i++) {
          const topY = sortedByY[i].y;
          const btmY = sortedByY[i + 1].y;
          const bandCol = sortedByY[i + 1].c || color;
          ctx.fillStyle = typeof hexToRgba === 'function' ? hexToRgba(bandCol, fillOp) : `rgba(41, 98, 255, ${fillOp})`;
          ctx.fillRect(lineLeft, topY, lineRight - lineLeft, btmY - topY);
        }
      }

      // Connecting trendline p1 -> p2 (matches TradingView anchor 1 to anchor 2)
      if (d.showTrendline !== false) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width || 1;
        if (style === 'dashed') ctx.setLineDash([4, 4]);
        else if (style === 'dotted') ctx.setLineDash([2, 3]);
        else ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Horizontal lines & labels
      ctx.font = '10px -apple-system,BlinkMacSystemFont,sans-serif';
      lvlPoints.forEach(l => {
        ctx.strokeStyle = l.c;
        ctx.lineWidth = width || 1;
        ctx.beginPath();
        ctx.moveTo(lineLeft, l.y);
        ctx.lineTo(lineRight, l.y);
        ctx.stroke();

        if (d.showLabels !== false) {
          const pTxt = l.price.toFixed(2);
          const showValues = d.showValues !== false;
          const showPercents = Boolean(d.showPercents);
          const showPrices = d.showPrices !== false;

          let parts = [];
          if (showValues && showPercents) {
            parts.push(`${l.r} (${(l.r * 100).toFixed(1)}%)`);
          } else if (showValues) {
            parts.push(`${l.r}`);
          } else if (showPercents) {
            parts.push(`${(l.r * 100).toFixed(1)}%`);
          }

          if (showPrices) {
            parts.push(`(${pTxt})`);
          }

          let lblStr = parts.join(' ');
          if (!lblStr) lblStr = `${l.r}`;

          ctx.fillStyle = l.c;
          const labelPos = d.labelPos || 'left';
          if (labelPos === 'center') {
            ctx.textAlign = 'center';
            ctx.fillText(lblStr, (lineLeft + lineRight) / 2, l.y - 4);
          } else if (labelPos === 'right') {
            ctx.textAlign = 'right';
            ctx.fillText(lblStr, lineRight - 6, l.y - 4);
          } else if (labelPos === 'left_inside') {
            ctx.textAlign = 'left';
            ctx.fillText(lblStr, lineLeft + 6, l.y - 4);
          } else {
            // Default: 'left' (placed on left side OUTSIDE of the drawing)
            if (lineLeft >= 55) {
              ctx.textAlign = 'right';
              ctx.fillText(lblStr, lineLeft - 6, l.y - 4);
            } else {
              ctx.textAlign = 'left';
              ctx.fillText(lblStr, Math.max(4, lineLeft + 6), l.y - 4);
            }
          }
        }
      });
      ctx.textAlign = 'left';

      if (isSelected) {
        drawAnchorHandle(ctx, x1, y1);
        drawAnchorHandle(ctx, x2, y2);
      }
    } else if (d.type === 'fib_ext') {
      const pt3 = d.p3 ? toPx(d.p3) : pt2;
      const x3 = pt3.x, y3 = pt3.y;
      const p1Price = (d.p1 && d.p1.price != null) ? d.p1.price : 0;
      const p2Price = (d.p2 && d.p2.price != null) ? d.p2.price : 0;
      const p3Price = (d.p3 && d.p3.price != null) ? d.p3.price : p2Price;
      const deltaP = p2Price - p1Price;

      const userLevels = (d.levels && d.levels.length) ? d.levels : getDefaultFibExtLevels();
      const activeLevels = userLevels.filter(l => l.enabled !== false);

      let lineLeft = x3;
      let lineRight = x3 + 120;
      const ext = d.extend || 'right';
      if (ext === 'left' || ext === 'both') lineLeft = 0;
      if (ext === 'right' || ext === 'both') lineRight = chartPlotW;
      else lineRight = Math.min(x3 + 120, chartPlotW);
      lineLeft = Math.max(0, lineLeft);

      const lvlPoints = activeLevels.map(l => {
        const priceLvl = p3Price + l.r * deltaP;
        let yLvl = y3;
        if (series && typeof series.priceToCoordinate === 'function') {
          const cy = series.priceToCoordinate(priceLvl);
          if (cy != null && isFinite(cy)) yLvl = cy;
        } else {
          yLvl = y3 - l.r * (y1 - y2);
        }
        return { ...l, price: priceLvl, y: yLvl };
      });

      // Translucent bands
      if (d.showBackground !== false && (d.fillOpacity == null || d.fillOpacity > 0)) {
        const fillOp = d.fillOpacity != null ? d.fillOpacity : 0.08;
        const sortedByY = [...lvlPoints].sort((a, b) => a.y - b.y);
        for (let i = 0; i < sortedByY.length - 1; i++) {
          const topY = sortedByY[i].y;
          const btmY = sortedByY[i + 1].y;
          const bandCol = sortedByY[i + 1].c || color;
          ctx.fillStyle = typeof hexToRgba === 'function' ? hexToRgba(bandCol, fillOp) : `rgba(41, 98, 255, ${fillOp})`;
          ctx.fillRect(lineLeft, topY, lineRight - lineLeft, btmY - topY);
        }
      }

      // Connecting dashed trendlines p1 -> p2 and p2 -> p3
      if (d.showTrendline !== false) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width || 1;
        if (style === 'dashed') ctx.setLineDash([4, 4]);
        else if (style === 'dotted') ctx.setLineDash([2, 3]);
        else ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.lineTo(x3, y3);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Horizontal lines & labels
      ctx.font = '10px -apple-system,BlinkMacSystemFont,sans-serif';
      lvlPoints.forEach(l => {
        ctx.strokeStyle = l.c;
        ctx.lineWidth = width || 1;
        ctx.beginPath();
        ctx.moveTo(lineLeft, l.y);
        ctx.lineTo(lineRight, l.y);
        ctx.stroke();

        if (d.showLabels !== false) {
          const pTxt = l.price.toFixed(2);
          const showValues = d.showValues !== false;
          const showPercents = Boolean(d.showPercents);
          const showPrices = d.showPrices !== false;

          let parts = [];
          if (showValues && showPercents) {
            parts.push(`${l.r} (${(l.r * 100).toFixed(1)}%)`);
          } else if (showValues) {
            parts.push(`${l.r}`);
          } else if (showPercents) {
            parts.push(`${(l.r * 100).toFixed(1)}%`);
          }

          if (showPrices) {
            parts.push(`(${pTxt})`);
          }

          let lblStr = parts.join(' ');
          if (!lblStr) lblStr = `${l.r}`;

          ctx.fillStyle = l.c;
          const labelPos = d.labelPos || 'left';
          if (labelPos === 'center') {
            ctx.textAlign = 'center';
            ctx.fillText(lblStr, (lineLeft + lineRight) / 2, l.y - 4);
          } else if (labelPos === 'right') {
            ctx.textAlign = 'right';
            ctx.fillText(lblStr, lineRight - 6, l.y - 4);
          } else if (labelPos === 'left_inside') {
            ctx.textAlign = 'left';
            ctx.fillText(lblStr, lineLeft + 6, l.y - 4);
          } else {
            // Default: 'left' (placed on left side OUTSIDE of the drawing)
            if (lineLeft >= 55) {
              ctx.textAlign = 'right';
              ctx.fillText(lblStr, lineLeft - 6, l.y - 4);
            } else {
              ctx.textAlign = 'left';
              ctx.fillText(lblStr, Math.max(4, lineLeft + 6), l.y - 4);
            }
          }
        }
      });
      ctx.textAlign = 'left';

      if (isSelected) {
        drawAnchorHandle(ctx, x1, y1);
        drawAnchorHandle(ctx, x2, y2);
        drawAnchorHandle(ctx, x3, y3);
      }
    } else if (d.type === 'curve') {
      const pt3 = d.p3 ? toPx(d.p3) : { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
      const x3 = pt3.x, y3 = pt3.y;
      const cpX = 2 * x3 - 0.5 * x1 - 0.5 * x2;
      const cpY = 2 * y3 - 0.5 * y1 - 0.5 * y2;

      ctx.strokeStyle = color;
      ctx.lineWidth = width || 1;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(cpX, cpY, x2, y2);
      ctx.stroke();

      if (isSelected) {
        drawAnchorHandle(ctx, x1, y1);
        drawAnchorHandle(ctx, x2, y2);
        drawAnchorHandle(ctx, x3, y3);
      }
    }
    ctx.restore();
  }
    ctx.restore(); // Restore chartPlotW clipping

    // Render Horizontal Ray & selected Price Range values strictly on THIS tile's right-hand Price Scale
    _curEntry = null;
    const scaleW = Math.max(48, Math.min(84, W - chartPlotW));
    let plotH = H;
    if (timeScale && typeof timeScale.height === 'function') {
      const tsh = timeScale.height();
      if (tsh > 10 && tsh < H) plotH = H - tsh;
    }

    ctx.save();
    for (let pass = 0; pass < 2; pass++) {
      for (let idx = 0; idx < drawings.length; idx++) {
        const d = drawings[idx];
        if (!d || d.type !== 'ray_h' || !d.p1 || d.p1.price == null) continue;
        if (typeof window.isReplayFutureDrawing === 'function' && window.isReplayFutureDrawing(d)) continue;
        const isSel = interactive && (idx === _selectedDrawingIndex);
        if ((pass === 0 && isSel) || (pass === 1 && !isSel)) continue;
        const pt = pointToPixels(d.p1, timeScale, series);
        if (pt && pt.y != null) {
          drawPriceScaleTag(ctx, chartPlotW, scaleW, plotH, getCrispHorzY(pt.y, d.width || 1), d.p1.price, d.color || '#38bdf8');
        }
      }
    }

    if (interactive && _selectedDrawingIndex != null && drawings[_selectedDrawingIndex]) {
      const selD = drawings[_selectedDrawingIndex];
      if ((selD.type === 'scale' || selD.type === 'measure') && selD.p1 && selD.p2) {
        const selPx = _drawPxCache.get(selD);
        const pt1 = (selPx && selPx.frameKey === frameKey && selPx.pt1) ? selPx.pt1 : toPx(selD.p1);
        const pt2 = (selPx && selPx.frameKey === frameKey && selPx.pt2) ? selPx.pt2 : toPx(selD.p2);
        const p1Val = selD.p1.price;
        const p2Val = selD.p2.price;
        const isUp = (p2Val != null && p1Val != null) ? (p2Val >= p1Val) : true;
        const clr = (selD.color && selD.color !== '#22c55e' && selD.color !== '#ef4444' && selD.color !== '#089981' && selD.color !== '#f23645')
          ? selD.color
          : (isUp ? '#089981' : '#f23645');
        drawPriceScaleTag(ctx, chartPlotW, scaleW, plotH, pt1.y, p1Val, clr);
        drawPriceScaleTag(ctx, chartPlotW, scaleW, plotH, pt2.y, p2Val, clr);
      }
    }
    ctx.restore();
    ctx.restore(); // Restore tile clip + translate
  }
}
window.redrawChartDrawings = redrawChartDrawings;

// ── UNIVERSAL DRAWING TEMPLATES ENGINE (ALL DRAWING TOOLS) ──
const TV_ALL_TEMPLATES_KEY = 'tv_drawing_templates_v1';
const TV_ALL_DEFAULTS_KEY = 'tv_drawing_defaults_v1';
const TV_PN_TEMPLATES_KEY = 'tv_pricenote_templates_v1';
const TV_PN_DEFAULT_KEY = 'tv_pricenote_default_v1';

function normDrawingTplType(t) {
  return (t === 'measure') ? 'scale' : (t || 'trendline');
}

const TV_TEMPLATE_STYLE_KEYS = [
  'color', 'width', 'style', 'fillOpacity', 'showBackground', 'extend',
  'statsType', 'fontSize', 'labelColor', 'showLabelBg', 'labelBgColor',
  'showPrice', 'showPercent', 'showAngle', 'alwaysShowStats', 'pctFilter', 'labelPosMode', 'autoSnap', 'showBars', 'showDate', 'showBorders', 'badgePos',
  'showTrendline', 'showLabels', 'labelPos', 'levelsFormat', 'showValues', 'showPercents', 'showPrices', 'reverse', 'levels',
  'labelBg', 'labelBorder', 'labelTextColor', 'labelFontSize', 'labelBold', 'labelItalic',
  'textColor', 'textSize', 'textBold', 'textItalic', 'textAlignV', 'textAlignH'
];

function extractDrawingTemplateStyle(d) {
  if (!d) return {};
  if (d.type === 'pricenote') return extractPriceNoteStyle(d);
  const out = {};
  TV_TEMPLATE_STYLE_KEYS.forEach(k => {
    if (d[k] !== undefined) {
      out[k] = (k === 'levels' && Array.isArray(d[k])) ? JSON.parse(JSON.stringify(d[k])) : d[k];
    }
  });
  return out;
}

function getAllToolTemplatesMap() {
  try {
    const raw = localStorage.getItem(TV_ALL_TEMPLATES_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function getToolSavedTemplates(toolType) {
  const norm = normDrawingTplType(toolType);
  if (norm === 'pricenote') return getSavedPriceNoteTemplates();
  const all = getAllToolTemplatesMap();
  const map = all[norm];
  return (map && typeof map === 'object' && !Array.isArray(map)) ? map : {};
}

function saveToolTemplatesMap(toolType, map) {
  const norm = normDrawingTplType(toolType);
  if (norm === 'pricenote') {
    savePriceNoteTemplatesMap(map);
    return;
  }
  const all = getAllToolTemplatesMap();
  all[norm] = map;
  try { localStorage.setItem(TV_ALL_TEMPLATES_KEY, JSON.stringify(all)); } catch (_) {}
}

function getToolDefaultTemplate(toolType) {
  const norm = normDrawingTplType(toolType);
  if (norm === 'pricenote') return getPriceNoteDefaultStyle();
  try {
    const raw = localStorage.getItem(TV_ALL_DEFAULTS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    if (parsed && parsed[norm]) return parsed[norm];
  } catch (_) {}
  return null;
}

function saveToolDefaultTemplate(toolType, tpl) {
  const norm = normDrawingTplType(toolType);
  if (norm === 'pricenote') {
    try { localStorage.setItem(TV_PN_DEFAULT_KEY, JSON.stringify(extractPriceNoteStyle(tpl))); } catch (_) {}
    return;
  }
  try {
    const raw = localStorage.getItem(TV_ALL_DEFAULTS_KEY);
    const all = (raw ? JSON.parse(raw) : {}) || {};
    all[norm] = extractDrawingTemplateStyle(tpl);
    localStorage.setItem(TV_ALL_DEFAULTS_KEY, JSON.stringify(all));
  } catch (_) {}
}

function applyDrawingTemplateStyle(target, tpl) {
  if (!target || !tpl) return target;
  if (target.type === 'pricenote') {
    applyPriceNoteTemplateObj(target, tpl);
    return target;
  }
  const cloned = {};
  TV_TEMPLATE_STYLE_KEYS.forEach(k => {
    if (tpl[k] !== undefined) {
      cloned[k] = (k === 'levels' && Array.isArray(tpl[k])) ? JSON.parse(JSON.stringify(tpl[k])) : tpl[k];
    }
  });
  Object.assign(target, cloned);
  return target;
}

function applyDefaultDrawingTemplate(baseObj) {
  if (!baseObj || !baseObj.type) return baseObj;
  const def = getToolDefaultTemplate(baseObj.type);
  if (def) applyDrawingTemplateStyle(baseObj, def);
  return baseObj;
}

const TV_PN_FACTORY_DEFAULT = {
  color: '#089981',
  labelBg: '#065f5b',
  labelBorder: '#089981',
  labelTextColor: '#ffffff',
  labelFontSize: 12,
  labelBold: true,
  labelItalic: false,
  textColor: '#ffffff',
  textSize: 11,
  textBold: true,
  textItalic: false,
  textAlignV: 'Top',
  textAlignH: 'Center',
  width: 1,
  style: 'solid'
};

function extractPriceNoteStyle(src) {
  return {
    color: src.color || TV_PN_FACTORY_DEFAULT.color,
    labelBg: src.labelBg || TV_PN_FACTORY_DEFAULT.labelBg,
    labelBorder: src.labelBorder || src.color || TV_PN_FACTORY_DEFAULT.labelBorder,
    labelTextColor: src.labelTextColor || TV_PN_FACTORY_DEFAULT.labelTextColor,
    labelFontSize: Number(src.labelFontSize || TV_PN_FACTORY_DEFAULT.labelFontSize),
    labelBold: src.labelBold !== false,
    labelItalic: Boolean(src.labelItalic),
    textColor: src.textColor || TV_PN_FACTORY_DEFAULT.textColor,
    textSize: Number(src.textSize || TV_PN_FACTORY_DEFAULT.textSize),
    textBold: src.textBold !== false,
    textItalic: Boolean(src.textItalic),
    textAlignV: src.textAlignV || TV_PN_FACTORY_DEFAULT.textAlignV,
    textAlignH: src.textAlignH || TV_PN_FACTORY_DEFAULT.textAlignH,
    width: Number(src.width || TV_PN_FACTORY_DEFAULT.width),
    style: src.style || TV_PN_FACTORY_DEFAULT.style
  };
}

function getPriceNoteDefaultStyle() {
  try {
    const raw = localStorage.getItem(TV_PN_DEFAULT_KEY);
    if (raw) return { ...TV_PN_FACTORY_DEFAULT, ...JSON.parse(raw) };
  } catch (_) {}
  return { ...TV_PN_FACTORY_DEFAULT };
}

function getSavedPriceNoteTemplates() {
  try {
    const raw = localStorage.getItem(TV_PN_TEMPLATES_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function savePriceNoteTemplatesMap(map) {
  try { localStorage.setItem(TV_PN_TEMPLATES_KEY, JSON.stringify(map)); } catch (_) {}
}

function applyPriceNoteTemplateObj(target, tpl) {
  if (!target || !tpl) return;
  const clean = extractPriceNoteStyle(tpl);
  Object.assign(target, clean);
}

// ── FLOATING CUSTOMIZATION TOOLBAR LOGIC ──
const TV_DRAW_PALETTE = [
  '#ffffff', '#d1d4dc', '#94a3b8', '#64748b', '#ef4444', '#f23645', '#f97316', '#f59e0b',
  '#eab308', '#facc15', '#84cc16', '#22c55e', '#10b981', '#089981', '#14b8a6', '#2dd4bf',
  '#06b6d4', '#38bdf8', '#0ea5e9', '#3b82f6', '#2962ff', '#6366f1', '#8b5cf6', '#a855f7',
  '#d946ef', '#ec4899', '#f43f5e', '#fb7185', '#065f5b', '#14532d', '#1e3a8a', '#7c2d12'
];
const TV_PN_PALETTE = TV_DRAW_PALETTE;

function closeAllFloatPopups() {
  document.querySelectorAll('.tv-pn-float-popup').forEach(el => { el.style.display = 'none'; });
  const cMenu = document.getElementById('tv-float-color-menu');
  if (cMenu) cMenu.style.display = 'none';
}

function renderPriceNoteFloatingToolbar(bar, d) {
  const lineClr = d.color || '#089981';
  const bgClr = d.labelBg || '#065f5b';
  const txtClr = d.textColor || d.labelTextColor || '#ffffff';
  const isLocked = Boolean(d.locked);

  const buildColorMenu = (fieldKey, activeClr, targetLabel) => {
    const swatches = TV_PN_PALETTE.map(c =>
      '<div class="tv-color-swatch ' + (c.toLowerCase() === activeClr.toLowerCase() ? 'active' : '') +
      '" style="background:' + c + ';" onclick="setPriceNoteQuickColor(\'' + fieldKey + '\',\'' + c + '\',event)"></div>'
    ).join('');
    const textTargetHtml = fieldKey === 'text'
      ? '<div style="grid-column:1/-1;display:flex;gap:4px;margin-bottom:4px;">' +
        '<button type="button" data-pn-txttarget="both" onclick="setPriceNoteTextColorTarget(\'both\',event)" style="flex:1;padding:2px 4px;font-size:10px;border-radius:4px;border:1px solid #363c4e;background:' + ((window._pnTextColorTarget || 'both') === 'both' ? '#2962ff' : '#131722') + ';color:#f0f3fa;cursor:pointer;">Both</button>' +
        '<button type="button" data-pn-txttarget="note" onclick="setPriceNoteTextColorTarget(\'note\',event)" style="flex:1;padding:2px 4px;font-size:10px;border-radius:4px;border:1px solid #363c4e;background:' + (window._pnTextColorTarget === 'note' ? '#2962ff' : '#131722') + ';color:#f0f3fa;cursor:pointer;">Note</button>' +
        '<button type="button" data-pn-txttarget="label" onclick="setPriceNoteTextColorTarget(\'label\',event)" style="flex:1;padding:2px 4px;font-size:10px;border-radius:4px;border:1px solid #363c4e;background:' + (window._pnTextColorTarget === 'label' ? '#2962ff' : '#131722') + ';color:#f0f3fa;cursor:pointer;">Label</button>' +
        '</div>'
      : '';
    return '<div id="tv-pn-pop-' + fieldKey + '" class="tv-pn-float-popup tv-float-color-picker" style="display:none;min-width:176px;" onclick="event.stopPropagation()">' +
      '<div style="grid-column:1/-1;font-size:10px;color:#868993;margin-bottom:2px;">' + targetLabel + '</div>' +
      textTargetHtml +
      swatches +
      '<div style="grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:4px;padding-top:5px;border-top:1px solid #2a2e39;">' +
      '<span style="font-size:10px;color:#94a3b8;font-family:var(--mono,monospace);">' + activeClr.toUpperCase() + '</span>' +
      '<label style="display:inline-flex;align-items:center;gap:5px;font-size:10px;color:#d1d4dc;cursor:pointer;">Custom' +
      '<input type="color" value="' + activeClr + '" oninput="setPriceNoteQuickColor(\'' + fieldKey + '\',this.value,event,true)" onchange="setPriceNoteQuickColor(\'' + fieldKey + '\',this.value,event)" style="width:26px;height:20px;padding:0;border:1px solid #363c4e;border-radius:4px;background:#131722;cursor:pointer;">' +
      '</label></div></div>';
  };

  const tpls = getSavedPriceNoteTemplates();
  const tplNames = Object.keys(tpls);
  const tplRowsHtml = tplNames.length
    ? '<div style="height:1px;background:#2a2e39;margin:4px 0;"></div>' +
      tplNames.map(name => {
        const safeAttr = name.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;');
        return '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:4px 8px;border-radius:4px;cursor:pointer;" onmouseover="this.style.background=\'#2a2e39\'" onmouseout="this.style.background=\'transparent\'">' +
          '<span onclick="applySavedPriceNoteTemplate(decodeURIComponent(\'' + encodeURIComponent(name) + '\'),event)" style="flex:1;font-size:12px;color:#d1d4dc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + safeAttr + '</span>' +
          '<span onclick="deleteSavedPriceNoteTemplate(decodeURIComponent(\'' + encodeURIComponent(name) + '\'),event)" title="Delete template" style="color:#868993;font-size:13px;padding:0 3px;cursor:pointer;" onmouseover="this.style.color=\'#ef4444\'" onmouseout="this.style.color=\'#868993\'">×</span>' +
          '</div>';
      }).join('')
    : '';

  bar.innerHTML =
    // Drag grip
    '<div class="tv-float-handle" title="Drag toolbar" onmousedown="startDragFloatingToolbar(event)" style="padding:0 4px;">' +
    '<svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor"><circle cx="2.5" cy="2.5" r="1.1"/><circle cx="7.5" cy="2.5" r="1.1"/><circle cx="2.5" cy="7" r="1.1"/><circle cx="7.5" cy="7" r="1.1"/><circle cx="2.5" cy="11.5" r="1.1"/><circle cx="7.5" cy="11.5" r="1.1"/></svg>' +
    '</div>' +
    // Templates button
    '<div style="position:relative;">' +
    '<button class="tv-float-btn" onclick="togglePnFloatPopup(\'tv-pn-pop-tpl\',event)" title="Templates">' +
    '<svg width="15" height="15" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.35"><rect x="2.5" y="2.5" width="5" height="5" rx="1"/><rect x="10.5" y="2.5" width="5" height="5" rx="1"/><rect x="2.5" y="10.5" width="5" height="5" rx="1"/><path d="M13 10.5v5M10.5 13h5" stroke-linecap="round"/></svg>' +
    '</button>' +
    '<div id="tv-pn-pop-tpl" class="tv-pn-float-popup" style="display:none;position:absolute;top:100%;left:0;margin-top:6px;min-width:190px;background:#1e222d;border:1px solid #363c4e;border-radius:6px;padding:5px;box-shadow:0 10px 28px rgba(0,0,0,0.65);z-index:60;" onclick="event.stopPropagation()">' +
    '<div onclick="saveCurrentPriceNoteTemplateAs(event)" style="padding:6px 8px;font-size:12px;color:#d1d4dc;border-radius:4px;cursor:pointer;" onmouseover="this.style.background=\'#2a2e39\'" onmouseout="this.style.background=\'transparent\'">Save As...</div>' +
    '<div onclick="saveCurrentPriceNoteAsDefault(event)" style="padding:6px 8px;font-size:12px;color:#d1d4dc;border-radius:4px;cursor:pointer;" onmouseover="this.style.background=\'#2a2e39\'" onmouseout="this.style.background=\'transparent\'">Save as Default</div>' +
    '<div onclick="applyDefaultPriceNoteTemplate(event)" style="padding:6px 8px;font-size:12px;color:#d1d4dc;border-radius:4px;cursor:pointer;" onmouseover="this.style.background=\'#2a2e39\'" onmouseout="this.style.background=\'transparent\'">Apply Default</div>' +
    tplRowsHtml +
    '</div>' +
    '</div>' +
    // Line color (pencil + underline bar)
    '<div style="position:relative;">' +
    '<button class="tv-float-btn" onclick="togglePnFloatPopup(\'tv-pn-pop-line\',event)" title="Line color" style="flex-direction:column;gap:1px;padding:2px 6px;height:26px;">' +
    '<svg width="13" height="13" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M11.8 3.2l3 3-8.6 8.6H3.2v-3l8.6-8.6z"/><path d="M10.2 4.8l3 3"/></svg>' +
    '<span style="width:14px;height:3px;border-radius:2px;background:' + lineClr + ';"></span>' +
    '</button>' +
    buildColorMenu('line', lineClr, 'Line color') +
    '</div>' +
    // Background color (bucket + underline bar)
    '<div style="position:relative;">' +
    '<button class="tv-float-btn" onclick="togglePnFloatPopup(\'tv-pn-pop-bg\',event)" title="Label background color" style="flex-direction:column;gap:1px;padding:2px 6px;height:26px;">' +
    '<svg width="13" height="13" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.35"><path d="M6 3.5l6.5 6.5-4.8 4.8a1.5 1.5 0 0 1-2.1 0L2.7 11.9a1.5 1.5 0 0 1 0-2.1L6 3.5z"/><path d="M4.5 2l3.5 3.5"/><path d="M14.5 12.2s1.5 1.7 1.5 2.6a1.5 1.5 0 0 1-3 0c0-.9 1.5-2.6 1.5-2.6z" fill="currentColor" stroke="none"/></svg>' +
    '<span style="width:14px;height:3px;border-radius:2px;background:' + bgClr + ';"></span>' +
    '</button>' +
    buildColorMenu('bg', bgClr, 'Background color') +
    '</div>' +
    // Text color (T + underline bar)
    '<div style="position:relative;">' +
    '<button class="tv-float-btn" onclick="togglePnFloatPopup(\'tv-pn-pop-text\',event)" title="Text color" style="flex-direction:column;gap:1px;padding:2px 6px;height:26px;">' +
    '<span style="font-family:Georgia,serif;font-size:13px;font-weight:600;line-height:13px;">T</span>' +
    '<span style="width:14px;height:3px;border-radius:2px;background:' + txtClr + ';"></span>' +
    '</button>' +
    buildColorMenu('text', txtClr, 'Text color') +
    '</div>' +
    // Settings (hexagon gear)
    '<button class="tv-float-btn" onclick="openPriceNoteDialog(_chartDrawings[getActiveDrawingSymbol()][_selectedDrawingIndex],\'coords\')" title="Settings" style="padding:3px 6px;height:26px;">' +
    '<svg width="15" height="15" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.35"><polygon points="9,2 15,5.5 15,12.5 9,16 3,12.5 3,5.5"/><circle cx="9" cy="9" r="2.6"/></svg>' +
    '</button>' +
    // Lock
    '<button class="tv-float-btn" onclick="toggleDrawingLock(event)" title="' + (isLocked ? 'Unlock' : 'Lock') + '" style="padding:3px 6px;height:26px;color:' + (isLocked ? '#f59e0b' : '#d1d4dc') + ';">' +
    (isLocked
      ? '<svg width="14" height="14" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3.5" y="8" width="11" height="7.5" rx="1.5"/><path d="M6 8V5.5a3 3 0 0 1 6 0V8"/><circle cx="9" cy="11.8" r="1" fill="currentColor"/></svg>'
      : '<svg width="14" height="14" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3.5" y="8" width="11" height="7.5" rx="1.5"/><path d="M6 8V5.2a3 3 0 0 1 5.8-1"/><circle cx="9" cy="11.8" r="1" fill="currentColor"/></svg>') +
    '</button>' +
    // Delete (trash)
    '<button class="tv-float-btn" onclick="deleteSelectedDrawing(event)" title="Remove" style="padding:3px 6px;height:26px;">' +
    '<svg width="14" height="14" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.35"><path d="M3.5 5h11M7 5V3.2h4V5M5.2 5l.8 10h6l.8-10"/></svg>' +
    '</button>' +
    // More (...)
    '<div style="position:relative;">' +
    '<button class="tv-float-btn" onclick="togglePnFloatPopup(\'tv-pn-pop-more\',event)" title="More" style="padding:3px 6px;height:26px;">' +
    '<svg width="14" height="14" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="4" cy="9" r="1.2"/><circle cx="9" cy="9" r="1.2"/><circle cx="14" cy="9" r="1.2"/></svg>' +
    '</button>' +
    '<div id="tv-pn-pop-more" class="tv-pn-float-popup" style="display:none;position:absolute;top:100%;right:0;margin-top:6px;min-width:170px;background:#1e222d;border:1px solid #363c4e;border-radius:6px;padding:5px;box-shadow:0 10px 28px rgba(0,0,0,0.65);z-index:60;" onclick="event.stopPropagation()">' +
    '<div onclick="closeAllFloatPopups();openPriceNoteDialog(_chartDrawings[getActiveDrawingSymbol()][_selectedDrawingIndex],\'text\')" style="padding:6px 8px;font-size:12px;color:#d1d4dc;border-radius:4px;cursor:pointer;" onmouseover="this.style.background=\'#2a2e39\'" onmouseout="this.style.background=\'transparent\'">Edit Note Text...</div>' +
    '<div onclick="saveCurrentPriceNoteTemplateAs(event)" style="padding:6px 8px;font-size:12px;color:#d1d4dc;border-radius:4px;cursor:pointer;" onmouseover="this.style.background=\'#2a2e39\'" onmouseout="this.style.background=\'transparent\'">Save Template As...</div>' +
    '<div onclick="openPriceNoteDialog(_chartDrawings[getActiveDrawingSymbol()][_selectedDrawingIndex],\'coords\')" style="padding:6px 8px;font-size:12px;color:#d1d4dc;border-radius:4px;cursor:pointer;" onmouseover="this.style.background=\'#2a2e39\'" onmouseout="this.style.background=\'transparent\'">Settings...</div>' +
    '<div style="height:1px;background:#2a2e39;margin:4px 0;"></div>' +
    '<div onclick="deselectDrawing(event)" style="padding:6px 8px;font-size:12px;color:#94a3b8;border-radius:4px;cursor:pointer;" onmouseover="this.style.background=\'#2a2e39\'" onmouseout="this.style.background=\'transparent\'">Deselect</div>' +
    '</div>' +
    '</div>';
}

function positionFloatingToolbar() {
  const bar = document.getElementById('tv-drawing-floating-toolbar');
  if (!bar || bar.style.display === 'none') return;

  const sym = getActiveDrawingSymbol();
  const drawings = _chartDrawings[sym] || [];
  if (_selectedDrawingIndex == null || !drawings[_selectedDrawingIndex]) {
    bar.style.display = 'none';
    return;
  }

  const d = drawings[_selectedDrawingIndex];
  const { timeScale } = getDrawingContext();
  const info = getCachedStageRect(false);
  const stage = document.getElementById('max-chart-stage');
  const stageW = (info && info.width) || (stage ? stage.clientWidth : 800);
  const stageH = (info && info.height) || (stage ? stage.clientHeight : 500);

  const isScale = (d.type === 'scale' || d.type === 'measure');
  const hasFill = (d.type === 'rect' || isScale);
  const barW = bar.offsetWidth || (d.type === 'pricenote' ? 290 : (hasFill ? 230 : 200));
  const barH = bar.offsetHeight || 38;

  // Respect user-dragged position while active; otherwise dock cleanly at top-right inside active tile plot area
  let targetLeft, targetTop;
  if (_floatBarCustomPos && isFinite(_floatBarCustomPos.left) && isFinite(_floatBarCustomPos.top)) {
    targetLeft = Math.round(Math.max(4, Math.min(stageW - barW - 4, _floatBarCustomPos.left)));
    targetTop = Math.round(Math.max(6, Math.min(stageH - barH - 6, _floatBarCustomPos.top)));
  } else {
    const tBounds = getActiveDrawingTileBounds(stageW, stageH);
    let chartPlotW = tBounds.width - 65;
    if (timeScale && typeof timeScale.width === 'function') {
      const tsw = timeScale.width();
      if (tsw > 50 && tsw < tBounds.width) chartPlotW = tsw;
    }
    targetLeft = Math.round(Math.max(tBounds.left + 10, tBounds.left + chartPlotW - barW - 12));
    targetTop = Math.round(tBounds.top + 10);
  }

  const leftPx = targetLeft + 'px';
  const topPx = targetTop + 'px';
  if (bar.style.left !== leftPx) bar.style.left = leftPx;
  if (bar.style.top !== topPx) bar.style.top = topPx;
}
window.positionFloatingToolbar = positionFloatingToolbar;

function updateFloatingToolbar() {
  const bar = document.getElementById('tv-drawing-floating-toolbar');
  if (!bar) return;

  const sym = getActiveDrawingSymbol();
  const drawings = _chartDrawings[sym] || [];
  if (_selectedDrawingIndex == null || !drawings[_selectedDrawingIndex]) {
    bar.style.display = 'none';
    return;
  }

  const d = drawings[_selectedDrawingIndex];
  bar.style.display = 'flex';

  if (d.type === 'pricenote') {
    renderPriceNoteFloatingToolbar(bar, d);
    positionFloatingToolbar();
    return;
  }

  const isScale = (d.type === 'scale' || d.type === 'measure');
  const hasFill = (d.type === 'rect' || isScale);

  const clr = d.color || (isScale ? '#22c55e' : '#38bdf8');
  const width = d.width || 1;
  const style = d.style || 'solid';
  const styleIcon = style === 'dotted' ? '···' : style === 'dashed' ? '- -' : '──';
  const fillPct = Math.round((d.fillOpacity != null ? d.fillOpacity : 0) * 100);

  const normClr = /^#[0-9a-f]{6}$/i.test(clr) ? clr : '#38bdf8';
  let swatchesHtml = '';
  for (const c of TV_DRAW_PALETTE) {
    swatchesHtml += '<div class="tv-color-swatch ' + (c.toLowerCase() === normClr.toLowerCase() ? 'active' : '') + '" style="background:' + c + ';" title="' + c.toUpperCase() + '" onclick="setDrawingColor(\'' + c + '\')"></div>';
  }
  const customPickerHtml =
    '<div style="grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:4px;padding-top:6px;border-top:1px solid #2a2e39;">' +
    '<span id="tv-float-color-hex" style="font-size:10px;color:#94a3b8;font-family:var(--mono,monospace);">' + normClr.toUpperCase() + '</span>' +
    '<label style="display:inline-flex;align-items:center;gap:5px;font-size:11px;color:#d1d4dc;cursor:pointer;" title="Open Color Picker">🎨 Picker' +
    '<input id="tv-float-custom-color" type="color" value="' + normClr + '" oninput="setDrawingColor(this.value, true)" onchange="setDrawingColor(this.value, false)" style="width:28px;height:20px;padding:0;border:1px solid #363c4e;border-radius:4px;background:#131722;cursor:pointer;">' +
    '</label></div>';

  const genTpls = getToolSavedTemplates(d.type);
  const genTplNames = Object.keys(genTpls);
  const genTplRowsHtml = genTplNames.length
    ? '<div style="height:1px;background:#2a2e39;margin:4px 0;"></div>' +
      genTplNames.map(name => {
        const safeAttr = name.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;');
        return '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:4px 8px;border-radius:4px;cursor:pointer;" onmouseover="this.style.background=\'#2a2e39\'" onmouseout="this.style.background=\'transparent\'">' +
          '<span onclick="applySavedDrawingTemplate(decodeURIComponent(\'' + encodeURIComponent(name) + '\'),event)" style="flex:1;font-size:12px;color:#d1d4dc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + safeAttr + '</span>' +
          '<span onclick="deleteSavedDrawingTemplate(decodeURIComponent(\'' + encodeURIComponent(name) + '\'),event)" title="Delete template" style="color:#868993;font-size:13px;padding:0 3px;cursor:pointer;" onmouseover="this.style.color=\'#ef4444\'" onmouseout="this.style.color=\'#868993\'">×</span>' +
          '</div>';
      }).join('')
    : '';

  bar.innerHTML =
    '<div class="tv-float-handle" title="Drag toolbar" onmousedown="startDragFloatingToolbar(event)">⠿</div>' +
    '<div style="position:relative;">' +
    '<button class="tv-float-btn" onclick="togglePnFloatPopup(\'tv-float-tpl-menu\',event)" title="Templates">' +
    '<svg width="14" height="14" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.35"><rect x="2.5" y="2.5" width="5" height="5" rx="1"/><rect x="10.5" y="2.5" width="5" height="5" rx="1"/><rect x="2.5" y="10.5" width="5" height="5" rx="1"/><path d="M13 10.5v5M10.5 13h5" stroke-linecap="round"/></svg>' +
    '</button>' +
    '<div id="tv-float-tpl-menu" class="tv-pn-float-popup" style="display:none;position:absolute;top:100%;left:0;margin-top:6px;min-width:190px;background:#1e222d;border:1px solid #363c4e;border-radius:6px;padding:5px;box-shadow:0 10px 28px rgba(0,0,0,0.65);z-index:60;" onclick="event.stopPropagation()">' +
    '<div onclick="saveCurrentDrawingTemplateAs(event)" style="padding:6px 8px;font-size:12px;color:#d1d4dc;border-radius:4px;cursor:pointer;" onmouseover="this.style.background=\'#2a2e39\'" onmouseout="this.style.background=\'transparent\'">Save As...</div>' +
    '<div onclick="saveCurrentDrawingAsDefault(event)" style="padding:6px 8px;font-size:12px;color:#d1d4dc;border-radius:4px;cursor:pointer;" onmouseover="this.style.background=\'#2a2e39\'" onmouseout="this.style.background=\'transparent\'">Save as Default</div>' +
    '<div onclick="applyDefaultDrawingTemplateSelected(event)" style="padding:6px 8px;font-size:12px;color:#d1d4dc;border-radius:4px;cursor:pointer;" onmouseover="this.style.background=\'#2a2e39\'" onmouseout="this.style.background=\'transparent\'">Apply Default</div>' +
    genTplRowsHtml +
    '</div>' +
    '</div>' +
    '<div style="position:relative;">' +
    '<button class="tv-float-btn" onclick="toggleDrawingColorPicker(event)" title="Color">' +
    '<span class="tv-float-color-dot" style="background:' + clr + ';"></span>' +
    '<svg width="7" height="5" viewBox="0 0 10 6"><path d="M0 0l5 6 5-6z" fill="currentColor"/></svg>' +
    '</button>' +
    '<div id="tv-float-color-menu" class="tv-float-color-picker" style="display:none;" onclick="event.stopPropagation()">' +
    swatchesHtml + customPickerHtml +
    '</div>' +
    '</div>' +
    '<div class="tv-float-sep"></div>' +
    '<button class="tv-float-btn" onclick="cycleDrawingWidth(event)" title="Line / Border Width">' +
    '<span>' + width + 'px</span>' +
    '</button>' +
    '<button class="tv-float-btn" onclick="cycleDrawingStyle(event)" title="Line / Border Style">' +
    '<span style="font-family:monospace;letter-spacing:1px;">' + styleIcon + '</span>' +
    '</button>' +
    (hasFill ? (
      '<div class="tv-float-sep"></div>' +
      '<button class="tv-float-btn" onclick="cycleDrawingOpacity(event)" title="Fill Transparency">' +
      '<span>💧 ' + fillPct + '%</span>' +
      '</button>'
    ) : '') +
    (d.type === 'text' || d.type === 'comment' ? (
      '<div class="tv-float-sep"></div>' +
      '<button class="tv-float-btn" onclick="editDrawingText(event)" title="Edit Text">' +
      '<span>✎ Edit</span>' +
      '</button>'
    ) : '') +
    (d.type === 'path' ? (
      '<div class="tv-float-sep"></div>' +
      '<button class="tv-float-btn ' + (d.showPercent !== false ? 'active' : '') + '" onclick="togglePathField(\'showPercent\',event)" title="Show % move from previous point" style="' + (d.showPercent !== false ? 'color:#38bdf8;' : '') + '">%</button>' +
      '<button class="tv-float-btn" onclick="togglePathField(\'pctFilter\',event)" title="Toggle Both (+ / -) vs Drops Only">' +
      '<span>' + (d.pctFilter === 'drops' ? 'Drops' : 'All ±') + '</span>' +
      '</button>' +
      '<label class="tv-float-btn" onclick="event.stopPropagation()" title="Show Bar Duration Tag" style="gap:4px;cursor:pointer;font-size:11px;' + (d.showBars === true ? 'color:#38bdf8;' : '') + '">' +
      '<input type="checkbox" ' + (d.showBars === true ? 'checked' : '') + ' onchange="togglePathField(\'showBars\',event)" style="accent-color:#38bdf8;margin:0;cursor:pointer;">Bars' +
      '</label>' +
      '<button class="tv-float-btn ' + (d.autoSnap !== false ? 'active' : '') + '" onclick="togglePathField(\'autoSnap\',event)" title="Auto-snap vertices to candle High/Low" style="' + (d.autoSnap !== false ? 'color:#2dd4bf;' : '') + '">🧲 H/L</button>'
    ) : '') +
    '<div class="tv-float-sep"></div>' +
    '<button class="tv-float-btn" onclick="openCoordsDialog(_chartDrawings[getActiveDrawingSymbol()][_selectedDrawingIndex], \'coords\')" title="Settings (Coordinates)">' +
    '<span style="font-size:12px;">⚙</span>' +
    '</button>' +
    '<button class="tv-float-btn" onclick="deleteSelectedDrawing(event)" title="Delete" style="color:#ef4444;">' +
    '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>' +
    '</button>' +
    '<button class="tv-float-btn" onclick="deselectDrawing(event)" title="Close" style="color:#94a3b8;font-size:12px;">✕</button>';
  positionFloatingToolbar();
}
window.updateFloatingToolbar = updateFloatingToolbar;

function toggleScaleBorders(e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const drawings = _chartDrawings[sym] || [];
  if (_selectedDrawingIndex != null && drawings[_selectedDrawingIndex]) {
    pushDrawHistory(sym);
    const d = drawings[_selectedDrawingIndex];
    d.showBorders = (d.showBorders === false) ? true : false;
    saveChartDrawings();
    redrawChartDrawings();
    updateFloatingToolbar();
  }
}
window.toggleScaleBorders = toggleScaleBorders;

function toggleScaleField(field, e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const drawings = _chartDrawings[sym] || [];
  if (_selectedDrawingIndex != null && drawings[_selectedDrawingIndex]) {
    pushDrawHistory(sym);
    const d = drawings[_selectedDrawingIndex];
    if (field === 'showPrice') {
      d.showPrice = (d.showPrice === false) ? true : false;
    } else if (field === 'showPercent') {
      d.showPercent = (d.showPercent === false) ? true : false;
    } else if (field === 'showDateBars') {
      const sb = (d.showBars !== false);
      const sd = (d.showDate !== false);
      if (sb && sd) {
        d.showBars = true; d.showDate = false;
      } else if (sb && !sd) {
        d.showBars = false; d.showDate = true;
      } else if (!sb && sd) {
        d.showBars = false; d.showDate = false;
      } else {
        d.showBars = true; d.showDate = true;
      }
    }
    saveChartDrawings();
    redrawChartDrawings();
    updateFloatingToolbar();
  }
}
window.toggleScaleField = toggleScaleField;
window.updateFloatingToolbar = updateFloatingToolbar;

function togglePathField(field, e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const drawings = _chartDrawings[sym] || [];
  if (_selectedDrawingIndex != null && drawings[_selectedDrawingIndex]) {
    const d = drawings[_selectedDrawingIndex];
    if (d.type !== 'path') return;
    pushDrawHistory(sym);
    if (field === 'showPercent') {
      d.showPercent = (d.showPercent === false) ? true : false;
    } else if (field === 'pctFilter') {
      d.pctFilter = (d.pctFilter === 'drops') ? 'all' : 'drops';
    } else if (field === 'showBars') {
      d.showBars = !(d.showBars === true);
    } else if (field === 'autoSnap') {
      d.autoSnap = (d.autoSnap === false) ? true : false;
    }
    saveChartDrawings();
    redrawChartDrawings();
    updateFloatingToolbar();
  }
}
window.togglePathField = togglePathField;

function hideFloatingToolbar() {
  _floatBarCustomPos = null;
  const bar = document.getElementById('tv-drawing-floating-toolbar');
  if (bar) bar.style.display = 'none';
}
window.hideFloatingToolbar = hideFloatingToolbar;

function toggleDrawingColorPicker(e) {
  if (e) e.stopPropagation();
  const menu = document.getElementById('tv-float-color-menu');
  if (!menu) return;
  const wasOpen = menu.style.display === 'grid';
  closeAllFloatPopups();
  if (!wasOpen) menu.style.display = 'grid';
}
window.toggleDrawingColorPicker = toggleDrawingColorPicker;

function setDrawingColor(hex, skipToolbarRebuild) {
  const sym = getActiveDrawingSymbol();
  const drawings = _chartDrawings[sym] || [];
  if (_selectedDrawingIndex != null && drawings[_selectedDrawingIndex]) {
    if (!skipToolbarRebuild) pushDrawHistory(sym);
    drawings[_selectedDrawingIndex].color = hex;
    if (!skipToolbarRebuild) saveChartDrawings();
    redrawChartDrawings();
    if (skipToolbarRebuild) {
      const dot = document.querySelector('#tv-drawing-floating-toolbar .tv-float-color-dot');
      if (dot) dot.style.background = hex;
      const hexEl = document.getElementById('tv-float-color-hex');
      if (hexEl) hexEl.textContent = String(hex).toUpperCase();
    } else {
      updateFloatingToolbar();
    }
  }
}
window.setDrawingColor = setDrawingColor;

function cycleDrawingWidth(e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const drawings = _chartDrawings[sym] || [];
  if (_selectedDrawingIndex != null && drawings[_selectedDrawingIndex]) {
    pushDrawHistory(sym);
    const cur = drawings[_selectedDrawingIndex].width || 1;
    const widths = [1, 2, 3, 4];
    const nxt = widths[(widths.indexOf(cur) + 1) % widths.length];
    drawings[_selectedDrawingIndex].width = nxt;
    saveChartDrawings();
    redrawChartDrawings();
    updateFloatingToolbar();
  }
}
window.cycleDrawingWidth = cycleDrawingWidth;

function cycleDrawingStyle(e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const drawings = _chartDrawings[sym] || [];
  if (_selectedDrawingIndex != null && drawings[_selectedDrawingIndex]) {
    pushDrawHistory(sym);
    const cur = drawings[_selectedDrawingIndex].style || 'solid';
    const styles = ['solid', 'dashed', 'dotted'];
    const nxt = styles[(styles.indexOf(cur) + 1) % styles.length];
    drawings[_selectedDrawingIndex].style = nxt;
    saveChartDrawings();
    redrawChartDrawings();
    updateFloatingToolbar();
  }
}
window.cycleDrawingStyle = cycleDrawingStyle;

function cycleDrawingOpacity(e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const drawings = _chartDrawings[sym] || [];
  if (_selectedDrawingIndex != null && drawings[_selectedDrawingIndex]) {
    pushDrawHistory(sym);
    const cur = drawings[_selectedDrawingIndex].fillOpacity != null ? drawings[_selectedDrawingIndex].fillOpacity : 0;
    const opacities = [0, 0.15, 0.30, 0.50];
    let nextIdx = 0;
    for (let i = 0; i < opacities.length; i++) {
      if (Math.abs(opacities[i] - cur) < 0.05) { nextIdx = (i + 1) % opacities.length; break; }
    }
    drawings[_selectedDrawingIndex].fillOpacity = opacities[nextIdx];
    saveChartDrawings();
    redrawChartDrawings();
    updateFloatingToolbar();
  }
}
window.cycleDrawingOpacity = cycleDrawingOpacity;

function toggleScaleBadgePos(e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const drawings = _chartDrawings[sym] || [];
  if (_selectedDrawingIndex != null && drawings[_selectedDrawingIndex]) {
    pushDrawHistory(sym);
    const d = drawings[_selectedDrawingIndex];
    const positions = ['auto', 'above', 'inside', 'below'];
    let idx = positions.indexOf(d.badgePos || 'auto');
    d.badgePos = positions[(idx + 1) % positions.length];
    saveChartDrawings();
    redrawChartDrawings();
    updateFloatingToolbar();
  }
}
window.toggleScaleBadgePos = toggleScaleBadgePos;

function editDrawingText(e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const drawings = _chartDrawings[sym] || [];
  if (_selectedDrawingIndex != null && drawings[_selectedDrawingIndex]) {
    const d = drawings[_selectedDrawingIndex];
    const promptMsg = d.type === 'pricenote' ? 'Edit Price Note text / price:' : (d.type === 'comment' ? 'Edit comment:' : 'Edit annotation text:');
    const val = prompt(promptMsg, d.text || '');
    if (val != null && val.trim()) {
      pushDrawHistory(sym);
      d.text = val.trim();
      saveChartDrawings();
      redrawChartDrawings();
      updateFloatingToolbar();
    }
  }
}
window.editDrawingText = editDrawingText;

function saveCurrentDrawingTemplateAs(e, overrideDrawing) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const d = overrideDrawing || (_chartDrawings[sym] || [])[_selectedDrawingIndex];
  if (!d) return;
  closeAllFloatPopups();
  const prettyMap = {
    trendline: 'Trend Line',
    scale: 'Price Range',
    measure: 'Price Range',
    ray_h: 'Horizontal Ray',
    ray: 'Arrow Ray',
    pricenote: 'Price Note',
    fib: 'Fib Retracement',
    fib_ext: 'Fib Extension',
    curve: 'Curve',
    rect: 'Rectangle',
    path: 'Path',
    text: 'Text',
    comment: 'Comment'
  };
  const label = prettyMap[d.type] || 'Drawing';
  const name = prompt(`Save ${label} Template As:`, `Custom ${label}`);
  if (!name || !name.trim()) return;
  const cleanName = name.trim();
  const tpls = getToolSavedTemplates(d.type);
  tpls[cleanName] = extractDrawingTemplateStyle(d);
  saveToolTemplatesMap(d.type, tpls);
  updateFloatingToolbar();
  showChartToast('✔ Saved "' + cleanName + '" (' + label + ')', '#089981');
}
window.saveCurrentDrawingTemplateAs = saveCurrentDrawingTemplateAs;

function saveCurrentDrawingAsDefault(e, overrideDrawing) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const d = overrideDrawing || (_chartDrawings[sym] || [])[_selectedDrawingIndex];
  if (!d) return;
  saveToolDefaultTemplate(d.type, d);
  closeAllFloatPopups();
  showChartToast('✔ Saved as default template', '#089981');
}
window.saveCurrentDrawingAsDefault = saveCurrentDrawingAsDefault;

function applyDefaultDrawingTemplateSelected(e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const d = (_chartDrawings[sym] || [])[_selectedDrawingIndex];
  if (!d) return;
  pushDrawHistory(sym);
  const def = getToolDefaultTemplate(d.type);
  if (def) {
    applyDrawingTemplateStyle(d, def);
  } else {
    d.width = 1;
    d.style = 'solid';
    d.color = d.type === 'scale' ? '#089981' : d.type === 'ray' ? '#eab308' : '#38bdf8';
    if (d.type === 'scale' || d.type === 'measure') {
      d.showBackground = true;
      d.fillOpacity = 0;
    }
  }
  saveChartDrawings();
  redrawChartDrawings();
  updateFloatingToolbar();
  closeAllFloatPopups();
  showChartToast('✔ Applied default template', '#089981');
}
window.applyDefaultDrawingTemplateSelected = applyDefaultDrawingTemplateSelected;

function applySavedDrawingTemplate(name, e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const d = (_chartDrawings[sym] || [])[_selectedDrawingIndex];
  if (!d) return;
  const tpls = getToolSavedTemplates(d.type);
  if (!tpls[name]) return;
  pushDrawHistory(sym);
  applyDrawingTemplateStyle(d, tpls[name]);
  saveChartDrawings();
  redrawChartDrawings();
  updateFloatingToolbar();
  closeAllFloatPopups();
  showChartToast('✔ Applied "' + name + '"', '#089981');
}
window.applySavedDrawingTemplate = applySavedDrawingTemplate;

function deleteSavedDrawingTemplate(name, e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const d = (_chartDrawings[sym] || [])[_selectedDrawingIndex];
  if (!d) return;
  const tpls = getToolSavedTemplates(d.type);
  if (!tpls[name]) return;
  delete tpls[name];
  saveToolTemplatesMap(d.type, tpls);
  updateFloatingToolbar();
  showChartToast('🗑 Deleted template "' + name + '"', '#94a3b8');
}
window.deleteSavedDrawingTemplate = deleteSavedDrawingTemplate;

function toggleCoordsDialogTemplateMenu(e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const d = window._activeCoordsDrawing || (_chartDrawings[sym] || [])[_selectedDrawingIndex];
  if (!d) return;

  const btn = e && e.currentTarget ? e.currentTarget : document.getElementById('tv-coords-tpl-btn');
  if (!btn) return;
  const wrap = btn.parentElement;
  if (!wrap) return;
  let menu = document.getElementById('tv-coords-tpl-menu');
  if (menu && menu.style.display === 'block') {
    menu.style.display = 'none';
    return;
  }
  if (!menu) {
    menu = document.createElement('div');
    menu.id = 'tv-coords-tpl-menu';
    menu.className = 'tv-pn-float-popup';
    menu.style.cssText = 'display:none;position:absolute;bottom:calc(100% + 6px);left:0;min-width:195px;background:#1e222d;border:1px solid #363c4e;border-radius:8px;padding:5px;box-shadow:0 12px 30px rgba(0,0,0,0.7);z-index:10060;';
    menu.onclick = ev => ev.stopPropagation();
    wrap.style.position = 'relative';
    wrap.appendChild(menu);
  }

  const syncFromDialogInputs = () => {
    const colInp = document.getElementById('tv-coord-color');
    if (colInp) d.color = colInp.value;
    const widthInp = document.getElementById('tv-coord-width');
    if (widthInp) d.width = parseFloat(widthInp.value) || 1;
    const styleInp = document.getElementById('tv-coord-style');
    if (styleInp) d.style = styleInp.value;
    if (d.type === 'scale' || d.type === 'measure') {
      const bgInp = document.getElementById('tv-scale-show-bg');
      const opInp = document.getElementById('tv-scale-fill-opacity');
      if (bgInp) d.showBackground = bgInp.checked;
      if (opInp) {
        const parsedOp = parseFloat(opInp.value);
        d.fillOpacity = (bgInp && !bgInp.checked) ? 0 : (isFinite(parsedOp) ? (parsedOp / 100) : 0);
      }
      const extInp = document.getElementById('tv-scale-extend');
      if (extInp) d.extend = extInp.value;
      const statsInp = document.getElementById('tv-scale-stats-type');
      if (statsInp) d.statsType = statsInp.value;
    }
  };

  menu.innerHTML = '';
  const mkRow = (txt, fn) => {
    const r = document.createElement('div');
    r.textContent = txt;
    r.style.cssText = 'padding:6px 10px;font-size:12px;color:#d1d4dc;border-radius:4px;cursor:pointer;';
    r.onmouseenter = () => { r.style.background = '#2a2e39'; };
    r.onmouseleave = () => { r.style.background = 'transparent'; };
    r.onclick = ev => { ev.stopPropagation(); menu.style.display = 'none'; fn(); };
    menu.appendChild(r);
  };

  mkRow('Save As...', () => {
    syncFromDialogInputs();
    saveCurrentDrawingTemplateAs(null, d);
  });
  mkRow('Save as Default', () => {
    syncFromDialogInputs();
    saveCurrentDrawingAsDefault(null, d);
  });
  mkRow('Apply Default', () => {
    applyDefaultDrawingTemplateSelected(null);
    if (typeof openCoordsDialog === 'function') openCoordsDialog(d);
  });

  const saved = getToolSavedTemplates(d.type);
  const names = Object.keys(saved);
  if (names.length) {
    const sep = document.createElement('div');
    sep.style.cssText = 'height:1px;background:#2a2e39;margin:4px 0;';
    menu.appendChild(sep);
    names.forEach(name => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 10px;border-radius:4px;cursor:pointer;';
      row.onmouseenter = () => { row.style.background = '#2a2e39'; };
      row.onmouseleave = () => { row.style.background = 'transparent'; };
      const span = document.createElement('span');
      span.textContent = name;
      span.style.cssText = 'flex:1;font-size:12px;color:#d1d4dc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
      span.onclick = ev => {
        ev.stopPropagation();
        applySavedDrawingTemplate(name, null);
        menu.style.display = 'none';
        if (typeof openCoordsDialog === 'function') openCoordsDialog(d);
      };
      const del = document.createElement('span');
      del.textContent = '×';
      del.style.cssText = 'color:#868993;font-size:14px;padding:0 3px;cursor:pointer;';
      del.onmouseenter = () => { del.style.color = '#ef4444'; };
      del.onmouseleave = () => { del.style.color = '#868993'; };
      del.onclick = ev => {
        ev.stopPropagation();
        deleteSavedDrawingTemplate(name, null);
        menu.style.display = 'none';
        toggleCoordsDialogTemplateMenu({ stopPropagation: () => {}, currentTarget: btn });
      };
      row.appendChild(span);
      row.appendChild(del);
      menu.appendChild(row);
    });
  }
  menu.style.display = 'block';
}
window.toggleCoordsDialogTemplateMenu = toggleCoordsDialogTemplateMenu;

function deleteSelectedDrawing(e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const drawings = _chartDrawings[sym] || [];
  if (_selectedDrawingIndex != null && drawings[_selectedDrawingIndex]) {
    pushDrawHistory(sym);
    drawings.splice(_selectedDrawingIndex, 1);
    _selectedDrawingIndex = null;
    hideFloatingToolbar();
    saveChartDrawings();
    redrawChartDrawings();
    showChartToast('🗑 Drawing deleted', '#ef4444');
  }
}
window.deleteSelectedDrawing = deleteSelectedDrawing;

function deselectDrawing(e) {
  if (e) e.stopPropagation();
  _selectedDrawingIndex = null;
  hideFloatingToolbar();
  const canvas = document.getElementById('max-chart-draw-canvas');
  if (canvas && _currentDrawTool === 'select') canvas.style.pointerEvents = 'none';
  redrawChartDrawings();
}
window.deselectDrawing = deselectDrawing;

function startDragFloatingToolbar(e) {
  e.preventDefault();
  e.stopPropagation();
  const bar = document.getElementById('tv-drawing-floating-toolbar');
  if (!bar) return;
  const startX = e.clientX;
  const startY = e.clientY;
  const initialLeft = bar.offsetLeft;
  const initialTop = bar.offsetTop;

  const onMove = ev => {
    const nextLeft = Math.max(0, initialLeft + ev.clientX - startX);
    const nextTop = Math.max(0, initialTop + ev.clientY - startY);
    _floatBarCustomPos = { left: nextLeft, top: nextTop };
    bar.style.left = nextLeft + 'px';
    bar.style.top = nextTop + 'px';
  };
  const onUp = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
  };
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
}
window.startDragFloatingToolbar = startDragFloatingToolbar;

// Close color picker & Price Note popups when clicking outside
window.addEventListener('mousedown', e => {
  const menu = document.getElementById('tv-float-color-menu');
  if (menu && menu.style.display !== 'none') {
    if (!e.target.closest('#tv-float-color-menu') && !e.target.closest('.tv-float-btn')) {
      menu.style.display = 'none';
    }
  }
  if (!e.target.closest('.tv-pn-float-popup') && !e.target.closest('.tv-float-btn')) {
    document.querySelectorAll('.tv-pn-float-popup').forEach(el => { el.style.display = 'none'; });
  }
});

function togglePnFloatPopup(id, e) {
  if (e) e.stopPropagation();
  const target = document.getElementById(id);
  if (!target) return;
  const wasOpen = target.style.display !== 'none' && target.style.display !== '';
  closeAllFloatPopups();
  if (!wasOpen) {
    target.style.display = target.classList.contains('tv-float-color-picker') ? 'grid' : 'block';
  }
}
window.togglePnFloatPopup = togglePnFloatPopup;

function setPriceNoteTextColorTarget(mode, e) {
  if (e) e.stopPropagation();
  window._pnTextColorTarget = mode;
  document.querySelectorAll('[data-pn-txttarget]').forEach(btn => {
    btn.style.background = btn.getAttribute('data-pn-txttarget') === mode ? '#2962ff' : '#131722';
  });
}
window.setPriceNoteTextColorTarget = setPriceNoteTextColorTarget;

function setPriceNoteQuickColor(fieldKey, hex, e, skipToolbarRebuild) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const d = (_chartDrawings[sym] || [])[_selectedDrawingIndex];
  if (!d || d.type !== 'pricenote') return;
  if (fieldKey === 'line') {
    d.color = hex;
  } else if (fieldKey === 'bg') {
    d.labelBg = hex;
  } else if (fieldKey === 'text') {
    const mode = window._pnTextColorTarget || 'both';
    if (mode === 'both' || mode === 'note') d.textColor = hex;
    if (mode === 'both' || mode === 'label') d.labelTextColor = hex;
  }
  if (!skipToolbarRebuild) saveChartDrawings();
  redrawChartDrawings();
  if (!skipToolbarRebuild) updateFloatingToolbar();
}
window.setPriceNoteQuickColor = setPriceNoteQuickColor;

function toggleDrawingLock(e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const d = (_chartDrawings[sym] || [])[_selectedDrawingIndex];
  if (!d) return;
  pushDrawHistory(sym);
  d.locked = !d.locked;
  saveChartDrawings();
  redrawChartDrawings();
  updateFloatingToolbar();
  showChartToast(d.locked ? '🔒 Drawing locked' : '🔓 Drawing unlocked', d.locked ? '#f59e0b' : '#22c55e');
}
window.toggleDrawingLock = toggleDrawingLock;

function saveCurrentPriceNoteTemplateAs(e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const d = (_chartDrawings[sym] || [])[_selectedDrawingIndex];
  if (!d || d.type !== 'pricenote') return;
  closeAllFloatPopups();
  const name = prompt('Save Price Note Template As:', 'Custom Price Note');
  if (!name || !name.trim()) return;
  const cleanName = name.trim();
  const tpls = getSavedPriceNoteTemplates();
  tpls[cleanName] = extractPriceNoteStyle(d);
  savePriceNoteTemplatesMap(tpls);
  updateFloatingToolbar();
  showChartToast('✔ Saved template "' + cleanName + '"', '#089981');
}
window.saveCurrentPriceNoteTemplateAs = saveCurrentPriceNoteTemplateAs;

function saveCurrentPriceNoteAsDefault(e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const d = (_chartDrawings[sym] || [])[_selectedDrawingIndex];
  if (!d || d.type !== 'pricenote') return;
  try { localStorage.setItem(TV_PN_DEFAULT_KEY, JSON.stringify(extractPriceNoteStyle(d))); } catch (_) {}
  closeAllFloatPopups();
  showChartToast('✔ Saved as default Price Note style', '#089981');
}
window.saveCurrentPriceNoteAsDefault = saveCurrentPriceNoteAsDefault;

function applyDefaultPriceNoteTemplate(e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const d = (_chartDrawings[sym] || [])[_selectedDrawingIndex];
  if (!d || d.type !== 'pricenote') return;
  pushDrawHistory(sym);
  applyPriceNoteTemplateObj(d, getPriceNoteDefaultStyle());
  saveChartDrawings();
  redrawChartDrawings();
  updateFloatingToolbar();
  showChartToast('✔ Applied default Price Note template', '#089981');
}
window.applyDefaultPriceNoteTemplate = applyDefaultPriceNoteTemplate;

function applySavedPriceNoteTemplate(name, e) {
  if (e) e.stopPropagation();
  const sym = getActiveDrawingSymbol();
  const d = (_chartDrawings[sym] || [])[_selectedDrawingIndex];
  if (!d || d.type !== 'pricenote') return;
  const tpls = getSavedPriceNoteTemplates();
  if (!tpls[name]) return;
  pushDrawHistory(sym);
  applyPriceNoteTemplateObj(d, tpls[name]);
  saveChartDrawings();
  redrawChartDrawings();
  updateFloatingToolbar();
  showChartToast('✔ Applied "' + name + '"', '#089981');
}
window.applySavedPriceNoteTemplate = applySavedPriceNoteTemplate;

function deleteSavedPriceNoteTemplate(name, e) {
  if (e) e.stopPropagation();
  const tpls = getSavedPriceNoteTemplates();
  if (!tpls[name]) return;
  delete tpls[name];
  savePriceNoteTemplatesMap(tpls);
  updateFloatingToolbar();
  showChartToast('🗑 Deleted template "' + name + '"', '#94a3b8');
}
window.deleteSavedPriceNoteTemplate = deleteSavedPriceNoteTemplate;

function openPriceNoteDialog(drawing, initialTab) {
  if (!drawing || drawing.type !== 'pricenote') return;
  const existing = document.getElementById('tv-pricenote-modal');
  if (existing) existing.remove();
  closeAllFloatPopups();

  const state = {
    labelTextColor: drawing.labelTextColor || '#ffffff',
    labelFontSize: Number(drawing.labelFontSize || 12),
    labelBold: drawing.labelBold !== false,
    labelItalic: Boolean(drawing.labelItalic),
    labelBg: drawing.labelBg || '#065f5b',
    labelBorder: drawing.labelBorder || drawing.color || '#089981',
    color: drawing.color || '#089981',
    textColor: drawing.textColor || '#ffffff',
    textSize: Number(drawing.textSize || 11),
    textBold: drawing.textBold !== false,
    textItalic: Boolean(drawing.textItalic),
    noteText: drawing.noteText != null ? String(drawing.noteText) : '',
    textAlignV: drawing.textAlignV || 'Top',
    textAlignH: drawing.textAlignH || 'Center',
    width: Number(drawing.width || 1.5),
    style: drawing.style || 'solid',
    p1Price: drawing.p1 && drawing.p1.price != null ? Number(drawing.p1.price) : 0,
    p1Bar: (() => {
      const r = drawing.p1 ? resolvePointLogical(drawing.p1) : null;
      return r != null ? Math.round(r) : 0;
    })(),
    p2Price: drawing.p2 && drawing.p2.price != null ? Number(drawing.p2.price) : 0,
    p2Bar: (() => {
      const r = drawing.p2 ? resolvePointLogical(drawing.p2) : null;
      return r != null ? Math.round(r) : 0;
    })()
  };

  const overlay = document.createElement('div');
  overlay.id = 'tv-pricenote-modal';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:10050;display:flex;align-items:center;justify-content:center;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;';

  const modal = document.createElement('div');
  modal.style.cssText = 'width:380px;max-width:94vw;background:#1e222d;border:1px solid #2a2e39;border-radius:10px;color:#d1d4dc;box-shadow:0 16px 40px rgba(0,0,0,0.6);overflow:visible;';

  const fontSizes = [10, 11, 12, 14, 16, 18, 20, 24].map(s => `<option value="${s}">${s}</option>`).join('');

  modal.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 18px 10px;border-bottom:1px solid #2a2e39;">
      <div style="font-size:16px;font-weight:600;color:#f0f3fa;">Price note</div>
      <button id="pn-close-x" style="background:none;border:none;color:#868993;font-size:18px;cursor:pointer;line-height:1;">✕</button>
    </div>
    <div style="display:flex;gap:20px;padding:0 18px;border-bottom:1px solid #2a2e39;">
      <button class="pn-tab" data-tab="style" style="background:none;border:none;border-bottom:2px solid #f0f3fa;color:#f0f3fa;padding:10px 2px;font-size:13px;font-weight:600;cursor:pointer;">Style</button>
      <button class="pn-tab" data-tab="text" style="background:none;border:none;border-bottom:2px solid transparent;color:#868993;padding:10px 2px;font-size:13px;font-weight:600;cursor:pointer;">Text</button>
      <button class="pn-tab" data-tab="coords" style="background:none;border:none;border-bottom:2px solid transparent;color:#868993;padding:10px 2px;font-size:13px;font-weight:600;cursor:pointer;">Coordinates</button>
    </div>
    <div style="padding:16px 18px;min-height:175px;">
      <div id="pn-pane-style" style="display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
          <span style="font-size:13px;color:#b2b5be;">Label text</span>
          <div style="display:flex;align-items:center;gap:6px;">
            <input id="pn-lbl-color" type="color" value="${state.labelTextColor}" style="width:32px;height:28px;padding:2px;background:#131722;border:1px solid #363a45;border-radius:6px;cursor:pointer;">
            <select id="pn-lbl-size" style="height:28px;background:#131722;color:#d1d4dc;border:1px solid #363a45;border-radius:6px;padding:0 8px;font-size:12px;">${fontSizes}</select>
            <button id="pn-lbl-bold" type="button" style="width:28px;height:28px;border-radius:6px;border:1px solid #363a45;background:${state.labelBold ? '#2962ff' : '#131722'};color:#f0f3fa;font-weight:700;cursor:pointer;">B</button>
            <button id="pn-lbl-italic" type="button" style="width:28px;height:28px;border-radius:6px;border:1px solid #363a45;background:${state.labelItalic ? '#2962ff' : '#131722'};color:#f0f3fa;font-style:italic;cursor:pointer;">I</button>
          </div>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <span style="font-size:13px;color:#b2b5be;">Label background</span>
          <input id="pn-lbl-bg" type="color" value="${state.labelBg}" style="width:32px;height:28px;padding:2px;background:#131722;border:1px solid #363a45;border-radius:6px;cursor:pointer;">
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <span style="font-size:13px;color:#b2b5be;">Label border</span>
          <input id="pn-lbl-border" type="color" value="${state.labelBorder}" style="width:32px;height:28px;padding:2px;background:#131722;border:1px solid #363a45;border-radius:6px;cursor:pointer;">
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <span style="font-size:13px;color:#b2b5be;">Line color</span>
          <input id="pn-line-color" type="color" value="${state.color}" style="width:32px;height:28px;padding:2px;background:#131722;border:1px solid #363a45;border-radius:6px;cursor:pointer;">
        </div>
      </div>

      <div id="pn-pane-text" style="display:none;flex-direction:column;gap:12px;">
        <div style="display:flex;align-items:center;gap:8px;">
          <input id="pn-txt-color" type="color" value="${state.textColor}" style="width:32px;height:28px;padding:2px;background:#131722;border:1px solid #363a45;border-radius:6px;cursor:pointer;">
          <select id="pn-txt-size" style="height:28px;background:#131722;color:#d1d4dc;border:1px solid #363a45;border-radius:6px;padding:0 8px;font-size:12px;">${fontSizes}</select>
          <button id="pn-txt-bold" type="button" style="width:28px;height:28px;border-radius:6px;border:1px solid #363a45;background:${state.textBold ? '#2962ff' : '#131722'};color:#f0f3fa;font-weight:700;cursor:pointer;">B</button>
          <button id="pn-txt-italic" type="button" style="width:28px;height:28px;border-radius:6px;border:1px solid #363a45;background:${state.textItalic ? '#2962ff' : '#131722'};color:#f0f3fa;font-style:italic;cursor:pointer;">I</button>
        </div>
        <textarea id="pn-txt-area" rows="4" placeholder="Add note along line..." style="width:100%;box-sizing:border-box;background:#131722;color:#f0f3fa;border:1px solid #2962ff;border-radius:6px;padding:8px 10px;font-size:13px;resize:vertical;outline:none;"></textarea>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <span style="font-size:13px;color:#b2b5be;">Text alignment</span>
          <div style="display:flex;gap:8px;">
            <select id="pn-align-v" style="height:28px;background:#131722;color:#d1d4dc;border:1px solid #363a45;border-radius:6px;padding:0 8px;font-size:12px;">
              <option value="Top">Top</option>
              <option value="Middle">Middle</option>
              <option value="Bottom">Bottom</option>
            </select>
            <select id="pn-align-h" style="height:28px;background:#131722;color:#d1d4dc;border:1px solid #363a45;border-radius:6px;padding:0 8px;font-size:12px;">
              <option value="Left">Left</option>
              <option value="Center">Center</option>
              <option value="Right">Right</option>
            </select>
          </div>
        </div>
      </div>

      <div id="pn-pane-coords" style="display:none;flex-direction:column;gap:12px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
          <span style="font-size:13px;color:#b2b5be;">#1 (price, bar)</span>
          <div style="display:flex;gap:8px;">
            <input id="pn-p1-price" type="number" step="0.05" value="${state.p1Price.toFixed(2)}" style="width:92px;height:28px;background:#131722;color:#d1d4dc;border:1px solid #363a45;border-radius:6px;padding:0 8px;font-size:12px;">
            <input id="pn-p1-bar" type="number" step="1" value="${state.p1Bar}" style="width:78px;height:28px;background:#131722;color:#d1d4dc;border:1px solid #363a45;border-radius:6px;padding:0 8px;font-size:12px;">
          </div>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
          <span style="font-size:13px;color:#b2b5be;">#2 (price, bar)</span>
          <div style="display:flex;gap:8px;">
            <input id="pn-p2-price" type="number" step="0.05" value="${state.p2Price.toFixed(2)}" style="width:92px;height:28px;background:#131722;color:#d1d4dc;border:1px solid #363a45;border-radius:6px;padding:0 8px;font-size:12px;">
            <input id="pn-p2-bar" type="number" step="1" value="${state.p2Bar}" style="width:78px;height:28px;background:#131722;color:#d1d4dc;border:1px solid #363a45;border-radius:6px;padding:0 8px;font-size:12px;">
          </div>
        </div>
      </div>
    </div>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 18px;border-top:1px solid #2a2e39;">
      <div style="position:relative;">
        <button id="pn-template-btn" type="button" style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:6px;border:1px solid #434651;background:#131722;color:#d1d4dc;font-size:13px;font-weight:500;cursor:pointer;">
          <span>Template</span>
          <svg width="10" height="6" viewBox="0 0 10 6" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M1 1l4 4 4-4"/></svg>
        </button>
        <div id="pn-template-menu" style="display:none;position:absolute;bottom:calc(100% + 6px);left:0;min-width:195px;background:#1e222d;border:1px solid #363c4e;border-radius:8px;padding:5px;box-shadow:0 12px 30px rgba(0,0,0,0.7);z-index:10060;"></div>
      </div>
      <div style="display:flex;gap:10px;">
        <button id="pn-cancel" type="button" style="padding:6px 16px;border-radius:6px;border:1px solid #434651;background:transparent;color:#d1d4dc;font-size:13px;font-weight:500;cursor:pointer;">Cancel</button>
        <button id="pn-ok" type="button" style="padding:6px 18px;border-radius:6px;border:none;background:#f0f3fa;color:#131722;font-size:13px;font-weight:600;cursor:pointer;">Ok</button>
      </div>
    </div>
  `;

  overlay.appendChild(modal);
  document.body.appendChild(overlay);

  const readModalStyle = () => ({
    labelTextColor: modal.querySelector('#pn-lbl-color').value,
    labelFontSize: Number(modal.querySelector('#pn-lbl-size').value) || 12,
    labelBold: state.labelBold,
    labelItalic: state.labelItalic,
    labelBg: modal.querySelector('#pn-lbl-bg').value,
    labelBorder: modal.querySelector('#pn-lbl-border').value,
    color: modal.querySelector('#pn-line-color').value,
    textColor: modal.querySelector('#pn-txt-color').value,
    textSize: Number(modal.querySelector('#pn-txt-size').value) || 11,
    textBold: state.textBold,
    textItalic: state.textItalic,
    textAlignV: modal.querySelector('#pn-align-v').value,
    textAlignH: modal.querySelector('#pn-align-h').value,
    width: state.width,
    style: state.style
  });

  const applyStyleToModalInputs = tpl => {
    const clean = extractPriceNoteStyle(tpl);
    state.labelBold = clean.labelBold;
    state.labelItalic = clean.labelItalic;
    state.textBold = clean.textBold;
    state.textItalic = clean.textItalic;
    state.width = clean.width;
    state.style = clean.style;

    modal.querySelector('#pn-lbl-color').value = clean.labelTextColor;
    modal.querySelector('#pn-lbl-size').value = String(clean.labelFontSize);
    modal.querySelector('#pn-lbl-bold').style.background = clean.labelBold ? '#2962ff' : '#131722';
    modal.querySelector('#pn-lbl-italic').style.background = clean.labelItalic ? '#2962ff' : '#131722';
    modal.querySelector('#pn-lbl-bg').value = clean.labelBg;
    modal.querySelector('#pn-lbl-border').value = clean.labelBorder;
    modal.querySelector('#pn-line-color').value = clean.color;

    modal.querySelector('#pn-txt-color').value = clean.textColor;
    modal.querySelector('#pn-txt-size').value = String(clean.textSize);
    modal.querySelector('#pn-txt-bold').style.background = clean.textBold ? '#2962ff' : '#131722';
    modal.querySelector('#pn-txt-italic').style.background = clean.textItalic ? '#2962ff' : '#131722';
    modal.querySelector('#pn-align-v').value = clean.textAlignV;
    modal.querySelector('#pn-align-h').value = clean.textAlignH;
  };

  modal.querySelector('#pn-lbl-size').value = String(state.labelFontSize);
  modal.querySelector('#pn-txt-size').value = String(state.textSize);
  modal.querySelector('#pn-txt-area').value = state.noteText;
  modal.querySelector('#pn-align-v').value = state.textAlignV;
  modal.querySelector('#pn-align-h').value = state.textAlignH;

  const tabs = modal.querySelectorAll('.pn-tab');
  const panes = {
    style: modal.querySelector('#pn-pane-style'),
    text: modal.querySelector('#pn-pane-text'),
    coords: modal.querySelector('#pn-pane-coords')
  };
  const activateTab = target => {
    tabs.forEach(t => {
      const active = t.getAttribute('data-tab') === target;
      t.style.color = active ? '#f0f3fa' : '#868993';
      t.style.borderBottomColor = active ? '#f0f3fa' : 'transparent';
    });
    Object.keys(panes).forEach(k => {
      panes[k].style.display = k === target ? 'flex' : 'none';
    });
    if (target === 'text') modal.querySelector('#pn-txt-area').focus();
    if (target === 'coords') {
      const p1Inp = modal.querySelector('#pn-p1-price');
      if (p1Inp) { p1Inp.focus(); p1Inp.select(); }
    }
  };
  tabs.forEach(btn => {
    btn.addEventListener('click', () => activateTab(btn.getAttribute('data-tab')));
  });
  if (initialTab && panes[initialTab]) activateTab(initialTab);

  const tplBtn = modal.querySelector('#pn-template-btn');
  const tplMenu = modal.querySelector('#pn-template-menu');
  const renderModalTemplateMenu = () => {
    tplMenu.innerHTML = '';
    const mkItem = (label, onClick) => {
      const row = document.createElement('div');
      row.textContent = label;
      row.style.cssText = 'padding:6px 10px;font-size:12px;color:#d1d4dc;border-radius:4px;cursor:pointer;';
      row.onmouseenter = () => { row.style.background = '#2a2e39'; };
      row.onmouseleave = () => { row.style.background = 'transparent'; };
      row.onclick = e => {
        e.stopPropagation();
        tplMenu.style.display = 'none';
        onClick();
      };
      tplMenu.appendChild(row);
    };

    mkItem('Save As...', () => {
      const name = prompt('Save Price Note Template As:', 'Custom Price Note');
      if (!name || !name.trim()) return;
      const cleanName = name.trim();
      const map = getSavedPriceNoteTemplates();
      map[cleanName] = readModalStyle();
      savePriceNoteTemplatesMap(map);
      showChartToast('✔ Saved template "' + cleanName + '"', '#089981');
    });

    mkItem('Save as Default', () => {
      try { localStorage.setItem(TV_PN_DEFAULT_KEY, JSON.stringify(readModalStyle())); } catch (_) {}
      showChartToast('✔ Saved as default Price Note style', '#089981');
    });

    mkItem('Apply Default', () => {
      applyStyleToModalInputs(getPriceNoteDefaultStyle());
    });

    const saved = getSavedPriceNoteTemplates();
    const names = Object.keys(saved);
    if (names.length) {
      const sep = document.createElement('div');
      sep.style.cssText = 'height:1px;background:#2a2e39;margin:4px 0;';
      tplMenu.appendChild(sep);

      names.forEach(name => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 10px;border-radius:4px;cursor:pointer;';
        row.onmouseenter = () => { row.style.background = '#2a2e39'; };
        row.onmouseleave = () => { row.style.background = 'transparent'; };

        const labelSpan = document.createElement('span');
        labelSpan.textContent = name;
        labelSpan.style.cssText = 'flex:1;font-size:12px;color:#d1d4dc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
        labelSpan.onclick = e => {
          e.stopPropagation();
          applyStyleToModalInputs(saved[name]);
          tplMenu.style.display = 'none';
        };

        const delSpan = document.createElement('span');
        delSpan.textContent = '×';
        delSpan.title = 'Delete template';
        delSpan.style.cssText = 'color:#868993;font-size:14px;padding:0 3px;cursor:pointer;';
        delSpan.onmouseenter = () => { delSpan.style.color = '#ef4444'; };
        delSpan.onmouseleave = () => { delSpan.style.color = '#868993'; };
        delSpan.onclick = e => {
          e.stopPropagation();
          const map = getSavedPriceNoteTemplates();
          delete map[name];
          savePriceNoteTemplatesMap(map);
          renderModalTemplateMenu();
        };

        row.appendChild(labelSpan);
        row.appendChild(delSpan);
        tplMenu.appendChild(row);
      });
    }
  };

  tplBtn.addEventListener('click', e => {
    e.stopPropagation();
    const isOpen = tplMenu.style.display !== 'none';
    if (!isOpen) {
      renderModalTemplateMenu();
      tplMenu.style.display = 'block';
    } else {
      tplMenu.style.display = 'none';
    }
  });

  modal.addEventListener('click', e => {
    if (!e.target.closest('#pn-template-btn') && !e.target.closest('#pn-template-menu')) {
      tplMenu.style.display = 'none';
    }
  });

  const bindToggle = (sel, key) => {
    const btn = modal.querySelector(sel);
    btn.addEventListener('click', () => {
      state[key] = !state[key];
      btn.style.background = state[key] ? '#2962ff' : '#131722';
    });
  };
  bindToggle('#pn-lbl-bold', 'labelBold');
  bindToggle('#pn-lbl-italic', 'labelItalic');
  bindToggle('#pn-txt-bold', 'textBold');
  bindToggle('#pn-txt-italic', 'textItalic');

  const close = () => overlay.remove();
  modal.querySelector('#pn-close-x').addEventListener('click', close);
  modal.querySelector('#pn-cancel').addEventListener('click', close);
  overlay.addEventListener('mousedown', e => {
    if (e.target === overlay) close();
  });

  modal.querySelector('#pn-ok').addEventListener('click', () => {
    pushDrawHistory(getActiveDrawingSymbol());
    const appliedStyle = readModalStyle();
    applyPriceNoteTemplateObj(drawing, appliedStyle);
    drawing.noteText = modal.querySelector('#pn-txt-area').value;

    const p1Price = parseFloat(modal.querySelector('#pn-p1-price').value);
    const p1Bar = parseFloat(modal.querySelector('#pn-p1-bar').value);
    const p2Price = parseFloat(modal.querySelector('#pn-p2-price').value);
    const p2Bar = parseFloat(modal.querySelector('#pn-p2-bar').value);
    const { series: pnSeries, timeScale: pnTs } = getDrawingContext();
    const pnCandles = getActiveDrawingCandles();
    if (drawing.p1) {
      if (Number.isFinite(p1Price)) {
        drawing.p1.price = p1Price;
        if (pnSeries && typeof pnSeries.priceToCoordinate === 'function') {
          const cy = pnSeries.priceToCoordinate(p1Price);
          if (cy != null && isFinite(cy)) drawing.p1.y = cy;
        }
      }
      if (Number.isFinite(p1Bar)) {
        setPointLogicalAnchor(drawing.p1, Math.round(p1Bar), pnCandles, pnTs);
      }
    }
    if (drawing.p2) {
      if (Number.isFinite(p2Price)) {
        drawing.p2.price = p2Price;
        if (pnSeries && typeof pnSeries.priceToCoordinate === 'function') {
          const cy = pnSeries.priceToCoordinate(p2Price);
          if (cy != null && isFinite(cy)) drawing.p2.y = cy;
        }
      }
      if (Number.isFinite(p2Bar)) {
        setPointLogicalAnchor(drawing.p2, p2Bar, pnCandles, pnTs);
      }
    }

    saveChartDrawings();
    redrawChartDrawings();
    updateFloatingToolbar();
    close();
  });

  modal.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
      if (tag === 'TEXTAREA' || tag === 'BUTTON') return;
      e.preventDefault();
      e.stopPropagation();
      modal.querySelector('#pn-ok').click();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });
}
window.openPriceNoteDialog = openPriceNoteDialog;

