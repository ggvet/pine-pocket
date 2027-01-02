"""Who holds the futures: 34 markets from the weekly CFTC report, each against its own past. Writes positions.json. Runs after build.py."""
import bisect, json, math, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from statistics import median
from build import HERE, S, TODAY, binance, day, fred, get, num, quart, quart20, say, squeeze, wilson

# key, name, group, CFTC code, price: source, kind
M = [("GOLD", "Gold", "Metals", "088691", ("b", "PAXGUSDT")), ("SILVER", "Silver", "Metals", "084691", None), ("COPPER", "Copper", "Metals", "085692", ("m", "PCOPPUSDM")), ("PLAT", "Platinum", "Metals", "076651", None), ("PALL", "Palladium", "Metals", "075651", None),
     ("OIL", "US oil", "Energy", "067651", ("f", "DCOILWTICO")), ("BRENT", "Brent oil", "Energy", "06765T", ("f", "DCOILBRENTEU")), ("GAS", "Natural gas", "Energy", "023651", ("f", "DHHNGSP")),
     ("SP500", "S&P 500", "Shares", "13874A", ("f", "SP500")), ("NASDAQ", "Nasdaq 100", "Shares", "209742", ("f", "NASDAQ100")), ("RUSSELL", "Russell 2000", "Shares", "239742", None), ("NIKKEI", "Nikkei 225", "Shares", "240741", ("f", "NIKKEI225")), ("VIX", "VIX", "Shares", "1170E1", ("f", "VIXCLS")),
     ("US02Y", "US 2-year bonds", "Bonds", "042601", ("y", "DGS2", 1.9)), ("US05Y", "US 5-year bonds", "Bonds", "044601", ("y", "DGS5", 4.5)), ("US10Y", "US 10-year bonds", "Bonds", "043602", ("y", "DGS10", 8)), ("US30Y", "US 30-year bonds", "Bonds", "020601", ("y", "DGS30", 16)),
     ("EUR", "Euro", "Currencies", "099741", ("f", "DEXUSEU")), ("GBP", "British pound", "Currencies", "096742", ("f", "DEXUSUK")), ("JPY", "Japanese yen", "Currencies", "097741", ("i", "DEXJPUS")), ("CHF", "Swiss franc", "Currencies", "092741", ("i", "DEXSZUS")), ("AUD", "Australian dollar", "Currencies", "232741", ("f", "DEXUSAL")), ("CAD", "Canadian dollar", "Currencies", "090741", ("i", "DEXCAUS")), ("MXN", "Mexican peso", "Currencies", "095741", ("i", "DEXMXUS")), ("DXY", "US dollar index", "Currencies", "098662", ("f", "DTWEXBGS")),
     ("CORN", "Corn", "Farm", "002602", ("m", "PMAIZMTUSDM")), ("WHEAT", "Wheat", "Farm", "001602", ("m", "PWHEAMTUSDM")), ("SOY", "Soybeans", "Farm", "005602", ("m", "PSOYBUSDM")), ("COFFEE", "Coffee", "Farm", "083731", ("m", "PCOFFOTMUSDM")), ("SUGAR", "Sugar", "Farm", "080732", ("m", "PSUGAISAUSDM")), ("COCOA", "Cocoa", "Farm", "073732", ("m", "PCOCOUSDM")),
     ("BTC", "Bitcoin, CME", "Crypto", "133741", ("b", "BTCUSDT")), ("ETH", "Ether, CME", "Crypto", "146021", ("b", "ETHUSDT"))]
FIELDS = "open_interest_all noncomm_positions_long_all noncomm_positions_short_all comm_positions_long_all comm_positions_short_all nonrept_positions_long_all nonrept_positions_short_all traders_tot_all conc_net_le_4_tdr_long_all conc_net_le_4_tdr_short_all".split()
H = 13  # weeks


def report(code):
    q = {"$select": "report_date_as_yyyy_mm_dd," + ",".join(FIELDS), "$where": f"cftc_contract_market_code='{code}'", "$order": "report_date_as_yyyy_mm_dd", "$limit": "5000"}
    out = {}
    for r in json.loads(get("https://publicreporting.cftc.gov/resource/6dca-aqww.json?" + urllib.parse.urlencode(q))):
        v = [float(r.get(f) or 0) for f in FIELDS]
        if v[0] > 0:
            out[num(date.fromisoformat(r["report_date_as_yyyy_mm_dd"][:10]))] = v
    if len(out) < 100 or TODAY - max(out) > 25:
        raise ValueError(f"{code}: {len(out)} weeks, last {say(max(out)) if out else '-'}")
    return out


def price(p):
    if not p:
        return None
    k, c = p[0], p[1]
    if k == "b":
        return S(binance(c, num(date(2017, 8, 1))))
    r = [(d, v) for d, v in fred(c) if v > 0]
    return S([(d, 1 / v) for d, v in r]) if k == "i" else S([(d, 100 * math.exp(-p[2] * v / 100)) for d, v in r]) if k == "y" else S([(d + 30, v) for d, v in r]) if k == "m" else S(r)


def later(px, d, monthly):
    """Price change over the 13 weeks after the report is out. Monthly averages: from the first full month after it, or the start would already be in the past."""
    if monthly:
        i = bisect.bisect_left(px.d, d + 3 + 30); return (px.v[i + 3] / px.v[i] - 1) * 100 if i + 3 < len(px.d) else None
    a, b = px.at(d + 3, 45), px.at(d + 3 + 7 * H, 45)
    return (b / a - 1) * 100 if a and b and px.d[0] <= d and d + 3 + 7 * H <= TODAY else None


def place(v, i, n=156):
    """Where the value lies between the lowest and the highest of the last n weeks, 0 to 100."""
    w = v[max(0, i - n + 1):i + 1]; lo, hi = min(w), max(w)
    return 50.0 if hi == lo else (v[i] - lo) / (hi - lo) * 100


def zone(P, i):
    """Word for the week: crowded, a crowd on its way out, or neither."""
    p, top, low = P[i], max(P[max(0, i - 8):i + 1]), min(P[max(0, i - 8):i + 1])
    return ("Crowded long", 2) if p >= 85 else ("Crowded short", 2) if p <= 15 else ("Longs leaving", 3) if top >= 85 and p <= top - 25 else ("Shorts leaving", 3) if low <= 15 and p >= low + 25 else ("In the middle", 1)


def one(a):
    m, rep, px = a; key, name, group, code, src = m; D = sorted(rep); R = [rep[d] for d in D]; oi = [r[0] for r in R]
    net = lambda i, j: [(r[i] - r[j]) / r[0] * 100 for r in R]; big, hedge, small = net(1, 2), net(3, 4), net(5, 6); P = [place(big, i) for i in range(len(big))]; Z = [zone(P, i) for i in range(len(P))]; n = len(D) - 1; w, heat = Z[n]
    ch = [abs(big[i] - big[i - 4]) for i in range(4, n + 1)]; c4 = big[n] - big[n - 4]; fast = sum(x < ch[-1] for x in ch[-156:]) / min(156, len(ch)); run = n
    while run and Z[run - 1][0] == w:
        run -= 1
    x = {"key": key, "name": name, "group": group, "at": say(D[n], False), "state": w, "heat": heat, "since": say(D[run]), "weeks": n - run + 1, "place": round(P[n]), "long": round(place(big, n, 520)), "was": round(P[n - 4]), "net": [round(big[n], 1), round(hedge[n], 1), round(small[n], 1)], "before": [round(big[n - 4], 1), round(hedge[n - 4], 1), round(small[n - 4], 1)],
         "line": squeeze(P[-157:], 80), "strip": [Z[i][1] if i >= 52 else None for i in range(max(0, n - 103), n + 1)], "change": round(c4, 1), "fast": fast >= .9, "oi": round((oi[n] / oi[n - 13] - 1) * 100), "traders": round(R[n][7]), "top4": [round(R[n][8]), round(R[n][9])], "from": day(D[0]).year, "lim": []}
    lim = x["lim"]
    if n < 520:
        lim.append(["time", f"History since {day(D[0]).year}"])
    cases = []
    if px:
        now, old = px.at(TODAY, 45), px.at(TODAY - 91, 45); x["price"] = round((now / old - 1) * 100, 1); up, more = now > old, big[n] > big[n - 13]
        x["pair"] = ("Buyers behind the rise" if more else "Rising while they sell") if up else ("Falling while they buy" if more else "Sellers behind the fall"); x["pline"] = squeeze([px.at(d, 45) or px.v[0] for d in D[-157:] if px.at(d, 45)], 80)
        for i in range(156, n + 1 - H):
            r = later(px, D[i], src[0] == "m")
            if r is not None:
                cases.append((D[i], Z[i][0], r))
        every = [r for *_, r in cases]
        if len(every) >= 100:
            base = sum(r > 0 for r in every) / len(every); x["usual"] = [round(base, 3), round(median(every), 1), day(cases[0][0]).year]; x["past"] = []
            for z in ("Crowded long", "Crowded short", "Longs leaving", "Shorts leaving"):
                pick, last = [], -999
                for d, zz, r in cases:
                    if zz == z and d - last >= 7 * H:
                        pick.append(r); last = d
                if not pick:
                    continue
                k = sum(r > 0 for r in pick); lo, hi = wilson(k, len(pick), 1.96); dif = len(pick) >= 20 and (base < lo or base > hi); x["past"].append({"name": z, "n": len(pick), "up": k, "mid": round(median(pick), 1), "differs": dif})
                if z == w and len(pick) >= 4:
                    x["followed"] = [{"asset": name, "h": H, "unit": "weeks", "n": len(pick), "up": k, "usual": round(base, 3), "q": quart(pick), "qu": quart(every), "size": round(median(abs(r) for r in pick) / median(abs(r) for r in every), 2), "differs": dif, "since": day(cases[0][0]).year, "cases": [round(t, 1) for t in (pick if len(pick) <= 20 else quart20(pick))]}]
                    if len(pick) < 20:
                        lim.append(["time", f"{len(pick)} past cases"])
            if not any(p["differs"] for p in x["past"]):
                lim.append(["power", "Price afterwards: as at any time"])
        kind = src[0]
        if kind == "m":
            lim.append(["quality", "Price is a monthly average"])
        if kind == "y":
            lim.append(["quality", "Bond price estimated from the yield"])
        if key == "GOLD":
            lim.append(["quality", "Price from a gold token, since 2020"])
        if key == "VIX":
            lim.append(["quality", "Price is the index, not the future"])
        if key == "DXY":
            lim.append(["quality", "Price is the broad dollar index"])
    else:
        lim.append(["quality", "No free price history, so no past outcomes"])
    return x, cases


def pooled(C):
    """All markets together: does a crowd say anything about the next 13 weeks? Each market against its own usual share; all cases of one quarter count as one."""
    out = []
    for w in ("Crowded long", "Crowded short", "Longs leaving", "Shorts leaving"):
        g = {}; n = k = 0; e = 0.0
        for cs in C:
            if len(cs) < 100:
                continue
            base = sum(r > 0 for _, _, r in cs) / len(cs); last = -999
            for d, z, r in cs:
                if z == w and d - last >= 7 * H:
                    last = d; n += 1; k += r > 0; e += base; g.setdefault(d // 91, []).append((r > 0) - base)
        q = [sum(v) for v in g.values()]; t = sum(q) / math.sqrt(sum(v * v for v in q)) if q else 0
        out.append({"name": w, "n": n, "up": k, "usual": round(e / n, 3), "t": round(t, 1)})
    return out


def main():
    with ThreadPoolExecutor(6) as ex:
        reps = list(ex.map(lambda m: report(m[3]), M)); pxs = list(ex.map(lambda m: price(m[4]), M))
    X = [one((m, r, p)) for m, r, p in zip(M, reps, pxs)]; order = {"Crowded long": 0, "Crowded short": 0, "Longs leaving": -1, "Shorts leaving": -1}
    out = {"v": 1, "updated": datetime.now(timezone.utc).isoformat(timespec="minutes"), "at": say(max(max(r) for r in reps)), "markets": sorted((x for x, _ in X), key=lambda x: (order.get(x["state"], 1), -abs(x["place"] - 50))), "pooled": pooled([c for _, c in X]), "h": H}
    text = json.dumps(out, separators=(",", ":"), ensure_ascii=False, allow_nan=False); (HERE / "positions.json").write_text(text + "\n"); print(len(text), "characters,", len(X), "markets")


if __name__ == "__main__":
    main()
