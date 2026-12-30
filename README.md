# Pine Pocket

A personal phone app that stores, edits and runs Pine v5 and v6 scripts. Scripts live in the browser on your phone. Nothing is uploaded.

## Put it on your phone
Any static https host works. With GitHub Pages: create a repository, upload the contents of this folder, then Settings > Pages > Deploy from branch > main. Open the address in Chrome, then menu > Add to Home screen.

After changing any file, raise the number at the top of `sw.js`, or phones keep the old version.

## Parts and licences
- PineTS 0.13.2 (`vendor/pinets.js`), AGPL-3.0, https://github.com/LuxAlgo/PineTS, changed here on 30 December 2026: `request.security()` carries the last closed value forward between bars, and finds bars with a binary search (search the file for "Pine Pocket"). If other people use your copy, you must offer them this app's source under the same terms.
- Lightweight Charts 5.4.0 (`vendor/charts.js`), Apache-2.0, by TradingView. Keep its logo on the chart.
- Prices: Binance public data (crypto), Hyperliquid and OKX perpetuals (stocks, indices, commodities, forex), Kraken (forex, crypto, tokenized shares), Twelve Data with your own key (real US shares and forex). See `data.js`.
- Macro data: `market-data/market.json` in the connected private repository, written by that repository's daily job. This app only reads it, with the read-only key. Nothing from it is stored here.
- Add-on: if the connected private repository has `pocket/addon.json`, its script runs in a separate worker and fills an extra tab. The app shows the table it sends and knows nothing about what it calculates.
