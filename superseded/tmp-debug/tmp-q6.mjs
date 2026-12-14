import { webkit } from '@playwright/test';
const b = await webkit.launch();
const p = await b.newPage({ viewport: { width: 390, height: 844 } });
await p.goto('file://' + process.argv[2]);
try{console.log(JSON.stringify(await p.evaluate(() => window.q())))}catch(e){}
await p.screenshot({ path: process.argv[2] + '.png' });
await b.close();
