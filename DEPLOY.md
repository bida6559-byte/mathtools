# Deploying GPM Dinner Tickets on Render

This repo contains two apps:

| Folder | What it is | Render service |
|---|---|---|
| `server/` | Express API. Handles Paystack payments, issues passes, recovers passes, admin, gate check-in, analytics. | **Web Service** `gpm-api` |
| `tixflow-ui/` | Vite + React ticket page (`/`) and admin console (`/admin`) | **Static Site** `gpm-tickets` |
| — | PostgreSQL database | **Postgres** `gpm-db` |

`render.yaml` at the repo root is a Render **Blueprint**. It creates all three services and wires them together.

---

## 1. How a purchase works (and why the browser can't cheat)

```
Buyer's browser            GPM API (Render)                Paystack
───────────────            ────────────────                ────────
POST /api/orders  ───────▶ looks up prices in Postgres,
{tierId: qty, buyer}       checks capacity (row lock),
                           computes fee + total,
                           saves order "pending"   ──────▶ /transaction/initialize
                  ◀─────── authorization_url        ◀──────
redirect to Paystack checkout ─────────────────────────────▶ buyer pays (MoMo / card)
                                                   ◀────── webhook charge.success
                           verifies HMAC signature,         (signed)
                           re-verifies via /transaction/verify,
                           checks amount + currency match,
                           marks order paid, creates passes
◀── Paystack redirects to /?reference=…
GET /api/orders/:ref ────▶ (verifies with Paystack again if still pending)
                  ◀─────── status + passes (signed QR payloads)
```

What the browser **cannot** do any more:

- **Set a price or total.** It only sends tier IDs and quantities. The server prices the order from the database and charges exactly that amount.
- **Create passes.** Passes are created only after Paystack confirms a payment *and* the paid amount matches the order. An underpaid transaction is marked `failed` and no passes are issued.
- **Forge a pass.** Reference codes are random (`#TK-7KQ2M9X`). Each QR code carries an HMAC signature the gate scanner checks on the server.
- **Check itself in or edit config.** Every admin endpoint needs a signed admin token, issued after a password login.
- **Oversell.** Tier rows are locked while an order is created. Unpaid orders hold their tickets for `RESERVATION_MINUTES` (30 by default).
- **Look up someone else's passes by email.** Recovery needs a 6-digit code sent to that inbox. Codes are single-use, expire after 10 minutes, and allow at most 5 attempts.

---

## 2. Before you start

You need:

1. **A GitHub account.** Render deploys from a Git repository.
2. **A Render account** at <https://render.com>. Sign up with GitHub.
3. **A Paystack business account for Ghana** that can accept GHS. Your **test secret key** (`sk_test_…`) is under *Paystack Dashboard → Settings → API Keys & Webhooks*.
4. **SMTP credentials** for pass-recovery emails, from any provider: Brevo (free tier), Resend, Mailgun, Zoho, or a Gmail App Password. Without SMTP the API still runs, but pass recovery returns "temporarily unavailable" in production.

---

## 3. Push the code to GitHub

From the `gpm` folder (it is not a git repo yet):

```bash
git init
git add .
git commit -m "GPM tickets: frontend + Express API"
gh repo create gpm-tickets --private --source . --push
```

(Without the `gh` CLI, create an empty **private** repo on github.com, then `git remote add origin <url>` and `git push -u origin main`.)

> Check `git status` before committing. `.env` files are ignored, but `tixflow-ui/src/assets/` contains two WhatsApp screenshots you may not want in the repo.

---

## 4. Create everything with the Blueprint

1. In Render: **New → Blueprint**, connect GitHub, and select the `gpm-tickets` repo.
2. Render reads `render.yaml` and shows `gpm-db`, `gpm-api` and `gpm-tickets`. It asks for the `sync: false` values:

   | Variable | Service | Value |
   |---|---|---|
   | `PAYSTACK_SECRET_KEY` | gpm-api | `sk_test_…` for now |
   | `FRONTEND_URL` | gpm-api | `https://gpm-tickets.onrender.com` (best guess; fix in step 5) |
   | `ADMIN_PASSWORD` | gpm-api | a long passphrase, **32+ characters** (the API refuses to start otherwise) |
   | `SMTP_HOST` / `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM` | gpm-api | from your email provider, e.g. `smtp-relay.brevo.com`, `MAIL_FROM="GPM Dinner <tickets@yourdomain>"` |
   | `VITE_API_URL` | gpm-tickets | `https://gpm-api.onrender.com` (best guess; fix in step 5) |

   `JWT_SECRET` and `QR_SIGNING_SECRET` are generated automatically. `DATABASE_URL` is filled in from `gpm-db`.
3. Click **Apply**. The first deploy takes a few minutes. On boot the API creates its tables and seeds the event and the three tiers (Early Bird, Regular, VIP). It seeds no buyers.

---

## 5. Fix the URLs

Render appends a suffix when a name is taken, so check the real URLs at the top of each service page:

- **gpm-api**, e.g. `https://gpm-api-x1y2.onrender.com`. Open `…/healthz`; it should show `{"ok":true}`.
- **gpm-tickets**, e.g. `https://gpm-tickets-ab12.onrender.com`.

If either differs from what you entered:

1. **gpm-api → Environment** → set `FRONTEND_URL` to the real ticket-site URL (no trailing slash). Save; it redeploys.
   - This is also where Paystack sends buyers back after paying, and the only browser origin the API accepts (CORS).
   - To allow more origins (a custom domain plus the onrender URL), comma-separate them. The **first** one is used for the Paystack redirect.
2. **gpm-tickets → Environment** → set `VITE_API_URL` to the real API URL. Then **Manual Deploy → Clear build cache & deploy**. Vite bakes this value in at build time, so a plain restart does nothing.

---

## 6. Connect Paystack

In **Paystack Dashboard → Settings → API Keys & Webhooks** (Test mode):

- **Test Webhook URL:** `https://<your-api>.onrender.com/api/paystack/webhook`
- **Test Callback URL:** leave blank. The API sets the callback on each transaction from `FRONTEND_URL`.

The webhook is not strictly required, because the ticket page also checks the order with Paystack when the buyer returns. It does cover buyers who pay and then close the tab, so set it.

---

## 7. Test end to end (test mode)

1. Open the ticket site, pick tickets, fill in details, and choose **Mobile Money** or **Card**.
2. You are sent to Paystack's checkout. Use Paystack's test details from <https://paystack.com/docs/payments/test-payments/>. For cards, the usual one is `4084 0840 8408 4081`, any future expiry, CVV `408`, PIN `0000`, OTP `123456`.
3. Paystack redirects back to the site. The "Confirming your payment" screen switches to your passes within a few seconds.
4. Open `https://<ticket-site>/admin` and sign in with `ADMIN_PASSWORD`:
   - **Buyers / Overview** list the new passes, with the payment method Paystack reported.
   - **QR Scan:** scan the pass from another phone, or type its code. A second scan shows *Already checked in*.
   - **Config:** change a price and click **Save Changes**. Reload the ticket page to see the new price; the next order is charged at it.
5. Check the logs (**gpm-api → Logs**). Each webhook logs `[webhook] charge.success GPM-… → order paid`.

Things worth trying deliberately:
- Ask for more tickets than are left. You get "Only N … ticket(s) left".
- Edit the request in DevTools to change prices. The amount on Paystack's page does not change.
- Paste a made-up `{"ref":"#TK-AAAAAAA","sig":"x"}` into the scanner. It is rejected.

---

## 8. Going live

1. In Paystack, complete business verification and switch to **Live**.
2. **gpm-api → Environment:** set `PAYSTACK_SECRET_KEY` to `sk_live_…`.
3. In Paystack **Live** settings, set the **Live Webhook URL** to the same `/api/paystack/webhook` URL.
4. **Upgrade plans for the event window:**
   - `gpm-api` → **Starter** (about $7/mo). Free instances sleep after 15 minutes idle and take about a minute to wake. The first buyer or webhook after a quiet spell will be slow, and Paystack retries webhooks that time out.
   - `gpm-db` → **Basic-256mb** (about $6/mo). Free Postgres databases are **deleted 30 days after creation**, and they have no backups.
   - To change plans, edit `plan:` in `render.yaml` and push, or use each service's **Settings → Instance Type**.
5. Optional: add a custom domain (e.g. `tickets.yourdomain.com`) under **gpm-tickets → Settings → Custom Domains**. Then add it to `FRONTEND_URL` as the **first** entry.

> Do not change `QR_SIGNING_SECRET` after selling tickets. Every QR code already issued would fail the signature check. Typed reference codes would still work.

---

## 9. Deploying changes

Push to the branch Render tracks (default `main`) and both services redeploy automatically. Schema changes go in `server/src/schema.sql`. It runs on every boot and must stay idempotent (`CREATE … IF NOT EXISTS`, `ALTER TABLE … ADD COLUMN IF NOT EXISTS`).

---

## 10. Running locally

```bash
# API
cd server
cp .env.example .env      # fill DATABASE_URL (any Postgres 14+), PAYSTACK_SECRET_KEY=sk_test_…, secrets
npm install
npm run dev               # http://localhost:4000

# Frontend (second terminal)
cd tixflow-ui
cp .env.example .env.local   # VITE_API_URL=http://localhost:4000
npm install
npm run dev               # http://localhost:5173  and  /admin
```

For local webhooks, expose the API with a tunnel (e.g. `cloudflared tunnel --url http://localhost:4000`) and set that URL as Paystack's test webhook. Otherwise payments still confirm when you come back to the page. Without SMTP locally, recovery codes are printed in the API console.

---

## 11. Troubleshooting

| Symptom | Likely cause |
|---|---|
| Ticket page says "Cannot reach the server" | `VITE_API_URL` is wrong, or wasn't set before the last build (rebuild with cleared cache). It can also be a free API instance waking up; wait about a minute. |
| Browser console shows a CORS error | `FRONTEND_URL` on the API doesn't exactly match the site's origin (scheme + host, no trailing slash). |
| API fails to start: "Missing required environment variable" | Set that variable in gpm-api → Environment. |
| API fails to start: "must be at least 32 characters" | `ADMIN_PASSWORD` (or a secret) is too short. |
| Paid but stuck on "Confirming your payment" | Tap **Check again**. If it stays pending, look up the reference in Paystack → Transactions and in gpm-api logs. Admins can list orders with `GET /api/admin/orders?status=pending` (Bearer token). |
| Webhook shows 401 in Paystack's logs | The webhook was sent with a different key than `PAYSTACK_SECRET_KEY`, e.g. a live event hitting a test key. |
| Pass recovery: "temporarily unavailable" | SMTP variables aren't set on gpm-api. |

---

## Appendix: API reference

Public (CORS-restricted to `FRONTEND_URL`):

| Method | Path | Purpose |
|---|---|---|
| GET | `/healthz` | Liveness and database check |
| GET | `/api/event` | Event details, tiers with live availability, fee rate, recovery flag |
| POST | `/api/orders` | `{items:{tierId:qty}, buyer:{fullName,phone,email,membership}, paymentMethod:'momo'\|'card'}` → `{reference, authorizationUrl, total}` |
| GET | `/api/orders/:reference` | Order status. Verifies with Paystack if pending; includes passes once paid |
| POST | `/api/recover/request` | `{email}` → emails a 6-digit code if that email has paid orders |
| POST | `/api/recover/verify` | `{email, code}` → `{passes}` |
| POST | `/api/analytics` | `{type:'visit', step}` or `{type:'click', label}` (allow-listed labels) |
| POST | `/api/paystack/webhook` | Paystack only (HMAC-SHA512 signature required) |

Admin (send `Authorization: Bearer <token>` from `POST /api/admin/login {password}`; tokens last 12 h):

`GET /api/admin/dashboard` · `GET /api/admin/orders?status=` · `PUT /api/admin/event` · `POST /api/admin/tiers` · `PUT /api/admin/tiers/:id` · `PUT /api/admin/settings` · `POST /api/admin/checkin {code}` · `GET|DELETE /api/admin/analytics`
