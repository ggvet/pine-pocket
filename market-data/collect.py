"""Collects the market data Pine Pocket has no source for, into market.json.

Every value is dated on the day it became public, not the day it describes, so a
backtest cannot see a number early. History before the first run uses the usual
publication delay of each series; later values use the day this job first saw them.
Values already saved are never changed: later revisions are ignored.
Needs only Python and curl. Run: python market-data/collect.py [--rebuild]
"""
import csv, io, json, math, subprocess, sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

OUT = Path(__file__).with_name("market.json")
FROM = date(2010, 1, 1)
NOW = datetime.now(timezone.utc)
TODAY = NOW.date()
EPOCH = date(1970, 1, 1)
FRED = "https://fred.stlouisfed.org/graph/fredgraph.csv?id="
CBOE = "https://cdn.cboe.com/api/global/us_indices/daily_prices/%s_History.csv"
num = lambda d: (d - EPOCH).days


def get(url):
    # curl, because FRED does not answer Python's own downloader reliably.
    cmd = ["curl", "-sSfL", "--max-time", "40", "--retry", "3", "--retry-delay", "4", url]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr.strip()[:200])
    return r.stdout


def fred(code):
    out = {}
    for r in list(csv.reader(io.StringIO(get(FRED + code))))[1:]:
        if len(r) > 1 and r[1] not in ("", "."):
            out[date.fromisoformat(r[0])] = float(r[1])
    if not out:
        raise ValueError("no data")
    return out


def close(code, scale=1.0, digits=4):
    return lambda: {d: [round(v * scale, digits)] for d, v in fred(code).items()}


def year_ago(d):
    return d.replace(year=d.year - 1)


def yoy(code):
    def f():
        x = fred(code)
        return {d: [round((v / x[year_ago(d)] - 1) * 100, 2)] for d, v in x.items() if d.day == 1 and year_ago(d) in x}
    return f


def monthly_change(code):
    def f():
        x = fred(code)
        prev = lambda d: (d - timedelta(days=1)).replace(day=1)
        return {d: [round(v - x[prev(d)], 1)] for d, v in x.items() if prev(d) in x}
    return f


def cboe(name):
    def f():
        out = {}
        for r in list(csv.reader(io.StringIO(get(CBOE % name))))[1:]:
            d, v = datetime.strptime(r[0], "%m/%d/%Y").date(), [round(float(x), 2) for x in r[1:]]
            # Today's row can still move until the US close.
            if v[-1] > 0 and (d < TODAY or NOW.hour >= 22):
                out[d] = v if len(v) == 4 else v[:1]
        return out
    return f


def deribit(coin):
    def f():
        out, end = {}, int(NOW.timestamp() * 1000)
        for _ in range(8):
            q = f"currency={coin}&start_timestamp=1600000000000&end_timestamp={end}&resolution=1D"
            r = json.loads(get("https://www.deribit.com/api/v2/public/get_volatility_index_data?" + q))["result"]
            for t, *v in r["data"]:
                d = datetime.fromtimestamp(t / 1000, timezone.utc).date()
                if d < TODAY:
                    out[d] = v
            if not r.get("continuation"):
                break
            end = r["continuation"]
        return out
    return f


def net_liquidity():
    fed, tga, rrp = fred("WALCL"), fred("WDTGAL"), fred("RRPONTSYD")
    out = {}
    for d, v in fed.items():
        repo = next((rrp[d - timedelta(days=i)] for i in range(6) if d - timedelta(days=i) in rrp), None)
        if d in tga and repo is not None:
            out[d] = [round((v - tga[d]) / 1000 - repo, 1)]
    return out


# name: (description, group, unit, how often, usual days until public, source, other names)
D, W, M = "daily", "weekly", "monthly"
SERIES = {
    "VIX": ("S&P 500 volatility, 30 days", "Volatility", "pts", D, 0, cboe("VIX"), ["VIXCLS"]),
    "VIX3M": ("S&P 500 volatility, 3 months", "Volatility", "pts", D, 0, cboe("VIX3M"), ["VXVCLS"]),
    "SKEW": ("Price of S&P 500 crash protection", "Volatility", "pts", D, 0, cboe("SKEW"), []),
    "DVOLBTC": ("Bitcoin options volatility", "Volatility", "pts", D, 0, deribit("BTC"), ["DVOL"]),
    "DVOLETH": ("Ethereum options volatility", "Volatility", "pts", D, 0, deribit("ETH"), []),
    "US02Y": ("US 2-year yield", "Rates", "%", D, 1, close("DGS2"), ["DGS2"]),
    "US10Y": ("US 10-year yield", "Rates", "%", D, 1, close("DGS10"), ["DGS10"]),
    "US30Y": ("US 30-year yield", "Rates", "%", D, 1, close("DGS30"), ["DGS30"]),
    "REAL10Y": ("US 10-year yield after inflation", "Rates", "%", D, 1, close("DFII10"), ["DFII10"]),
    "INFL10Y": ("Expected inflation, 10 years", "Rates", "%", D, 1, close("T10YIE"), ["T10YIE"]),
    "FEDRATE": ("Fed funds rate", "Rates", "%", D, 1, close("DFF"), ["DFF"]),
    "HYSPREAD": ("High-yield credit spread", "Credit", "%", D, 1, close("BAMLH0A0HYM2"), ["BAMLH0A0HYM2"]),
    "IGSPREAD": ("Investment-grade credit spread", "Credit", "%", D, 1, close("BAMLC0A0CM"), ["BAMLC0A0CM"]),
    "NFCI": ("US financial conditions, above 0 is tight", "Credit", "idx", W, 5, close("NFCI"), []),
    "CPIYOY": ("US inflation, yearly", "Economy", "%", M, 48, yoy("CPIAUCSL"), []),
    "CORECPI": ("US core inflation, yearly", "Economy", "%", M, 48, yoy("CPILFESL"), []),
    "COREPCE": ("US core PCE inflation, yearly", "Economy", "%", M, 61, yoy("PCEPILFE"), []),
    "UNRATE": ("US unemployment rate", "Economy", "%", M, 38, close("UNRATE"), []),
    "PAYROLLS": ("US jobs added in the month, thousands", "Economy", "k", M, 38, monthly_change("PAYEMS"), []),
    "CLAIMS": ("US weekly jobless claims, thousands", "Economy", "k", W, 5, close("ICSA", 0.001, 1), ["ICSA"]),
    "FEDASSETS": ("Fed balance sheet, $ billion", "Liquidity", "$bn", W, 1, close("WALCL", 0.001, 1), ["WALCL"]),
    "NETLIQ": ("Fed assets minus Treasury cash and reverse repo, $ billion", "Liquidity", "$bn", W, 1, net_liquidity, []),
    "M2YOY": ("US money supply, yearly", "Liquidity", "%", M, 58, yoy("M2SL"), []),
}


import positions

for k, (*x, source, alias) in positions.SERIES.items():
    SERIES[k] = (*x, (lambda f, k: lambda: f(OLD.get(k, {}).get("rows", []), TODAY))(source, k), alias)
OLD = {}


def public_day(d, how, lag):
    p = d + timedelta(days=lag)
    while how == D and lag and p.weekday() > 4:  # daily figures come out on working days
        p += timedelta(days=1)
    return min(p, TODAY)


def check(name, unit, values, rows):
    """Saved values are permanent, so refuse a source whose answer makes no sense."""
    for d, v in values.items():
        if not v or len(v) not in (1, 4) or not all(isinstance(x, (int, float)) and math.isfinite(x) for x in v):
            raise ValueError(f"{d} is not a number")
        if d > TODAY:
            raise ValueError(f"{d} is in the future")
        if unit == "%" and abs(v[-1]) > 60 or unit == "pts" and not 0 < v[-1] < 1000:
            raise ValueError(f"{d}: {v[-1]} is outside the possible range")
        if len(v) == 4 and (v[1] < max(v) or v[2] > min(v)):
            raise ValueError(f"{d}: high or low does not match")
    # The answer must still agree with what was saved before. If not, the source changed its unit or meaning.
    old = {r[0]: r[-1] for r in rows[-250:]}
    both = [(old[num(d)], v[-1]) for d, v in values.items() if num(d) in old]
    if len(rows) > 20 and not both:
        raise ValueError("no overlap with the saved values")
    size = sum(abs(a) for a, _ in both) / max(len(both), 1)
    if size and sum(abs(a - b) for a, b in both) / len(both) > 0.25 * size:
        raise ValueError("does not agree with the saved values")
    return values


def main():
    old = {}
    if OUT.exists() and "--rebuild" not in sys.argv:
        old = json.loads(OUT.read_text())["series"]
        OLD.update(old)
    series, failed = {}, []
    for name, (text, group, unit, how, lag, source, alias) in SERIES.items():
        rows = old.get(name, {}).get("rows", [])
        try:
            seen, last, first_run = {r[0] for r in rows}, rows[-1][0] if rows else -1, not rows
            values = {d: v for d, v in source().items() if d >= FROM}
            for d, v in sorted(check(name, unit, values, rows).items()):
                if d < FROM or num(d) in seen or num(d) <= last:
                    continue
                known = public_day(d, how, lag) if first_run or how in (D, positions.E) else TODAY
                rows.append([num(d), num(known), *v])
            if not rows:
                raise ValueError("no data")
        except Exception as e:
            failed.append(f"{name}: {e}")
            if not rows:
                continue
        series[name] = {"n": text, "g": group, "u": unit, "f": how, "a": alias, "rows": rows}
    if not series:
        sys.exit("Nothing collected: " + "; ".join(failed))
    # One row per line keeps each day's change small in Git.
    parts = []
    for k, s in series.items():
        head = json.dumps({x: s[x] for x in s if x != "rows"})[:-1]
        parts.append(json.dumps(k) + ":" + head + ',"rows":[\n' + ",\n".join(json.dumps(r, separators=(",", ":")) for r in s["rows"]) + "\n]}")
    body = '"series":{\n' + ",\n".join(parts) + "\n}}\n"
    if OUT.exists() and OUT.read_text().split("\n", 1)[1] == body and not failed:
        print("No new values.")
        return
    OUT.write_text(json.dumps({"v": 1, "updated": NOW.isoformat(timespec="minutes"), "failed": failed})[:-1] + ",\n" + body)
    json.loads(OUT.read_text())
    print(len(series), "series saved.", "Failed: " + "; ".join(failed) if failed else "")


if __name__ == "__main__":
    main()
