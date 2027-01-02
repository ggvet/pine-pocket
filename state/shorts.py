"""Shares sold short, for the companies in companies.json. Writes shorts.json. Source: FINRA, twice a month, about eight trading days late."""
import csv, io, json, subprocess, sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

H = Path(__file__).parent


def main():
    want = {r[0].replace(".", "").replace("-", ""): r[0] for r in json.loads((H / "companies.json").read_text())["rows"]}; d = date.today(); text = None
    for _ in range(45):  # settlement dates: the 15th and the last day of a month, or the trading day before
        d -= timedelta(1)
        if d.weekday() < 5 and (11 <= d.day <= 15 or (d + timedelta(5)).month != d.month):
            r = subprocess.run(["curl", "-sSfL", "--max-time", "60", f"https://cdn.finra.org/equity/otcmarket/biweekly/shrt{d:%Y%m%d}.csv"], capture_output=True, text=True)
            if r.returncode == 0 and r.stdout.startswith('"accounting'):
                text = r.stdout; break
    if not text:
        sys.exit("No FINRA file in the last 45 days, the last one stays")
    out, every = {}, []
    for r in csv.DictReader(io.StringIO(text), delimiter="|"):
        try:
            n, was, vol, days = (float(r[k] or 0) for k in ("currentShortPositionQuantity", "previousShortPositionQuantity", "averageDailyVolumeQuantity", "daysToCoverQuantity"))
        except ValueError:
            continue
        if vol > 500000 and r["marketClassCode"] in ("NNM", "NYSE"):
            every.append(n / vol)
        t = want.get(r["symbolCode"].replace(".", "").replace("-", ""))
        if t and n > 0 and vol > 0:
            out[t] = [round(n / vol, 2), round((n / was - 1) * 100, 1) if was > 0 and not r["stockSplitFlag"] else None, round(n / 1e6, 1)]
    if len(out) < len(want) * .5 or len(every) < 500:
        sys.exit(f"Only {len(out)} of {len(want)} companies")
    every.sort(); rank = lambda x: round(sum(v < x for v in every) / len(every), 2)
    (H / "shorts.json").write_text(json.dumps({"v": 1, "updated": datetime.now(timezone.utc).isoformat(timespec="minutes"), "day": str(d), "usual": round(every[len(every) // 2], 2), "rows": {k: [*v, rank(v[0])] for k, v in sorted(out.items())}}, separators=(",", ":")) + "\n"); print(d, len(out), "companies, usual", every[len(every) // 2])


if __name__ == "__main__":
    main()
