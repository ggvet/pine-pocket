"""World tension: war and threats in the newspapers, economic policy uncertainty, strain in supply chains. Writes tension.json. Runs after build.py.
Idea from the macro parts of Crucix, World Monitor and Vibe-Trading, built anew on the original sources.
Geopolitical risk: Caldara and Iacoviello, matteoiacoviello.com/gpr.htm. Policy uncertainty: Baker, Bloom and Davis, on FRED. Supply chains: New York Fed."""
import json, subprocess, sys
from datetime import date, datetime, timezone
from statistics import median
import xlrd
from build import HERE, S, TODAY, after, binance, day, followed, fred, line, measure, num, say, settle_down, wilson

NATIONS = "USA DEU FRA ITA ESP GBR JPN CHN IND CAN AUS KOR BRA MEX TUR ZAF".split()
H = 20  # trading days


def book(url):
    r = subprocess.run(["curl", "-sSfL", "--max-time", "90", "--retry", "4", "--retry-delay", "5", url], capture_output=True)
    if r.returncode:
        raise RuntimeError(f"{url}: {r.stderr.decode()[:120]}")
    return xlrd.open_workbook(file_contents=r.stdout).sheet_by_index(0)


def straits():
    """Ships a day through the straits that oil and goods depend on, one week against 2019 to 2023. IMF PortWatch, from ships' radio signals."""
    import urllib.parse
    out = []
    for name, show, why in (("Strait of Hormuz", "Strait of Hormuz", "A fifth of the world's oil passed here before 2026."), ("Bab el-Mandeb Strait", "Bab el-Mandeb, Red Sea", "The way from Asia to Suez. Avoided by many ships since the attacks of late 2023."), ("Suez Canal", "Suez Canal", "The short way between Asia and Europe."), ("Panama Canal", "Panama Canal", "Limited by drought at times."), ("Taiwan Strait", "Taiwan Strait", "Chips and electronics for the whole world.")):
        rows, k = [], 0
        while True:
            q = urllib.parse.urlencode({"where": f"portname='{name}'", "outFields": "date,n_total,n_tanker", "orderByFields": "date", "resultOffset": k, "resultRecordCount": 1000, "f": "json"})
            got = json.loads(subprocess.run(["curl", "-sSfL", "--max-time", "60", "--retry", "3", "https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query?" + q], capture_output=True, text=True, check=True).stdout).get("features", [])
            rows += [(num(date.fromisoformat(f["attributes"]["date"][:10])), f["attributes"]["n_total"], f["attributes"]["n_tanker"]) for f in got]; k += len(got)
            if len(got) < 1000:
                break
        if len(rows) < 1500 or TODAY - rows[-1][0] > 30:
            raise ValueError(f"{name}: {len(rows)} days")
        s = S([(d, t) for d, t, _ in rows]).mean(7); use = lambda j: median(r[j] for r in rows if day(r[0]).year < 2024); u = use(1); now = s.v[-1]; r = now / u; tank = sum(x[2] for x in rows[-7:]) / 7
        out.append({"key": "SEA" + name[:3].upper(), "name": show, "value": f"{now:.0f} a day", "pos": None, "tag": "almost closed" if r < .15 else "far below usual" if r < .6 else "below usual" if r < .85 else "above usual" if r > 1.15 else "usual", "tone": "fall" if r < .6 else "warm" if r < .85 else "", "line": line(S([x for x in zip(s.d, s.v) if x[0] > TODAY - 1095])), "text": f"Usually {u:.0f} ships a day. Tankers: {tank:.0f}, usually {use(2):.0f}. Week to {say(rows[-1][0])}.", "how": why + " The line shows three years.", "lim": [["quality", "Counts radio signals, a week late. Some ships switch them off"]]})
    return out


def main():
    w = book("https://www.matteoiacoviello.com/gpr_files/data_gpr_daily_recent.xls"); h = [c.value for c in w.row(0)]; a, b = h.index("DAY"), h.index("GPRD"); raw = []
    for i in range(1, w.nrows):
        d = str(w.cell_value(i, a)).split(".")[0]
        if len(d) == 8 and w.cell_value(i, b) != "":
            raw.append((num(date(int(d[:4]), int(d[4:6]), int(d[6:]))), float(w.cell_value(i, b))))
    if len(raw) < 14000 or TODAY - raw[-1][0] > 30:
        raise ValueError(f"Tension index: {len(raw)} days, last {say(raw[-1][0])}")
    last = raw[-1][0]; G = S(raw).mean(7); GR = G.rank(3652)  # one week, against ten years
    N, O = S(fred("NASDAQCOM")), S([x for x in fred("DCOILWTICO") if x[1] > 0]); V = S(fred("VIXCLS")); B = S(binance("BTCUSDT", num(date(2017, 8, 17))))
    word = lambda p: None if p is None else ("Acute", 3) if p >= .97 else ("Tense", 2) if p >= .8 else ("Calm", 0) if p < .35 else ("Usual", 1)
    days = [d for d in N.d if GR.d[0] <= d <= last + 6]; got = settle_down([(d, word(GR.at(d, 9))) for d in days if GR.at(d, 9) is not None], 3)
    days, words, heat = [d for d, _ in got], [r[0] for _, r in got], [r[1] for _, r in got]; tl = S(list(zip(days, zip(words, heat))))
    E = S(fred("USEPUINDXD")).mean(30); ER = E.rank(3652); q = book("https://www.newyorkfed.org/medialibrary/research/interactives/gscpi/downloads/gscpi_data.xlsx")
    rows = [(num(datetime.strptime(q.cell_value(i, 0), "%d-%b-%Y").date()) + 6, float(q.cell_value(i, 1))) for i in range(q.nrows) if isinstance(q.cell_value(i, 0), str) and q.cell_value(i, 0)[:2].isdigit()]; C = S(rows)
    band = lambda p: "extreme" if p >= .97 else "high" if p >= .8 else "low" if p < .2 else "usual"
    M = [measure("GPR", "War and threats in the news", G, f"{G.v[-1]:.0f}", GR.v[-1], band(GR.v[-1]), f"Seven-day average, newspapers up to {say(last)}. 100 is the average of 1985 to 2019.", "Share of articles on wars, terror and military threats in ten large newspapers. It measures attention, which is what moves prices first.", "fall" if GR.v[-1] >= .97 else "warm" if GR.v[-1] >= .8 else ""),
         measure("EPU", "Uncertainty about US policy", E, f"{E.v[-1]:.0f}", ER.v[-1], band(ER.v[-1]), "30-day average. Tariffs, budgets, rates and regulation in the newspapers.", "High readings go with postponed investment and hiring. The last days are revised when more papers are counted.", "fall" if ER.v[-1] >= .97 else "warm" if ER.v[-1] >= .8 else ""),
         measure("GSCPI", "Strain in supply chains", C, f"{C.v[-1]:+.2f}", C.rank(3652, 24).v[-1], "strained" if C.v[-1] >= 1 else "easing" if C.v[-1] < 0 else "usual", "In standard deviations from its average since 1998.", "Shipping costs, delivery times and backlogs. Strain tends to raise goods prices months later.", "fall" if C.v[-1] >= 2 else "warm" if C.v[-1] >= 1 else "")]
    for m, l in zip(M, ([["quality", "Counts words in newspapers, days late"]], [["quality", "Revised for weeks"]], [["quality", "Recalculated every month"]])):
        del m["id"]; m["lim"] = l
    F = [f for f in (followed(days, words, O, H, "US oil"), followed(days, words, N, H, "Nasdaq Composite")) if f]
    weeks = [TODAY - 7 * k for k in range(103, -1, -1)]
    dim = {"key": "world", "name": "World tension", "state": words[-1], "heat": heat[-1], "spell": after(words, days), "strip": [(lambda x: x[1] if x else None)(tl.at(d, 40)) for d in weeks], "measures": M, "followed": F, "how": "From the seven-day average of the newspaper index against ten years: acute in the highest 3%, tense in the highest fifth, calm in the lowest third."}
    dim["spell"]["text"] = say(dim["spell"]["since"])
    # Shocks: the week's average jumps to half above its own two-month average and into the highest 3% of ten years, at most one per 60 days
    R60 = G.map(lambda v, i: v[i] / (sum(v[max(0, i - 67):max(1, i - 6)]) / max(1, len(v[max(0, i - 67):max(1, i - 6)]))) if i > 70 else None); shocks, prev = [], -999
    for d in GR.d:
        if GR.at(d) >= .97 and (R60.at(d) or 0) >= 1.5:
            if d - prev > 60:
                shocks.append(d)
            prev = d
    rows = []; T = [("Oil higher", O, 1), ("Oil up 10% or more", O, 10), ("Nasdaq lower", N, -1), ("Nasdaq down 5% or more", N, -5), ("Fear (VIX) higher", V, 1), ("Bitcoin lower", B, -1)]
    def move(p, d):  # from the last close before the shock to 20 trading days later
        i = p.i(d - 1); k = i + (30 if p is B else H); return None if i < 0 or d - p.d[i] > 8 or k >= len(p.v) else (p.v[k] / p.v[i] - 1) * 100
    for n, p, cut in T:
        ok = lambda r: r > 0 if cut == 1 else r < 0 if cut == -1 else r >= cut if cut > 0 else r <= cut
        r = [x for x in (move(p, d) for d in shocks) if x is not None]; every = [x for x in (move(p, d) for d in p.d[::5] if d >= GR.d[0]) if x is not None]; u = sum(map(ok, every)) / len(every); k = sum(map(ok, r)); lo, hi = wilson(k, len(r), 1.96)
        rows.append({"name": n, "seen": k, "of": len(r), "usual": round(u, 2), "differs": len(r) >= 20 and (u < lo or u > hi)})
    cases = [{"date": say(d), "peak": round(max(G.at(x) or 0 for x in range(d, d + 22))), "oil": move(O, d), "nasdaq": move(N, d), "btc": move(B, d)} for d in shocks[::-1][:12]]
    for c in cases:
        for k in ("oil", "nasdaq", "btc"):
            c[k] = None if c[k] is None else round(c[k])
    size = lambda p: [round(median(abs(x) for x in (move(p, d) for d in shocks) if x is not None), 1), round(median(abs(x) for x in (move(p, d) for d in p.d[::5] if d >= GR.d[0]) if x is not None), 1)]
    seq = {"n": len(shocks), "since": day(GR.d[0]).year, "last": say(shocks[-1]), "ago": TODAY - shocks[-1], "level": round(G.v[-1]), "line97": round(sorted(v for d, v in zip(G.d, G.v) if d > TODAY - 3652)[int(.97 * sum(d > TODAY - 3652 for d in G.d))]), "upto": say(last), "rows": rows, "cases": cases, "size": {"oil": size(O), "nasdaq": size(N)}, "line": line(G)}
    m = book("https://www.matteoiacoviello.com/gpr_files/data_gpr_export.xls"); h = [c.value for c in m.row(0)]; out = {}
    from datetime import timedelta
    for k in NATIONS:
        j = h.index("GPRC_" + k); v = [(num(date(1899, 12, 30) + timedelta(int(m.cell_value(i, 0)))), float(m.cell_value(i, j)) * 100) for i in range(1, m.nrows) if m.cell_value(i, j) != "" and isinstance(m.cell_value(i, 0), float)]
        s = S(v); r = s.rank(3652, 24).v[-1]; use = sum(x for _, x in v[-120:]) / 120; out[k] = {"value": round(v[-1][1] / use, 2), "rank": round(r, 2), "line": line(s), "month": day(v[-1][0]).strftime("%b %Y")}
    try:
        dim["straits"] = straits()
    except Exception as e:
        print("Straits", str(e)[:120], file=sys.stderr)
    text = json.dumps({"v": 1, "updated": datetime.now(timezone.utc).isoformat(timespec="minutes"), "dim": dim, "seq": seq, "nations": out}, separators=(",", ":"), ensure_ascii=False, allow_nan=False); (HERE / "tension.json").write_text(text + "\n"); print(len(text), "characters,", words[-1], len(shocks), "shocks")


if __name__ == "__main__":
    main()
