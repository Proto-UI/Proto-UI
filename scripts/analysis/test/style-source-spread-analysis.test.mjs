import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { createStaticReader, isUnknown } from '../lib/static-public-source.mjs';
import { auditComposition, summarizePrototype } from '../material-composition-lint.mjs';
import { applyMessage } from '../declarative-agent-ui/mapping.mjs';

const slot = `d.feedback.material.declare({version:2, shape:{kind:'rounded-rect',geometry:'style'},source:{kind:'in-app-backdrop'},fallback:{fill:'style',foreground:'style'}}); d.feedback.material.use({intent:'liquid-glass'});`;
const proto = (name, body) =>
  `import {definePrototype,tw} from '@proto.ui/core'; export default definePrototype({name:'${name}',rootSurface:{resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}},setup(d){${body}}});`;

function withFixture(files, fn) {
  const dir = mkdtempSync(resolve(tmpdir(), 'wave10-analysis-'));
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(resolve(dir, name), content);
  }
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const settingsMessage = () =>
  JSON.parse(
    readFileSync(new URL('../declarative-agent-ui/fixtures/settings.json', import.meta.url), 'utf8')
  )[0];

test('static-public-source evaluates variadic tw() and static array spreads', () => {
  withFixture(
    {
      'tokens.ts': `
        import { tw } from '@proto.ui/core';
        const extra = ['text-foreground', 'rounded-md'];
        export const multi = tw('flex', 'bg-background');
        export const spread = tw('flex', ...extra);
      `,
      'dynamic-spread.ts': `
        import { tw } from '@proto.ui/core';
        export function build(more: string[]) {
          return tw('flex', ...more);
        }
        export const result = build(unknownList);
      `,
    },
    (dir) => {
      const reader = createStaticReader(dir);
      assert.equal(reader.exported('tokens.ts', 'multi'), 'flex bg-background');
      assert.equal(reader.exported('tokens.ts', 'spread'), 'flex text-foreground rounded-md');
      assert.equal(isUnknown(reader.exported('dynamic-spread.ts', 'result')), true);
    }
  );
});

test('static-public-source handles spread call args, rest params, and parameter shadowing', () => {
  withFixture(
    {
      'spread-default.ts': `
        function pick(a = 'fallback-a', b = 'fallback-b') {
          return { a, b };
        }
        export function run(args: string[]) {
          return pick(...args);
        }
      `,
      'rest-and-destructured.ts': `
        const paint = 'bg-background';
        function tail(first: string, ...rest: string[]) {
          return { first, rest };
        }
        function fromObj({ paint }: { paint: string }) {
          return paint;
        }
        function fromArr([paint]: string[]) {
          return paint;
        }
        export const staticTail = tail('a', ...['b', 'c']);
        export const staticObj = fromObj({ paint: 'bg-transparent' });
        export const staticArr = fromArr(['bg-transparent']);
        export function shadowedObj(input: unknown) {
          return fromObj(input);
        }
        export function shadowedArr(input: unknown) {
          return fromArr(input);
        }
      `,
    },
    (dir) => {
      const reader = createStaticReader(dir);
      const runFn = reader.exported('spread-default.ts', 'run');
      const spreadOut = reader.invoke(runFn, [reader.unknown(null, 'dynamic')], runFn.node);
      assert.equal(isUnknown(spreadOut.a), true);
      assert.equal(isUnknown(spreadOut.b), true);

      assert.deepEqual(
        { ...reader.exported('rest-and-destructured.ts', 'staticTail') },
        {
          first: 'a',
          rest: ['b', 'c'],
        }
      );
      assert.equal(reader.exported('rest-and-destructured.ts', 'staticObj'), 'bg-transparent');
      assert.equal(reader.exported('rest-and-destructured.ts', 'staticArr'), 'bg-transparent');

      const shadowedObjFn = reader.exported('rest-and-destructured.ts', 'shadowedObj');
      const shadowedObjOut = reader.invoke(
        shadowedObjFn,
        [reader.unknown(null, 'dynamic')],
        shadowedObjFn.node
      );
      assert.equal(isUnknown(shadowedObjOut), true);

      const shadowedArrFn = reader.exported('rest-and-destructured.ts', 'shadowedArr');
      const shadowedArrOut = reader.invoke(
        shadowedArrFn,
        [reader.unknown(null, 'dynamic')],
        shadowedArrFn.node
      );
      assert.equal(isUnknown(shadowedArrOut), true);
    }
  );
});

test('material-composition-lint inspects all style.use arguments including spreads', () => {
  withFixture(
    {
      'parent.ts': proto(
        'parent',
        `d.feedback.style.use(tw('flex'), tw('bg-background', 'text-foreground'));`
      ),
      'child.ts': proto('child', slot),
      'demo.ts': `export default {root:{kind:'proto',prototypeId:'parent',ref:'outer',children:[{kind:'proto',prototypeId:'child',ref:'inner'}]}};`,
    },
    (dir) => {
      const result = auditComposition({
        root: dir,
        entry: 'demo.ts',
        prototypeFiles: [resolve(dir, 'parent.ts'), resolve(dir, 'child.ts')],
      });
      const paintedRisks = result.diagnostics.filter((d) => d.code === 'static-painted-ancestor');
      assert.equal(paintedRisks.length, 1);
      assert.match(paintedRisks[0].reason, /bg-background/);
    }
  );

  withFixture(
    {
      'parent.ts': proto(
        'parent',
        `const extra = d.props.get().style; d.feedback.style.use(tw('flex'), extra);`
      ),
    },
    (dir) => {
      const reader = createStaticReader(dir);
      const summary = summarizePrototype(reader, 'parent.ts');
      assert.equal(summary.styles.length, 1);
      assert.deepEqual(summary.styles[0].tokens, ['flex']);
      assert.ok(
        summary.unknowns.some((u) => u.reason === 'dynamic or unsupported style contribution')
      );
    }
  );
});

test('material-composition-lint shadows outer bindings in destructured params and loop headers', () => {
  withFixture(
    {
      'parent.ts': `
        import { definePrototype, tw } from '@proto.ui/core';
        const paint = 'bg-background';
        function applyWithDestructured(d: any, { paint }: { paint: string }) {
          d.feedback.style.use(tw(paint));
        }
        export default definePrototype({
          name: 'parent',
          setup(d) {
            applyWithDestructured(d, d.props.get());
            for (const paint of ['bg-transparent']) {
              d.feedback.style.use(tw(paint));
            }
          },
        });
      `,
      'child.ts': proto('child', slot),
      'demo.ts': `export default {root:{kind:'proto',prototypeId:'parent',ref:'outer',children:[{kind:'proto',prototypeId:'child',ref:'inner'}]}};`,
    },
    (dir) => {
      const reader = createStaticReader(dir);
      const summary = summarizePrototype(reader, 'parent.ts');
      assert.equal(summary.styles.length, 0);
      assert.ok(
        summary.unknowns.some((u) => u.reason === 'dynamic or unsupported style contribution')
      );
      const result = auditComposition({
        root: dir,
        entry: 'demo.ts',
        prototypeFiles: [resolve(dir, 'parent.ts'), resolve(dir, 'child.ts')],
      });
      assert.equal(
        result.diagnostics.filter((d) => d.code === 'static-painted-ancestor').length,
        0
      );
    }
  );

  withFixture(
    {
      'parent.ts': proto(
        'parent',
        `const paint = 'bg-background'; for (const { paint } of items) { d.feedback.style.use(tw(paint)); } d.feedback.style.use(tw(paint));`
      ),
    },
    (dir) => {
      const reader = createStaticReader(dir);
      const summary = summarizePrototype(reader, 'parent.ts');
      const unconditional = summary.styles.filter((s) => !s.conditional);
      const conditional = summary.styles.filter((s) => s.conditional);
      assert.equal(conditional.length, 0);
      assert.equal(unconditional.length, 1);
      assert.deepEqual(unconditional[0].tokens, ['bg-background']);
    }
  );
});

test('declarative-agent-ui applyMessage rejects extra/multiple keys, inherited ops, and duplicate update IDs', () => {
  const create = settingsMessage();
  const current = applyMessage(null, create);

  assert.throws(
    () =>
      applyMessage(null, {
        version: '1.0',
        createSurface: create.createSurface,
        deleteSurface: { surfaceId: current.surfaceId },
      }),
    /multiple operations/
  );

  assert.throws(
    () =>
      applyMessage(null, {
        version: '1.0',
        createSurface: create.createSurface,
        extra: true,
      }),
    /Unsupported message field: extra/
  );

  const inherited = Object.create({ deleteSurface: { surfaceId: current.surfaceId } });
  inherited.version = '1.0';
  assert.throws(() => applyMessage(current, inherited), /Unsupported message/);

  assert.throws(
    () =>
      applyMessage(current, {
        version: '1.0',
        deleteSurface: { surfaceId: current.surfaceId, extra: true },
      }),
    /Unsupported deleteSurface field: extra/
  );

  assert.throws(
    () =>
      applyMessage(current, {
        version: '1.0',
        updateComponents: {
          surfaceId: current.surfaceId,
          components: [],
          extra: true,
        },
      }),
    /Unsupported updateComponents field: extra/
  );

  assert.throws(
    () =>
      applyMessage(current, {
        version: '1.0',
        updateComponents: {
          surfaceId: current.surfaceId,
          components: [
            { id: 'general', component: 'Text', text: 'First' },
            { id: 'general', component: 'Text', text: 'Second' },
          ],
        },
      }),
    /Component IDs must be explicit and unique/
  );
});

test('static-public-source handles external re-exports, type-only exports, shorthand TDZ, and directory specifiers', () => {
  withFixture(
    {
      'reexport-external.ts': `
        const foo = 'local-secret';
        export { foo } from '@external/pkg';
        export { foo as bar } from './missing';
      `,
      'type-export.ts': `
        const real = 'runtime-value';
        export { real as X };
        export type { X } from '@external/types';
        export { type real as TypeOnly };
      `,
      'shorthand-tdz.ts': `
        export const a = { b };
        const b = 'bg-background';
      `,
      'child.ts': `export const source = 'file';`,
    },
    (dir) => {
      const reader = createStaticReader(dir);
      // 1. Unresolved re-exports must return unknown rather than reading local scope.
      assert.equal(isUnknown(reader.exported('reexport-external.ts', 'foo')), true);
      assert.equal(isUnknown(reader.exported('reexport-external.ts', 'bar')), true);
      // 2. Type-only exports must not clobber runtime exports or register phantom runtime bindings.
      assert.equal(reader.exported('type-export.ts', 'X'), 'runtime-value');
      assert.equal(isUnknown(reader.exported('type-export.ts', 'TypeOnly')), true);
      // 3. Object shorthand properties must enforce the same forward-binding TDZ check as { b: b }.
      assert.equal(isUnknown(reader.exported('shorthand-tdz.ts', 'a')), true);
    }
  );

  // 4. Directory specifiers ('.', './child/') resolve child/index.ts even beside child.ts.
  const dir = mkdtempSync(resolve(tmpdir(), 'wave12-static-dir-'));
  try {
    writeFileSync(resolve(dir, 'child.ts'), `export const which = 'file';\n`);
    const childDir = resolve(dir, 'child');
    writeFileSync(
      resolve(dir, 'index.ts'),
      `import { which as bare } from './child';\nimport { which as dirSlash } from './child/';\nexport const out = { bare, dirSlash };\n`
    );
    mkdirSync(childDir, { recursive: true });
    writeFileSync(resolve(childDir, 'index.ts'), `export const which = 'dir';\n`);
    writeFileSync(
      resolve(childDir, 'leaf.ts'),
      `import { which } from '.';\nexport const fromDot = which;\n`
    );
    const reader = createStaticReader(dir);
    assert.deepEqual({ ...reader.exported('index.ts', 'out') }, { bare: 'file', dirSlash: 'dir' });
    assert.equal(reader.exported('child/leaf.ts', 'fromDot'), 'dir');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
