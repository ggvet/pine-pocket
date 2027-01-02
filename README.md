# Pine Pocket

A free charting app for phone and computer. It runs Pine scripts, scans markets, and shows the state of the economy, traders' positions, nations and news on one dark, quiet panel. There is no account, no server and no tracking. It is a web page that you can install.

**Open it: https://ggvet.github.io/pine-pocket/**

| Phone | Market | Computer |
|---|---|---|
| ![Chart with heat behind the candles](docs/chart.png) | ![State of the market](docs/market.png) | ![Chart with the market panel beside it](docs/computer.png) |

## What it does

- **Chart.** Crypto, shares, indexes, raw materials and currencies, live. Drawing tools, saved layouts, strategy results. The heat behind the candles shows how large each move was against the 100 candles before it.
- **Scripts.** An unlimited library of Pine v5 and v6 scripts with an editor and a history. They stay on your device.
- **Scan.** RSI, average crossings and volume on many markets and timeframes at once. A map of all markets, a comparison, and a ranking of 100 coins.
- **Market.** 13 conditions from rates to crypto leverage, each compared with its own history. Live headlines, calendar, 16 nations, positions in 33 futures markets, and sequences of events with their past cases.
- **Alerts.** Optional messages on Telegram while the app is closed: see [alerts/README.md](alerts/README.md).

It describes what markets are doing. It does not predict them, and nothing in it is financial advice. Next to each number the app says how long its history is, how good the data is, and whether it has ever said anything about what comes next.

## Install it on your device

You do not need a copy of this repository for this.

1. Open https://ggvet.github.io/pine-pocket/
2. **Android, Chrome:** menu ⋮, then *Add to Home screen*. **iPhone, Safari:** Share, then *Add to Home Screen*. **Computer, Chrome or Edge:** the install icon in the address bar.

Your scripts, drawings and layouts are stored in that browser only. Clearing its data deletes them, so use **Scripts > Back up** from time to time.

## Run your own copy

1. Press **Fork** on GitHub.
2. In your copy: **Settings > Pages > Deploy from a branch > main > / (root) > Save**. After a minute or two it is at `https://YOUR-NAME.github.io/pine-pocket/`.
3. Open **Actions** and press the button that allows workflows. GitHub switches them off in new copies.
4. Open **Actions > Market data > Run workflow**. The first run reads years of history and takes about a quarter of an hour. After that it runs by itself every day. GitHub may pause it if the repository sees no activity for 60 days: run it once by hand to start it again.

No keys are needed. To try it on your computer:

```bash
git clone https://github.com/ggvet/pine-pocket.git
cd pine-pocket
python3 -m http.server 8000     # then open http://localhost:8000
node tests/checks.mjs           # the tests, Node 20 or newer
```

There is nothing to build and nothing to install.

## Optional connections

| What | Why | Where |
|---|---|---|
| A private GitHub repository | Your own scripts and your own scanner rules, kept private | **Scripts > GitHub**, with a read-only key that stays in your browser |
| Twelve Data key | Exchange prices of US shares | Symbol search |
| Telegram and Cloudflare | Alerts while the app is closed | [alerts/README.md](alerts/README.md) |

## How it is built

Plain HTML, CSS and JavaScript, without a framework or a build step.

| Path | Content |
|---|---|
| `index.html`, `style.css`, `app/` | The app. Each file in `app/` begins with what it does |
| `data.js` | Price sources |
| `worker.js`, `render.js`, `draw.js` | Running scripts, drawing their output and the heat, drawing tools |
| `pocket/` | Scan and Market, in their own worker: [docs/ADDONS.md](docs/ADDONS.md) |
| `market-data/`, `state/` | Python jobs that build the daily files. Standard library only, plus `xlrd` for one source |
| `alerts/` | The Telegram program |
| `tests/` | Checks with damaged and hostile data, without network |

After changing a file of the app, raise the version number in three places: `sw.js`, `VERSION` in `app/core.js`, and behind the file names in `index.html`. Otherwise devices keep the old version. The tests tell you if one is missing. Instructions for coding agents are in [AGENTS.md](AGENTS.md).

## Privacy and safety

- Your device talks directly to the price and news sources. They see your internet address, as on any website.
- Scripts run in a separate worker and are stopped after 30 seconds.
- Keys are stored in your browser, are not part of backups, and are sent only to the service they belong to.

## Limits

- Prices come from public sources without a guarantee. Shares, indexes and raw materials are perpetual futures on Hyperliquid and OKX, or tokenized shares on Kraken, unless you add a Twelve Data key. They can differ from the exchange, above all at night and at weekends.
- Not every Pine function is supported: see [PineTS](https://github.com/LuxAlgo/PineTS).
- Some sources are blocked in some countries. The part that needs them then stays empty.

## Licence

[AGPL-3.0](LICENSE), because the Pine engine inside has that licence. If you publish a changed version, you have to offer its source too.

| Part | Licence |
|---|---|
| PineTS 0.13.2, `vendor/pinets.js`, changed on 30 December 2026: search the file for "Pine Pocket" | AGPL-3.0, LuxAlgo |
| Lightweight Charts 5.4.0, `vendor/charts.js`. Its logo has to stay on the chart | Apache-2.0, TradingView |
| Archivo, `fonts/` | SIL Open Font License 1.1 |
| Parts of the calendar, feeds and market hours, after Terminal Zero by RitOnchain. Grouping of news, after World Monitor by Elie Habib | MIT |

The data belongs to its sources, which are listed in the app under **Market > Data**. Check their terms before you use it commercially. Pine Script and TradingView are trademarks of TradingView, Inc. This project is not connected with them.
