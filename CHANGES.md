# CHANGES

## v1 (Dec 8, 2026, local build only; nothing deployed)
- Rules engine: No-Limit Hold'em 2-9 seats, blinds, min-raise, incomplete all-in rule, side and split pots, odd chip, staged all-in run-out, timeouts (auto-check/auto-fold), leaving mid-hand.
- Shuffle betty-v1 (HMAC-SHA256 commit-reveal, device seeds, rejection sampling) with known-seed vectors and an in-browser "Verify this hand" that says plainly the revealed seed also shows folded cards.
- All-in odds: exact on flop/turn/river, 40,000-sample seeded Monte Carlo preflop (+/-0.5); shown equity = win + split shares, sums to 100.
- Server: authoritative ws server on node:sqlite; per-player views (no deck, no other holes before showdown); nickname sign-in with hashed tokens; reconnect grace, away marking; anti chip-farming limits; daily backups.
- Private tables only: invite link + long expiring code, request seat, host approves; host settings (blinds, stack, seats, timer), lock, kick, ban, pause, end session.
- Chips: 10,000 starting daily chips, free daily refill, FINAL 100,000 cap from one constant (server/economy.ts), clipped amounts logged. Rooms play with separate "room chips" (SESSION ledger) that reset on leave/end/restart and never touch daily chips. Ledger refuses any player-to-player transfer outside a hand.
- Chat with bad-word filter, rate limit, mute/block/report, host mute/remove; free emotes; emotes respect mute/block.
- Stats (hands played, hands won, win rate, best hand; "chips won" counts Sit & Go prizes only, room chips never count).
- Style Shop (DRAFT $ prices, single cart, bundles), avatar picker with 8 adult starter characters, locker; checkout + "Support the app" tips behind one OFF flag (fails closed; no Stripe keys or calls).
- Draft Privacy/Terms/Refund pages with "Draft, not yet reviewed by a lawyer".
- Neon Lounge look (iPad) and phone layout B (behind-the-player view), Yuri's final art via the art manifest, round avatar crop, 5:7 cards with object-fit: contain, reduced-motion support, PWA manifest + icons.
- Release tooling: tools/pack.sh + tools/check-pack.mjs (fails on _raw/_src/__pycache__/contact sheets or art not in the manifest).
- Dev: vitest moved 3.2.7 -> 4.1.12 to clear a critical advisory in tinypool (npm audit now 0).

## v1 layout fixes before Paul's QA (Dec 8, 2026, 9:30 PM PST, local build only)
- Phone 390x844 bet pills ("25", "50"): moved to sit beside the Pot pill, in the gap between each opponent's name tag and the pot, touching neither.
- Your "Ace (You)" name tag (both sizes): moved clear of your right hole card. On iPad it sits to the right of your cards; on phone it is a compact pill in the right-hand column, level with your cards, which shift left.
- Phone emote (☺) button: moved out of the corner over the behind-the-player figure into the bottom action row, left of Fold. The Raise label stays on one line.
- Phone layout B: new perspective table drawn as an SVG outline that narrows toward the far rim and widens toward the near rim, with rounded rails and a neon near rim. Opponents sit across the far rim; your cards are large in front. The table layer has a CSS 3D transform (perspective on its parent, rotateX on the table, hinged at the far rim). Text and buttons are not transformed. Known limit: in our Playwright WebKit 26 the `perspective` property renders orthographically and the `perspective()` transform function shears the shape, so the visible narrowing comes from the SVG outline.
- Phone behind-the-player figure: moved in from the left edge (left: 14px) with a symmetric fade on both sides, so it is no longer cut by the viewport edge.
- New automated layout check (`tests/e2e/layout.ts`): compares bounding boxes of seat tags (including the dealer button and odds pill), bet pills, pot pill, board cards and slots, opponent and own hole cards, action buttons and the emote button, at 1194x834 and 390x844, in the seated, action-bar and all-in states. Any intersection fails the e2e test. Deal animations are finished before measuring so a card mid-deal is not counted.
- E2E flake: Playwright now picks a free random port instead of fixed 8799. Fixed a test race where the result banner (hidden after 900 ms) disappeared before the test read it.

## v1 fix: opponent card backs over avatar faces (Dec 8, 2026, 10 PM PST, local build only)
- Regression in the 2131 pack: a layout-fix-round CSS rule made the opponents' hole cards absolutely positioned over the middle of their avatar, hiding the faces (Bee, Cy) on iPad and phone. Removed that rule. The opponents' cards are back in normal flow under the portrait, as in the 2019 pack: they overlap only the bottom edge of the avatar circle, never the face.
- The ALL-IN / status badge on an opponent's name tag used to stick 12px above the tag, into the cards below the portrait. It now sits beside the tag on iPad/landscape (right side of the tag for both opponents, so it never meets the dealer button on the top-left corner), and inside the top-right corner of the tag on phone (no room beside the tags on a 390px screen).
- Layout check: adds "opponent card backs vs the upper 70% of the opponent avatar" (the face area). Tag badges (dealer button, odds, status, won pill) are now checked as separate boxes instead of being merged into one rectangle with the tag, because the merged rectangle had empty corners that flagged overlaps that were not visible. Negative test: putting the old absolute rule back makes the check fail on both sizes.
