import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { createHookSourceSummaryContext } from '../src/services/hook-source-summary';

type FunctionForm = 'declaration' | 'arrow' | 'expression';
type PropertyForm = 'shorthand' | 'explicit' | 'parenthesized';

function functionText(form: FunctionForm, name: string, parameter: string): string {
  if (form === 'declaration') return `function ${name}(${parameter}) { return ${parameter}; }`;
  if (form === 'arrow') return `const ${name} = (${parameter}) => ${parameter};`;
  return `const ${name} = function (${parameter}) { return ${parameter}; };`;
}

function propertyText(form: PropertyForm, name: string): string {
  if (form === 'shorthand') return name;
  if (form === 'explicit') return `${name}: ${name}`;
  return `${name}: (${name})`;
}

function fixture(text: string) {
  const source = ts.createSourceFile('/hook-shorthand.ts', text, ts.ScriptTarget.Latest, true);
  const context = createHookSourceSummaryContext();
  context.registerSource(source);
  return { source, context };
}

function objectNamed(source: ts.SourceFile, name: string): ts.ObjectLiteralExpression {
  let found: ts.ObjectLiteralExpression | undefined;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      node.initializer &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      found = node.initializer;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (!found) throw new Error(`Missing object ${name}`);
  return found;
}

function functionNamed(source: ts.SourceFile, form: FunctionForm, name: string) {
  for (const statement of source.statements) {
    if (form === 'declaration' && ts.isFunctionDeclaration(statement) && statement.name?.text === name)
      return statement;
    if (form !== 'declaration' && ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && declaration.name.text === name)
          return declaration.initializer;
      }
    }
  }
  throw new Error(`Missing function ${name}`);
}

describe('hook source shorthand function properties', () => {
  const cases = (['declaration', 'arrow', 'expression'] as const).flatMap((functionForm) =>
    (['shorthand', 'explicit', 'parenthesized'] as const).map((propertyForm) => ({
      functionForm,
      propertyForm,
    }))
  );

  it.each(cases)(
    'resolves $propertyForm $functionForm properties to the exact function',
    ({ functionForm, propertyForm }) => {
      const { source, context } = fixture(
        [
          functionText(functionForm, 'setup', 'def'),
          functionText(functionForm, 'projectHandle', 'result'),
          `const config = { ${propertyText(propertyForm, 'setup')}, ${propertyText(propertyForm, 'projectHandle')} };`,
        ].join('\n')
      );
      const config = objectNamed(source, 'config');
      for (const name of ['setup', 'projectHandle']) {
        const property = config.properties.find((candidate) =>
          ts.isShorthandPropertyAssignment(candidate)
            ? candidate.name.text === name
            : ts.isPropertyAssignment(candidate) &&
              ((ts.isIdentifier(candidate.name) && candidate.name.text === name) ||
                (ts.isStringLiteral(candidate.name) && candidate.name.text === name))
        );
        expect(property).toBeDefined();
        const expression = ts.isPropertyAssignment(property!) ? property!.initializer : property!;
        expect(context.resolveSourceFunction(expression, source)).toBe(
          functionNamed(source, functionForm, name)
        );
      }
    }
  );

  it('keeps an unknown shorthand name unresolved', () => {
    const { source, context } = fixture('const config = { missing };');
    const property = objectNamed(source, 'config').properties[0]!;
    expect(context.resolveSourceFunction(property, source)).toBeNull();
  });

  it('resolves the nearest lexical shorthand binding instead of a same-named outer function', () => {
    const { source, context } = fixture(
      [
        'function setup(def) { return def; }',
        'const config = { setup };',
        '{ function setup(def) { return "inner"; } const selected = { setup }; }',
      ].join('\n')
    );
    const selected = objectNamed(source, 'selected');
    const inner = selected.properties[0]!;
    const resolved = context.resolveSourceFunction(inner, source);
    expect(resolved).not.toBeNull();
    expect(resolved?.getText(source)).toContain('inner');
  });
});
