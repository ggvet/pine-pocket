"""Market state for the app: reads each dimension in its own way, names its state, and counts what followed in the past.
Writes state.json. Runs every night after market-data/collect.py. Needs only Python and curl. Choices and sources: README.md"""
import bisect, csv, io, json, math, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from statistics import median

HERE = Path(__file__).resolve().parent
EPOCH = date(1970, 1, 1)
TODAY = (datetime.now(timezone.utc).date() - EPOCH).days
FRED = "https://fred.stlouisfed.org/graph/fredgraph.csv?id="
BINANCE = "https://data-api.binance.vision/api/v3/"
num = lambda d: (d - EPOCH).days
day = lambda n: EPOCH + timedelta(days=n)
say = lambda n, y=True: f"{day(n).day} {day(n):%b}" + (f" {day(n).year}" if y else "")


# ---------------------------------------------------------------- data
def get(url):
    r = subprocess.run(["curl", "-sSfL", "--max-time", "60", "--retry", "4", "--retry-delay", "5", url], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(f"{url[:90]}: {r.stderr.strip()[:120]}")
    return r.stdout


def fred(code):
    out = [(num(date.fromisoformat(r[0])), float(r[1])) for r in list(csv.reader(io.StringIO(get(FRED + code))))[1:] if len(r) > 1 and r[1] not in ("", ".")]
    if len(out) < 100 or any(a[0] >= b[0] for a, b in zip(out, out[1:])):
        raise ValueError(f"{code}: bad answer")
    return out


class S:
    """A series. Asked for a day, it answers with the last value that was public by then."""
    def __init__(self, rows, lag=0):
        self.d, self.v = [r[0] + lag for r in rows], [r[1] for r in rows]

    def i(self, d):
        return bisect.bisect_right(self.d, d) - 1

    def at(self, d, old=45):
        i = self.i(d)
        return self.v[i] if i >= 0 and d - self.d[i] <= old else None

    def map(self, f):
        """f(values up to and including position i, i)"""
        s = S([]); s.d, s.v = [], []
        for i, d in enumerate(self.d):
            x = f(self.v, i)
            if x is not None:
                s.d.append(d); s.v.append(x)
        return s

    def change(self, n, rel=False):
        return self.map(lambda v, i: None if i < n else (v[i] / v[i - n] - 1) * 100 if rel else v[i] - v[i - n])

    def mean(self, n):
        return self.map(lambda v, i: None if i < n - 1 else sum(v[i - n + 1:i + 1]) / n)

    def rank(self, days, need=40):
        """Share of the values of the last `days` days that were lower, 0 to 1."""
        out, win, lo = S([]), [], 0
        out.d, out.v = [], []
        for i, (d, x) in enumerate(zip(self.d, self.v)):
            bisect.insort(win, x)
            while self.d[lo] < d - days:
                win.pop(bisect.bisect_left(win, self.v[lo])); lo += 1
            if len(win) >= need:
                out.d.append(d); out.v.append((bisect.bisect_left(win, x) + bisect.bisect_right(win, x) - 1) / 2 / (len(win) - 1))
        return out


def join(a, b, f):
    s = S([]); s.d, s.v = [], []
    for d, x in zip(a.d, a.v):
        y = b.at(d, 10)
        if y is not None:
            s.d.append(d); s.v.append(f(x, y))
    return s


def binance(sym, start, limit=1000):
    rows, t = [], start
    while True:
        k = json.loads(get(f"{BINANCE}klines?symbol={sym}&interval=1d&limit={limit}&startTime={t * 86400000}"))
        rows += [(int(x[0] // 86400000), float(x[4])) for x in k]
        if len(k) < limit:
            return [r for r in rows if r[0] < TODAY]
        t = rows[-1][0] + 1


def breadth():
    """The 100 most traded coins: share above their 50-day average, and the typical link with Bitcoin."""
    skip = set("USDC USD1 U RLUSD FDUSD XUSD RWUSD BFUSD USDE FRAX TUSD USDP DAI AEUR EUR EURI BUSD PAX AUD GBP TRY BRL PAXG XAUT WBTC WBETH BNSOL BTCB".split())
    t = json.loads(get(BINANCE + "ticker/24hr?type=MINI"))
    t = sorted((x for x in t if x["symbol"].endswith("USDT") and x["symbol"].isascii() and x["symbol"][:-4] not in skip and float(x["quoteVolume"]) > 0), key=lambda x: -float(x["quoteVolume"]))[:150]
    with ThreadPoolExecutor(8) as ex:
        C = dict(zip([x["symbol"] for x in t], ex.map(lambda x: dict(binance(x["symbol"], TODAY - 800)), t)))
    C = {s: c for s, c in C.items() if len(c) >= 120 and TODAY - 1 in c and not (s.endswith("BUSDT") and len(c) < 790 and s not in ("BBUSDT", "YBUSDT"))}
    C = dict(list(C.items())[:100])
    if len(C) < 70 or "BTCUSDT" not in C:
        raise ValueError("too few coins")
    ret = {s: {d: math.log(c[d] / c[d - 1]) for d in c if d - 1 in c} for s, c in C.items()}
    above, link, up = [], [], []
    for d in range(TODAY - 740, TODAY):
        A, L, U = [], [], []
        for s, c in C.items():
            w = [c.get(d - i) for i in range(50)]
            if None in w:
                continue
            A.append(c[d] > sum(w) / 50); U.append(c[d] > w[20])
            if s != "BTCUSDT":
                x, y = [ret[s].get(d - i, 0) for i in range(30)], [ret["BTCUSDT"].get(d - i, 0) for i in range(30)]
                mx, my = sum(x) / 30, sum(y) / 30
                v = math.sqrt(sum((a - mx) ** 2 for a in x) * sum((b - my) ** 2 for b in y))
                if v:
                    L.append(sum((a - mx) * (b - my) for a, b in zip(x, y)) / v)
        if len(A) >= 30:
            above.append((d, 100 * sum(A) / len(A))); link.append((d, median(L))); up.append((d, 100 * sum(U) / len(U)))
    return S(above), S(link), S(up)


# ---------------------------------------------------------------- states: (word, tone, heat). heat 0 calm, 1 usual, 2 watch, 3 stress
def settle_down(got, wait):
    """A new state counts after `wait` days in a row, stress at once. Otherwise a value on the edge would change the word every day."""
    out, cur, new, n = [], None, None, 0
    for d, r in got:
        if cur is None or r == cur:
            cur, n = r, 0
        else:
            n = n + 1 if r == new else 1
            if n >= wait or r[1] == 3:
                cur, n = r, 0
        new = r; out.append((d, cur))
    return out


def spells(days, words):
    out = []
    for d, w in zip(days, words):
        if out and out[-1][0] == w:
            out[-1][2] = d
        else:
            out.append([w, d, d])
    return out


def wilson(k, n, z=1.645):
    p, a = k / n, z * z / n
    m, r = (p + a / 2) / (1 + a), z * math.sqrt(p * (1 - p) / n + a / 4 / n) / (1 + a)
    return m - r, m + r


def quart(x):
    x = sorted(x); q = lambda p: x[min(len(x) - 1, int(p * (len(x) - 1) + .5))]
    return [round(q(p), 1) for p in (.1, .25, .5, .75, .9)]


def followed(days, words, price, h, name):
    """What the price did in the h steps after days in today's state: one day out of every h, so that no two cases overlap. Beside it: all days."""
    i0 = {d: i for i, d in enumerate(price.d)}; now = words[-1]; pick, every, last = [], [], -10 ** 9
    for d, w in zip(days, words):
        i = i0.get(d)
        if i is None or i + h >= len(price.v):
            continue
        r = (price.v[i + h] / price.v[i] - 1) * 100
        every.append(r)
        if w == now and i - last >= h:
            pick.append((d, r)); last = i
    if not pick or len(every) < 200:
        return None
    r = [x for _, x in pick]; n, k = len(r), sum(x > 0 for x in r); up = sum(x > 0 for x in every) / len(every); lo, hi = wilson(k, n, 1.96)
    size = median(abs(x) for x in r) / median(abs(x) for x in every)
    return {"asset": name, "h": h, "n": n, "up": k, "usual": round(up, 3), "q": quart(r), "qu": quart(every), "size": round(size, 2), "differs": n >= 20 and (up < lo or up > hi), "since": day(max(days[0], price.d[0])).year,
            "cases": [round(x, 1) for x in (r if n <= 20 else quart20(r))], **({"dates": [say(d) for d, _ in pick]} if n < 8 else {})}


def quart20(r):
    r = sorted(r)
    return [r[int((i + .5) / 20 * len(r))] for i in range(20)]


def after(words, days):
    """How long today's state usually lasts and what comes next."""
    L = spells(days, words); w, a, b = L[-1]; done = [(x, L[i + 1][0]) for i, x in enumerate(L[:-1]) if x[0] == w and i]
    nxt = {}
    for _, n in done:
        nxt[n] = nxt.get(n, 0) + 1
    return {"since": a, "days": b - a + 1, "past": len(done), "usual": round(median(x[2] - x[1] + 1 for x, _ in done)) if done else None, "next": sorted(nxt.items(), key=lambda x: -x[1])[:3]}


def squeeze(v, n=60):
    return [float(f"{v[round(i * (len(v) - 1) / (n - 1))]:.5g}") for i in range(n)] if len(v) > n else [float(f"{x:.5g}") for x in v]


def line(s, days=372):
    return squeeze(s.v[s.i(s.d[-1] - days) + 1:])


# What a reader should know about a number before trusting it. Kinds: time (short history), quality (rough or revised data), power (says little about what comes next)
REV, ONE = ("quality", "Revised later"), lambda w: ("quality", f"{w} only")
LIM = {"HYSPREAD": [("time", "Only three years are public")], "NFCI": [("quality", "Past values are recalculated every week")], "UNRATE": [("power", "Confirms late, in the first months of a recession")], "PAYROLLS": [REV], "ORDERS": [REV], "PERMITS": [REV], "COREPCE": [REV],
       **{k: [("quality", "Revised for months")] for k in ("LEADUS", "LEADCN", "LEADDE", "LEADIT", "LEADJP")}, "NETLIQ": [("quality", "An estimate from three Fed series")], "INFL10Y": [("quality", "Also contains a premium for risk")],
       **{"FUNDING" + k: [ONE("Hyperliquid")] for k in ("BTC", "ETH", "SOL")}, **{"OI" + k: [ONE("Binance")] for k in ("BTC", "ETH", "SOL")}, "DVOLBTC": [ONE("Deribit")], "PUTCALLEQ": [ONE("Cboe")], "BREADTH": [("quality", "Counts today's coins only, so the past looks better than it was")], "LINK": [("quality", "Counts today's coins only")], "BTPBUND": [("quality", "Monthly average, one month late")]}


def limits(key, s):
    y = day(s.d[0]).year
    return [list(x) for x in LIM.get(key, [])] + ([["time", f"Since {y}"]] if y >= 2015 and key not in ("HYSPREAD", "RVBTC", "COREPCE") else [])


def measure(key, name, s, value, pos, tag, read, how, tone="", link=None):
    return {"key": key, "name": name, "value": value, "pos": None if pos is None else round(pos, 3), "tag": tag, "tone": tone, "text": read, "how": how, "line": line(s), "at": say(s.d[-1], False), "id": link or "my:" + key, "lim": limits(key, s)}


band = lambda p: "very low" if p < .1 else "low" if p < .35 else "usual" if p < .65 else "high" if p < .9 else "very high"
move = lambda x, d=2, u="": f"{x:+.{d}f}{u}"


# ---------------------------------------------------------------- everything together
def load():
    M = json.loads((HERE.parent / "market-data/market.json").read_text())["series"]
    m = lambda k: S([(r[1], r[-1]) for r in M[k]["rows"]])  # dated on the day of publication
    codes = {"nasdaq": ("NASDAQCOM", 0), "vix": ("VIXCLS", 0), "vix3": ("VXVCLS", 0), "baa": ("BAA10Y", 1), "nfci": ("NFCI", 5), "y10": ("DGS10", 1), "y2": ("DGS2", 1), "real": ("DFII10", 1), "infl": ("T10YIE", 1), "slope": ("T10Y3M", 1),
             "sahm": ("SAHMREALTIME", 38), "claims": ("ICSA", 5), "jobs": ("PAYEMS", 38), "pce": ("PCEPILFE", 61), "cpi": ("CPILFESL", 48), "gs10": ("GS10", 0), "tb3": ("TB3MS", 0), "baam": ("BAA", 0), "rec": ("USREC", 0)}
    with ThreadPoolExecutor(5) as ex:
        X = {k: S(r, codes[k][1]) for k, r in zip(codes, ex.map(lambda c: fred(c[0]), codes.values()))}
    f = list(csv.DictReader(io.StringIO(get("https://www.financialresearch.gov/financial-stress-index/data/fsi.csv"))))
    X["fsi"] = S([(num(date.fromisoformat(r["Date"])) + 2, float(r["OFR FSI"])) for r in f])
    X["btc"] = S(binance("BTCUSDT", num(date(2017, 8, 17))))
    # Saved values are newer than FRED's copy by a day
    for k, a in (("vix", "VIX"), ("vix3", "VIX3M")):
        n = m(a); j = n.i(X[k].d[-1]) + 1; X[k].d += n.d[j:]; X[k].v += n.v[j:]
    for k in "HYSPREAD NETLIQ STABLES OIBTC OIETH OISOL FUNDINGBTC FUNDINGETH FUNDINGSOL DVOLBTC DVOLETH PUTCALLEQ STRESSEU EU10Y BTPBUND LEADUS LEADCN LEADDE LEADIT LEADJP OILVOL GOLDVOL FEDRATE ORDERS PERMITS".split():
        X[k] = m(k)
    X["STABLES"] = S([(d, v) for d, v in zip(X["STABLES"].d, X["STABLES"].v) if v > 1])
    for k, s in X.items():
        if TODAY - s.d[-1] > 75:
            raise ValueError(f"{k} is {TODAY - s.d[-1]} days old")
    return X


def realised(p, n=20, year=252):
    r = p.map(lambda v, i: None if not i else math.log(v[i] / v[i - 1]))
    return r.map(lambda v, i: None if i < n - 1 else math.sqrt(sum(x * x for x in v[i - n + 1:i + 1]) / n * year) * 100)


def dimensions(X):
    D = []
    ratio = join(X["vix"], X["vix3"], lambda a, b: a / b); N, B = X["nasdaq"], X["btc"]

    def add(key, name, days, rule, measures, outs, how, wait=3):
        """rule(day) -> (word, heat) or None"""
        got = [(d, rule(d)) for d in days]; got = settle_down([(d, r) for d, r in got if r], wait)
        days, words, heat = [d for d, _ in got], [r[0] for _, r in got], [r[1] for _, r in got]
        weeks = [TODAY - 7 * k for k in range(103, -1, -1)]; tl = S(list(zip(days, zip(words, heat))))
        D.append({"key": key, "name": name, "state": words[-1], "heat": heat[-1], "spell": after(words, days), "strip": [(lambda x: x[1] if x else None)(tl.at(w, 40)) for w in weeks], "measures": measures,
                  "followed": [f for f in (followed(days, words, p, h, n) for p, h, n in outs) if f], "how": how, "_": (days, words, heat)})

    # 1. Share market volatility: level against five years, and the shape of the curve
    vr, v1 = X["vix"].rank(1826), X["vix"].rank(372)
    def vol(d):
        p, q = vr.at(d, 5), ratio.at(d, 5)
        return None if p is None else ("Acute", 3) if q is not None and q >= 1 else ("Elevated", 2) if p >= .65 else ("Calm", 0) if p < .35 else ("Usual", 1)
    x, q = X["vix"].v[-1], ratio.v[-1]; rv = realised(N)
    add("vol", "Share volatility", [d for d in N.d if d >= num(date(1995, 1, 1))], vol, [
        measure("VIX", "VIX", X["vix"], f"{x:.1f}", vr.v[-1], band(vr.v[-1]), f"Options expect the S&P 500 to move about {x / math.sqrt(252):.1f}% on a typical day. Actual moves of the last month: {rv.v[-1] / math.sqrt(252):.1f}%.", "Read as a level against five years. It jumps in stress and drifts back, so extremes fade by themselves."),
        measure("VIX3M", "VIX now against 3 months", ratio, f"{q:.2f}", ratio.rank(3652).v[-1], "inverted" if q >= 1 else "normal", "Fear is about now, not later: the mark of acute stress." if q >= 1 else "Options see more risk later than now, the normal shape.", "Above 1, protection for the next month costs more than for three. It marks stress under way, and a return below 1 often ends the worst part.", "fall" if q >= 1 else "")],
        [(N, 20, "Nasdaq Composite"), (B, 20, "Bitcoin")], "Acute: VIX above its 3-month version. Otherwise by the level of VIX against five years: lowest third calm, highest third elevated.")

    # 2. Credit and financial conditions: direction matters more than level
    bc, hy3 = X["baa"].change(63), X["HYSPREAD"].change(63); bcr, br, hr = bc.rank(3652, 200), X["baa"].rank(3652, 200), X["HYSPREAD"].rank(1100)
    def credit(d):
        n, c, r, l = X["nfci"].at(d, 20), bc.at(d, 10), bcr.at(d, 10), br.at(d, 10)
        return None if None in (n, c, r, l) else ("Tight", 3) if n > 0 else ("Tightening", 2) if c > 0 and r >= .8 else ("Easy", 0) if l < .35 else ("Normal", 1)
    n4 = X["nfci"].change(4); f = X["fsi"]
    add("credit", "Credit and conditions", [d for d in N.d if d >= num(date(1990, 1, 1))], credit, [
        measure("HYSPREAD", "Risky company loans", X["HYSPREAD"], f"{X['HYSPREAD'].v[-1]:.2f}%", hr.v[-1], band(hr.v[-1]), f"Extra interest risky companies pay over the state. {move(hy3.v[-1])} points in three months.", "Widening spreads have led the economy by one to four quarters. The position is against the last three years, all that is public."),
        measure("BAA", "Solid company loans", X["baa"], f"{X['baa'].v[-1]:.2f}%", br.v[-1], band(br.v[-1]), f"Extra interest of medium-rated companies. {move(bc.v[-1])} points in three months, {'more' if bcr.v[-1] >= .5 else 'less'} than {max(bcr.v[-1], 1 - bcr.v[-1]) * 100:.0f}% of such changes in ten years." , "Followed since 1986, so it carries the history of this dimension.", link="my:IGSPREAD"),
        measure("NFCI", "US financial conditions", X["nfci"], f"{X['nfci'].v[-1]:.2f}", X["nfci"].rank(3652).v[-1], "tight" if X["nfci"].v[-1] > 0 else "loose", f"Money is {'harder' if X['nfci'].v[-1] > 0 else 'easier'} to get than on average since 1971, and conditions have {'tightened' if n4.v[-1] > .01 else 'loosened' if n4.v[-1] < -.01 else 'barely moved'} over four weeks.", "105 measures combined by the Chicago Fed. Zero is the average since 1971."),
        measure("FSI", "World market stress", f, f"{f.v[-1]:.2f}", f.rank(3652).v[-1], "above average" if f.v[-1] > 0 else "below average", "Credit, shares, safe assets, funding and volatility together are " + ("more" if f.v[-1] > 0 else "less") + " strained than on average.", "33 measures combined by the US Office of Financial Research. Zero is the average since 2000.", link="my:STRESSUS")],
        [(N, 60, "Nasdaq Composite")], "Tight: the Chicago Fed index is above 0. Tightening: the credit spread rose over three months more than in 80% of cases. Easy: spread in the lowest third of ten years.")

    # 3. Rates: speed of change
    c10 = X["y10"].change(63); cr = c10.map(lambda v, i: abs(v[i])).rank(3652, 200)
    def rates(d):
        c, r = c10.at(d, 10), cr.at(d, 10)
        return None if None in (c, r) else (("Rising fast", 2) if c > 0 else ("Falling fast", 2)) if r >= .8 else ("Steady", 1)
    r3, i3, t3 = X["real"].change(63), X["infl"].change(63), X["y2"].change(63); pos = lambda k: X[k].rank(1826).v[-1]
    add("rates", "Interest rates", [d for d in N.d if d >= num(date(1975, 1, 1))], rates, [
        measure("US10Y", "US 10-year yield", X["y10"], f"{X['y10'].v[-1]:.2f}%", pos("y10"), band(pos("y10")), f"{move(c10.v[-1])} points in three months: {'a fast move' if cr.v[-1] >= .8 else 'an ordinary move'}.", "Markets react to the speed of a change more than to the level, which depends on the decade."),
        measure("REAL10Y", "After inflation", X["real"], f"{X['real'].v[-1]:.2f}%", pos("real"), band(pos("real")), f"What safe bonds pay above inflation. {move(r3.v[-1])} points in three months.", "The price of waiting. It weighs on gold, growth shares and Bitcoin when it rises."),
        measure("US02Y", "US 2-year yield", X["y2"], f"{X['y2'].v[-1]:.2f}%", pos("y2"), band(pos("y2")), f"{'Above' if X['y2'].v[-1] > X['FEDRATE'].v[-1] else 'Below'} the Fed rate of {X['FEDRATE'].v[-1]:.2f}%: markets expect {'higher' if X['y2'].v[-1] > X['FEDRATE'].v[-1] + .1 else 'lower' if X['y2'].v[-1] < X['FEDRATE'].v[-1] - .1 else 'similar'} rates ahead.", "The best single guess of where the central bank is going."),
        measure("INFL10Y", "Expected inflation", X["infl"], f"{X['infl'].v[-1]:.2f}%", pos("infl"), "near target" if 2 <= X["infl"].v[-1] <= 2.5 else "above target" if X["infl"].v[-1] > 2.5 else "below target", f"Average inflation bonds price in for ten years. {move(i3.v[-1])} points in three months.", "Two to two and a half per cent fits the Fed's goal. Oil moves it.")],
        [(N, 60, "Nasdaq Composite")], "Fast: the three-month change of the 10-year yield is larger than 80% of such changes in ten years.")

    # 4. Curve: sign and history, with a horizon of quarters
    sl = X["slope"].mean(21); low = sl.map(lambda v, i: min(v[max(0, i - 504):i + 1]))
    def curve(d):
        s, l = sl.at(d, 10), low.at(d, 10)
        return None if s is None else ("Inverted", 3) if s < 0 else ("Steepening after inversion", 2) if l < 0 else ("Normal", 1)
    neg = [b for b, v in zip(sl.d, sl.v) if v < 0]
    add("curve", "Yield curve", [d for d in N.d if d >= num(date(1984, 1, 1))], curve, [
        measure("CURVE10Y3M", "10 years minus 3 months", sl, f"{sl.v[-1]:+.2f}", sl.rank(3652).v[-1], "inverted" if sl.v[-1] < 0 else "upward", f"Monthly average. Last below zero on {say(neg[-1])}.", "Below zero, short loans cost more than long ones. See Sequences for how long before recessions it happened.")],
        [(N, 250, "Nasdaq Composite")], "From the monthly average of the 10-year minus 3-month yield. Steepening: back above zero within two years of an inversion, the stage in which most recessions began.")

    # 5. Economy: turning points, not levels
    cl = X["claims"].mean(4); cy = cl.change(52, True); j3 = X["jobs"].change(3).map(lambda v, i: v[i] / 3); sh = X["sahm"]
    def econ(d):
        s, c, j = sh.at(d, 70), cy.at(d, 20), j3.at(d, 70)
        return None if None in (s, c, j) else ("Contracting", 3) if s >= .5 else ("Slowing", 2) if c >= 10 or j < 0 else ("Growing", 1)
    L6 = {k: X[k].change(6).v[-1] for k in ("LEADUS", "LEADCN", "LEADDE", "LEADIT", "LEADJP")}; phase = lambda k: ("above trend" if X[k].v[-1] >= 100 else "below trend") + (", rising" if L6[k] > .1 else ", falling" if L6[k] < -.1 else ", flat")
    oy, py = X["ORDERS"].change(12, True), X["PERMITS"].mean(3).change(12, True)
    add("econ", "US economy", [d for d in N.d if d >= num(date(1971, 3, 1))], econ, [
        measure("UNRATE", "Unemployment turn", sh, f"{sh.v[-1]:+.2f}", None, "recession level" if sh.v[-1] >= .5 else "quiet", "Rise of the three-month jobless rate above its lowest point of the year. 0.50 is the recession mark.", "The Sahm rule. It reaches 0.50 in the first months of a recession, so it confirms more than it warns.", "fall" if sh.v[-1] >= .5 else ""),
        measure("CLAIMS", "New jobless claims", cl, f"{cl.v[-1] / 1000:.0f}k", cl.rank(1826).v[-1], "rising" if cy.v[-1] >= 10 else "falling" if cy.v[-1] <= -5 else "stable", f"Average of four weeks, {move(cy.v[-1], 0, '%')} against a year ago.", "The fastest view of layoffs. The comparison with a year ago removes the seasons.", "warm" if cy.v[-1] >= 10 else ""),
        measure("PAYROLLS", "Jobs added", j3, f"{j3.v[-1]:+.0f}k", j3.rank(1826, 30).v[-1], "shrinking" if j3.v[-1] < 0 else "growing", "Average per month over three months.", "Single months are noisy and get revised, so three are averaged.", "warm" if j3.v[-1] < 0 else ""),
        measure("ORDERS", "Business equipment orders", oy, f"{oy.v[-1]:+.1f}%", oy.rank(3652, 30).v[-1], "expanding" if oy.v[-1] > 0 else "shrinking", "Against a year ago. Companies order before they produce.", "An early sign of investment."),
        measure("PERMITS", "Building permits", py, f"{py.v[-1]:+.1f}%", py.rank(3652, 30).v[-1], "expanding" if py.v[-1] > 0 else "shrinking", "Three-month average against a year ago. Housing turns first when rates change.", "The earliest of the classic signs of a turn."),
        *[measure(k, n, X[k], f"{X[k].v[-1]:.1f}", None, phase(k).split(", ")[1], f"{phase(k).capitalize()}. {move(L6[k], 1)} in six months.", "OECD leading indicator. 100 is the long-term trend, and the direction counts more than the distance. It aims to turn six to nine months before the economy.", "warm" if phase(k) == "below trend, falling" else "") for k, n in (("LEADUS", "Outlook, United States"), ("LEADCN", "Outlook, China"), ("LEADDE", "Outlook, Germany"), ("LEADIT", "Outlook, Italy"), ("LEADJP", "Outlook, Japan"))]],
        [(N, 60, "Nasdaq Composite")], "Contracting: Sahm rule at 0.50 or more. Slowing: jobless claims 10% above a year ago, or fewer jobs on average over three months.")

    # 6. Inflation: distance from target and recent pace
    ann = lambda s: s.map(lambda v, i: None if i < 3 else ((v[i] / v[i - 3]) ** 4 - 1) * 100); py12, p3, cy12, c3 = X["pce"].change(12, True), ann(X["pce"]), X["cpi"].change(12, True), ann(X["cpi"])
    def infl(d):
        y, q = py12.at(d, 70), p3.at(d, 70)
        return None if None in (y, q) else ("Near target", 1) if y < 2.5 else ("High and rising", 3) if q > y + .3 else ("High but cooling", 2) if q < y - .3 else ("High and steady", 2)
    pace = lambda a, b: f"Pace of the last three months: {a:.1f}% a year, {'faster' if a > b + .1 else 'slower' if a < b - .1 else 'the same'}."
    add("infl", "US inflation", [d for d in N.d if d >= num(date(1972, 1, 1))], infl, [
        measure("COREPCE", "Core PCE", py12, f"{py12.v[-1]:.1f}%", py12.rank(3652, 30).v[-1], "above target" if py12.v[-1] >= 2.5 else "near target", pace(p3.v[-1], py12.v[-1]), "The measure behind the Fed's 2% goal, without food and energy."),
        measure("CORECPI", "Core consumer prices", cy12, f"{cy12.v[-1]:.1f}%", cy12.rank(3652, 30).v[-1], "cooling" if c3.v[-1] < cy12.v[-1] - .3 else "rising" if c3.v[-1] > cy12.v[-1] + .3 else "steady", pace(c3.v[-1], cy12.v[-1]), "Published about two weeks before core PCE. Rents react late.")],
        [(N, 60, "Nasdaq Composite")], "From core PCE: near target below 2.5% a year. Above that, the pace of the last three months against the yearly rate says rising, steady or cooling.")

    # 7. Liquidity: only changes, never levels
    nl, s30 = X["NETLIQ"].change(13, True), X["STABLES"].change(30, True); s90 = X["STABLES"].change(90, True)
    def liq(d):
        c = nl.at(d, 20)
        return None if c is None else ("Growing", 1) if c >= 1 else ("Shrinking", 2) if c <= -1 else ("Flat", 1)
    add("liq", "Money in markets", [d for d in N.d if d >= nl.d[0]], liq, [
        measure("NETLIQ", "Net dollar liquidity", nl, f"{nl.v[-1]:+.1f}%", nl.rank(1826).v[-1], band(nl.rank(1826).v[-1]), "Change in 13 weeks of Fed assets minus the Treasury's cash and reverse repos.", "Only the change is shown. Its level rises with everything else over the years, which makes charts against shares look more related than they are."),
        measure("STABLES", "Stablecoins", s30, f"{s30.v[-1]:+.1f}%", s30.rank(730).v[-1], band(s30.rank(730).v[-1]), f"Change in 30 days, {move(s90.v[-1], 1, '%')} in 90. Dollars waiting inside crypto.", "New dollars have to become stablecoins before they buy most coins.")],
        [(N, 60, "Nasdaq Composite"), (B, 30, "Bitcoin")], "From the 13-week change of net dollar liquidity: beyond 1% up or down.")

    # 8. Crypto leverage: cost against the exchange baseline, size in coins
    coin = {k: join(X["OI" + k], S(binance(k + "USDT", num(date(2021, 11, 1)))) if k != "BTC" else S([(d + 1, v) for d, v in zip(B.d, B.v)]), lambda a, b: a * 1e9 / b) for k in ("BTC", "ETH", "SOL")}
    o30 = {k: s.change(30, True) for k, s in coin.items()}; f7 = {k: X["FUNDING" + k].mean(7).map(lambda v, i: v[i] / 10.95) for k in coin}
    fl = coin["BTC"].map(lambda v, i: None if i < 10 else min(v[j] / max(v[j - 3:j]) - 1 for j in range(i - 6, i + 1)) * 100); o3r = o30["BTC"].rank(730)
    def lev(d):
        a, b, c, r = f7["BTC"].at(d, 4), o30["BTC"].at(d, 4), fl.at(d, 4), o3r.at(d, 4)
        return None if None in (a, b, c, r) else ("Flushed", 3) if c <= -12 else ("Crowded long", 3) if a >= 2 else ("Shorts pay", 2) if a < 0 else ("Building", 2) if r >= .8 and b > 0 else ("Balanced", 1)
    ft = lambda a: "crowded long" if a >= 2 else "shorts pay" if a < 0 else "below baseline" if a < .6 else "neutral" if a < 1.4 else "above baseline"
    add("lev", "Crypto leverage", [d for d in B.d if d >= X["FUNDINGBTC"].d[0]], lev, [
        *[measure("FUNDING" + k, f"{n} funding", f7[k], f"{f7[k].v[-1]:.1f}x", f7[k].rank(730).v[-1], ft(f7[k].v[-1]), f"Seven-day average, {f7[k].v[-1] * 10.95:.0f}% a year. 1x is the neutral rate the exchange adds by itself.", "What buyers pay sellers to hold futures. Several times the baseline means a crowded side, which makes forced selling larger when price turns.", "warm" if f7[k].v[-1] >= 2 or f7[k].v[-1] < 0 else "") for k, n in (("BTC", "Bitcoin"), ("ETH", "Ethereum"), ("SOL", "Solana"))],
        *[measure("OI" + k, f"{n} open futures", coin[k], f"{o30[k].v[-1]:+.0f}%", o30[k].rank(730).v[-1], "growing" if o30[k].v[-1] > 5 else "shrinking" if o30[k].v[-1] < -5 else "stable", f"Change in 30 days, counted in coins. Worth ${X['OI' + k].v[-1]:.1f} bn now.", "Counted in coins, because the dollar value also rises with price alone.") for k, n in (("BTC", "Bitcoin"), ("ETH", "Ethereum"), ("SOL", "Solana"))]],
        [(B, 30, "Bitcoin")], "Flushed: open Bitcoin futures, in coins, fell 12% within three days of the last week. Crowded long: funding at twice the baseline. Shorts pay: funding below zero. Building: open futures grew more than in 80% of cases in two years.")

    # 9. Crypto volatility: compression and expansion
    brv = realised(B, 20, 365); bvr = brv.rank(730, 200); dv, dvr = X["DVOLBTC"], X["DVOLBTC"].rank(730)
    def cvol(d):
        p = bvr.at(d, 4)
        return None if p is None else ("Compressed", 2) if p < .15 else ("Turbulent", 3) if p >= .85 else ("Usual", 1)
    add("cvol", "Crypto volatility", B.d, cvol, [
        measure("DVOLBTC", "Bitcoin expected moves", dv, f"{dv.v[-1]:.0f}", dvr.v[-1], band(dvr.v[-1]), f"Options expect about {dv.v[-1] / math.sqrt(365):.1f}% on a typical day. Ethereum: {X['DVOLETH'].v[-1] / math.sqrt(365):.1f}%.", "Divide by 19 for the expected daily move."),
        measure("RVBTC", "Bitcoin actual moves", brv, f"{brv.v[-1]:.0f}", bvr.v[-1], band(bvr.v[-1]), f"Last 20 days: {brv.v[-1] / math.sqrt(365):.1f}% a day. Options price {'more' if dv.v[-1] > brv.v[-1] else 'less'} than has been happening.", "Quiet periods end in larger moves and wild ones calm down. That holds for the size of moves, not their direction.", link="BTCUSDT")],
        [(B, 30, "Bitcoin")], "From the actual moves of the last 20 days against two years: lowest 15% compressed, highest 15% turbulent.")

    # 10. Crypto breadth
    try:
        ab, lk, up = breadth(); lr = lk.rank(730)
        wide = lambda d: (lambda a: None if a is None else ("Broad rise", 1) if a >= 70 else ("Broad fall", 3) if a <= 30 else ("Mixed", 1))(ab.at(d, 3))
        add("breadth", "Crypto breadth", ab.d, wide, [
            measure("BREADTH", "Coins above their 50-day average", ab, f"{ab.v[-1]:.0f}%", ab.rank(730).v[-1], "broad" if ab.v[-1] >= 70 else "narrow" if ab.v[-1] <= 30 else "mixed", f"Of the 100 most traded. {up.v[-1]:.0f}% are higher than 20 days ago.", "A rise carried by many coins is a different market from one carried by a few.", link="BTCUSDT"),
            measure("LINK", "Link with Bitcoin", lk, f"{lk.v[-1]:.2f}", lr.v[-1], "moving as one" if lk.v[-1] >= .75 else "independent" if lk.v[-1] < .5 else "usual", "Typical correlation of daily moves with Bitcoin over 30 days.", "It rises in stress, when everything is sold together.", link="BTCUSDT")],
            [], "From the share of coins above their own 50-day average: 70% or more, 30% or less, or between.")
    except Exception as e:
        print("breadth:", e, file=sys.stderr)

    # 11. Options mood
    pc = X["PUTCALLEQ"].mean(10); pr = pc.rank(372)
    mood = lambda d: (lambda p: None if p is None else ("Fearful", 2) if p >= .9 else ("Confident", 2) if p < .1 else ("Neutral", 1))(pr.at(d, 6))
    add("mood", "Options mood", [d for d in N.d if d >= pr.d[0]], mood, [measure("PUTCALLEQ", "Puts per call, single shares", pc, f"{pc.v[-1]:.2f}", pr.v[-1], band(pr.v[-1]), "Ten-day average. Puts protect or bet on a fall, calls on a rise.", "Read against one year, because the usual level drifts. Options on indexes are left out: most are hedges or expire the same day.")],
        [(N, 20, "Nasdaq Composite")], "From the ten-day average of puts per call against one year: highest and lowest tenth.")

    # 12. Europe
    ci, cir, bb = X["STRESSEU"], X["STRESSEU"].rank(3652), X["BTPBUND"]; e3 = X["EU10Y"].change(63)
    euro = lambda d: (lambda a, p: None if None in (a, p) else ("Crisis level", 3) if a >= 32 else ("Strained", 2) if p >= .8 else ("Calm", 0) if p < .35 else ("Usual", 1))(ci.at(d, 20), cir.at(d, 20))
    add("euro", "Europe", [d for d in N.d if d >= cir.d[0]], euro, [
        measure("STRESSEU", "Euro area market stress", ci, f"{ci.v[-1]:.1f}", cir.v[-1], band(cir.v[-1]), "From 0 to 100. It rises most when several markets are strained together.", "The ECB's stress index. Its authors place crisis conditions at about 32."),
        measure("BTPBUND", "Italy minus Germany", bb, f"{bb.v[-1]:.2f}%", bb.rank(3652, 30).v[-1], band(bb.rank(3652, 30).v[-1]), "Extra interest Italy pays for ten years, monthly average.", "The market's price for Italian risk. ECB support programmes limit the extremes."),
        measure("EU10Y", "Euro 10-year yield", X["EU10Y"], f"{X['EU10Y'].v[-1]:.2f}%", X["EU10Y"].rank(1826).v[-1], band(X["EU10Y"].rank(1826).v[-1]), f"Best-rated countries. {move(e3.v[-1])} points in three months.", "Read by the speed of change, as in the US.")],
        [], "From the ECB stress index: crisis at 32, strained in the highest fifth of ten years.")

    return D


# ---------------------------------------------------------------- sequences
def first(days, test, a, b):
    """Position of the first day in days[a:b] that passes, or None."""
    return next((i for i in range(max(a, 0), min(b, len(days))) if test(days[i])), None)


def macro(X):
    """Steps before US recessions, month by month, since 1969."""
    mo = lambda s: {day(d).year * 12 + day(d).month - 1: v for d, v in zip(s.d, s.v)}
    ten, three, baa, rec = mo(X["gs10"]), mo(X["tb3"]), mo(X["baam"]), mo(X["rec"])
    sahm = {k - 1: v for k, v in mo(S([(d - 7, v) for d, v in zip(X["sahm"].d, X["sahm"].v)])).items()}; cl = {}
    for d, v in zip(X["claims"].d, X["claims"].v):
        cl.setdefault(day(d).year * 12 + day(d).month - 1, []).append(v)
    cl = {k: sum(v) / len(v) for k, v in cl.items()}; last = max(ten); name = lambda m: date(m // 12, m % 12 + 1, 1).strftime("%b %Y")
    bond = lambda q: 100 * (365 * q / 100) / (360 - 91 * q / 100)  # bill rates are quoted at a discount
    slope = {m: ten[m] - bond(three[m]) for m in ten if m in three}; spread = {m: baa[m] - ten[m] for m in baa if m in ten}
    T = {"inv": lambda m: slope.get(m, 1) < 0,
         "steep": lambda m: slope.get(m, -1) > 0 and any(slope.get(m - i, 1) < 0 for i in range(1, 25)),
         "credit": lambda m: m in spread and spread[m] - min(spread.get(m - i, 99) for i in range(12)) >= .5,
         "claims": lambda m: m in cl and m - 12 in cl and cl[m] >= 1.1 * cl[m - 12],
         "sahm": lambda m: sahm.get(m, 0) >= .5}
    R = [m for m in rec if rec[m] == 1 and rec.get(m - 1) == 0 and m >= 1969 * 12]
    steps = [("inv", "Curve inverts", "10-year yield below the 3-month rate"), ("steep", "Curve rises back above zero", "within two years of an inversion"), ("credit", "Loans get dearer", "company spread half a point above its low of the year"), ("claims", "Layoffs rise", "jobless claims 10% above a year ago"), ("sahm", "Unemployment turns", "Sahm rule at 0.50")]
    out, leads = [], []
    for k, n, what in steps:
        on = [m for m in range(1968 * 12, last + 1) if T[k](m)]; lead = []
        for r in R:
            w = [m for m in on if r - 24 <= m <= r + 8]
            lead.append(r - min(w) if w else None)
        runs = []
        for m in on:
            if not runs or m - runs[-1][-1] > 12:
                runs.append([m])
            runs[-1].append(m)
        # A run is a false alarm when no recession was under way or began within 24 months of its start
        leads.append((n, lead))
        free = [x for x in runs if x[0] + 24 <= last and not any(rec.get(m, 0) for m in range(x[0] - 1, x[0] + 25))]
        got = [x for x in lead if x is not None]; now = bool(on) and last - on[-1] <= 1
        out.append({"name": n, "what": what, "now": now, "recent": last - on[-1] <= 24, "last": name(on[-1]), "seen": len(got), "of": len(R), "lead": round(median(got)), "range": [min(got), max(got)], "false": len(free)})
    N, drop = X["nasdaq"], []
    for r in R:  # largest fall of the Nasdaq from a year before the start to the end of the recession
        e = next(m for m in range(r, last + 2) if not rec.get(m, 0)); v = [x for d, x in zip(N.d, N.v) if num(date((r - 12) // 12, (r - 12) % 12 + 1, 1)) <= d < num(date(e // 12, e % 12 + 1, 1))]; top, w = 0, 0
        for x in v if N.d[0] <= num(date(r // 12, r % 12 + 1, 1)) - 300 else []:
            top = max(top, x); w = min(w, x / top - 1)
        drop.append(round(w * 100) if w else None)
    y = [N.v[i + 252] and min(N.v[i:i + 252]) / N.v[i] - 1 for i in range(0, len(N.v) - 252, 21)]
    order = sorted(out, key=lambda x: -x["lead"]); L = dict(leads)
    return {"steps": order, "recessions": [name(r) for r in R], "upto": name(last), "cases": [{"start": name(r), "lead": [L[o["name"]][i] for o in order], "fall": drop[i]} for i, r in enumerate(R)], "fall": round(median(x for x in drop if x is not None)), "usualFall": round(median(y) * 100), "slope": round(slope[max(slope)], 2)}


def stress(X):
    """Days with an inverted VIX curve, and what other markets did within 20 trading days, against any ordinary day."""
    ratio = join(X["vix"], X["vix3"], lambda a, b: a / b); N, B = X["nasdaq"], X["btc"]; days = [d for d in N.d if ratio.at(d, 4) is not None]; H = 20
    E, quiet = [], 99
    for i, d in enumerate(days):
        if ratio.at(d, 4) >= 1:
            if quiet >= H:
                E.append(i)
            quiet = 0
        else:
            quiet += 1
    fsi, baa = X["fsi"], X["baa"]; bb = lambda d: B.at(d, 3)
    T = [("Shares fall 5%", lambda a, d: N.at(d) <= .95 * N.at(a)), ("Company loans cost 0.1 points more", lambda a, d: (baa.at(d, 9) or 0) >= (baa.at(a, 9) or 99) + .1), ("World market stress up by 1 point", lambda a, d: fsi.at(d, 9) is not None and fsi.at(d, 9) >= fsi.at(a, 9) + 1), ("Bitcoin falls 10%", lambda a, d: bb(a) is not None and bb(d) is not None and bb(d) <= .9 * bb(a)), ("VIX reaches 30", lambda a, d: X["vix"].at(d, 5) >= 30)]
    rows = []
    for n, t in T:
        use = [i for i in E if i + H < len(days) and i > 0 and not ("Bitcoin" in n and bb(days[i - 1]) is None)]
        hit = [x - i for i in use for x in [first(days, lambda d: t(days[i - 1], d), i, i + H)] if x is not None]
        allD = [i for i in range(1, len(days) - H, 5) if not ("Bitcoin" in n and bb(days[i - 1]) is None)]; base = sum(first(days, lambda d: t(days[i - 1], d), i, i + H) is not None for i in allD) / len(allD)
        rows.append({"name": n, "seen": len(hit), "of": len(use), "days": round(median(hit)) if hit else None, "usual": round(base, 2)})
    def back(test, cap=250):
        L = []
        for i in E:
            j = first(days, lambda d: test(days[i - 1], d), i + 1, min(i + cap, len(days)))
            L.append(j - i if j is not None else cap)
        return round(median(L))
    calm = [("VIX back below its 3-month version", back(lambda a, d: ratio.at(d, 4) < 1)), ("VIX back to its level before", back(lambda a, d: X["vix"].at(d, 5) <= X["vix"].at(a, 5))), ("Shares back to their price before", back(lambda a, d: N.at(d) >= N.at(a))), ("Loans back to their cost before", back(lambda a, d: (baa.at(d, 9) or 99) <= (baa.at(a, 9) or 0)))]
    now = ratio.at(TODAY, 6) >= 1; cases = []
    for i in E[::-1]:
        w = days[i:i + H + 1]; a = days[i - 1]; cases.append({"date": say(days[i]), "nasdaq": round((min(N.at(d) for d in w) / N.at(a) - 1) * 100), "vix": round(max(X["vix"].at(d, 5) for d in w)), "btc": None if bb(a) is None else round((min(bb(d) for d in w if bb(d)) / bb(a) - 1) * 100), "open": i + H >= len(days)})
    low = [c["nasdaq"] for c in cases if not c["open"]]; anyf = [(min(N.at(d) for d in days[i:i + H + 1]) / N.at(days[i - 1]) - 1) * 100 for i in range(1, len(days) - H, 5)]
    return {"n": len(E), "since": day(days[0]).year, "last": say(days[E[-1]]), "now": now, "ratio": round(ratio.v[-1], 2), "line": line(ratio), "cases": cases[:10], "fall": [round(median(low)), round(min(low)), round(median(anyf))], "rows": sorted(rows, key=lambda r: -r["seen"] / max(r["of"], 1)), "back": [{"name": n, "days": d} for n, d in sorted(calm, key=lambda x: x[1])]}


def leverage(X):
    """Days on which open Bitcoin futures, in coins, fell 12% or more within three days."""
    B = S([(d + 1, v) for d, v in zip(X["btc"].d, X["btc"].v)]); oi = join(X["OIBTC"], B, lambda a, b: a * 1e9 / b); dv, fu = X["DVOLBTC"], X["FUNDINGBTC"]; E = []
    for i in range(10, len(oi.d)):
        if oi.v[i] <= .88 * max(oi.v[i - 3:i]) and (not E or i - E[-1] > 20):
            E.append(i)
    f7 = lambda d: (lambda i: None if i < 7 or d - fu.d[i] > 3 else sum(fu.v[i - 6:i + 1]) / 7 / 10.95)(fu.i(d)); md = lambda L: median(L) if L else None
    rows = []
    for i in E:
        d = oi.d[i]; rec = next((j - i for j in range(i + 1, len(oi.v)) if oi.v[j] >= max(oi.v[i - 3:i])), None)
        rows.append({"date": say(d), "oi": round((oi.v[i] / max(oi.v[i - 3:i]) - 1) * 100), "btc": round((B.at(d) / B.at(d - 3) - 1) * 100), "before": None if f7(d - 4) is None else round(f7(d - 4), 1), "after": None if f7(d + 7) is None or d + 7 > TODAY else round(f7(d + 7), 1),
                     "vol": [None if d + k > TODAY - 1 or dv.at(d - 4) is None else round((dv.at(d + k) / dv.at(d - 4) - 1) * 100) for k in (0, 7, 30)], "back": rec, "next": None if d + 30 > TODAY - 1 else round((B.at(d + 30) / B.at(d) - 1) * 100)})
    vol = [md([r["vol"][k] for r in rows if r["vol"][k] is not None]) for k in range(3)]
    i = len(oi.v) - 1; now = round((oi.v[i] / max(oi.v[i - 3:i]) - 1) * 100, 1)
    nx, al = [x["next"] for x in rows if x["next"] is not None], [(B.at(d + 30) / B.at(d) - 1) * 100 for d in range(oi.d[0], TODAY - 31)]
    return {"now": now, "ago": TODAY - oi.d[E[-1]], "up": [sum(x > 0 for x in nx), len(nx), round(sum(x > 0 for x in al) / len(al), 2)], "month": round((oi.v[i] / oi.v[i - 30] - 1) * 100), "line": line(oi), "n": len(E), "since": day(oi.d[0]).year, "events": rows[::-1], "vol": vol, "fell": sum(r["btc"] < 0 for r in rows), "before": md([r["before"] for r in rows if r["before"] is not None]), "after": md([r["after"] for r in rows if r["after"] is not None]), "back": md([r["back"] for r in rows if r["back"]]), "usual": md([x for x in (f7(d) for d in range(fu.d[7], TODAY)) if x is not None])}


def swing(p, year, name, n=20):
    """Does a quiet market get wilder? Actual moves of the next 20 days against the last 20, one case every 20 days."""
    v = realised(p, n, year); r = v.rank(730 if year == 365 else 1826, 200); low, high, rest = [], [], []
    for i in range(0, len(v.v) - n, n):
        q = r.at(v.d[i], 3)
        if q is not None:
            (low if q < .15 else high if q >= .85 else rest).append(v.v[i + n] / v.v[i])
    usual = rest + low + high
    return {"name": name, "since": day(r.d[0]).year, "low": [len(low), sum(x > 1 for x in low), round(median(low), 2)], "high": [len(high), sum(x < 1 for x in high), round(median(high), 2)], "rise": round(sum(x > 1 for x in usual) / len(usual), 2), "now": round(r.v[-1], 2), "size": round(v.v[-1] / math.sqrt(year), 1)}


def chains(D, H=30):
    """Which dimension follows which? Entries into an unusual state (heat 2 or 3) of A, then a new entry of B within 30 days, against any ordinary day on which B was quiet.
    Kept only if the 95% range excludes the usual share, and both halves of the history agree."""
    E = {}
    for x in D:
        d, _, h = x["_"]; e = [d[i] for i in range(1, len(d)) if h[i] >= 2 > h[i - 1]]; keep = []
        for q in e:
            if not keep or q - keep[-1] >= H:
                keep.append(q)
        E[x["key"]] = (keep, S(list(zip(d, h))), x["name"])
    out, tried = [], 0
    for a, (ea, _, na) in E.items():
        for b, (eb, hb, nb) in E.items():
            if a == b or not hb.d or not ea:
                continue
            quiet = lambda d: (hb.at(d - 1, 8) or 9) < 2 and d + H < TODAY and d > hb.d[0]; ins = lambda d: any(d < q <= d + H for q in eb[max(0, bisect.bisect_right(eb, d) - 1):][:3])
            use = [d for d in ea if quiet(d)]; base = [ins(d) for d in range(hb.d[0] + 1, TODAY - H, 3) if quiet(d)]
            if len(use) < 15 or len(base) < 200:
                continue
            tried += 1; k = [ins(d) for d in use]; p = sum(base) / len(base); lo, hi = wilson(sum(k), len(k), 1.96); h = len(k) // 2
            if lo > p and sum(k[:h]) / h > p and sum(k[h:]) / (len(k) - h) > p:
                gap = median(next(q - d for q in eb if q > d) for d, z in zip(use, k) if z)
                out.append({"a": na, "b": nb, "seen": sum(k), "of": len(k), "usual": round(p, 2), "days": round(gap), "since": max(day(ea[0]).year, day(hb.d[0]).year)})
    return {"tried": tried, "pairs": sorted(out, key=lambda x: -(x["seen"] / x["of"] - x["usual"]))}


def main():
    X = load(); D = dimensions(X)
    out = {"v": 1, "updated": datetime.now(timezone.utc).isoformat(timespec="minutes"), "seq": {"macro": macro(X), "stress": stress(X), "leverage": leverage(X), "swing": [swing(X["btc"], 365, "Bitcoin"), swing(X["nasdaq"], 252, "Nasdaq Composite")]}}
    if "chains" in sys.argv:
        print(json.dumps(chains(D), indent=1)); return
    for x in D:
        del x["_"]
        x["spell"]["text"] = say(x["spell"]["since"])
    out["dims"] = D
    text = json.dumps(out, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    (HERE / "state.json").write_text(text + "\n")
    print(len(text), "characters,", len(D), "dimensions")


if __name__ == "__main__":
    main()
