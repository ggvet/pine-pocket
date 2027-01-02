"""Seventeen nations read the same way: growth phase, prices, jobs, rates, market stress, shares. Writes nations.json. Runs after build.py. Sources: OECD and ECB."""
import csv, io, json, sys
from collections import defaultdict
from datetime import date, datetime, timezone
from statistics import median
from build import HERE, S, TODAY, get, measure, num, quart, quart20, say, squeeze, wilson

OECD, ECB = "https://sdmx.oecd.org/public/rest/data/", "https://data-api.ecb.europa.eu/service/data/"
# code, name, ECB code for market stress, inflation goal of the central bank
N = [("USA", "United States", "US", 2), ("EA20", "Euro area", "U2", 2), ("DEU", "Germany", "DE", 2), ("FRA", "France", "FR", 2), ("ITA", "Italy", "IT", 2), ("ESP", "Spain", "ES", 2), ("GBR", "United Kingdom", "GB", 2), ("JPN", "Japan", None, 2), ("CHN", "China", "CN", 2), ("IND", "India", None, 4), ("CAN", "Canada", None, 2), ("AUS", "Australia", None, 2.5), ("KOR", "South Korea", None, 2), ("BRA", "Brazil", None, 3), ("MEX", "Mexico", None, 3), ("TUR", "Turkey", None, 5), ("ZAF", "South Africa", None, 3)]
EURO = {"EA20", "DEU", "FRA", "ITA", "ESP"}
ALL = "+".join([n[0] for n in N] + ["EA", "G4E"])
mon = lambda m: date(m // 12, m % 12 + 1, 1)
name = lambda m: mon(m).strftime("%b %Y")


def month(t):
    return int(t[:4]) * 12 + ((int(t[-1]) * 3 - 1) if "Q" in t else int(t[5:7]) - 1)


def table(url, key):
    out = defaultdict(dict)
    for r in csv.DictReader(io.StringIO(get(OECD + url + "&format=csvfile"))):
        if r["OBS_VALUE"]:
            out[key(r)][month(r["TIME_PERIOD"])] = float(r["OBS_VALUE"])
    if len(out) < 10:
        raise ValueError(f"Too few countries: {url[:60]}")
    return out


def load():
    a = lambda r: r["REF_AREA"]
    cli = table(f"OECD.SDD.STES,DSD_STES@DF_CLI,/{ALL}.M.LI...AA...H?startPeriod=1975-01&dimensionAtObservation=AllDimensions", a)
    old = table(f"OECD.SDD.TPS,DSD_PRICES@DF_PRICES_ALL,1.0/{ALL}.M.N.CPI.PA._T.N.GY?startPeriod=1975-01", a)
    new = table(f"OECD.SDD.TPS,DSD_PRICES_COICOP2018@DF_PRICES_C2018_ALL,1.0/{ALL}.M..CPI.PA._T..GY?startPeriod=2024-01", lambda r: (r["REF_AREA"], r["METHODOLOGY"]))
    une = table(f"OECD.SDD.TPS,DSD_LFS@DF_IALFS_UNE_M,1.0/{ALL}..._Z.Y._T.Y_GE15..M?startPeriod=1975-01", a)
    fin = table(f"OECD.SDD.STES,DSD_STES@DF_FINMARK,4.0/{ALL}.M.IRLT+IR3TIB+IRSTCI+SHARE......?startPeriod=1975-01", lambda r: (r["REF_AREA"], r["MEASURE"]))
    gdp = table(f"OECD.SDD.NAD,DSD_NAMAIN1@DF_QNA_EXPENDITURE_GROWTH_OECD,1.1/Q.Y.{ALL}.S1..B1GQ......G1.?startPeriod=1975-Q1", a)
    st = defaultdict(list)
    for r in csv.DictReader(io.StringIO(get(ECB + "CISS/D..Z0Z.4F.EC.SS_CIN.IDX?startPeriod=1980-01-01&format=csvdata&detail=dataonly"))):
        if r["OBS_VALUE"]:
            st[r["REF_AREA"]].append((num(date.fromisoformat(r["TIME_PERIOD"])) + 7, float(r["OBS_VALUE"]) * 100))
    return cli, old, new, une, fin, gdp, st


ser = lambda d: S([(num(mon(m)) + 15, v) for m, v in sorted(d.items())])  # middle of the month, for drawing
cut = lambda d, back: {m: v for m, v in d.items() if m - back in d}


def phases(c):
    """OECD's own reading: above or below 100, rising or falling. Direction over three months."""
    return {m: (("Expanding", 1) if c[m] >= c[m - 3] else ("Slowing", 2)) if c[m] >= 100 else (("Recovering", 0) if c[m] >= c[m - 3] else ("Weakening", 3)) for m in cut(c, 3)}


def downturns(g):
    """First quarter (its last month) of two or more falling quarters in a row."""
    q = sorted(g); out = []
    for i in range(1, len(q) - 1):
        if g[q[i]] < 0 and g[q[i + 1]] < 0 and not g[q[i - 1]] < 0:
            out.append(q[i] - 2)
    return out


def main():
    cli, old, new, une, fin, gdp, st = load(); cards, curves, last = [], [], 0
    for code, nm, ecb, goal in N:
        c = cli.get("G4E" if code == "EA20" else code); alt = "EA" if code == "EA20" else code
        cpi = {**old.get(code, {}), **(new.get((alt, "HICP")) if code in EURO else new.get((alt, "N"))) } if (alt, "HICP" if code in EURO else "N") in new else old.get(code, {})
        if code == "JPN":
            cpi = new[(alt, "N")]
        u, g, L, sh = une.get(alt), gdp.get(alt), fin.get((code, "IRLT")), fin[(code, "SHARE")]
        short = fin.get((code, "IR3TIB")); short = short if short and max(short) >= max(sh) - 3 else fin.get((code, "IRSTCI")); M, lims = [], []
        P = phases(c); m = max(P); w, heat = P[m]; last = max(last, m); run = m
        while run - 1 in P and P[run - 1] == P[m]:
            run -= 1
        d6, qs0 = c[m] - c[m - 6], sorted(g)
        M.append(measure("LEAD" + code, "Growth outlook", ser(c), f"{c[m]:.1f}", None, w.lower(), f"{abs(c[m] - 100):.1f} points {'above' if c[m] >= 100 else 'below'} trend, {d6:+.1f} in six months, for {name(m)}." + (" For the four largest euro countries." if code == "EA20" else ""), "OECD leading indicator: orders, confidence, building, share prices and rates combined. 100 is the long-term trend. The direction counts more than the distance.", ("cool", "", "warm", "fall")[heat]))
        x = max(cpi); k3 = cpi[x] - cpi.get(x - 3, cpi[x]); gap = cpi[x] - goal
        M.append(measure("CPI" + code, "Prices", ser(cpi), f"{cpi[x]:.1f}%", None, "far above goal" if gap >= 2 else "above goal" if gap >= .5 else "below goal" if gap <= -1 else "near goal", f"Against a year ago, for {name(x)}. {'Up' if k3 > .2 else 'Down' if k3 < -.2 else 'Little changed'}{f' {abs(k3):.1f} points' if abs(k3) > .2 else ''} in three months. The goal is {goal:g}%.", "Far above the goal, the central bank has little room to cut rates. That weighs on shares and bonds there.", "fall" if gap >= 2 else "warm" if gap >= .5 or gap <= -1 else ""))
        turn = None
        if u:
            a3 = {k: (u[k] + u[k - 1] + u[k - 2]) / 3 for k in u if k - 1 in u and k - 2 in u}; T = {k: a3[k] - min(a3[k - i] for i in range(1, 13) if k - i in a3) for k in a3 if sum(k - i in a3 for i in range(1, 13)) >= 8}; x = max(T); turn = T
            M.append(measure("JOBS" + code, "Unemployment", ser(u), f"{u[max(u)]:.1f}%", None, "turning up" if T[x] >= .5 else "creeping up" if T[x] >= .3 else "quiet", f"{T[x]:+.2f} points against its best three months of the last year, for {name(x)}.", "A rise of half a point marked recessions in the United States. Other job markets swing more, so read it against that country's own past.", "fall" if T[x] >= .5 else "warm" if T[x] >= .3 else ""))
        cv = None
        if L:
            x = max(L); c3 = L[x] - L.get(x - 3, L[x]); s = ser(L); M.append(measure("RATE" + code, "10-year yield", s, f"{L[x]:.2f}%", s.rank(3652, 24).v[-1], "rising fast" if c3 >= .5 else "falling fast" if c3 <= -.5 else "steady", f"{c3:+.2f} points in three months, for {name(x)}.", "What the state pays to borrow for ten years. Loans for homes and companies follow it.", "warm" if abs(c3) >= .5 else ""))
            if short:
                cv = {k: L[k] - short[k] for k in L if k in short}; x = max(cv); s = ser(cv)
                M.append(measure("CURVE" + code, "Long minus short rates", s, f"{cv[x]:+.2f}", None, "inverted" if cv[x] < 0 else "normal", f"10-year yield minus {'3-month' if short is fin.get((code, 'IR3TIB')) else 'overnight'} rate, for {name(x)}.", "Below zero, markets expect rate cuts, which usually means trouble ahead. How often that was right here is under Sequences.", "fall" if cv[x] < 0 else ""))
        if ecb and len(st.get(ecb, [])) > 500:
            s = S(st[ecb]); r = s.rank(3652).v[-1]; M.append(measure("STRESS" + code, "Market stress", s, f"{s.v[-1]:.1f}", r, "crisis level" if s.v[-1] >= 32 else "strained" if r >= .8 else "calm" if r < .35 else "usual", "From 0 to 100, highest when shares, bonds, banks and currency are strained together.", "ECB stress index. About 32 marked crises in the euro area.", "fall" if s.v[-1] >= 32 else "warm" if r >= .8 else ""))
        x = qs0[-1]; M.append(measure("GDP" + code, "Economy", ser(g), f"{g[x]:+.1f}%", None, "shrinking" if g[x] < 0 and g[qs0[-2]] < 0 else "one weak quarter" if g[x] < 0 else "growing", f"Against the quarter before, for the {("first", "second", "third", "fourth")[x % 12 // 3]} quarter of {x // 12}. The two before: {g[qs0[-2]]:+.1f}% and {g[qs0[-3]]:+.1f}%.", "Two falling quarters in a row are the common rule of thumb for a recession.", "fall" if g[x] < 0 and g[qs0[-2]] < 0 else "warm" if g[x] < 0 else ""))
        x = max(sh); yr = (sh[x] / sh[x - 12] - 1) * 100; pk = (sh[x] / max(sh[x - i] for i in range(0, 60) if x - i in sh) - 1) * 100
        M.append(measure("SHARE" + code, "Shares", ser(sh), f"{yr:+.0f}%", None, "at a five-year high" if pk > -1 else f"{pk:.0f}% from high", f"Against a year ago, monthly averages, for {name(x)}.", "The whole market of the country, in its own currency."))
        # What shares did in the six months after today's phase, one case every six months
        pick, every, prev = [], [], -99
        for k in sorted(P):
            if k + 8 in sh and k + 2 in sh:  # published during the next month, so counted from the month after
                r = (sh[k + 8] / sh[k + 2] - 1) * 100; every.append(r)
                if P[k][0] == w and k - prev >= 6:
                    pick.append((k, r)); prev = k
        R = [r for _, r in pick]; up, n = sum(r > 0 for r in R), len(R); base = sum(r > 0 for r in every) / len(every); lo, hi = wilson(up, n, 1.96)
        fol = {"asset": "Shares of " + nm, "h": 6, "unit": "months", "n": n, "up": up, "usual": round(base, 3), "q": quart(R), "qu": quart(every), "size": round(median(abs(r) for r in R) / median(abs(r) for r in every), 2), "differs": n >= 20 and (base < lo or base > hi), "since": mon(min(P)).year, "cases": [round(r, 1) for r in (R if n <= 20 else quart20(R))]}
        qs = sorted(g); D = downturns(g)
        # Did an inverted curve come before the downturns? Beside it: how many months of any time had one in the two years before
        if cv:
            okD = [d for d in D if d - 12 in cv]; hit = [d for d in okD if any(cv.get(d - i, 1) < 0 for i in range(0, 25))]; anym = [k for k in cv if k - 12 in cv]; bs = sum(any(cv.get(k - i, 1) < 0 for i in range(0, 25)) for k in anym) / len(anym)
            curves.append({"name": nm, "seen": len(hit), "of": len(okD), "usual": round(bs, 2), "since": mon(min(cv)).year, "now": cv[max(cv)] < 0, "recent": any(cv.get(max(cv) - i, 1) < 0 for i in range(25))})
        for z in M:  # no chart of their own in the app
            del z["id"]; k = z["key"][:-len(code)]; z["lim"] = [["quality", t] for a, t in (("LEAD", "Revised for months; past phases use the final figures"), ("GDP", "Revised for years"), ("RATE", "Monthly average"), ("SHARE", "Monthly average, without dividends")) if a == k]
        weeks = [(P.get(m - i) or (None, None))[1] for i in range(23, -1, -1)]
        head = f"Prices {cpi[max(cpi)]:.1f}% up in a year" + (f", unemployment {u[max(u)]:.1f}%" if u else "") + (f", 10-year {L[max(L)]:.1f}%" if L else "") + "."
        lim = []
        stale = [n2 for n2, d in (("prices", cpi), ("jobs", u), ("rates", L)) if d and last - max(d) >= 3]
        if stale:
            lim.append(["time", "Three months old or more: " + ", ".join(stale)])
        if not u:
            lim.append(["quality", "No comparable jobs data"])
        if not L:
            lim.append(["quality", "No 10-year yield"])
        if n < 20:
            lim.append(["time", f"{n} past cases"])
        if not fol["differs"]:
            lim.append(["power", "Shares afterwards: as at any time"])
        cards.append({"key": code, "name": nm, "state": w, "heat": heat, "since": name(run), "strip": weeks, "text": head, "turn": bool(turn and turn[max(turn)] >= .5), "inverted": bool(cv and cv[max(cv)] < 0), "measures": M, "followed": [fol], "lim": lim, "_": P})
    hist = [(k, [x["_"][k][1] for x in cards if k in x["_"] and x["key"] != "EA20"]) for k in range(last - 359, last + 1)]; weak = [(k, 100 * sum(h == 3 for h in H) / len(H)) for k, H in hist if len(H) >= 8]; now = [x for x in cards if x["key"] != "EA20"]
    count = {w: sum(x["state"] == w for x in now) for w in ("Expanding", "Recovering", "Slowing", "Weakening")}
    for x in cards:
        del x["_"]
    out = {"v": 1, "updated": datetime.now(timezone.utc).isoformat(timespec="minutes"), "month": name(last), "nations": cards, "world": {"count": count, "of": len(now), "line": squeeze([v for _, v in weak], 120), "from": mon(weak[0][0]).year, "weak": round(weak[-1][1]), "peak": [round(max(weak, key=lambda z: z[1])[1]), name(max(weak, key=lambda z: z[1])[0])]}, "curves": curves}
    text = json.dumps(out, separators=(",", ":"), ensure_ascii=False, allow_nan=False); (HERE / "nations.json").write_text(text + "\n"); print(len(text), "characters", count)


if __name__ == "__main__":
    main()
