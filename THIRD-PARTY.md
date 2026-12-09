# Third-party software and art

All versions pinned exactly (package.json + committed package-lock.json, `.npmrc` save-exact + ignore-scripts).
`npm audit`: 0 vulnerabilities (checked Dec 8, 2026, 8:20 PM PST, after moving vitest 3.2.7 -> 4.1.12 to clear a critical tinypool advisory).
License texts: `licenses/`.

## Shipped in the app (runtime)
| Package | Version | License | URL | Status |
|---|---|---|---|---|
| preact | 10.29.8 | MIT | https://github.com/preactjs/preact | awaiting Paul's license OK (not a RESOURCES.md row) |
| ws | 8.23.1 | MIT | https://github.com/websockets/ws | awaiting Paul's license OK (not a RESOURCES.md row) |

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
All are "awaiting Paul's license OK". Transitive tree (dev): 104 MIT, 7 ISC, 9 BSD, 6 Apache-2.0, and 1 CC-BY-4.0: `caniuse-lite` (browser data used by the build's Babel step, not shipped in the bundle; needs Paul's call since CC-BY is outside the MIT/Apache/BSD/ISC/CC0 list).
Install scripts: only `esbuild` declares one; it is blocked by `ignore-scripts` and esbuild still works through its prebuilt platform package.

Not used: pokersolver (not shipped and not added as a devDependency in v1; the evaluator is cross-checked against Betty's independent eq.py instead).

## Art
| Asset | Source | License | Date |
|---|---|---|---|
| Avatars (Maya, Kenji, Arthur, Priya, Diego, Elena, Marcus, Hana), card backs (purple damask, neon star, gold lines), ace of spades, chips, neon and gold crown frames, table scenes, "badge-support-thanks" | Yuri, self-made (GenerateImage), logged in RESOURCES.md "Yuri art sources" | self-made, owned | Dec 8, 2026 |
| Placeholders still in use: chips_stack, emote_fire, emote_laugh, felt_galaxy texture, player_back | made by Grok Bot for this project (tools/process-art.py) | self-made, owned | Dec 8, 2026 |
| Other playing cards (2..K, A of other suits) | drawn in CSS/text, no image | n/a | |
Third-party art from RESOURCES.md (AustinGabriel CC0 cards, Kenney Board Game Pack, OpenGameArt Poker Pack, ambientCG Fabric034) is OK'd by Paul but **not used in v1**. Fonts: system fonts only.
