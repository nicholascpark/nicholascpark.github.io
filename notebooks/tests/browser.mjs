// The built site in a real browser, on a computer and a phone, with a GitHub in memory:
//   npm run build && node tests/browser.mjs [folder for screenshots]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { folderStore } from '../scripts/folder.mjs';
import { fakeGitHub } from './github.mjs';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const out = path.join(import.meta.dirname, '../dist/site');
const shots = process.argv[2];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((q, a) => {
  const { pathname } = new URL(q.url, 'http://x');
  let file = path.join(out, decodeURIComponent(pathname));
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
    if (!pathname.endsWith('/')) { a.writeHead(301, { Location: `${pathname}/` }).end(); return; }
    file = path.join(file, 'index.html');
  }
  const found = fs.existsSync(file);
  a.writeHead(found ? 200 : 404, { 'Content-Type': TYPES[found ? path.extname(file) : '.html'] ?? 'application/octet-stream' }).end(fs.readFileSync(found ? file : path.join(out, '404.html')));
});
await new Promise((r) => { server.listen(0, r); });
const at = `http://localhost:${server.address().port}`;
const OPEN = 'nicholascpark/nicholascpark.github.io'; const HIDDEN = 'nicholascpark/notebooks-private'; const C = 'notebooks/content/';
const folder = folderStore();
const start = Object.fromEntries(folder.files().map((f) => [C + f, folder.get(f)]));

const browser = await chromium.launch();
const sizes = { desktop: { viewport: { width: 1360, height: 860 } }, phone: { ...devices['iPhone 13'], defaultBrowserType: undefined } };
try {
  await Promise.all(Object.entries(sizes).map(async ([name, size]) => {
    const github = fakeGitHub({ [OPEN]: start, [HIDDEN]: null });
    const context = await browser.newContext(size);
    await context.route('https://api.github.com/**', async (route) => {
      const q = route.request();
      if (q.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' } }); return; }
      const [status, body] = github.answer(q.url(), { method: q.method(), headers: q.headers(), body: q.postData() });
      if (status === 0) await route.abort(); else await route.fulfill({ status, json: body, headers: { 'Access-Control-Allow-Origin': '*' } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const wrong = [];
    page.on('pageerror', (e) => wrong.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/status of (401|404|409)|ERR_FAILED/.test(m.text())) wrong.push(m.text()); });
    page.on('dialog', (d) => d.accept());
    const press = (l) => (name === 'phone' ? l.tap() : l.click());
    const tool = (t) => page.locator('.editor-tools .button', { hasText: new RegExp(`^${t}$`) });
    const type = (t) => page.locator('.editor textarea').fill(t);
    const kinds = () => page.$$eval('[data-block]', (e) => e.map((x) => `${x.dataset.kind}:${x.textContent.trim()}`));
    const field = (k) => page.locator(`[data-write="${k}"]`);
    const ready = () => page.waitForFunction(() => document.activeElement?.closest('[data-write="md"]'));
    const note = (t) => page.waitForFunction((v) => document.querySelector('[data-write="thought"] textarea')?.value === v, t ?? '');
    const shot = async (n, o) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}-${n}.png`), ...o }); };
    const settled = () => page.waitForFunction(() => /^(Saved|Undone)/.test(document.querySelector('.editbar .message').textContent), null, { timeout: 9000 });
    const narrow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, `${page.url()} is wider than the screen`);
    const edit = page.locator('.nav [data-edit-toggle]');
    const files = (repo) => Object.entries(github.files(repo)).filter(([f]) => f.includes('writings') || f.includes('rl-projects'));

    try {
    /* A reader */
    for (const c of ['writings', 'rl-projects', 'rl-academy', 'rl-academy/td-error']) { await page.goto(`${at}/${c}/`); await narrow(); await shot(`read-${c.replace('/', '-')}`); }
    if (name === 'desktop') { await page.locator('[data-sym]').first().hover(); assert.ok((await page.locator('.readout').textContent()).length > 2); }
    await page.locator('#search').fill('td error');
    await page.locator('.search a').first().waitFor();
    await page.goto(`${at}/writings/nothing-here/`);
    assert.match(await page.locator('main').textContent(), /does not exist/);
    assert.equal(github.log.length, 0);

    /* Signing in */
    await page.goto(`${at}/writings/`);
    await press(edit);
    await page.locator('.sign-in [type=password]').waitFor();
    await shot('sign-in');
    await narrow();
    await page.locator('.sign-in [type=password]').fill('bad');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => /does not accept/.test(document.querySelector('.sign-in .error')?.textContent));
    await page.locator('.sign-in [type=password]').fill('good');
    await press(page.locator('.sign-in .button').first());
    await page.locator('.entries .add').waitFor();

    /* An entry: the cursor stands in the text; the notes are beside it */
    await press(page.locator('.entries .add'));
    await type('Test entry');
    await page.keyboard.press('Enter');
    await ready(); await shot('new'); await narrow();
    await press(field('thought')); await note();
    for (const t of ['first test note', 'second test note', 'third test note']) { await type(t); await page.keyboard.press('Enter'); await note(); }
    await press(tool('Cancel'));
    await settled();
    assert.equal(github.messages(OPEN).length, 1, 'nothing public yet');
    assert.match(github.files(HIDDEN)['writings/test-entry.md'], /third test note/);
    // The page is not published, so its address leads through the page for missing ones.
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll('[data-block]').length === 3);
    assert.match(page.url(), /\/writings\/test-entry\/$/);
    await ready();
    await press(page.locator('[data-block="2"]')); await press(tool('Up')); await press(tool('Up')); await press(tool('Cancel'));
    assert.equal((await kinds())[0], 'thought:third test note');
    // Everything can be typed in one go.
    await press(field('md')); await type('# Test heading\n\nText costs $5 to $10.\n\n> Quoted\n\n$$a=b$$'); await shot('typing'); await press(tool('Save'));
    assert.deepEqual((await kinds()).map((k) => k.split(':')[0]), ['heading', 'md', 'quote', 'math', 'thought', 'thought', 'thought']);
    await press(page.locator('[data-block="0"]')); await type('Written out, with $x^2$ and $5.'); await shot('note-open'); await press(tool('Move to the text'));
    assert.match((await kinds())[4], /^md:Written out/);
    await press(page.locator('.editbar [data-undo]')); assert.equal((await kinds())[4], 'thought:third test note');
    await press(page.locator('[data-block="4"]')); await type('Text costs $5 to $10.\n\nBetween.'); await press(tool('Save'));
    assert.equal((await kinds())[2], 'md:Between.');
    await press(page.locator('[data-kind=math]')); await type('$$\\frac{$$'); await press(tool('Save')); assert.match(await page.locator('.editor .error').textContent(), /cannot read/); await press(tool('Cancel'));
    const all = await kinds();
    await press(page.locator('[data-block="5"]')); await press(tool('Remove')); await press(page.locator('.editbar [data-undo]')); assert.deepEqual(await kinds(), all);
    await shot('entry-edit', { fullPage: true }); await narrow();
    await settled();
    // Not public before it is published, and the notes never are.
    assert.equal(github.messages(OPEN).length, 1);
    await press(page.locator('[data-act=publish]'));
    await page.waitForFunction(() => /^Public/.test(document.querySelector('.standing').textContent));
    await settled();
    assert.match(github.files(OPEN)[`${C}writings/test-entry.md`], /Between\./);
    assert.doesNotMatch(JSON.stringify(files(OPEN)), /test note|THOUGHT/);
    await press(page.locator('[data-block="5"]')); await type('Between, changed.'); await press(tool('Save'));
    assert.equal(await page.locator('.standing').textContent(), 'Public, newer changes are not');
    await shot('changed'); await narrow();
    await press(page.locator('[data-act=publish]'));
    await page.waitForFunction(() => document.querySelector('.standing').textContent === 'Public');
    await press(edit); await shot('entry-done', { fullPage: true });
    await press(edit);
    await page.waitForFunction(() => /^Saved/.test(document.querySelector('.editbar .message').textContent), null, { timeout: 9000 }).catch(() => {});
    await page.waitForTimeout(2500);
    assert.match(github.files(OPEN)[`${C}writings/test-entry.md`], /Between, changed/);
    assert.doesNotMatch(JSON.stringify(files(OPEN)), /test note|THOUGHT/);

    /* Without a connection */
    github.fail = () => [0];
    await press(page.locator('[data-block="5"]')); await type('Offline.'); await press(tool('Save'));
    await page.waitForFunction(() => /no connection/.test(document.querySelector('.editbar .message').textContent));
    await shot('offline'); await narrow();
    github.fail = null;
    await page.waitForFunction(() => /^Saved/.test(document.querySelector('.editbar .message').textContent), null, { timeout: 15000 });
    assert.match(github.files(HIDDEN)['writings/test-entry.md'], /Offline\./);
    assert.doesNotMatch(github.files(OPEN)[`${C}writings/test-entry.md`], /Offline\./);
    /* The same text on two devices */
    github.change(HIDDEN, { 'writings/test-entry.md': github.files(HIDDEN)['writings/test-entry.md'].replace('Offline.', 'Theirs.') });
    await press(page.locator('[data-block="5"]')); await type('Mine.'); await press(tool('Save'));
    const other = page.locator('.editbar [data-answer]', { hasText: 'Take the other' });
    await other.waitFor(); await shot('both'); await narrow(); await press(other);
    await page.waitForFunction(() => document.querySelector('[data-block="5"]')?.textContent === 'Theirs.');
    /* Typed, not saved, and the page closed */
    await press(page.locator('[data-block="5"]')); await type('Half a sent');
    await page.reload();
    await page.waitForFunction(() => document.querySelector('.editor textarea')?.value === 'Half a sent');
    await press(tool('Cancel'));
    // The text it belonged to changed meanwhile: what was typed becomes a note.
    await page.evaluate(() => localStorage.setItem('notebook-draft:writings', JSON.stringify({ page: { collection: 'writings', slug: 'test-entry' }, file: 'writings/test-entry.md', block: '5', value: 'Not lost' })));
    await page.reload();
    await note('Not lost'); await press(tool('Cancel'));

    /* The list: order, remove, undo */
    await press(page.locator('.nav [data-list]'));
    await press(page.locator('.entries .add')); await type('Second'); await page.keyboard.press('Enter');
    await ready(); await press(tool('Cancel'));
    await press(page.locator('.nav [data-list]'));
    await shot('list-edit');
    const names = () => page.$$eval('.entries .name', (e) => e.map((x) => x.textContent.trim()));
    assert.deepEqual(await names(), ['Second', 'Test entry']);
    await press(page.locator('.entries .name [data-kind]').first()); await press(tool('Down')); await press(tool('Cancel')); assert.deepEqual(await names(), ['Test entry', 'Second']);
    await press(page.locator('.entries .name [data-kind]').first()); await press(tool('Remove')); assert.deepEqual(await names(), ['Second']);
    await press(page.locator('.editbar [data-undo]')); assert.deepEqual(await names(), ['Test entry', 'Second']);
    await page.goBack(); await page.locator('[data-block]').first().waitFor({ timeout: 3000 }).catch(() => {});
    await page.goto(`${at}/writings/`); await page.locator('.entries .add').waitFor();

    /* Signed in but not editing: unfinished entries are still there */
    await press(edit); assert.deepEqual(await names(), ['Test entry', 'Second']); await shot('list-signed-in');
    await page.goto(`${at}/writings/`); await page.waitForFunction(() => document.querySelectorAll('.entries .name').length === 2);
    await press(edit);

    /* RL Environments & Projects: signed in and editing already */
    await page.goto(`${at}/rl-projects/`);
    await page.locator('.entries .add').waitFor();
    await press(page.locator('.entries .add')); await type('Gridworld'); await page.keyboard.press('Enter');
    await ready(); await press(tool('Cancel'));
    await press(field('md')); await type('$$r = 1$$'); await press(tool('Save')); await shot('project-edit'); await narrow();
    await settled();
    assert.equal(github.files(OPEN)[`${C}rl-projects/gridworld.md`], undefined);
    assert.match(github.files(HIDDEN)['rl-projects/gridworld.md'], /r = 1/);

    /* RL Academy */
    await page.goto(`${at}/rl-academy/`);
    await page.waitForFunction(() => document.documentElement.classList.contains('editing'));
    await shot('academy-map-edit'); await narrow();
    const where = name === 'phone' ? '.map .list' : '.graph';
    const concept = page.locator(`${where} [data-id="td-error"] [data-kind]`);
    if (name === 'desktop') {
      const box = await concept.boundingBox();
      await page.mouse.move(box.x + 5, box.y + 5); await page.mouse.down(); await page.mouse.move(box.x + 205, box.y + 5, { steps: 5 }); await page.mouse.up();
      assert.ok((await concept.boundingBox()).x > box.x + 60, 'dragged');
      await press(page.locator('.editbar [data-undo]'));
      assert.ok(Math.abs((await concept.boundingBox()).x - box.x) < 2);
    }
    await press(concept); await press(tool('Open'));
    await page.locator('[data-concept="td-error"]').waitFor();
    assert.match(page.url(), /rl-academy\/td-error\/$/);
    await press(page.locator('[data-add="@thought"]')); await type('Is this biased?'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.new.thought textarea')?.value === ''); await press(tool('Cancel'));
    const first = page.locator('.step .math').first();
    const steps = await page.locator('.step').count();
    await press(page.locator('.step [data-add="@step"]').first()); await type('a = b'); await press(tool('Save'));
    assert.equal(await page.locator('.step').count(), steps + 1);
    await press(first); await shot('academy-edit'); await narrow(); await press(tool('Cancel'));
    await press(page.locator('.editbar [data-undo]')); assert.equal(await page.locator('.step').count(), steps);
    await settled();
    assert.match(github.files(HIDDEN)['rl-academy/thoughts.yaml'], /Is this biased/);
    assert.doesNotMatch(JSON.stringify(github.files(OPEN)), /Is this biased/);
    const changed = Object.keys(github.files(OPEN)).filter((f) => f.includes('rl-academy') && github.files(OPEN)[f].replace(/^updated: .*$/m, '') !== start[f].replace(/^updated: .*$/m, ''));
    assert.deepEqual(changed, []);
    await press(edit); assert.equal(await page.locator('.thoughts').isVisible().catch(() => false), false);

    /* A new tab on the same device is signed out, and says so */
    const later = await context.newPage();
    await later.goto(`${at}/writings/`, { waitUntil: 'commit' });
    await later.locator('.nav [data-edit-toggle]').click(); // at once, before the script has loaded
    await later.locator('.sign-in [type=password]').waitFor({ timeout: 6000 });
    assert.match(await later.locator('main').innerText(), /unfinished work/);
    if (shots) await later.screenshot({ path: path.join(shots, `${name}-later.png`) });

    assert.deepEqual(wrong, []);
    } catch (e) { await shot('failed'); console.error(name, page.url(), wrong, await page.locator('.editbar').innerText().catch(() => '')); throw e; }
    console.log(name, 'ok', github.messages(OPEN).length, 'public commits');
    await context.close();
  }));
} finally { await browser.close(); server.close(); }
