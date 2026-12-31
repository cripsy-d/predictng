# Live news spotlights

The public welcome page and the dashboard show the same news feed in Demo and Real money modes. The Live news page filters by Trending, Music, Politics, Sports, Technology, Entertainment, Business and Science. Market spotlights show headlines for their category and link to the full topic feed. Music is also available when creating a prediction market.

## Feed behavior

The server polls configured sources every five minutes and stores headlines, source links and timestamps in PostgreSQL. Open pages refresh every minute while visible. A failed source retains its last successful results and is marked delayed. Updates can arrive later than the publisher’s own coverage. News is contextual and never resolves a market or changes a wallet.

## Benzinga and News Agency of Nigeria

The [Benzinga Prediction Market Newswire](https://www.benzinga.com/apis/cloud-product/prediction-market-newswire) is a commercial product. Obtain the appropriate display rights and the entitled channel name or ID from Benzinga. The adapter uses the documented [News REST API](https://docs.benzinga.com/api-reference/news-api/get-news-items) with that channel. It stores only headline metadata and links, not article bodies. It polls the latest 25 items and does not guarantee complete historical coverage.

For [News Agency of Nigeria](https://nannews.ng/subscriptions-rates/), obtain an authorized RSS or Atom URL and any required bearer token from NAN. No public NAN API contract has been verified for this integration. The adapter accepts RSS and Atom, including optional bearer authentication. If NAN supplies a different format or authentication method, the adapter needs updating to match that contract. Confirm rights for commercial prediction-market use directly with NAN. Its [publication information](https://nannews.ng/publications/) states restrictions on promoting betting and gambling in press releases.

After obtaining the relevant permissions, put the following in the private server `.env` or deployment secret manager. The flags record operator approval and do not independently verify rights.

    BENZINGA_API_KEY=your-private-key
    BENZINGA_NEWS_CHANNEL=provider-confirmed-channel
    BENZINGA_NEWS_LICENSED=true
    NAN_NEWS_FEED_URL=https://your-authorized-feed.example.org/rss
    NAN_NEWS_BEARER_TOKEN=
    NAN_NEWS_LICENSED=true

Never commit keys or tokens. Use a header token instead of embedding secrets in the feed URL. Restart the API after configuration changes. Run `npm run news:check` to test both configured providers without publishing articles. A nonzero exit means at least one provider is disabled, unavailable or returned no usable headlines. Check `/api/news` after the worker runs to verify publication and delayed status. The worker only polls providers explicitly enabled in the server environment.

Development uses attributed BBC preview feeds by default, including African coverage. The entertainment and Africa feeds classify music-related headlines using keywords. BBC feeds are subject to [BBC feed terms](https://www.bbc.co.uk/terms/additional_rss.shtml). Review those terms and obtain any necessary rights before using feeds commercially. Headlines and links remain the property of their respective publishers.

Production has no default external feeds. Configure sources you are authorized to display using `NEWS_FEEDS_JSON` and set `NEWS_FEEDS_LICENSED=true` after checking the applicable rights. The flag records operator intent and does not verify licensing. Each entry has a unique ID, name, topic and HTTPS RSS or Atom URL. The following is a configuration template with placeholder URLs.

    NEWS_FEEDS_JSON=[{"id":"music","name":"Licensed publisher","topic":"Music","url":"https://example.org/music.xml"},{"id":"sports","name":"Licensed publisher","topic":"Sports","url":"https://example.org/sports.xml"}]
    NEWS_FEEDS_LICENSED=true

Replace the URLs with actual authorized feeds. Redirects are rejected. Limit feeds to 20 and use stable IDs. Keep configuration in the server environment, never in the browser. Restart the API after changing it.

## Publishing

Signed-in members can open Live news and submit an original summary and source link in either account mode. Submissions remain private until an administrator reviews them. Members can see their own submission status. Administrators use the existing allowlist and administrator key to review, approve or withdraw submissions. Administrators can also publish an editorial update directly.

Published updates appear in both modes and on the welcome page. Moderation should check accuracy, source rights and relevance. No account identities are displayed with submissions. The public feed contains links and headlines, plus summaries written by members or editors. Existing community posts remain available separately.

## Verification

Run `npm test` and `npm run build`, then apply migrations with `npm run db:migrate`. The local launcher applies migrations automatically. Check `/api/news` and the Live news dashboard page. For staging, test a permitted feed, a failed source, member submission and administrator review before enabling production feeds.
