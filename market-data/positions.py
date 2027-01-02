"""How traders are positioned: sources for collect.py that are published one day or one page at a time.

On later runs only the last days are read again, as an overlap that must agree with what was saved.
"""
import csv, hashlib, io, json, subprocess, time, zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

OVERLAP = 10
BINANCE = "https://data.binance.vision/data/futures/um/daily/metrics/{0}USDT/{0}USDT-metrics-{1}.zip"
_metrics, _funding = {}, {}


def raw(url, body=None):
    """The content, or None if the address does not exist. Anything else that goes wrong raises an error."""
    cmd = ["curl", "-sSL", "--max-time", "40", "-w", "%{http_code}", "-o", "-"]
    if body:
        cmd += ["-X", "POST", "-H", "content-type: application/json", "-d", json.dumps(body)]
    for i in range(6):
        r = subprocess.run(cmd + [url], capture_output=True)
        code, data = r.stdout[-3:].decode(), r.stdout[:-3]
        if code == "200":
            return data
        # Not there. Some servers also say so when they are busy, so ask a second time.
        if code in ("404", "403") and not body and i:
            return None
        # No --retry for curl: it would put the failed and the good answer one after the other.
        time.sleep(1 if code in ("404", "403") else 5 * (i + 1))
    raise RuntimeError(f"{url[:70]}: answer {code}")


def days(first, rows, today):
    a = max(first, date(1970, 1, 1) + timedelta(days=rows[-1][0] - OVERLAP)) if rows else first
    return [a + timedelta(days=i) for i in range((today - a).days)]


def metrics(coin, rows, today):
    """Binance futures, one official file per day, checked against its published SHA-256."""
    def one(d):
        url = BINANCE.format(coin, d)
        z = raw(url)
        if z is None:
            return d, None
        want = raw(url + ".CHECKSUM")
        if want is None or hashlib.sha256(z).hexdigest() != want.split()[0].decode():
            raise ValueError(f"{coin} {d}: file does not match its checksum")
        t = zipfile.ZipFile(io.BytesIO(z))
        x = list(csv.DictReader(io.TextIOWrapper(t.open(t.namelist()[0]))))
        num = lambda k: [float(r[k]) for r in x if r.get(k) not in (None, "", "NaN")]
        oi, ls, tk = num("sum_open_interest_value"), num("count_long_short_ratio"), num("sum_taker_long_short_vol_ratio")
        # A column needs at least half of its 288 five-minute values. Each one is judged alone.
        enough = lambda c: len(c) >= 144
        return d, (oi[-1] / 1e9 if enough(oi) and oi[-1] > 0 else None, sum(ls) / len(ls) if enough(ls) else None, sum(tk) / len(tk) if enough(tk) else None)
    if coin not in _metrics:
        with ThreadPoolExecutor(32) as ex:
            _metrics[coin] = {d: v for d, v in ex.map(one, days(date(2021, 12, 1), rows, today)) if v}
    return _metrics[coin]


def metric(coin, k, digits):
    return lambda rows, today: {d: [round(v[k], digits)] for d, v in metrics(coin, rows, today).items() if v[k] is not None}


def funding(coin):
    """What buyers of the contract pay sellers, as a yearly rate. Complete days of 24 hourly values only."""
    def f(rows, today):
        t = int(datetime.combine(days(date(2023, 6, 1), rows, today)[0], datetime.min.time(), timezone.utc).timestamp() * 1000)
        end, by = int(datetime.combine(today, datetime.min.time(), timezone.utc).timestamp() * 1000), {}
        while t < end:
            x = json.loads(raw("https://api.hyperliquid.xyz/info", {"type": "fundingHistory", "coin": coin, "startTime": t, "endTime": end - 1}))
            if not x:
                break
            for r in x:
                by.setdefault(datetime.fromtimestamp(r["time"] / 1000, timezone.utc).date(), {})[r["time"] // 3600000] = float(r["fundingRate"])
            t = x[-1]["time"] + 1
            time.sleep(1.2)
        return {d: [round(sum(v.values()) / len(v) * 24 * 365 * 100, 2)] for d, v in by.items() if len(v) >= 22}
    return f


def cot(code):
    """Large speculators in US futures: bought minus sold, in % of all open contracts. Official weekly CFTC report."""
    def f(rows, today):
        q = f"https://publicreporting.cftc.gov/resource/6dca-aqww.json?cftc_contract_market_code={code}&$limit=5000&$order=report_date_as_yyyy_mm_dd"
        out = {}
        for r in json.loads(raw(q)):
            oi = float(r["open_interest_all"])
            if oi > 0:
                out[date.fromisoformat(r["report_date_as_yyyy_mm_dd"][:10])] = [round((float(r["noncomm_positions_long_all"]) - float(r["noncomm_positions_short_all"])) / oi * 100, 2)]
        return out
    return f


def putcall(name):
    def f(rows, today):
        def one(d):
            x = raw(f"https://cdn.cboe.com/data/us/options/market_statistics/daily/{d}_daily_options") if d.weekday() < 5 else None
            v = {r["name"]: r["value"] for r in json.loads(x)["ratios"]}.get(name) if x else None
            return d, [float(v)] if v and float(v) > 0 else None
        with ThreadPoolExecutor(8) as ex:
            return {d: v for d, v in ex.map(one, days(date(2019, 10, 7), rows, today)) if v}
    return f


def stablecoins(rows, today):
    x = json.loads(raw("https://stablecoins.llama.fi/stablecoincharts/all"))
    return {d: [round(r["totalCirculatingUSD"]["peggedUSD"] / 1e9, 2)] for r in x if (d := datetime.fromtimestamp(int(r["date"]), timezone.utc).date()) < today and r["totalCirculatingUSD"].get("peggedUSD")}


D, W, E = "daily", "weekly", "every day"  # E: weekends too
SERIES = {}
for c in ("BTC", "ETH", "SOL"):
    SERIES[f"OI{c}"] = (f"{c} futures, open contracts on Binance, $ billion", "Crypto positions", "$bn", E, 1, metric(c, 0, 4), [])
    SERIES[f"LONGSHORT{c}"] = (f"{c} futures, accounts long per account short, Binance", "Crypto positions", "x", E, 1, metric(c, 1, 3), [])
    SERIES[f"TAKER{c}"] = (f"{c} futures, aggressive buying divided by selling, Binance", "Crypto positions", "x", E, 1, metric(c, 2, 3), [])
    SERIES[f"FUNDING{c}"] = (f"{c} futures, yearly funding rate, Hyperliquid", "Crypto positions", "%/y", E, 1, funding(c), [])
SERIES["STABLES"] = ("Dollar stablecoins in circulation, $ billion", "Crypto positions", "$bn", E, 1, stablecoins, [])
for k, code, text in (("GOLD", "088691", "gold"), ("SILVER", "084691", "silver"), ("OIL", "067651", "WTI oil"), ("SP500", "13874A", "S&P 500"), ("NASDAQ", "209742", "Nasdaq 100"), ("BTC", "133741", "Bitcoin (CME)"), ("EUR", "099741", "euro"), ("US10Y", "043602", "US 10-year bonds")):
    SERIES[f"COT{k}"] = (f"Large speculators in {text} futures, net % of open contracts", "Futures positions (COT)", "% of OI", W, 3, cot(code), [])
SERIES["PUTCALL"] = ("Puts traded per call, all US options at Cboe", "Options activity", "x", D, 1, putcall("TOTAL PUT/CALL RATIO"), ["PCC"])
SERIES["PUTCALLEQ"] = ("Puts traded per call, single shares at Cboe", "Options activity", "x", D, 1, putcall("EQUITY PUT/CALL RATIO"), ["PCCE"])


# ---- Countries, sectors and single markets, from official or original publishers ----
def fred(code, k=1.0, digits=4):
    def f(rows, today):
        out = {}
        for r in list(csv.reader(io.StringIO(raw("https://fred.stlouisfed.org/graph/fredgraph.csv?id=" + code).decode())))[1:]:
            if len(r) > 1 and r[1] not in ("", "."):
                out[date.fromisoformat(r[0])] = [round(float(r[1]) * k, digits)]
        return out
    return f


def ecb(key, k=1.0, digits=4):
    def f(rows, today):
        x = csv.DictReader(io.StringIO(raw(f"https://data-api.ecb.europa.eu/service/data/{key}?format=csvdata&startPeriod=2010-01-01").decode()))
        return {date.fromisoformat(r["TIME_PERIOD"]): [round(float(r["OBS_VALUE"]) * k, digits)] for r in x if r["OBS_VALUE"] not in ("", "NaN")}
    return f


def btp_bund(rows, today):
    a, b = fred("IRLTLT01ITM156N")(rows, today), fred("IRLTLT01DEM156N")(rows, today)
    return {d: [round(a[d][0] - b[d][0], 3)] for d in a if d in b}


M = "monthly"
CO, SE, MA = "Countries", "Sectors", "Single markets"
SERIES.update({
    "STRESSEU": ("Stress in euro area financial markets, ECB, 0 to 100", CO, "idx", D, 7, ecb("CISS/D.U2.Z0Z.4F.EC.SS_CIN.IDX", 100, 2), []),
    "STRESSIT": ("Stress in Italian financial markets, ECB, 0 to 100", CO, "idx", D, 7, ecb("CISS/D.IT.Z0Z.4F.EC.SS_CIN.IDX", 100, 2), []),
    "STRESSDE": ("Stress in German financial markets, ECB, 0 to 100", CO, "idx", D, 7, ecb("CISS/D.DE.Z0Z.4F.EC.SS_CIN.IDX", 100, 2), []),
    "STRESSUS": ("Stress in US financial markets, St. Louis Fed, above 0 is high", CO, "idx", W, 6, fred("STLFSI4"), ["STLFSI4"]),
    "EU10Y": ("Euro area 10-year yield, best-rated countries", CO, "%", D, 2, ecb("YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_10Y", 1, 3), []),
    "BTPBUND": ("Italian minus German 10-year yield, monthly average", CO, "%", M, 75, btp_bund, []),
    "LEADUS": ("OECD leading indicator, United States, 100 is trend", CO, "idx", M, 45, fred("USALOLITOAASTSAM", 1, 2), []),
    "LEADCN": ("OECD leading indicator, China, 100 is trend", CO, "idx", M, 45, fred("CHNLOLITOAASTSAM", 1, 2), []),
    "LEADDE": ("OECD leading indicator, Germany, 100 is trend", CO, "idx", M, 45, fred("DEULOLITOAASTSAM", 1, 2), []),
    "LEADIT": ("OECD leading indicator, Italy, 100 is trend", CO, "idx", M, 45, fred("ITALOLITOAASTSAM", 1, 2), []),
    "LEADJP": ("OECD leading indicator, Japan, 100 is trend", CO, "idx", M, 45, fred("JPNLOLITOAASTSAM", 1, 2), []),
    "EMSPREAD": ("Credit spread of companies in emerging markets", CO, "%", D, 1, fred("BAMLEMCBPIOAS"), ["BAMLEMCBPIOAS"]),
    "UNCERTAIN": ("US economic policy uncertainty, from newspapers", CO, "idx", E, 1, fred("USEPUINDXD", 1, 1), ["USEPUINDXD"]),
    "CURVE10Y2Y": ("US 10-year minus 2-year yield", MA, "%", D, 1, fred("T10Y2Y"), ["T10Y2Y"]),
    "CURVE10Y3M": ("US 10-year minus 3-month yield", MA, "%", D, 1, fred("T10Y3M"), ["T10Y3M"]),
    "OILVOL": ("Oil options volatility", MA, "pts", D, 1, fred("OVXCLS", 1, 2), ["OVX", "OVXCLS"]),
    "GOLDVOL": ("Gold options volatility", MA, "pts", D, 1, fred("GVZCLS", 1, 2), ["GVZ", "GVZCLS"]),
    "EMVOL": ("Emerging market shares, options volatility", MA, "pts", D, 1, fred("VXEEMCLS", 1, 2), ["VXEEM"]),
    "ORDERS": ("US orders for business equipment, $ billion", SE, "$bn", M, 66, fred("NEWORDER", 0.001, 2), ["NEWORDER"]),
    "PERMITS": ("US building permits, thousands a year", SE, "k", M, 50, fred("PERMIT", 1, 0), ["PERMIT"]),
    "CONSUMERS": ("US consumer sentiment, University of Michigan", SE, "idx", M, 60, fred("UMCSENT", 1, 1), ["UMCSENT"]),
    "BANKLOANS": ("US bank loans to companies, $ billion", SE, "$bn", M, 48, fred("BUSLOANS", 1, 1), ["BUSLOANS"]),
})
