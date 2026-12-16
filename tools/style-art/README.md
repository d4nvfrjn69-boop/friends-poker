# Style art generator (cartoon styles #30/#31, seats #34)

All style art is vector SVG drawn from code here. No photo, raster, trace, filter or paid tool is used,
so nothing is derived from the old source art (tools/art-src-player_back.webp is not read).

- `config.mjs`  every number and name in one place: characters, sizes, slot list, output folder.
- `lib/`        shared helpers: SVG writer + colour maths (`svg.mjs`), the seated mini-figure and the
                  player-from-behind figure (`figure.mjs`), chips/cards/awards/scenes shapes (`props.mjs`).
- `styles/<id>/index.mjs`  one folder per style. Each exports a `StyleArt` object (see `registry.mjs`):
                  its look (outline, paint, shadow, eyes, mouth, wrap) and its own card back, chips, felt, scenes, awards.
- `registry.mjs` the list of styles + the interface check (fails loudly if a style misses a function).
- `build.mjs`   writes client/public/styles/<id>/*.svg and the asset paths in client/public/styles/manifest.json.

Run: `node tools/style-art/build.mjs` (then `npm run build`). Same input = byte-identical output (unit-tested).
Card faces are drawn by the app (real text, so ranks stay measurable); per-style card CSS is in client/src/styles/<id>/style.css.
