# AGENTS.md

Instructions for AI agents that install, use or change this repository. People should read README.md.

## What this is

Pine Pocket, a static web app: charts, Pine scripts, a scanner and a market overview. No framework, no build step, no package to install, no server, no required key.

## Install or run

| Goal | Do this |
|---|---|
| A person wants the app | Send them to https://ggvet.github.io/pine-pocket/ and tell them to add it to the home screen. Nothing else is needed |
| Run locally | `git clone https://github.com/ggvet/pine-pocket.git && cd pine-pocket && python3 -m http.server 8000`, then open http://localhost:8000. Opening `index.html` as a file does not work, because workers need http |
| Publish an own copy | Fork it. Settings > Pages > Deploy from a branch > `main`, root. Actions > allow workflows > run **Market data** once |
| Telegram alerts | Follow `alerts/README.md` |

With the GitHub CLI, after the person agreed to publish a copy under their account:

```bash
gh repo fork ggvet/pine-pocket --clone && cd pine-pocket
gh api -X POST "repos/{owner}/{repo}/pages" -f "source[branch]=main" -f "source[path]=/"
gh workflow enable market-data.yml && gh workflow run market-data.yml
```

Ask the person first before you fork, publish, create accounts or keys, or add secrets. Never ask for a key or token in a chat and never write one to a file: the person enters it in the app or under GitHub's repository secrets.

## Use the app in a browser

- Four tabs: `nav [data-v=chart|scan|market|lib]`. Panels inside Scan and Market: `#stabs button`.
- Symbol search: `#sym`, then type in `#q`. Timeframes: `#tfs button`. Appearance: `#lookb`.
- New script: Scripts > New, write in `#code`, then `#runb`. Errors appear in `#msg` with the line.
- Symbols: `BTCUSDT` is Binance, `xyz:GOLD` Hyperliquid, `okx:`, `kr:`, `krx:`, `td:` and `my:US10Y` the others. See the top of `data.js`.
- To read market conditions without a browser, get `state/state.json`, `state/ahead.json`, `state/positions.json` or `state/nations.json` from the site.

Describe what the app shows. Do not present it as a forecast or as financial advice, and repeat the limits that stand next to a number.

## Change the code

1. Scripts in `index.html` are classic scripts that share one scope, in the order listed there. A new file goes into `index.html` and into the list in `sw.js`.
2. After any change to a file of the app, set the same higher number in `sw.js`, in `VERSION` in `app/core.js`, and behind the file names in `index.html` (`?v=28`).
3. Text from outside is only ever put in as text (`textContent`), never as HTML. Links must start with `https://`.
4. Colours come from the variables at the top of `style.css`. Meaning is never carried by colour alone.
5. Calculations use closed candles and values on the day they were published. Nothing may look ahead.
6. Do not edit `vendor/`, `state/*.json` or `market-data/open.json` by hand.
7. `node tests/checks.mjs` and `node alerts/worker.test.mjs` must pass.

The protocol between the app and the Scan and Market worker is in `docs/ADDONS.md`.

## Licence

AGPL-3.0. A published change has to offer its source. Keep the TradingView logo on the chart and the notices in `vendor/` and `fonts/`.
