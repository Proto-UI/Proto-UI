import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram } from '../../../compiler/src/frontend.ts';
import { produceComponentIR } from '../../../compiler/src/producer.ts';
import { resolveRootSurface, rootSurfaceContractOf } from '../../../compiler/src/root-surface.ts';

const repository = path.resolve(import.meta.dirname, '../../../..');
const manifest = JSON.parse(
  fs.readFileSync(path.join(repository, 'scripts/prototypes/root-surface-shadcn.json'), 'utf8')
);
const pilot = JSON.parse(
  fs.readFileSync(path.join(repository, 'scripts/prototypes/root-surface-pilot.json'), 'utf8')
);
const entries = [
  ...manifest.entries,
  ...pilot.entries.filter((entry) => entry.file.startsWith('packages/prototypes/shadcn/')),
].filter((entry) =>
  fs.readFileSync(path.join(repository, entry.file), 'utf8').includes("'@proto.ui/core/authoring'")
);
const program = createProtoProgram({
  rootNames: entries.map((entry) => path.join(repository, entry.file)),
  project: path.join(repository, 'tsconfig.json'),
});

// These split/0.4 parts render caller content directly under the Root Surface.
const slotChildren = new Set([
  'shadcn-autocomplete-label',
  'shadcn-calendar-caption',
  'shadcn-calendar-weekdays',
  'shadcn-combobox-label',
  'shadcn-command-label',
  'shadcn-tooltip-group',
  'shadcn-tooltip-root',
  'shadcn-tooltip-trigger',
  'shadcn-virtual-list-content',
]);

for (const entry of entries) {
  test(`${entry.name} preserves closed-world admission and reviewed TemplateChildren`, () => {
    const result = produceComponentIR(program, {
      fileName: path.join(repository, entry.file),
      publicName: 'RootSurfaceConsumer',
    });
    // The public scope also bridges the legacy nullable ContextKey. Its pure
    // scope04 counterpart below is the closed-world compiler entry; keep the
    // bridge's existing unsupported-value diagnostic rather than casting it away.
    if (entry.name === 'shadcn-style-scope' && result.status === 'unavailable') {
      assert.equal(result.diagnostics.length, 1);
      const diagnostic = result.diagnostics[0];
      assert.equal(diagnostic.code, 'PUI_COMPILER_MISSING');
      assert.equal(diagnostic.capabilityKey, 'producer/value-type');
      assert.match(diagnostic.message, /Unsupported union .*\| null\./);
      assert.equal(path.basename(diagnostic.location.file), 'context.ts');
      return;
    }
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.ok(result.component.rootSurface);
    assert.deepEqual(rootSurfaceContractOf(result.component.rootSurface), entry.rootSurface);
    if (
      entry.template === 'native-empty' ||
      /^shadcn-(autocomplete|combobox|command)-separator$/.test(entry.name)
    )
      assert.equal(result.component.view.kind, 'empty');
    if (slotChildren.has(entry.name)) assert.equal(result.component.view.kind, 'slot');
    if (entry.template === 'unwrap-authoring-root')
      assert.notEqual(result.component.view.kind, 'element', 'obsolete authoring root survived');
  });
}

const commandFile = path.join(
  repository,
  'apps/www/src/content/docs/drawer-command-buttons.shared.ts'
);
const commandProgram = createProtoProgram({
  rootNames: [commandFile],
  project: path.join(repository, 'tsconfig.json'),
});
for (const exportName of ['drawerTriggerButton', 'drawerCloseButton']) {
  test(`${exportName} is one explicit carrier with caller TemplateChildren`, () => {
    const result = produceComponentIR(commandProgram, { fileName: commandFile, exportName });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    assert.equal(result.component.rootSurface.resolution.kind, 'host');
    assert.equal(result.component.rootSurface.layout.targets['web-components'], 'inline-flex');
    assert.equal(result.component.view.kind, 'slot');
  });
}

// These factories retain the legacy core API rather than masquerading as 0.4
// authoring. Runtime barrel tests bind each actual instance to these reviewed
// declarations; the compiler contract boundary must accept the same six profiles.
for (const entry of manifest.manualFactories) {
  test(`${entry.file}/${entry.declaration} resolves its reviewed carrier on all six compiler targets`, () => {
    for (const target of ['react', 'vue3', 'vue2', 'web-components', 'gpui', 'flutter']) {
      const resolved = resolveRootSurface(entry.rootSurface, target);
      assert.notEqual(typeof resolved, 'string', `${target}: ${resolved}`);
      assert.equal(resolved.owner, 'root-surface');
      assert.deepEqual(resolved.resolution, entry.rootSurface.resolution);
      const expected =
        entry.rootSurface.layout.kind === 'neutral'
          ? target === 'gpui' || target === 'flutter'
            ? 'boxless'
            : 'contents'
          : entry.rootSurface.layout.targets[target];
      assert.equal(resolved.layout, expected);
    }
  });
}
