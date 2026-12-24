/** Emit one module that exports hoisted pure functions shared by several components. */
import ts from 'typescript';
import type { ComponentIR } from '../../ir.ts';
import type { SharedPureModuleItem } from '../../shared-functions.ts';
import { ImportBag } from '../names.ts';
import { factory as f, identifier as id, sourceFile } from '../typescript-ast.ts';
import { lowerDataDeclarations } from '../typescript-data.ts';
import { moduleData, moduleNames } from './module-declarations.ts';
import { lowerPureFunctionDeclaration, type PureFunctionContext } from './expressions.ts';

export function emitSharedPureFunctionsModule(
  items: readonly SharedPureModuleItem[],
  reservedGlobals?: readonly string[]
): ts.SourceFile {
  const names = moduleNames(reservedGlobals);
  const imports = new ImportBag(names);
  const localNames = items.map((item) => names.take(item.exportName));
  const modules = new Map<ComponentIR, ReturnType<typeof moduleData>>();
  for (const item of items) {
    if (!modules.has(item.ir)) modules.set(item.ir, moduleData(item.ir, names, imports));
  }

  const declarations: ts.Statement[] = [];
  for (const [index, item] of items.entries()) {
    const mod = modules.get(item.ir)!;
    const localName = localNames[index]!;
    const context: PureFunctionContext = {
      ir: item.ir,
      unit: item.unit,
      names,
      imports,
      data: mod.data,
      typeOf: mod.typeOf,
      support: (name) => id(imports.add('@proto.ui/compiler/support/values', name, name)),
      anatomySupport: (name, typeOnly) =>
        id(imports.add('@proto.ui/compiler/support/anatomy', name, name, typeOnly)),
      functions: new Map([[item.fn.binding.id, item.fn]]),
      fnNames: new Map([[item.fn.binding.id, localName]]),
      captured: (fnId) => (fnId === item.fn.binding.id ? item.captured : []),
      fnParts: () => [],
      bodyParts: new Map(),
      fields: new Map(),
      publicName: item.ir.name,
      resolved: new Set(),
      info: { inlinedPureBehaviors: item.info.inlinedPureBehaviors },
      host: {},
    };
    declarations.push(
      lowerPureFunctionDeclaration(context, item.fn, localName, localName === item.exportName)
    );
    if (localName !== item.exportName)
      declarations.push(
        f.createExportDeclaration(
          undefined,
          false,
          f.createNamedExports([f.createExportSpecifier(false, id(localName), id(item.exportName))])
        )
      );
  }

  const dataStatements = [...modules.values()].flatMap((mod) => lowerDataDeclarations(mod.data));
  return sourceFile(
    [...imports.declarations(), ...declarations, ...dataStatements],
    'shared-pure.ts'
  );
}
