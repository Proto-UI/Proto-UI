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

test('native axis surfaces share view geometry and report pointer samples', () => {
  const axis = authored('Axis');
  const unit = analyzeComponent(axis, 'react');
  assert.equal(supportsLocalModule(unit), false);
  assert.equal(supportsLocalModule(unit, { capabilities: ['axis'] }), true);

  const source = emitReact(axis);
  assert.match(source, /new ViewGeometry\(\)/);
  assert.match(source, /\$geometry\.attach\(_root, \$signal, undefined\);/);
  assert.match(source, /\$geometry\.publishInputs\(/);
  assert.match(source, /bindAxis\(\$geometry, _root, \$signal, "both"/);
  assert.match(source, /observeNativeAction\(drag\(\$sample\)\)/);
  assert.match(source, /useLayoutEffect\(\(\) => \{\s+\$geometry\.commit\(\$revision\);/);
  assert.doesNotMatch(source, /\bbindInputView\b/);
  typecheckNativeModule([source], 'react');
});

test('axis admission rejects unsupported capability shapes and wide callbacks', () => {
  const wide = authored('Axis');
  const callback = wide.behaviors.find(
    (fn) => fn.binding.id === wide.capabilities[0].callback
  );
  callback.params.push({ ...callback.params[0], id: 'extra_axis_sample', name: 'extra' });
  assert.equal(
    supportsLocalModule(analyzeComponent(wide, 'react'), { capabilities: ['axis'] }),
    false
  );
  assert.throws(() => emitReact(wide), /no legacy fallback/);
});
