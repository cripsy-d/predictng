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

The policy pages describe the demo service. Before a public production launch, supply the operator's contact details and retention periods and have the policies reviewed for the intended jurisdiction.

## Prediction flow

Members sign in with email and password. Each prediction costs exactly ₦1,000 in **demo credit**. New demo wallets receive ₦10,000 once. Members may choose True or False once per market. Their portfolio and wallet show recorded predictions and ledger entries.

Markets close at their configured time. An administrator resolves a closed market as True, False or Void using the published criteria. The implementation assumes a proportional pool payout with no fee. Because stakes are equal, winners share the pool equally. Any remainder in kobo goes to the final winner in deterministic address order. Void markets and markets with no winning predictions refund all stakes.

## Market administration

Set PREDICTION_ADMIN_EMAILS to a comma-separated list of administrator emails and PREDICTION_ADMIN_KEY to a randomly generated secret of at least 32 characters. An administrator signs in with an allowed email and enters the key in Market management on the Prediction markets page. The key is sent only with create and resolve requests and is held in component memory. Serve production traffic over HTTPS.

Example markets are installed by migration 006. They are illustrative and should be reviewed before use.

## Money and production readiness

The current wallet uses **non-cash demo credits**. It does not accept deposits, process payments or support withdrawals. Before accepting real naira, select a payment provider and implement verified payment notifications, reconciliation, withdrawal controls, identity checks, fraud controls and appropriate operational and regulatory review. Review the payout rules and market-resolution process before launch.

## Deployment

Run npm run db:migrate before starting the API against an existing database. Build with npm run build and start with npm start. Configure APP_ORIGIN to the exact public HTTPS origin, COOKIE_SECURE=true, a trusted PostgreSQL connection, and the deployment's proxy settings. Keep secrets in your deployment secret manager.

Password recovery requires PASSWORD_RESET_SECRET, RESEND_API_KEY and a verified EMAIL_FROM sender. EMAIL_REPLY_TO is optional.

## Commands

    npm run dev:local
    npm run build
    npm run db:migrate
    npm start

Older community and account data are retained by the migrations. Legacy page URLs redirect to the corresponding prediction workspace pages.
