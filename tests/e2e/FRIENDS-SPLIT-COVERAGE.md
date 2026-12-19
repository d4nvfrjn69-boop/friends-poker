# friends.spec.ts split: coverage map (old step -> new spec)

The old single test `three friends: invite, approve, play all-in + side pot, chat, host settings, reconnect, daily, verify, history, shop, avatar, legal`
(about 10 features in one 77-119 s test) is kept in the project repo as `tests/e2e/superseded/friends.spec.ts` (not run: `testIgnore` in
playwright.config.ts; it IS in the tarball since the sng-session pack, so the coverage unit test runs in the unpack too; only the top-level `superseded/` is left out). Line numbers below are lines of that old file.
It was split into six short specs. Each makes its own small room (`openRoom` in `friends-kit.ts`, except spec 1 which does the full invite
flow by hand), closes each friend's browser context as soon as their part is over, and ends with: no console error, no HTTP status >= 400.

Nothing is dropped: `tests/unit/friends-split-coverage.test.ts` reads the old file (when it is present, i.e. in the repo) and fails if
any line of it with an expect / shot / layout check / click / fill / goto / post is missing from the new specs, apart from a short list of
deliberate changes (below). The shot set is the same 58 files (checked against the old run's shots.json).

| Old lines | Old step | New spec | Shots / checks |
|---|---|---|---|
| 87-96 | 18+ notice, nickname, sign up, wallet 10,000, lobby | 1 friends-1-invite-seat | 01, 02, 03 |
| 98-122 | create private room, blinds text, invite panel, link/code formats, QR visible, QR layout + decode at both sizes | 1 | 04b, qr-decode, invite-qr |
| 124-139 | Bee joins by link, Cy by code, pending, host approves both | 1 | 05 |
| 141-148 | sit 3 seats, room chips, layout check seated, Deal | 1 | 06, checkLayout seated |
| 150-199 | hand loop: rebuy, I'm back, Deal, raise slider + half pot | 2 friends-2-allin-sidepot | 07, checkLayout action-bar |
| 200-211 | all-in odds: equity pills sum to 100, animations finished, banner not shown, shot, layout at both sizes | 2 | 08 (both sizes), checkLayout all-in x2 |
| 212-234 | result banner, side pot text, side pot shot, showdown badge checks, on-screen badge checks (both pages) | 2 | 09 (both sizes), checkShowdownBadges x2, checkBadgesOnScreen x2 |
| 235-239 | loop asserts: slider, odds, side pot seen, at least 3 hands | 2 | |
| 240-243 | no "$" next to chips on every page, `/__test/chips` audit | 2 | |
| 246-264 | host pauses mid-hand, blinds 50/100, save, shot, live hand played out, Deal back, blinds text | 3 friends-3-chat-settings | 10 |
| 266-274 | Bee chats `nice hand <b>everyone</b>`, host sees it as text, shot, close modals | 3 | 11 |
| 276-282 | verify last hand in the browser, text checks | 4 friends-4-verify-history | 12 |
| 284-292 | history download, file name | 4 | 13 |
| 294-305 | Cy closes the tab and reopens the table link: table name, cards attached, Stand button | 5 friends-5-reconnect-emotes (3 real friends: Ace, Bee, Cy) | 14 |
| 307-325 | emote: counter, last emote, float element seen, shot | 5 | 15 |
| 327-366 | quick chat: Bee's phrase on the host screen (both sizes), hides by itself, host picker (both sizes), host's own phrase (both sizes) | 5 | 26, 27, 28 (both sizes), checkQuickChatBubbles x4, checkQuickChatPicker |
| 368-381 | avatar picker Hana + Star ring, locked crown, save, seat tag on the host screen | 6 friends-6-avatar-shop-legal | 16 |
| 383-402 | Style Shop: tagline, preview Galaxy, cart, total, checkout sheet | 6 | 17, 18, 19, 20 |
| 404-411 | tip jar: buttons disabled, note | 6 | 21 |
| 413-424 | daily refill 15,000, next day 20,000 | 6 | 22 |
| 426-430 | stats | 6 | 23 |
| 432-437 | legal pages privacy, terms, refunds, draft banner | 6 | 24-legal-privacy/-terms/-refunds |
| 439-446 | host lock + kick Cy, Cy sees "The host removed you" | 5 (Cy's second page is still there) | 25 |
| 448-451 | shots.json, layout-check.json, no console error, no HTTP error | every spec (`finish()` in friends-kit.ts) | writes `shots-<spec>.json`, `layout-check-<spec>.json` |

## Deliberate changes (not drops)
1. **Shot 08 and 09 no longer race server timers.** The two pages (iPad host, phone Cy) are held on the real websocket: the server keeps its own
   timers and ends the hand on them, but each page keeps showing the first all-in table view (odds on screen, hand live, no banner) until the shots
   and layout checks are done, then shows what the server sent (run-out, result). The result view is held the same way for the side-pot shot. The test
   waits on what the server sent (held view arrived), not on a screenshot time. The check "shot 08 is taken before the result banner" stays (now it cannot
   be false because of a box freeze). The hand itself is still played out on the real server timers in this spec.
2. Shared helpers moved to `friends-kit.ts` (`newPlayer`, `shot`, `enter`, `actRound`, `post`), with per-test console error / bad response / shot lists.
3. `deal` is followed by "wait until somebody has acted" before pausing (specs 3-5), so a hand is really live; the old flow had played hands before.
4. Specs 3, 4 use host + Bee (2 players); spec 5 uses all three friends; spec 2 uses all three.
5. Spec 6 first sets the server day back to 0 (`/__test/day?offset=0`) so the daily step does not depend on what ran before it.
6. `shots.json` and `layout-check.json` are now written per spec (`shots-<spec>.json`, `layout-check-<spec>.json`).
7. Spec 6 seat-avatar check (old line 380, `toHaveAttribute('src', /char_hana/)`) is replaced by `expectSeatAvatar(...)` (Dec 13): the Style switcher loads avatars from style paths (`/styles/<style>/avatar-hana.png`), so the check now asserts `data-char` is exactly `char_hana` AND the img src is exactly the active approved style's `avatars.char_hana` file in `/styles/manifest.json`. Stricter, not looser; `tests/unit/friends-split-coverage.test.ts` lists this one rewrite and counts it as covered only while spec 6 contains the `expectSeatAvatar(...)` line.
8. Spec 4 verify note (old line 280, `toContainText('folded cards can be worked out too')`) is replaced by `toContainText('does not prove the shuffle itself was fair')` plus `not.toContainText('folded cards can be worked out too')` (Dec 14): red-team Medium 1 means the seed is never revealed, so the old note is no longer true. The new check asserts the new plain trade-off and that the old claim is gone.
9. Old line 64 tap helper (`return el.click({ timeout: 2500 }).then(() => true, () => false);`) is replaced by `tapAction` in friends-kit.ts (Dec 15, commit 39376f2, gate 49588299148 job 3): normal 15 s action limit instead of 2500 ms, click failures no longer swallowed, and on a click timeout the real state is checked (did the action land) without clicking again; a real failure throws. `tests/e2e/tap-negative.spec.ts` checks that a disabled Call still fails. `tests/unit/friends-split-coverage.test.ts` counts the old line as covered only while `actRound` uses `tapAction`, tapAction still has that body, and the negative spec exists.
10. Old modal-close lines (121 Escape, and the `.modal-back` backdrop clicks at 122, 137, 255, 273, 274, 282, 292, 411, 430) are replaced by `closeModal(page)` in friends-kit.ts (Dec 19): db911b9 made Escape close every Modal, so Escape followed by a backdrop click timed out (gate 50472944449). closeModal presses Escape once and asserts `.modal-back` is hidden, so the close is now verified instead of assumed. `tests/unit/friends-split-coverage.test.ts` counts the old lines as covered only while closeModal still has that body.
