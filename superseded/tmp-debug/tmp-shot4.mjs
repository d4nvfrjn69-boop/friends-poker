import { webkit, chromium } from '@playwright/test';
const [,, eng, file, out] = process.argv;
const b = await (eng === 'chromium' ? chromium : webkit).launch();
const p = await b.newPage({ viewport: { width: 390, height: 844 } });
await p.goto('file://' + file);
await p.screenshot({ path: out });
await b.close();
