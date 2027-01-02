# Add-ons: replace the Scan and Market tabs with your own

The app does not know what the Scan and Market tabs calculate. It starts a script in a separate worker, sends it messages, and draws the plain data that comes back. The add-on that comes with the app is `pocket/addon.js`. To use your own rules without publishing them, put your own version in a private repository and connect it under **Scripts > GitHub**. It then replaces the built-in one on your device only.

## Files

`pocket/addon.json`:

```json
{"v": 1, "title": "Scan", "tabs": [{"key": "scan", "title": "Scan"}, {"key": "market", "title": "Market"}],
 "script": "pocket/addon.js", "assets": ["state/state.json"]}
```

The script runs after `data.js`, so `Src.bars(id, timeframe, {limit})` gives candles from every price source. Assets arrive as bytes.

## Messages to the add-on

| op | Fields | Meaning |
|---|---|---|
| `start` | `assets`, `set`, `mine` | First message: files, saved settings, daily series |
| `run` | | The scanner is on screen: look for new candles |
| `panel` | `key`, `choice` | A panel was opened, or a button in it pressed |
| `chart` | `id`, `tf`, `cat`, `no`, `a` | The chart changed. `a` holds time, open, high, low, close, volume of each closed candle |
| `detail` | `id`, `tf`, `cat` | The line above the chart was tapped |
| `set` | `set` | Settings were saved. `null` means defaults |

## Messages from the add-on

| op | Fields | Meaning |
|---|---|---|
| `view` | `view` | The scanner table: `head`, `rows`, `filters`, `fields`, `panels`, `status`, `help` |
| `page` | `key`, `page` | One panel |
| `chart` | `id`, `tf`, `no`, `zones`, `marks`, `ribbon` | What to draw on the chart |
| `detail` | `id`, `tf`, `page` | The page about the open market |
| `lamps` | `items` | The lights above the chart: `key`, `name`, `state`, `heat` from 0 (calm) to 3 (extreme) |
| `flash` | `text` | A short notice |

A page has `status`, `legend`, `lims`, `hero`, `lead`, `hint`, `choice` and `sections`. A section can hold `title`, `text`, `cells`, `cards`, `rows` with `head`, `bars`, `sides`, `steps`, `flow`, `line`, `dist`, `graph`, `tiles`, `grid`, `note` and `lim`. Every text is shown as text, never as HTML, and links open only if they start with `https://`. `drawPage` in `app/panels.js` is the exact definition.
