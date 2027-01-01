import {
  childExprs,
  lookupDataType,
  stmtExprs,
  walkExpr,
  walkStmts,
  type ComponentBody,
  type Expr,
  type ValueType,
} from '../ir.ts';
import type { LoweredUnit } from '../middle.ts';

/**
 * The types of a focus request that a caller hands to an action, when the action does nothing with
 * it but hand it on. Every other use of an optional value has no native form yet.
 */
export function focusRequestTypes(
  unit: LoweredUnit,
  bodies: readonly ComponentBody[]
): ReadonlySet<ValueType> {
  const requests = new Set<ValueType>();
  unit.ir.types.forEach((type, i) => {
    if (type.kind !== 'optional') return;
    const record = lookupDataType(unit.ir.types, type.value);
    if (record?.kind !== 'record') return;
    const plain = record.fields.every(
      (field) => field.optional && (field.type === 'text' || field.type === 'bool')
    );
    if (plain) requests.add(`data:${i}`).add(type.value);
  });
  if (!requests.size) return requests;
  const reads = (expr: Expr) => {
    const type = unit.expressionTypes.get(expr);
    if (type) requests.delete(type);
  };
  for (const fn of bodies.flatMap((body) => body.behaviors))
    walkStmts(fn.body, (stmt) => {
      if (stmt.kind === 'match') reads(stmt.value);
      for (const expr of stmtExprs(stmt)) walkExpr(expr, (node) => childExprs(node).forEach(reads));
    });
  return requests;
}
