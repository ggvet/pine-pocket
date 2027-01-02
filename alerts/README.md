# Alerts on Telegram (optional)

A small program for Cloudflare's free plan. It runs once a minute, also while the app is closed, and writes to one Telegram chat.

| Alert | Rule |
|---|---|
| News | Marked 9 or more out of 10 by the wire, marked "breaking" by an outlet, or carried by 4 outlets within 3 hours. At most 4 stories an hour. |
| Price moves | 14 markets: 1 usual day within 15 minutes, 1.5 within an hour, 4 within 24 hours. |
| Reminders | 30 minutes before the releases in `state/ahead.json`. |
| Changes | A market condition enters or leaves an unusual state. |
| Morning note | 08:00 Rome time. To change it, search for `Europe/Rome` in `worker.js`. |

The thresholds decide how often the phone rings. They are not tested for prediction.

## Set up

1. In Telegram, write to **@BotFather**, send `/newbot`, and copy the token. Use a bot that no other program reads.
2. On Cloudflare, open **My Profile > API Tokens > Create Token** and use the template **Edit Cloudflare Workers**.
3. In your copy of this repository, open **Settings > Secrets and variables > Actions** and add two secrets: `CLOUDFLARE_API_TOKEN` and `TELEGRAM_TOKEN`. Never write them in a file.
4. Open **Actions > Alerts > Run workflow**.
5. When the run is green, send `/start` to your bot at once. The first chat to do so owns it.

Commands: `/now`, `/next`, `/settings`, `/mute 3`, `/unmute`, `/stop`.

Checks: `node alerts/worker.test.mjs`. Add `live` to use the real sources.
