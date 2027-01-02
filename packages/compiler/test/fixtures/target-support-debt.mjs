import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import { PROTO_TARGETS } from '../../../core/src/targets.ts';

const targetIds = new Set(PROTO_TARGETS);
const missingSupport =
  /does not implement|not implemented|does not support|not supported|unsupported|does not lower|cannot lower/i;

/** Count two narrowly defined anti-patterns, not runtime support or coverage. */
export function targetSupportDebt(source, file = 'fixture.ts') {
  const tree = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    false,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const counts = [0, 0];
  const hasMissingSupportAssertion = (expected) => {
    let regex = false,
      prose = false,
      backendIdentity = false;
    const inspect = (node) => {
      if (
        ts.isRegularExpressionLiteral(node) ||
        ((ts.isNewExpression(node) || ts.isCallExpression(node)) &&
          ts.isIdentifier(node.expression) &&
          node.expression.text === 'RegExp')
      ) {
        regex = true;
        prose ||= missingSupport.test(node.getText(tree));
      }
      if (ts.isStringLiteralLike(node))
        backendIdentity ||= node.text === 'host-lowering' || node.text === 'backend-missing';
      ts.forEachChild(node, inspect);
    };
    expected.forEach(inspect);
    return prose || (regex && backendIdentity);
  };
  const visit = (node) => {
    if (ts.isArrayLiteralExpression(node) && node.elements.length >= 2) {
      if (node.elements.every((item) => ts.isStringLiteralLike(item) && targetIds.has(item.text)))
        counts[0]++;
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      const expected =
        method === 'throws' || method === 'rejects'
          ? node.arguments.slice(1)
          : method === 'toThrow' || method === 'toThrowError'
            ? node.arguments
            : [];
      if (hasMissingSupportAssertion(expected)) counts[1]++;
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return counts;
}

export function collectTargetSupportDebt(compilerDir) {
  const results = {};
  const visit = (dir) => {
    for (const entry of readdirSync(new URL(`${dir}/`, compilerDir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory() && !['golden', 'goldens'].includes(entry.name)) visit(rel);
      else if (entry.isFile() && /\.(?:[cm]?[jt]s|tsx|ts\.txt)$/.test(entry.name)) {
        const counts = targetSupportDebt(readFileSync(new URL(rel, compilerDir), 'utf8'), rel);
        if (counts.some(Boolean)) results[rel] = counts;
      }
    }
  };
  visit('src');
  visit('test');
  return results;
}
