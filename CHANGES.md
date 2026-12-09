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
