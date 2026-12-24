import ts from 'typescript';
import {
  call,
  factory as f,
  identifier as id,
  member,
  propertyName,
  readonlyField,
  withOrigin,
} from '../typescript-ast.ts';
import { tsBlock as block, tsVariable as variable } from '../typescript-flow.ts';
import { invokeBehavior } from './expressions.ts';
import { exprStmt, type LowerBodyContext } from './types.ts';

export function emitProjections(
  ctx: LowerBodyContext,
  properties: ts.ObjectLiteralElementLike[]
): void {
  const {
    ir,
    info,
    projectionName,
    hasHandle,
    typeOf,
    functions,
    fixed,
    published,
    renderInputs,
    current,
    styleProjection,
    accepted,
    declarations,
  } = ctx;
  const owner = ctx.publicOwner!.expression;
  const readOwner = () => call(member(owner, 'read'));
  const snapshot = accepted;
  const exported = [f.createModifier(ts.SyntaxKind.ExportKeyword)];
  const projectionFields = ir.projections.map(({ name, fn }) => {
    const projBinding = functions.get(fn)!.binding;
    const type = typeOf(projBinding.type);
    properties.push(
      withOrigin(
        f.createGetAccessorDeclaration(
          undefined,
          propertyName(name),
          [],
          type,
          block([
            info.behaviors.get(fn)!.readsInputs
              ? variable(current, readOwner())
              : exprStmt(readOwner()),
            withOrigin(
              f.createReturnStatement(invokeBehavior(ctx, fn, [], snapshot)),
              projBinding.source,
              name
            ),
          ])
        ),
        projBinding.source,
        name
      )
    );
    return readonlyField(name, type);
  });
  if (hasHandle)
    declarations.push(
      f.createInterfaceDeclaration(exported, projectionName, undefined, undefined, projectionFields)
    );
  if (ir.projections.length)
    ctx.publicAppearance = fixed.length
      ? member(published ?? id(renderInputs), 'styleProjection')
      : styleProjection();
}
