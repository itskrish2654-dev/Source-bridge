import { copyFile, writeFile } from 'node:fs/promises';

await copyFile('src/site.html', 'dist/index.html');
await writeFile('dist/scan/index.html', `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="0;url=/#calculator"><meta name="robots" content="noindex"><link rel="canonical" href="https://source-bridge.in/"><title>SourceBridge — Cloud cost calculator</title></head><body><p>The former scanner has moved. <a href="/#calculator">Open the cloud cost calculator</a>.</p></body></html>
`);
