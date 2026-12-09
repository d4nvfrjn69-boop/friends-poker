import { webkit } from '@playwright/test';
const b = await webkit.launch();
const p = await b.newPage({ viewport: { width: 390, height: 844 } });
await p.goto('file:///tmp/persp/w5.html');
console.log(JSON.stringify(await p.evaluate(() => { const r = document.querySelector('.fw'); const q = r.getBoxQuads ? r.getBoxQuads() : null; return q ? q.map((x) => [x.p1, x.p2, x.p3, x.p4].map((pt) => [Math.round(pt.x), Math.round(pt.y)])) : 'no quads'; })));
await b.close();
