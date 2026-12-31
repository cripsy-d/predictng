# Kawfee Odds launch readiness

## Reference review

The [Polymarket organization](https://github.com/Polymarket) publishes separate clients and infrastructure. Its [real-time client](https://github.com/Polymarket/real-time-data-client) demonstrates a dedicated data feed. The [TypeScript SDK](https://github.com/Polymarket/ts-sdk) documents compatibility, examples and tests. The [CLOB client](https://github.com/Polymarket/clob-client-v2) targets a different trading system.

Kawfee Odds uses fixed ₦1,000 entries and proportional pool settlement. We retained this model and implemented a cached, conditional demo discovery feed, visibility-aware refresh and retry behavior. No blockchain, external order book, or Polymarket credentials are required. Displayed percentages represent shares of demo stakes, not executable prices.

## Verification

Run these commands from the project directory with Node 22 or newer.

    npm ci
    npm test
    npm run build
    npm audit --omit=dev --audit-level=high

CI runs the same checks on pushes to main and pull requests. Integration tests use an isolated in-memory database and a mocked payment provider. They cover separate wallets, payment verification and idempotency, market outcomes, discovery caching and example filtering. They do not certify a live payment integration.

For staging, configure a separate database and HTTPS origin, then run migrations before starting the application.

    npm run db:migrate
    npm run build
    npm start

Check `/healthz` for HTTP 200. Startup waits for the required migration, and the health endpoint returns 503 if the schema check fails. Verify signup, login, demo prediction, settlement, wallet history, password recovery, support, and self-exclusion using authorized staging accounts. Confirm that production hides seeded examples and that real-money access remains disabled.

## Before accepting real money

- Obtain written Paystack approval for the specific business and the applicable licences for each operating jurisdiction. See [Paystack’s eligibility guidance](https://support.paystack.com/en/articles/2127042) and the [FCT licensing authority](https://lro.abj.gov.ng/licensing-and-permit-categories/). Requirements outside the FCT require separate review.
- Arrange independently verified identity, age, eligibility and AML checks, trusted location verification, and trained operations staff. The application records manual decisions and signed location assertions. It does not provide these external services.
- Implement and independently review withdrawals, payout operations, refunds, disputes, chargebacks, ongoing monitoring and financial reconciliation. The current wallet supports deposits and internal settlement only.
- Review market resolution rules, payout calculations, legal policies, privacy retention and customer support procedures. Establish incident response, backups with tested restoration, monitoring, alerting and access controls.
- Complete independent security testing, concurrency and load testing, payment sandbox and webhook testing, and a financial ledger reconciliation exercise. Test provider outages and duplicate callbacks.
- Supply a public HTTPS origin, secure secrets, verified email delivery and a trusted ingress that strips client location headers. Keep real-money flags off until all external approvals and operational controls are in place. Record the authorization and expiry using the documented compliance commands.

Paystack recommends server-side verification and avoiding duplicate fulfillment. The integration checks the reference, amount, currency and email and shares an idempotent credit path between callback and webhook. See [Verify Payments](https://paystack.com/docs/payments/verify-payments/).

## Deployment and rollback

Take a verified database backup before migration. Use a staging restore to rehearse upgrades. Run migrations once as a deployment step and verify health before routing traffic. Deploy behind HTTPS and set `APP_ORIGIN` to the exact public origin. Use a secret manager for credentials and restrict database access. Configure shared rate limiting at the ingress for multi-instance deployments because the application limiter is per process.

If a release fails, stop routing traffic to it and restore the previous compatible application version. Do not reverse financial transactions by editing balances. Disable new real-money activity by revoking program authorization and disabling the flags. Retain payment verification capability for outstanding deposits and reconcile them through the approved operations process.
