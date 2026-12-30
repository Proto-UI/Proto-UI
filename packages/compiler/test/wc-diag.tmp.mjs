// TEMPORARY diagnostic (not for main): lists official parts the Web Components target rejects.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const prototypes = path.join(root, 'packages/prototypes');
const files = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) =>
  readdirSync(path.join(prototypes, library, 'src'), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.proto.ts'))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => readFileSync(file, 'utf8').includes('@proto.ui/core/authoring'))
);
const program = createProtoProgram({ rootNames: files, project: path.join(root, 'tsconfig.json') });
const rejected = [];
const notProduced = [];
let produced = 0;
let compiled = 0;
for (const fileName of files) {
  const id = path
    .relative(prototypes, fileName)
    .replaceAll(path.sep, '/')
    .replace('/src/', '/')
    .replace('.proto.ts', '');
  const result = produceComponentIR(program, { fileName, publicName: 'Part' });
  if (result.status !== 'produced') {
    notProduced.push(`${id}\t${JSON.stringify(result.diagnostics ?? []).slice(0, 300)}`);
    continue;
  }
  produced++;
  try {
    emitWebComponents(result.component);
    compiled++;
  } catch (error) {
    rejected.push({ id, code: error.code, message: error.message });
  }
}
console.log(`produced=${produced} compiled=${compiled} rejected=${rejected.length}`);
for (const item of notProduced) console.log(`NOT-PRODUCED\t${item}`);
for (const item of rejected) console.log(`${item.code}\t${item.id}\t${item.message}`);
