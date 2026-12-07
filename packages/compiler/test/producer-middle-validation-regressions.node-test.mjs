import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { analyzeProtoProgram, createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { validateComponent, verifyGenerated } from '@proto.ui/compiler/targets/validate';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';

const compilerRoot = fileURLToPath(new URL('../', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

async function compileInline(t, files, entryName, publicName) {
  const dir = await mkdtemp(path.join(tmpdir(), `proto-compiler-c2-${publicName}-`));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const paths = [];
  for (const [name, content] of Object.entries(files)) {
    const filePath = path.join(dir, name);
    await writeFile(filePath, content, 'utf8');
    paths.push(filePath);
  }
  const entry = path.join(dir, entryName);
  const tsconfig = path.join(dir, 'tsconfig.json');
  await writeFile(
    tsconfig,
    JSON.stringify({
      compilerOptions: {
        paths: {
          '@proto.ui/core/authoring': [path.join(compilerRoot, 'prelude/authoring.d.ts')],
        },
      },
      files: paths,
    }),
    'utf8'
  );
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    project: tsconfig,
  });
  return {
    entry,
    program,
    analysis: analyzeProtoProgram(program),
    produced: produceComponentIR(program, { fileName: entry, publicName, exportName: 'default' }),
  };
}

test('geometry producer flattens spread array literals when indexing [ ...a, b ][k]', async (t) => {
  const { produced } = await compileInline(
    t,
    {
      'SpreadSvg.proto.ts': `
        import { definePrototype } from '@proto.ui/core/authoring';
        export default definePrototype({
          name: 'spread-svg',
          setup() {
            return (r) => {
              const a = [r.svg.path({ d: 'M0 0' }), r.svg.path({ d: 'M1 1' })] as const;
              const all = [...a, r.svg.circle({ cx: 5, cy: 5, r: 5 })] as const;
              return r.svg.root({ viewBox: '0 0 24 24' }, [all[1], a[0]]);
            };
          },
        });
      `,
    },
    'SpreadSvg.proto.ts',
    'SpreadSvg'
  );
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const svgRoot = produced.component.view;
  assert.equal(svgRoot.kind, 'svg');
  assert.deepEqual(
    svgRoot.children.map((child) => (child.kind === 'svg' ? child.tag : child.kind)),
    ['path', 'path']
  );
});

test('geometry producer accepts string-literal-union locals in SVG attributes', async (t) => {
  const { produced } = await compileInline(
    t,
    {
      'UnionSvgAttr.proto.ts': `
        import { definePrototype } from '@proto.ui/core/authoring';
        export default definePrototype({
          name: 'union-svg-attr',
          setup(def) {
            const props = def.props.define({ round: { type: 'boolean', default: false } });
            return (r) => {
              const cap = r.get(props.round) ? 'round' : 'butt';
              return r.svg.root({ viewBox: '0 0 24 24' }, [
                r.svg.path({ d: 'M0 0', strokeLinecap: cap }),
              ]);
            };
          },
        });
      `,
    },
    'UnionSvgAttr.proto.ts',
    'UnionSvgAttr'
  );
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
});

test('behavior-body producer lowers switch over namespace-imported constant (switch (NS.CONST))', async (t) => {
  const { produced } = await compileInline(
    t,
    {
      'ns.ts': `export const MODE = 'a';`,
      'SwitchNs.proto.ts': `
        import { definePrototype } from '@proto.ui/core/authoring';
        import * as NS from './ns';
        export default definePrototype({
          name: 'switch-ns',
          setup(def) {
            const label = def.derive('label', (): string => {
              switch (NS.MODE) {
                case 'a':
                  return 'alpha';
                default:
                  return 'other';
              }
            });
            return (r) => r.el('div', {}, [r.get(label)]);
          },
        });
      `,
    },
    'SwitchNs.proto.ts',
    'SwitchNs'
  );
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
});

test('input-response frontend allows pure text.fold and text.contains in preventDefault predicates', async (t) => {
  const { analysis, produced } = await compileInline(
    t,
    {
      'TextPredicate.proto.ts': `
        import { definePrototype, text } from '@proto.ui/core/authoring';
        export default definePrototype({
          name: 'text-predicate',
          setup(def) {
            const count = def.state.define('count', { initialize: () => 0 });
            const onKey = def.action('onKey', (run) => {
              run.set(count, run.get(count) + 1);
            });
            def.event.on('key.down', onKey, {
              preventDefault: (_read, facts) => text.contains(text.fold(facts.key), 'enter'),
            });
            return (r) => r.el('button', {}, [r.get(count) === 0 ? 'zero' : 'many']);
          },
        });
      `,
    },
    'TextPredicate.proto.ts',
    'TextPredicate'
  );
  const errors = analysis.diagnostics.filter((d) => d.severity === 'error');
  assert.deepEqual(errors, []);
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
});

test('verifyGenerated accepts controls whose state is observed via def.rule', async (t) => {
  const { produced } = await compileInline(
    t,
    {
      'RuleStateButton.proto.ts': `
        import { definePrototype, tw } from '@proto.ui/core/authoring';
        export default definePrototype({
          name: 'rule-state-button',
          setup(def) {
            const active = def.state.define('active', { initialize: () => false });
            const toggle = def.action('toggle', (run) => {
              run.set(active, !run.get(active));
            });
            def.event.on('press.commit', toggle);
            def.rule({
              when: (read) => read.get(active),
              style: tw('bg-primary'),
            });
            return (r) => r.el('button', {}, ['Toggle']);
          },
        });
      `,
    },
    'RuleStateButton.proto.ts',
    'RuleStateButton'
  );
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const report = verifyGenerated(produced.component);
  assert.equal(report.rejected, false, JSON.stringify(report.findings));
  assert.deepEqual(report.findings, []);
  assert.doesNotThrow(() => validateComponent(produced.component, { verifyGenerated: true }));
});

test('single terminal emit after writing an observed Context provider field uses post-commit sendSignals', async (t) => {
  const { produced } = await compileInline(
    t,
    {
      'ctx.ts': `
        import { createContextKey } from '@proto.ui/core/authoring';
        export const THEME = createContextKey<{ readonly dark: boolean }>('theme');
      `,
      'ProviderEmit.proto.ts': `
        import { definePrototype } from '@proto.ui/core/authoring';
        import { THEME } from './ctx';
        export default definePrototype({
          name: 'provider-emit',
          setup(def) {
            const dark = def.state.define('dark', { initialize: () => false });
            const changed = def.expose.event<boolean>('changed');
            def.context.provide(THEME, (read) => ({ dark: read.get(dark) }));
            const toggle = def.action('toggle', (run) => {
              const next = !run.get(dark);
              run.set(dark, next);
              run.emit(changed, next);
            });
            def.event.on('press.commit', toggle);
            return (r) => r.el('button', {}, ['Switch']);
          },
        });
      `,
    },
    'ProviderEmit.proto.ts',
    'ProviderEmit'
  );
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const wc = emitWebComponents(produced.component);
  // Must go through sendSignals (which checks owner lease.active()) instead of raw dispatchEvent after publish.
  assert.match(wc, /sendSignals\(/);
});
