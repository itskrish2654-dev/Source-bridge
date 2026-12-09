import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const home = await readFile(join(root, 'dist', 'index.html'), 'utf8');
const template = await readFile(join(root, 'src', 'scan-page.template.html'), 'utf8');
const scannerStart = home.indexOf('<section class="section scanner"');
const widgetStart = home.indexOf('<p class="privacy-badge mono">', scannerStart);
const nextSection = home.indexOf('<section class="section methodology"', widgetStart);
const widgetEnd = home.lastIndexOf('</div></div></section>', nextSection);
if (scannerStart < 0 || widgetStart < 0 || nextSection < 0 || widgetEnd < widgetStart || !template.includes('<!-- SCANNER_WIDGET -->')) {
  throw new Error('Could not locate the shared scanner markup in the homepage.');
}
const widget = home.slice(widgetStart, widgetEnd).trimEnd();
if (!widget.includes('id="scan-results"') || !widget.includes('id="scan-conversion"')) {
  throw new Error('The shared scanner markup is incomplete.');
}
const output = join(root, 'dist', 'scan');
await mkdir(output, { recursive: true });
await writeFile(join(output, 'index.html'), template.replace('<!-- SCANNER_WIDGET -->', widget));
