import { webkit } from '@playwright/test';
const b = await webkit.launch();
const p = await b.newPage({ viewport: { width: 780, height: 1280 } });
await p.goto('file://' + process.argv[2]);
await p.screenshot({ path: process.argv[2] + '.png' });
await b.close();
