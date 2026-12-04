# ATHR · أثر — Fashion & lifestyle commerce platform

Node.js (Express 5) + PostgreSQL. Arabic/English (RTL/LTR), SAR + display currencies, VAT 15% inclusive.

## Deploy on Render (≈5 minutes)
1. Push this folder to a new GitHub repository.
2. Render → **New → Blueprint** → pick the repo. `render.yaml` creates the web service **and** the Postgres database.
3. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` when prompted. Open `/admin`.

## Run locally
```
npm ci
cp .env.example .env   # set DATABASE_URL
npm start              # http://localhost:3000 — the catalogue seeds itself on first run
```

## Integrations (switch on by adding env vars — nothing is simulated)
| Feature | Variables |
|---|---|
| Moyasar (mada, Visa/MC, Apple Pay, STC Pay) | `MOYASAR_PUBLISHABLE_KEY`, `MOYASAR_SECRET_KEY`, optional `MOYASAR_WEBHOOK_SECRET` (webhook URL: `/api/pay/moyasar/webhook`) |
| Tap Payments | `TAP_SECRET_KEY` |
| HyperPay | adapter prepared; needs merchant onboarding |
| Transactional email (Resend) | `RESEND_API_KEY`, `EMAIL_FROM` |
| GA4 / Meta Pixel | `GA4_ID`, `META_PIXEL_ID` |
| Abandoned-cart automation | Cron: `POST /api/cron/abandoned` with `Authorization: Bearer $CRON_SECRET` |

Cash on delivery and bank transfer work without any third party (configure IBAN in Admin → Settings).
