import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import ts from 'typescript';
import { analyzeProtoFiles, createProtoProgram } from '@proto.ui/compiler/frontend';
import { AUTHORING_DECLARATIONS, produceComponentIR } from '@proto.ui/compiler/producer';
import { analyzeComponent } from '@proto.ui/compiler/middle';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { emitFlutter } from '@proto.ui/compiler/targets/flutter';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { lookupDataType, walkStmts } from '@proto.ui/compiler/ir';
import {
  call,
  factory as f,
  identifier,
  literalNode,
  member,
  property,
} from '../src/emit/typescript-ast.ts';
import {
  createTestTsContext,
  emitBehavior,
  emitDataDecls,
  emitView,
  printStmts,
} from './fixtures/emit-behavior.mjs';

const compiler = fileURLToPath(new URL('../', import.meta.url));

function emitStage1TestModule(component) {
  const unit = analyzeComponent(component, 'react');
  const body = unit.ir;
  const freeze = (value) => call(member(identifier('Object'), 'freeze'), [value]);
  const asConst = (text) =>
    f.createAsExpression(f.createStringLiteral(text), f.createTypeReferenceNode('const'));
  const ctx = createTestTsContext(unit, body, {
    readProp: (p) => {
      const propRead = member(identifier('props'), p.name);
      const dt = lookupDataType(body.types, p.type);
      if (dt?.kind === 'presence')
        return f.createConditionalExpression(
          f.createStrictEquality(propRead, identifier('undefined')),
          undefined,
          freeze(f.createObjectLiteralExpression([property('kind', asConst('omitted'))])),
          undefined,
          freeze(
            f.createObjectLiteralExpression([
              property('kind', asConst('present')),
              property('value', propRead),
            ])
          )
        );
      if (p.default)
        return f.createConditionalExpression(
          f.createStrictInequality(propRead, identifier('undefined')),
          undefined,
          propRead,
          undefined,
          literalNode(p.default)
        );
      return propRead;
    },
    readState: (field) => identifier(`state_${field.binding.name}`),
    readCapture: (field) => identifier(`cap_${field.binding.name}`),
    readContext: (c) => identifier(`ctx_${c.binding.name}`),
    writePlace: (id) =>
      f.createIdentifier(
        `state_${body.fields.find((field) => field.binding.id === id)?.binding.name ?? id}`
      ),
  });
  const viewBindings = {
    read: (id) => `${ctx.fnNames.get(id) ?? id}()`,
    action: (id) => ctx.fnNames.get(id) ?? id,
    renderElement: (n, _a, children) =>
      `\`<${n.tag}>\${[${children().join(', ')}].join("")}</${n.tag}>\``,
    renderSvg: () => '""',
    renderText: (e) => `String(${e})`,
    renderSlot: () => '""',
    renderChild: () => '""',
  };
  const lines = ['export function Panel(props: Record<string, any> = {}): string {'];
  for (const f of body.fields) lines.push(`  let state_${f.binding.name}: any;`);
  // This harness checks the initial render; action/task traces run through real host emitters.
  const fns = body.behaviors
    .filter((b) => b.phase === 'init' || b.phase === 'pure')
    .map((b) => emitBehavior(ctx, b));
  lines.push(printStmts(fns));
  for (const f of body.fields)
    lines.push(`  state_${f.binding.name} = ${ctx.fnNames.get(f.init)}();`);
  lines.push(`  return ${emitView(body.view, viewBindings)};`);
  lines.push('}');
  lines.push(printStmts(emitDataDecls(ctx)));
  return lines.join('\n');
}

async function project(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'proto-source-project-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ type: 'module' }));
  await mkdir(path.join(root, 'node_modules/@proto.ui'), { recursive: true });
  await symlink(compiler, path.join(root, 'node_modules/@proto.ui/compiler'), 'dir');
  return {
    root,
    write: (name, text) => writeFile(path.join(root, name), text),
    lint() {
      return analyzeProtoFiles({
        currentDirectory: root,
        rootNames: ['entry.ts'],
        compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
      });
    },
    produce() {
      const program = createProtoProgram({
        currentDirectory: root,
        rootNames: ['entry.ts'],
        compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
      });
      return produceComponentIR(program, { fileName: 'entry.ts', publicName: 'Panel' });
    },
    async render(result, name, props) {
      assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
      const target = path.join(root, name);
      await writeFile(target, emitStage1TestModule(result.component));
      const { Panel } = await import(pathToFileURL(target).href);
      return Panel(props);
    },
  };
}

test('data literals retain the last computed field and shorthand values', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `
    import { definePrototype, type Presence } from '@proto.ui/core/authoring';
    const VALUE = 'value';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'last-data-field', setup(def) {
      const other = 2;
      const record = def.derive<{ value: number; other: number }>('record', () =>
        ({ value: 1, other, [VALUE]: 3 }));
      const presence = def.derive<Presence<number>>('presence', () =>
        ({ kind: 'present', value: 1, [VALUE]: 4 }));
      const tagged = def.derive<{ kind: 'a'; value: number } | { kind: 'b'; other: string }>('tagged', () =>
        ({ kind: 'a', value: 1, [VALUE]: 5 }));
      const label = def.derive('label', read => {
        const r = read.get(record), p = read.get(presence), t = read.get(tagged);
        if (p.kind === 'present' && t.kind === 'a') {
          return r.value === 3 && r.other === 2 && p.value === 4 && t.value === 5 ? 'last-write' : 'wrong';
        }
        return 'missing';
      });
      return view => view.el('div', {}, [view.get(label)]);
    } });
    `
  );
  assert.equal(await p.render(p.produce(), 'last-data-field.ts', {}), '<div>last-write</div>');
});

test('separators in record fields, discriminants and tags preserve distinct data types', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'separators', setup(def) {
      def.derive<{ 'a:text,b': string }>('single', () => ({ 'a:text,b': 'one' }));
      def.derive<{ a: string; b: string }>('pair', () => ({ a: 'one', b: 'two' }));
      def.derive<{ 'tag:a': 'b' } | { 'tag:a': 'c' }>('inKey', () => ({ 'tag:a': 'b' } as const));
      def.derive<{ tag: 'a:b' } | { tag: 'c' }>('inTag', () => ({ tag: 'a:b' } as const));
      return view => view.el('div', {}, []);
    } });`
  );
  const result = p.produce();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const { types, behaviors } = result.component;
  const typeOf = (name) =>
    lookupDataType(types, behaviors.find((b) => b.binding.name === name).binding.type);
  assert.deepEqual(
    typeOf('single').fields.map((f) => f.name),
    ['a:text,b']
  );
  assert.deepEqual(
    typeOf('pair').fields.map((f) => f.name),
    ['a', 'b']
  );
  assert.equal(typeOf('inKey').discriminant, 'tag:a');
  assert.equal(typeOf('inTag').discriminant, 'tag');
  assert.deepEqual(
    typeOf('inTag').cases.map((arm) => arm.tag),
    ['a:b', 'c']
  );
});

test('aliased closures preserve both widened and literal result types', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'typed-helper', setup(def) {
      const label = () => 'ok' as const;
      const alias = label;
      const wide = def.derive<string>('wide', () => label());
      const exact = def.derive<'ok'>('exact', () => alias());
      return view => view.el('div', {}, [view.get(wide), view.get(exact)]);
    } });`
  );
  const result = p.produce();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const { types, behaviors } = result.component;
  const resultType = (name) => behaviors.find((b) => b.binding.name === name).binding.type;
  assert.equal(resultType('wide'), 'text');
  assert.equal(lookupDataType(types, resultType('exact')).value, 'ok');
  assert.equal(await p.render(result, 'typed-helper.ts', {}), '<div>okok</div>');
});

test('an empty literal spread has no operands to evaluate', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'empty-data', setup(def) {
      const item = def.derive<{}>('item', () => ({ ...{} }));
      def.expose.state('item', item);
      return view => view.el('div', {}, []);
    } });
    `
  );
  const result = p.produce();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.deepEqual(result.component.behaviors[0].body[0].value.fields, []);
});

test('data literal diagnostics identify unreadable entries before missing fields', async (t) => {
  const p = await project(t);
  for (const [literal, message] of [
    ['{ ...{}, ...{ value: 3 } }', 'The compiler cannot read this entry of a data literal.'],
    ['{}', 'The data literal has no value.'],
  ]) {
    const source = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'invalid-data', setup(def) {
  const item = def.derive<{ value: number }>('item', () => (${literal} as { value: number }));
  return view => view.el('div', {}, []);
} });`;
    await p.write('entry.ts', source);
    const result = p.produce();
    assert.equal(result.status, 'unavailable');
    assert.equal(result.diagnostics.length, 1);
    const diagnostic = result.diagnostics[0];
    assert.equal(diagnostic.capabilityKey, 'producer/object');
    assert.equal(diagnostic.message, message);
    const line = source.split('\n')[diagnostic.location.line - 1];
    assert.equal(
      line.slice(
        diagnostic.location.column - 1,
        diagnostic.location.column - 1 + diagnostic.location.length
      ),
      literal === '{}' ? '{}' : '...{ value: 3 }'
    );
  }
});

test('a switch over a static namespace constant lowers without treating it as a record projection', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    const MODE = { value: 'primary' } as const;
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'static-switch', setup(def) {
      const label = def.derive('label', () => {
        switch (MODE.value) {
          case 'primary': return 'First';
          case 'secondary': return 'Second';
          default: return 'Other';
        }
      });
      return view => view.el('div', {}, [view.get(label)]);
    } });
    `
  );
  const result = p.produce();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.equal(await p.render(result, 'panel.ts', {}), '<div>First</div>');
});

test('React preserves an observable read in an empty conditional before a later write', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'empty-observable', setup(def) {
      const props = def.props.define({ flag: { type: 'boolean', default: false } });
      const out = def.state.define<number>('out', { initialize: () => 0 });
      const act = def.action('act', run => {
        if (run.get(props.flag)) {}
        run.set(out, 1);
      });
      def.expose.action('act', act);
      return view => view.el('div', {}, []);
    } });
    `
  );
  const result = p.produce();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const generated = emitReact(result.component);
  // The middle end may place the continuation inside both arms. The input read
  // must survive even though the authored conditional itself has no statements.
  assert.match(generated, /if \(\$inputs\.flag\)/);
});

test('Web Components declares inputs for a parts-only provider projection', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `
    import { createAnatomyFamily, createContextKey, definePrototype } from '@proto.ui/core/authoring';
    const family = createAnatomyFamily('ProviderParts', { roles: { root: {}, item: {} } });
    const count = createContextKey<number>('provider parts count');
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'parts-provider', setup(def) {
      def.anatomy.claim(family, { role: 'root' });
      def.context.consume(count);
      const readCount = def.action('readCount', run =>
        run.anatomy.order.partsOf(family, 'item').length
      );
      def.lifecycle.onCreated(readCount);
      return view => view.el('div', {}, []);
    } });
    `
  );
  const result = p.produce();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const component = result.component;
  const provider = component.behaviors.find((behavior) => behavior.binding.name === 'readCount');
  assert.ok(provider);
  provider.phase = 'pure';
  component.provides.push({
    key: component.keys[0].binding.id,
    fn: provider.binding.id,
    source: provider.binding.source,
  });
  component.created = component.created.filter((entry) => entry !== provider.binding.id);
  validateComponent(component);
  const generated = emitWebComponents(component);
  assert.match(generated, /const \$owner = new LiveInputs\(/);
  assert.match(
    generated,
    /this\.#provide0 = \(\) => \{[^}]*?\$owner\.read\(\)[^}]*?\.partsOf\("item"\)\.length/
  );
  assert.match(
    generated,
    /new ElementProvider\(this, [^,]+, \(\) => \{[\s\S]*?this\.#provide0!\(\)/
  );
});

test('re-exported prototype and imported helper follow the actual source across revisions', async (t) => {
  const p = await project(t);
  await p.write('entry.ts', `export { View as default } from './widget.ts';`);
  await p.write('api.ts', `export { definePrototype as build } from '@proto.ui/core/authoring';`);
  await p.write(
    'widget.ts',
    `import * as proto from './api.ts'; import { decorate as draw } from './helper.ts'; import start from './start.ts';
    export const View = proto.build({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'unrelated-name', setup(owner) {
      const inputs = owner.props.define({ value: { type: 'string', default: '' } }), count = owner.state.define<number>('count', { initialize: start });
      return view => view.el('span', {}, [draw(view.get(inputs.value))]);
    } });`
  );
  await p.write('helper.ts', `export function decorate(text: string) { return 'first ' + text; }`);
  await p.write('start.ts', `export default function () { return 0; }`);
  const first = p.produce();
  assert.equal(await p.render(first, 'first.ts', { value: 'α' }), '<span>first α</span>');
  await p.write('helper.ts', `export function decorate(text: string) { return text + ' 🙂'; }`);
  const next = p.produce();
  assert.equal(await p.render(next, 'next.ts', { value: 'β' }), '<span>β 🙂</span>');
  assert.equal(first.sourceClosure.configurationHash, next.sourceClosure.configurationHash);
  assert.notEqual(first.sourceClosure.digest, next.sourceClosure.digest);
  assert.ok(next.component.behaviors.some((fn) => fn.binding.source.file === 'helper.ts'));
});

test('one immutable helper reads each bound handle independently', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `import { definePrototype, type PropHandle, type ReadContext } from '@proto.ui/core/authoring';
    const select = (prefix: string, handle: PropHandle<string>, read: ReadContext) => prefix + read.get(handle);
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'two-reads', setup(owner) {
      const fields = owner.props.define({ value: { type: 'string', default: '' }, second: { type: 'string', default: 'right' } });
      const second = fields.second;
      const firstLabel = owner.derive('first', read => select('1:', fields.value, read));
      const secondLabel = owner.derive('second', read => select('2:', second, read));
      return view => view.el('span', {}, [view.get(firstLabel), '|', view.get(secondLabel)]);
    } });`
  );
  const compiled = p.produce();
  assert.equal(
    await p.render(compiled, 'pair.ts', { value: 'left' }),
    '<span>1:left|2:right</span>'
  );
  assert.equal(
    await p.render(compiled, 'updated.ts', { value: 'changed' }),
    '<span>1:changed|2:right</span>'
  );
});

test('immutable discriminator aliases retain the payload of each matched argument', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    type Result = { kind: 'ok'; value: string } | { kind: 'err'; error: string };

    function describe(first: Result, second: Result): string {
      const tag = first.kind;
      if (tag === 'err') {
        const other = second.kind;
        switch (other) {
          case 'ok': return first.error + second.value;
          case 'err': return first.error + second.error;
        }
      }
      return first.value;
    }

    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'result-pair', setup(def) {
      const flags = def.props.define({
        left: { type: 'boolean', default: false },
        right: { type: 'boolean', default: false },
      });
      const first = def.state.define<Result>('first', { initialize: read => read.get(flags.left)
        ? { kind: 'ok', value: 'left-ok' } : { kind: 'err', error: 'left-error/' } });
      const second = def.state.define<Result>('second', { initialize: read => read.get(flags.right)
        ? { kind: 'ok', value: 'right-ok' } : { kind: 'err', error: 'right-error' } });
      const label = def.derive('label', read => describe(read.get(first), read.get(second)));
      return view => view.el('span', {}, [view.get(label)]);
    } });`
  );
  const compiled = p.produce();
  for (const [left, right, expected] of [
    [false, true, 'left-error/right-ok'],
    [false, false, 'left-error/right-error'],
    [true, false, 'left-ok'],
    [true, true, 'left-ok'],
  ]) {
    const markup = await p.render(compiled, 'result-pair.ts', { left, right });
    assert.equal(markup, `<span>${expected}</span>`);
  }
});

test('a forwarding entry initializes its sibling exports before publishing the prototype', async (t) => {
  const p = await project(t);
  await p.write('entry.ts', `export { default } from './view.ts'; export { a } from './a.ts';`);
  await p.write(
    'view.ts',
    `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'forward', setup: () => r => r.el('span', {}, ['ready']) });`
  );
  await p.write('a.ts', `import { b } from './b.ts'; export const a: number = b;`);
  await p.write('b.ts', `import { a } from './a.ts'; export const b: number = a;`);
  const result = p.produce();
  assert.equal(result.status, 'unavailable');
  assert.ok(
    result.diagnostics.some(
      (d) =>
        d.location.file.endsWith('b.ts') &&
        d.message.includes('a is read before ./a.ts finishes initializing')
    )
  );
  await p.write('b.ts', `export const b = 1;`);
  assert.equal(await p.render(p.produce(), 'forward.ts', {}), '<span>ready</span>');
});

test('an eager imported constant must be initialized when the module reads it', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `import './a.ts'; import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name:'cyclic', setup(){ return r => r.el('span',{},['visible']); } });`
  );
  await p.write('a.ts', `import { b } from './b.ts'; export const a: number = b;`);
  await p.write('b.ts', `import { a } from './a.ts'; export const b: number = a;`);
  const cyclic = p.produce();
  assert.equal(cyclic.status, 'unavailable');
  assert.ok(
    cyclic.diagnostics.some(
      (d) =>
        /a is read before \.\/a\.ts finishes initializing, in an import cycle/.test(d.message) &&
        d.location.file.endsWith('b.ts')
    )
  );
  await p.write('b.ts', `import './a.ts'; export const b = 1;`);
  assert.equal(await p.render(p.produce(), 'acyclic-read.ts'), '<span>visible</span>');
});

const restrictedDomains = [
  ['a numeric singleton', '1', '1'],
  ['a numeric union alias', '1 | 2', '1'],
  ['a signed numeric singleton', '-1', '-1'],
  ['the true singleton', 'true', 'true'],
  ['the false singleton', 'false', 'false'],
  ['a readonly numeric record field', '{ readonly mode: 1 | 2 }', '{ mode: 1 }'],
  ['a readonly boolean record field', '{ readonly active: true }', '{ active: true }'],
  ['a Presence payload', 'Presence<1 | 2>', "{ kind: 'present', value: 1 }"],
  [
    'a tagged payload',
    "{ kind: 'active'; mode: 1 | 2 } | { kind: 'idle' }",
    "{ kind: 'active', mode: 1 }",
  ],
];

for (const [description, domain, initial] of restrictedDomains) {
  for (const surface of ['state', 'action']) {
    test(`declared ${surface} preserves ${description} as a missing exact-domain capability`, async (t) => {
      const p = await project(t);
      const declaration =
        surface === 'state'
          ? `const value = def.state.define<Domain>('value', { initialize: () => (${initial}) });
           def.expose.state('value', value);`
          : `const change = def.action<[mode: Domain], void>('change', (_run, mode) => {});
           def.expose.action('change', change);`;
      await p.write(
        'entry.ts',
        `
        import { definePrototype, type Presence } from '@proto.ui/core/authoring';
        type Domain = ${domain};
        export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'restricted-domain', setup(def) {
          ${declaration}
          return view => view.el('span', {}, ['visible']);
        } });`
      );
      const result = p.produce();
      assert.equal(
        result.status,
        'unavailable',
        'A valid restricted source domain must not become an unrestricted public scalar.'
      );
      assert.equal(result.component, undefined);
      const diagnostic = result.diagnostics.find(
        (item) => item.capabilityKey === 'producer/value-type'
      );
      assert.ok(diagnostic, JSON.stringify(result.diagnostics));
      assert.equal(diagnostic.category, 'compiler-missing');
      assert.equal(diagnostic.severity, 'info');
      assert.ok(diagnostic.criterion.length);
      assert.ok(diagnostic.trackingRef);
      assert.ok(!result.diagnostics.some((item) => item.capabilityKey?.startsWith('frontend/')));
    });
  }
}

test('an exposed restricted state and its action are never emitted as an unrestricted host number API', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'restricted-action', setup(def) {
      const mode = def.state.define<1 | 2>('mode', { initialize: () => 1 });
      const change = def.action<[mode: 1 | 2], void>('change', (run, value) => run.set(mode, value));
      def.expose.state('mode', mode);
      def.expose.action('change', change);
      return view => view.el('span', {}, ['visible']);
    } });`
  );
  const result = p.produce();
  assert.equal(result.status, 'unavailable');
  assert.equal(result.component, undefined);
  assert.ok(
    result.diagnostics.some(
      (item) =>
        item.capabilityKey === 'producer/value-type' &&
        item.category === 'compiler-missing' &&
        item.severity === 'info'
    )
  );
});

for (const [description, domain, initial, lowered] of [
  ['positive number', 'number', '1', 'number'],
  ['negative number', 'number', '-1', 'number'],
  ['true boolean', 'boolean', 'true', 'bool'],
  ['false boolean', 'boolean', 'false', 'bool'],
  ['the complete boolean union', 'true | false', 'false', 'bool'],
]) {
  test(`ordinary ${description} keeps its complete public scalar domain`, async (t) => {
    const p = await project(t);
    await p.write(
      'entry.ts',
      `
      import { definePrototype } from '@proto.ui/core/authoring';
      type Domain = ${domain};
      export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'complete-domain', setup(def) {
        const value = def.state.define<Domain>('value', { initialize: () => (${initial}) });
        const change = def.action<[next: Domain], void>('change', (run, next) => run.set(value, next));
        def.expose.state('value', value);
        def.expose.action('change', change);
        return view => view.el('span', {}, ['visible']);
      } });`
    );
    const result = p.produce();
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.equal(
      result.component.fields.find((field) => field.kind === 'state').binding.type,
      lowered
    );
    const action = result.component.actions.find((item) => item.name === 'change');
    const behavior = result.component.behaviors.find((item) => item.binding.id === action.fn);
    assert.deepEqual(
      behavior.params.map((item) => item.type),
      [lowered]
    );
    assert.equal(await p.render(result, 'complete-domain.ts'), '<span>visible</span>');
  });
}

test('ordinary signed and boolean setup constants retain primitive contextual uses', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'ordinary-constants', setup() {
      const amount = (-1);
      const enabled = true;
      const disabled = false;
      const negated = !false;
      const plainAlias = enabled;
      const copy: number = amount;
      const alias: boolean = enabled;
      return view => view.el('span', {}, [amount + copy === -2 ? 'matched' : 'wrong', enabled ? 'on' : 'off', disabled ? 'on' : 'off', alias ? 'on' : 'off', negated ? 'on' : 'off', plainAlias ? 'on' : 'off']);
    } });`
  );
  assert.equal(
    await p.render(p.produce(), 'ordinary-constants.ts'),
    '<span>matchedonoffononon</span>'
  );
});

for (const annotation of ['', ': number']) {
  test(`ordinary conditional numeric expressions preserve ${annotation ? 'a number context' : 'inferred values'}`, async (t) => {
    const p = await project(t);
    await p.write(
      'entry.ts',
      `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'ordinary-conditional', setup() {
        const flag: boolean = true;
        const value${annotation} = flag ? 1 : 2;
        return view => view.el('span', {}, [value === 1 ? 'first' : 'second']);
      } });`
    );
    assert.equal(await p.render(p.produce(), 'ordinary-conditional.ts'), '<span>first</span>');
  });
}

test('Option carries business absence as tagged data and compares through equals', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `
  import { definePrototype, equals } from '@proto.ui/core/authoring';
  import type { Option } from '@proto.ui/core/authoring';
  function choose(text: string): Option<string> {
    if (text === '') return { kind: 'none' };
    return { kind: 'some', value: text };
  }
  function describe(selected: Option<string>, empty: Option<string>): string {
    if (equals(selected, empty)) return 'unset';
    if (selected.kind === 'some') return selected.value;
    return 'none';
  }
  export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'option-panel', setup(def) {
    const props = def.props.define({ pick: { type: 'string', default: '' } });
    const selected = def.state.define<Option<string>>('selected', { initialize: read => choose(read.get(props.pick)) });
    const empty = def.state.define<Option<string>>('empty', { initialize: () => ({ kind: 'none' }) });
    const label = def.derive('label', read => describe(read.get(selected), read.get(empty)));
    return view => view.el('span', {}, [view.get(label)]);
  } });`
  );
  const compiled = p.produce();
  assert.equal(await p.render(compiled, 'none.ts', {}), '<span>unset</span>');
  assert.equal(await p.render(compiled, 'some.ts', { pick: 'beta' }), '<span>beta</span>');
});

const pairSource = (comparison) => `
  import { definePrototype, equals } from '@proto.ui/core/authoring';
  type Pair = { left: string; right: string };
  function describe(same: boolean): string {
    if (same) return 'same';
    return 'different';
  }
  export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'pair-equality', setup(def) {
    const props = def.props.define({ a: { type: 'string', default: 'x' }, b: { type: 'string', default: 'x' } });
    const first = def.state.define<Pair>('first', { initialize: read => ({ left: read.get(props.a), right: 'r' }) });
    const second = def.state.define<Pair>('second', { initialize: read => ({ left: read.get(props.b), right: 'r' }) });
    const label = def.derive('label', read => describe(${comparison}));
    return view => view.el('span', {}, [view.get(label)]);
  } });`;

test('composite values compare through equals, not operator identity', async (t) => {
  const p = await project(t);
  await p.write('entry.ts', pairSource('equals(read.get(first), read.get(second))'));
  const compiled = p.produce();
  assert.equal(await p.render(compiled, 'same.ts', { a: 'x', b: 'x' }), '<span>same</span>');
  assert.equal(
    await p.render(compiled, 'different.ts', { a: 'x', b: 'y' }),
    '<span>different</span>'
  );

  await p.write('entry.ts', pairSource('read.get(first) === read.get(second)'));
  const rejected = p.produce();
  assert.equal(rejected.status, 'unavailable');
  assert.deepEqual(
    rejected.diagnostics.map(({ code, ruleId, category }) => ({ code, ruleId, category })),
    [
      {
        code: 'PUI_COMPOSITE_OPERATOR_EQUALITY',
        ruleId: 'proto/composite-value-semantics',
        category: 'source-invalid',
      },
    ]
  );
});

test('assigning to a member of a composite value is source-invalid', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    type Pair = { left: string; right: string };
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'pair-mutation', setup(def) {
      const pair = def.state.define<Pair>('pair', { initialize: () => ({ left: 'l', right: 'r' }) });
      const touch = def.action('touch', (run) => {
        const next = { left: 'changed', right: run.get(pair).right };
        next.left = 'again';
        run.set(pair, next);
      });
      def.expose.action('touch', touch);
      return view => view.el('span', {}, ['pair']);
    } });`
  );
  const rejected = p.produce();
  assert.equal(rejected.status, 'unavailable');
  assert.deepEqual(
    rejected.diagnostics.map(({ code, ruleId }) => ({ code, ruleId })),
    [{ code: 'PUI_COMPOSITE_MUTATION', ruleId: 'proto/composite-value-semantics' }]
  );
});

test('a component that composes itself is source-invalid', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    const Inner = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'inner', setup: () => view =>
      view.el('div', {}, [view.child(Outer, { key: 'outer', props: {} })]) });
    const Outer = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'outer', setup: () => view =>
      view.el('div', {}, [view.child(Inner, { key: 'inner', props: {} })]) });
    export default Outer;`
  );
  assert.deepEqual(
    p.produce().diagnostics.map(({ code, ruleId }) => ({ code, ruleId })),
    [{ code: 'PUI_RENDER_CYCLE', ruleId: 'proto/view' }]
  );
});

test('a setup binding written by a later invocation must be declared state', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'hidden-counter', setup(def) {
      let count = 0;
      const bump = def.action('bump', () => { count = count + 1; });
      def.expose.action('bump', bump);
      return view => view.el('span', {}, ['counter']);
    } });`
  );
  const rejected = p.produce();
  assert.equal(rejected.status, 'unavailable');
  assert.deepEqual(
    rejected.diagnostics.map(({ code, ruleId, category }) => ({ code, ruleId, category })),
    [
      {
        code: 'PUI_PERSISTENT_CAPTURE',
        ruleId: 'proto/persistent-capture-state',
        category: 'source-invalid',
      },
    ]
  );

  await p.write(
    'entry.ts',
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'local-counter', setup(def) {
      const count = def.state.define<number>('count', { initialize: () => 0 });
      const bump = def.action('bump', (run) => { let next = run.get(count); next = next + 1; run.set(count, next); });
      def.expose.action('bump', bump);
      return view => view.el('span', {}, ['counter']);
    } });`
  );
  const local = p.produce();
  assert.equal(local.status, 'unavailable');
  assert.ok(
    local.diagnostics.every((item) => item.category === 'compiler-missing'),
    JSON.stringify(local.diagnostics)
  );
});

test('producer accepts synchronous same-segment setup helpers and rejects escaping helpers, parenthesized writes, destructuring and quoted setup', async (t) => {
  const p = await project(t);
  // 1. A synchronous helper writing a setup-local let runs with setup, so the component is produced.
  await p.write(
    'entry.ts',
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'sync-helper', setup(def) {
      let count = 0;
      function step() { count = count + 1; }
      step();
      return view => view.el('span', {}, ['ok']);
    } });`
  );
  const syncHelper = p.produce();
  assert.equal(syncHelper.status, 'produced', JSON.stringify(syncHelper.diagnostics));

  // 2. Synchronous setup-local helper without mutable let produces IR cleanly.
  await p.write(
    'entry.ts',
    `
    import { definePrototype, type Definition } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'sync-setup-decl', setup(def) {
      function makeLabel(owner: Definition) { return owner.state.define<string>('label', { initialize: () => 'ready' }); }
      const label = makeLabel(def);
      return view => view.el('span', {}, [view.get(label)]);
    } });`
  );
  assert.equal(await p.render(p.produce(), 'sync-setup-decl.ts'), '<span>ready</span>');

  // 3. Setup-local helper that escapes into an action is rejected as PUI_PERSISTENT_CAPTURE.
  await p.write(
    'entry.ts',
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'escaped-helper', setup(def) {
      let count = 0;
      const step = () => { count = count + 1; };
      step();
      const bump = def.action('bump', () => { step(); });
      def.expose.action('bump', bump);
      return view => view.el('span', {}, ['ok']);
    } });`
  );
  const escaped = p.produce();
  assert.equal(escaped.status, 'unavailable');
  assert.deepEqual(
    escaped.diagnostics.map(({ code, ruleId, category }) => ({ code, ruleId, category })),
    [
      {
        code: 'PUI_PERSISTENT_CAPTURE',
        ruleId: 'proto/persistent-capture-state',
        category: 'source-invalid',
      },
    ]
  );

  // 4. Parenthesized (n)-- and quoted 'setup' key are rejected as PUI_PERSISTENT_CAPTURE.
  await p.write(
    'entry.ts',
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'paren-write', 'setup'(def) {
      let n = 0;
      const dec = def.action('dec', () => { (n)--; });
      def.expose.action('dec', dec);
      return view => view.el('span', {}, ['ok']);
    } });`
  );
  const paren = p.produce();
  assert.equal(paren.status, 'unavailable');
  assert.deepEqual(
    paren.diagnostics.map(({ code, ruleId, category }) => ({ code, ruleId, category })),
    [
      {
        code: 'PUI_PERSISTENT_CAPTURE',
        ruleId: 'proto/persistent-capture-state',
        category: 'source-invalid',
      },
    ]
  );

  // 5. Destructured composite member write is rejected as PUI_COMPOSITE_MUTATION.
  await p.write(
    'entry.ts',
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    type Pair = { left: string; right: string };
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'destructured-mutation', setup(def) {
      const pair = def.state.define<Pair>('pair', { initialize: () => ({ left: 'l', right: 'r' }) });
      const touch = def.action('touch', (run) => {
        const next = { left: 'a', right: run.get(pair).right };
        ({ a: next.left } = { a: 'b' });
        run.set(pair, next);
      });
      def.expose.action('touch', touch);
      return view => view.el('span', {}, ['pair']);
    } });`
  );
  const destructured = p.produce();
  assert.equal(destructured.status, 'unavailable');
  assert.deepEqual(
    destructured.diagnostics.map(({ code, ruleId, category }) => ({ code, ruleId, category })),
    [
      {
        code: 'PUI_COMPOSITE_MUTATION',
        ruleId: 'proto/composite-value-semantics',
        category: 'source-invalid',
      },
    ]
  );
});

test('runtime @proto.ui/core/authoring equals matches compiled React structural equality', async (t) => {
  const { equals: runtimeEquals } = await import('../../core/src/authoring.ts');
  const p = await project(t);
  await p.write(
    'entry.ts',
    `
    import { definePrototype, equals, type Presence, type Result } from '@proto.ui/core/authoring';
    type Box = { readonly score: number; readonly label: string };
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'equals-parity', setup(def) {
      const props = def.props.define({
        leftNum: { type: 'number', default: 0 },
        rightNum: { type: 'number', default: 0 },
        leftText: { type: 'string', default: 'a' },
        rightText: { type: 'string', default: 'a' },
        optA: { type: 'string', optional: true },
        optB: { type: 'string', optional: true },
        ok: { type: 'boolean', default: true },
      });
      const recEq = def.derive<string>('recEq', (read) => {
        const a: Box = { score: read.get(props.leftNum), label: read.get(props.leftText) };
        const b: Box = { score: read.get(props.rightNum), label: read.get(props.rightText) };
        return equals(a, b) ? '1' : '0';
      });
      const presEq = def.derive<string>('presEq', (read) => {
        const a: Presence<string> = read.get(props.optA);
        const b: Presence<string> = read.get(props.optB);
        return equals(a, b) ? '1' : '0';
      });
      const resEq = def.derive<string>('resEq', (read) => {
        const a: Result<number, string> = read.get(props.ok)
          ? { kind: 'ok', value: read.get(props.leftNum) }
          : { kind: 'err', error: read.get(props.leftText) };
        const b: Result<number, string> = { kind: 'ok', value: read.get(props.rightNum) };
        return equals(a, b) ? '1' : '0';
      });
      return (view) => view.el('span', {}, [view.get(recEq), ',', view.get(presEq), ',', view.get(resEq)]);
    } });`
  );
  const compiled = p.produce();
  const cases = [
    { leftNum: +0, rightNum: -0, leftText: 'x', rightText: 'x', ok: true },
    { leftNum: NaN, rightNum: NaN, leftText: 'x', rightText: 'x', ok: true },
    { leftNum: 1, rightNum: 1, leftText: 'x', rightText: 'y', optA: 'p', optB: 'p', ok: true },
    { leftNum: 1, rightNum: 1, leftText: 'x', rightText: 'x', optA: 'p', ok: false },
  ];
  for (const [index, input] of cases.entries()) {
    const rendered = await p.render(compiled, `parity-${index}.ts`, input);
    const expectedRec = runtimeEquals(
      { score: input.leftNum, label: input.leftText },
      { score: input.rightNum, label: input.rightText }
    );
    const expectedPres = runtimeEquals(
      input.optA === undefined ? { kind: 'omitted' } : { kind: 'present', value: input.optA },
      input.optB === undefined ? { kind: 'omitted' } : { kind: 'present', value: input.optB }
    );
    const expectedRes = runtimeEquals(
      input.ok ? { kind: 'ok', value: input.leftNum } : { kind: 'err', error: input.leftText },
      { kind: 'ok', value: input.rightNum }
    );
    const expected = `<span>${expectedRec ? '1' : '0'},${expectedPres ? '1' : '0'},${expectedRes ? '1' : '0'}</span>`;
    assert.equal(rendered, expected, `case ${index}`);
  }
});

test('records with a __brand text field compare structurally in runtime equals and compiled React', async (t) => {
  const { equals: runtimeEquals } = await import('../../core/src/authoring.ts');
  const p = await project(t);
  await p.write(
    'entry.ts',
    `
    import { definePrototype, equals } from '@proto.ui/core/authoring';
    type Tag = { readonly __brand: string; readonly debugName: string };
    type Holder = { readonly tag: Tag; readonly count: number };
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'brand-data-parity', setup(def) {
      const props = def.props.define({
        leftBrand: { type: 'string', default: 'ContextKey' },
        rightBrand: { type: 'string', default: 'ContextKey' },
        leftName: { type: 'string', default: 'same' },
        rightName: { type: 'string', default: 'same' },
      });
      const tagEq = def.derive<string>('tagEq', (read) => {
        const a: Tag = { __brand: read.get(props.leftBrand), debugName: read.get(props.leftName) };
        const b: Tag = { __brand: read.get(props.rightBrand), debugName: read.get(props.rightName) };
        return equals(a, b) ? '1' : '0';
      });
      const nestedEq = def.derive<string>('nestedEq', (read) => {
        const a: Holder = { tag: { __brand: read.get(props.leftBrand), debugName: read.get(props.leftName) }, count: 1 };
        const b: Holder = { tag: { __brand: read.get(props.rightBrand), debugName: read.get(props.rightName) }, count: 1 };
        return equals(a, b) ? '1' : '0';
      });
      return (view) => view.el('span', {}, [view.get(tagEq), ',', view.get(nestedEq)]);
    } });`
  );
  const compiled = p.produce();
  assert.equal(compiled.status, 'produced', JSON.stringify(compiled.diagnostics));
  const cases = [
    { leftBrand: 'ContextKey', rightBrand: 'ContextKey', leftName: 'same', rightName: 'same' },
    { leftBrand: 'ContextKey', rightBrand: 'ContextKey', leftName: 'same', rightName: 'other' },
    {
      leftBrand: 'AnatomyFamily',
      rightBrand: 'AnatomyFamily',
      leftName: 'card',
      rightName: 'card',
    },
    { leftBrand: 'ContextKey', rightBrand: 'AnatomyFamily', leftName: 'card', rightName: 'card' },
  ];
  const outputs = [];
  for (const [index, input] of cases.entries()) {
    const rendered = await p.render(compiled, `brand-${index}.ts`, input);
    const tag = (side) => ({ __brand: input[`${side}Brand`], debugName: input[`${side}Name`] });
    const expectedTag = runtimeEquals(tag('left'), tag('right'));
    const expectedNested = runtimeEquals(
      { tag: tag('left'), count: 1 },
      { tag: tag('right'), count: 1 }
    );
    assert.equal(
      rendered,
      `<span>${expectedTag ? '1' : '0'},${expectedNested ? '1' : '0'}</span>`,
      `case ${index}`
    );
    outputs.push(rendered);
  }
  // Same content is equal and differing fields are unequal on both paths.
  assert.deepEqual(outputs, [
    '<span>1,1</span>',
    '<span>0,0</span>',
    '<span>1,1</span>',
    '<span>0,0</span>',
  ]);
});

const VALUE_RULES = ['proto/persistent-capture-state', 'proto/composite-value-semantics'];
const valueFindings = (diagnostics) =>
  diagnostics
    .filter((item) => VALUE_RULES.includes(item.ruleId))
    .map(({ code, ruleId, category, criterion, message, location }) => ({
      code,
      ruleId,
      category,
      criterion,
      message,
      file: path.basename(location.file),
      line: location.line,
    }));

// Lint and producer must agree on every value-rule finding for the same source.
async function valueRuleParity(p, files) {
  for (const [name, text] of Object.entries(files)) await p.write(name, text);
  const linted = valueFindings(p.lint().diagnostics);
  const produced = p.produce();
  assert.deepEqual(valueFindings(produced.diagnostics ?? []), linted);
  return linted;
}

test('persistent-capture findings name the binding, writer and reader, and survive renames and helper moves', async (t) => {
  const p = await project(t);
  const migration = 'Declare it with def.state.define and write it through run.set or task.set.';
  const viewReader = await valueRuleParity(p, {
    'entry.ts': `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'view-reader', setup(def) {
  let label = 'ready';
  const rename = def.action('rename', () => { label = 'renamed'; });
  def.expose.action('rename', rename);
  return (view) => view.el('span', {}, [label]);
} });`,
  });
  assert.deepEqual(viewReader, [
    {
      code: 'PUI_PERSISTENT_CAPTURE',
      ruleId: 'proto/persistent-capture-state',
      category: 'source-invalid',
      criterion: ['C-COMPILER-FOUNDATION-0001-CAPTURES'],
      message: `Setup binding "label" is written by action "rename" and read by the view, so it outlives one synchronous segment. ${migration}`,
      file: 'entry.ts',
      line: 4,
    },
  ]);

  const counter = (name) => `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'counter', setup(def) {
  let ${name} = 0;
  const bump = def.action('bump', () => { ${name} = ${name} + 1; });
  def.expose.action('bump', bump);
  return (view) => view.el('span', {}, ['counter']);
} });`;
  const clicks = await valueRuleParity(p, { 'entry.ts': counter('clicks') });
  const taps = await valueRuleParity(p, { 'entry.ts': counter('taps') });
  assert.equal(clicks.length, 1);
  assert.match(
    clicks[0].message,
    /^Setup binding "clicks" is written by action "bump" and read by its next invocation/
  );
  assert.deepEqual(
    taps,
    clicks.map((item) => ({ ...item, message: item.message.replace('"clicks"', '"taps"') }))
  );

  // A destructuring write that also assigns an action-local names the captured binding.
  for (const targets of ['[local, saved]', '[saved, local]']) {
    const mixed = await valueRuleParity(p, {
      'entry.ts': `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'mixed-destructuring', setup(def) {
  let saved = 0;
  const save = def.action('save', () => { let local = 0; ${targets} = [1, 2]; local = local + saved; });
  def.expose.action('save', save);
  return (view) => view.el('span', {}, ['saved']);
} });`,
    });
    assert.deepEqual(
      mixed.map(({ code, line, message }) => ({ code, line, message })),
      [
        {
          code: 'PUI_PERSISTENT_CAPTURE',
          line: 4,
          message: `Setup binding "saved" is written by action "save" and read by its next invocation, so it outlives one synchronous segment. ${migration}`,
        },
      ],
      targets
    );
  }

  // Moving the writer into an imported helper keeps the finding on the moved binding.
  const moved = await valueRuleParity(p, {
    'counter.ts': `let total = 0;
export function add(): void { total = total + 1; }
export function read(): number { return total; }`,
    'entry.ts': `import { definePrototype } from '@proto.ui/core/authoring';
import { add } from './counter.ts';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'moved-writer', setup(def) {
  const bump = def.action('bump', () => { add(); });
  def.expose.action('bump', bump);
  return (view) => view.el('span', {}, ['counter']);
} });`,
  });
  assert.deepEqual(
    moved.map(({ code, file, line, message }) => ({ code, file, line, message })),
    [
      {
        code: 'PUI_PERSISTENT_CAPTURE',
        file: 'counter.ts',
        line: 2,
        message: `Module binding "total" is written by function "add" and read by function "read", so it outlives one synchronous segment. ${migration}`,
      },
    ]
  );
});

test('task-local bindings across awaits and handle operator equality pass both value rules', async (t) => {
  const p = await project(t);
  const taskLocal = await valueRuleParity(p, {
    'entry.ts': `import { declareExtern, definePrototype } from '@proto.ui/core/authoring';
const load = declareExtern<[id: string], string>({ name: 'fixture.load', effect: 'after-state-commit', lifetime: 'task', async: true, targets: ['react', 'gpui'] });
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'task-local', setup(def) {
  const shown = def.state.define<string>('shown', { initialize: () => '' });
  const read = def.task<[id: string], void>('read', { policy: 'latest' }, async (task, id) => {
    let acc = 'start';
    acc = acc + (await task.await(load, id));
    acc = acc + (await task.await(load, id));
    task.set(shown, acc);
  });
  const go = def.action('go', (run) => { run.start(read, 'a'); });
  def.expose.action('go', go);
  return (view) => view.el('span', {}, [view.get(shown)]);
} });`,
  });
  assert.deepEqual(taskLocal, []);

  const handles = await valueRuleParity(p, {
    'entry.ts': `import { definePrototype } from '@proto.ui/core/authoring';
type Pair = { readonly left: string };
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'handle-equality', setup(def) {
  const props = def.props.define({ a: { type: 'number', default: 1 }, b: { type: 'string', default: 'x' } });
  const first = def.state.define<number>('first', { initialize: () => 0 });
  const second = def.state.define<number>('second', { initialize: () => 0 });
  const sameHandle = first === second;
  const scalars = def.derive<string>('scalars', (read) => (read.get(props.a) === 1 && read.get(props.b) === 'x' ? 'y' : 'n'));
  const records = def.derive<string>('records', (read) => {
    const x: Pair = { left: read.get(props.b) };
    const y: Pair = { left: read.get(props.b) };
    return x === y ? 'y' : 'n';
  });
  return (view) => view.el('span', {}, [view.get(scalars), view.get(records), sameHandle ? 's' : 'd']);
} });`,
  });
  // Only the record comparison is a value-rule finding; handle and scalar === are not.
  assert.deepEqual(
    handles.map(({ code, line, criterion }) => ({ code, line, criterion })),
    [
      {
        code: 'PUI_COMPOSITE_OPERATOR_EQUALITY',
        line: 12,
        criterion: ['C-COMPILER-FOUNDATION-0001-VALUES', 'C-COMPILER-FOUNDATION-0001-EQUALITY'],
      },
    ]
  );
});

test('producer matches lint on aliased/cast sync helpers, non-null/as write wrappers, for-let, cross-file setup and non-Proto objects', async (t) => {
  const p = await project(t);
  // 1. An aliased and cast synchronous helper writing a setup-local let (including (n)++) runs with setup.
  await p.write(
    'entry.ts',
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'sync-alias-cast', setup(def) {
      let n = 0;
      function bump() { (n)++; }
      const step = bump;
      step();
      (bump as () => void)();
      return view => view.el('span', {}, ['ok']);
    } });`
  );
  const aliasCast = p.produce();
  assert.equal(aliasCast.status, 'produced', JSON.stringify(aliasCast.diagnostics));

  // 2. Non-null and `as` write wrappers report source-invalid instead of compiler-missing.
  for (const [label, body, expectedCode, expectedRule] of [
    [
      'non-null-assign',
      `let n: number | undefined = 0;
       const act = def.action('act', () => { n! = 1; });
       def.expose.action('act', act);`,
      'PUI_PERSISTENT_CAPTURE',
      'proto/persistent-capture-state',
    ],
    [
      'non-null-inc',
      `let n: number | undefined = 0;
       const act = def.action('act', () => { n!++; });
       def.expose.action('act', act);`,
      'PUI_PERSISTENT_CAPTURE',
      'proto/persistent-capture-state',
    ],
    [
      'as-member-inc',
      `type Box = { x: number };
       const box = def.state.define<Box>('box', { initialize: () => ({ x: 1 }) });
       const act = def.action('act', (run) => { const next = { x: run.get(box).x }; (next.x as number)++; run.set(box, next); });
       def.expose.action('act', act);`,
      'PUI_COMPOSITE_MUTATION',
      'proto/composite-value-semantics',
    ],
    [
      'non-null-member-inc',
      `type Box = { x?: number };
       const act = def.action('act', () => { const next: Box = { x: 1 }; next.x!++; });
       def.expose.action('act', act);`,
      'PUI_COMPOSITE_MUTATION',
      'proto/composite-value-semantics',
    ],
    [
      'for-let-capture',
      `for (let i = 0; i < 1; i++) {
         const act = def.action('act', () => { i++; });
         def.expose.action('act', act);
       }`,
      'PUI_PERSISTENT_CAPTURE',
      'proto/persistent-capture-state',
    ],
  ]) {
    await p.write(
      'entry.ts',
      `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: '${label}', setup(def) {
        ${body}
        return view => view.el('span', {}, ['ok']);
      } });`
    );
    const res = p.produce();
    assert.equal(res.status, 'unavailable', label);
    assert.deepEqual(
      res.diagnostics.map(({ code, ruleId, category }) => ({ code, ruleId, category })),
      [{ code: expectedCode, ruleId: expectedRule, category: 'source-invalid' }],
      label
    );
  }

  // 3. Cross-file imported setup is rejected as PUI_PERSISTENT_CAPTURE.
  await p.write(
    'imported-setup.ts',
    `
    import type { Definition } from '@proto.ui/core/authoring';
    export function sharedSetup(def: Definition) {
      let count = 0;
      const act = def.action('act', () => { count++; });
      def.expose.action('act', act);
      return (view: any) => view.el('span', {}, ['ok']);
    }`
  );
  await p.write(
    'entry.ts',
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    import { sharedSetup } from './imported-setup';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'imported-setup', setup: sharedSetup });`
  );
  const crossFile = p.produce();
  assert.equal(crossFile.status, 'unavailable');
  assert.deepEqual(
    crossFile.diagnostics.map(({ code, ruleId, category }) => ({ code, ruleId, category })),
    [
      {
        code: 'PUI_PERSISTENT_CAPTURE',
        ruleId: 'proto/persistent-capture-state',
        category: 'source-invalid',
      },
    ]
  );

  // 4. Ordinary non-Proto exported object with setup() beside definePrototype compiles cleanly.
  await p.write(
    'entry.ts',
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export const unrelated = {
      setup() {
        let hits = 0;
        const inc = () => { hits += 1; };
        return { inc };
      },
    };
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'beside-plain-setup', setup(def) {
      const label = def.state.define<string>('label', { initialize: () => 'clean' });
      return view => view.el('span', {}, [view.get(label)]);
    } });`
  );
  assert.equal(await p.render(p.produce(), 'beside-plain-setup.ts'), '<span>clean</span>');
});

test('multi-component production preserves unique child names, exported context keys, and cwd-relative spans', () => {
  const pkgRoot = path.resolve(import.meta.dirname, '..');
  const entryPath = path.join(
    pkgRoot,
    'test/fixtures/authoring-sync-retirement/owner.proto.ts.txt'
  );
  const program = createProtoProgram({
    rootNames: [entryPath],
    currentDirectory: pkgRoot,
    project: path.join(pkgRoot, 'test/fixtures/authoring-sync-retirement/tsconfig.json'),
  });
  const res = produceComponentIR(program, { fileName: entryPath });
  assert.equal(res.status, 'produced', JSON.stringify(res.diagnostics));
  const ir = res.component;
  assert.equal(ir.name, 'Owner');
  assert.equal(ir.source.file, 'test/fixtures/authoring-sync-retirement/owner.proto.ts.txt');
  const childIds = ir.components.map((c) => c.id);
  const childNames = ir.components.map((c) => c.name);
  assert.equal(new Set([ir.id, ...childIds]).size, 1 + childIds.length);
  assert.ok(childNames.includes('SyncLeaf') && childNames.includes('SyncBranch'));
  assert.deepEqual(
    ir.keys.map((k) => ({ name: k.binding.name, exportName: k.exportName })),
    [
      { name: 'SYNC_TONE', exportName: 'SYNC_TONE' },
      { name: 'BRANCH_CHOICE', exportName: 'BRANCH_CHOICE' },
    ]
  );
});

test('live child aliases skip erased exports and occupied component ids', async (t) => {
  const p = await project(t);
  await p.write(
    'impl.ts',
    `import { definePrototype } from '@proto.ui/core/authoring';
    const Panel_1 = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'first', setup: () => view => view.el('i', {}, []) });
    export const Leaf = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'second', setup: () => view => view.el('span', {}, []) });
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'owner', setup() {
      return view => view.el('div', {}, [
        view.child(Panel_1, { key: 'first', props: {} }),
        view.child(Leaf, { key: 'second', props: {} }),
      ]);
    } });`
  );
  await p.write(
    'entry.ts',
    `export type { Leaf as TypePanel } from './impl';
    export { default, Leaf as Panel } from './impl';`
  );
  const result = p.produce();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const { id, components, view } = result.component;
  assert.equal(id, 'Panel');
  assert.deepEqual(
    components.map((child) => [child.name, child.id]),
    [
      ['Panel_1', 'Panel_1'],
      ['Panel', 'Panel_2'],
    ]
  );
  assert.deepEqual(
    view.children.map((child) => child.component),
    ['Panel_1', 'Panel_2']
  );
});

test('void TaskContext and ActionContext helpers specialize cleanly and preserve early returns', async (t) => {
  const pkgRoot = path.resolve(import.meta.dirname, '..');
  const fixturePath = path.join(
    pkgRoot,
    'test/fixtures/authoring-task-helper/task-helper.proto.ts.txt'
  );
  const program = createProtoProgram({
    rootNames: [fixturePath],
    currentDirectory: pkgRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const res = produceComponentIR(program, {
    fileName: fixturePath,
    publicName: 'TaskHelperTransaction',
  });
  assert.equal(res.status, 'produced', JSON.stringify(res.diagnostics));
  const ir = res.component;
  const copy = ir.behaviors.find((b) => b.binding.name === 'copy' && b.phase === 'task');
  assert.ok(copy);
  const invoke = copy.body.find((s) => s.kind === 'call' && s.effect === 'invoke');
  assert.ok(invoke && invoke.kind === 'call');
  const helper = ir.behaviors.find((b) => b.binding.id === invoke.fn);
  assert.ok(helper);
  assert.equal(helper.phase, 'action');
  assert.equal(helper.binding.name, 'writeChoice');
  assert.deepEqual(
    helper.params.map((p) => p.name),
    ['first', 'last', 'early']
  );

  const unit = analyzeComponent(ir, 'react');
  const copyAfter = unit.ir.behaviors.find((b) => b.binding.id === copy.binding.id);
  const callsAfter = [];
  walkStmts(copyAfter.body, (statement) => {
    if (statement.kind === 'call' && (!statement.effect || statement.effect === 'invoke'))
      callsAfter.push(statement.fn);
  });
  assert.ok(
    !callsAfter.includes(helper.binding.id),
    'early-return helper shares the task segment after expansion'
  );
  const bodyAnalysis = unit.bodies.get(ir.id);
  assert.ok(
    !bodyAnalysis?.reachedBehaviors.has(helper.binding.id),
    'expanded private helper no longer needs its own entry'
  );
  const msgField = ir.fields.find((f) => f.binding.name === 'message');
  assert.ok(
    msgField && bodyAnalysis?.behaviors.get(copy.binding.id)?.writes.has(msgField.binding.id)
  );

  const p = await project(t);
  await p.write(
    'entry.ts',
    `import { definePrototype, tw, type ActionContext, type PropHandle, type StateHandle } from '@proto.ui/core/authoring';
    function maybeWrite(run: ActionContext, locked: PropHandle<boolean>, shown: StateHandle<string>): void {
      if (run.get(locked)) return;
      run.set(shown, 'done');
    }
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, name: 'action-helper-guard', setup(def) {
      const props = def.props.define({ locked: { type: 'boolean', default: false } });
      const shown = def.state.define<string>('shown', { initialize: () => 'idle' });
      const press = def.action('press', (run) => { maybeWrite(run, props.locked, shown); });
      def.event.on('press.commit', press);
      return (renderer) => renderer.el('button', { style: tw('go') }, [renderer.get(shown)]);
    } });`
  );
  const actRes = p.produce();
  assert.equal(actRes.status, 'produced', JSON.stringify(actRes.diagnostics));
  const pressFn = actRes.component.behaviors.find(
    (b) => b.binding.name === 'press' && b.phase === 'action'
  );
  const actInvoke = pressFn?.body.find((s) => s.kind === 'call' && s.effect === 'invoke');
  assert.ok(actInvoke && actInvoke.kind === 'call');
  const maybeHelper = actRes.component.behaviors.find((b) => b.binding.id === actInvoke.fn);
  assert.equal(maybeHelper?.phase, 'action');
  assert.equal(maybeHelper?.binding.name, 'maybeWrite');
  assert.equal(maybeHelper?.params.length, 0);
});

test('exposed names follow the runtime expose contract, and aliases of one hook install once', async (t) => {
  const p = await project(t);
  const source = (body) => `
    import { asFocusable, defineAsHook, definePrototype, type Definition } from '@proto.ui/core/authoring';
    declare const dynamic: string;
    const BUMPED = 'bumped';
    function flag(name: string) {
      return defineAsHook({ name, setup(d) { const v = d.state.define<boolean>(name, { initialize: () => false }); d.expose.state(name, v); return v; } });
    }
    const left = flag('left'), again = left;
    const twice = defineAsHook({ name: 'twice', setup(d) { d.expose.event('t'); d.expose.event('t'); } });
    const outer = defineAsHook({ name: 'outer', setup() { again(); } });
    const base = { name: 'spread' };
    const spread = defineAsHook({ ...base, setup(d) { d.expose.event('count'); } });
    const early = defineAsHook({ name: 'early', setup(d) { d.expose.event('early'); return; d.expose.event('late'); } });
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, name: 'exposed', setup(def) {
      const count = def.state.define<number>('count', { initialize: () => 0 });
      const bump = def.action('bump', (run) => run.set(count, run.get(count) + 1));
      const focus = asFocusable();
      ${body}
      return (view) => view.el('span', {}, ['x']);
    } });`;
  await p.write(
    'entry.ts',
    source(
      `def.expose.state('count', count); def.expose.action(BUMPED, bump); left(); again(); outer(); early(); def.expose.event(' '); def.expose.method('focusSelf', focus.focusSelf);`
    )
  );
  const accepted = p.produce();
  assert.equal(accepted.status, 'produced', JSON.stringify(accepted.diagnostics));
  const { projections, actions, signals, capabilities } = accepted.component;
  assert.deepEqual(
    [projections.map((x) => x.name), actions.map((x) => x.name), signals.map((x) => x.name)],
    [['count', 'left'], ['bumped'], ['early', ' ']]
  );
  const clash = structuredClone(accepted.component);
  clash.capabilities.find((c) => c.kind === 'focus').meta.command = 'count';
  assert.throws(() => validateComponent(clash), /"count" is empty or not unique/);
  assert.equal(capabilities.find((c) => c.kind === 'focus').meta.command, 'focusSelf');

  for (const [body, code] of [
    [`def.expose.event<string>('');`, 'PUI_EXPOSE_KEY'],
    [`def.expose.state('count', count); def.expose.action('count', bump);`, 'PUI_EXPOSE_KEY'],
    ['twice();', 'PUI_EXPOSE_KEY'],
    ['def.expose.event<string>(dynamic);', 'PUI_COMPILER_MISSING'],
    // The spread names the hook, as at runtime.
    [`def.expose.state('count', count); spread();`, 'PUI_EXPOSE_KEY'],
    [
      `def.expose.method('focusSelf', focus.focusSelf); def.expose.method('focus', focus.focusSelf);`,
      'PUI_COMPILER_MISSING',
    ],
  ]) {
    await p.write('entry.ts', source(body));
    const rejected = p.produce();
    assert.equal(rejected.status, 'unavailable', body);
    assert.deepEqual(
      rejected.diagnostics.map((d) => [d.code, d.category]),
      [[code, code === 'PUI_EXPOSE_KEY' ? 'source-invalid' : 'compiler-missing']],
      body
    );
  }
});

test('authoring options read as the runtime builds them, else the compiler says it cannot read them', async (t) => {
  const p = await project(t);
  const source = (body) => `
    import { createAnatomyFamily, declareExtern, defineAsHook, definePrototype, tw, type Definition, type Renderer, type ScrollSample } from '@proto.ui/core/authoring';
    declare const dynamic: string;
    const label = { type: 'string', default: 'a' } as const, num = { type: 'number', default: 1 } as const;
    const SERIAL = { policy: 'serial' } as const, init = { initialize: () => 0 };
    // Each factory call declares its own extern; a setup runs in the scope it closes over.
    function useLoader(hook: string, loader: string, targets: ('react' | 'gpui')[] = ['react']) {
      const load = declareExtern<[], number>({ name: loader, effect: 'after-state-commit', lifetime: 'task', async: true, targets });
      return defineAsHook({ name: hook, setup(d) { d.task('fetch', { policy: 'latest' }, async (t) => { await t.await(load); }); } });
    }
    const useA = useLoader('a', 'a.load'), useB = useLoader('b', 'b.load'), useC = useLoader('c', 'a.load', ['react', 'gpui']);
    const made = (tag: string) => (d: Definition) => { d.expose.event<string>(tag); }, useMade = defineAsHook({ name: 'made', setup: made('made') });
    const bad = createAnatomyFamily('bad', { roles: { root: { states: { open: undefined } } } } as never);
    const SPAN = { tabIndex: 0 }, KID = { key: 'k', props: {} }, PATH = { d: 'M0 0' };
    function mark(this: void, n: number) { if (n > 0) return 'y'; return 'n'; }
    function box(this: void, v: Renderer, o: { tabIndex: number }) { return v.el('span', o, [mark(o.tabIndex)]); }
    const row = (v: Renderer, ...kids: string[]) => v.el('section', {}, [kids.length === 2 ? 'two' : 'no']);
    const Kid = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'kid', setup: () => (view) => view.el('i', {}, ['k']) }), kid = (v: Renderer) => v.child(Kid, KID), kids = (v: Renderer) => kid(v);
    const SCROLL = { mode: 'vertical' } as const, useBag = defineAsHook({ name: 'bag', setup(d) { const base = { a: d.state.define<number>('a', init) }; return { ...base, ...undefined, ...null, ...(void 0) }; } });
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, name: 'opts', setup(def) {
      ${body}
      return (view) => { const svg = view.svg; return view.el('span', SPAN, ['x', kids(view), svg.root({ viewBox: '0 0 1 1' }, [svg.path(PATH)]), box(view, { tabIndex: 1 })]); };
    } });`;
  await p.write(
    'entry.ts',
    source(`def.props.define({ label, size: { ...num, default: 2 } }); def.state.define<number>('n', init); def.task('load', SERIAL, async () => {}); useA(); useB(); useC(); useMade();
    const O = { ...SCROLL, ...null, ...(undefined as { mode?: 'vertical' } | undefined), preserveAnchor: true, onSample: def.action<[ScrollSample], void>('on', () => {}) }; def.expose.action('on', O.onSample); def.view.scroll(O);
    const bag = useBag(); def.expose.state('bagged', bag.a);`)
  );
  const accepted = p.produce();
  assert.equal(accepted.status, 'produced', JSON.stringify(accepted.diagnostics));
  validateComponent(accepted.component);
  const { props, tasks, externs, signals, capabilities, projections, fields, actions, view } =
    accepted.component;
  assert.deepEqual(
    [
      props.map((x) => [x.name, x.type, x.default.kind]),
      tasks.map((x) => x.policy),
      externs.map((x) => [x.name, ...x.targets]),
      signals.map((x) => x.name),
    ],
    [
      [
        ['label', 'text', 'text'],
        ['size', 'number', 'number'],
      ],
      ['serial', 'latest', 'latest', 'latest'],
      [
        ['a.load', 'react'],
        ['b.load', 'react'],
        ['a.load', 'react', 'gpui'],
      ],
      ['made'],
    ]
  );
  // A bag reuses the handles its setup made: `on` and `a` are made once.
  assert.deepEqual(
    [
      capabilities.map((x) => [x.kind, x.mode, x.inputs.map((i) => i.name)]),
      projections.map((x) => x.name),
      fields.map((f) => f.binding.name),
      actions.map((x) => x.fn),
    ],
    [
      [['scroll', 'vertical', ['preserveAnchor']]],
      ['bagged'],
      ['n', 'a'],
      [capabilities[0].callback],
    ]
  ); // Render options read the same way, beside a renderer-local `svg` and through a helper that forwards them.
  assert.deepEqual(
    [
      !!view.tabIndex,
      view.children.map((c) => c.kind),
      view.children[2].children[0].attributes.map((a) => a.name),
      !!view.children[3].tabIndex,
    ],
    [true, ['text', 'child', 'svg', 'element'], ['d'], true]
  );

  // Two modules may declare an extern of the same name at the same offset; each keeps its own signature.
  const ext = (t) => `import { declareExtern, defineAsHook } from '@proto.ui/core/authoring';
const load = declareExtern<[], ${t}>({ name: 'shared.load', effect: 'after-state-commit', lifetime: 'task', async: true, targets: ['react'] });
export const use = defineAsHook({ name: 'h${t}', setup(d) { d.task('f${t}', { policy: 'latest' }, async (t) => { await t.await(load); }); } });`;
  await p.write('ext-n.ts', ext('number'));
  await p.write('ext-s.ts', ext('string'));
  await p.write(
    'entry.ts',
    `import { definePrototype } from '@proto.ui/core/authoring'; import { use as useN } from './ext-n'; import { use as useS } from './ext-s';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'two', setup(def) { useN(); useS(); return (view) => view.el('span', {}, ['x']); } });`
  );
  const two = p.produce();
  assert.deepEqual(
    two.component?.externs.map((x) => x.binding.type),
    ['number', 'text'],
    JSON.stringify(two.diagnostics)
  );

  for (const [body, code] of [
    // A value setup cannot have stops the run where it is read.
    [
      `def.state.define<number>('n', { ...(dynamic === 'x' ? init : {}) } as typeof init);`,
      'PUI_COMPILER_MISSING',
    ],
    [`def.props.define({ label: { type: 'string', default: dynamic } });`, 'PUI_COMPILER_MISSING'],
    [`def.anatomy.claim(bad, { role: 'root' });`, 'PUI_COMPILER_MISSING'],
    [`def.rule({ when: () => true, style: tw(dynamic) });`, 'PUI_COMPILER_MISSING'],
    [`def.view.scroll({ mode: dynamic as 'vertical' });`, 'PUI_COMPILER_MISSING'],
    // A spread the compiler cannot read hides the handle before it.
    [
      `const a = def.state.define<number>('a', init), held = { a, ...(dynamic === 'x' ? { a } : {}) }; def.expose.state('x', held.a);`,
      'PUI_COMPILER_MISSING',
    ],
    // The inliner reads const declarations and the return; an `if` could change what they read.
    [
      `return (view) => { if (dynamic === 'x') return view.el('b', {}, []); return view.el('i', {}, []); };`,
      'PUI_COMPILER_MISSING',
    ],
    // A render helper or a text helper the compiler cannot pick before run time.
    [
      `return (view) => view.el('i', {}, [(dynamic === 'x' ? (n: number) => 'a' : (n: number) => 'b')(1)]);`,
      'PUI_COMPILER_MISSING',
    ],
    [
      `return (view) => view.el('i', {}, [{ box }[dynamic as 'box'](view, SPAN)]);`,
      'PUI_COMPILER_MISSING',
    ],
    // Counting rest arguments must not erase a runtime call or default initializer.
    [`return (view) => row(view, dynamic.toUpperCase(), 'b');`, 'PUI_COMPILER_MISSING'],
    [
      `const ignore = (_: string) => 'a'; return view => row(view, ignore(dynamic.toUpperCase()), 'b');`,
      'PUI_COMPILER_MISSING',
    ],
    [
      `function line(v: Renderer, label = dynamic.toUpperCase(), ...kids: string[]) {
        return v.el('section', {}, [kids.length === 0 ? 'empty' : 'other']);
      }
      return view => line(view);`,
      'PUI_COMPILER_MISSING',
    ],
    // The runtime rejects a missing name; one the compiler cannot fold may be valid.
    [`defineAsHook({ setup() {} } as never)();`, 'PUI_STATIC_NAME'],
    [`defineAsHook({ name: dynamic, setup() {} })();`, 'PUI_COMPILER_MISSING'],
  ]) {
    await p.write('entry.ts', source(body));
    const rejected = p.produce();
    assert.deepEqual(
      rejected.diagnostics.map((d) => [d.code, d.category]),
      [[code, code === 'PUI_STATIC_NAME' ? 'source-invalid' : 'compiler-missing']],
      body
    );
  }
});

test('helper rest length folds only for effect-free arguments and defaults', async (t) => {
  const p = await project(t);
  const writeCase = (helpers, expr) =>
    p.write(
      'entry.ts',
      `import { definePrototype, type Renderer } from '@proto.ui/core/authoring';
declare const ambientText: string;
${helpers}
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'rest-length', setup() {
  return (view) => ${expr};
} });`
    );
  const row =
    "const row = (v: Renderer, ...kids: string[]) => v.el('section', {}, [kids.length === 2 ? 'two' : 'no']);";
  const line =
    "function line(v: Renderer, label = 'one', ...kids: string[]) { return v.el('section', {}, [kids.length === 1 ? label : 'other']); }";
  const cases = [
    [row, "row(view, 'a', 'b')", '<section>two</section>'],
    [row, 'row(view)', '<section>no</section>'],
    [row, "row(view, ...['a', 'b'])", '<section>two</section>'],
    [line, "line(view, undefined, 'a')", '<section>one</section>'],
    [line, 'line(view)', '<section>other</section>'],
  ];
  for (const [i, [helpers, expr, html]] of cases.entries()) {
    await writeCase(helpers, expr);
    assert.equal(await p.render(p.produce(), `rest-ok-${i}.ts`, {}), html, expr);
  }

  for (const [body, code] of [
    [
      `const f = (v: Renderer, ...kids: string[]) => v.el('section', {}, [kids.length === 1 ? 'one' : 'other']); return (view) => f(view, ambientText);`,
      'PUI_COMPILER_MISSING',
    ],
    [
      `const f = (v: Renderer, a = ambientText, ...kids: string[]) => v.el('section', {}, [kids.length === 1 ? 'one' : 'other']); return (view) => f(view);`,
      'PUI_COMPILER_MISSING',
    ],
    [
      `function f(v: Renderer, a = b, b = 'x', ...kids: string[]) { return v.el('section', {}, [kids.length === 0 ? 'zero' : 'more']); } return (view) => f(view);`,
      'PUI_COMPILER_MISSING',
    ],
    [
      `const extra = ['a']; const f = (v: Renderer, ...kids: string[]) => v.el('section', {}, [kids.length === 2 ? 'two' : 'no']); return (view) => f(view, ...extra);`,
      'PUI_COMPILER_MISSING',
    ],
  ]) {
    await p.write(
      'entry.ts',
      `import { definePrototype, type Renderer } from '@proto.ui/core/authoring';
declare const ambientText: string;
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'rest-length-bad', setup() {
  ${body}
} });`
    );
    const rejected = p.produce();
    assert.deepEqual(
      rejected.diagnostics.map((d) => [d.code, d.category]),
      [[code, 'compiler-missing']],
      body
    );
  }
});

test('a dynamic render table produces a geometry choice only when every entry returns SVG', async (t) => {
  const p = await project(t);
  const html = `(v: Renderer) => v.el('span', {}, ['content'])`;
  const circle = `(v: Renderer) => v.svg.circle({ cx: 0, cy: 0, r: 2 })`;
  async function produce(first, second) {
    await p.write(
      'entry.ts',
      `import { definePrototype, type Renderer } from '@proto.ui/core/authoring';
       const variants = { first: ${first}, second: ${second} };
       export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'table', setup(def) {
         const props = def.props.define({ kind: { type: 'enum', options: ['first', 'second'], default: 'first' } });
         return view => { const render = variants[view.get(props.kind)]; return view.el('div', {}, [render(view)]); };
       } });`
    );
    return p.produce();
  }
  for (const [first, second] of [
    [html, html],
    [circle, html],
    [circle, "() => 'content'"],
    [circle, 'null!'],
  ]) {
    const result = await produce(first, second);
    assert.deepEqual(
      result.diagnostics.map((d) => d.category),
      ['compiler-missing'],
      JSON.stringify(result.diagnostics)
    );
  }
  const result = await produce(circle, `(v: Renderer) => v.svg.path({ d: 'M0 0' })`);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const [choice] = result.component.view.children;
  assert.equal(choice.kind, 'geometry-choice');
  assert.deepEqual(
    choice.cases.map(({ key, children }) => [key, children.map((c) => c.tag)]),
    [
      ['first', ['circle']],
      ['second', ['path']],
    ]
  );
});

test('an expression-bodied setup, hook helper or setup helper is its own return statement', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `
    import { definePrototype, type Definition } from '@proto.ui/core/authoring';
    const announce = (d: Definition) => d.expose.event<string>('announced');
    const counter = (d: Definition) => d.state.define<number>('count', { initialize: () => 0 });
    const Inner = definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'inner', setup: () => (view) => view.el('i', {}, ['inner']) });
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'outer', setup(def) {
      announce(def);
      const count = counter(def);
      def.expose.state('count', count);
      return (view) => view.el('span', {}, [view.child(Inner, { key: 'inner', props: {} })]);
    } });`
  );
  const result = p.produce();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const { signals, projections, fields, components } = result.component;
  assert.deepEqual(
    [signals.map((s) => s.name), projections.map((x) => x.name), fields.map((f) => f.binding.name)],
    [['announced'], ['count'], ['count']]
  );
  assert.equal(components.length, 1);
});

test('a setup helper runs as at runtime, and a call the run cannot place is compiler-missing', async (t) => {
  const p = await project(t);
  await p.write(
    'events.ts',
    `import type { Definition } from '@proto.ui/core/authoring';\nexport function add(d: Definition) { d.expose.event<string>('ns'); }\n`
  );
  const source = (body) => `
    import { createAnatomyFamily, defineAsHook, definePrototype, tw, type AsHook, type Definition, type Renderer, type StateHandle } from '@proto.ui/core/authoring';
    import * as events from './events';
    const fam = createAnatomyFamily('f', { roles: { root: {}, member: {} } });
    const H = { add(d: Definition) { d.expose.event<string>('method'); }, more: (d: Definition) => d.expose.event<string>('more') };
    const { more } = H;
    class Base { add(d: Definition) { d.expose.event<string>('base'); } static hook() { return defineAsHook({ name: 'static', setup(d) { d.expose.event<string>('static'); } }); } }
    class Sub extends Base { override add(d: Definition) { super.add(d); d.expose.event<string>('sub'); } }
    const sub = new Sub() as Base;
    function keyed(key = 'hook', tone = 'quiet') { const add = (d: Definition) => d.expose.event<string>(key); return defineAsHook({ name: 'keyed', setup(d) { add(d); } }); }
    const useKeyed = keyed(undefined, 'lo' + 'ud');
    const opt: { x?: string } = {};
    function chain(tag = 'first') { return { use: defineAsHook({ name: 'chain', setup(d) { d.expose.event<string>(tag); } }), chain }; }
    const useChain = chain('a').chain(opt.x).use;
    function maybe(d: Definition, extra?: AsHook<void>) { extra?.(); }
    function walk(n: number, o: { s: string }): void { if (n > 0) walk(n - 1, o); }
    function depth(n: number): number { if (n <= 0) { return 0; } const rest = depth(n - 1); return rest + 1; }
    const depthOf = (n: number) => depth(n);
    const view = (d: Definition) => (r: Renderer) => r.el('i', {}, [depthOf(3) > 2 ? 'deep' : 'shallow']);
    const useView = defineAsHook({ name: 'view', setup: () => (r: Renderer) => r.el('span', {}, ['hook']) });
    const mirror = (d: Definition, s: StateHandle<number>) => d.derive<number>('m', (read) => read.get(s) * 2);
    const claim = (d: Definition, role: 'root' | 'member') => d.anatomy.claim(fam, { role });
    const pref = (d: Definition, k: 'preference.contrast') => d.meta.preference(k);
    const mk = (d: Definition) => { d.expose.state('s', d.state.define<number>('s', { initialize: () => 3 })); return () => (r: Renderer) => r.el('section', {}, ['mk']); };
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'p', setup(def) {
      const a = def.state.define<number>('a', { initialize: () => 1 });
      ${body}
    } });`;
  await p.write(
    'entry.ts',
    source(
      `def.expose.state('ma', mirror(def, a)); events.add(def); H.add(def); more(def); useKeyed(); walk(2, { s: 'x' }); const o = { role: 'root' } as const; def.anatomy.claim(fam, { role: 'member', ...o }); return view(def);`
    )
  );
  const accepted = p.produce();
  assert.equal(accepted.status, 'produced', JSON.stringify(accepted.diagnostics));
  assert.equal(accepted.component.view.tag, 'i');
  // Namespace members, object methods and destructured members name their functions, a factory's default parameter binds, a
  // helper local to a hook factory runs in the hook it made, and a later spread wins, as at runtime.
  assert.deepEqual(
    accepted.component.signals.map((s) => s.name),
    ['ns', 'method', 'more', 'hook']
  );
  assert.equal(accepted.component.capabilities.find((c) => c.kind === 'anatomy').meta.role, 'root');

  // Each helper runs as at runtime: a hook's renderer, a factory's arguments per call, a class instance's own method, a
  // default for an undefined argument, and a helper that calls itself.
  const ran = (body) => p.write('entry.ts', source(body)).then(() => p.produce().component);
  const facts = (c) => [
    c.view.tag,
    c.signals.map((s) => s.name),
    c.projections.map((s) => s.name),
    c.created.length,
  ];
  for (const [body, want] of [
    [`view(def); return useView();`, ['span', [], [], 0]],
    [`claim(def, 'root'); return view(def);`, ['i', [], [], 0]],
    [`sub.add(def); return view(def);`, ['i', ['base', 'sub'], [], 0]],
    [`Base.hook()(); return view(def);`, ['i', ['static'], [], 0]],
    [`useChain(); return view(def);`, ['i', ['first'], [], 0]],
    [
      `((d: Definition) => () => d.expose.event<string>('late'))(def)(); return view(def);`,
      ['i', ['late'], [], 0],
    ],
    [`pref(def, 'preference.contrast'); return view(def);`, ['i', [], [], 0]],
    [`return mk(def)();`, ['section', [], ['s'], 0]],
    [
      `const inc = def.action('inc', (run) => run.set(a, run.get(a) + 1)); function times(k: number): void { if (k <= 0) { return; } def.lifecycle.onCreated(inc); times(k - 1); } times(2); return view(def);`,
      ['i', [], [], 2],
    ],
  ])
    assert.deepEqual(facts(await ran(body)), want, body);
  const twice = await ran(
    `mirror(def, a); const mb = mirror(def, def.state.define<number>('b', { initialize: () => 5 })); def.expose.state('mb', mb); return view(def);`
  );
  assert.deepEqual(
    twice.behaviors.filter((b) => b.binding.name === 'm').map((b) => b.body[0].value.left.id),
    ['st_a:1', 'st_b:4']
  );

  for (const [body, message] of [
    // A refusal stays one when author code catches it.
    [
      `let r = 0; try { r = Math.random(); } catch { r = 1; } def.anatomy.claim(fam, { role: r > 0.5 ? 'member' : 'root' }); return view(def);`,
      /cannot read the machine/,
    ],
    // What a lowered function reads cannot change after setup: a written binding declines.
    [
      `let { v } = { v: 'a' }; const d = def.derive<string>('dv', () => v); v = 'b'; def.expose.state('dv', d); return view(def);`,
      /v can change after setup/,
    ],
    // The compiler never runs author code outside the run, and a getter could run anywhere.
    [
      `const o = { get v() { return 'a'; } }; return view(o.v === 'a' ? def : def);`,
      /getter, setter or Proxy/,
    ],
    // Nor is one defined while setup runs: the compiler reads data at other times and counts than the runtime does.
    [
      `const o = Object.create(null, { v: { enumerable: true, get: () => 'a' } }); return view(o.v === 'a' ? def : def);`,
      /getter, setter or Proxy/,
    ],
    // A style the runtime copies at its use declines when it changed there, though setup restores it after.
    [
      `const t = tw('a'); (t as any).tokens.push('b'); def.rule({ when: () => true, style: t }); (t as any).tokens.pop(); return view(def);`,
      /changes data after the compiler read it/,
    ],
    // A def call from a promise job comes after setup returned, which the runtime rejects.
    [
      `void (async () => { await undefined; def.expose.event<string>('late'); })(); return view(def);`,
      /runs after setup returned/,
    ],
    // An optional call has no site the run records.
    [`maybe(def, useKeyed); return view(def);`, /where a hook is called/],
    // Data the compiler read may not change before setup ends, even where author code hides the change.
    [
      `const xs: number[] = []; const d = def.derive<number>('d', () => xs.length); try { xs.push(1); } catch {} def.expose.state('d', d); return view(def);`,
      /changes data after the compiler read it/,
    ],
    // A change the compiler reads is kept even if setup restores it before it ends.
    [
      `const xs: number[] = []; xs.push(1); const d = def.derive<number>('d', () => xs.length); xs.pop(); def.expose.state('d', d); return view(def);`,
      /changes data after the compiler read it/,
    ],
  ]) {
    await p.write('entry.ts', source(body));
    const rejected = p.produce();
    assert.deepEqual(
      rejected.diagnostics.map((d) => d.category),
      ['compiler-missing'],
      body
    );
    assert.match(rejected.diagnostics[0].message, message, body);
  }
});

for (const [name, body] of [
  [
    'a direct array',
    `const xs: number[] = [];
    xs.push(1);
    const d = def.derive<number>('d', () => xs.length);
    xs.pop();
    def.expose.state('d', d);`,
  ],
  [
    'a nested array with unchanged parent properties',
    `const box = { xs: [] as number[] };
    box.xs.push(1);
    const d = def.derive<number>('d', () => box.xs.length);
    box.xs.pop();
    def.expose.state('d', d);`,
  ],
  [
    'an inherited array',
    `const proto = { xs: [] as number[] };
    const box = Object.create(proto) as { xs: number[] };
    proto.xs.push(1);
    const d = def.derive<number>('d', () => box.xs.length);
    proto.xs.pop();
    def.expose.state('d', d);`,
  ],
  [
    'an author catch around the capture',
    `const xs: number[] = [];
    xs.push(1);
    try { def.derive<number>('d', () => xs.length); } catch {}
    xs.pop();`,
  ],
]) {
  test(`setup capture rejects restored changes through ${name}`, async (t) => {
    const p = await project(t);
    await p.write(
      'entry.ts',
      `import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'restored-capture', setup(def) {
        ${body}
        return view => view.el('div', {}, []);
      } });`
    );
    const result = p.produce();
    assert.equal(result.status, 'unavailable');
    assert.equal(result.diagnostics.length, 1);
    assert.equal(result.diagnostics[0].category, 'compiler-missing');
    assert.equal(result.diagnostics[0].capabilityKey, 'producer/setup');
    assert.match(result.diagnostics[0].message, /changes data after the compiler read it/);
  });
}

test('setup capture accepts unchanged data shared by multiple branches and callbacks', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'shared-capture', setup(def) {
      const branch = { values: [1, 2] };
      const shared = { left: branch, right: branch };
      const total = def.derive<number>('total', () =>
        shared.left.values.length + shared.right.values.length);
      const label = def.derive<string>('label', read =>
        read.get(total) === 4 && shared.left.values.length === 2 ? 'shared' : 'wrong');
      return view => view.el('div', {}, [view.get(label)]);
    } });`
  );
  assert.equal(await p.render(p.produce(), 'shared-capture.ts', {}), '<div>shared</div>');
});

test('setup reaches only values of its own realm, and what depends on the machine refuses', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `import * as lib from '@proto.ui/core/authoring';
    import { asAccessible, asControlLabel, asFocusable, definePrototype, equals, text, tw, type ReadContext } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } }, name: 'realm', setup(def) {
      const seen = new Set<unknown>(), alien: string[] = [];
      const walk = (v: unknown, at: string): void => {
        if ((typeof v !== 'object' && typeof v !== 'function') || v === null || seen.has(v)) return;
        seen.add(v);
        const proto = Object.getPrototypeOf(v);
        if (proto !== null && !(v instanceof Object)) alien.push(at);
        walk(proto, at + '^');
        for (const k of Reflect.ownKeys(v)) {
          const d = Reflect.getOwnPropertyDescriptor(v, k)!;
          [d.value, d.get, d.set].forEach((x) => walk(x, at + '.' + String(k)));
        }
      };
      const props = def.props.define({ a: { type: 'string', default: 'x' } });
      const n = def.state.define<number>('n', { initialize: () => 0 });
      const roots: [string, unknown][] = [['def', def], ['def.state', def.state], ['props', props], ['n', n],
        ['focus', asFocusable()], ['tw', tw('a b')], ['equals', equals], ['text', text], ['derived', def.derive('d', () => 1)], ['split', 'a b'.split(' ')],
        ['lib', lib], ['accessible', asAccessible()], ['label', asControlLabel()]];
      if (!Object.is(asAccessible(), asAccessible()) || !Object.is(asFocusable(), asFocusable())) alien.push('trait');
      let thrown: unknown = 'none';
      try { (() => { throw null; })(); } catch (e) { thrown = e; }
      if (thrown !== null) alien.push('throw');
      if (Object.isFrozen(tw('a'))) alien.push('tw-frozen');
      if (text.fold('ÉCOLE') !== 'ecole' || !text.contains('ab', 'b')) alien.push('text');
      const named = () => 1, sup = { __proto__: { v: () => 'b' }, v() { return super.v(); } }, own = { __proto__: null, __proto__() { return 1; } };
      if ((named as unknown as { name: string }).name !== 'named' || sup.v() !== 'b' || !Object.hasOwn(own, '__proto__')) alien.push('function-semantics');
      void Promise.reject(new Error('left unhandled, as setup may'));
      if (!((() => 1) instanceof Function) || typeof Function.prototype.call !== 'function') alien.push('function');
      roots.forEach(([name, v]) => walk(v, name));
      const label = alien.join(' ') || 'own';
      function readN(read: ReadContext) { return read.get(n); }
      const same = def.derive<string>('same', (read) => (readN(read) === 0 ? label : 'n'));
      return view => view.el('div', {}, [view.get(same)]);
    } });`
  );
  assert.equal(await p.render(p.produce(), 'realm.ts', {}), '<div>own</div>');
  for (const [name, code, message = /cannot read the machine/] of [
    ['format', 'new Intl.DateTimeFormat().format()'],
    ['locale', '(1234.5).toLocaleString()'],
    ['weak', 'String(new WeakRef({}))'],
    ['now', '(() => { let t = 0; try { t = Date.now(); } catch { t = 1; } return String(t); })()'],
    [
      'string',
      "(() => { try { return (0, eval)('({ get a() { return 1; } })').a; } catch { return 'caught'; } })()",
      /code from a string/,
    ],
    [
      'function',
      'String(Object.getPrototypeOf(async () => {}).constructor("return 1"))',
      /code from a string/,
    ],
    ['auto', "new (class { accessor v = 'a'; })().v", /getter, setter or Proxy/],
    [
      'throw',
      '(() => { throw { toString() { for (;;); } }; })()',
      /Setup threw: a value with no text/,
    ],
    ['text', 'text.fold(1 as never)', /Text operations take text/],
    [
      'late',
      "(() => { void Promise.resolve().then(() => { void Promise.reject('late'); }); throw 'stopped'; })()",
      /Setup threw: stopped/,
    ],
  ]) {
    await p.write(
      'entry.ts',
      `import { definePrototype, text } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: '${name}', setup() {
        const s = ${code};
        return view => view.el('div', {}, [s]);
      } });`
    );
    const r = p.produce();
    assert.notEqual(r.status, 'produced', name);
    assert.match(JSON.stringify(r.diagnostics), message, name);
  }
  await p.write(
    'entry.ts',
    `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'boom', setup() {
      const s: string = (() => { throw 'boom'; })();
      return view => view.el('div', {}, [s]);
    } });`
  );
  assert.match(JSON.stringify(p.produce().diagnostics), /Setup threw: boom/);
});

test('authored view-lifetime tasks are represented in ComponentIR', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'view-task', setup(def) {
      const work = def.task('work', { policy: 'latest', lifetime: 'view' }, async () => {});
      const start = def.action('start', run => { run.start(work); });
      def.expose.action('start', start);
      return view => view.el('div', {}, []);
    } });`
  );
  const result = p.produce();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.deepEqual(
    result.component.tasks.map(({ policy, lifetime }) => ({ policy, lifetime })),
    [{ policy: 'latest', lifetime: 'view' }]
  );
});

test('conditional view children lower to view-choice with target diagnostics', async (t) => {
  const p = await project(t);
  const variantSource = (children) =>
    `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'conditional-children', setup(def) {
      const props = def.props.define({
        shown: { type: 'boolean', default: true, empty: 'fallback' },
      });
      return view => view.el('div', {}, [${children}]);
    } });`;
  await p.write(
    'entry.ts',
    variantSource(`
      view.get(props.shown) ? [view.el('span', {}, [])] : null,
      view.get(props.shown) ? [view.el('span', {}, [])] : [view.el('i', {}, [])],
    `)
  );
  const produced = p.produce();
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  validateComponent(produced.component);
  const [first, second] = produced.component.view.children;
  assert.deepEqual(
    [first.kind, first.whenTrue.map((node) => node.kind), first.whenFalse],
    ['view-choice', ['element'], []]
  );
  assert.deepEqual(
    [
      second.kind,
      second.whenTrue.map((node) => node.kind),
      second.whenFalse.map((node) => node.kind),
    ],
    ['view-choice', ['element'], ['element']]
  );
  assert.ok(emitReact(produced.component).length > 0);
  assert.ok(emitGpui(produced.component).length > 0);
  assert.ok(emitFlutter(produced.component).length > 0);
  assert.ok(emitWebComponents(produced.component).length > 0);

  await p.write(
    'entry.ts',
    variantSource(`view.get(props.shown) ? [view.el('button', {}, [])] : []`)
  );
  const conditionalButton = p.produce();
  assert.equal(conditionalButton.status, 'produced', JSON.stringify(conditionalButton.diagnostics));
  assert.throws(
    () => emitWebComponents(conditionalButton.component),
    /Web Components cannot lower a conditional element child/
  );

  await p.write(
    'entry.ts',
    variantSource(`
      view.get(props.shown) ? [view.slot()] : [view.slot()],
    `)
  );
  const conditionalSlot = p.produce();
  assert.equal(conditionalSlot.status, 'produced', JSON.stringify(conditionalSlot.diagnostics));
  validateComponent(conditionalSlot.component);

  await p.write(
    'entry.ts',
    variantSource(`
      view.slot(),
      view.get(props.shown) ? [view.slot()] : [],
    `)
  );
  const duplicateSlot = p.produce();
  assert.notEqual(duplicateSlot.status, 'produced');
  assert.match(JSON.stringify(duplicateSlot.diagnostics), /PUI_SLOT_DUPLICATE|Duplicate slot/);

  await p.write(
    'entry.ts',
    variantSource(`
      view.get(props.shown) ? ['shown'] : [],
    `)
  );
  const conditionalText = p.produce();
  assert.equal(conditionalText.status, 'produced', JSON.stringify(conditionalText.diagnostics));
  validateComponent(conditionalText.component);
  assert.throws(
    () => emitGpui(conditionalText.component),
    /conditional text children require exactly one text node in each branch/
  );
});

test('view-choice selectors count toward renderReads and viewReads', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'choice-reads', setup(def) {
      const props = def.props.define({ shown: { type: 'boolean', default: true } });
      const open = def.state.define<boolean>('open', { initialize: () => false });
      const toggle = def.action('toggle', run => { run.set(open, !run.get(open)); });
      def.expose.action('toggle', toggle);
      return view => view.el('div', {}, [
        view.get(open) ? [view.el('span', {}, ['open'])] : [],
        view.get(props.shown) ? [view.el('i', {}, [])] : [],
      ]);
    } });`
  );
  const result = p.produce();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const { component } = result;
  const openField = component.fields.find(
    (field) => field.kind === 'state' && field.binding.name === 'open'
  );
  const shownProp = component.props.find((prop) => prop.name === 'shown');
  assert.ok(openField && shownProp);

  for (const target of ['flutter', 'gpui']) {
    const info = analyzeComponent(component, target).bodies.get(component.id);
    for (const id of [openField.binding.id, shownProp.id]) {
      assert.ok(info.renderReads.has(id), `${target} renderReads should contain ${id}`);
      assert.ok(info.viewReads.has(id), `${target} viewReads should contain ${id}`);
    }
  }
});

test('geometry-choice selectors count toward renderReads and viewReads', async (t) => {
  const p = await project(t);
  await p.write(
    'entry.ts',
    `import { definePrototype, type Renderer } from '@proto.ui/core/authoring';
    const shapes = {
      first: (v: Renderer) => v.svg.circle({ cx: 0, cy: 0, r: 2 }),
      second: (v: Renderer) => v.svg.path({ d: 'M0 0' }),
    };
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'geo-choice-reads', setup(def) {
      const props = def.props.define({ kind: { type: 'enum', options: ['first', 'second'], default: 'first' } });
      return view => view.el('div', {}, [shapes[view.get(props.kind)](view)]);
    } });`
  );
  const result = p.produce();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const { component } = result;
  assert.equal(component.view.children[0].kind, 'geometry-choice');
  const kindProp = component.props.find((prop) => prop.name === 'kind');
  assert.ok(kindProp);

  const info = analyzeComponent(component, 'gpui').bodies.get(component.id);
  assert.ok(info.renderReads.has(kindProp.id), 'gpui renderReads should contain geometry selector');
  assert.ok(info.viewReads.has(kindProp.id), 'gpui viewReads should contain geometry selector');
});
