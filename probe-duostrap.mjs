import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createProtoProgram, analyzeProtoProgram } from './packages/compiler/src/frontend.ts';
import { produceComponentIR } from './packages/compiler/src/producer.ts';

const root = process.cwd();
const prototypes = path.join(root, 'packages/prototypes');
const files = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) =>
  readdirSync(path.join(prototypes, library, 'src'), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.proto.ts'))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => readFileSync(file, 'utf8').includes('@proto.ui/core/authoring'))
);
const program = createProtoProgram({ rootNames: files, project: path.join(root, 'tsconfig.json') });
const analysis = analyzeProtoProgram(program);
const diags = analysis.diagnostics;
const byFile = new Map();
let noLoc = 0;
const invalidByFile = new Map();
for (const d of diags) {
  const key = d.location ? path.relative(prototypes, d.location.file).replaceAll(path.sep, '/') : '<no-location>';
  if (!d.location) noLoc++;
  byFile.set(key, (byFile.get(key) ?? 0) + 1);
  if (d.category === 'source-invalid') invalidByFile.set(key, (invalidByFile.get(key) ?? 0) + 1);
}
console.log('ROOTS', files.length, 'DIAGS', diags.length, 'NOLOC', noLoc, 'FILES', byFile.size);
console.log('TOP FILES', [...byFile.entries()].sort((a,b)=>b[1]-a[1]).slice(0,20));
console.log('SOURCE-INVALID FILES', [...invalidByFile.entries()].sort((a,b)=>b[1]-a[1]).slice(0,20));
for (const d of diags.filter((x) => x.category === 'source-invalid').slice(0, 25)) {
  console.log('INVALID', d.code, d.category, d.location ? `${path.relative(prototypes, d.location.file)}:${d.location.line}:${d.location.column}` : '<no-loc>', d.message);
}
for (const rel of [
  'packages/prototypes/duostrap/src/field/root.proto.ts',
  'packages/prototypes/duostrap/src/form/root.proto.ts',
  'packages/prototypes/duostrap/src/input-otp/root.proto.ts',
  'packages/prototypes/duostrap/src/accordion/content.proto.ts',
]) {
  const produced = produceComponentIR(program, { fileName: path.join(root, rel), publicName: 'Part' });
  console.log('PRODUCE', rel, produced.status, 'DIAGS', produced.diagnostics?.length ?? 0);
  for (const d of (produced.diagnostics ?? []).slice(0, 8)) {
    console.log('  PDIAG', d.code, d.category, d.location ? `${path.relative(prototypes, d.location.file)}:${d.location.line}:${d.location.column}` : '<no-loc>', d.message);
  }
}
