import { webkit } from '@playwright/test';
const b = await webkit.launch();
const p = await b.newPage({ viewport: { width: 390, height: 844 } });
await p.goto('file:///tmp/persp/t8.html');
console.log(await p.evaluate(() => [...document.querySelectorAll('[style]')].map(e => e.className + ' :: ' + e.getAttribute('style') + ' => ' + getComputedStyle(e).transform).join('\n')));
await b.close();
