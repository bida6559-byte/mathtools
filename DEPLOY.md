# Deploying GPM Dinner Tickets (Render + Firebase)

| Piece | What it is | Where it runs |
|---|---|---|
| `server/` | Express API. Handles Paystack payments, issues passes, admin, gate check-in, analytics. | Render **Web Service** `gpm-api` |
| `tixflow-ui/` | Vite + React ticket page (`/`) and admin console (`/admin`) | Render **Static Site** `gpm-tickets` |
| Firestore | All data: event, tiers, orders, passes, analytics | Firebase project `dinner-celebrations` |
| Firebase Auth | Admin sign-in (email + password) and buyer pass recovery (email link) | Firebase project `dinner-celebrations` |

`render.yaml` is a Render **Blueprint** that creates both Render services. `firestore.rules`, `firebase.json` and `.firebaserc` configure Firebase.

---

## 1. How it fits together (and why the browser can't cheat)

```
Browser ──(only Firebase Auth)──▶ Firebase Auth
   │
   └──▶ GPM API (Render) ──Admin SDK──▶ Firestore      ◀── rules: deny ALL browser access
              │
              └──▶ Paystack (initialize / verify)  ◀── signed webhook back to the API
```

- **The browser never touches Firestore.** `firestore.rules` denies every read and write. Only the API, using the service-account key, can read or change data. So the public web config (API key and similar) can't be used to read buyer details or edit orders.
- **The server sets every price.** The browser sends tier IDs and quantities only. The API prices the order from Firestore inside a transaction, which also stops two buyers taking the last seat.
- **Passes appear only after verified payment.** The API checks the Paystack webhook signature, re-verifies the transaction with Paystack, and requires the amount and currency to match the order before creating passes.
- **Passes can't be forged.** Codes are random (`#TK-7KQ2M9X`), and each QR code carries an HMAC signature that the gate scanner checks on the server.
- **Only flagged admins get in.** Admin endpoints need a Firebase ID token whose account has the custom claim `admin: true`, which you grant with a script. Any other signed-in user gets `403`.
- **Passes are emailed to the buyer.** After payment the API emails every pass (with its QR code) to the checkout address, once.
- **Pass recovery only emails the inbox owner.** "Recover Pass" takes an email address and emails the passes bought with it *to that address*. The page gives the same answer whether or not tickets exist, so it can't be used to look up who bought tickets. Each address can be mailed at most once every 2 minutes and 5 times a day.

---

## 2. Firebase setup (one time, in the Firebase Console)

Use project **dinner-celebrations**.

### 2a. Firestore
1. **Build → Firestore Database → Create database.**
2. Choose **Production mode**.
3. Choose location **`europe-west3` (Frankfurt)**, the same region as the Render API, for fast queries. **You cannot change this later.**
4. Open the **Rules** tab, replace the contents with [`firestore.rules`](firestore.rules) (deny all), and click **Publish**.
   (Or from this folder: `npx firebase-tools login`, then `npx firebase-tools deploy --only firestore:rules`.)

You don't need to create any collections. The API creates the event, tiers and settings on first boot.

### 2b. Authentication
1. **Build → Authentication → Get started.**
2. **Sign-in method → Email/Password → Enable.** Also switch on **Email link (passwordless sign-in)** in the same dialog. Save.
3. **Settings → Authorized domains:** `localhost` is there already. After deploying, add your ticket-site domain (e.g. `gpm-tickets.onrender.com`). Without it, recovery links fail with `auth/unauthorized-continue-uri`.
4. Optional: **Templates → Email address sign-in** lets you change the sender name and wording of the recovery email.

### 2c. Service account key (for the API)
1. **Project settings (gear) → Service accounts → Generate new private key.** A JSON file downloads.
2. **Treat it like a password.** Never commit it; `.gitignore` already blocks common key filenames. Store it outside the repo.
3. Convert it to one line of base64 for pasting into env settings (PowerShell):
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\path\to\key.json")) | Set-Clipboard
   ```
   That value is your `FIREBASE_SERVICE_ACCOUNT`. Pasting the raw JSON on a single line also works.

### 2d. Create your admin account
1. **Authentication → Users → Add user:** enter your email and a strong password.
2. Grant the admin flag from your computer (needs `server/.env`, see section 7):
   ```powershell
   cd server
   npm run set-admin -- you@example.com
   ```
   To remove access later, run `npm run set-admin -- you@example.com --revoke`. Repeat for each gate staff member.

---

## 3. Push the code to GitHub

From the `gpm` folder:

```bash
git init
git add .
git status            # check: no .env, no service-account JSON
git commit -m "GPM tickets: frontend + Express API on Firebase"
gh repo create gpm-tickets --private --source . --push
```

> `tixflow-ui/src/assets/` contains two WhatsApp screenshots you may not want in the repo.

---

## 4. Deploy on Render with the Blueprint

1. Render → **New → Blueprint** → connect GitHub → select the repo.
2. Fill in the prompted values:

   | Variable | Service | Value |
   |---|---|---|
   | `FIREBASE_SERVICE_ACCOUNT` | gpm-api | the base64 string from 2c |
   | `PAYSTACK_SECRET_KEY` | gpm-api | `sk_test_…` for now |
   | `FRONTEND_URL` | gpm-api | `https://gpm-tickets.onrender.com` (best guess; fix in step 5) |
   | `VITE_API_URL` | gpm-tickets | `https://gpm-api.onrender.com` (best guess; fix in step 5) |

   | `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID` | gpm-tickets | from Firebase → Project settings → Your apps → Web app (same values as `tixflow-ui/.env.local`) |

   `QR_SIGNING_SECRET` is generated for you.
3. Click **Apply** and wait for both services to go live.

## 5. Fix the URLs

Render adds a suffix if a name is taken. Check the real URLs at the top of each service page:

1. Open `https://<gpm-api URL>/healthz`. It should show `{"ok":true}`. If the API failed instead, see **Logs**; a missing variable is named there.
2. **gpm-api → Environment:** set `FRONTEND_URL` to the real ticket-site URL (no trailing slash). Paystack sends buyers back here, and it is the only origin allowed to call the API. For extra origins, comma-separate them; the first is used for the Paystack redirect.
3. **gpm-tickets → Environment:** set `VITE_API_URL` to the real API URL, then **Manual Deploy → Clear build cache & deploy**. It's baked in at build time.
4. **Firebase → Authentication → Settings → Authorized domains:** add the ticket-site domain.

## 6. Connect Paystack

**Paystack Dashboard → Settings → API Keys & Webhooks** (Test mode):
- **Test Webhook URL:** `https://<gpm-api URL>/api/paystack/webhook`
- **Callback URL:** leave blank. The API sets it on each transaction from `FRONTEND_URL`.

## 6b. Ticket emails

Buyers get their passes by email after paying, and **Recover Pass** re-sends them. Render's free plan blocks normal (SMTP) email, so the API uses an email **HTTP API**. Pick one:

| Provider | Free tier | Setup |
|---|---|---|
| **Brevo** (easiest) | 300 emails/day | Sign up at brevo.com → **Senders, Domains & Dedicated IPs → Senders → Add a sender** with the address you want to send from, and click the confirmation link they email you. Then **SMTP & API → API keys → Generate**. Set `BREVO_API_KEY` and `EMAIL_FROM` (that sender address). |
| **Resend** | 3,000 emails/month | Needs a domain you control: **Domains → Add domain** and add the DNS records it shows. Then **API Keys → Create**. Set `RESEND_API_KEY` and `EMAIL_FROM` (an address on that domain). |

Set the variables on **gpm-api** (Render → Environment) and redeploy. On boot, the logs say `No BREVO_API_KEY or RESEND_API_KEY` if email is off.

- Each order is emailed once; failures are retried up to 3 times when the buyer's page checks the order. The result is stored on the order as `passEmail` (`sent` / `failed` + `error`).
- QR codes are attached as PNGs and also shown in the email body, served from `/api/qr/…` on the API. Render provides the API's URL automatically (`RENDER_EXTERNAL_URL`); elsewhere set `PUBLIC_API_URL`.
- Buyers who paid **before** this was deployed get their email the next time their ticket page checks the order, or they can use **Recover Pass**.

## 6c. Telegram bot

Buyers can also buy tickets inside Telegram. It uses the same prices, the same Paystack checkout, and the same passes and gate scanner.

1. In Telegram, message **@BotFather** → `/newbot` → pick a name (e.g. *GPM Dinner Tickets*) and a username ending in `bot` (e.g. `gpm_dinner_bot`). Copy the **token** it gives you.
2. Optional, still in @BotFather: `/setuserpic` (upload the logo), `/setdescription` and `/setabouttext` (one line about the dinner).
3. On **gpm-api → Environment**, set `TELEGRAM_BOT_TOKEN` (the token) and `TELEGRAM_WEBHOOK_SECRET` (24+ random characters, e.g. from `node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"`). Save; Render redeploys.
4. The logs should show `[telegram] bot @your_bot ready (webhook registered)`. Open `https://t.me/your_bot` and send `/start`.

How it works:
- `/start` → pick ticket types and quantities → name → phone (one-tap **Share my number**) → email → member? → summary → **Pay** opens Paystack. After paying, Paystack sends the buyer back to the bot.
- When Paystack confirms the payment, the bot sends each pass as a QR image (the same signed code the gate scanner checks), and the email copy goes out as usual.
- `/mytickets` resends the passes bought from that chat. `/cancel` and `/help` do what they say.
- The server prices every order and only issues passes after Paystack confirms, exactly like the website. Webhook calls without the secret are rejected.
- Orders from the bot are marked `source: telegram` in Firestore.

## 7. Test end to end (test mode)

1. Buy tickets on the site and pay with Paystack's test details (<https://paystack.com/docs/payments/test-payments/>; the usual test card is `4084 0840 8408 4081`, CVV `408`, PIN `0000`, OTP `123456`).
2. You come back to "Confirming your payment", then your passes appear.
3. In **Firebase → Firestore**, you can see the order in `orders` and the passes in `passes`.
4. Open `/admin` and sign in with your Firebase admin account. Check **Buyers**, run a **QR Scan** (a second scan shows *Already checked in*), and use **Config → Save Changes**.
5. Check the checkout inbox: an email with your passes and their QR codes should arrive within a minute (check spam).
6. Click **Recover Pass** on the ticket page and enter the checkout email. The passes are emailed again; **Open my passes online** in the email loads them back onto the device.

---

## 8. Going live

1. Finish Paystack business verification, then set gpm-api `PAYSTACK_SECRET_KEY` to `sk_live_…`. Set the **Live Webhook URL** to the same `/api/paystack/webhook`.
2. Upgrade **gpm-api to Starter** (about $7/mo) for the sales period. Free instances sleep after 15 minutes and take about a minute to wake.
3. **Firebase plan:** the free Spark plan's daily Firestore quotas comfortably cover a dinner of a few hundred guests. Check **Firestore → Usage** during peak sales. Switch to Blaze (pay as you go, with a budget alert) if you get close. Also check your email provider’s daily limit (Brevo free: 300/day) against the number of buyers you expect.
4. **Never change `QR_SIGNING_SECRET`** after selling tickets, or every QR code already issued stops verifying.

---

## 9. Running locally

```powershell
# API
cd server
copy .env.example .env     # fill FIREBASE_SERVICE_ACCOUNT, PAYSTACK_SECRET_KEY (sk_test_), QR_SIGNING_SECRET
npm install
npm run dev                # http://localhost:4000/healthz

# Frontend (second terminal)
cd tixflow-ui
npm install                # .env.local already has the Firebase config + VITE_API_URL
npm run dev                # http://localhost:5173  and  /admin
```

Local runs use your **real** Firestore project. If you want separate test data, create a second Firebase project, or run the emulators: `npx firebase-tools emulators:start --only firestore,auth` (needs Java), then set `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080`, `FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099` and `FIREBASE_PROJECT_ID=dinner-celebrations` in `server/.env`.

Paystack can't reach localhost for webhooks. That's fine, because the payment is still confirmed when you return to the page.

---

## 10. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| API won't start: `Missing Firebase credentials` | `FIREBASE_SERVICE_ACCOUNT` isn't set |
| API won't start: `Unexpected token` / JSON error | The service-account value got mangled. Use the base64 form. |
| API: `PERMISSION_DENIED` / `NOT_FOUND` from Firestore | The Firestore database wasn't created yet, or the key belongs to a different project |
| "Cannot reach the server" on the site | Wrong `VITE_API_URL`, or it was set after the last build (clear cache and redeploy). A free API may also be waking up. |
| CORS error in the browser console | `FRONTEND_URL` doesn't exactly match the site origin |
| Admin: "does not have admin access" | Run `npm run set-admin -- <email>`, then sign out and back in |
| No ticket email arrives | gpm-api logs: `[email] passes for … failed` shows the provider's reason (usually an unverified `EMAIL_FROM`). The order's `passEmail.error` in Firestore has it too. Check spam. |
| "Email recovery is not available right now" | Neither `BREVO_API_KEY` nor `RESEND_API_KEY` is set on gpm-api |
| QR image missing inside the email | The QR PNGs are still attached. To show them inline outside Render, set `PUBLIC_API_URL`. |
| Paid but stuck on "Confirming" | Tap **Check again**. Look up the reference in Paystack and in `orders` in Firestore, and check gpm-api logs for `[webhook]` lines. |

---

## Appendix: data model (Firestore)

| Path | Contents |
|---|---|
| `config/event` | title, subtitle, date, venue, currency, … |
| `config/settings` | `reconciliationEnabled` (turns **Recover Pass** on or off) |
| `tiers/{id}` | name, `pricePesewas`, capacity, `sold`, `soldOut`, `reservations{orderRef: {quantity, expiresAt}}` |
| `orders/{reference}` | buyer details, items, totals in pesewas, `status` pending/paid/failed, `passRefs`, `passEmail` {status, attempts, sentAt/error} |
| `passes/{TK-XXXXXXX}` | refCode, orderReference, tier, attendee, email, phone, paymentLabel, `checkedInAt` |
| `recoveryRequests/{sha256(email)}` | when "Recover Pass" last mailed that address (rate limit) |
| `analytics/summary`, `analyticsEvents`, `analyticsVisitors` | funnel counters and recent activity |

API endpoints: `GET /api/event` · `POST /api/orders` · `GET /api/orders/:ref` · `POST /api/recover/email` · `GET /api/qr/:code.png` · `POST /api/recover/passes` (older Firebase-link recovery) · `POST /api/analytics` · `POST /api/paystack/webhook` · admin (Firebase ID token with `admin` claim): `/api/admin/me`, `dashboard`, `orders`, `event`, `tiers`, `settings`, `checkin`, `analytics`.
