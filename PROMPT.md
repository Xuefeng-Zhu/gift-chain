# Build "Gift Chain" — a Netlify Unwrapped (Week 1, gifting theme) entry

Product idea by Frank Zhu. Build it fully, verify it, and commit.

## Concept
A pay-it-forward gift ring. A host starts a chain and sets the rules: a price ceiling (for example $0, $10, $25 or $50) and a gift format (digital, handmade, store-bought, or any). The host makes the first wish. To join, you must first fulfil the current last person's wish. You send them your gift (a link, a note, a photo URL, or a "sent" claim with a message), and they confirm receipt. Only then does the server unlock YOUR wish slot, and the next person in line gifts you. When the host closes the chain, the FIRST person (the host) owes a gift to the LAST person, which closes the ring. Everyone sees a live, animated ring of links growing in real time.

## Hard requirements (hackathon rules)
- Netlify Server must power the core feature, not just appear in the code. Docs: https://docs.netlify.com/build/server , /get-started , /real-time , /api , /lifecycle , /limits , /local-development. Read them with curl before coding. Entry file: netlify/server/index.ts. It holds the authoritative chain state machine, enforces the lock/unlock rules (the server never reveals the next wish until the gift is confirmed), and pushes live updates to every viewer over WebSocket or SSE. A WebSocket server must start with listen(), as the real-time docs say.
- Server instances scale to zero and lose memory, so persist chains in Netlify Blobs (@netlify/blobs) and rehydrate on start. Keep in-memory fan-out for live updates (one instance on the Free plan).
- No paid services, no API keys, no AI calls. It must run on the Netlify Free plan cheaply.
- Do NOT use Next/Astro/Nuxt (they're unsupported with Server). Use Vite + React + TypeScript for the frontend (static, in dist), with the server under netlify/server.
- Seed an always-open public DEMO chain (digital format, $0 ceiling) with 4–5 sample links, so judges can join instantly without paying or signing up.
- No real auth. Identity is a display name plus a random per-chain secret token stored in localStorage (with a rejoin link). The host gets a host token. Don't collect addresses, emails or any PII. Show a short privacy note.
- English UI.

## Rules engine (server)
- Chain: id, title, host, ceiling, format, status (open/closed/complete), deadline (optional), links[].
- Link states: wish posted -> gift sent by next -> confirmed by recipient -> next wish unlocked.
- Only one pending giver at a time ("claim the next spot", with a 30-min hold that expires automatically so the chain can't stall). The recipient confirms or rejects with a reason. The host can skip a stalled recipient.
- Close: the host closes it, and then the host must gift the last person. The ring is complete when that's confirmed.
- Validate everything server-side: the token on each action, the ceiling as declared, rate limits, and string length caps.

## UX / polish (judged on creativity, primitive use, polish, equally weighted)
- Festive but tasteful design. The hero is the animated ring/chain visualization (SVG), where each link lights up as it's confirmed, with a celebratory moment when the ring closes.
- Pages: landing (explains it in three steps, with "Join the demo chain" and "Start a chain" buttons), the chain view (live ring, current wish, your status, a share link and a copy button), and a create-chain form.
- A live presence count ("6 watching"), and a toast when someone confirms.
- Mobile-first and accessible.

## Engineering
- Tests: vitest unit tests for the chain state machine, plus an integration test of the server's HTTP/WS API if feasible.
- `npm run build` must pass. Use `npx netlify dev` (CLI >= 27.17.0, installed as a devDependency) for a local check. If netlify dev can't run in this sandbox, also make the server runnable with plain node for tests, and document how.
- README.md: the pitch, how Netlify Server is used (be specific), local dev, and deploy (`netlify deploy --prod`).
- netlify.toml with the build command and publish dir. Make sure no catch-all SPA redirect shadows the server routes (see troubleshooting).
- Commit in logical steps with clear messages. Do not push and do not deploy.
- When finished, write DONE.md listing what works, what's untested, and the exact commands.
