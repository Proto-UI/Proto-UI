import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { IR_VERSION } from '../src/ir.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { ComponentIRDiagnostic, validateComponent } from '../src/targets/validate.ts';

const fixtureRoot = fileURLToPath(new URL('./fixtures/', import.meta.url));
const entry = path.join(fixtureRoot, 'ir-version-contract.proto.ts');

function produceMinimal() {
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: fixtureRoot,
    project: path.join(fixtureRoot, 'tsconfig.json'),
    sourceOverrides: {
      [entry]: `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'version-probe', setup() {
  return (r) => r.el('span', {}, ['ok']);
} });
`,
      [path.join(fixtureRoot, 'tsconfig.json')]: '{}',
    },
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  return produceComponentIR(program, { fileName: entry, publicName: 'VersionProbe' });
}

function isUnsupportedVersionError(error) {
  return (
    error instanceof ComponentIRDiagnostic &&
    error.code === 'ir-shape' &&
    error.category === 'invalid-ir' &&
    error.message.includes('Unsupported IR version')
  );
}

test('IR_VERSION pins the Structured HIR version and producer emits it into ComponentIR', () => {
  assert.equal(IR_VERSION, 6);
  assert.ok(Number.isInteger(IR_VERSION) && IR_VERSION > 0);

  const result = produceMinimal();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.equal(result.component.version, IR_VERSION);
  assert.doesNotThrow(() => validateComponent(result.component));
});

test('validator and target entry points reject non-current IR versions fail-closed', () => {
  const result = produceMinimal();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const valid = result.component;

  for (const badVersion of [
    0,
    IR_VERSION - 1,
    IR_VERSION + 1,
    String(IR_VERSION),
    null,
    undefined,
    Number.NaN,
  ]) {
    assert.throws(
      () => validateComponent({ ...valid, version: badVersion }),
      isUnsupportedVersionError,
      `validateComponent accepted ${String(badVersion)}`
    );
  }

  assert.throws(() => emitReact({ ...valid, version: IR_VERSION + 1 }), isUnsupportedVersionError);
});
