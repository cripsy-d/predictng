# Kawfee Odds

A naira-denominated prediction platform built with React, Vite, Express and PostgreSQL.

See the [launch readiness review](docs/launch-readiness.md) for the Polymarket comparison, verification steps and outstanding production requirements.
See [Live news spotlights](docs/news-spotlights.md) for feed configuration, moderation and production source requirements.

## Run locally

Use Node.js 22 or newer.

1. Copy .env.example to .env and adjust the local settings.
2. Run npm install.
3. Run npm run dev:local.
4. Open the APP_ORIGIN address in .env. The public welcome page is at /. Sign up at /signup.html or log in at /login.html. The member dashboard is at /dashboard.html.

The local launcher starts PGlite when the configured loopback PostgreSQL port is available, applies migrations and starts the API and Vite. Existing PostgreSQL installations can be used through DATABASE_URL. PGlite data defaults to .local-pgdata-dev.

## Public pages and accounts

The welcome page links to the guide, market rules, terms and conditions, privacy notice, responsible play guidance and help desk. Registration records acceptance of the current terms version. Existing members must accept updated terms before placing predictions or posting to the community.

The About page and category browser cover Sports, Technology, AI, Companies, Shares, Crypto, Politics, Business, Economics, Science, Weather, Entertainment, Culture and Other. Shares and Crypto are prediction topics. The platform does not exchange or custody those assets. The bird-inspired logo is in `public/kawfee-mark.svg`.

Support requests are stored in the database and can be reviewed and closed in the administrator support inbox. Configure the administrator email allowlist and key as described below. Run migrations when upgrading an existing database.

Before a public production launch, supply the operator's contact details and retention periods and have the policies reviewed for the intended jurisdiction.

## Prediction flow

Members sign in with email and password and switch between Demo and Real money in the dashboard. New demo wallets receive ₦10,000 in non-cash credit once. Each prediction costs exactly ₦1,000 from the selected wallet. Markets support True/False or 2–8 named outcomes. Members choose once per market per mode. Balances, ledgers, predictions and payout pools are separate.

Markets close at their configured time. An administrator resolves a closed market to its winning outcome or Void using the published criteria. Named outcomes display their share of stakes in each account mode. These percentages reflect participation. The implementation assumes a proportional pool payout with no fee. Because stakes are equal, winners share the pool equally. Any remainder in kobo goes to the final winner in deterministic address order. Void markets and markets with no winning predictions refund all stakes.

## Market administration

Set PREDICTION_ADMIN_EMAILS to a comma-separated list of administrator emails and PREDICTION_ADMIN_KEY to a randomly generated secret of at least 32 characters. An administrator signs in with an allowed email and enters the key in Market management on the Prediction markets page. The key is sent with protected administration requests and is held in component memory. Serve production traffic over HTTPS.

Example markets are installed by migrations 006 and 011 for development. Production hides these examples from discovery and member predictions. Create reviewed markets through Market management.

## Money and production readiness

Real money is disabled by default. The integration uses Paystack hosted checkout. A member registers a real account, then an administrator independently verifies identity, age and eligibility outside the application and records the decision under Market management. Approval is not an automated identity check. Approved members can initiate a deposit from the real wallet. The server verifies the payment reference, amount, currency and email before crediting it once. Configure the Paystack webhook URL as /api/payments/paystack/webhook on the public HTTPS origin. Callback verification and signed webhooks share the same credit path.

Before enabling real money, obtain applicable licensing and written Paystack betting approval, establish identity and location checks, responsible-play and fraud controls, financial reconciliation, chargeback handling, secure withdrawals and operational procedures. This code does not implement withdrawals, automated KYC, chargeback handling or geofencing. Do not accept live funds until these are in place and independently reviewed. Existing example markets are demo-only. Administrators must explicitly enable real entries when creating a reviewed market.

For sandbox testing, set REAL_MONEY_ENABLED=true, PAYSTACK_BETTING_APPROVED=true and PAYSTACK_SECRET_KEY to a Paystack test secret in a private environment. Production requires a live secret and the same explicit flags. Never commit secrets. Turning off real money blocks new real bets and deposits. Keep the payment secret available to reconcile already initiated deposits. Run migrations before starting the updated server.

Paystack documents its [betting approval requirements](https://support.paystack.com/en/articles/2127042) and [payment verification](https://paystack.com/docs/payments/verify-payments/).

## Compliance configuration

Paystack approval and licensing must be obtained from the relevant organizations. Contact [Paystack](mailto:support@paystack.com) with the registered business details and requested betting use case. Check the applicable regulator for each operating jurisdiction. The [FCT Lottery Regulation Office](https://lro.abj.gov.ng/licensing-and-permit-categories/) lists prediction markets among its licensing categories. Requirements elsewhere may differ.

After receiving actual approvals and completing operational controls, an authorized operator can record references in the database. Run migrations first. Replace every example value with verified records and the jurisdictions actually authorized.

    npm run db:migrate
    npm run compliance:configure -- --action=record --actor=OPERATOR-ID --paystack-reference=APPROVAL-ID --license-reference=LICENSE-ID --operations-reference=REVIEW-ID --jurisdictions=NG-FC --valid-until=2027-01-01T00:00:00Z
    npm run compliance:status

To revoke authorization immediately, run `npm run compliance:configure -- --action=revoke --actor=OPERATOR-ID`. Authorization expires automatically. The record is an operator attestation and does not contact Paystack or verify a licence.

Keep REAL_MONEY_ENABLED and PAYSTACK_BETTING_APPROVED false until approval is obtained. Configure PAYSTACK_SECRET_KEY in the server secret manager. Development accepts test keys only. Production requires a live key and HTTPS APP_ORIGIN. Configure the Paystack webhook at /api/payments/paystack/webhook. Keep the previous provider configuration available for reconciliation when disabling new payments.

### Location verification

Deploy a trusted ingress that independently verifies the customer's location. Strip incoming X-Verified-Location headers and inject a new signed assertion on requests to the application. Restrict direct access to the application and configure TRUST_PROXY to match the actual trusted proxy hops. Share a random COMPLIANCE_GATEWAY_SECRET of at least 32 characters with the ingress using a secret manager.

The header format is `base64url(JSON).hexHmac`. Sign the encoded payload with HMAC-SHA256 using the gateway secret. The JSON contains `ip` (the client IP as seen by Express), `aud` (the exact APP_ORIGIN origin), `jurisdiction` (an authorized Nigerian subdivision such as NG-FC), and `exp` (Unix seconds, at most 120 seconds ahead). Only sign independently verified locations. The application rejects missing, expired, mismatched or invalid assertions. This repository does not include a location verification service.

### Account controls

Administrators review identity, age, eligibility and AML checks externally, then record an evidence reference, jurisdiction and expiry under Market management. Reviews can suspend an account or renew an approval. Existing approvals from before migration 009 return to pending review. The compliance audit panel shows recent recorded decisions and transactions.

Members can lower rolling 24-hour deposit and stake limits in Profile. Self-exclusion can last 24 hours, 7 days, 30 days or permanently. Exclusion cannot be shortened through the application. Pending deposit attempts count toward the limit for 24 hours, including failed checkout initialization. Payments already received are still reconciled after exclusion. Operators must handle refunds, withdrawals, chargebacks, ongoing AML monitoring and complaints through reviewed operational processes before accepting live funds. These processes are not fully implemented here.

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
