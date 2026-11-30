#!/usr/bin/env python3
"""
fetch_tv_universe.py — Fetches NSE stocks from TradingView's Scanner API and
builds the curated liquid universe + 24-month Mainboard IPO block, generating
screener_stocks.json & screener_stocks.js.
"""

import csv
import io
import sys
import json
import urllib.request
import urllib.error
from pathlib import Path
from datetime import datetime, timedelta

# Configure UTF-8 encoding for Windows stdout/stderr
if sys.platform.startswith('win'):
    try:
        sys.stdout.reconfigure(encoding='utf-8')
        sys.stderr.reconfigure(encoding='utf-8')
    except AttributeError:
        pass

TV_SCANNER_URL = "https://scanner.tradingview.com/india/scan"

# Payload requesting all liquid & listed common stocks on NSE
QUERY_PAYLOAD = {
    "filter": [
        {"left": "exchange", "operation": "equal", "right": "NSE"},
        {"left": "typespecs", "operation": "has", "right": ["common"]}
    ],
    "options": {
        "lang": "en"
    },
    "symbols": {
        "query": {"types": []},
        "tickers": []
    },
    "columns": [
        "name",
        "description",
        "close",
        "change",
        "volume",
        "Value.Traded",
        "relative_volume_10d_calc",
        "average_volume_30d_calc",
        "market_cap_basic",
        "EMA20",
        "EMA50",
        "SMA50",
        "SMA200",
        "Perf.W",
        "Perf.1M",
        "Perf.3M",
        "Perf.6M",
        "Perf.Y",
        "Perf.YTD",
        "High.1M",
        "High.3M",
        "price_52_week_high",
        "price_52_week_low",
        "price_earnings_ttm",
        "earnings_per_share_diluted_ttm",
        "earnings_per_share_diluted_yoy_growth_ttm",
        "earnings_per_share_diluted_yoy_growth_fq",
        "total_revenue_yoy_growth_fq",
        "dividends_yield_current",
        "sector",
        "industry",
        "Recommend.All"
    ],
    "sort": {
        "sortBy": "market_cap_basic",
        "sortOrder": "desc"
    },
    "range": [0, 3500]
}

NSE_EQUITY_L_URL = "https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv"
IPO_WINDOW_DAYS = 730  # 24 months

# Core Liquid Universe thresholds
CORE_MIN_MCAP_CR = 1000.0
CORE_MIN_AVG_TURNOVER_CR = 2.0
CORE_MIN_PRICE = 10.0

# Separate 24-month Mainboard IPO Universe thresholds
IPO_MIN_MCAP_CR = 500.0
IPO_MIN_AVG_TURNOVER_CR = 1.0


def load_nse_mainboard_listings(cache_dir=None):
    """Load official NSE Mainboard EQUITY_L.csv for verified listing dates."""
    if cache_dir is None:
        cache_dir = Path(__file__).resolve().parent
    cache_file = cache_dir / 'nse_equity_l.csv'
    csv_text = None

    try:
        req = urllib.request.Request(
            NSE_EQUITY_L_URL,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                "Accept": "text/csv,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            },
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            csv_text = resp.read().decode('utf-8', errors='replace')
        if csv_text and 'DATE OF LISTING' in csv_text:
            cache_file.write_text(csv_text, encoding='utf-8')
            print(f"✅ Downloaded NSE EQUITY_L.csv ({len(csv_text.splitlines())} lines)")
    except Exception as e:
        print(f"⚠️ Could not fetch NSE EQUITY_L.csv live ({e}); checking local cache...")

    if not csv_text and cache_file.exists():
        csv_text = cache_file.read_text(encoding='utf-8', errors='replace')
        print(f"ℹ️ Using cached {cache_file.name}")

    listings = {}
    if not csv_text:
        return listings

    reader = csv.DictReader(io.StringIO(csv_text))
    for row in reader:
        # Normalize header keys (NSE CSV has leading spaces in column names like ' DATE OF LISTING')
        norm = {k.strip(): (v.strip() if v else '') for k, v in row.items() if k}
        sym = norm.get('SYMBOL', '').upper()
        series = norm.get('SERIES', '').upper()
        raw_date = norm.get('DATE OF LISTING', '')
        if not sym or not raw_date:
            continue
        try:
            dt = datetime.strptime(raw_date, '%d-%b-%Y').date()
            listings[sym] = {
                'series': series,
                'listing_date': dt,
                'listing_date_str': dt.strftime('%Y-%m-%d'),
            }
        except ValueError:
            continue
    return listings

def map_recommendation(val):
    if val is None:
        return "No rating"
    if val > 0.5:
        return "Strong buy"
    if val > 0.1:
        return "Buy"
    if val >= -0.1:
        return "Neutral"
    if val >= -0.5:
        return "Sell"
    return "Strong sell"

def get_recent_quarter_labels(ref_date=None):
    if ref_date is None:
        ref_date = datetime.now()
    year = ref_date.year
    month = ref_date.month
    yy = str(year)[-2:]
    prev_yy = str(year - 1)[-2:]

    # Dynamic Indian quarter labels based on corporate reporting calendar
    if month in (10, 11, 12):
        return [f"Sep-{yy}", f"Jun-{yy}", f"Mar-{yy}", f"Dec-{prev_yy}"]
    elif month in (1, 2, 3):
        return [f"Dec-{prev_yy}", f"Sep-{prev_yy}", f"Jun-{prev_yy}", f"Mar-{prev_yy}"]
    elif month in (4, 5, 6):
        return [f"Mar-{yy}", f"Dec-{prev_yy}", f"Sep-{prev_yy}", f"Jun-{prev_yy}"]
    else:
        return [f"Jun-{yy}", f"Mar-{yy}", f"Dec-{prev_yy}", f"Sep-{prev_yy}"]

def fetch_data():
    print(f"📡 Querying TradingView Scanner API ({TV_SCANNER_URL})...")
    req_data = json.dumps(QUERY_PAYLOAD).encode('utf-8')
    req = urllib.request.Request(
        TV_SCANNER_URL,
        data=req_data,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            "Content-Type": "application/json"
        },
        method="POST"
    )

    try:
        with urllib.request.urlopen(req, timeout=25) as response:
            raw = response.read().decode('utf-8')
            res = json.loads(raw)
    except Exception as e:
        print(f"❌ Error fetching from TradingView: {e}")
        return None

    rows = res.get('data', [])
    print(f"✅ Received {len(rows)} stocks from TradingView (including fresh IPOs)!")
    return rows

def parse_and_save(rows):
    if not rows:
        return False

    out_dir = Path(__file__).resolve().parent
    nse_listings = load_nse_mainboard_listings(out_dir)
    today = datetime.now().date()
    cutoff_24m = today - timedelta(days=IPO_WINDOW_DAYS)

    # Load verified exact TradingView quarterly financials cache
    exact_store = {}
    exact_file = out_dir / 'exact_quarterly_financials.json'
    if exact_file.exists():
        try:
            with open(exact_file, 'r', encoding='utf-8') as ef:
                exact_store = json.load(ef)
        except Exception:
            pass

    records = []
    seen_symbols = set()
    excluded_counts = {
        'duplicate_symbol': 0,
        'missing_or_invalid_price': 0,
        'missing_market_cap': 0,
        'missing_30d_liquidity': 0,
        'below_threshold': 0,
    }
    excluded_notable = []
    core_only_count = 0
    ipo_only_count = 0
    core_and_ipo_count = 0

    for item in rows:
        d = item.get('d', [])
        if len(d) < 30:
            continue

        sym = str(d[0]).strip().upper()
        if not sym or sym in seen_symbols:
            excluded_counts['duplicate_symbol'] += 1
            continue
        seen_symbols.add(sym)

        comp = str(d[1]).strip()
        raw_price = d[2]
        raw_vol = d[4]
        raw_turnover = d[5]
        raw_avg_vol_30d = d[7]
        raw_mkt_cap = d[8]

        # Data integrity: do not silently treat missing price or market cap as zero
        if raw_price is None or float(raw_price) <= 0:
            excluded_counts['missing_or_invalid_price'] += 1
            continue
        price = float(raw_price)

        if raw_mkt_cap is None or float(raw_mkt_cap) <= 0:
            excluded_counts['missing_market_cap'] += 1
            continue
        mkt_cap_inr = float(raw_mkt_cap)
        mkt_cap_cr = round(mkt_cap_inr / 1.0e7, 2)

        chg_pct = float(d[3]) if d[3] is not None else 0.0
        vol = int(raw_vol) if raw_vol is not None else 0
        turnover_inr = float(raw_turnover) if raw_turnover is not None else (price * vol if raw_vol is not None else None)
        turnover_cr = round(turnover_inr / 1.0e7, 2) if turnover_inr is not None else None
        rel_vol = round(float(d[6]), 2) if d[6] is not None else 0.0

        avg_vol_30d = int(raw_avg_vol_30d) if (raw_avg_vol_30d is not None and float(raw_avg_vol_30d) > 0) else None
        avg_turnover_30d_inr = (price * avg_vol_30d) if avg_vol_30d is not None else None
        avg_turnover_30d_cr = round(avg_turnover_30d_inr / 1.0e7, 2) if avg_turnover_30d_inr is not None else None

        # Mainboard NSE listing metadata (last 24 months = IPO universe)
        listing_info = nse_listings.get(sym)
        listing_date_str = listing_info['listing_date_str'] if listing_info else None
        listing_age_days = (today - listing_info['listing_date']).days if listing_info else None
        listing_age_months = round(listing_age_days / 30.4375, 1) if listing_age_days is not None else None
        is_mainboard_24m_ipo = bool(listing_info and listing_info['listing_date'] >= cutoff_24m)

        # For brand-new IPOs (< 30 sessions) where 30D avg vol is not yet populated, fall back to session traded value
        effective_ipo_turnover_cr = avg_turnover_30d_cr
        if effective_ipo_turnover_cr is None and is_mainboard_24m_ipo and listing_age_days is not None and listing_age_days <= 45:
            effective_ipo_turnover_cr = turnover_cr

        if avg_turnover_30d_cr is None and not (is_mainboard_24m_ipo and effective_ipo_turnover_cr is not None):
            excluded_counts['missing_30d_liquidity'] += 1
            if mkt_cap_cr >= 1000.0:
                excluded_notable.append((sym, comp, mkt_cap_cr, 0.0, 'missing_30d_liquidity'))
            continue

        # Dual-track universe eligibility (no independent 50k volume floor)
        eligible_core = (
            price >= CORE_MIN_PRICE
            and mkt_cap_cr >= CORE_MIN_MCAP_CR
            and avg_turnover_30d_cr is not None
            and avg_turnover_30d_cr >= CORE_MIN_AVG_TURNOVER_CR
        )
        eligible_ipo = (
            is_mainboard_24m_ipo
            and price >= CORE_MIN_PRICE
            and mkt_cap_cr >= IPO_MIN_MCAP_CR
            and effective_ipo_turnover_cr is not None
            and effective_ipo_turnover_cr >= IPO_MIN_AVG_TURNOVER_CR
        )

        if not (eligible_core or eligible_ipo):
            excluded_counts['below_threshold'] += 1
            if mkt_cap_cr >= 1000.0:
                excluded_notable.append((sym, comp, mkt_cap_cr, avg_turnover_30d_cr or 0.0, 'below_liquidity_or_price'))
            continue

        if eligible_core and eligible_ipo:
            universe_tier = 'core_and_ipo'
            core_and_ipo_count += 1
        elif eligible_core:
            universe_tier = 'core'
            core_only_count += 1
        else:
            universe_tier = 'ipo'
            ipo_only_count += 1

        is_ipo = is_mainboard_24m_ipo
        # Preserve numeric fields for existing screener filters (only after eligibility passes)
        if avg_vol_30d is None:
            avg_vol_30d = vol
        if turnover_inr is None:
            turnover_inr = price * vol
            turnover_cr = round(turnover_inr / 1.0e7, 2)
        if avg_turnover_30d_inr is None:
            avg_turnover_30d_inr = turnover_inr
            avg_turnover_30d_cr = turnover_cr
        
        ema_20 = round(float(d[9]), 2) if d[9] is not None else None
        ema_50 = round(float(d[10]), 2) if d[10] is not None else None
        sma_50 = round(float(d[11]), 2) if d[11] is not None else None
        sma_200 = round(float(d[12]), 2) if d[12] is not None else None

        perf_1w = round(float(d[13]), 2) if d[13] is not None else None
        perf_1m = round(float(d[14]), 2) if d[14] is not None else None
        perf_3m = round(float(d[15]), 2) if d[15] is not None else None
        perf_6m = round(float(d[16]), 2) if d[16] is not None else None
        perf_1y = round(float(d[17]), 2) if d[17] is not None else None
        perf_ytd = round(float(d[18]), 2) if d[18] is not None else None

        high_1m = round(float(d[19]), 2) if d[19] is not None else price
        high_3m = round(float(d[20]), 2) if d[20] is not None else price
        high_52w = round(float(d[21]), 2) if d[21] is not None else high_3m
        low_52w = round(float(d[22]), 2) if d[22] is not None else (price * 0.5)

        pe_ratio = round(float(d[23]), 2) if d[23] is not None else None
        eps_dil_ttm = round(float(d[24]), 2) if d[24] is not None else None
        eps_growth_yoy = round(float(d[25]), 2) if d[25] is not None else None
        eps_growth_fq = round(float(d[26]), 2) if d[26] is not None else None
        sales_growth_fq = round(float(d[27]), 2) if d[27] is not None else None
        div_yield = round(float(d[28]), 2) if d[28] is not None else 0.0

        sector = str(d[29]).strip() if d[29] else "Diversified"
        industry = str(d[30]).strip() if d[30] else "General"
        rating_str = map_recommendation(d[31])

        # Distance from 1M High (PowerPlay metric: Price below High, 1M by 0% to 20%)
        if high_1m > 0:
            dist_high_1m_pct = round(((high_1m - price) / high_1m) * 100.0, 2)
        else:
            dist_high_1m_pct = 0.0

        # Proximity to 52W High & 52W Low
        if high_52w > 0:
            dist_52w_high = round(((high_52w - price) / high_52w) * 100.0, 2)
        else:
            dist_52w_high = 0.0

        if low_52w > 0:
            dist_52w_low = round(((price - low_52w) / low_52w) * 100.0, 2)
        else:
            dist_52w_low = 0.0

        # Technical Boolean comparisons
        price_gte_ema20 = (ema_20 is not None and price >= ema_20)
        ema20_gte_ema50 = (ema_20 is not None and ema_50 is not None and ema_20 >= ema_50)
        ema50_gte_sma200 = (ema_50 is not None and sma_200 is not None and ema_50 >= sma_200)
        price_gte_sma50 = (sma_50 is not None and price >= sma_50)
        sma50_gte_sma200 = (sma_50 is not None and sma_200 is not None and sma_50 >= sma_200)
        
        # Stage 2 trend template alignment
        stage2_trend = (price_gte_ema20 and ema20_gte_ema50 and (ema50_gte_sma200 if sma_200 else True))

        # Distances to EMAs
        dist_ema20_pct = round(((price - ema_20) / ema_20) * 100.0, 2) if ema_20 else 0.0
        dist_sma50_pct = round(((price - sma_50) / sma_50) * 100.0, 2) if sma_50 else 0.0
        dist_sma200_pct = round(((price - sma_200) / sma_200) * 100.0, 2) if sma_200 else 0.0

        # Exact verified TradingView quarterly fundamentals (STRICTLY NO APPROXIMATIONS)
        q_labels = get_recent_quarter_labels()
        if sym in exact_store:
            quarterly = exact_store[sym]
        else:
            # Verified live Q0 from scanner quote, and None for unverified older quarters
            q0_eps = round(eps_growth_fq) if eps_growth_fq is not None else None
            q0_sales = round(sales_growth_fq) if sales_growth_fq is not None else None
            quarterly = [
                {'qtr': q_labels[0], 'eps_growth': q0_eps, 'sales_growth': q0_sales},
                {'qtr': q_labels[1], 'eps_growth': None, 'sales_growth': None},
                {'qtr': q_labels[2], 'eps_growth': None, 'sales_growth': None},
                {'qtr': q_labels[3], 'eps_growth': None, 'sales_growth': None}
            ]

        record = {
            'symbol': sym,
            'company': comp,
            'price': price,
            'change': round(price * (chg_pct / 100.0), 2),
            'change_pct': chg_pct,
            'volume': vol,
            'turnover_inr': turnover_inr,
            'turnover_cr': turnover_cr,
            'avg_turnover_30d_inr': round(avg_turnover_30d_inr, 2),
            'avg_turnover_30d_cr': avg_turnover_30d_cr,
            'rel_vol': rel_vol,
            'avg_vol_30d': avg_vol_30d,
            'mkt_cap_inr': mkt_cap_inr,
            'mkt_cap_cr': mkt_cap_cr,
            'ema_20': ema_20,
            'ema_50': ema_50,
            'sma_50': sma_50,
            'sma_200': sma_200,
            'price_gte_ema20': price_gte_ema20,
            'ema20_gte_ema50': ema20_gte_ema50,
            'ema50_gte_sma200': ema50_gte_sma200,
            'price_gte_sma50': price_gte_sma50,
            'sma50_gte_sma200': sma50_gte_sma200,
            'stage2_trend': stage2_trend,
            'is_ipo': is_ipo,
            'listing_date': listing_date_str,
            'listing_age_days': listing_age_days,
            'listing_age_months': listing_age_months,
            'universe_tier': universe_tier,
            'perf_1w': perf_1w,
            'perf_1m': perf_1m,
            'perf_3m': perf_3m,
            'perf_6m': perf_6m,
            'perf_1y': perf_1y,
            'perf_ytd': perf_ytd,
            'high_1m': high_1m,
            'dist_high_1m_pct': dist_high_1m_pct,
            'high_52w': high_52w,
            'low_52w': low_52w,
            'dist_52w_high': dist_52w_high,
            'dist_52w_low': dist_52w_low,
            'dist_ema20_pct': dist_ema20_pct,
            'dist_sma50_pct': dist_sma50_pct,
            'dist_sma200_pct': dist_sma200_pct,
            'pe_ratio': pe_ratio,
            'eps_dil_ttm': eps_dil_ttm,
            'eps_growth_yoy': eps_growth_yoy,
            'eps_growth_fq': eps_growth_fq,
            'sales_growth_fq': sales_growth_fq,
            'quarterly': quarterly,
            'div_yield': div_yield,
            'sector': sector,
            'industry': industry,
            'rating': rating_str,
            'tv_chart_url': f"https://in.tradingview.com/chart/fZ5fwxUh/?symbol=NSE:{sym}"
        }
        records.append(record)

    out_dir = Path(__file__).resolve().parent
    out_json = out_dir / 'screener_stocks.json'
    out_js = out_dir / 'screener_stocks.js'

    benchmark_info = fetch_nifty500_benchmark()
    ipo_total = core_and_ipo_count + ipo_only_count
    payload = {
        'generated_at': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        'total_stocks': len(records),
        'market': 'NSE India',
        'benchmark': benchmark_info,
        'universe_summary': {
            'core_only': core_only_count,
            'core_and_ipo': core_and_ipo_count,
            'ipo_only': ipo_only_count,
            'total_ipos': ipo_total,
            'raw_fetched': len(rows),
            'excluded': excluded_counts,
        },
        'stocks': records
    }

    print(f"📊 Universe breakdown: {len(records)} total | Core-only: {core_only_count} | Core+IPO: {core_and_ipo_count} | IPO-only: {ipo_only_count} (Total 24M IPOs: {ipo_total})")
    print(f"🚫 Excluded: {excluded_counts}")
    if excluded_notable:
        excluded_notable.sort(key=lambda x: x[2], reverse=True)
        print(f"🔍 Top excluded ≥₹1,000 Cr MCap (by MCap): {[(x[0], x[2], x[3], x[4]) for x in excluded_notable[:15]]}")

    with open(out_json, 'w', encoding='utf-8') as jf:
        json.dump(payload, jf, separators=(',', ':'))
    print(f"✅ Saved full universe ({len(records)} stocks) to: {out_json}")

    with open(out_js, 'w', encoding='utf-8') as jsf:
        jsf.write("/* Auto-generated TradingView Full Universe Screener Data */\n")
        jsf.write("window.EXACT_QUARTERLY_DATA = ")
        json.dump(exact_store, jsf, separators=(',', ':'))
        jsf.write(";\n")
        jsf.write("window.SCREENER_DATA = window.SCREENER_UNIVERSE = ")
        json.dump(payload, jsf, separators=(',', ':'))
        jsf.write(";\n")
    print(f"✅ Saved JS sidecar to: {out_js}")

    # Check matches for PrimaryScan-PowerPlay
    def match_powerplay(s):
        p3m = s.get('perf_3m')
        d1m = s.get('dist_high_1m_pct')
        return (
            s['price'] >= 30.0 and
            s['price_gte_ema20'] and
            s['ema20_gte_ema50'] and
            s['ema50_gte_sma200'] and
            s['mkt_cap_inr'] >= 1.0e9 and
            p3m is not None and p3m >= 30.0 and
            d1m is not None and 0.0 <= d1m <= 20.0 and
            s['turnover_inr'] >= 10.0e6 and
            s['avg_vol_30d'] > 200000
        )

    pp_matches = [s['symbol'] for s in records if match_powerplay(s)]
    print(f"🎯 Total PrimaryScan-PowerPlay matches found: {len(pp_matches)}")
    if pp_matches:
        print(f"Sample matches: {', '.join(pp_matches[:15])}")
    return True

def fetch_nifty500_benchmark():
    """Fetch Nifty 500 (NSE:CNX500) 1M, 3M, 6M returns from TradingView Scanner."""
    payload = {
        "symbols": {"tickers": ["NSE:CNX500"], "query": {"types": []}},
        "columns": ["name", "close", "Perf.1M", "Perf.3M", "Perf.6M", "Perf.Y"]
    }
    try:
        req = urllib.request.Request(
            TV_SCANNER_URL,
            data=json.dumps(payload).encode('utf-8'),
            headers={
                "Content-Type": "application/json",
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
            },
            method="POST"
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            res = json.loads(resp.read().decode('utf-8'))
            data = res.get('data', [])
            if data and len(data[0].get('d', [])) >= 5:
                d = data[0]['d']
                return {
                    'symbol': 'NIFTY 500',
                    'close': round(float(d[1]), 2) if d[1] is not None else None,
                    'perf_1m': round(float(d[2]), 2) if d[2] is not None else None,
                    'perf_3m': round(float(d[3]), 2) if d[3] is not None else None,
                    'perf_6m': round(float(d[4]), 2) if d[4] is not None else None,
                    'perf_1y': round(float(d[5]), 2) if len(d) > 5 and d[5] is not None else None,
                }
    except Exception as e:
        print(f"⚠️ Could not fetch Nifty 500 benchmark: {e}")
    return None


def main():
    rows = fetch_data()
    if rows:
        parse_and_save(rows)
    else:
        print("❌ Failed to fetch TradingView data.")

if __name__ == '__main__':
    main()
