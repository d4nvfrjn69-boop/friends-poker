# Friends Poker — play-money poker for friends (v1, local build; app name is Woody's call)

Play money, for entertainment only. Chips have no cash value and can't be bought, cashed out or exchanged. No real-money gambling. 18+.
No bots. Only people you invite.

## Run it (local only)
Needs Node 22.13 or newer (tested on Node 24.22.1).

```
npm ci            # installs the pinned packages from package-lock.json (install scripts are off, see .npmrc)
npm start         # builds the client into www/ and starts the server on http://127.0.0.1:8787
```
Open http://localhost:8787. To try it on an iPad/iPhone on the same Wi-Fi, start with `HOST=0.0.0.0 npm start`, open `http://<computer's LAN address>:8787` in Safari and "Add to Home Screen" (local network only; nothing is put online).
`PORT=9000 npm start` picks another port. The database lives in `data/` (daily copies in `data/backups/`, never auto-deleted).

## Tests
```
npm test           # unit tests (vitest)
npm run typecheck  # tsc
npx playwright install webkit   # once, downloads the free WebKit test browser
npm run e2e        # Playwright WebKit, 3 players, screenshots in test-results/shots/
```

## Release pack
`bash tools/pack.sh <out.tgz>` packs committed files (minus `superseded/`) and runs `tools/check-pack.mjs`, which fails on any `_raw/`, `_src/`, `__pycache__/`, contact sheet, or art file not in `client/public/art/manifest.json`.

## What is OFF
Checkout and tips run through a payment-processor adapter behind `CHECKOUT_ENABLED = false` (server/shop.ts; real-money hooks in server/realmoney.ts). While it is off, buying or tipping only shows "Checkout isn’t available yet" / "Nothing was charged." (tips: "Tips aren’t available yet") There are no Stripe keys, no Stripe account, and no network calls to any payment service. Real-money hooks (KYC, location, deposits, limits) all refuse; rake is 0.

## Invite QR code
The private room invite panel shows a QR code for the same expiring invite link (shared/qr.ts, no npm dependency; parts adapted from qrcode-generator 1.4.4, MIT, see THIRD-PARTY.md). Dev-only decode check: npx tsx tools/qr-roundtrip.ts (needs zbarimg from zbar-tools, a system tool that is not part of the app; covers UTF-8 and special characters). Invite links work for 24 hours for anyone who has them (the host still approves every request); New invite replaces the link. If the page is opened as localhost or 127.0.0.1 the panel warns that phones cannot open the link: open the app by the computer's network address instead (for example http://192.168.1.20:8787).

See THIRD-PARTY.md for licenses.

## Quick-chat phrases
A button next to the emote button opens six fixed, free phrases (Nice hand, Good luck, Thinking..., Be right back, Good game, Oops). Only the phrase id is sent; the server checks it and broadcasts it, and every client shows the text from `shared/strings.ts` in a bubble near the sender's seat for 6 s. Host chat-mute, block and the emote rate limit apply exactly as for emotes. No free text.

## Supported screen sizes
Supported: **390x844 (phone portrait) and larger**, including 1194x834 (iPad landscape). Smaller or unusual sizes such as 320x568 (small phone) and 844x390 (phone landscape) are not supported: they have known overlaps (name tags, pot, hero cards over the board) that are older than this release and are not tested.
