# Gift Chain completion

## Implemented

- Landing page, live demo and chain pages, and a create-chain form with keyboard navigation and reduced-motion support.
- A server-owned claim, delivery, rejection, confirmation, wish unlock, and closing flow. Includes hold expiry, deadlines, host skip, private rejoin links, declared-price and format validation, and rate limits.
- Links light up when recipients confirm their gifts. The final confirmation draws the closing arc and triggers confetti. Returning visitors see the closed ring immediately, and reduced-motion users see the same completion message without the animated effects.
- Chain pages distinguish a missing chain from a temporary connection failure and offer a demo link or retry where appropriate. The first wish, held spot, gift review, and closing states explain what each participant can do next.
- Hosted Netlify uses a scoped SPA rewrite for `/create`. Netlify Server serves the same built shell for `/chain/:id` with per-chain metadata. It also handles the JSON API and WebSocket subscriptions, and Netlify Blobs persists chains with conditional writes.

## Verified

- `npm test` passed all 11 Vitest tests, including the new SPA, API, and WebSocket routing regression test.
- `npm run build` passed TypeScript checking and produced the static Vite bundle.
- `CI=1 ./node_modules/.bin/netlify build --offline --context production` passed. This earlier routing pass verified both scoped SPA rewrites before chain pages moved to Server for social metadata.
- `CI=1 npx netlify dev --offline` passed using Node 24.22.2 and ARM64 Deno 2.9.6 on `PATH`. `curl -fsSI http://localhost:8888/create` returned HTML headers, `curl -fsS http://localhost:8888/chain/demo` returned the built SPA, and `curl -fsS http://localhost:8888/api/chains/demo` returned JSON. A separate WebSocket client subscribed at `ws://localhost:8888/api/chains/demo/live` and received a live snapshot.
- Playwright and Chromium against `http://localhost:8888` passed at 1440 × 1000, 390 × 844, and 320 × 760 with reduced motion. Covered direct navigation and refresh, create-form error recovery, missing-chain and retry states, clipboard sharing, live presence, claim and gift delivery, rejection and resubmission, wish unlock, private rejoin, and final confirmation. Verified the closing animation plays on live completion and the ring stays closed on reload.
- The previous pass exercised demo auto-confirmation with `npm run dev:server` and `npm run dev -- --host 127.0.0.1`. It also found zero production dependency advisories with `npm audit --omit=dev --audit-level=moderate`.

## Remaining verification

- Hosted Netlify routing, production Blobs, and platform-enforced idle and connection limits still need verification on a deployed site. This pass ran entirely locally, with no push or deployment.

## Papercut UI

- Restyled the landing, create, and chain pages with self-hosted Jost, paper white and Christmas red, and an SVG wreath with scalloped medallions and folded wishes. Wish unlocks respect reduced motion.
- Verified with `npm test`, `npm run build`, and Playwright against Vite preview at 1440, 390, and 320 px. The demo screenshots are in `screenshots/`.

## Live gifts, keepsakes, and replay

- Netlify Server publishes transit after the gift write succeeds. Connected viewers see the paper envelope and stamp. Reconnecting and late viewers get the current chain snapshot. The server shares display names or guest labels and relays snowflakes and hearts with a burst of three per connection and one credit restored every two seconds. Reactions stay in memory.
- Completed rings get a 1200 × 1500 keepsake and a 1200 × 630 social card. The server renders the PNGs from SVG with resvg WASM and bundled Jost. Netlify Blobs caches both variants by chain ID and version. Chain HTML gets escaped Open Graph and Twitter metadata from Server. Open rings and the static landing page use the branded social card. The scoped `/create` rewrite still serves the SPA on hosted Netlify.
- Replay reads the recorded claim, send, confirmation, and wish events in order. The log contains timestamps and seat indexes, with up to 800 entries retained. Completed legacy chains with no history omit replay and label an unknown completion date as unrecorded. A linked participant can close the shared demo after posting a wish. The demo’s five seeded wishes are available from the start of playback, and playback covers actual events recorded after seeding. The shared demo stays complete after its closing gift is confirmed.
- The completed ring offers a PNG download and native file sharing with a download fallback. Reduced-motion mode shows transit text and disables envelope travel and stamp motion.

### Verification commands

Run with Node 24.22.2 and ARM64 Deno 2.9.6 on `PATH`. The Chromium run also needed the architecture-specific library directory within `chromelibs`.

```sh
export PATH=/tmp/gift-chain-qa-tools:/workspace/work/node24/node-v24.22.2-linux-arm64/bin:$PATH
npm test
npm run build
CI=1 ./node_modules/.bin/netlify build --offline --context production
export LD_LIBRARY_PATH=/workspace/tools/chromelibs:/workspace/tools/chromelibs/usr/lib/aarch64-linux-gnu:$LD_LIBRARY_PATH
CI=1 ./node_modules/.bin/netlify dev --offline
```

- The 15 Vitest tests cover transit broadcast and late subscription, reaction validation and rate limiting, event order and older records, PNG status and dimensions, cache hits, escaped social metadata, and SPA/API/WebSocket routing.
- Playwright under Netlify Dev used two isolated browser contexts at 1440 × 1000 and 390 × 844. It covered named presence, two-way reactions, live transit, the recipient stamp and reconnect, gift confirmation and closure, both downloads and social metadata, replay scrubbing and skipping, reduced motion, and the completed demo. The `screenshots/feat-*.png` captures include both rendered PNGs and the desktop and mobile flows. Both variants were present in the local Blobs store under the completed chain version.
- Hosted routing, production Blobs, platform-enforced connection limits, social crawler previews, and a device’s native share sheet remain unverified. The browser exercised the file download fallback. No push or deployment ran.
