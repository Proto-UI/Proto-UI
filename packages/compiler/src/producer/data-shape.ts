import ts from 'typescript';
import { checkDataShape } from '../ir/data-shape.ts';
import { unwrap } from '../frontend.ts';
import { fail, type ProducerHost } from './context.ts';

// Read syntax only. Setup values may contain getters or have been computed by user code.
export function staticDataShape(host: ProducerHost, source: ts.Expression): string {
  const active = new Set<ts.Node>();
  const bad = (node: ts.Node, message = 'Expected a static literal or module constant.'): never =>
    fail('producer/data', node, `data.admit: ${message}`);
  function read(raw: ts.Expression): unknown {
    const node = unwrap(raw);
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isArrayLiteralExpression(node)) return node.elements.map(read);
    if (ts.isObjectLiteralExpression(node)) {
      const result: Record<string, unknown> = Object.create(null);
      for (const prop of node.properties) {
        if (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop))
          return bad(prop);
        const key = host.keyOf(prop.name);
        if (
          typeof key !== 'string' ||
          Object.hasOwn(result, key) ||
          (key === '__proto__' && !ts.isComputedPropertyName(prop.name))
        )
          return bad(prop);
        result[key] = read(ts.isPropertyAssignment(prop) ? prop.initializer : prop.name);
      }
      return result;
    }
    if (ts.isIdentifier(node)) {
      const decl = host.symOf(node)?.valueDeclaration;
      if (
        decl &&
        ts.isVariableDeclaration(decl) &&
        ts.isVariableDeclarationList(decl.parent) &&
        decl.parent.flags & ts.NodeFlags.Const &&
        ts.isSourceFile(decl.parent.parent.parent) &&
        decl.initializer &&
        !active.has(decl)
      ) {
        active.add(decl);
        const value = read(decl.initializer);
        active.delete(decl);
        return value;
      }
    }
    return bad(node);
  }
  const shape = read(source);
  checkDataShape(shape, (message) => bad(source, message));
  return JSON.stringify(shape);
}
