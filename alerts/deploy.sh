#!/bin/bash
# Used by .github/workflows/alerts.yml. Nothing here prints a key.
set -euo pipefail
CLOUDFLARE_API_TOKEN=$(printf %s "${CLOUDFLARE_API_TOKEN:-}" | tr -d '[:space:]'); TELEGRAM_TOKEN=$(printf %s "${TELEGRAM_TOKEN:-}" | tr -d '[:space:]')
miss=''; for n in CLOUDFLARE_API_TOKEN TELEGRAM_TOKEN; do [ -n "${!n}" ] || miss="$miss $n"; done
if [ -n "$miss" ]; then
  if [ "${GITHUB_EVENT_NAME:-}" = workflow_dispatch ]; then echo "::error::Missing in the repository's secrets:$miss"; exit 1; fi
  echo "::notice::Not sent yet. Missing in the repository's secrets:$miss"; exit 0
fi
echo "::add-mask::$CLOUDFLARE_API_TOKEN"; echo "::add-mask::$TELEGRAM_TOKEN"
if [[ ! "$TELEGRAM_TOKEN" =~ ^[0-9]+:[A-Za-z0-9_-]{30,}$ ]]; then echo "::error::TELEGRAM_TOKEN does not look like a bot token (numbers, a colon, then letters)"; exit 1; fi
tg() { curl -s --max-time 20 -K - <<< "url = \"https://api.telegram.org/bot$TELEGRAM_TOKEN/$1\""; }
if ! tg getMe | grep -q '"ok":true'; then echo "::error::Telegram refuses this bot token. Copy it again from BotFather"; exit 1; fi
if tg getWebhookInfo | grep -q '"url":"http'; then echo "::error::This bot already sends its messages to another program. Use a new bot"; exit 1; fi
export CLOUDFLARE_API_TOKEN; f=$(mktemp); trap 'rm -f "$f"' EXIT; printf '{"TELEGRAM_TOKEN":"%s"}' "$TELEGRAM_TOKEN" > "$f"; 
npx --yes wrangler@4.177.0 deploy --secrets-file "$f" ${EXTRA:-}
echo "::notice::Running on Cloudflare. Now write /start to the bot"
