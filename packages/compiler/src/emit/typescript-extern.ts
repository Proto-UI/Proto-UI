/** Checked ESM task bindings and result declarations for TypeScript modules. */
import ts from 'typescript';
import type { SharedModules } from '../shared-declarations.ts';
import type { SharedFunctions } from '../shared-functions.ts';
import type { SourceSpan } from '../ir.ts';
import type { LoweredUnit } from '../middle.ts';
import {
  isEsmTarget,
  requireExternBinding,
  type EsmExternBindings,
} from '../targets/extern-bindings.ts';
import { unsupportedHostName } from '../targets/validate.ts';
import { IDENT_RE, type ImportBag, type NameAllocator } from './names.ts';
import { call, factory as f, identifier as id } from './typescript-ast.ts';
import { moduleValueReader, tsTypeNode, type DataContext } from './typescript-data.ts';
import { tsParam, tsVariable, type TsTaskNodes } from './typescript-flow.ts';

export interface TsEmitOptions {
  bindings?: EsmExternBindings;
  trustedHostTypes?: boolean;
  componentName?: string;
  /** Modules that declare a Context key or anatomy family of this component, by its id. */
  shared?: SharedModules;
  /** Pure derived functions declared in a shared module instead of locally. */
  sharedFunctions?: SharedFunctions;
  /**
   * Where the style tokens go. By default they are the element's class, for a project with Tailwind.
   * With `attribute` they are its `data-pui-style`, which the style sheet of the Proto UI CLI reads,
   * so the caller's own classes win over them.
   */
  styleTokens?: StyleTokensOutput;
}

export type StyleTokensOutput = 'class' | 'attribute';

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
    locals.set(
      binding.id,
      imports.add(b.module, b.export, identifierExports ? `${binding.name}Extern` : binding.name)
    );
    const result = `${binding.name.slice(0, 1).toUpperCase()}${binding.name.slice(1)}Result`;
    claim(result, binding.id, binding.source);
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
