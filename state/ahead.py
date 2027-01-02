"""What is scheduled, what central banks said, and the yield curves. Writes ahead.json. Runs after build.py.
Calendar and feed readers adapted from Terminal Zero's pipeline/snapshot.mjs (MIT, (c) 2026 RitOnchain, see vendor/terminal-zero/LICENSE)."""
import csv, html, io, json, re, sys
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from statistics import median
from zoneinfo import ZoneInfo
from build import HERE, S, TODAY, binance, day, fred, get, num

MONTHS = "january february march april may june july august september october november december".split()
strip = lambda s: re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", re.sub(r"<!\[CDATA\[(.*?)\]\]>", r"\1", s or "", flags=re.S)))).strip()
at = lambda d, t, z: int(datetime(d.year, d.month, d.day, *map(int, t.split(":")), tzinfo=ZoneInfo(z)).timestamp())
NY = "America/New_York"


def fomc():
    """Last day of every meeting since 2021."""
    P = re.split(r"FOMC Meetings</a>", get("https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm")); out = []
    for a, b in zip(P, P[1:]):
        y = re.search(r"(\d{4})\s*$", re.sub(r"<[^>]*$", "", a))
        for m, d in re.findall(r"fomc-meeting__month[^>]*>\s*<strong>([^<]+)</strong>\s*</div>\s*<div[^>]*fomc-meeting__date[^>]*>([^<]+)<", b) if y else []:
            n = re.findall(r"\d+", d); k = next((i for i, x in enumerate(MONTHS, 1) if x.startswith(m.split("/")[-1].strip().lower()[:3])), 0)
            if n and k and "notation" not in d and "unscheduled" not in d:
                out.append(date(int(y[1]), k, int(n[-1])))
    if len(out) < 16:
        raise ValueError("FOMC page changed")
    return sorted(set(out))


def events():
    out, bad = [], []; F = fomc()
    def add(d, t, z, area, key, name):
        out.append({"at": at(d, t, z), "area": area, "key": key, "name": name})
    def part(name, f):
        try:
            n = len(out); f()
            if len(out) == n:
                raise ValueError("nothing found")
        except Exception as e:
            bad.append(name); print(name, str(e)[:120], file=sys.stderr)
    for d in F:
        add(d, "14:00", NY, "US", "fed", "Fed rate decision")

    def bls():
        for d, t, n in json.loads((HERE.parent / "vendor/terminal-zero/pipeline/static/bls-schedule.json").read_text())["rows"]:
            k = {"Employment Situation": ("jobs", "Jobs report"), "Consumer Price Index": ("cpi", "Consumer prices")}.get(re.sub(r" for .*", "", n))
            if k:
                add(date.fromisoformat(d), t, NY, "US", *k)

    def bea():
        t = re.sub(r"\r?\n[ \t]", "", get("https://www.bea.gov/news/schedule/ics/online-calendar-subscription.ics"))
        for e in t.split("BEGIN:VEVENT")[1:]:
            n, d = re.search(r"^SUMMARY[^:]*:(.*)$", e, re.M), re.search(r"^DTSTART[^:]*:(\d{4})(\d\d)(\d\d)", e, re.M); n = n and n[1].replace("\\", "")
            if n and d and (n.startswith("GDP (Advance") or n.startswith("Personal Income and Outlays")):
                add(date(*map(int, d.groups())), "08:30", NY, "US", *(("gdp", "Economic growth, first estimate") if n[0] == "G" else ("pce", "PCE prices, the Fed's measure")))

    def ecb():
        for d, m, y in re.findall(r"(\d\d)/(\d\d)/(\d{4})\s+Governing Council of the ECB: monetary policy meeting[^0-9]{0,60}?Day 2", strip(get("https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html")), re.I):
            add(date(int(y), int(m), int(d)), "14:15", "Europe/Berlin", "Euro area", "ecb", "ECB rate decision")

    def boe():
        b = re.split(r"(20\d\d) (?:confirmed|provisional) dates", strip(get("https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates")), flags=re.I)
        for y, t in zip(b[1::2], b[2::2]):
            for d, m in re.findall(r"(?:Mon|Tues|Wednes|Thurs|Fri)day (\d{1,2}) (" + "|".join(x.capitalize() for x in MONTHS) + ")", t):
                add(date(int(y), MONTHS.index(m.lower()) + 1, int(d)), "12:00", "Europe/London", "UK", "boe", "Bank of England rate decision")
    for n, f in (("US jobs and prices", bls), ("US growth and PCE", bea), ("ECB", ecb), ("Bank of England", boe)):
        part(n, f)
    now = datetime.now(timezone.utc).timestamp(); seen = {}
    for e in out:
        if now - 43200 <= e["at"] <= now + 75 * 86400:
            seen[(e["at"], e["key"])] = e
    return sorted(seen.values(), key=lambda e: e["at"]), F, bad


def moves(days, s, shift=0):
    """Size of the day's move on event days against all other days of the same years."""
    D = {num(d) for d in days}; r = [(d, abs(b / a - 1) * 100) for d, a, b in zip(s.d[1:], s.v, s.v[1:]) if d >= min(D)]; e = [x for d, x in r if d in D]; o = [x for d, x in r if d not in D]
    return {"n": len(e), "day": round(median(e), 2), "usual": round(median(o), 2), "since": day(min(D)).year}


def press():
    F = [("Federal Reserve", "https://www.federalreserve.gov/feeds/press_monetary.xml"), ("ECB", "https://www.ecb.europa.eu/rss/press.html"), ("Bank of England", "https://www.bankofengland.co.uk/rss/news"), ("Bank of Japan", "https://www.boj.or.jp/en/rss/whatsnew.xml")]; out = []
    for src, u in F:
        try:
            for it in re.findall(r"<item[\s>].*?</item>", get(u), re.S)[:60]:
                g = lambda k: strip((re.search(rf"<{k}[^>]*>(.*?)</{k}>", it, re.S) or [0, ""])[1]); t, l, d = g("title"), g("link"), g("pubDate") or g("dc:date")
                when = (parsedate_to_datetime(d) if "," in d else datetime.fromisoformat(d.replace("Z", "+00:00"))).timestamp()
                if re.match(r"https://", l) and re.search(r"monetary policy|FOMC|Open Market Committee|interest rate|Bank Rate|outlook for economic|economic projections|discount rate", t, re.I) and not re.search(r"average contract|loans and discounts", t, re.I):
                    out.append({"src": src, "title": t[:160], "url": l, "at": int(when)})
        except Exception as e:
            print(src, str(e)[:120], file=sys.stderr)
    return sorted((x for x in out if x["at"] > datetime.now().timestamp() - 45 * 86400), key=lambda x: -x["at"])[:10]


def curves():
    T = [("1 Mo", "1M", 1 / 12), ("3 Mo", "3M", .25), ("6 Mo", "6M", .5), ("1 Yr", "1Y", 1), ("2 Yr", "2Y", 2), ("3 Yr", "3Y", 3), ("5 Yr", "5Y", 5), ("7 Yr", "7Y", 7), ("10 Yr", "10Y", 10), ("20 Yr", "20Y", 20), ("30 Yr", "30Y", 30)]; R = {}
    for y in range(date.today().year - 2, date.today().year + 1):
        try:  # the file of a new year does not exist until its first trading day is over
            for r in csv.DictReader(io.StringIO(get(f"https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/{y}/all?type=daily_treasury_yield_curve&field_tdr_date_value={y}&page&_format=csv"))):
                m, d, yy = r["Date"].split("/"); R[num(date(int(yy), int(m), int(d)))] = [float(r[k]) if r.get(k) else None for k, *_ in T]
        except Exception as e:
            print("Treasury", y, str(e)[-60:], file=sys.stderr)
    out = []
    def put(name, R, tenors):
        D = sorted(R); last = D[-1]
        if TODAY - last > 12:
            raise ValueError(f"{name}: last curve {day(last)}")
        pick = lambda back: R[max(d for d in D if d <= last - back)]
        out.append({"name": name, "at": str(day(last)), "tenors": [t[1] for t in tenors], "years": [round(t[2], 3) for t in tenors], "now": R[last], "month": pick(30), "year": pick(365)})
    put("United States", R, T)
    E = T[1:]; key = "+".join("SR_" + t[1] for t in E); Q = {}
    for r in csv.DictReader(io.StringIO(get(f"https://data-api.ecb.europa.eu/service/data/YC/B.U2.EUR.4F.G_N_A.SV_C_YM.{key}?startPeriod={date.today() - timedelta(400)}&format=csvdata&detail=dataonly"))):
        if r["OBS_VALUE"]:
            Q.setdefault(num(date.fromisoformat(r["TIME_PERIOD"])), {})[r["DATA_TYPE_FM"][3:]] = round(float(r["OBS_VALUE"]), 3)
    put("Euro area, best-rated states", {d: [v[t[1]] for t in E] for d, v in Q.items() if len(v) == len(E)}, E)
    return out


def main():
    E, F, bad = events(); past = [d for d in F if d < date.today()]; N = S(fred("NASDAQCOM")); B = S(binance("BTCUSDT", num(date(2020, 12, 1))))
    out = {"v": 1, "updated": datetime.now(timezone.utc).isoformat(timespec="minutes"), "events": E, "missing": bad, "moves": {"fed": [{"name": "Nasdaq Composite", **moves(past, N)}, {"name": "Bitcoin", **moves(past, B)}]}, "press": press(), "curves": curves()}
    (HERE / "ahead.json").write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False, allow_nan=False) + "\n"); print(len(E), "events,", len(out["press"]), "statements,", len(out["curves"]), "curves")


if __name__ == "__main__":
    main()
