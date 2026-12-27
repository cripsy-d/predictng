# PredictNG

A naira-denominated True/False prediction platform built with React, Vite, Express and PostgreSQL.

## Run locally

Use Node.js 22 or newer.

1. Copy .env.example to .env and adjust the local settings.
2. Run npm install.
3. Run npm run dev:local.
4. Open the APP_ORIGIN address in .env. The public welcome page is at /. Sign up at /signup.html or log in at /login.html. The member dashboard is at /dashboard.html.

The local launcher starts PGlite when the configured loopback PostgreSQL port is available, applies migrations and starts the API and Vite. Existing PostgreSQL installations can be used through DATABASE_URL. PGlite data defaults to .local-pgdata-dev.

## Public pages and accounts

The welcome page links to the guide, market rules, terms and conditions, privacy notice, responsible play guidance and help desk. Registration records acceptance of the current terms version. Existing members must accept updated terms before placing predictions or posting to the community.

Support requests are stored in the database and can be reviewed and closed in the administrator support inbox. Configure the administrator email allowlist and key as described below. Run migrations when upgrading an existing database.

Before a public production launch, supply the operator's contact details and retention periods and have the policies reviewed for the intended jurisdiction.

## Prediction flow

Members sign in with email and password and switch between Demo and Real money in the dashboard. New demo wallets receive ₦10,000 in non-cash credit once. Each prediction costs exactly ₦1,000 from the selected wallet. Members may choose True or False once per market per mode. Balances, ledgers, predictions and payout pools are separate.

Markets close at their configured time. An administrator resolves a closed market as True, False or Void using the published criteria. The implementation assumes a proportional pool payout with no fee. Because stakes are equal, winners share the pool equally. Any remainder in kobo goes to the final winner in deterministic address order. Void markets and markets with no winning predictions refund all stakes.

## Market administration

Set PREDICTION_ADMIN_EMAILS to a comma-separated list of administrator emails and PREDICTION_ADMIN_KEY to a randomly generated secret of at least 32 characters. An administrator signs in with an allowed email and enters the key in Market management on the Prediction markets page. The key is sent with protected administration requests and is held in component memory. Serve production traffic over HTTPS.

Example markets are installed by migration 006. They are illustrative and should be reviewed before use.

## Money and production readiness

Real money is disabled by default. The integration uses Paystack hosted checkout. A member registers a real account, then an administrator independently verifies identity, age and eligibility outside the application and records the decision under Market management. Approval is not an automated identity check. Approved members can initiate a deposit from the real wallet. The server verifies the payment reference, amount, currency and email before crediting it once. Configure the Paystack webhook URL as /api/payments/paystack/webhook on the public HTTPS origin. Callback verification and signed webhooks share the same credit path.

Before enabling real money, obtain applicable licensing and written Paystack betting approval, establish identity and location checks, responsible-play and fraud controls, financial reconciliation, chargeback handling, secure withdrawals and operational procedures. This code does not implement withdrawals, automated KYC, chargeback handling or geofencing. Do not accept live funds until these are in place and independently reviewed. Existing example markets are demo-only. Administrators must explicitly enable real entries when creating a reviewed market.

For sandbox testing, set REAL_MONEY_ENABLED=true, PAYSTACK_BETTING_APPROVED=true and PAYSTACK_SECRET_KEY to a Paystack test secret in a private environment. Production requires a live secret and the same explicit flags. Never commit secrets. Turning off real money blocks new real bets and deposits. Keep the payment secret available to reconcile already initiated deposits. Run migrations before starting the updated server.

Paystack documents its [betting approval requirements](https://support.paystack.com/en/articles/2127042) and [payment verification](https://paystack.com/docs/payments/verify-payments/).

## Deployment

Run npm run db:migrate before starting the API against an existing database. Build with npm run build and start with npm start. Configure APP_ORIGIN to the exact public HTTPS origin, COOKIE_SECURE=true, a trusted PostgreSQL connection, and the deployment's proxy settings. Keep secrets in your deployment secret manager.

Password recovery requires PASSWORD_RESET_SECRET, RESEND_API_KEY and a verified EMAIL_FROM sender. EMAIL_REPLY_TO is optional.

## Commands

    npm run dev:local
    npm run build
    npm run db:migrate
    npm test
    npm start

Older community and account data are retained by the migrations. Legacy page URLs redirect to the corresponding prediction workspace pages.
