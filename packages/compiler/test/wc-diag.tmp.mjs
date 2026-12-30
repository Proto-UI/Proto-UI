// TEMPORARY diagnostic (not for main): lists official parts the Web Components target rejects.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import ts from 'typescript';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { htmlElementMembers } from '../src/support/typescript-lib-members.ts';

const lifecycle = new Set([
  'constructor',
  'connectedCallback',
  'disconnectedCallback',
  'adoptedCallback',
  'attributeChangedCallback',
  'connectedMoveCallback',
]);
function shadowedPlatformMembers(code) {
  const file = ts.createSourceFile('module.ts', code, ts.ScriptTarget.ES2022, true);
  const members = [];
  const visit = (node) => {
    if (ts.isClassDeclaration(node)) {
      const extendsElement = node.heritageClauses?.some(
        (clause) =>
          clause.token === ts.SyntaxKind.ExtendsKeyword &&
          clause.types.some(
            (type) => ts.isIdentifier(type.expression) && type.expression.text === 'HTMLElement'
          )
      );
      if (extendsElement)
        for (const member of node.members) {
          const name = member.name;
          if (!name || !(ts.isIdentifier(name) || ts.isStringLiteral(name))) continue;
          const text = name.text;
          if (!htmlElementMembers().has(text) || lifecycle.has(text)) continue;
          const delegates =
            (ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member)) &&
            member.body?.getText(file).includes(`super.${text}`);
          members.push({ name: text, delegates: Boolean(delegates) });
        }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return members;
}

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
const shadows = [];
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
    const code = emitWebComponents(result.component);
    compiled++;
    for (const shadow of shadowedPlatformMembers(code))
      shadows.push(`${id}\t${shadow.name}\tdelegates=${shadow.delegates}`);
  } catch (error) {
    rejected.push({ id, code: error.code, message: error.message });
  }
}
console.log(`produced=${produced} compiled=${compiled} rejected=${rejected.length}`);
for (const item of notProduced) console.log(`NOT-PRODUCED\t${item}`);
for (const item of shadows) console.log(`SHADOW\t${item}`);
for (const item of rejected) console.log(`${item.code}\t${item.id}\t${item.message}`);
