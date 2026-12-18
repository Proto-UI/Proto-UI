import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeComponent } from '../src/middle.ts';
import { supportsLocalModule } from '../src/emit/typescript-local.ts';
import { emitReact } from '../src/targets/react.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const fixture = new URL(
  './fixtures/authoring-presentation/presentation.proto.ts.txt',
  import.meta.url
);

function authored(name) {
  const result = authoredSource(fixture, name, name);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return JSON.parse(JSON.stringify(result.component));
}

function reactUnit(ir) {
  return analyzeComponent(ir, 'react');
}

test('Exact geometry lowers natively with attached measurement and commit hooks', () => {
  const ir = authored('Exact');
  const unit = reactUnit(ir);
  assert.equal(supportsLocalModule(unit), false);
  assert.equal(supportsLocalModule(unit, { capabilities: ['geometry'] }), true);

  const source = emitReact(ir);
  assert.match(source, /new ViewGeometry\("exact"\)/);
  assert.match(
    source,
    /\$geometry\.attach\(_root, \$signal, \$sample => \{\s+observeNativeAction\(measure\(\$sample\)\);/
  );
  assert.match(source, /\$geometry\.publish\(revisionRef\.current\);/);
  assert.match(source, /useInsertionEffect\(\(\) => \{\s+\$geometry\.publish\(revision\);\s+\}\);/);
  assert.match(source, /useLayoutEffect\(\(\) => \{\s+\$geometry\.commit\(\$revision\);\s+\}\);/);
  assert.match(
    source,
    /set_measured\(measuredRef\.current = measured_2\);\s+\$publishView\(\);\s+return sendSignals\(/
  );
  assert.match(
    source,
    /set_revision\(revisionRef\.current = revisionRef\.current \+ 1\);\s+\$publishView\(\);\s+return committed;/
  );
  // Legacy React output imports `bindInputView`; it never emits a `$bindInputView` binding.
  assert.doesNotMatch(source, /\bbindInputView\b|readExactInputs/);
  typecheckNativeModule([source], 'react');
});

test('at-least geometry mode also preserves its declared contract natively', () => {
  const ir = authored('Later');
  const unit = reactUnit(ir);
  assert.equal(supportsLocalModule(unit, { capabilities: ['geometry'] }), true);
  const source = emitReact(ir);
  assert.match(source, /new ViewGeometry\("at-least"\)/);
  assert.doesNotMatch(source, /\bbindInputView\b/);
});

test('native geometry admission keeps unsupported capability shapes on legacy lowering', () => {
  const fade = authored('Fade');
  assert.equal(supportsLocalModule(reactUnit(fade), { capabilities: ['geometry'] }), false);
  assert.equal(
    supportsLocalModule(reactUnit(fade), { capabilities: ['geometry', 'presence'] }),
    true
  );

  const axis = authored('Axis');
  assert.equal(supportsLocalModule(reactUnit(axis), { capabilities: ['geometry'] }), false);
  assert.equal(supportsLocalModule(reactUnit(axis), { capabilities: ['axis'] }), true);
  const axisSource = emitReact(axis);
  assert.match(axisSource, /\bbindAxis\(/);
  assert.doesNotMatch(axisSource, /\bbindInputView\b/);

  const slotRoot = authored('Exact');
  slotRoot.view = { kind: 'slot', source: slotRoot.view.source };
  // HIR validation rejects a presentation capability on a slot root before admission runs.
  assert.throws(() => reactUnit(slotRoot), /Presentation capability requires element root\./);

  const wideCallback = authored('Exact');
  const callback = wideCallback.behaviors.find(
    (fn) => fn.binding.id === wideCallback.capabilities[0].callback
  );
  assert.ok(callback);
  callback.params.push({
    ...callback.params[0],
    id: 'extra_measure_sample',
    name: 'extra',
  });
  assert.equal(supportsLocalModule(reactUnit(wideCallback), { capabilities: ['geometry'] }), false);
});

test('Fade shares one native ViewGeometry across geometry and presence', () => {
  const fade = authored('Fade');
  const source = emitReact(fade);
  assert.equal((source.match(/new ViewGeometry/g) ?? []).length, 1);
  assert.match(source, /\$geometry\.attach\(_root, \$signal, undefined\);/);
  assert.match(source, /\$geometry\.publish\(\$inputs\.noise\);/);
  assert.match(source, /\$presence\.attach\(\$geometry, \$signal, "transition"[\s\S]*\$refresh/);
  assert.match(source, /const \$revision = noise;\s+useInsertionEffect\(\(\) => \{\s+\$geometry\.publish\(noise\);/);
  assert.match(source, /useLayoutEffect\(\(\) => \{\s+\$geometry\.commit\(\$revision\);/);
  assert.doesNotMatch(source, /\bbindInputView\b/);
  typecheckNativeModule([source], 'react');
});
