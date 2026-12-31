/** Compiles the parts that demos name into Flutter and GPUI sources, or into the reason why not. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { analyzeProtoProgram, createProtoProgram } from '@proto.ui/compiler/frontend';
import { componentTokens } from '@proto.ui/compiler/native-style';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitFlutter, emitFlutterDeclaration } from '@proto.ui/compiler/targets/flutter';
import { emitGpuiDeclaration, emitGpuiPart } from '@proto.ui/compiler/targets/gpui';
import { ComponentIRDiagnostic } from '@proto.ui/compiler/targets/validate';
import { root } from './catalog.mjs';

/** `liquid-glass-button` as a type name and as a module name. */
export const typeName = (id) => id.replace(/(?:^|-)(\w)/g, (_, letter) => letter.toUpperCase());
export const moduleName = (id) => `part_${id.replaceAll('-', '_')}`;

/** The module of a Context or family. Its id counts from zero in each part, so the name comes from the
 * place of the declaration. */
const sharedName = ({ fileName, name }) =>
  `shared_${createHash('sha256')
    .update(`${relative(root, fileName)} ${name}`)
    .digest('hex')
    .slice(0, 12)}`;

export const reasonOf = (diagnostic) =>
  `${diagnostic.code}: ${diagnostic.message}`.replaceAll(`${root}/`, '');

// A warning names a fact that the host has no property for. The part works without it.
const onWarning = () => {};

const emitters = {
  flutter(component, declarations) {
    const shared = new Map();
    const modules = {};
    for (const [id, site] of declarations) {
      const name = sharedName(site);
      modules[`${name}.dart`] = emitFlutterDeclaration(component, id);
      shared.set(id, `${name}.dart`);
    }
    return { source: emitFlutter(component, { shared, onWarning }), modules };
  },
  gpui(component, declarations) {
    const shared = new Map();
    const modules = {};
    for (const [id, site] of declarations) {
      const name = sharedName(site);
      modules[`${name}.rs`] = emitGpuiDeclaration(component, id);
      shared.set(id, `super::${name}`);
    }
    return { ...emitGpuiPart(component, { shared, onWarning }), modules };
  },
};

function emit(target, { component, declarations }) {
  try {
    return emitters[target](component, declarations);
  } catch (error) {
    if (!(error instanceof ComponentIRDiagnostic)) throw error;
    return { reason: reasonOf(error) };
  }
}

/** Whether a file imports any of `files`, directly or through others. */
function reaches(program, files) {
  const options = program.getCompilerOptions();
  const cache = ts.createModuleResolutionCache(root, (name) => name, options);
  const known = new Map([...files].map((file) => [file, true]));
  return function visit(file) {
    if (known.has(file)) return known.get(file);
    known.set(file, false);
    const source = program.getSourceFile(file);
    const found = ts
      .preProcessFile(source?.text ?? '')
      .importedFiles.map(
        ({ fileName }) =>
          ts.resolveModuleName(fileName, file, options, ts.sys, cache).resolvedModule
      )
      .some((module) => module && visit(module.resolvedFileName));
    known.set(file, found);
    return found;
  };
}

/** A program of the parts that the compiler can take. One other part would stop them all, so each
 * leaves with the diagnostic that it reaches. */
function openProgram(parts) {
  const refused = new Map();
  for (const { id, file } of parts)
    if (/^import (?!type).* from '@proto\.ui\/core';/m.test(readFileSync(file, 'utf8')))
      refused.set(
        id,
        `${relative(root, file)}: this part does not use the authoring surface of the compiler yet.`
      );
  let taken = parts.filter(({ id }) => !refused.has(id));
  for (;;) {
    const program = createProtoProgram({
      rootNames: [...new Set(taken.map(({ file }) => file))],
      project: join(root, 'tsconfig.json'),
    });
    const { diagnostics } = analyzeProtoProgram(program);
    if (!diagnostics.length) return { program, taken, refused };
    const byFile = Map.groupBy(diagnostics, ({ location }) => location?.file);
    const before = taken.length;
    for (const [file, [first]] of byFile) {
      const reached = reaches(program, [file]);
      const reason = reasonOf({
        code: first.code,
        message: `${file}:${first.location?.line}: ${first.message}`,
      });
      for (const part of taken) if (reached(part.file)) refused.set(part.id, reason);
    }
    taken = taken.filter(({ id }) => !refused.has(id));
    if (taken.length === before) throw new Error(JSON.stringify(diagnostics[0]));
    if (!taken.length) return { program, taken, refused };
  }
}

/** `{ id, component, tokens, flutter, gpui }` for each part, where a target is `{ source, modules }`
 * or `{ reason }`. */
export function* compileParts(parts, targets = Object.keys(emitters)) {
  const { program, taken, refused } = openProgram(parts);
  const without = (id, reason) => ({
    id,
    tokens: [],
    ...Object.fromEntries(targets.map((target) => [target, { reason }])),
  });
  for (const [id, reason] of refused) yield without(id, reason);
  for (const { id, file, exportName } of taken) {
    const result = produceComponentIR(program, {
      fileName: file,
      exportName,
      publicName: typeName(id),
    });
    if (result.status !== 'produced') yield without(id, reasonOf(result.diagnostics[0]));
    else
      yield {
        id,
        component: result.component,
        tokens: [...new Set([...componentTokens(result.component)].map(({ token }) => token))],
        ...Object.fromEntries(targets.map((target) => [target, emit(target, result)])),
      };
  }
}
