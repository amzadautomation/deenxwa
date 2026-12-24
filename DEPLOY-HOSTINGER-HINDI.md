# DeenX — Hostinger KVM 2 par LIVE karna (jahan pehle se doosre projects chal rahe hain)

DeenX Docker me chalta hai: **PostgreSQL + Redis + FastAPI backend + Celery worker + Celery beat + Next.js frontend + andar ka Nginx**.

**Aapke purane projects pe koi asar nahi padega, kyunki:**

| Kya | Kaise |
|---|---|
| Ports | DeenX sirf `127.0.0.1:8090` pe sunta hai (bahar se direct nahi khulta). Port 80/443 aapke purane web server ke paas hi rehte hain. |
| Containers / network / data | Sab ka naam `deenx_…` hai, apna alag network aur volumes. Kisi doosre container ko nahi chhoota. |
| RAM / CPU | Har container pe limit hai: DeenX zyada se zyada ~4 GB RAM le sakta hai, 8 GB me se. |
| Disk | Logs khud rotate hote hain (har service max ~30 MB). |
| Web server | Purani site files edit nahi hoti — sirf ek nayi `deenx-wa.conf` banti hai (pehle /etc/nginx ka backup). `nginx -t` fail ho to wo file hat jaati hai aur reload nahi hota. |
| Build | Images ek-ek karke, kam priority pe banti hain, taaki build ke time bhi baaki sites tez chalein. |

> ⚠️ Is guide me **`ufw enable`, `apt upgrade`, Docker re-install ya `docker system prune` nahi hai** — ye commands purane projects ko band/restart kar sakti hain. Inhe mat chalana.

Domains (example — apne daal lo):

| Kya | URL |
|---|---|
| App (customers) | `https://app.deenxconsultancy.com` |
| API + WhatsApp webhook | `https://api.deenxconsultancy.com` |

---

## STEP 1 — Code GitHub par daalo (apne computer par)

```powershell
cd "C:\Users\MCC COMPUTERS\Desktop\DeenX-ai"
git add -A
git commit -m "Inbox, campaigns, isolated VPS deploy"
git push origin main
```
Repo **private** rakho. `.env`, `.env.production` git me nahi jaate (ignore hain).

---

## STEP 2 — DNS: dono sub-domain VPS par point karo

hPanel → **Domains → aapka domain → DNS records**:

| Type | Name | Points to | TTL |
|---|---|---|---|
| A | `app` | `VPS_IP` | 300 |
| A | `api` | `VPS_IP` | 300 |

Cloudflare use karte ho to pehle **DNS only (grey cloud)** rakho jab tak SSL na ban jaaye. Check:
```bash
nslookup app.deenxconsultancy.com
nslookup api.deenxconsultancy.com
```

---

## STEP 3 — Server par pehle dekho kya chal raha hai (kuch badlega nahi)

```bash
ssh root@VPS_IP
```
```bash
docker --version && docker compose version     # Docker hai ya nahi
sudo ss -ltnp | grep -E ':(80|443|8090) '       # 80/443 kis ke paas hai, 8090 free hai?
docker ps --format 'table {{.Names}}\t{{.Ports}}'
free -h && df -h /
```

Isse pata chalega aapka case:

| `ss` me port 80 pe kya dikha | Aapka case |
|---|---|
| `nginx` (system nginx) | **Case A** — sabse common |
| `docker-proxy` / `traefik` / `caddy` / Nginx Proxy Manager | **Case B** |
| Kuch nahi | **Case C** |

- **Docker nahi hai** to hi install karo: `curl -fsSL https://get.docker.com | sh`. Docker pehle se hai to **dobara install mat karo** (Docker restart hone se saare purane containers restart ho jaate hain).
- **8090 busy hai** to Step 5 me `DEENX_HTTP_PORT` koi aur free port rakho (jaise `8095`).
- **Swap nahi hai** (`free -h` me Swap 0) to ye bana lo, frontend build me kaam aata hai aur kuch nahi todta:
  ```bash
  sudo fallocate -l 4G /swapfile-deenx && sudo chmod 600 /swapfile-deenx && sudo mkswap /swapfile-deenx && sudo swapon /swapfile-deenx
  echo '/swapfile-deenx none swap sw 0 0' | sudo tee -a /etc/fstab
  ```

---

## STEP 4 — Code server par laao

Private repo ke liye GitHub **Fine-grained token** (Settings → Developer settings → is repo ka "Contents: Read").

```bash
sudo mkdir -p /opt/deenx && sudo chown $USER /opt/deenx
git clone https://github.com/YOUR_USERNAME/YOUR_REPO.git /opt/deenx
cd /opt/deenx
chmod +x deploy.sh deploy/host-nginx-site.sh
```

---

## STEP 5 — `.env.production` banao

```bash
cp .env.production.example .env.production
nano .env.production
```

Har `CHANGE_ME` bharo:
```bash
openssl rand -hex 64     # JWT_SECRET_KEY ke liye, phir dobara JWT_REFRESH_SECRET_KEY ke liye
openssl rand -hex 24     # POSTGRES_PASSWORD (sirf letters/digits)
```
- `POSTGRES_PASSWORD` wali value **DATABASE_URL** aur **DATABASE_URL_SYNC** dono me bhi wahi daalo.
- **FIELD_ENCRYPTION_KEY**: naya install → ye chalao aur output daalo:
  ```bash
  docker run --rm python:3.15-slim sh -c "pip -q install cryptography && python -c 'from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())'"
  ```
  (Neon wala purana data use karna hai to **purani key hi** daalo.)
- **Domains**: `FRONTEND_URL=https://app.<domain>` (end me `/` nahi), `NEXT_PUBLIC_API_URL=https://api.<domain>`, `NEXT_PUBLIC_WS_URL=wss://api.<domain>`.
- **Port**: `DEENX_HTTP_PORT=8090` (Step 3 me busy tha to doosra). `DEENX_BIND=127.0.0.1` (Case B me neeche dekho).
- **META_VERIFY_TOKEN**: wahi value jo Meta webhook me daaloge (Step 8).
- Meta, OpenAI, SMTP (`smtp.hostinger.com`, port `587`) keys bharo.

**Database:** default = VPS ka apna Postgres container (sabse **fast** — Neon jaisi internet delay nahi). Neon hi rakhna ho to file me "Option B" wali URLs daalo.

Save: `Ctrl+O`, `Enter`, `Ctrl+X`.

---

## STEP 6 — DeenX start karo

```bash
cd /opt/deenx
./deploy.sh --no-pull
```
Pehli baar 5–15 minute. Script khud: env check → port check → build (ek-ek karke, low priority) → start → migrations → health check.
End me `✅ Backend healthy` aur `✅ Frontend answering on 127.0.0.1:8090` aana chahiye.

Abhi tak bahar se kuch nahi khula — ab domain jodna hai.

---

## STEP 7 — Domain + HTTPS jodo

### Case A — system nginx (ya Case C — port 80 khali)
```bash
cd /opt/deenx
sudo bash deploy/host-nginx-site.sh app.deenxconsultancy.com api.deenxconsultancy.com aapka-email@gmail.com 8090
```
Ye script:
1. check karta hai ki port 80 pe system nginx hi hai (warna ruk jaata hai),
2. check karta hai ki ye domains kisi aur site me pehle se nahi hain,
3. **sirf nayi file** `deenx-wa.conf` banata hai, `nginx -t` chalata hai — fail ho to file hata deta hai,
4. `reload` karta hai (restart nahi — purani sites ek second bhi band nahi hoti),
5. Let's Encrypt se SSL leta hai, sirf in 2 domains ke liye. Auto-renew bhi chalu.

Case C me (port 80 khali) script nginx khud install kar deta hai.

### Case B — Nginx Proxy Manager / Traefik / Caddy (Docker me)
1. `.env.production` me `DEENX_BIND=172.17.0.1` karo, phir `./deploy.sh --no-pull`.
2. Apne proxy me **2 naye proxy hosts** banao — dono ka target **`http://172.17.0.1:8090`**:
   - `app.<domain>` → `172.17.0.1:8090`
   - `api.<domain>` → `172.17.0.1:8090` (**WebSockets ON**)
3. Dono pe SSL (Let's Encrypt) ON + Force SSL.

> `172.17.0.1` pe bhi port sirf server ke andar ke containers ko milta hai, internet pe nahi.

### Check
```bash
curl https://api.deenxconsultancy.com/api/v1/ping      # {"pong":true}
```
Browser: `https://app.deenxconsultancy.com` khulna chahiye. Login account Step 9 me banega.

---

## STEP 8 — WhatsApp (Meta) webhook

Meta Developer Dashboard → App → **WhatsApp → Configuration → Webhook**:

| Field | Value |
|---|---|
| Callback URL | `https://api.deenxconsultancy.com/api/v1/webhooks/whatsapp` |
| Verify token | wahi jo `.env.production` me `META_VERIFY_TOKEN` |

**Verify and save** → **messages** field **Subscribe**.
Phir DeenX → **Settings → WhatsApp → Manual Setup** me Phone Number ID, WABA ID aur System User token daal ke **Manually Connect**. DeenX details Meta se verify karega aur webhook khud subscribe kar dega.

---

## STEP 9 — Pehla Superadmin banao

Website par self-signup band hai (`/signup` → `/demo`); customers ke account Superadmin banata hai.
Pehla Superadmin server se banao (password type karte waqt dikhega nahi; password me `"` ya `\` mat rakho):
```bash
cd /opt/deenx
read -p "Email: " EMAIL; read -s -p "Password (8+ characters): " PASS; echo
curl -s -X POST http://127.0.0.1:8090/api/v1/auth/signup \
  -H "Host: api.deenxconsultancy.com" -H "Content-Type: application/json" \
  -d "{\"full_name\":\"Super Admin\",\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"business_name\":\"DeenX\"}" | head -c 120; echo
docker compose --env-file .env.production exec -T postgres psql -U deenx -d deenx \
  -c "UPDATE users SET is_superuser = true, email_verified_at = now() WHERE email = lower('$EMAIL');"
unset PASS
```
`UPDATE 1` aaye to ho gaya. Login: `https://app.deenxconsultancy.com/superadmin/login`.
Customers: Superadmin → Users → Add User.

---

## Roz-marra ke kaam (sab sirf DeenX pe asar karte hain)

```bash
cd /opt/deenx
./deploy.sh                                                        # naya code live (git pull + build + restart)
docker compose --env-file .env.production ps                       # status
docker compose --env-file .env.production logs -f --tail=100 backend
docker compose --env-file .env.production logs -f --tail=100 celery_worker
docker compose --env-file .env.production restart backend
docker stats --no-stream $(docker ps -q --filter name=deenx_)      # DeenX kitni RAM/CPU le raha hai
```
> `docker compose down -v` **kabhi mat chalana** — `-v` database delete kar deta hai.

**Roz raat 2 baje database backup (14 din rakhe):**
```bash
mkdir -p /opt/backups/deenx
crontab -e
```
```
0 2 * * * cd /opt/deenx && docker compose --env-file .env.production exec -T postgres pg_dump -U deenx deenx | gzip > /opt/backups/deenx/deenx_$(date +\%F).sql.gz && find /opt/backups/deenx -name '*.sql.gz' -mtime +14 -delete
```

---

## Problem aaye to

| Problem | Hal |
|---|---|
| `deploy.sh`: "Port 8090 is already used" | `.env.production` me `DEENX_HTTP_PORT=8095` (koi free port), phir Step 7 ki command me bhi wahi port. |
| `host-nginx-site.sh`: "Port 80 is used by another program" | Aap Case B me ho — upar Case B follow karo. |
| `host-nginx-site.sh`: "already configured" | Wo sub-domain pehle se kisi site me hai — doosra sub-domain lo. |
| certbot fail | DNS abhi VPS IP par nahi aaya (Step 2), ya Cloudflare orange cloud on hai. |
| `502 Bad Gateway` | `logs backend` dekho — aksar galat DATABASE_URL / missing key. |
| Login par CORS error | `FRONTEND_URL` exactly `https://app.<domain>` (end me `/` nahi), phir `./deploy.sh --no-pull`. |
| Frontend purana API URL dikha raha | `NEXT_PUBLIC_*` build time pe lagte hain → `./deploy.sh --no-pull`. |
| Inbox me live update nahi aa rahe | Proxy me WebSocket ON hona chahiye (Case B), Case A me script khud karta hai. |
| WhatsApp message "code 200 / API access blocked" | Meta app/token ki problem hai — Settings → WhatsApp → Manual Setup ka error padho. |
| Build "killed" / out of memory | Step 3 ka swap banao. |
