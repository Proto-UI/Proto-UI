import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Window } from 'happy-dom';
import {
  assertDefaultButtonTokens,
  assertStyledButton,
  assertStyledSwitch,
  assertSwitchThumbState,
  loadConsumerStyles,
  unwrapGeneratedTokenLayer,
  unwrapGeneratedThemeSelectionLayer,
} from '../consumer-smoke-css.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const generated = spawnSync(
  process.execPath,
  [
    '--import',
    'tsx',
    '--input-type=module',
    '-e',
    `
  import { renderProtoStyleTokenCss, renderProtoStyleEntryCss, renderPrefixedThemeCss } from './packages/cli/src/services/proto-style-css.ts';
  import { SHADCN_STYLE_TOKENS } from './packages/cli/src/generated/shadcn-style-tokens.ts';
  import { SHADCN_THEME_CSS } from './packages/cli/src/legacy/type.ts';
  console.log(JSON.stringify({
    'proto-ui-style.css': renderProtoStyleEntryCss({themeImport:'./shadcn-theme.css',tokensImport:'./proto-ui-tokens.generated.css'}),
    'shadcn-theme.css': renderPrefixedThemeCss(SHADCN_THEME_CSS),
    'proto-ui-tokens.generated.css': renderProtoStyleTokenCss(SHADCN_STYLE_TOKENS),
  }));
`,
  ],
  { cwd: root, encoding: 'utf8' }
);
assert.equal(generated.status, 0, generated.stderr);
const css = JSON.parse(generated.stdout);
const tokens = css['proto-ui-tokens.generated.css'];
const TRAVEL = 'translate-x-[calc((100%_-_2px)*var(--pui-percentage)/100)]';
const tokenSelector = (token, suffix = '') =>
  `:where([data-pui-style~="${token.replace(/\[/g, '\\[').replace(/\]/g, '\\]')}"])${suffix}`;
const marker = '@layer proto-ui {';
const prefix = tokens.slice(0, tokens.indexOf(marker) + marker.length);
const body = tokens.slice(prefix.length, -2);

test('unwraps only the exact CLI outer layer, preserving all selector/declaration/order bytes', () => {
  assert.equal(unwrapGeneratedTokenLayer(tokens), body);
  assert.ok(body.includes('@keyframes pui-enter'));
  assert.ok(body.includes('@media'));
  const quoted =
    '\n  /* } @layer ignored { */\n  [data-value="{ @layer }"] { content: "}\\\"{"; }\n';
  assert.equal(unwrapGeneratedTokenLayer(`${prefix}${quoted}}\n`), quoted);
});

for (const [name, value] of Object.entries({
  unlayered: body,
  otherLayer: tokens.replace(marker, '@layer other {'),
  noHeader: tokens.slice(tokens.indexOf(marker)),
  siblingBefore: 'body { color: red; }\n' + tokens,
  siblingAfter: tokens + 'body { color: red; }\n',
  secondLayer: tokens + '@layer proto-ui {}\n',
  nestedLayer: `${prefix}\n @layer extra {}\n}\n`,
  nestedImport: `${prefix}\n @import 'other.css';\n}\n`,
  escapedLayer: `${prefix}\n @la\\79 er extra {}\n}\n`,
  disguisedSibling: `${prefix}\n}\nbody { color: red; }\n{\n}\n`,
  unbalanced: `${prefix}\n a { color: red;\n}\n`,
  unclosedComment: `${prefix}\n /* unfinished\n}\n`,
  unclosedQuote: `${prefix}\n a { content: "oops; }\n}\n`,
})) {
  test(`fails closed on ${name}`, () =>
    assert.throws(() => unwrapGeneratedTokenLayer(value), /consumer CSS smoke:/));
}

function fixture(t) {
  const directory = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'consumer-css-test-'));
  const stylesDir = join(directory, 'src', 'styles');
  mkdirSync(stylesDir, { recursive: true });
  for (const [name, value] of Object.entries(css)) writeFileSync(join(stylesDir, name), value);
  const window = new Window();
  t.after(async () => {
    await window.happyDOM.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { directory, stylesDir, window };
}

// Independent recipe expectations from P-SHADCN-SWITCH[-THUMB]-CURRENT-VISUAL-SURFACE.
function switchFixture(document) {
  const element = document.createElement('div');
  element.setAttribute('aria-checked', 'false');
  element.setAttribute(
    'data-pui-style',
    'inline-flex h-[1.15rem] w-8 shrink-0 items-center rounded-full border border-transparent p-0 shadow-xs'
  );
  const thumb = document.createElement('span');
  thumb.setAttribute(
    'data-pui-style',
    'pointer-events-none block size-4 rounded-full bg-background ring-0 ring-offset-0 ' + TRAVEL
  );
  thumb.style.setProperty('--pui-percentage', '0');
  element.appendChild(thumb);
  document.body.appendChild(element);
  return element;
}

test('loads actual complete CLI output, preserves original bytes/hash, and observes structural CSS', (t) => {
  const { directory, stylesDir, window } = fixture(t);
  const element = switchFixture(window.document);
  assert.throws(() => assertStyledSwitch(element, 'zero CSS'), /structural CSS not applied/);
  const result = loadConsumerStyles(window.document, { root: directory });
  assertStyledSwitch(element, 'generated CSS');
  assert.notEqual(window.getComputedStyle(element).position, 'relative');
  assert.equal(
    result.styles[0].textContent,
    unwrapGeneratedThemeSelectionLayer(css['shadcn-theme.css'])
  );
  assert.equal(
    result.styles[1].textContent,
    body.replace(
      /\[data-pui-style~="((?:\\.|[^"\\])*)"\]/g,
      (_selector, value) =>
        `[data-pui-style~="${value.replace(/\[/g, '\\[').replace(/\]/g, '\\]')}"]`
    )
  );
  const manifest = JSON.parse(readFileSync(join(result.evidenceDir, 'manifest.json'), 'utf8'));
  for (const file of manifest.files) {
    const before = readFileSync(join(stylesDir, file.name));
    assert.deepEqual(readFileSync(join(result.evidenceDir, file.name)), before);
    assert.equal(file.sha256, createHash('sha256').update(before).digest('hex'));
    assert.equal(file.bytes, before.length);
  }
  assert.match(
    manifest.limitation,
    /No cascade-layer, selection-paint, width\/layout, paint, or native hit-testing equivalence/
  );
  // Rem declarations are checked above; rendered geometry and motion need a browser.
});

test('rejects theme-only CSS, dropped token CSS and the historical Nova recipe', (t) => {
  const { directory, window } = fixture(t);
  const element = switchFixture(window.document);
  const result = loadConsumerStyles(window.document, { root: directory });
  const tokenSheet = result.styles[1];
  tokenSheet.remove();
  assert.throws(() => assertStyledSwitch(element, 'theme only'), /structural CSS not applied/);
  window.document.head.appendChild(tokenSheet);
  assertStyledSwitch(element, 'restored CSS');
  element.setAttribute(
    'data-pui-style',
    element
      .getAttribute('data-pui-style')
      .replace('h-[1.15rem] w-8', 'relative h-[18.4px] w-[32px]')
      .replace('shadow-xs', '')
  );
  assert.throws(() => assertStyledSwitch(element, 'old Nova'), /current recipe token is missing/);
});

for (const [name, token, from, to] of [
  ['root rem height', 'h-[1.15rem]', 'height: 1.15rem;', 'height: 18.4px;'],
  ['root rem width', 'w-8', 'width: 2rem;', 'width: 32px;'],
  [
    'root shadow size',
    'shadow-xs',
    '0 1px 2px 0 rgb(0 0 0 / 0.05)',
    '0 1px 3px 0 rgb(0 0 0 / 0.1)',
  ],
  ['root shadow application', 'shadow-xs', 'box-shadow:', '--unused-shadow:'],
  ['thumb rem width', 'size-4', 'width: 1rem;', 'width: 16px;'],
  ['thumb rem height', 'size-4', 'height: 1rem;', 'height: 16px;'],
  ['travel', TRAVEL, 'calc((100% - 2px)*var(--pui-percentage)/100)', '14px'],
  ['transform', TRAVEL, 'transform:', '--unused-transform:'],
]) {
  test(`rejects missing or stale ${name} declaration in installed generated CSS`, (t) => {
    const { directory, window } = fixture(t);
    const element = switchFixture(window.document);
    const { styles } = loadConsumerStyles(window.document, { root: directory });
    const text = styles[1].textContent;
    const start = text.indexOf(tokenSelector(token));
    assert.ok(start >= 0);
    const end = text.indexOf('}', start) + 1;
    const rule = text.slice(start, end);
    assert.ok(rule.includes(from));
    styles[1].textContent = text.slice(0, start) + rule.replace(from, to) + text.slice(end);
    assert.throws(() => assertStyledSwitch(element, name), /generated CSS declaration is missing/);
  });
}

test('rejects a missing or unstyled default Thumb', (t) => {
  const { directory, window } = fixture(t);
  const element = switchFixture(window.document);
  loadConsumerStyles(window.document, { root: directory });
  const thumb = element.firstElementChild;
  thumb.removeAttribute('data-pui-style');
  assert.throws(
    () => assertStyledSwitch(element, 'unstyled Thumb'),
    /Thumb structural CSS not applied/
  );
  thumb.remove();
  assert.throws(() => assertStyledSwitch(element, 'missing Thumb'), /Thumb is missing/);
});

for (const [name, mutate] of [
  ['last declaration wins', (rule) => rule.replace('width: 2rem;', 'width: 2rem; width: 99px;')],
  ['duplicate selector', (rule) => rule + rule.replace('width: 2rem;', 'width: 99px;')],
  ['commented rule', (rule) => `/* ${rule} */`],
  ['inactive media', (rule) => `@media (min-width: 99999px) { ${rule} }`],
]) {
  test(`rejects ${name} as evidence for the default width`, (t) => {
    const { directory, window } = fixture(t);
    const element = switchFixture(window.document);
    const { styles } = loadConsumerStyles(window.document, { root: directory });
    const text = styles[1].textContent;
    const start = text.indexOf(':where([data-pui-style~="w-8"])');
    const end = text.indexOf('}', start) + 1;
    styles[1].textContent = text.slice(0, start) + mutate(text.slice(start, end)) + text.slice(end);
    assert.throws(
      () => assertStyledSwitch(element, name),
      /generated CSS (rule|declaration) is missing/
    );
  });
}

test('rejects computed width and shadow-variable overrides', (t) => {
  const { directory, window } = fixture(t);
  const element = switchFixture(window.document);
  loadConsumerStyles(window.document, { root: directory });
  element.style.width = '99px';
  assert.throws(
    () => assertStyledSwitch(element, 'inline width'),
    /computed CSS mismatch: Root width/
  );
  element.style.removeProperty('width');
  element.style.setProperty('--pui-shadow', 'none');
  assert.throws(
    () => assertStyledSwitch(element, 'inline shadow'),
    /computed CSS mismatch: Root shadow variable/
  );
});

test('preserves simple rem computation at a larger root font without claiming layout', (t) => {
  const { directory, window } = fixture(t);
  window.document.documentElement.style.fontSize = '32px';
  const element = switchFixture(window.document);
  loadConsumerStyles(window.document, { root: directory });
  assertStyledSwitch(element, 'root 32px');
});

for (const [name, change] of [
  ['a missing token', (thumb) => thumb.setAttribute('data-pui-style', '')],
  ['a fixed endpoint', (thumb) => thumb.setAttribute('data-pui-style', 'translate-x-0')],
  ['a second axis', (thumb) => thumb.setAttribute('data-pui-style', `${TRAVEL} translate-y-1`)],
  ['a missing percentage', (thumb) => thumb.style.removeProperty('--pui-percentage')],
  ['a stale percentage', (thumb) => thumb.style.setProperty('--pui-percentage', '0')],
  ['an inline translate', (thumb) => thumb.style.setProperty('translate', '14px 0px')],
  ['an inline transform', (thumb) => thumb.style.setProperty('transform', 'scale(2)')],
  ['an inline variable', (thumb) => thumb.style.setProperty('--pui-translate-x', '99px')],
]) {
  test(`rejects ${name} on a checked Switch`, (t) => {
    const { window } = fixture(t);
    const element = switchFixture(window.document);
    const thumb = element.firstElementChild;
    assertSwitchThumbState(element, false, name);
    element.setAttribute('aria-checked', 'true');
    element.setAttribute('data-checked', '');
    assert.throws(() => assertSwitchThumbState(element, true, name), /checked state mismatch/);
    thumb.setAttribute('data-checked', '');
    thumb.style.setProperty('--pui-percentage', '100');
    assertSwitchThumbState(element, true, name);
    assert.throws(() => assertSwitchThumbState(element, false, name), /checked state mismatch/);
    change(thumb);
    assert.throws(
      () => assertSwitchThumbState(element, true, name),
      /effective translate endpoint/
    );
  });
}

for (const [name, token, mutate] of [
  [
    'comment-trivia duplicate',
    'h-[1.15rem]',
    (rule, text) =>
      text + '\n/* appended rule */\n' + rule.replace('height: 1.15rem;', 'height: 99px;'),
  ],
  [
    'earlier important height',
    'h-[1.15rem]',
    (rule, text) =>
      text.replace(
        rule,
        rule.replace('height: 1.15rem;', 'height: 99px !important; height: 1.15rem;')
      ),
  ],
  [
    'uppercase height override',
    'h-[1.15rem]',
    (rule, text) =>
      text.replace(rule, rule.replace('height: 1.15rem;', 'height: 1.15rem; HEIGHT: 99px;')),
  ],
  [
    'important transform',
    TRAVEL,
    (rule, text) =>
      text.replace(rule, rule.replace('transform:', 'transform: scale(99) !important; transform:')),
  ],
]) {
  test(`rejects ${name} through the host CSSOM`, (t) => {
    const { directory, window } = fixture(t);
    const element = switchFixture(window.document);
    const { styles } = loadConsumerStyles(window.document, { root: directory });
    const text = styles[1].textContent;
    const start = text.indexOf(tokenSelector(token));
    const end = text.indexOf('}', start) + 1;
    styles[1].textContent = mutate(text.slice(start, end), text);
    assert.throws(
      () => assertStyledSwitch(element, name),
      /generated CSS (rule|declaration) is missing/
    );
  });
}
