import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { chromium } from '@playwright/test';

// Public, read-only release verification. Never creates a player or an enrollment.
const site = 'https://wwl-faizers.web.app';
const localIndex = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
const entry = localIndex.match(/<script[^>]+src="([^"]+)"/)[1];
const remoteIndex = await fetch(`${site}/verbs?release-check=${Date.now()}`);
assert.equal(remoteIndex.status, 200);
assert.ok((await remoteIndex.text()).includes(entry), 'The live entry point must match the release build.');
const remoteScript = await fetch(`${site}${entry}`);
assert.equal(remoteScript.status, 200);
const digest = value => createHash('sha256').update(value).digest('hex');
assert.equal(digest(Buffer.from(await remoteScript.arrayBuffer())), digest(await readFile(new URL(`../dist${entry}`, import.meta.url))));

const browser = await chromium.launch({ headless: true });
try {
  await mkdir(new URL('../node_modules/.cache/cap125-live-check/', import.meta.url), { recursive: true });
  for (const [name, viewport] of [['desktop', { width: 1280, height: 800 }], ['mobile', { width: 375, height: 812 }]]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${site}/verbs`, { waitUntil: 'domcontentloaded' });
    const poster = page.getByTestId('cap125-announcement');
    await poster.waitFor({ state: 'visible', timeout: 30_000 });
    const text = (await poster.textContent()).replace(/\s/g, ' ');
    assert.ok(text.includes('30 octobre') && text.includes('8 novembre'), text);
    assert.match(text, /3 500/); assert.match(text, /24/); assert.match(text, /100/);
    assert.match(text, /sept lettres jouable/);
    assert.match(text, /125 lots validés et ton training vide/);
    assert.match(text, /tu peux terminer ton training après cette date/);
    assert.equal(await page.getByTestId('cap125-previewtools').count(), 0);
    assert.equal(await poster.getByRole('button', { name: "Je m'inscris", exact: true }).isEnabled(), true);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: new URL(`../node_modules/.cache/cap125-live-check/${name}.png`, import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`Live ${name}: dates, prizes, enrollment entry, layout and runtime verified.`);
  }
} finally { await browser.close(); }
console.log(`Release asset verified: ${entry}`);
