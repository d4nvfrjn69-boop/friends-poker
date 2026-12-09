import { webkit } from '@playwright/test';
const [,, file, out] = process.argv;
const b = await webkit.launch();
const p = await b.newPage({ viewport: { width: 390, height: 844 } });
await p.goto('file://' + file);
//console.log(await p.evaluate(() => { const s = getComputedStyle(document.querySelector('.stage')); const f = getComputedStyle(document.querySelector('.fw')||document.querySelector('.felt-wrap')); return [s.perspective, f.transform, f.transformOrigin]; }));
await p.screenshot({ path: out });
await b.close();
