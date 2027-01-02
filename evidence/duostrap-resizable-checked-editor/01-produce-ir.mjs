import { pathToFileURL } from 'node:url';
const home = process.env.PUI_FAMILY_TREE;
const proof = process.env.PUI_PROOF_DIR;
if (!home || !proof)
  throw Error('Set PUI_FAMILY_TREE and PUI_PROOF_DIR (an existing scratch directory).');
const { createProtoProgram } = await import(
  pathToFileURL(path.join(home, 'packages/compiler/src/frontend.ts'))
);
const { produceComponentIR } = await import(
  pathToFileURL(path.join(home, 'packages/compiler/src/producer.ts'))
);
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const names = ['Root', 'Panel', 'Handle'];
const files = names.map((n) =>
  path.resolve(home, `packages/prototypes/duostrap/src/resizable/${n.toLowerCase()}.proto.ts`)
);
const program = createProtoProgram({
  rootNames: files,
  project: path.resolve(home, 'tsconfig.json'),
});
const batch = names.map((n, i) => {
  const res = produceComponentIR(program, {
    fileName: files[i],
    exportName: 'default',
    publicName: `DuostrapResizable${n}`,
  });
  assert.equal(res.status, 'produced', JSON.stringify(res.diagnostics));
  assert.deepEqual(res.diagnostics, []);
  return { component: res.component, declarations: [...(res.declarations ?? [])] };
});
const root = batch[0].component;
const ids = root.capabilities
  .filter((c) => c.kind === 'style-rule')
  .flatMap((c) => c.inputs.filter((i) => i.name === 'style').map((i) => i.fn));
const cand = root.behaviors.filter(
  (b) =>
    ids.includes(b.binding.id) &&
    b.body.length === 1 &&
    b.body[0]?.kind === 'return' &&
    b.body[0].value?.kind === 'lit' &&
    b.body[0].value.value?.kind === 'tokens' &&
    b.body[0].value.value.values.includes('font-sans')
);
assert.equal(cand.length, 1);
const field = {
  componentId: root.id,
  behaviorId: cand[0].binding.id,
  original: 'font-sans',
  choices: ['font-sans', 'font-mono'],
};
const output = { batch, field };
await writeFile(path.join(proof, 'resizable-style-input.json'), JSON.stringify(output));
console.log(
  JSON.stringify({
    parts: batch.map((x) => [x.component.id, x.declarations.length]),
    field,
    tokenRule: cand[0].body[0].value.value.values,
  })
);
