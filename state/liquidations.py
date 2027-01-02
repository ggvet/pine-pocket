"""Where forced selling waits on Hyperliquid, from the public positions of its largest accounts. Writes liquidations.json. Only sums are kept, no accounts."""
import json, subprocess, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

COINS, N, SECONDS = ("BTC", "ETH", "SOL", "XRP", "HYPE", "DOGE"), 1100, 240
EDGES = [-30, -20, -15, -10, -7.5, -5, -2.5, 0, 2.5, 5, 7.5, 10, 15, 20, 30]


def ask(body, tries=5):
    for i in range(tries):
        r = subprocess.run(["curl", "-s", "--max-time", "20", "-H", "content-type: application/json", "-d", json.dumps(body), "https://api.hyperliquid.xyz/info"], capture_output=True, text=True).stdout
        try:
            return json.loads(r)
        except ValueError:
            time.sleep(4 * (i + 1))


def main():
    r = subprocess.run(["curl", "-sSf", "--retry", "3", "--max-time", "120", "https://stats-data.hyperliquid.xyz/Mainnet/leaderboard"], capture_output=True, text=True, check=True)
    L = sorted(json.loads(r.stdout)["leaderboardRows"], key=lambda x: -float(x["accountValue"]))[:N]
    meta, ctx = ask({"type": "metaAndAssetCtxs"}); C = {u["name"]: c for u, c in zip(meta["universe"], ctx)}; t0 = time.time()
    px = {c: float(C[c]["markPx"]) for c in COINS}; B = {c: [0.0] * (len(EDGES) - 1) for c in COINS}; held = dict.fromkeys(COINS, 0.0); side = {c: [0.0, 0.0, 0, 0] for c in COINS}; ok = 0

    def one(x):
        return None if time.time() - t0 > SECONDS else ask({"type": "clearinghouseState", "user": x["ethAddress"]}, 3)
    with ThreadPoolExecutor(4) as ex:
        for s in ex.map(one, L):
            if not s or "assetPositions" not in s:
                continue
            ok += 1
            for p in (q["position"] for q in s["assetPositions"]):
                c, size = p["coin"], float(p["szi"])
                if c not in px:
                    continue
                held[c] += abs(size) / 2; j = size < 0; side[c][j] += abs(size) * px[c]; side[c][2 + j] += 1
                if p["liquidationPx"]:
                    q = float(p["liquidationPx"]); d = (q / px[c] - 1) * 100
                    for i in range(len(EDGES) - 1):
                        if EDGES[i] <= d < EDGES[i + 1] and (size > 0) == (d < 0):
                            B[c][i] += abs(size) * q
    if ok < 300:
        raise SystemExit(f"only {ok} accounts answered")
    path = Path(__file__).with_name("liquidations.json"); day = int(time.time()) // 86400
    try:
        hist = [h for h in json.loads(path.read_text()).get("hist", []) if h[0] < day][-730:]
    except (OSError, ValueError):
        hist = []
    hist.append([day, *[round(side[c][0] / max(1, side[c][0] + side[c][1]), 3) for c in COINS]])  # share of the money that is long, per coin
    out = {"v": 1, "names": COINS, "hist": hist, "at": int(time.time()), "accounts": ok, "edges": EDGES, "coins": {c: {"px": px[c], "share": round(held[c] / float(C[c]["openInterest"]), 2), "side": [round(side[c][0] / 1e6, 1), round(side[c][1] / 1e6, 1), *side[c][2:]], "usd": [round(x / 1e6, 1) for x in B[c]]} for c in COINS}}
    path.write_text(json.dumps(out, separators=(",", ":")) + "\n"); print(out)


if __name__ == "__main__":
    main()
