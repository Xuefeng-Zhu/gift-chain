# Gift Chain

Gift Chain is a pay-it-forward gift ring for Netlify Unwrapped. A host sets a price cap and gift format, then posts the first wish. Each new giver grants the current wish. Once the recipient confirms, the giver can post their own. To close a chain, the host sends one last gift to the final recipient. Their confirmation brings the ring full circle.

The public Holiday Demo starts with five links. It costs $0, uses digital gifts, and automatically confirms receipt so one person can try the whole joining flow. When you post in the demo, its simulated recipient also confirms future gifts to your wish. A participant who has posted a wish can close the shared demo ring to try the keepsake and replay. In regular chains, only the intended recipient can confirm or reject a gift.

## Local development

Use Node.js 24 for Netlify Dev to match the production runtime. The CLI is installed with the project. Netlify Dev uses the built `dist` directory, so rerun the build when you change the frontend.

```sh
npm ci
npm test
npm run build
npx netlify dev --offline
```

Open `http://localhost:8888`. `--offline` lets you run against local Blobs without signing in. `/api/chains/demo` returns JSON, and `/api/chains/demo/live` accepts WebSocket subscriptions. The Netlify Dev command and its routing behavior are documented by Netlify. [Netlify Server local development](https://docs.netlify.com/build/server/local-development/)

For hot frontend reloads or a sandbox where the Netlify CLI cannot start, run these in separate terminals. The same HTTP handler, WebSocket server, and state machine run in plain Node. This fallback uses an in-memory Blob substitute that resets when the process restarts.

```sh
npm run dev:server
```

```sh
npm run dev
```

Open `http://localhost:5173`.

## Netlify Server and Blobs

- `netlify/server/index.ts` opens a Node HTTP server with `listen()` on Netlify’s `PORT`. It serves the chain API and `/chain/:id` pages. For chain pages it adds Open Graph and Twitter metadata to the bundled Vite shell. Hosted Netlify rewrites `/create` to the static shell. Netlify Dev checks Server before rewrites, so Server also serves the shell for `/create` locally. [Netlify Server API](https://docs.netlify.com/build/server/api/) · [Routing](https://docs.netlify.com/build/server/configuration/#routing)
- Netlify Server validates every mutation, including the rejoin key, expected wish or hold, gift format, declared USD price, deadlines, and request limits. The 30-minute hold covers delivery and confirmation. Confirmation then starts a fresh 30-minute window to post a wish. A deadline ends new claims while previously reserved spots can settle. Skipping a stalled recipient sets aside their wish and reopens the previous one. A host-only chain completes when closed without requiring a self-gift.
- Netlify Blobs stores one JSON document per chain. The startup hook loads or seeds the demo, and other chains rehydrate on first access after an idle shutdown. Strong reads and conditional ETag writes keep mutations consistent. Holds use persisted timestamps, so the first request after a cold start enforces any expiry that occurred while the instance slept. [Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs/) · [Server lifecycle](https://docs.netlify.com/build/server/lifecycle/)
- The server pushes tailored snapshots, named presence, and gift transit events over WebSocket. Reactions use an in-memory, per-connection rate limit. Guests see public chain data. Recipients see gift contents and givers see their status. A shutdown hook closes connections with a restart code. Clients reconnect and fall back to HTTP refresh while disconnected. WebSocket subscriptions use the same small, scale-to-zero Server instance as HTTP. [Netlify Server real-time](https://docs.netlify.com/build/server/real-time/) · [Server limits](https://docs.netlify.com/build/server/limits/)
- Completed rings expose a seat-indexed history for replay. Server renders both PNG keepsake variants with resvg WASM and caches them in Blobs by chain ID and version.
- Display names and wishes are visible to anyone with the chain link. The app asks for a nickname and no contact information. The browser stores a random per-chain key in local storage and can copy a private rejoin link with the key in its URL fragment. The server persists a hash of the key. Public share URLs contain only the chain ID.

## Deploy

With a credit-based Netlify site that supports Server Early Access, link the repository to the site, then deploy. The app needs no service API keys or external paid services. [Netlify Server availability](https://docs.netlify.com/build/server/#early-access)

```sh
npx netlify link
npm run build
npx netlify deploy --prod
```
