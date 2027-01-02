"""Writes open.json, the daily series that the app can show as charts.

Only series of public bodies are passed on: US Treasury and Federal Reserve rates,
US official statistics, the ECB, the OECD (CC BY 4.0) and the CFTC. Volatility indexes, credit spreads and
exchange data belong to their makers. The daily job reads them to work out the market
state, and they stay in market.json, which is never committed.
"""
import json
from pathlib import Path

HERE = Path(__file__).parent
OPEN = """US02Y US10Y US30Y REAL10Y INFL10Y FEDRATE CURVE10Y2Y CURVE10Y3M CPIYOY CORECPI COREPCE UNRATE PAYROLLS CLAIMS
FEDASSETS NETLIQ M2YOY BANKLOANS ORDERS PERMITS STRESSEU STRESSIT STRESSDE EU10Y BTPBUND LEADUS LEADCN LEADDE LEADIT LEADJP
COTGOLD COTSILVER COTOIL COTSP500 COTNASDAQ COTBTC COTEUR COTUS10Y""".split()


def main():
    b = json.loads((HERE / "market.json").read_text())
    keep = {k: s for k, s in b["series"].items() if k in OPEN}
    if len(keep) < 10:
        raise SystemExit("Too few series")
    (HERE / "open.json").write_text(json.dumps({"v": b["v"], "updated": b["updated"], "failed": [], "series": keep}, separators=(",", ":")) + "\n")
    print(len(keep), "of", len(b["series"]), "series")


if __name__ == "__main__":
    main()
