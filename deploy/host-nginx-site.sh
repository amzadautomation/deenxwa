#!/usr/bin/env bash
# Adds the DeenX domains to the server's MAIN nginx (the one on ports 80/443)
# and gets free HTTPS certificates for them — without touching any other site.
#
#   sudo ./deploy/host-nginx-site.sh app.example.com api.example.com you@example.com [port]
#
# Safety:
#   * writes ONE new file (deenx-wa.conf) — other site files are never edited
#   * backs up /etc/nginx first (/root/nginx-before-deenx-wa-<time>.tgz)
#   * stops if either domain is already configured somewhere in nginx
#   * runs `nginx -t` first; if the test fails the new file is removed and
#     nginx is NOT reloaded, so the running sites keep working
#   * reload (not restart) → no downtime for the other sites
#   * stops if port 80 is held by something that is not nginx
#     (Traefik / Caddy / Nginx Proxy Manager …) — see the guide for that case
set -euo pipefail

APP_DOMAIN="${1:-}"; API_DOMAIN="${2:-}"; EMAIL="${3:-}"; PORT="${4:-8090}"
if [[ -z "$APP_DOMAIN" || -z "$API_DOMAIN" || "$EMAIL" != *@* ]]; then
  echo "Usage: sudo $0 app.example.com api.example.com you@example.com [port]"; exit 1
fi
[[ $EUID -eq 0 ]] || { echo "❌ Run with sudo."; exit 1; }

holder_80="$(ss -ltnpH 'sport = :80' 2>/dev/null | head -1 || true)"
if [[ -n "$holder_80" && "$holder_80" != *nginx* ]]; then
  echo "❌ Port 80 is used by another program, not the system nginx:"
  echo "   $holder_80"
  echo "   Add the DeenX domains in that program instead (guide: 'Case B')."
  exit 1
fi

if ! command -v nginx >/dev/null; then
  if [[ -n "$holder_80" ]]; then echo "❌ Something is on port 80 but nginx is not installed."; exit 1; fi
  echo "📦 No web server on port 80 — installing nginx..."
  apt-get update -qq && apt-get install -y -qq nginx
fi

for d in "$APP_DOMAIN" "$API_DOMAIN"; do
  if grep -RIl --exclude=deenx-wa.conf -E "server_name[^;]*[[:space:]]${d//./\\.}([[:space:];]|$)" /etc/nginx 2>/dev/null | grep -q .; then
    echo "❌ $d is already configured in nginx:"; grep -RIl --exclude=deenx-wa.conf -E "server_name[^;]*${d//./\\.}" /etc/nginx
    echo "   Use a different sub-domain, or remove the old entry yourself."; exit 1
  fi
done

# Unique names so nothing of an existing "deenx" website is overwritten.
if [[ -d /etc/nginx/sites-available ]]; then
  CONF=/etc/nginx/sites-available/deenx-wa.conf; LINK=/etc/nginx/sites-enabled/deenx-wa.conf
else
  CONF=/etc/nginx/conf.d/deenx-wa.conf; LINK=""
fi
MARK="managed by deploy/host-nginx-site.sh"
for f in "$CONF" "$LINK"; do
  if [[ -n "$f" && -e "$f" ]] && ! grep -q "$MARK" "$f" 2>/dev/null; then
    echo "❌ $f already exists and was not made by this script — not touching it."; exit 1
  fi
done
CERT=deenx-wa
if [[ -f "/etc/letsencrypt/renewal/$CERT.conf" ]] && ! grep -qF "$APP_DOMAIN" "/etc/letsencrypt/renewal/$CERT.conf"; then
  echo "❌ A certificate named '$CERT' already exists for other domains — not touching it."; exit 1
fi

BACKUP="/root/nginx-before-deenx-wa-$(date +%Y%m%d_%H%M%S).tgz"
tar czf "$BACKUP" -C / etc/nginx
echo "💾 Backup of the current nginx config: $BACKUP"

cat > "$CONF" <<EOF
# DeenX WA — managed by deploy/host-nginx-site.sh. Forwards to the deenx docker stack.
map \$http_upgrade \$deenx_connection_upgrade { default upgrade; "" close; }

server {
    listen 80;
    listen [::]:80;
    server_name $APP_DOMAIN $API_DOMAIN;

    client_max_body_size 110M;

    location / {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$deenx_connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        proxy_request_buffering off;
    }
}
EOF
[[ -n "$LINK" ]] && ln -sf "$CONF" "$LINK"

if ! nginx -t; then
  echo "❌ nginx config test failed — removing the DeenX file, nothing was reloaded."
  rm -f "$CONF"; [[ -n "$LINK" ]] && rm -f "$LINK"
  exit 1
fi
systemctl reload nginx
echo "✅ nginx now forwards $APP_DOMAIN and $API_DOMAIN to 127.0.0.1:$PORT"

if ! command -v certbot >/dev/null; then
  echo "📦 Installing certbot..."
  apt-get update -qq && apt-get install -y -qq certbot python3-certbot-nginx
fi
echo "🔒 Requesting HTTPS certificates (DNS for both domains must point to this server)..."
certbot --nginx --non-interactive --agree-tos --no-eff-email -m "$EMAIL" \
  --cert-name "$CERT" -d "$APP_DOMAIN" -d "$API_DOMAIN" --redirect
nginx -t && systemctl reload nginx
echo "✅ Done:  https://$APP_DOMAIN   and   https://$API_DOMAIN"
echo "   Certificates renew automatically (certbot timer)."
