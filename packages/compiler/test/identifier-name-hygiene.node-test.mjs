import assert from 'node:assert/strict';
import test from 'node:test';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';
import { authoredContextTaskSource } from './fixtures/authoring-source.mjs';
import { localCounter } from './fixtures/backend-programs.ts';
import { capturedPair } from './fixtures/native-semantics.ts';

const allTargets = [
  ['react', emitReact],
  ['vue3', emitVue3],
  ['vue2', emitVue2],
  ['web-components', emitWebComponents],
  ['gpui', emitGpui],
  ['flutter', emitFlutter],
];

function assertHostName(run, name, source, bindings, label = '') {
  assert.throws(
    run,
    (error) => {
      assert.ok(error instanceof ComponentIRDiagnostic, `${label}: ${error}`);
      assert.equal(error.code, 'host-name', `${label}: ${error.message}`);
      assert.equal(error.category, 'backend-missing', `${label}: ${error.message}`);
      assert.deepEqual(error.source, source, label);
      assert.deepEqual(error.bindings, bindings, label);
      assert.ok(error.message.includes(JSON.stringify(name)), error.message);
      return true;
    },
    label
  );
}

test('reserved TypeScript globals in public names rename locals and preserve exports', () => {
  const targets = [
    ['react', emitReact, (name) => `${name}_2 as ${name}`],
    ['vue3', emitVue3, (name) => `${name}_2 as LocalCounter`],
    ['vue2', emitVue2, (name) => `${name}_2 as LocalCounter`],
    ['web-components', emitWebComponents, (name) => `${name}_2 as ${name}`],
  ];
  for (const [target, emit, specifier] of targets) {
    for (const name of ['Object', 'String', 'Symbol']) {
      const generated = emit(localCounter(), { componentName: name });
      assert.ok(generated.includes(specifier(name)), `${target}: ${name} must preserve the export`);
      assert.doesNotMatch(
        generated,
        new RegExp(`\\b(?:const|let|var|class|function|interface|type)\\s+${name}\\b`),
        `${target}: ${name} must not declare the reserved global name`
      );
      assert.match(
        generated,
        /\bObject\.(?:freeze|defineProperty|hasOwn|assign|is)\(/,
        `${target}: ${name} must keep global Object usable`
      );
    }
  }
});

test('Unicode public identifiers follow target identifier grammar rather than being rewritten', () => {
  const unicode = 'Café';
  for (const [target, emit] of [
    ['react', emitReact],
    ['vue3', emitVue3],
    ['vue2', emitVue2],
    ['web-components', emitWebComponents],
    ['flutter', emitFlutter],
  ]) {
    const ir = localCounter();
    ir.name = unicode;
    assertHostName(() => emit(ir), unicode, ir.source, [ir.id], target);
  }

  const nfc = localCounter();
  nfc.name = unicode;
  const rust = emitGpui(nfc);
  assert.match(rust, /\bpub struct Café\s*\{/);
  assert.match(rust, /\bimpl g::Render for Café\s*\{/);

  const decomposed = localCounter();
  decomposed.name = 'Cafe\u0301';
  assertHostName(
    () => emitGpui(decomposed),
    decomposed.name,
    decomposed.source,
    [decomposed.id],
    'gpui decomposed'
  );

  for (const name of ['crate', 'self', 'super', '_']) {
    const keyword = localCounter();
    keyword.name = name;
    assertHostName(() => emitGpui(keyword), name, keyword.source, [keyword.id], `gpui ${name}`);
  }

  for (const name of ['class', 'Widget', '_private']) {
    const reserved = localCounter();
    reserved.name = name;
    assertHostName(
      () => emitFlutter(reserved),
      name,
      reserved.source,
      [reserved.id],
      `flutter ${name}`
    );
  }
});

test('GPUI escapes raw keywords while keeping public member spelling exact', () => {
  const ir = localCounter();
  ir.name = 'match';
  ir.props[0].name = 'type';
  const generated = emitGpui(ir);
  assert.match(generated, /\bpub struct r#match\s*\{/);
  assert.match(generated, /\bimpl g::Render for r#match\s*\{/);
  assert.match(generated, /\bpub r#type: f64\b/);
});

test('target-reserved public member names are rejected at their declaration and binding', () => {
  const cases = [
    ['react', emitReact, 'key'],
    ['vue3', emitVue3, 'key'],
    ['vue2', emitVue2, 'key'],
    ['web-components', emitWebComponents, 'constructor'],
    ['gpui', emitGpui, 'self'],
    ['flutter', emitFlutter, 'toString'],
  ];
  for (const [target, emit, name] of cases) {
    const ir = localCounter();
    const prop = ir.props[0];
    prop.name = name;
    assertHostName(() => emit(ir), name, prop.source, [prop.id], `${target}: ${name}`);
  }
});

test('duplicate public names are rejected before any target can emit a colliding binding', () => {
  for (const [target, emit] of allTargets) {
    const ir = localCounter();
    ir.actions[0].name = ir.projections[0].name;
    assert.throws(
      () => emit(ir),
      (error) => {
        assert.ok(error instanceof ComponentIRDiagnostic, `${target}: ${error}`);
        assert.equal(error.code, 'ir-shape', `${target}: ${error.message}`);
        assert.equal(error.category, 'invalid-ir', `${target}: ${error.message}`);
        assert.deepEqual(error.source, ir.source, target);
        assert.deepEqual(error.bindings, [ir.id], target);
        assert.match(error.message, /"count" is empty or not unique/, target);
        return true;
      }
    );
  }
});

test('external binding table names are aliased or rejected instead of shadowing generated identifiers', () => {
  const produced = authoredContextTaskSource();
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const extern = 'fixture.context-turn';
  const esmTargets = [
    ['react', emitReact, 'waitTurnExtern', /const LEVEL = createNativeContext/],
    ['vue3', emitVue3, 'waitTurn', /const LEVEL: InjectionKey<\(\) => string> = Symbol\("level"\)/],
    ['vue2', emitVue2, 'waitTurn', /const LEVEL = Symbol\("level"\)/],
    [
      'web-components',
      emitWebComponents,
      'waitTurn',
      /const LEVEL = createElementContext<string>\("level"\);\nexport \{ LEVEL \}/,
    ],
  ];
  for (const [target, emit, local, level] of esmTargets) {
    for (const exported of ['Object', 'LEVEL']) {
      const generated = emit(produced.component, {
        bindings: { [extern]: { module: './externs', export: exported } },
      });
      assert.ok(
        generated.includes(`import { ${exported} as ${local} } from "./externs";`),
        `${target}: ${exported} import must alias to ${local}`
      );
      assert.match(generated, new RegExp(`\\b${local}\\(`), `${target}: ${exported} call`);
      assert.match(generated, level, `${target}: ${exported} must preserve the context binding`);
      assert.match(
        generated,
        /\bObject\.(?:freeze|defineProperty|assign|is)\(/,
        `${target}: ${exported} must keep global Object usable`
      );
    }
  }

  const invalid = { [extern]: { module: './externs', export: 'bad-export' } };
  assert.throws(
    () => emitReact(produced.component, { bindings: invalid }),
    (error) => {
      assert.ok(error instanceof ComponentIRDiagnostic);
      assert.equal(error.code, 'host-name');
      assert.equal(error.category, 'backend-missing');
      assert.match(error.message, /native export identifier/);
      assert.ok(error.bindings.length > 0);
      return true;
    }
  );
  for (const [target, emit, local] of esmTargets.filter(([target]) => target !== 'react')) {
    const generated = emit(produced.component, { bindings: invalid });
    assert.match(generated, new RegExp(`["']bad-export["'] as ${local}`), target);
    assert.match(generated, new RegExp(`\\b${local}\\(`), target);
  }
});

test('GPUI and Flutter extern binding names cannot rename generated public types', () => {
  const gpui = emitGpui(capturedPair(), {
    bindings: { 'fixture.capture-step': { path: 'crate::CapturedPair::load' } },
  });
  assert.match(gpui, /\bpub struct CapturedPair\s*\{/);
  assert.ok(gpui.includes('const __pui_ext_0: fn('), 'GPUI external pointer type');
  assert.ok(gpui.includes('= crate::CapturedPair::load;'));
  assert.ok(gpui.includes('__pui_ext_0('));
  assert.throws(
    () =>
      emitGpui(capturedPair(), {
        bindings: { 'fixture.capture-step': { path: 'crate::bad-name::load' } },
      }),
    (error) => {
      assert.ok(error instanceof ComponentIRDiagnostic);
      assert.equal(error.code, 'host-name');
      assert.equal(error.category, 'backend-missing');
      assert.ok(error.message.includes(JSON.stringify('crate::bad-name::load')));
      assert.ok(error.bindings.length > 0);
      return true;
    }
  );

  const dart = emitFlutter(capturedPair(), {
    bindings: {
      'fixture.capture-step': { import: 'package:app/capture.dart', name: 'CapturedPair' },
    },
  });
  assert.match(dart, /\bclass CapturedPair extends StatefulWidget\b/);
  assert.ok(dart.includes("import 'package:app/capture.dart' as extern0;"));
  assert.ok(dart.includes('extern0.CapturedPair('));
  assert.throws(
    () =>
      emitFlutter(capturedPair(), {
        bindings: { 'fixture.capture-step': { import: 'package:app/capture.dart', name: 'class' } },
      }),
    (error) => {
      assert.ok(error instanceof ComponentIRDiagnostic);
      assert.equal(error.code, 'extern-unbound');
      assert.equal(error.category, 'extern-unbound');
      assert.ok(error.message.includes(JSON.stringify('class')));
      assert.ok(error.bindings.length > 0);
      return true;
    }
  );
});
