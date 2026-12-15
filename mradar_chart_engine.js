// M.Radar Independent Charting Engine (v1.0.0)
// Drop-in, zero-dependency HTML5 Canvas charting platform replacing TradingView Lightweight Charts.
// Supports: Candles, OHLC Bars, Native Volume Candles, Histogram, Line, Multi-Scale Margins,
// Linear/Log/Percentage Scales, Crosshair Normal/Magnet, Markers, PriceLines, Pan/Zoom, Touch, Screenshot.

(function (global) {
  'use strict';

  const CrosshairMode = {
    Normal: 0,
    Magnet: 1,
  };

  const LineStyle = {
    Solid: 0,
    Dotted: 1,
    Dashed: 2,
    LargeDashed: 3,
    SparseDotted: 4,
  };

  function _clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function _isObj(x) {
    return x && typeof x === 'object' && !Array.isArray(x);
  }

  function _deepMerge(target, src) {
    if (!_isObj(src)) return target;
    const out = Object.assign({}, target);
    for (const k of Object.keys(src)) {
      if (_isObj(src[k]) && _isObj(target[k])) {
        out[k] = _deepMerge(target[k], src[k]);
      } else if (src[k] !== undefined) {
        out[k] = src[k];
      }
    }
    return out;
  }

  function _setLineDash(ctx, style) {
    switch (Number(style)) {
      case LineStyle.Dotted: ctx.setLineDash([2, 3]); break;
      case LineStyle.Dashed: ctx.setLineDash([5, 4]); break;
      case LineStyle.LargeDashed: ctx.setLineDash([9, 6]); break;
      case LineStyle.SparseDotted: ctx.setLineDash([2, 6]); break;
      default: ctx.setLineDash([]); break;
    }
  }

  function _formatPrice(p) {
    if (p == null || !isFinite(p)) return '';
    const abs = Math.abs(p);
    if (abs >= 10000) return p.toFixed(0);
    if (abs >= 1000) return p.toFixed(1);
    if (abs >= 1) return p.toFixed(2);
    if (abs >= 0.01) return p.toFixed(4);
    return p.toFixed(6);
  }

  function _niceStep(range, targetTicks) {
    if (!isFinite(range) || range <= 0) return 1;
    const rough = range / Math.max(1, targetTicks);
    const pow10 = Math.pow(10, Math.floor(Math.log10(rough)));
    const frac = rough / pow10;
    let nice;
    if (frac <= 1.5) nice = 1;
    else if (frac <= 3) nice = 2;
    else if (frac <= 7) nice = 5;
    else nice = 10;
    return nice * pow10;
  }

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function _formatTimeTick(tSec, isIntraday) {
    const d = new Date((tSec > 1e11 ? tSec : tSec * 1000));
    if (isNaN(d.getTime())) return '';
    if (isIntraday) {
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `${hh}:${mm}`;
    }
    const day = String(d.getDate()).padStart(2, '0');
    const mon = MONTHS[d.getMonth()];
    return `${day} ${mon}`;
  }

  function _formatCrosshairTime(tSec, isIntraday) {
    const d = new Date((tSec > 1e11 ? tSec : tSec * 1000));
    if (isNaN(d.getTime())) return '';
    const day = String(d.getDate()).padStart(2, '0');
    const mon = MONTHS[d.getMonth()];
    const yr = String(d.getFullYear()).slice(-2);
    if (isIntraday) {
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `${day} ${mon} '${yr} ${hh}:${mm}`;
    }
    return `${day} ${mon} '${yr}`;
  }

  function _normalizeTime(t) {
    if (typeof t === 'number') return t > 1e11 ? Math.floor(t / 1000) : Math.floor(t);
    if (typeof t === 'string') {
      const ms = Date.parse(t);
      return isNaN(ms) ? 0 : Math.floor(ms / 1000);
    }
    if (t && typeof t === 'object' && t.year) {
      return Math.floor(Date.UTC(t.year, (t.month || 1) - 1, t.day || 1) / 1000);
    }
    return 0;
  }

  // ── Price Scale Model ───────────────────────────────────────────────────
  class MradarPriceScale {
    constructor(id, opts) {
      this.id = id;
      this.options = _deepMerge({
        visible: id === 'right',
        autoScale: true,
        mode: 'normal', // 'normal' | 'logarithmic' | 'percentage'
        borderColor: 'rgba(255,255,255,0.08)',
        scaleMargins: { top: 0.08, bottom: 0.22 },
        alignLabels: true,
      }, opts || {});
      this._min = 0;
      this._max = 100;
      this._manualMin = null;
      this._manualMax = null;
      this._width = this.options.visible ? 62 : 0;
      this._basePrice = 100;
    }

    applyOptions(opts) {
      this.options = _deepMerge(this.options, opts || {});
      if (opts && opts.autoScale === true) {
        this._manualMin = null;
        this._manualMax = null;
      }
      this._width = this.options.visible ? 62 : 0;
    }

    width() {
      return this.options.visible ? this._width : 0;
    }

    _toInternal(price) {
      if (this.options.mode === 'logarithmic') {
        return price > 0 ? Math.log10(price) : 0;
      }
      if (this.options.mode === 'percentage') {
        const base = this._basePrice || 1;
        return ((price - base) / base) * 100;
      }
      return price;
    }

    _fromInternal(val) {
      if (this.options.mode === 'logarithmic') {
        return Math.pow(10, val);
      }
      if (this.options.mode === 'percentage') {
        const base = this._basePrice || 1;
        return base * (1 + val / 100);
      }
      return val;
    }

    priceToCoordinate(price, plotH) {
      if (price == null || !isFinite(price) || plotH <= 0) return null;
      const topM = _clamp(this.options.scaleMargins?.top ?? 0.08, 0, 0.9);
      const botM = _clamp(this.options.scaleMargins?.bottom ?? 0.22, 0, 0.9);
      const usableH = Math.max(4, plotH * (1 - topM - botM));
      const topY = plotH * topM;

      const vMin = this._toInternal(this._min);
      const vMax = this._toInternal(this._max);
      const span = vMax - vMin;
      if (!isFinite(span) || span <= 0) return topY + usableH / 2;

      const v = this._toInternal(price);
      return topY + ((vMax - v) / span) * usableH;
    }

    coordinateToPrice(y, plotH) {
      if (y == null || !isFinite(y) || plotH <= 0) return null;
      const topM = _clamp(this.options.scaleMargins?.top ?? 0.08, 0, 0.9);
      const botM = _clamp(this.options.scaleMargins?.bottom ?? 0.22, 0, 0.9);
      const usableH = Math.max(4, plotH * (1 - topM - botM));
      const topY = plotH * topM;

      const vMin = this._toInternal(this._min);
      const vMax = this._toInternal(this._max);
      const span = vMax - vMin;
      if (!isFinite(span) || span <= 0) return this._min;

      const v = vMax - ((y - topY) / usableH) * span;
      return this._fromInternal(v);
    }
  }

  // ── Series Model ────────────────────────────────────────────────────────
  class MradarSeries {
    constructor(chart, type, opts) {
      this._chart = chart;
      this.type = type; // 'candlestick' | 'bar' | 'histogram' | 'line' | 'area'
      this.options = Object.assign({
        priceScaleId: 'right',
        visible: true,
        priceLineVisible: true,
        lastValueVisible: true,
        upColor: '#26a69a',
        downColor: '#ef5350',
        wickUpColor: '#26a69a',
        wickDownColor: '#ef5350',
        borderVisible: false,
        borderUpColor: '#26a69a',
        borderDownColor: '#ef5350',
        thinBars: true,
        color: '#38bdf8',
        lineWidth: 1.5,
        lineStyle: LineStyle.Solid,
        volumeScaledWidth: false,
      }, opts || {});
      this._data = [];
      this._timeToIdx = new Map();
      this._priceLines = [];
      this._markers = [];
    }

    applyOptions(opts) {
      Object.assign(this.options, opts || {});
      this._chart._requestDraw();
    }

    setData(data) {
      const arr = Array.isArray(data) ? data : [];
      this._data = arr.map(d => {
        const t = _normalizeTime(d.time);
        return Object.assign({}, d, { time: t });
      });
      this._timeToIdx.clear();
      for (let i = 0; i < this._data.length; i++) {
        this._timeToIdx.set(this._data[i].time, i);
      }
      if (this.options.priceScaleId === 'right' && this._data.length > 0 && !this._chart._isMasterSeriesSet) {
        this._chart._setMasterSeries(this);
      }
      this._chart._onSeriesDataChanged(this);
    }

    update(bar) {
      if (!bar) return;
      const t = _normalizeTime(bar.time);
      const norm = Object.assign({}, bar, { time: t });
      const idx = this._timeToIdx.get(t);
      if (idx != null) {
        this._data[idx] = norm;
      } else {
        this._data.push(norm);
        this._timeToIdx.set(t, this._data.length - 1);
      }
      this._chart._onSeriesDataChanged(this);
    }

    priceToCoordinate(price) {
      const ps = this._chart._getOrCreatePriceScale(this.options.priceScaleId || 'right');
      return ps.priceToCoordinate(price, this._chart._plotH);
    }

    coordinateToPrice(y) {
      const ps = this._chart._getOrCreatePriceScale(this.options.priceScaleId || 'right');
      return ps.coordinateToPrice(y, this._chart._plotH);
    }

    createPriceLine(opts) {
      const line = Object.assign({
        price: 0,
        color: '#38bdf8',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: '',
      }, opts || {});
      line.applyOptions = (o) => { Object.assign(line, o || {}); this._chart._requestDraw(); };
      this._priceLines.push(line);
      this._chart._requestDraw();
      return line;
    }

    removePriceLine(line) {
      const idx = this._priceLines.indexOf(line);
      if (idx >= 0) {
        this._priceLines.splice(idx, 1);
        this._chart._requestDraw();
      }
    }

    setMarkers(markers) {
      this._markers = Array.isArray(markers) ? markers.slice() : [];
      this._chart._requestDraw();
    }
  }

  // ── Time Scale Model ────────────────────────────────────────────────────
  class MradarTimeScale {
    constructor(chart, opts) {
      this._chart = chart;
      this.options = Object.assign({
        borderColor: 'rgba(255,255,255,0.08)',
        timeVisible: false,
        secondsVisible: false,
        rightOffset: 5,
        barSpacing: 8,
      }, opts || {});
      this._rightOffset = Number(this.options.rightOffset) || 5;
      this._barSpacing = Number(this.options.barSpacing) || 8;
      this._listeners = new Set();
      this._height = 26;
    }

    applyOptions(opts) {
      Object.assign(this.options, opts || {});
      if (opts && opts.rightOffset != null) {
        this._rightOffset = Math.max(0, Number(opts.rightOffset));
      }
      this._chart._requestDraw();
    }

    height() {
      return this._height;
    }

    _getMasterLen() {
      const m = this._chart._masterSeries;
      return m && m._data ? m._data.length : 0;
    }

    getVisibleLogicalRange() {
      const len = this._getMasterLen();
      if (len === 0) return { from: 0, to: 10 };
      const plotW = Math.max(10, this._chart._plotW);
      const visibleBars = plotW / Math.max(1.5, this._barSpacing);
      const to = (len - 1) + this._rightOffset;
      const from = to - visibleBars;
      return { from, to };
    }

    setVisibleLogicalRange(range) {
      if (!range || !isFinite(range.from) || !isFinite(range.to)) return;
      const len = this._getMasterLen();
      if (len === 0) return;
      const span = Math.max(4, range.to - range.from);
      const plotW = Math.max(10, this._chart._plotW);
      this._barSpacing = _clamp(plotW / span, 0.75, 80);
      this._rightOffset = range.to - (len - 1);
      this._notifyRangeChange();
      this._chart._requestDraw();
    }

    fitContent() {
      const len = this._getMasterLen();
      if (len === 0) return;
      const plotW = Math.max(10, this._chart._plotW);
      const rightPad = Math.max(2, Number(this.options.rightOffset) || 5);
      const span = Math.max(10, len + rightPad);
      this._barSpacing = _clamp(plotW / span, 0.75, 45);
      this._rightOffset = rightPad;
      this._notifyRangeChange();
      this._chart._requestDraw();
    }

    logicalToCoordinate(logical) {
      if (logical == null || !isFinite(logical)) return null;
      const range = this.getVisibleLogicalRange();
      const plotW = Math.max(10, this._chart._plotW);
      return plotW - (range.to - logical) * this._barSpacing;
    }

    coordinateToLogical(x) {
      if (x == null || !isFinite(x)) return null;
      const range = this.getVisibleLogicalRange();
      const plotW = Math.max(10, this._chart._plotW);
      return range.to - (plotW - x) / this._barSpacing;
    }

    timeToCoordinate(time) {
      const m = this._chart._masterSeries;
      if (!m || !m._data || !m._data.length) return null;
      const t = _normalizeTime(time);
      let idx = m._timeToIdx.get(t);
      if (idx == null) {
        // Binary search nearest
        const arr = m._data;
        let lo = 0, hi = arr.length - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (arr[mid].time === t) { idx = mid; break; }
          if (arr[mid].time < t) lo = mid + 1;
          else hi = mid - 1;
        }
        if (idx == null) {
          if (t < arr[0].time) return this.logicalToCoordinate(0 - (arr[0].time - t) / 86400);
          if (t > arr[arr.length - 1].time) return this.logicalToCoordinate(arr.length - 1 + (t - arr[arr.length - 1].time) / 86400);
          idx = lo;
        }
      }
      return this.logicalToCoordinate(idx);
    }

    coordinateToTime(x) {
      const m = this._chart._masterSeries;
      if (!m || !m._data || !m._data.length) return null;
      const logical = this.coordinateToLogical(x);
      if (logical == null) return null;
      const idx = _clamp(Math.round(logical), 0, m._data.length - 1);
      return m._data[idx] ? m._data[idx].time : null;
    }

    subscribeVisibleLogicalRangeChange(cb) {
      if (typeof cb === 'function') this._listeners.add(cb);
    }

    unsubscribeVisibleLogicalRangeChange(cb) {
      this._listeners.delete(cb);
    }

    _notifyRangeChange() {
      const range = this.getVisibleLogicalRange();
      this._listeners.forEach(cb => {
        try { cb(range); } catch (e) {}
      });
    }
  }

  // ── Main Chart Instance ─────────────────────────────────────────────────
  class MradarChart {
    constructor(container, opts) {
      this._isMradarEngine = true;
      this._container = container;
      this._options = _deepMerge({
        width: container.clientWidth || 400,
        height: container.clientHeight || 300,
        layout: {
          background: { color: '#090b10' },
          textColor: '#94a3b8',
          fontFamily: "'Inter', sans-serif",
          fontSize: 10,
        },
        grid: {
          vertLines: { visible: true, color: 'rgba(255,255,255,0.04)' },
          horzLines: { visible: true, color: 'rgba(255,255,255,0.04)' },
        },
        crosshair: {
          mode: CrosshairMode.Normal,
          vertLine: { color: 'rgba(91,163,245,0.4)', width: 1, style: LineStyle.Dashed },
          horzLine: { color: 'rgba(91,163,245,0.4)', width: 1, style: LineStyle.Dashed },
        },
        rightPriceScale: {
          visible: true,
          autoScale: true,
          borderColor: 'rgba(255,255,255,0.08)',
          scaleMargins: { top: 0.08, bottom: 0.22 },
        },
        timeScale: {
          borderColor: 'rgba(255,255,255,0.08)',
          timeVisible: false,
          secondsVisible: false,
          rightOffset: 5,
        },
      }, opts || {});

      this._series = [];
      this._masterSeries = null;
      this._isMasterSeriesSet = false;
      this._priceScales = new Map();
      this._priceScales.set('right', new MradarPriceScale('right', this._options.rightPriceScale));
      this._timeScale = new MradarTimeScale(this, this._options.timeScale);

      this._crosshairListeners = new Set();
      this._dblClickListeners = new Set();
      this._mouseX = null;
      this._mouseY = null;
      this._hoverIdx = null;
      this._rafId = null;
      this._destroyed = false;

      this._width = Math.max(10, Number(this._options.width) || container.clientWidth || 400);
      this._height = Math.max(10, Number(this._options.height) || container.clientHeight || 300);
      this._plotW = this._width - this._priceScales.get('right').width();
      this._plotH = this._height - this._timeScale.height();

      this._initDom();
      this._bindEvents();
      this._requestDraw();
    }

    _initDom() {
      this._root = document.createElement('div');
      this._root.className = 'mradar-chart-root';
      this._root.style.cssText = `position:relative;width:${this._width}px;height:${this._height}px;overflow:hidden;user-select:none;touch-action:none;`;

      this._canvas = document.createElement('canvas');
      this._canvas.style.cssText = 'position:absolute;left:0;top:0;display:block;';
      this._root.appendChild(this._canvas);
      this._container.appendChild(this._root);
      this._syncCanvasDpr();
    }

    _syncCanvasDpr() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this._dpr = dpr;
      this._canvas.width = Math.round(this._width * dpr);
      this._canvas.height = Math.round(this._height * dpr);
      this._canvas.style.width = this._width + 'px';
      this._canvas.style.height = this._height + 'px';
      this._root.style.width = this._width + 'px';
      this._root.style.height = this._height + 'px';
      const rightW = this._priceScales.get('right').width();
      const timeH = this._timeScale.height();
      this._plotW = Math.max(10, this._width - rightW);
      this._plotH = Math.max(10, this._height - timeH);
    }

    _getOrCreatePriceScale(id) {
      const key = id || 'right';
      if (!this._priceScales.has(key)) {
        this._priceScales.set(key, new MradarPriceScale(key, { visible: false }));
      }
      return this._priceScales.get(key);
    }

    _setMasterSeries(s) {
      this._masterSeries = s;
      this._isMasterSeriesSet = true;
    }

    _onSeriesDataChanged(s) {
      if (!this._masterSeries && s._data.length > 0) {
        this._masterSeries = s;
      }
      this._requestDraw();
    }

    applyOptions(opts) {
      if (!opts) return;
      this._options = _deepMerge(this._options, opts);
      if (opts.width != null || opts.height != null) {
        this._width = Math.max(10, Number(opts.width != null ? opts.width : this._width));
        this._height = Math.max(10, Number(opts.height != null ? opts.height : this._height));
      }
      if (opts.rightPriceScale) {
        this._priceScales.get('right').applyOptions(opts.rightPriceScale);
      }
      if (opts.timeScale) {
        this._timeScale.applyOptions(opts.timeScale);
      }
      this._syncCanvasDpr();
      this._requestDraw();
    }

    resize(width, height) {
      this.applyOptions({ width, height });
    }

    priceScale(id) {
      return this._getOrCreatePriceScale(id || 'right');
    }

    timeScale() {
      return this._timeScale;
    }

    addCandlestickSeries(opts) {
      const s = new MradarSeries(this, 'candlestick', opts);
      this._series.push(s);
      if (!this._masterSeries) this._masterSeries = s;
      return s;
    }

    addBarSeries(opts) {
      const s = new MradarSeries(this, 'bar', opts);
      this._series.push(s);
      if (!this._masterSeries) this._masterSeries = s;
      return s;
    }

    addHistogramSeries(opts) {
      const s = new MradarSeries(this, 'histogram', opts);
      this._series.push(s);
      return s;
    }

    addLineSeries(opts) {
      const s = new MradarSeries(this, 'line', opts);
      this._series.push(s);
      return s;
    }

    addAreaSeries(opts) {
      const s = new MradarSeries(this, 'area', opts);
      this._series.push(s);
      return s;
    }

    subscribeCrosshairMove(cb) {
      if (typeof cb === 'function') this._crosshairListeners.add(cb);
    }

    unsubscribeCrosshairMove(cb) {
      this._crosshairListeners.delete(cb);
    }

    subscribeDblClick(cb) {
      if (typeof cb === 'function') this._dblClickListeners.add(cb);
    }

    unsubscribeDblClick(cb) {
      this._dblClickListeners.delete(cb);
    }

    takeScreenshot() {
      this._render();
      const out = document.createElement('canvas');
      out.width = this._canvas.width;
      out.height = this._canvas.height;
      const octx = out.getContext('2d');
      octx.drawImage(this._canvas, 0, 0);
      return out;
    }

    remove() {
      this._destroyed = true;
      if (this._rafId) cancelAnimationFrame(this._rafId);
      if (this._unbindEvents) this._unbindEvents();
      if (this._root && this._root.parentNode) {
        this._root.parentNode.removeChild(this._root);
      }
      this._series = [];
      this._crosshairListeners.clear();
      this._dblClickListeners.clear();
    }

    _requestDraw() {
      if (this._destroyed || this._rafId) return;
      this._rafId = requestAnimationFrame(() => {
        this._rafId = null;
        if (!this._destroyed) this._render();
      });
    }

    // ── Interaction (Pan, Zoom, Axis Drag, Crosshair, Touch) ─────────────
    _bindEvents() {
      let dragMode = null; // 'pan' | 'price_scale' | 'time_scale'
      let startX = 0;
      let startY = 0;
      let startRange = null;
      let startScaleMin = 0;
      let startScaleMax = 0;
      let vertPanActive = false;
      let pinchStartDist = 0;
      let pinchStartSpacing = 8;

      const getLocalPos = (clientX, clientY) => {
        const rect = this._root.getBoundingClientRect();
        return { x: clientX - rect.left, y: clientY - rect.top };
      };

      const applyVerticalPan = (dy) => {
        const ps = this._priceScales.get('right');
        if (!ps || this._plotH <= 0) return;
        if (!vertPanActive) {
          if (!ps.options.autoScale || Math.abs(dy) >= 5) {
            vertPanActive = true;
            ps.options.autoScale = false;
          } else {
            return;
          }
        }
        const topM = _clamp(ps.options.scaleMargins?.top ?? 0.08, 0, 0.9);
        const botM = _clamp(ps.options.scaleMargins?.bottom ?? 0.22, 0, 0.9);
        const usableH = Math.max(4, this._plotH * (1 - topM - botM));
        const vMin = ps._toInternal(startScaleMin);
        const vMax = ps._toInternal(startScaleMax);
        const vSpan = vMax - vMin;
        if (!isFinite(vSpan) || vSpan <= 0) return;
        const dVal = (dy / usableH) * vSpan;
        ps._manualMin = ps._fromInternal(vMin + dVal);
        ps._manualMax = ps._fromInternal(vMax + dVal);
      };

      const onMouseDown = (e) => {
        if (e.button !== 0) return;
        const pos = getLocalPos(e.clientX, e.clientY);
        startX = pos.x;
        startY = pos.y;
        startRange = this._timeScale.getVisibleLogicalRange();

        if (pos.x > this._plotW && pos.y <= this._plotH) {
          dragMode = 'price_scale';
          const ps = this._priceScales.get('right');
          ps.options.autoScale = false;
          startScaleMin = ps._min;
          startScaleMax = ps._max;
        } else if (pos.y > this._plotH && pos.x <= this._plotW) {
          dragMode = 'time_scale';
        } else if (pos.x <= this._plotW && pos.y <= this._plotH) {
          dragMode = 'pan';
          const ps = this._priceScales.get('right');
          startScaleMin = ps ? ps._min : 0;
          startScaleMax = ps ? ps._max : 100;
          vertPanActive = ps ? !ps.options.autoScale : false;
          this._root.style.cursor = 'grabbing';
        }
      };

      const onMouseMove = (e) => {
        const pos = getLocalPos(e.clientX, e.clientY);
        if (dragMode === 'pan' && startRange) {
          const dx = pos.x - startX;
          const dBars = dx / Math.max(1.5, this._timeScale._barSpacing);
          this._timeScale._rightOffset = (startRange.to - (this._timeScale._getMasterLen() - 1)) - dBars;
          applyVerticalPan(pos.y - startY);
          this._timeScale._notifyRangeChange();
          this._requestDraw();
        } else if (dragMode === 'price_scale') {
          const dy = pos.y - startY;
          const ps = this._priceScales.get('right');
          const factor = Math.exp(dy * 0.005);
          const vMin = ps._toInternal(startScaleMin);
          const vMax = ps._toInternal(startScaleMax);
          const mid = (vMin + vMax) / 2;
          const half = Math.max(1e-9, ((vMax - vMin) / 2) * factor);
          ps._manualMin = ps._fromInternal(mid - half);
          ps._manualMax = ps._fromInternal(mid + half);
          this._requestDraw();
        } else if (dragMode === 'time_scale' && startRange) {
          const dx = pos.x - startX;
          const factor = Math.exp(-dx * 0.005);
          const oldSpan = startRange.to - startRange.from;
          const newSpan = _clamp(oldSpan * factor, 6, Math.max(500, this._timeScale._getMasterLen() * 2));
          this._timeScale.setVisibleLogicalRange({ from: startRange.to - newSpan, to: startRange.to });
        }

        // Crosshair update
        if (pos.x >= 0 && pos.x <= this._plotW && pos.y >= 0 && pos.y <= this._plotH) {
          this._mouseX = pos.x;
          this._mouseY = pos.y;
          this._root.style.cursor = dragMode === 'pan' ? 'grabbing' : 'crosshair';
        } else {
          this._mouseX = null;
          this._mouseY = null;
          if (!dragMode) {
            this._root.style.cursor = pos.x > this._plotW ? 'ns-resize' : (pos.y > this._plotH ? 'ew-resize' : 'default');
          }
        }
        this._emitCrosshair();
        this._requestDraw();
      };

      const onMouseUp = () => {
        if (dragMode) {
          dragMode = null;
          this._root.style.cursor = 'crosshair';
        }
      };

      const onMouseLeave = () => {
        if (!dragMode) {
          this._mouseX = null;
          this._mouseY = null;
          this._emitCrosshair();
          this._requestDraw();
        }
      };

      const onWheel = (e) => {
        e.preventDefault();
        const pos = getLocalPos(e.clientX, e.clientY);
        if (pos.x > this._plotW) return;
        const m = this._masterSeries;
        if (!m || !m._data.length) return;

        const anchorLogical = this._timeScale.coordinateToLogical(pos.x);
        const zoomFactor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        const oldSpacing = this._timeScale._barSpacing;
        const newSpacing = _clamp(oldSpacing * zoomFactor, 0.75, 80);
        if (newSpacing === oldSpacing) return;

        this._timeScale._barSpacing = newSpacing;
        if (anchorLogical != null && isFinite(anchorLogical)) {
          const newTo = anchorLogical + (this._plotW - pos.x) / newSpacing;
          this._timeScale._rightOffset = newTo - (m._data.length - 1);
        }
        this._timeScale._notifyRangeChange();
        this._emitCrosshair();
        this._requestDraw();
      };

      const onDblClick = (e) => {
        const pos = getLocalPos(e.clientX, e.clientY);
        const ps = this._priceScales.get('right');
        ps.applyOptions({ autoScale: true });
        if (pos.x <= this._plotW) {
          this._dblClickListeners.forEach(cb => {
            try { cb({ point: pos }); } catch (err) {}
          });
        }
        this._requestDraw();
      };

      const onTouchStart = (e) => {
        if (e.touches.length === 1) {
          const pos = getLocalPos(e.touches[0].clientX, e.touches[0].clientY);
          dragMode = 'pan';
          startX = pos.x;
          startY = pos.y;
          startRange = this._timeScale.getVisibleLogicalRange();
          const ps = this._priceScales.get('right');
          startScaleMin = ps ? ps._min : 0;
          startScaleMax = ps ? ps._max : 100;
          vertPanActive = ps ? !ps.options.autoScale : false;
          this._mouseX = pos.x;
          this._mouseY = pos.y;
          this._emitCrosshair();
          this._requestDraw();
        } else if (e.touches.length === 2) {
          dragMode = 'pinch';
          pinchStartDist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
          pinchStartSpacing = this._timeScale._barSpacing;
        }
      };

      const onTouchMove = (e) => {
        if (e.touches.length === 1 && dragMode === 'pan' && startRange) {
          e.preventDefault();
          const pos = getLocalPos(e.touches[0].clientX, e.touches[0].clientY);
          const dx = pos.x - startX;
          const dBars = dx / Math.max(1.5, this._timeScale._barSpacing);
          this._timeScale._rightOffset = (startRange.to - (this._timeScale._getMasterLen() - 1)) - dBars;
          applyVerticalPan(pos.y - startY);
          this._mouseX = pos.x;
          this._mouseY = pos.y;
          this._timeScale._notifyRangeChange();
          this._emitCrosshair();
          this._requestDraw();
        } else if (e.touches.length === 2 && dragMode === 'pinch' && pinchStartDist > 0) {
          e.preventDefault();
          const dist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
          this._timeScale._barSpacing = _clamp(pinchStartSpacing * (dist / pinchStartDist), 1.5, 80);
          this._timeScale._notifyRangeChange();
          this._requestDraw();
        }
      };

      const onTouchEnd = () => { dragMode = null; };

      this._root.addEventListener('mousedown', onMouseDown);
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
      this._root.addEventListener('mouseleave', onMouseLeave);
      this._root.addEventListener('wheel', onWheel, { passive: false });
      this._root.addEventListener('dblclick', onDblClick);
      this._root.addEventListener('touchstart', onTouchStart, { passive: true });
      this._root.addEventListener('touchmove', onTouchMove, { passive: false });
      window.addEventListener('touchend', onTouchEnd);

      this._unbindEvents = () => {
        this._root.removeEventListener('mousedown', onMouseDown);
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        this._root.removeEventListener('mouseleave', onMouseLeave);
        this._root.removeEventListener('wheel', onWheel);
        this._root.removeEventListener('dblclick', onDblClick);
        this._root.removeEventListener('touchstart', onTouchStart);
        this._root.removeEventListener('touchmove', onTouchMove);
        window.removeEventListener('touchend', onTouchEnd);
      };
    }

    _emitCrosshair() {
      if (this._crosshairListeners.size === 0) return;
      const m = this._masterSeries;
      if (this._mouseX == null || this._mouseY == null || !m || !m._data.length) {
        this._hoverIdx = null;
        const emptyParam = { time: undefined, point: undefined, seriesData: new Map(), seriesPrices: new Map() };
        this._crosshairListeners.forEach(cb => { try { cb(emptyParam); } catch (e) {} });
        return;
      }

      const logical = this._timeScale.coordinateToLogical(this._mouseX);
      const idx = Math.round(logical);
      if (idx < 0 || idx >= m._data.length) {
        this._hoverIdx = null;
        const outParam = { time: undefined, point: { x: this._mouseX, y: this._mouseY }, seriesData: new Map(), seriesPrices: new Map() };
        this._crosshairListeners.forEach(cb => { try { cb(outParam); } catch (e) {} });
        return;
      }

      this._hoverIdx = idx;
      const t = m._data[idx].time;
      const dataMap = new Map();
      for (const s of this._series) {
        const sIdx = s._timeToIdx.get(t);
        if (sIdx != null) {
          dataMap.set(s, s._data[sIdx]);
        }
      }
      const param = {
        time: t,
        logical: idx,
        point: { x: this._mouseX, y: this._mouseY },
        seriesData: dataMap,
        seriesPrices: dataMap,
      };
      this._crosshairListeners.forEach(cb => { try { cb(param); } catch (e) {} });
    }

    // ── Auto-Scale & Rendering Pipeline ───────────────────────────────────
    _computeScales(fromIdx, toIdx) {
      const scaleExtents = new Map();
      for (const s of this._series) {
        if (!s.options.visible || !s._data.length) continue;
        const scaleId = s.options.priceScaleId || 'right';
        const ps = this._getOrCreatePriceScale(scaleId);
        if (!ps.options.autoScale && ps._manualMin != null && ps._manualMax != null) {
          ps._min = ps._manualMin;
          ps._max = ps._manualMax;
          continue;
        }
        let ext = scaleExtents.get(scaleId);
        if (!ext) {
          ext = { min: Infinity, max: -Infinity, hasHist: false, firstClose: null };
          scaleExtents.set(scaleId, ext);
        }

        const m = this._masterSeries;
        const startT = m && m._data[fromIdx] ? m._data[fromIdx].time : -Infinity;
        const endT = m && m._data[toIdx] ? m._data[toIdx].time : Infinity;

        for (let i = 0; i < s._data.length; i++) {
          const d = s._data[i];
          if (d.time < startT || d.time > endT) continue;
          if (s.type === 'candlestick' || s.type === 'bar') {
            if (d.low < ext.min) ext.min = d.low;
            if (d.high > ext.max) ext.max = d.high;
            if (ext.firstClose == null) ext.firstClose = d.close;
          } else if (s.type === 'histogram') {
            ext.hasHist = true;
            if (0 < ext.min) ext.min = 0;
            if (d.value > ext.max) ext.max = d.value;
            if (d.value < ext.min) ext.min = d.value;
          } else {
            if (d.value != null && isFinite(d.value)) {
              if (d.value < ext.min) ext.min = d.value;
              if (d.value > ext.max) ext.max = d.value;
              if (ext.firstClose == null) ext.firstClose = d.value;
            }
          }
        }
      }

      scaleExtents.forEach((ext, scaleId) => {
        const ps = this._getOrCreatePriceScale(scaleId);
        if (!isFinite(ext.min) || !isFinite(ext.max)) {
          ps._min = 0;
          ps._max = 100;
          return;
        }
        if (ext.firstClose != null) ps._basePrice = ext.firstClose;
        if (ext.min === ext.max) {
          const pad = Math.abs(ext.min) * 0.05 || 1;
          ps._min = ext.min - pad;
          ps._max = ext.max + pad;
        } else {
          ps._min = ext.min;
          ps._max = ext.max;
        }
      });
    }

    _render() {
      const ctx = this._canvas.getContext('2d');
      if (!ctx) return;

      const W = this._width;
      const H = this._height;
      const plotW = this._plotW;
      const plotH = this._plotH;
      const dpr = this._dpr || 1;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 1. Background
      const bg = (this._options.layout && this._options.layout.background && this._options.layout.background.color) || '#090b10';
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      const m = this._masterSeries;
      const len = m && m._data ? m._data.length : 0;
      const visRange = this._timeScale.getVisibleLogicalRange();
      const fromIdx = len ? _clamp(Math.floor(visRange.from) - 1, 0, len - 1) : 0;
      const toIdx = len ? _clamp(Math.ceil(visRange.to) + 1, 0, len - 1) : 0;

      if (len > 0) {
        this._computeScales(fromIdx, toIdx);
      }

      const rightPs = this._priceScales.get('right');
      const fontFamily = (this._options.layout && this._options.layout.fontFamily) || "'Inter', sans-serif";
      const fontSize = (this._options.layout && this._options.layout.fontSize) || 10;
      const textColor = (this._options.layout && this._options.layout.textColor) || '#94a3b8';
      const isIntraday = Boolean(this._timeScale.options.timeVisible);

      // 2. Grid lines (clipped to plot area)
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, plotW, plotH);
      ctx.clip();

      const horzGrid = this._options.grid && this._options.grid.horzLines;
      const vertGrid = this._options.grid && this._options.grid.vertLines;

      // Compute price ticks
      const priceTicks = [];
      if (len > 0) {
        const pTop = rightPs.coordinateToPrice(12, plotH);
        const pBot = rightPs.coordinateToPrice(plotH - 12, plotH);
        if (pTop != null && pBot != null && pTop > pBot) {
          const step = _niceStep(pTop - pBot, Math.max(3, Math.floor(plotH / 52)));
          const firstTick = Math.ceil(pBot / step) * step;
          for (let p = firstTick; p <= pTop + step * 0.001; p += step) {
            const y = rightPs.priceToCoordinate(p, plotH);
            if (y != null && y >= 6 && y <= plotH - 6) {
              priceTicks.push({ p, y });
            }
          }
        }
      }

      if (horzGrid && horzGrid.visible !== false && priceTicks.length) {
        ctx.strokeStyle = horzGrid.color || 'rgba(255,255,255,0.04)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const tk of priceTicks) {
          const py = Math.round(tk.y) + 0.5;
          ctx.moveTo(0, py);
          ctx.lineTo(plotW, py);
        }
        ctx.stroke();
      }

      // Compute time ticks
      const timeTicks = [];
      if (len > 0) {
        const barStep = Math.max(1, Math.ceil(85 / Math.max(1.5, this._timeScale._barSpacing)));
        const firstTIdx = Math.max(0, Math.floor(fromIdx / barStep) * barStep);
        for (let i = firstTIdx; i <= toIdx; i += barStep) {
          const x = this._timeScale.logicalToCoordinate(i);
          if (x != null && x >= 15 && x <= plotW - 15) {
            timeTicks.push({ x, time: m._data[i].time });
          }
        }
      }

      if (vertGrid && vertGrid.visible !== false && timeTicks.length) {
        ctx.strokeStyle = vertGrid.color || 'rgba(255,255,255,0.04)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const tk of timeTicks) {
          const px = Math.round(tk.x) + 0.5;
          ctx.moveTo(px, 0);
          ctx.lineTo(px, plotH);
        }
        ctx.stroke();
      }

      // 3. Render Series (histograms first, then lines/areas, then candles/bars on top)
      const orderWeight = { histogram: 0, area: 1, line: 2, bar: 3, candlestick: 4 };
      const sortedSeries = this._series.slice().sort((a, b) => (orderWeight[a.type] || 2) - (orderWeight[b.type] || 2));

      for (const s of sortedSeries) {
        if (!s.options.visible || !s._data.length) continue;
        this._renderSeries(ctx, s, fromIdx, toIdx, plotW, plotH);
      }

      // 4. Price Lines
      for (const s of this._series) {
        if (!s.options.visible) continue;
        const ps = this._getOrCreatePriceScale(s.options.priceScaleId || 'right');
        for (const pl of s._priceLines) {
          const y = ps.priceToCoordinate(pl.price, plotH);
          if (y == null || y < 0 || y > plotH) continue;
          ctx.save();
          ctx.strokeStyle = pl.color || '#38bdf8';
          ctx.lineWidth = pl.lineWidth || 1;
          _setLineDash(ctx, pl.lineStyle);
          ctx.beginPath();
          const py = Math.round(y) + 0.5;
          ctx.moveTo(0, py);
          ctx.lineTo(plotW, py);
          ctx.stroke();
          ctx.restore();
        }
        // Last Price Line
        if (s.options.priceLineVisible && (s.type === 'candlestick' || s.type === 'bar') && s._data.length) {
          const last = s._data[s._data.length - 1];
          const y = ps.priceToCoordinate(last.close, plotH);
          if (y != null && y >= 0 && y <= plotH) {
            const isUp = last.close >= last.open;
            const col = isUp ? (s.options.upColor || '#26a69a') : (s.options.downColor || '#ef5350');
            ctx.save();
            ctx.strokeStyle = col;
            ctx.lineWidth = 1;
            ctx.setLineDash([2, 2]);
            ctx.beginPath();
            const py = Math.round(y) + 0.5;
            ctx.moveTo(0, py);
            ctx.lineTo(plotW, py);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // 5. Markers
      for (const s of this._series) {
        if (!s.options.visible || !s._markers.length || !s._data.length) continue;
        this._renderMarkers(ctx, s, plotW, plotH);
      }

      // 6. Crosshair Lines
      let chPrice = null;
      let chTime = null;
      let chY = null;
      let chX = null;
      if (this._mouseX != null && this._mouseY != null && this._mouseX <= plotW && this._mouseY <= plotH) {
        chX = this._mouseX;
        chY = this._mouseY;
        if (len > 0 && this._hoverIdx != null && m._data[this._hoverIdx]) {
          const hoveredBar = m._data[this._hoverIdx];
          const snappedX = this._timeScale.logicalToCoordinate(this._hoverIdx);
          if (snappedX != null) chX = snappedX;
          chTime = hoveredBar.time;

          if (this._options.crosshair && this._options.crosshair.mode === CrosshairMode.Magnet) {
            const cands = [hoveredBar.open, hoveredBar.high, hoveredBar.low, hoveredBar.close].filter(v => v != null);
            let bestP = cands[0];
            let bestD = Infinity;
            for (const cp of cands) {
              const cy = rightPs.priceToCoordinate(cp, plotH);
              if (cy != null && Math.abs(cy - chY) < bestD) {
                bestD = Math.abs(cy - chY);
                bestP = cp;
              }
            }
            if (bestP != null) {
              chPrice = bestP;
              chY = rightPs.priceToCoordinate(bestP, plotH);
            }
          }
        }
        if (chPrice == null) chPrice = rightPs.coordinateToPrice(chY, plotH);

        const chOpts = this._options.crosshair || {};
        const vLine = chOpts.vertLine || {};
        const hLine = chOpts.horzLine || {};

        ctx.save();
        ctx.strokeStyle = vLine.color || 'rgba(91,163,245,0.4)';
        ctx.lineWidth = vLine.width || 1;
        _setLineDash(ctx, vLine.style != null ? vLine.style : LineStyle.Dashed);
        ctx.beginPath();
        ctx.moveTo(Math.round(chX) + 0.5, 0);
        ctx.lineTo(Math.round(chX) + 0.5, plotH);
        ctx.stroke();

        ctx.strokeStyle = hLine.color || 'rgba(91,163,245,0.4)';
        ctx.lineWidth = hLine.width || 1;
        _setLineDash(ctx, hLine.style != null ? hLine.style : LineStyle.Dashed);
        ctx.beginPath();
        ctx.moveTo(0, Math.round(chY) + 0.5);
        ctx.lineTo(plotW, Math.round(chY) + 0.5);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore(); // end plot clip

      // 7. Right Price Scale Axis
      if (rightPs.options.visible !== false) {
        const axisX = plotW;
        const axisW = W - plotW;
        ctx.strokeStyle = rightPs.options.borderColor || 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(axisX) + 0.5, 0);
        ctx.lineTo(Math.round(axisX) + 0.5, plotH);
        ctx.stroke();

        ctx.font = `${fontSize}px ${fontFamily}`;
        ctx.fillStyle = textColor;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        for (const tk of priceTicks) {
          ctx.fillText(_formatPrice(tk.p), axisX + 6, tk.y);
        }

        // Last price axis tag
        if (m && m._data.length && m.options.lastValueVisible !== false) {
          const last = m._data[m._data.length - 1];
          const ly = rightPs.priceToCoordinate(last.close, plotH);
          if (ly != null && ly >= 0 && ly <= plotH) {
            const isUp = last.close >= last.open;
            const col = isUp ? (m.options.upColor || '#26a69a') : (m.options.downColor || '#ef5350');
            this._drawAxisTag(ctx, axisX, ly, axisW, _formatPrice(last.close), col, '#ffffff', fontSize, fontFamily);
          }
        }

        // Crosshair price tag
        if (chY != null && chPrice != null) {
          this._drawAxisTag(ctx, axisX, chY, axisW, _formatPrice(chPrice), '#334155', '#f8fafc', fontSize, fontFamily);
        }
      }

      // 8. Bottom Time Scale Axis
      const timeH = H - plotH;
      ctx.strokeStyle = this._timeScale.options.borderColor || 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(plotH) + 0.5);
      ctx.lineTo(W, Math.round(plotH) + 0.5);
      ctx.stroke();

      ctx.font = `${fontSize}px ${fontFamily}`;
      ctx.fillStyle = textColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const tk of timeTicks) {
        ctx.fillText(_formatTimeTick(tk.time, isIntraday), tk.x, plotH + timeH / 2);
      }

      // Crosshair time tag
      if (chX != null && chTime != null) {
        const lbl = _formatCrosshairTime(chTime, isIntraday);
        ctx.font = `600 ${fontSize}px ${fontFamily}`;
        const tw = ctx.measureText(lbl).width + 14;
        const bx = _clamp(chX - tw / 2, 2, Math.max(2, plotW - tw - 2));
        ctx.fillStyle = '#334155';
        ctx.fillRect(bx, plotH + 2, tw, timeH - 4);
        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lbl, bx + tw / 2, plotH + timeH / 2);
      }
    }

    _drawAxisTag(ctx, x, y, w, text, bg, fg, fontSize, fontFamily) {
      const boxH = 18;
      const ty = _clamp(y - boxH / 2, 1, Math.max(1, this._plotH - boxH - 1));
      ctx.fillStyle = bg;
      ctx.fillRect(x + 1, ty, Math.max(30, w - 2), boxH);
      ctx.fillStyle = fg;
      ctx.font = `600 ${fontSize}px ${fontFamily}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x + 6, ty + boxH / 2);
    }

    _renderSeries(ctx, s, fromIdx, toIdx, plotW, plotH) {
      const ps = this._getOrCreatePriceScale(s.options.priceScaleId || 'right');
      const spacing = this._timeScale._barSpacing;

      if (s.type === 'histogram') {
        const baseY = ps.priceToCoordinate(0, plotH);
        const barW = spacing < 2.2 ? Math.max(1, Math.floor(spacing * 0.75)) : Math.max(1, Math.round(spacing * 0.72));
        for (let i = 0; i < s._data.length; i++) {
          const d = s._data[i];
          const x = this._timeScale.timeToCoordinate(d.time);
          if (x == null || x < -barW || x > plotW + barW) continue;
          const y = ps.priceToCoordinate(d.value, plotH);
          if (y == null) continue;
          ctx.fillStyle = d.color || s.options.color || 'rgba(100,116,139,0.5)';
          const top = Math.min(y, baseY);
          const h = Math.max(1, Math.abs(baseY - y));
          ctx.fillRect(Math.round(x - barW / 2), Math.round(top), barW, Math.round(h));
        }
        return;
      }

      if (s.type === 'line' || s.type === 'area') {
        ctx.save();
        ctx.strokeStyle = s.options.color || '#38bdf8';
        ctx.lineWidth = s.options.lineWidth || 1.5;
        _setLineDash(ctx, s.options.lineStyle);
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < s._data.length; i++) {
          const d = s._data[i];
          if (d.value == null || !isFinite(d.value)) { started = false; continue; }
          const x = this._timeScale.timeToCoordinate(d.time);
          const y = ps.priceToCoordinate(d.value, plotH);
          if (x == null || y == null) continue;
          if (!started) { ctx.moveTo(x, y); started = true; }
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
        return;
      }

      // Candlestick or OHLC Bar
      let refVol = 1;
      if (s.options.volumeScaledWidth) {
        let vSum = 0, vCnt = 0;
        const m = this._masterSeries;
        const startT = m && m._data[fromIdx] ? m._data[fromIdx].time : -Infinity;
        const endT = m && m._data[toIdx] ? m._data[toIdx].time : Infinity;
        for (let i = 0; i < s._data.length; i++) {
          const d = s._data[i];
          if (d.time >= startT && d.time <= endT && (d.volume || 0) > 0) {
            vSum += d.volume;
            vCnt++;
          }
        }
        if (vCnt > 0) refVol = vSum / vCnt;
      }

      const baseW = spacing < 2.2 ? Math.max(1, Math.floor(spacing * 0.75)) : Math.max(1, Math.round(spacing * 0.72));
      const wickW = spacing < 4 ? 1 : Math.max(1, Math.min(2, Math.round(spacing * 0.14)));

      for (let i = 0; i < s._data.length; i++) {
        const d = s._data[i];
        const x = this._timeScale.timeToCoordinate(d.time);
        if (x == null || x < -spacing * 2 || x > plotW + spacing * 2) continue;
        const yO = ps.priceToCoordinate(d.open, plotH);
        const yH = ps.priceToCoordinate(d.high, plotH);
        const yL = ps.priceToCoordinate(d.low, plotH);
        const yC = ps.priceToCoordinate(d.close, plotH);
        if (yO == null || yH == null || yL == null || yC == null) continue;

        const isUp = d.close >= d.open;
        const bodyCol = d.color || (isUp ? s.options.upColor : s.options.downColor);
        const wickCol = d.wickColor || (isUp ? s.options.wickUpColor : s.options.wickDownColor) || bodyCol;
        const cx = Math.round(x);

        if (s.type === 'bar') {
          const stemW = s.options.thinBars === false ? Math.max(1, Math.min(3, Math.round(spacing * 0.25))) : 1;
          const tickH = stemW;
          const tickW = spacing < 2.5 ? 1 : Math.max(1, Math.min(Math.floor(spacing * 0.42), 8));
          ctx.fillStyle = bodyCol;
          ctx.fillRect(cx, Math.round(yH), stemW, Math.max(1, Math.round(yL - yH)));
          ctx.fillRect(cx - tickW, Math.round(yO), tickW, tickH);
          ctx.fillRect(cx + stemW, Math.round(yC), tickW, tickH);
          continue;
        }

        // Candlestick (standard or native volume-scaled)
        let w = baseW;
        if (s.options.volumeScaledWidth) {
          const v = Number(d.volume) || 0;
          const ratio = v > 0 ? (v / refVol) : 0;
          const minW = Math.max(1, Math.min(baseW, Math.floor(spacing * 0.2)));
          const maxW = Math.max(baseW, Math.min(spacing * 1.85, 42));
          w = ratio > 0 ? _clamp(Math.round(baseW * Math.pow(ratio, 0.6)), minW, maxW) : minW;
        }

        // Wick
        ctx.fillStyle = wickCol;
        ctx.fillRect(cx - Math.floor(wickW / 2), Math.round(yH), wickW, Math.max(1, Math.round(yL - yH)));

        // Body
        const topY = Math.min(yO, yC);
        const bodyH = Math.max(1.5, Math.abs(yC - yO));
        const leftX = cx - Math.floor(w / 2);
        ctx.fillStyle = bodyCol;
        ctx.fillRect(leftX, Math.round(topY), Math.max(1, Math.round(w)), Math.round(bodyH));

        if (s.options.borderVisible) {
          ctx.strokeStyle = d.borderColor || (isUp ? s.options.borderUpColor : s.options.borderDownColor) || bodyCol;
          ctx.lineWidth = 1;
          ctx.strokeRect(leftX + 0.5, Math.round(topY) + 0.5, Math.max(1, Math.round(w) - 1), Math.max(1, Math.round(bodyH) - 1));
        }
      }
    }

    _renderMarkers(ctx, s, plotW, plotH) {
      const ps = this._getOrCreatePriceScale(s.options.priceScaleId || 'right');
      for (const mk of s._markers) {
        const idx = s._timeToIdx.get(_normalizeTime(mk.time));
        if (idx == null) continue;
        const bar = s._data[idx];
        const x = this._timeScale.timeToCoordinate(bar.time);
        if (x == null || x < -20 || x > plotW + 20) continue;

        let anchorVal = bar.high != null ? bar.high : bar.value;
        let offsetY = -10;
        if (mk.position === 'belowBar') {
          anchorVal = bar.low != null ? bar.low : bar.value;
          offsetY = 10;
        } else if (mk.position === 'inBar') {
          anchorVal = bar.close != null ? bar.close : bar.value;
          offsetY = 0;
        }
        const y = ps.priceToCoordinate(anchorVal, plotH);
        if (y == null) continue;
        const my = y + offsetY;
        const r = Math.max(2.5, (mk.size || 1) * 3.5);

        ctx.save();
        ctx.fillStyle = mk.color || '#38bdf8';
        if (mk.shape === 'square') {
          ctx.fillRect(x - r, my - r, r * 2, r * 2);
        } else if (mk.shape === 'arrowUp') {
          ctx.beginPath();
          ctx.moveTo(x, my - r * 1.2);
          ctx.lineTo(x + r, my + r);
          ctx.lineTo(x - r, my + r);
          ctx.closePath();
          ctx.fill();
        } else if (mk.shape === 'arrowDown') {
          ctx.beginPath();
          ctx.moveTo(x, my + r * 1.2);
          ctx.lineTo(x + r, my - r);
          ctx.lineTo(x - r, my - r);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(x, my, r, 0, Math.PI * 2);
          ctx.fill();
        }

        if (mk.text) {
          ctx.font = "700 9px 'Inter', sans-serif";
          ctx.textAlign = 'center';
          ctx.textBaseline = mk.position === 'belowBar' ? 'top' : 'bottom';
          ctx.fillText(String(mk.text), x, mk.position === 'belowBar' ? my + r + 2 : my - r - 2);
        }
        ctx.restore();
      }
    }
  }

  function createChart(container, opts) {
    return new MradarChart(container, opts);
  }

  const MradarChartEngine = {
    version: '1.0.0',
    createChart,
    CrosshairMode,
    LineStyle,
  };

  global.MradarChartEngine = MradarChartEngine;
  global.LightweightCharts = Object.assign({ _isMradarShim: true }, MradarChartEngine);
})(window);
