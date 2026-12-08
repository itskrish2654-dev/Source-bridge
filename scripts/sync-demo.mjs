import { copyFile, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const source = join(root, 'public', 'demos', 'gateway-budget-cap.mp4');
const output = join(root, 'dist', 'demos');
const deployedVideo = join(output, 'gateway-budget-cap.mp4');
await mkdir(output, { recursive: true });
let available = false;
try { available = (await stat(source)).isFile() && (await stat(source)).size > 0; }
catch { /* The walkthrough is optional. */ }
if (available) await copyFile(source, deployedVideo);
else await rm(deployedVideo, { force: true });
await writeFile(join(output, 'manifest.json'), JSON.stringify({ available }) + '\n');
