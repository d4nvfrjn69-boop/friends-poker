import { webkit } from '@playwright/test';
const b = await webkit.launch();
const p = await b.newPage({ viewport: { width: 390, height: 844 } });
await p.goto('file:///tmp/persp/t.html');
await p.screenshot({ path: '/tmp/persp/out.png' });
await b.close();
