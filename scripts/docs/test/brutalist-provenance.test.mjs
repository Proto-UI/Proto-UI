import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
const pin = '3306a802724874a85f93079702b2795370a279d4';

// Section borders are optional: the current public parts default divider to
// false and admit their border only through a Rule that requires divider=true.
// Inspect actual style calls, so a conditional token does not look like an
// unconditional section border merely because it occurs in the source file.
const assertOptionalDivider = (implementation, part) => {
  const source = ts.createSourceFile(
    `${part}.proto.ts`,
    implementation,
    ts.ScriptTarget.Latest,
    true
  );
  const propDefinitions = [];
  const rules = [];
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isCallExpression(node.initializer) &&
      node.initializer.expression.getText(source) === 'def.props.define' &&
      node.initializer.arguments[0] &&
      ts.isObjectLiteralExpression(node.initializer.arguments[0])
    ) {
      propDefinitions.push({
        propsVar: node.name.text,
        object: node.initializer.arguments[0],
      });
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.getText(source) === 'def.rule' &&
      node.arguments[0] &&
      ts.isObjectLiteralExpression(node.arguments[0])
    ) {
      rules.push(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  const propertyNamed = (object, name) =>
    object.properties.find(
      (prop) =>
        ts.isPropertyAssignment(prop) &&
        (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) &&
        prop.name.text === name
    );

  const dividerProps = propDefinitions.filter((entry) => propertyNamed(entry.object, 'divider'));
  assert.ok(dividerProps.length > 0, `${part} defines divider via def.props.define`);
  for (const { object } of dividerProps) {
    const dividerInit = propertyNamed(object, 'divider').initializer;
    assert.ok(
      ts.isObjectLiteralExpression(dividerInit),
      `${part} divider prop is declared with an options object`
    );
    const defaultProp = propertyNamed(dividerInit, 'default');
    assert.ok(
      defaultProp && defaultProp.initializer.kind === ts.SyntaxKind.FalseKeyword,
      `${part} divider defaults to false`
    );
  }
  const propsVars = new Set(dividerProps.map((entry) => entry.propsVar));

  const borderTokenPattern = /\bborder-(?:t|b|l|r|x|y)(?:-|\b)|\bborder-\d/;
  const borderRules = rules.filter((object) => {
    const style = propertyNamed(object, 'style');
    return style && borderTokenPattern.test(style.initializer.getText(source));
  });
  assert.ok(borderRules.length > 0, `${part} retains its explicit divider style`);

  for (const object of borderRules) {
    const when = propertyNamed(object, 'when')?.initializer;
    assert.ok(
      when &&
        ts.isArrowFunction(when) &&
        when.parameters.length === 1 &&
        ts.isIdentifier(when.parameters[0].name),
      `${part} divider border rule uses an arrow guard with one reader parameter`
    );
    const readParam = when.parameters[0].name.text;
    const isDividerRead = (expr) => {
      if (
        !ts.isCallExpression(expr) ||
        !ts.isPropertyAccessExpression(expr.expression) ||
        expr.expression.getText(source) !== `${readParam}.get` ||
        expr.arguments.length !== 1
      )
        return false;
      const target = expr.arguments[0];
      return (
        ts.isPropertyAccessExpression(target) &&
        target.name.text === 'divider' &&
        propsVars.has(target.expression.getText(source))
      );
    };
    const requiresDivider = (condition) => {
      if (ts.isParenthesizedExpression(condition)) return requiresDivider(condition.expression);
      if (ts.isBinaryExpression(condition)) {
        if (condition.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
          return requiresDivider(condition.left) || requiresDivider(condition.right);
        if (condition.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken) {
          const leftTrue = condition.left.kind === ts.SyntaxKind.TrueKeyword;
          const rightTrue = condition.right.kind === ts.SyntaxKind.TrueKeyword;
          return (
            (isDividerRead(condition.left) && rightTrue) ||
            (leftTrue && isDividerRead(condition.right))
          );
        }
      }
      return false;
    };
    assert.ok(requiresDivider(when.body), `${part} border requires divider=true`);
  }
};

for (const path of [
  'packages/prototypes/brutalist/README.md',
  'apps/www/src/content/docs/en/ui-libraries/brutalist/design-contract.mdx',
  'apps/www/src/content/docs/zh-cn/ui-libraries/brutalist/design-contract.mdx',
  'internal/governance/package-surface-map.md',
  'internal/governance/package-surface-map.zh-CN.md',
]) {
  test(`${path} distinguishes maintained implementation from visual provenance`, () => {
    const source = read(path);
    const brutalistSection = path.includes('package-surface-map')
      ? source.split('### 8.3 `@proto.ui/prototypes-brutalist`')[1].split('\n---')[0]
      : source;
    assert.doesNotMatch(
      brutalistSection,
      /contributor-authored|贡献者原创|only general Neo-Brutalist visual references/i
    );
    assert.match(brutalistSection, /neobrutalism(?:\.dev|-components)/);
    assert.ok(brutalistSection.includes(pin));
    assert.match(brutalistSection, /MIT/);
    assert.match(brutalistSection, /semantic implementation|语义实现/);
  });
}

test('the visual source retains its author and complete MIT notice separately from semantics', () => {
  const source = read('packages/prototypes/brutalist/THIRD_PARTY_NOTICES.md');
  assert.ok(source.includes(pin));
  assert.match(source, /Copyright \(c\) 2023 Samuel Breznjak/);
  assert.match(source, /Permission is hereby granted/);
  assert.match(source, /THE SOFTWARE IS PROVIDED "AS IS"/);
  const authority = read('spec/knowledge/K-BRUTALIST-0001.yaml');
  assert.match(authority, /preserving license attribution for adapted recipes/);
  assert.match(authority, /Proto UI maintains its own semantic implementation/);
});

for (const locale of ['en', 'zh-cn']) {
  test(`${locale} Card docs explain the black frame and opt-in section dividers`, () => {
    const source = read(
      `apps/www/src/content/docs/${locale}/ui-libraries/brutalist/components/card.mdx`
    );
    assert.doesNotMatch(source, /ink frame|方向性 ink 分隔线|foreground.*重绘/);
    for (const part of ['header', 'footer']) {
      const implementation = read(`packages/prototypes/brutalist/src/card/${part}.proto.ts`);
      assertOptionalDivider(implementation, part);
      const catalog = read(`spec/prototypes/P-BRUTALIST-CARD-${part.toUpperCase()}.yaml`);
      assert.match(catalog, /^summary:.*without mandatory section borders/m);
    }
    const prose = source.split('\n---\n').at(-1);
    assert.match(
      prose,
      locale === 'en' ? /2px[^\n.]*black (?:frame|border)/i : /2px[^\n。]*黑色(?:外框|边框)/
    );
    assert.match(
      source,
      locale === 'en'
        ? /Header[^\n.]*Footer[^\n.]*\b(?:without|no)\b[^\n.]*borders?[^\n.]*\bdefault\b/i
        : /Header[^\n。]*Footer[^\n。]*默认[^\n。]*(?:不加|没有|无)[^\n。]*边框/
    );
    assert.match(
      prose,
      locale === 'en'
        ? /divider=\{true\}[^\n.]*2px[^\n.]*dividers?/i
        : /divider=\{true\}[^\n。]*2px[^\n。]*分隔线/
    );
    for (const part of ['Header', 'Footer']) {
      const api = source.split(`### BrutalistCard${part}\n`)[1]?.split('\n##')[0];
      assert.ok(api, `${locale} documents the ${part} API`);
      assert.match(api, /name:\s*'divider',\s*type:\s*'boolean',\s*default:\s*'false'/);
    }
    assert.match(
      read('packages/prototypes/brutalist/src/card/root.proto.ts'),
      /border-2 border-black/
    );
    // The Web Component adapter tests in packages/prototypes/brutalist/test/card.test.ts
    // cover the Root frame and both section dividers before, during, and after opt-in.
  });
}

test('optional divider guard rejects unconditional, default-on, or OR-guarded borders', () => {
  const guardedRule = `def.rule({
    when: (read) => read.get(props.divider) === true,
    style: tw('border-b-2 border-foreground'),
  });`;
  const layoutRule = `def.rule({
    when: () => true,
    style: tw('flex items-start justify-between gap-4'),
  });`;
  const sourceWith = (dividerDefault, ...rules) => `
    setup(def) {
      const props = def.props.define({
        divider: { type: 'boolean', default: ${dividerDefault}, empty: 'fallback' },
      });
      ${rules.join('\n')}
    }
  `;

  assert.doesNotThrow(() =>
    assertOptionalDivider(
      sourceWith(
        'false',
        layoutRule,
        guardedRule,
        `def.rule({
          when: (read) => read.get(props.divider) === true && read.get(size) === 'sm',
          style: tw('border-b-2'),
        });`
      ),
      'synthetic'
    )
  );

  assert.throws(
    () =>
      assertOptionalDivider(
        sourceWith(
          'false',
          layoutRule,
          `def.rule({
            when: () => true,
            style: tw('border-b-2 border-foreground'),
          });`
        ),
        'synthetic'
      ),
    /divider/
  );

  assert.throws(
    () => assertOptionalDivider(sourceWith('true', guardedRule), 'synthetic'),
    /divider/
  );

  assert.throws(
    () =>
      assertOptionalDivider(
        sourceWith(
          'false',
          `def.rule({
            when: (read) => read.get(props.divider) === true || read.get(size) === 'sm',
            style: tw('border-b-2 border-foreground'),
          });`
        ),
        'synthetic'
      ),
    /divider/
  );

  assert.throws(
    () =>
      assertOptionalDivider(
        sourceWith(
          'false',
          guardedRule,
          `def.rule({
            when: () => true,
            style: tw('border-t border-black'),
          });`
        ),
        'synthetic'
      ),
    /divider/
  );
});
