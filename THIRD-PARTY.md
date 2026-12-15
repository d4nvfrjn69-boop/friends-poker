# Third-party software and art

All versions pinned exactly (package.json + committed package-lock.json, `.npmrc` save-exact + ignore-scripts).
No package was added, removed or changed for Sit & Go, the layout fix or the Sit & Go round 2 fixes (package.json and package-lock.json are identical to main 72c143f).
`npm audit --omit=dev` (what ships): 0 vulnerabilities, re-checked Dec 9, 2026 at 8:56 PM PST in the sitgo-merge worktree (round 2).
Full `npm audit` (dev tools included), same time: still 5 moderate, all in one dev-only build chain: css-what (new advisories GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942, GHSA-9j36-46c5-8qff; CSS selector parsing, stack overflow or scope escape in code that parses untrusted selectors) <- css-select <- node-html-parser <- vite-prerender-plugin <- @preact/preset-vite. It runs only when building the client on a developer machine; none of it is in the shipped www/ or the server. The advisories were published after the Dec 8 audit (it was 0 then). The only fix npm offers is a breaking downgrade of @preact/preset-vite to 2.9.4, which was not done (no dependency change in this pack); a decision for later.
License texts: `licenses/`.

## Shipped in the app (runtime)
| Package | Version | License | URL | Status |
|---|---|---|---|---|
| preact | 10.29.8 | MIT | https://github.com/preactjs/preact | OK by Paul (r1) |
| ws | 8.23.1 | MIT | https://github.com/websockets/ws | OK by Paul (r1) |
| qrcode-generator (adapted code in shared/qr.ts; not installed as a package) | 1.4.4 | MIT, Copyright (c) 2009 Kazuhiko Arase | https://github.com/kazuhikoarase/qrcode-generator | Attribution and notice kept: licenses/qrcode-generator-1.4.4-MIT.txt; details in the QR provenance section below. Not a dependency in package.json. |

### QR generator provenance (`shared/qr.ts`, shipped in the client bundle)
`shared/qr.ts` was written for this app (no npm dependency), but three parts are **adapted from qrcode-generator 1.4.4** (MIT, Copyright (c) 2009 Kazuhiko Arase, `qrcode.js`) and are attributed in the file header and at each place:
- the zig-zag data placement in `place()` (qrcode.js `mapData`, lines 216-265),
- the format-information module placement in `place()` (qrcode.js `setupTypeInfo`, lines 179-212, including its index arithmetic),
- the version-information module placement in `baseMatrix()` (qrcode.js `setupTypeNumber`, lines 164-177).

Everything else in `shared/qr.ts` (GF(256) and Reed-Solomon, byte-mode bitstream, block interleaving, penalty scoring and mask choice, version pick, SVG output) is our own code written from ISO/IEC 18004. The error-correction block table, the alignment-pattern table, the BCH generator constants and the eight mask formulas are published constants of that standard, not anyone's code. The MIT copyright and permission notice is kept in `licenses/qrcode-generator-1.4.4-MIT.txt`. I compared the rest of the file against qrcode.js 1.4.4 for other close copying and found none beyond standard geometry (timing-pattern range, the always-dark module position) and the standard constants above; the penalty scoring, Reed-Solomon, bitstream, interleaving and alignment-pattern code are structured differently there.

### Dev-only system tools and test data for the QR code (not shipped, not dependencies)
| Item | Version | License | Use |
|---|---|---|---|
| zbar-tools (`zbarimg`) | 0.23.93-8 (apt) | LGPL-2.1 (per its Debian copyright file) | decodes rendered QR images in `tools/qr-roundtrip.ts` and in the e2e. A system tool installed with apt; never in package.json, the pack's node_modules or www/. If it is missing, the round-trip script exits 2 and the e2e records the decode as skipped. |
| qrencode / libqrencode | 4.1.1-2 (apt) | LGPL-2.1+ (per its Debian copyright file) | system tool used only by `tools/gen-qr-golden.py` to create the golden test vectors. Not shipped, not linked, not run by the app. |
| `tests/vectors/qr-golden.json` | generated with libqrencode 4.1.1 | generated data | 24 reference QR symbols (module matrices) for fixed test inputs, used by `tests/unit/qr.test.ts`; regenerate with `tools/gen-qr-golden.py`. |

## Build and test tools (not shipped to players)
| Package | Version | License | URL |
|---|---|---|---|
| vite | 6.4.6 | MIT | https://github.com/vitejs/vite |
| @preact/preset-vite | 2.10.6 | MIT | https://github.com/preactjs/preset-vite |
| typescript | 5.9.3 | Apache-2.0 | https://github.com/microsoft/TypeScript |
| tsx | 4.23.15 | MIT | https://github.com/privatenumber/tsx |
| vitest | 4.1.12 | MIT | https://github.com/vitest-dev/vitest |
| playwright, @playwright/test | 1.57.0 | Apache-2.0 | https://github.com/microsoft/playwright |
| @types/node | 22.20.7 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/ws | 8.18.2 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
Recount from the installed tree (`node_modules`, Dec 9, 2026): **121 packages = 98 MIT (2 shipped: preact, ws; 96 dev) + 7 ISC + 9 BSD (7 BSD-2-Clause, 2 BSD-3-Clause) + 6 Apache-2.0 + 1 CC-BY-4.0**. This replaces the earlier "104 MIT". The dev tools in the table above are "awaiting Paul's license OK" except where a ruling is given below.

| Package | Version | License | Scope | Ruling |
|---|---|---|---|---|
| caniuse-lite | 1.0.30001832 | CC-BY-4.0 | dev-only, build time (via @preact/preset-vite → @babel/core → browserslist); not in the built www/ | OK by Paul (r1) as build-time data only; no attribution needed while it is not in www/. If it ever ships, add attribution here. |
Install scripts: only `esbuild` declares one; it is blocked by `ignore-scripts` and esbuild still works through its prebuilt platform package.

Not used: pokersolver (not shipped and not added as a devDependency in v1; the evaluator is cross-checked against Betty's independent eq.py instead).

## Art
| Asset | Source | License | Date |
|---|---|---|---|
| Avatars (Maya, Kenji, Arthur, Priya, Diego, Elena, Marcus, Hana), card backs (purple damask, neon star, gold lines), ace of spades, chips, neon and gold crown frames, table scenes, "badge-support-thanks" | Yuri, self-made (GenerateImage), logged in RESOURCES.md "Yuri art sources" | self-made, owned | Dec 8, 2026 |
| Provenance of the 8 char_* avatars (Maya, Kenji, Arthur, Priya, Diego, Elena, Marcus, Hana) | Source: design/art/README.md lines 4 and 8. Made with the GenerateImage AI image tool on a flat green screen, with `design/phone-option-a-landscape.jpg` as the style reference (stylized 3D look; original characters, not copies). Original fictional adults, not based on real people. Cut out to real alpha with `_raw/chroma2.py` plus `_raw/key3-stylea.py` / `_raw/key4-stylea.py`, edge hue fix and premultiplied resize in `_raw/finalize-stylea.py`, then synced into `client/public/art/final` as webp (tools/sync-art.py). design/art/README.md and the _raw/ scripts are kept in the project repo, not in the tarball (not shipped); only the finished webp files in client/public/art/final are. | self-made, owned | Dec 8, 2026 |
| Placeholders still in use: chips_stack, emote_fire, emote_laugh, felt_galaxy texture, player_back | made by Grok Bot for this project (tools/process-art.py) | self-made, owned | Dec 8, 2026 |
| Sit & Go awards, PLACEHOLDERS (award_first_trophy, award_second_badge, award_third_badge, award_first_small, award_second_small, award_third_small in client/public/art/placeholder/) | Yuri, self-made in code (SVG by a Python script, rendered by headless Chrome; no downloads, GenerateImage not used): design/art/awards/PROVENANCE.md. Converted to lossless WebP from the 128x128 PNGs. Not yet okayed by Woody: swap by dropping a file with the same key (art manifest), no code change. design/art/awards/_src/ (scripts and the font file) is NOT in the app or the tarball | self-made, owned | Dec 10, 2026 |
| Fredoka (Bold), the digits 1, 2, 3 in the award art | Google Fonts, Fredoka by Milena Brandão and Hafontia | SIL Open Font License 1.1 (OFL-1.1), https://openfontlicense.org | Used only to draw the digits, which are converted to vector outlines inside the art (no font file and no `<text>` ship). The instanced font file `_src/fonts-Fredoka-Bold.ttf` stays in design/art/awards/_src/, never in the app bundle or the tarball (tools/check-pack.mjs bans `_src/` and `.ttf`). |
| Other playing cards (2..K, A of other suits) | drawn in CSS/text, no image | n/a | |
Third-party art from RESOURCES.md (AustinGabriel CC0 cards, Kenney Board Game Pack, OpenGameArt Poker Pack, ambientCG Fabric034) is OK'd by Paul but **not used in v1**. Fonts: system fonts only (the award digits are Fredoka outlines baked into the art, see above; no font file ships).

| Cartoon style art for Sticker Comic, Bubble Bounce and Toon Ink (client/public/styles/*/): table scenes bg_felt_neon, bg_felt_galaxy, felt_galaxy, chip_pink, chip_black, chip_blue, chips_stack, six award images, player_back | Dan, drawn in code with Pillow (tools/cartoon_art.py); player_back is a posterised, ink-outlined version of the project's own player_back (source kept as tools/art-src-player_back.webp). No external images, $0 | self-made, owned | Dec 15, 2026 |
