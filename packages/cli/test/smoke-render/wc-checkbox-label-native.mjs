// Runs the installed Web Component Checkbox and Label in the Chrome of the machine, under a
// policy that allows no inline style except the fixed ones of the adapter.
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join, resolve, sep } from 'node:path';

const [consumerArg, root] = process.argv.slice(2);
assert(consumerArg && root, 'expected the consumer and the repository directories');
const consumer = realpathSync(consumerArg);
const esbuild = createRequire(join(root, 'package.json'))('esbuild');
const { chromium } = createRequire(join(root, 'apps/www/package.json'))('playwright-core');
const executablePath = [
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((path) => existsSync(path));
assert(executablePath, 'no installed Chrome or Chromium');

const entry = `
import * as facade from './proto-ui/components/wc/index.ts';
import { createShadcnCheckboxLabelComposition } from '@proto.ui/prototypes-shadcn/checkbox';
import { setElementAssociations, setElementProps } from '@proto.ui/adapter-web-component';
const pairs = {};
function mount(name, { props = {}, indicator, controlLater = false } = {}) {
  const pair = createShadcnCheckboxLabelComposition();
  const control = new facade.ShadcnCheckboxElement();
  const label = new facade.ShadcnLabelRootElement();
  if (indicator) control.append(new facade.ShadcnCheckboxIndicatorElement());
  if (indicator === false) control.setAttribute('data-pui-no-default-indicator', '');
  const strong = document.createElement('strong');
  strong.textContent = 'Receive ' + name + ' updates';
  label.append(strong);
  setElementProps(control, props);
  setElementProps(label, pair.label.props);
  setElementAssociations(control, pair.control.instanceAssociations);
  setElementAssociations(label, pair.label.instanceAssociations);
  const row = document.createElement('div');
  row.append(...(controlLater ? [label] : [control, label]));
  pairs[name] = { control, label, changes: 0 };
  control.addEventListener('checkedChange', () => pairs[name].changes++);
  document.body.append(row);
}
mount('default');
mount('explicit', { indicator: true });
mount('plain', { indicator: false });
mount('disabled', { props: { disabled: true, defaultChecked: true } });
mount('controlled', { props: { checked: false } });
mount('late', { controlLater: true });
window.pairs = pairs;
`;
const bundle = await esbuild.build({
  absWorkingDir: consumer,
  stdin: { contents: entry, resolveDir: consumer, sourcefile: 'entry.ts', loader: 'ts' },
  bundle: true,
  format: 'esm',
  write: false,
  metafile: true,
  logLevel: 'silent',
});
for (const input of Object.keys(bundle.metafile.inputs)) {
  if (input === 'entry.ts') continue;
  const path = realpathSync(resolve(consumer, input));
  assert(path.startsWith(consumer + sep), `${input} does not come from the installed packages`);
}

const html =
  '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><link rel="stylesheet" href="/src/styles/proto-ui-style.css"><body><script type="module" src="/bundle.js"></script></body>';
const files = new Map([
  ['/', ['text/html', html]],
  ['/bundle.js', ['text/javascript', bundle.outputFiles[0].text]],
  ...['proto-ui-style.css', 'shadcn-theme.css', 'proto-ui-tokens.generated.css'].map((name) => [
    `/src/styles/${name}`,
    ['text/css', readFileSync(join(consumer, 'src/styles', name))],
  ]),
]);
let inlineStyles = "'unsafe-inline'";
const server = createServer((request, response) => {
  const file = files.get(request.url);
  response.writeHead(file ? 200 : 404, {
    'Content-Type': file?.[0] ?? 'text/plain',
    'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self'; style-src-elem 'self' ${inlineStyles}; style-src-attr 'none'; img-src data:`,
  });
  response.end(file?.[1]);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const browser = await chromium.launch({ executablePath, args: ['--disable-dev-shm-usage'] });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  const open = async () => {
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => window.pairs);
  };

  // The adapter adds each style element empty and then fills it.
  await open();
  const styles = await page.locator('style').allTextContents();
  inlineStyles = ['', ...styles]
    .map((text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`)
    .join(' ');
  await open();

  const checkbox = (name) => page.getByRole('checkbox', { name: `Receive ${name} updates` });
  const label = (name) => page.getByText(`Receive ${name} updates`);
  const changes = (name) => page.evaluate((key) => window.pairs[key].changes, name);
  const expectState = async (name, checked, count) => {
    await page.waitForFunction(
      ([key, value]) => window.pairs[key].control.getAttribute('aria-checked') === value,
      [name, String(checked)]
    );
    assert.equal(await changes(name), count, `${name}: number of changes`);
  };

  for (const [name, count] of [
    ['default', 1],
    ['explicit', 1],
    ['plain', 0],
  ]) {
    assert.equal(
      await checkbox(name).locator('proto-ui-shadcn-checkbox-indicator').count(),
      count,
      `${name}: number of Indicators`
    );
  }
  assert.equal(await checkbox('default').evaluate((el) => getComputedStyle(el).flexShrink), '0');

  await label('default').click();
  await expectState('default', true, 1);
  await expectState('explicit', false, 0);
  assert(await checkbox('default').evaluate((el) => el === document.activeElement));
  await page.keyboard.press('Space');
  await expectState('default', false, 2);
  await checkbox('default').click();
  await expectState('default', true, 3);

  await page.evaluate(() => {
    const action = document.createElement('button');
    action.textContent = 'Separate action';
    action.addEventListener('click', () => (window.actions = (window.actions ?? 0) + 1));
    window.pairs.default.label.append(action);
  });
  await page.getByRole('button', { name: 'Separate action' }).click();
  await label('disabled').click();
  await label('controlled').click();
  await expectState('disabled', true, 0);
  await expectState('controlled', false, 1);
  assert.equal(await page.evaluate(() => window.actions), 1);
  await expectState('default', true, 3);

  await label('late').click();
  assert.equal(await changes('late'), 0, 'a Label without its control does nothing');
  await page.evaluate(() => {
    const { control, label } = window.pairs.late;
    label.before(control);
  });
  await checkbox('late').waitFor();
  await label('late').click();
  await expectState('late', true, 1);

  await page.evaluate(() => document.body.replaceChildren());
  await page.waitForTimeout(50);
  assert.deepEqual(errors, [], 'errors on the page');
  console.log('native smoke ok | Checkbox + Label under a strict style policy');
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
