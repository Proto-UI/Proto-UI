import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeComponent } from '../src/middle.ts';
import { localModuleBlocker } from '../src/targets/typescript-admission.ts';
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
  assert.equal(localModuleBlocker(unit), undefined);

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
  assert.equal(localModuleBlocker(unit), undefined);
  const source = emitReact(ir);
  assert.match(source, /new ViewGeometry\("at-least"\)/);
  assert.doesNotMatch(source, /\bbindInputView\b/);
});

test('native geometry admission rejects unsupported capability shapes', () => {
  const fade = authored('Fade');

  assert.equal(localModuleBlocker(reactUnit(fade)), undefined);

  const axis = authored('Axis');

  assert.equal(localModuleBlocker(reactUnit(axis)), undefined);
  const axisSource = emitReact(axis);
  assert.match(axisSource, /\bbindAxis\(/);
  assert.doesNotMatch(axisSource, /\bbindInputView\b/);

  const slotRoot = authored('Exact');
  slotRoot.view = { kind: 'slot', source: slotRoot.view.source };
  // A slot is template content; the explicit surface remains the measurement owner.
  assert.equal(localModuleBlocker(reactUnit(slotRoot)), undefined);
  const neutral = structuredClone(slotRoot);
  neutral.rootSurface.layout = { kind: 'neutral' };
  assert.throws(() => reactUnit(neutral), {
    code: 'root-surface',
    category: 'invalid-ir',
    source: neutral.rootSurface.source,
    message: `${neutral.rootSurface.source.file}:${neutral.rootSurface.source.start}-${neutral.rootSurface.source.end}: A non-neutral Root Surface must declare an explicit non-neutral layout/tag policy.`,
  });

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
  assert.equal(
    localModuleBlocker(reactUnit(wideCallback)),
    'the geometry callback takes 2 parameters'
  );
});

test('Fade shares one native ViewGeometry across geometry and presence', () => {
  const fade = authored('Fade');
  const source = emitReact(fade);
  assert.equal((source.match(/new ViewGeometry/g) ?? []).length, 1);
  assert.match(source, /\$geometry\.attach\(_root, \$signal, undefined\);/);
  assert.match(source, /\$geometry\.publish\(\$inputs\.noise\);/);
  assert.match(source, /\$presence\.attach\(\$geometry, \$signal, "transition"[\s\S]*\$refresh/);
  assert.match(
    source,
    /const \$revision: number = noise;\s+useInsertionEffect\(\(\) => \{\s+\$geometry\.publish\(noise\);/
  );
  assert.match(source, /useLayoutEffect\(\(\) => \{\s+\$geometry\.commit\(\$revision\);/);
  assert.doesNotMatch(source, /\bbindInputView\b/);
  typecheckNativeModule([source], 'react');
});
