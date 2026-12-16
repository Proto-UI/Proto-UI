/** Checked ESM task bindings and result declarations for TypeScript modules. */
import ts from 'typescript';
import type { ExternIR, SourceSpan } from '../ir.ts';
import type { LoweredUnit } from '../middle.ts';
import {
  isEsmTarget,
  requireExternBinding,
  type EsmBinding,
  type EsmExternBindings,
  type EsmTarget,
} from '../targets/extern-bindings.ts';
import { unsupportedHostName } from '../targets/validate.ts';
import { IDENT_RE, type ImportBag, type NameAllocator } from './code-writer.ts';
import { call, factory as f, identifier as id } from './typescript-ast.ts';
import { moduleValueReader, tsTypeNode, type DataContext } from './typescript-data.ts';
import { tsParam, tsVariable, type TsTaskNodes } from './typescript-flow.ts';

export function moduleExports(unit: LoweredUnit) {
  const owners = new Map<string, string>();
  const claim = (name: string, owner: string, source: SourceSpan) => {
    const previous = owners.get(name);
    if (previous !== undefined)
      unsupportedHostName(
        unit.target,
        name,
        source,
        'Two native exports require this module binding.',
        [previous, owner]
      );
    owners.set(name, owner);
  };
  for (const { exportName, binding } of unit.ir.keys)
    if (exportName !== undefined) claim(exportName, binding.id, binding.source);
  return claim;
}

function validateExternBinding(
  extern: ExternIR,
  target: EsmTarget,
  bindings: EsmExternBindings | undefined,
  source: SourceSpan,
  callPath: readonly string[],
  claim: ReturnType<typeof moduleExports>,
  identifierExports: boolean
): { binding: EsmBinding; result: string } {
  const b = requireExternBinding(extern, target, bindings, source, callPath);
  if (
    identifierExports &&
    (!IDENT_RE.test(b.export) || !b.module.trim() || /[\u0000-\u001f\u007f]/u.test(b.module))
  )
    unsupportedHostName(
      target,
      extern.name,
      source,
      'Use a nonempty module specifier and a native export identifier.',
      [...callPath]
    );
  const { binding } = extern;
  const result = `${binding.name.slice(0, 1).toUpperCase()}${binding.name.slice(1)}Result`;
  claim(result, binding.id, binding.source);
  return { binding: b, result };
}

/** Diagnose reached task extern bindings in legacy order without invoking a legacy emitter. */
export function checkTaskExterns(
  unit: LoweredUnit,
  bindings: EsmExternBindings | undefined,
  claim: ReturnType<typeof moduleExports>,
  identifierExports = false
): void {
  const { target } = unit;
  if (!isEsmTarget(target)) throw new TypeError('Expected an ESM target.');
  for (const { extern, source, callPath } of unit.reachedExterns)
    validateExternBinding(extern, target, bindings, source, callPath, claim, identifierExports);
}

export function bindTaskExterns(
  unit: LoweredUnit,
  data: DataContext,
  names: NameAllocator,
  imports: ImportBag,
  bindings: EsmExternBindings | undefined,
  claim: ReturnType<typeof moduleExports>,
  identifierExports = false
) {
  const { target, ir } = unit;
  if (!isEsmTarget(target)) throw new TypeError('Expected an ESM target.');
  const externs = new Map(ir.externs.map((ext) => [ext.binding.id, ext]));
  const locals = new Map<string, string>();
  const declarations: ts.Statement[] = [];
  for (const { extern, source, callPath } of unit.reachedExterns) {
    const { binding: b, result } = validateExternBinding(
      extern,
      target,
      bindings,
      source,
      callPath,
      claim,
      identifierExports
    );
    const { binding } = extern;
    locals.set(
      binding.id,
      imports.add(b.module, b.export, identifierExports ? `${binding.name}Extern` : binding.name)
    );
    const local = names.take(result);
    declarations.push(
      f.createTypeAliasDeclaration(
        local === result ? [f.createModifier(ts.SyntaxKind.ExportKeyword)] : undefined,
        local,
        undefined,
        tsTypeNode(data, binding.type)
      )
    );
    if (local !== result)
      declarations.push(
        f.createExportDeclaration(
          undefined,
          true,
          f.createNamedExports([f.createExportSpecifier(false, id(local), id(result))])
        )
      );
  }
  const support = (name: string) => id(imports.add('@proto.ui/compiler/support/owned-tasks', name));
  const read = moduleValueReader(data, (name) =>
    id(imports.add('@proto.ui/compiler/support/values', name))
  );
  const command =
    (owner?: string): TsTaskNodes['command'] =>
    (statement, scope, expression) => {
      const ext = externs.get(statement.extern)!;
      // Capture before the segment publishes. The host invokes the command only afterwards.
      const before: ts.Statement[] = [];
      const args: ts.Expression[] = statement.args.map((arg, i) => {
        const local = scope.take('arg');
        before.push(tsVariable(local, expression(arg), tsTypeNode(data, ext.params[i]!.type)));
        return id(local);
      });
      const signal = scope.take('$signal');
      args.push(id(signal));
      let value: ts.Expression;
      if (ext.intrinsic === 'delay') value = call(support('ownedDelay'), args);
      else {
        const raw = scope.take('$value'),
          origin = owner ? `${owner}.${ext.binding.name}` : ext.name;
        value = call(support('checkTaskResult'), [
          call(id(locals.get(statement.extern)!), args),
          f.createArrowFunction(
            undefined,
            undefined,
            [tsParam(raw)],
            undefined,
            undefined,
            read(ext.binding.type, id(raw), f.createStringLiteral(origin))
          ),
        ]);
      }
      return {
        before,
        operation: f.createArrowFunction(
          undefined,
          undefined,
          [tsParam(signal)],
          undefined,
          undefined,
          value
        ),
      };
    };
  return { declarations, command };
}
