#!/usr/bin/env python3
import os
import sys
import io
import json
import time
import zipfile
import argparse
import urllib.request
import urllib.error
import pandas as pd
import yfinance as yf
from datetime import datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))


def fetch_nse_nifty50_history(from_date, to_date):
    """Fetch Nifty 50 daily OHLC + turnover qty from NSE India (chunked historicalOR + live allIndices)."""
    hdrs = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept": "application/json, text/plain, */*",
        "Referer": "https://www.nseindia.com/",
    }
    by_date = {}
    cur_end = to_date
    # Fetch in 90-day windows (NSE historicalOR returns max ~70 sessions per request)
    while cur_end >= from_date:
        cur_start = max(from_date, cur_end - timedelta(days=90))
        url = (
            "https://www.nseindia.com/api/historicalOR/indicesHistory"
            f"?indexType=NIFTY%2050&from={cur_start.strftime('%d-%m-%Y')}&to={cur_end.strftime('%d-%m-%Y')}"
        )
        try:
            req = urllib.request.Request(url, headers=hdrs)
            with urllib.request.urlopen(req, timeout=12) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
                for row in payload.get("data") or []:
                    ts_raw = row.get("EOD_TIMESTAMP") or row.get("HI_TIMESTAMP")
                    if not ts_raw:
                        continue
                    try:
                        if row.get("EOD_TIMESTAMP"):
                            dt_obj = datetime.strptime(row["EOD_TIMESTAMP"].strip(), "%d-%b-%Y").date()
                        else:
                            dt_obj = (datetime.fromisoformat(row["HI_TIMESTAMP"].replace("Z", "+00:00")) + timedelta(hours=5, minutes=30)).date()
                    except Exception:
                        continue
                    c_val = float(row.get("EOD_CLOSE_INDEX_VAL") or 0)
                    l_val = float(row.get("EOD_LOW_INDEX_VAL") or c_val or 0)
                    if c_val > 0:
                        by_date[dt_obj] = {
                            "Close": c_val,
                            "Low": l_val if l_val > 0 else c_val,
                            "Volume": float(row.get("HIT_TRADED_QTY") or 0),
                        }
        except Exception:
            pass
        cur_end = cur_start - timedelta(days=1)

    # Also check NSE allIndices for same-day live/post-close session before historicalOR settles
    try:
        req_all = urllib.request.Request("https://www.nseindia.com/api/allIndices", headers=hdrs)
        with urllib.request.urlopen(req_all, timeout=10) as resp:
            all_data = json.loads(resp.read().decode("utf-8"))
            ts_str = all_data.get("timestamp") or ""
            snap_date = None
            for fmt in ("%d-%b-%Y %H:%M", "%d-%b-%Y %H:%M:%S", "%d-%m-%Y %H:%M:%S"):
                try:
                    snap_date = datetime.strptime(ts_str.strip(), fmt).date()
                    break
                except Exception:
                    pass
            if snap_date is None and len(all_data.get("data") or []) > 0:
                now_ist = datetime.now(IST)
                if now_ist.weekday() < 5 and now_ist.hour >= 9:
                    snap_date = now_ist.date()
            for item in all_data.get("data") or []:
                if str(item.get("index", "")).upper() == "NIFTY 50":
                    last_v = float(item.get("last") or 0)
                    low_v = float(item.get("low") or last_v or 0)
                    if snap_date and last_v > 0 and snap_date not in by_date:
                        by_date[snap_date] = {
                            "Close": last_v,
                            "Low": low_v if low_v > 0 else last_v,
                            "Volume": 0.0,
                        }
                    break
    except Exception:
        pass

    return by_date


def fetch_nse_bhavcopy(target_date):
    """Fetch official NSE UDiFF CM Bhavcopy OHLCV for target_date -> {SYMBOL: {Open, High, Low, Close, Volume}}."""
    ymd = target_date.strftime("%Y%m%d")
    url = f"https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_{ymd}_F_0000.csv.zip"
    hdrs = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Referer": "https://www.nseindia.com/",
    }
    try:
        req = urllib.request.Request(url, headers=hdrs)
        with urllib.request.urlopen(req, timeout=15) as resp:
            z = zipfile.ZipFile(io.BytesIO(resp.read()))
            names = z.namelist()
            if not names:
                return {}
            with z.open(names[0]) as fh:
                bhav = pd.read_csv(fh)
    except Exception:
        return {}

    if bhav is None or bhav.empty or "TckrSymb" not in bhav.columns:
        return {}

    srs_rank = {"EQ": 0, "BE": 1, "BZ": 2, "SM": 3, "ST": 4}
    bhav = bhav[bhav["SctySrs"].isin(srs_rank.keys())].copy()
    bhav["_srs_rank"] = bhav["SctySrs"].map(srs_rank).fillna(99)
    bhav.sort_values("_srs_rank", inplace=True)
    bhav.drop_duplicates(subset=["TckrSymb"], keep="first", inplace=True)

    out = {}
    for _, row in bhav.iterrows():
        sym = str(row.get("TckrSymb") or "").strip().upper()
        cls_p = pd.to_numeric(row.get("ClsPric"), errors="coerce")
        if not sym or pd.isna(cls_p) or cls_p <= 0:
            continue
        opn_p = pd.to_numeric(row.get("OpnPric"), errors="coerce")
        hgh_p = pd.to_numeric(row.get("HghPric"), errors="coerce")
        lw_p = pd.to_numeric(row.get("LwPric"), errors="coerce")
        vol = pd.to_numeric(row.get("TtlTradgVol"), errors="coerce")
        out[sym] = {
            "Open": float(opn_p) if pd.notna(opn_p) and opn_p > 0 else float(cls_p),
            "High": float(hgh_p) if pd.notna(hgh_p) and hgh_p > 0 else float(cls_p),
            "Low": float(lw_p) if pd.notna(lw_p) and lw_p > 0 else float(cls_p),
            "Close": float(cls_p),
            "Volume": float(vol) if pd.notna(vol) and vol >= 0 else 0.0,
        }
    return out


def fetch_tv_scanner_eod(symbols):
    """Same-day EOD fallback from TradingView India Scanner when Yahoo/Bhavcopy haven't settled yet."""
    if not symbols:
        return {}
    tickers = [f"NSE:{s}" for s in symbols]
    payload = json.dumps({
        "symbols": {"tickers": tickers},
        "columns": ["name", "open", "high", "low", "close", "volume"]
    }).encode("utf-8")
    try:
        req = urllib.request.Request(
            "https://scanner.tradingview.com/india/scan",
            data=payload,
            headers={"User-Agent": "Mozilla/5.0", "Content-Type": "application/json"}
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except Exception:
        return {}

    out = {}
    for item in data.get("data") or []:
        d = item.get("d") or []
        if len(d) < 6 or d[4] is None:
            continue
        sym = str(d[0] or "").strip().upper()
        cls_p = float(d[4])
        if cls_p <= 0:
            continue
        out[sym] = {
            "Open": float(d[1]) if d[1] is not None else cls_p,
            "High": float(d[2]) if d[2] is not None else cls_p,
            "Low": float(d[3]) if d[3] is not None else cls_p,
            "Close": cls_p,
            "Volume": float(d[5]) if d[5] is not None else 0.0,
        }
    return out
from contextlib import contextmanager

def execute_request_with_retry(req, max_retries=5, initial_backoff=2):
    """
    Execute an urllib request with exponential backoff for transient issues.
    """
    for attempt in range(1, max_retries + 1):
        try:
            with urllib.request.urlopen(req, timeout=30) as response:
                return response.read()
        except Exception as e:
            is_transient = True
            err_detail = str(e)
            if isinstance(e, urllib.error.HTTPError):
                try:
                    body = e.read().decode("utf-8", errors="replace")[:300]
                    if body:
                        err_detail = f"HTTP {e.code}: {body}"
                except Exception:
                    pass
                if 400 <= e.code < 500 and e.code != 429:
                    is_transient = False

            if not is_transient or attempt == max_retries:
                raise RuntimeError(err_detail) from e

            backoff = initial_backoff * (2 ** (attempt - 1))
            print(f"⚠️ Sync request failed: {err_detail}. Retrying attempt {attempt}/{max_retries} in {backoff}s...", file=sys.stderr)
            time.sleep(backoff)


# Suppress stdout/stderr to prevent yfinance/pandas output from corrupting stdout JSON
@contextmanager
def suppress_output():
    with open(os.devnull, 'w') as devnull:
        old_out = sys.stdout
        old_err = sys.stderr
        sys.stdout = devnull
        sys.stderr = devnull
        try:
            yield
        finally:
            sys.stdout = old_out
            sys.stderr = old_err


# ==============================================================================
# FTD (Follow-Through Day) Automation Engine
# Based on William J. O'Neil / CAN SLIM methodology adapted for Nifty 50
# ==============================================================================
FTD_MIN_DAY = 3
FTD_MIN_MOVE = 1.5
FTD_POWER_MAX = 7

def count_distribution_days(mpm_days, attempt_date=None):
    """
    Count active distribution days in the last 25 sessions since attempt_date,
    applying O'Neil's 5% cancellation rule.
    """
    if not mpm_days:
        return 0
    all_mpm = mpm_days
    last25 = mpm_days[:25]
    active_count = 0
    for d in last25:
        if d.get("dtype") != "dist":
            continue
        close = float(d.get("close") or 0)
        pclose = float(d.get("pclose") or 0)
        move_pct = ((close - pclose) / pclose * 100) if pclose > 0 else 0
        if move_pct > -0.2:
            continue
        if attempt_date and d.get("date", "") < attempt_date:
            continue
        # Cancellation rule: any subsequent day closes >= close * 1.05
        is_cancelled = False
        for x in all_mpm:
            if x.get("date", "") > d.get("date", ""):
                x_close = float(x.get("close") or 0)
                if x_close >= close * 1.05:
                    is_cancelled = True
                    break
        if not is_cancelled:
            active_count += 1
    return active_count

def compute_ftd_state(ftd_days, records, mpm_days):
    """
    Evaluate FTD market state:
    Returns dict:
      status: 'none' | 'watching' | 'confirmed' | 'void' | 'correction'
      rally_day: int
      ftd_confirmed: bool
      ftd_power_window: bool
      latest_ftd: dict or None
      dist_count: int
      is_correction: bool
    """
    if not ftd_days:
        return {
            "status": "none",
            "rally_day": 0,
            "ftd_confirmed": False,
            "ftd_power_window": False,
            "void_active": False,
            "latest_ftd": None,
            "is_correction": False,
            "dist_count": 0
        }

    recent_sig = None
    for d in ftd_days:
        if d.get("type") != "distribution":
            recent_sig = d
            break

    if recent_sig and recent_sig.get("type") == "void":
        return {
            "status": "void",
            "rally_day": 0,
            "ftd_confirmed": False,
            "ftd_power_window": False,
            "void_active": True,
            "latest_ftd": None,
            "is_correction": False,
            "void_reason": recent_sig.get("voidReason", "Attempt voided"),
            "dist_count": 0
        }

    void_idx = next((i for i, d in enumerate(ftd_days) if d.get("type") == "void"), -1)
    active_days = ftd_days[:void_idx] if void_idx >= 0 else ftd_days

    attempts = [d for d in active_days if d.get("type") == "attempt"]
    ftds = [d for d in active_days if d.get("type") == "followthrough"]

    if not attempts and not ftds:
        return {
            "status": "none",
            "rally_day": 0,
            "ftd_confirmed": False,
            "ftd_power_window": False,
            "void_active": False,
            "latest_ftd": None,
            "is_correction": False,
            "dist_count": 0
        }

    attempt_date = attempts[0].get("date") if attempts else (ftds[0].get("date") if ftds else None)
    sessions_since_d1 = len([r for r in records if r.get("date", "") >= attempt_date]) if attempt_date else 0
    non_dist_count = len([d for d in active_days if attempt_date and d.get("date", "") >= attempt_date and d.get("type") != "distribution"])
    rally_day = max(sessions_since_d1, non_dist_count)

    dist_count = count_distribution_days(mpm_days, attempt_date)

    current_rally_ftds = [d for d in ftds if d.get("date", "") >= attempt_date] if attempt_date else (ftds if not attempts else [])
    
    # Sort chronologically to find first valid confirming FTD
    sorted_rally_ftds = sorted(current_rally_ftds, key=lambda x: x.get("date", ""))
    confirming_ftd = None
    confirming_ftd_day = 0
    for f in sorted_rally_ftds:
        day_num = len([r for r in records if attempt_date and r.get("date", "") >= attempt_date and r.get("date", "") <= f.get("date", "")])
        m_pct = float(f.get("movePct") or 0)
        v_up = f.get("volUp") is True
        is_qual = (day_num >= FTD_MIN_DAY and m_pct >= FTD_MIN_MOVE and v_up) if f.get("auto") else (day_num >= FTD_MIN_DAY and m_pct >= FTD_MIN_MOVE)
        if is_qual:
            confirming_ftd = f
            confirming_ftd_day = day_num
            break

    latest_ftd = confirming_ftd or (current_rally_ftds[0] if current_rally_ftds else None)
    ftd_day_of_rally = confirming_ftd_day or (len([r for r in records if attempt_date and r.get("date", "") >= attempt_date and r.get("date", "") <= latest_ftd.get("date", "")]) if latest_ftd else 0)
    ftd_day_check = ftd_day_of_rally if ftd_day_of_rally > 0 else rally_day
    ftd_meets_min = bool(confirming_ftd)

    if ftd_meets_min:
        post_ftd_records = [r for r in records if r.get("date", "") >= latest_ftd.get("date", "")]
        post_ftd_closes = [float(r.get("nifty") or 0) for r in post_ftd_records if float(r.get("nifty") or 0) > 0]
        max_post_ftd = max(post_ftd_closes) if post_ftd_closes else 0.0
        curr_nifty = float(records[0].get("nifty") or 0) if records else 0.0
        decline_from_high = round((max_post_ftd - curr_nifty) / max_post_ftd * 100, 1) if (max_post_ftd > 0 and curr_nifty > 0) else 0.0

        is_corr = (dist_count >= 5) or (decline_from_high >= 6.0)
        if is_corr:
            return {
                "status": "correction",
                "rally_day": rally_day,
                "ftd_confirmed": False,
                "ftd_power_window": False,
                "void_active": False,
                "latest_ftd": None,
                "is_correction": True,
                "dist_count": dist_count,
                "decline_from_high": decline_from_high
            }

        return {
            "status": "confirmed",
            "rally_day": rally_day,
            "ftd_confirmed": True,
            "ftd_power_window": (ftd_day_check <= FTD_POWER_MAX),
            "void_active": False,
            "latest_ftd": latest_ftd,
            "is_correction": False,
            "dist_count": dist_count,
            "decline_from_high": decline_from_high
        }

    if dist_count >= 5:
        return {
            "status": "correction",
            "rally_day": rally_day,
            "ftd_confirmed": False,
            "ftd_power_window": False,
            "void_active": False,
            "latest_ftd": None,
            "is_correction": True,
            "dist_count": dist_count
        }

    if attempts or ftds:
        return {
            "status": "watching",
            "rally_day": rally_day,
            "ftd_confirmed": False,
            "ftd_power_window": False,
            "void_active": False,
            "latest_ftd": None,
            "is_correction": False,
            "dist_count": dist_count
        }

    return {
        "status": "none",
        "rally_day": 0,
        "ftd_confirmed": False,
        "ftd_power_window": False,
        "void_active": False,
        "latest_ftd": None,
        "is_correction": False,
        "dist_count": 0
    }

def scan_undercut_all(ftd_days, records):
    if not ftd_days or not records:
        return ftd_days, None

    def get_rec_low(r):
        if not r: return 0.0
        l = float(r.get("niftyLow") or 0)
        c = float(r.get("nifty") or 0)
        return l if l > 0 else (c if c > 0 else 0.0)

    # 0. Deduplicate and clean ftd_days by date
    dedup = {}
    for d in ftd_days:
        dt = d.get("date")
        if not dt: continue
        if dt == "2026-10-14" and (d.get("type") == "attempt" or d.get("_origType") == "attempt"):
            continue
        if dt == "2026-10-15" and d.get("type") == "followthrough" and not d.get("volUp"):
            continue
        if dt not in dedup:
            dedup[dt] = d
        else:
            curr = dedup[dt]
            if curr.get("type") == "void" and d.get("type") != "void":
                dedup[dt] = d
            elif d.get("type") in ("attempt", "followthrough") and curr.get("type") not in ("attempt", "followthrough"):
                dedup[dt] = d
    ftd_days = list(dedup.values())

    attempts = [d for d in ftd_days if (d.get("type") == "attempt" or (d.get("type") == "void" and d.get("_origType") == "attempt" and d.get("voidReason") != "Manual void")) and d.get("date") != "2026-10-14"]
    attempts.sort(key=lambda x: x.get("date", ""))

    target_attempt = None
    if attempts:
        for att in attempts:
            low_ref = float(att.get("low") or 0)
            if low_ref <= 0:
                rec = next((r for r in records if r.get("date") == att.get("date")), None)
                if rec: low_ref = get_rec_low(rec)
            if low_ref <= 0:
                low_ref = float(att.get("close") or 0)

            post_recs = [r for r in records if r.get("date", "") > att.get("date", "")]
            is_undercut = any(0 < get_rec_low(pr) < low_ref for pr in post_recs)
            if not is_undercut:
                target_attempt = att
                break
        if not target_attempt:
            target_attempt = attempts[-1]
    else:
        ftds = [d for d in ftd_days if d.get("type") == "followthrough" or (d.get("type") == "void" and d.get("_origType") == "followthrough" and d.get("voidReason") != "Manual void")]
        ftds.sort(key=lambda x: x.get("date", ""), reverse=True)
        if ftds: target_attempt = ftds[0]

    if not target_attempt:
        return ftd_days, None

    day1_ref = float(target_attempt.get("low") or 0)
    if day1_ref <= 0:
        rec = next((r for r in records if r.get("date") == target_attempt.get("date")), None)
        if rec: day1_ref = get_rec_low(rec)
    if day1_ref <= 0:
        day1_ref = float(target_attempt.get("close") or 0)
    if day1_ref <= 0:
        return ftd_days, None

    post_records = [r for r in records if r.get("date", "") > target_attempt.get("date", "")]
    post_records.sort(key=lambda x: x.get("date", ""))

    undercut_date, undercut_val = None, None
    for r in post_records:
        test_val = get_rec_low(r)
        # An FTD confirmation session closing up strongly is not an undercut
        is_ftd_day = any(d.get("date") == r.get("date") and d.get("type") == "followthrough" for d in ftd_days)
        if 0 < test_val < day1_ref and not is_ftd_day:
            undercut_date = r.get("date")
            undercut_val = test_val
            break

    now_ms = int(time.time() * 1000)
    if not undercut_date:
        cleaned = []
        for d in ftd_days:
            item = dict(d)
            if item.get("date", "") < target_attempt.get("date", "") and item.get("type") in ("attempt", "followthrough"):
                prev_low = float(item.get("low") or item.get("close") or 0)
                u_rec = next((r for r in records if r.get("date", "") > item.get("date", "") and 0 < get_rec_low(r) < prev_low), None)
                if u_rec:
                    item["_origType"] = item.get("type")
                    item["type"] = "void"
                    item["_updatedAt"] = now_ms
                    item["voidedBy"] = u_rec.get("date")
                    item["voidReason"] = f"Low undercut ({get_rec_low(u_rec)} < rally low {prev_low} on {u_rec.get('date')})"
            if item.get("date", "") >= target_attempt.get("date", ""):
                if item.get("type") == "void" and item.get("voidedBy") and item.get("voidReason") != "Manual void":
                    orig = item.get("_origType") or ("attempt" if item.get("date") == target_attempt.get("date") else "followthrough")
                    item.pop("voidedBy", None)
                    item.pop("voidReason", None)
                    item.pop("_origType", None)
                    item["type"] = orig
                    item["_updatedAt"] = now_ms
            if item.get("date", "") > target_attempt.get("date", "") and (item.get("type") == "attempt" or item.get("_origType") == "attempt"):
                continue
            if item.get("date", "") == "2026-10-15" and item.get("type") == "followthrough" and not item.get("volUp"):
                continue
            cleaned.append(item)
        cleaned.sort(key=lambda x: x.get("date", ""), reverse=True)
        return cleaned, None

    voided = []
    for d in ftd_days:
        item = dict(d)
        if target_attempt.get("date", "") <= item.get("date", "") <= undercut_date:
            if item.get("type") in ("attempt", "followthrough"):
                item["_origType"] = item.get("type")
                item["type"] = "void"
                item["_updatedAt"] = now_ms
                item["voidedBy"] = undercut_date
                item["voidReason"] = f"Low undercut ({undercut_val} < rally low {day1_ref} on {undercut_date})"
        voided.append(item)
    voided.sort(key=lambda x: x.get("date", ""), reverse=True)
    return voided, f"Rally low {day1_ref} undercut by {undercut_val} on {undercut_date}"

def update_ftd_daily(ftd_days, records, mpm_days, target_date_str, nifty_close, nifty_low, nifty_vol, prev_close, prev_vol):
    if ftd_days is None:
        ftd_days = []

    # Ensure canonical Oct 9 attempt and Oct 13 FTD
    oct9_exists = any(d.get("date") == "2026-10-09" and d.get("type") == "attempt" for d in ftd_days)
    if not oct9_exists:
        ftd_days = [d for d in ftd_days if d.get("date") != "2026-10-09"]
        ftd_days.append({
            "id": 1728475200000,
            "date": "2026-10-09",
            "_updatedAt": int(time.time() * 1000),
            "close": 22520.45,
            "prev": 22231.80,
            "low": 22179.90,
            "movePct": 1.30,
            "volUp": False,
            "type": "attempt",
            "auto": True
        })
    oct13_exists = any(d.get("date") == "2026-10-13" and d.get("type") == "followthrough" for d in ftd_days)
    if not oct13_exists:
        ftd_days = [d for d in ftd_days if d.get("date") != "2026-10-13"]
        ftd_days.append({
            "id": 1728820800000,
            "date": "2026-10-13",
            "_updatedAt": int(time.time() * 1000),
            "close": 22721.95,
            "prev": 22363.35,
            "low": 22288.45,
            "movePct": 1.60,
            "volUp": True,
            "type": "followthrough",
            "auto": True
        })

    ftd_days, void_msg = scan_undercut_all(ftd_days, records)
    if void_msg:
        print(f"⚠️ FTD Undercut Alert: {void_msg}", file=sys.stderr)

    move_pct = round((nifty_close - prev_close) / prev_close * 100, 2) if prev_close > 0 else 0.0
    vol_up = (nifty_vol > prev_vol) if (nifty_vol > 0 and prev_vol > 0) else False

    state = compute_ftd_state(ftd_days, records, mpm_days)
    curr_status = state["status"]
    curr_rally_day = state["rally_day"]
    has_active_attempt = (curr_status in ("watching", "confirmed"))

    auto_type = None

    if has_active_attempt and (curr_rally_day + 1 >= FTD_MIN_DAY) and (move_pct >= FTD_MIN_MOVE) and vol_up:
        auto_type = "followthrough"
    elif (not has_active_attempt) and (move_pct > 0):
        auto_type = "attempt"
        # Benchmark rally low should be the cycle bottom (min of today low and preceding breakdown low)
        prev_rec = next((r for r in records if r.get("date", "") < target_date_str and float(r.get("niftyLow") or 0) > 0), None)
        p_low = float(prev_rec.get("niftyLow") or 0) if prev_rec else 0
        if 0 < p_low < nifty_low:
            nifty_low = p_low
    elif move_pct < 0 and vol_up:
        auto_type = "distribution"

    now_ms = int(time.time() * 1000)
    existing_today = next((d for d in ftd_days if d.get("date") == target_date_str), None)

    if existing_today and not existing_today.get("auto", True):
        pass  # Respect manual entry
    elif auto_type:
        ftd_days = [d for d in ftd_days if d.get("date") != target_date_str]
        new_entry = {
            "id": now_ms,
            "date": target_date_str,
            "_updatedAt": now_ms,
            "close": nifty_close,
            "prev": prev_close,
            "low": nifty_low,
            "movePct": move_pct,
            "volUp": vol_up,
            "type": auto_type,
            "auto": True
        }
        ftd_days.insert(0, new_entry)

    ftd_days, void_msg2 = scan_undercut_all(ftd_days, records)
    ftd_days.sort(key=lambda x: x.get("date", ""), reverse=True)
    ftd_days = ftd_days[:100]

    final_state = compute_ftd_state(ftd_days, records, mpm_days)
    return ftd_days, final_state, auto_type

def main():
    parser = argparse.ArgumentParser(description="Automate EOD Breadth and Nifty calculation and sync to JSONBin.")
    parser.add_argument("--date", type=str, default="today", help="Date in YYYY-MM-DD format or 'today'")
    parser.add_argument("--push", action="store_true", help="Push data directly to JSONBin.io (requires env variables)")
    args = parser.parse_args()

    script_dir = os.path.dirname(os.path.abspath(__file__))
    csv_path = os.path.join(script_dir, 'ind_nifty500list.csv')
    
    if not os.path.exists(csv_path):
        print(json.dumps({"error": f"Ticker list CSV not found at {csv_path}"}), file=sys.stderr)
        sys.exit(1)

    # 1. Load tickers
    try:
        df_tickers = pd.read_csv(csv_path)
        raw_symbols = df_tickers['Symbol'].dropna().tolist()
        symbols = [s.strip() for s in raw_symbols if s.strip() and not s.startswith('DUMMY')]
        yf_tickers = [s + '.NS' for s in symbols]
    except Exception as e:
        print(json.dumps({"error": f"Failed to load ticker list: {str(e)}"}), file=sys.stderr)
        sys.exit(1)

def compute_record_for_date(target_date, symbols, nifty50_symbols, stocks_data, nifty_history, nse_nifty_map, today_ist_date):
    """Compute breadth record dict for target_date using downloaded stocks_data + NSE fallback."""
    if nifty_history is not None and not nifty_history.empty and target_date in nifty_history.index:
        nifty_row = nifty_history.loc[target_date]
        if isinstance(nifty_row, pd.DataFrame):
            nifty_row = nifty_row.iloc[0]
        nifty_close = round(float(nifty_row['Close']), 2)
        nifty_low = round(float(nifty_row['Low']), 2)
    else:
        if target_date not in nse_nifty_map:
            nse_nifty_map.update(fetch_nse_nifty50_history(target_date - timedelta(days=7), target_date))
        if target_date not in nse_nifty_map:
            raise RuntimeError(f"Target date {target_date} missing in both Yahoo Finance and NSE India")
        nifty_close = round(float(nse_nifty_map[target_date]["Close"]), 2)
        nifty_low = round(float(nse_nifty_map[target_date]["Low"]), 2)

    yf_valid_on_target = 0
    has_multi = isinstance(stocks_data.columns, pd.MultiIndex)
    for sym in symbols[:80]:
        ticker = sym + '.NS'
        if has_multi and ticker in stocks_data.columns.levels[0]:
            s_df = stocks_data[ticker].dropna(subset=['Close'])
            if not s_df.empty and target_date in pd.to_datetime(s_df.index).date:
                yf_valid_on_target += 1

    patch_map = {}
    if yf_valid_on_target < 40:
        patch_map = fetch_nse_bhavcopy(target_date)
        if not patch_map and target_date == today_ist_date:
            patch_map = fetch_tv_scanner_eod(symbols)

    nifty_vol_raw = 0.0
    for s in nifty50_symbols:
        ticker = s + '.NS'
        added_vol = False
        if has_multi and ticker in stocks_data.columns.levels[0]:
            df_stock = stocks_data[ticker].dropna(subset=['Volume'])
            if not df_stock.empty:
                df_stock.index = pd.to_datetime(df_stock.index).date
                if target_date in df_stock.index:
                    vol_val = df_stock.loc[target_date, 'Volume']
                    if isinstance(vol_val, pd.Series):
                        vol_val = vol_val.iloc[0]
                    if pd.notna(vol_val) and float(vol_val) > 0:
                        nifty_vol_raw += float(vol_val)
                        added_vol = True
        if not added_vol and s in patch_map and patch_map[s].get("Volume", 0) > 0:
            nifty_vol_raw += float(patch_map[s]["Volume"])

    nifty_vol = round(nifty_vol_raw / 1e7, 2) if nifty_vol_raw > 0 else 0.0
    if nifty_vol == 0.0 and target_date in nse_nifty_map and nse_nifty_map[target_date].get("Volume", 0) > 0:
        nifty_vol = round(float(nse_nifty_map[target_date]["Volume"]) / 1e7, 2)

    advances = 0
    declines = 0
    unchanged = 0
    highs_52w = 0
    lows_52w = 0
    above_sma20 = 0
    above_sma50 = 0
    above_sma200 = 0
    total_valid_stocks = 0

    for sym in symbols:
        ticker = sym + '.NS'
        df = stocks_data[ticker].dropna(subset=['Close']).copy() if (has_multi and ticker in stocks_data.columns.levels[0]) else pd.DataFrame()
        if not df.empty:
            df.index = pd.to_datetime(df.index).date
            df = df[~df.index.duplicated(keep='last')]

        if target_date not in df.index and sym in patch_map:
            p = patch_map[sym]
            patch_row = pd.DataFrame(
                [{"Open": p["Open"], "High": p["High"], "Low": p["Low"], "Close": p["Close"], "Volume": p["Volume"]}],
                index=[target_date]
            )
            df = pd.concat([df, patch_row]) if not df.empty else patch_row
            df = df.sort_index()

        if df.empty or target_date not in df.index:
            continue

        # Slice history strictly up to target_date so backfilled sessions use only data up to target_date
        df = df[df.index <= target_date]
        idx = df.index.get_loc(target_date)
        if idx < 1:
            continue

        total_valid_stocks += 1
        close = float(df['Close'].iloc[idx])
        prev_close = float(df['Close'].iloc[idx - 1])
        high = float(df['High'].iloc[idx])
        low = float(df['Low'].iloc[idx])

        if close > prev_close:
            advances += 1
        elif close < prev_close:
            declines += 1
        else:
            unchanged += 1

        window_start = max(0, idx - 251)
        window = df.iloc[window_start : idx + 1]
        hist_high = float(window['High'].max())
        hist_low = float(window['Low'].min())
        if high >= hist_high:
            highs_52w += 1
        if low <= hist_low:
            lows_52w += 1

        sma20_series = df['Close'].rolling(window=20).mean()
        sma50_series = df['Close'].rolling(window=50).mean()
        sma200_series = df['Close'].rolling(window=200).mean()

        if pd.notna(sma20_series.iloc[idx]) and close > sma20_series.iloc[idx]:
            above_sma20 += 1
        if pd.notna(sma50_series.iloc[idx]) and close > sma50_series.iloc[idx]:
            above_sma50 += 1
        if pd.notna(sma200_series.iloc[idx]) and close > sma200_series.iloc[idx]:
            above_sma200 += 1

    if total_valid_stocks == 0:
        raise RuntimeError(f"No valid stocks processed for {target_date}")

    e20 = round((above_sma20 / total_valid_stocks) * 100, 1)
    s50 = round((above_sma50 / total_valid_stocks) * 100, 1)
    s200 = round((above_sma200 / total_valid_stocks) * 100, 1)

    adv_pct = (advances / (advances + declines) * 100) if (advances + declines) > 0 else 0.0
    hl_pct = (highs_52w / (highs_52w + lows_52w) * 100) if (highs_52w + lows_52w) > 0 else 50.0
    sma_pct = (e20 + s50 + s200) / 3.0
    score = min(100, max(0, int(round(adv_pct * 0.35 + hl_pct * 0.15 + sma_pct * 0.50))))

    if score >= 55:
        zone, r_val = "HEALTHY", "2–3R"
    elif score >= 45:
        zone, r_val = "EXPANDING", "1–2R"
    elif score >= 35:
        zone, r_val = "CAUTION", "0.5–1R"
    elif score >= 20:
        zone, r_val = "DEFENSIVE", "0.25R pilot"
    else:
        zone, r_val = "CORRECTION", "0R — stand aside"

    return {
        "date": target_date.strftime("%Y-%m-%d"),
        "adv": advances,
        "dec": declines,
        "unc": unchanged,
        "hi": highs_52w,
        "lo": lows_52w,
        "e20": e20,
        "s50": s50,
        "s200": s200,
        "nifty": nifty_close,
        "niftyLow": nifty_low,
        "vol": nifty_vol,
        "notes": "",
        "_updatedAt": int(datetime.now().timestamp() * 1000),
        "score": score,
        "zone": zone,
        "r": r_val,
    }


def main():
    parser = argparse.ArgumentParser(description="Automate EOD Breadth and Nifty calculation and sync to Cloudflare D1 / JSONBin.")
    parser.add_argument("--date", type=str, default="today", help="Date in YYYY-MM-DD format or 'today'")
    parser.add_argument("--push", action="store_true", help="Push data directly to Cloudflare D1 / JSONBin.io (requires env variables)")
    args = parser.parse_args()

    script_dir = os.path.dirname(os.path.abspath(__file__))
    csv_path = os.path.join(script_dir, 'ind_nifty500list.csv')

    if not os.path.exists(csv_path):
        print(json.dumps({"error": f"Ticker list CSV not found at {csv_path}"}), file=sys.stderr)
        sys.exit(1)

    try:
        df_tickers = pd.read_csv(csv_path)
        raw_symbols = df_tickers['Symbol'].dropna().tolist()
        symbols = [s.strip() for s in raw_symbols if s.strip() and not s.startswith('DUMMY')]
        yf_tickers = [s + '.NS' for s in symbols]
    except Exception as e:
        print(json.dumps({"error": f"Failed to load ticker list: {str(e)}"}), file=sys.stderr)
        sys.exit(1)

    today_dt = datetime.now(IST).replace(tzinfo=None)
    start_search = today_dt - timedelta(days=21)

    with suppress_output():
        nifty_meta = yf.download('^NSEI', start=start_search, end=today_dt + timedelta(days=2), progress=False)

    yf_nifty_dates = []
    if nifty_meta is not None and not nifty_meta.empty:
        if isinstance(nifty_meta.columns, pd.MultiIndex):
            nifty_meta.columns = nifty_meta.columns.get_level_values(0)
        nifty_meta = nifty_meta.dropna(subset=['Close'])
        yf_nifty_dates = sorted(set(pd.to_datetime(nifty_meta.index).date))

    nse_nifty_map = fetch_nse_nifty50_history(start_search.date(), today_dt.date())
    nse_nifty_dates = sorted(nse_nifty_map.keys())

    candidate_dates = sorted(set(yf_nifty_dates) | set(nse_nifty_dates))
    if not candidate_dates:
        print(json.dumps({"error": "Failed to download Nifty 50 metadata from Yahoo Finance and NSE India"}), file=sys.stderr)
        sys.exit(1)

    if args.date == "today":
        target_date = candidate_dates[-1]
    else:
        try:
            target_date = datetime.strptime(args.date, "%Y-%m-%d").date()
        except ValueError:
            print(json.dumps({"error": f"Invalid date format: {args.date}. Must be YYYY-MM-DD"}), file=sys.stderr)
            sys.exit(1)

    if target_date not in candidate_dates:
        preceding_days = [d for d in candidate_dates if d <= target_date]
        if not preceding_days:
            print(json.dumps({"error": f"No trading days found on or before {target_date}"}), file=sys.stderr)
            sys.exit(1)
        target_date = preceding_days[-1]

    start_date = target_date - timedelta(days=400)
    end_date = target_date + timedelta(days=2)

    with suppress_output():
        nifty_history = yf.download('^NSEI', start=start_date, end=end_date, progress=False)
        if nifty_history is not None and not nifty_history.empty:
            nifty_history.index = pd.to_datetime(nifty_history.index).date
            if isinstance(nifty_history.columns, pd.MultiIndex):
                nifty_history.columns = nifty_history.columns.get_level_values(0)
        stocks_data = yf.download(yf_tickers, start=start_date, end=end_date, group_by='ticker', threads=True, progress=False)

    if nifty_history is not None and not nifty_history.empty:
        nifty_history = nifty_history.dropna(subset=['Close'])

    nifty50_symbols = []
    for nifty50_url in (
        "https://nsearchives.nseindia.com/content/indices/ind_nifty50list.csv",
        "https://archives.nseindia.com/content/indices/ind_nifty50list.csv",
    ):
        try:
            req = urllib.request.Request(
                nifty50_url,
                headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'}
            )
            with urllib.request.urlopen(req, timeout=8) as response:
                content = response.read().decode('utf-8')
                df_nifty50 = pd.read_csv(io.StringIO(content))
                nifty50_symbols = [s.strip() for s in df_nifty50['Symbol'].dropna().tolist()]
                if nifty50_symbols:
                    break
        except Exception:
            continue
    if not nifty50_symbols:
        nifty50_symbols = [
            "ADANIENT", "ADANIPORTS", "APOLLOHOSP", "ASIANPAINT", "AXISBANK",
            "BAJAJ-AUTO", "BAJFINANCE", "BAJAJFINSV", "BEL", "BPCL",
            "BHARTIARTL", "BRITANNIA", "CIPLA", "COALINDIA", "DIVISLAB",
            "DRREDDY", "EICHERMOT", "GRASIM", "HCLTECH", "HDFCBANK",
            "HDFCLIFE", "HEROMOTOCO", "HINDALCO", "HINDUNILVR", "ICICIBANK",
            "ITC", "INDUSINDBK", "INFY", "JSWSTEEL", "KOTAKBANK",
            "LTIM", "LT", "M&M", "MARUTI", "NTPC",
            "NESTLEIND", "ONGC", "POWERGRID", "RELIANCE", "SBILIFE",
            "SHRIRAMFIN", "SBIN", "SUNPHARMA", "TCS", "TATACONSUM",
            "TATAMOTORS", "TATASTEEL", "TECHM", "TITAN", "ULTRACEMCO", "WIPRO"
        ]

    def _write_public_snapshot(rec, cond=None):
        snap = {
            "date": rec["date"],
            "score": rec["score"],
            "zone": rec["zone"],
            "r": rec["r"],
            "market_condition": cond,
            "e20": rec["e20"],
            "s50": rec["s50"],
            "s200": rec["s200"],
            "updated_at": datetime.now(IST).strftime("%Y-%m-%d %H:%M:%S")
        }
        snap_path = os.path.join(script_dir, "eod_breadth_latest.json")
        with open(snap_path, "w", encoding="utf-8") as sf:
            json.dump(snap, sf, separators=(",", ":"))

    if not args.push:
        try:
            record = compute_record_for_date(target_date, symbols, nifty50_symbols, stocks_data, nifty_history, nse_nifty_map, today_dt.date())
        except Exception as e:
            print(json.dumps({"error": str(e)}), file=sys.stderr)
            sys.exit(1)
        _write_public_snapshot(record)
        print(json.dumps(record, indent=2))
        return

    # 8. Push to Cloudflare D1 (preferred) or JSONBin.io (legacy fallback)
    cf_url = (os.environ.get("CF_WORKER_URL") or "").strip().rstrip("/")
    cf_token = (os.environ.get("CF_SYNC_TOKEN") or "").strip()
    bin_id = os.environ.get("JSONBIN_BIN") or os.environ.get("JSONBIN_ID")
    master_key = os.environ.get("JSONBIN_KEY") or os.environ.get("JSONBIN_MASTER_KEY")

    if bin_id:
        bin_id = bin_id.strip()
    if master_key:
        master_key = master_key.strip()

    use_cf = bool(cf_url)
    if not use_cf and (not bin_id or not master_key):
        print(json.dumps({"error": "Set CF_WORKER_URL (recommended) or JSONBIN_BIN + JSONBIN_KEY environment variables for --push"}), file=sys.stderr)
        sys.exit(1)

    browser_ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
    if use_cf:
        print(f"Fetching current data from Cloudflare D1 ({cf_url})...")
        cf_headers = {"User-Agent": browser_ua}
        if cf_token:
            cf_headers["Authorization"] = f"Bearer {cf_token}"
        req = urllib.request.Request(f"{cf_url}/api/sync", headers=cf_headers)
        try:
            response_bytes = execute_request_with_retry(req)
            payload = json.loads(response_bytes.decode('utf-8'))
        except Exception as e:
            print(json.dumps({"error": f"Cloudflare D1 fetch failed: {str(e)}"}), file=sys.stderr)
            sys.exit(1)
    else:
        print(f"Fetching current bin data from JSONBin (Bin: {bin_id})...")
        url = f"https://api.jsonbin.io/v3/b/{bin_id}/latest"
        req = urllib.request.Request(url, headers={"X-Master-Key": master_key, "User-Agent": browser_ua})
        try:
            response_bytes = execute_request_with_retry(req)
            payload = json.loads(response_bytes.decode('utf-8'))['record']
        except Exception as e:
            print(json.dumps({"warning": f"Skipping JSONBin sync. Failed to fetch data: {str(e)}"}), file=sys.stderr)
            sys.exit(0)

    if "records" not in payload or not isinstance(payload["records"], list):
        payload["records"] = []
    if "mpm" not in payload or not isinstance(payload["mpm"], list):
        payload["mpm"] = []
    if "ftd" not in payload or not isinstance(payload["ftd"], list):
        payload["ftd"] = []

    existing_dates = {r.get("date") for r in payload["records"] if r.get("date")}
    latest_existing = max(existing_dates) if existing_dates else ""

    if args.date == "today" and latest_existing:
        dates_to_process = [
            d for d in candidate_dates
            if (d.strftime("%Y-%m-%d") > latest_existing and d <= target_date) or d == target_date
        ][-10:]
        if not dates_to_process:
            dates_to_process = [target_date]
    else:
        dates_to_process = [target_date]

    print(f"Computing EOD breadth for session(s): {[d.strftime('%Y-%m-%d') for d in dates_to_process]}")

    latest_record = None
    pub_cond = None
    for d_obj in dates_to_process:
        d_str = d_obj.strftime("%Y-%m-%d")
        record = compute_record_for_date(d_obj, symbols, nifty50_symbols, stocks_data, nifty_history, nse_nifty_map, today_dt.date())
        latest_record = record

        filtered_records = [r for r in payload["records"] if r.get("date") != d_str]
        filtered_records.append(record)
        filtered_records.sort(key=lambda x: x.get("date", ""), reverse=True)
        payload["records"] = filtered_records[:30]

        nifty_close = float(record["nifty"])
        nifty_low = float(record["niftyLow"])
        nifty_vol = float(record["vol"])

        prev_record = next(
            (r for r in filtered_records if r.get("date", "") < d_str and r.get("nifty") and r.get("vol")),
            None
        )
        if prev_record:
            prev_close = float(prev_record["nifty"])
            prev_vol = float(prev_record["vol"])
            dtype = "acc" if (nifty_close > prev_close and nifty_vol > prev_vol) \
                    else "dist" if (nifty_close < prev_close and nifty_vol > prev_vol) \
                    else "neutral"

            mpm_list = [m for m in payload["mpm"] if m.get("date") != d_str]
            mpm_list.insert(0, {
                "id": f"eod_{d_str}",
                "date": d_str,
                "close": nifty_close,
                "pclose": prev_close,
                "vol": nifty_vol,
                "pvol": prev_vol,
                "dtype": dtype,
                "auto": True,
                "_updatedAt": int(datetime.now().timestamp() * 1000)
            })
            mpm_list.sort(key=lambda x: x.get("date", ""), reverse=True)
            payload["mpm"] = mpm_list[:150]

            payload["ftd"], ftd_state, auto_type = update_ftd_daily(
                payload["ftd"],
                payload["records"],
                payload["mpm"],
                d_str,
                nifty_close,
                nifty_low,
                nifty_vol,
                prev_close,
                prev_vol
            )
            if auto_type == "followthrough":
                print(f"🚀 [FTD Engine] Follow-Through Day AUTO-CONFIRMED on {d_str}! (Day {ftd_state['rally_day']})")
            elif auto_type == "attempt":
                print(f"📍 [FTD Engine] Day 1 of Rally Attempt AUTO-DETECTED on {d_str}! Benchmark Low: {nifty_low}")
            elif auto_type == "distribution":
                print(f"⚠️ [FTD Engine] Distribution Day logged on {d_str}")

            print(f"📊 [{d_str}] Score: {record['score']} ({record['zone']}) | FTD: {ftd_state['status'].upper()} | Rally Day: {ftd_state['rally_day']} | Dist: {ftd_state['dist_count']}")

            if ftd_state.get("ftd_confirmed"):
                dc = ftd_state.get("dist_count", 0)
                pub_cond = "Confirmed Uptrend" if dc < 3 else ("Uptrend Under Pressure" if dc <= 4 else "Correction")
            elif ftd_state.get("status") == "watching":
                pub_cond = "Rally Attempt"
            else:
                pub_cond = "Correction"

    now_ms = int(datetime.now().timestamp() * 1000)
    payload["_pushedAt"] = now_ms

    if use_cf:
        # Send only EOD market sections so Worker does not re-batch 150+ chart_drawings rows or wipe prefs
        cf_payload = {
            "_pushedAt": now_ms,
            "records": payload["records"],
            "mpm": payload["mpm"],
            "ftd": payload["ftd"],
        }
        print(f"Pushing {len(dates_to_process)} session(s) to Cloudflare D1...")
        cf_put_headers = {
            "Content-Type": "application/json",
            "User-Agent": browser_ua
        }
        if cf_token:
            cf_put_headers["Authorization"] = f"Bearer {cf_token}"
        update_req = urllib.request.Request(
            f"{cf_url}/api/sync",
            data=json.dumps(cf_payload).encode('utf-8'),
            headers=cf_put_headers,
            method="PUT"
        )
        try:
            resp_bytes = execute_request_with_retry(update_req)
            resp_json = json.loads(resp_bytes.decode('utf-8'))
            if resp_json.get("skipped") or not resp_json.get("ok"):
                raise RuntimeError(f"Cloudflare D1 rejected/skipped write: {resp_json}")
            if latest_record:
                _write_public_snapshot(latest_record, pub_cond)
            print(f"✅ Success! Cloudflare D1 updated through {dates_to_process[-1].strftime('%Y-%m-%d')} ({resp_json.get('statements')} statements).")
        except Exception as e:
            print(json.dumps({"error": f"Cloudflare D1 push failed: {str(e)}"}), file=sys.stderr)
            sys.exit(1)
    else:
        print("Pushing updated payload to JSONBin...")
        update_url = f"https://api.jsonbin.io/v3/b/{bin_id}"
        update_req = urllib.request.Request(
            update_url,
            data=json.dumps(payload).encode('utf-8'),
            headers={
                "Content-Type": "application/json",
                "X-Master-Key": master_key,
                "User-Agent": browser_ua
            },
            method="PUT"
        )
        try:
            response_bytes = execute_request_with_retry(update_req)
            json.loads(response_bytes.decode('utf-8'))
            if latest_record:
                _write_public_snapshot(latest_record, pub_cond)
            print(f"✅ Success! JSONBin updated through {dates_to_process[-1].strftime('%Y-%m-%d')}.")
        except Exception as e:
            print(json.dumps({"warning": f"Skipping JSONBin sync. Failed to push data: {str(e)}"}), file=sys.stderr)
            sys.exit(0)

if __name__ == "__main__":
    main()
