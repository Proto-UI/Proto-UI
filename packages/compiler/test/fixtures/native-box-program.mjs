import assert from 'node:assert/strict';
import ts from 'typescript';
import { loadProgram } from '../golden/harness.mjs';

// The embedded programs predate Root Surface declarations. This replay authors
// an explicit box for ordinary subjects and the enumerated button owners.
// No template shape selects a Root Surface.
const declaration = `rootSurface: { resolution: { kind: 'materialized' }, layout: {
  kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block',
  'web-components': 'block', gpui: 'box', flutter: 'box' } } },`;

function declareBoxes(text, declaration) {
  const source = ts.createSourceFile('fixture.ts', text, ts.ScriptTarget.Latest, true);
  const positions = [];
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'definePrototype' &&
      node.arguments[0] &&
      ts.isObjectLiteralExpression(node.arguments[0])
    ) {
      const definition = node.arguments[0];
      assert.ok(
        !definition.properties.some(
          (property) =>
            property.name &&
            (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
            property.name.text === 'rootSurface'
        ),
        'Embedded fixture already declares its surface; use its authored source directly'
      );
      positions.push(definition.getStart(source) + 1);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  for (const position of positions.sort((a, b) => b - a))
    text = text.slice(0, position) + declaration + text.slice(position);
  return text;
}

export async function nativeBoxProgram(entry) {
  assert.ok(entry, 'Native fixture must have a manifest entry');
  const buttons = new Set([
    'override/local-only-web/NativeLocal-d16d9049',
    'virtual/local-only-react/LocalCounter-106ce5ad',
    'override/producer-evaluation-provenance/Probe-05447789',
  ]);
  const root = buttons.has(entry.id)
    ? declaration.replace("kind: 'materialized'", "kind: 'declared', tag: 'button'")
    : declaration;
  const author = (text) => {
    if (
      entry.id === 'virtual/local-only-react/LocalCounter-106ce5ad' &&
      text.includes('definePrototype')
    ) {
      const conditional = "view.get(count) === 2 ? 'two' : view.get(count) === 1 ? 'one' : 'zero'";
      assert.ok(text.includes(conditional), 'LocalCounter must retain its three-way caption');
      text = text
        .replace(conditional, 'view.get(label)')
        .replace(
          "      def.event.on('press.commit', increment);",
          "      const label = def.derive('label', read => read.get(count) === 2 ? 'two' : read.get(count) === 1 ? 'one' : 'zero');\n      def.event.on('press.commit', increment);"
        );
    }
    if (entry.id === 'override/local-only-web/NativeLocal-d16d9049') {
      const disabled = "const disabled = def.derive('disabled', read => read.get(count) >= 4);";
      assert.ok(text.includes(disabled), 'NativeLocal must retain its disabled policy');
      text = text
        .replace('import { definePrototype }', 'import { asAccessible, definePrototype }')
        .replace(disabled, disabled + "\n      asAccessible().state('disabled', disabled);");
      const templateOwner =
        "view.el('button', { disabled: view.get(disabled) }, [view.get(label)])";
      assert.ok(text.includes(templateOwner), 'NativeLocal must retain its scalar caption');
      // The old inferred owner is now declared(button); its caption remains TemplateChildren.
      text = text.replace(templateOwner, 'view.get(label)');
    }
    return declareBoxes(text, root);
  };
  const authored = { ...entry };
  if (entry.source !== undefined) authored.source = author(entry.source);
  if (entry.files)
    authored.files = Object.fromEntries(
      Object.entries(entry.files).map(([name, text]) => [name, author(text)])
    );
  const result = await loadProgram(authored);
  assert.equal(result.status, 'produced', `${entry.id}: ${JSON.stringify(result.diagnostics)}`);
  return result;
}
