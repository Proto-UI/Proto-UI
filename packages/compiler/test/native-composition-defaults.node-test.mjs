import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeComponent } from '../src/middle.ts';
import { localModuleBlocker } from '../src/targets/typescript-admission.ts';
import { emitReact } from '../src/targets/react.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const fixture = new URL('./fixtures/authoring-feedback/feedback.proto.ts.txt', import.meta.url);

function authored(name) {
  const result = authoredSource(fixture, name);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return JSON.parse(JSON.stringify(result.component));
}

test('keyed children with defaulted props and a bare root-slot leaf lower natively', () => {
  const feedback = authored('Feedback');
  const unit = analyzeComponent(feedback, 'react');
  assert.equal(localModuleBlocker(unit), undefined);

  const source = emitReact(feedback);
  assert.match(source, /createElement\(Wrapper, \{ key: "w" \}\)/);
  assert.match(source, /createElement\(OnlyContent, \{ key: "c" \}\)/);
  assert.doesNotMatch(source, /\bbindInputView\b/);
  typecheckNativeModule([source], 'react');

  const required = structuredClone(feedback);
  const wrapper = required.components.find((component) => component.name === 'Wrapper');
  delete wrapper.props[0].default;
  assert.equal(
    localModuleBlocker(analyzeComponent(required, 'react')),
    'no value for the child input Wrapper.label',
    'omitted required child props must stay on the fallback path'
  );
});
