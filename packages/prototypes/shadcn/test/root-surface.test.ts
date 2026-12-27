import { afterEach, describe, expect, it } from 'vitest';
import manifest from '../../../../scripts/prototypes/root-surface-shadcn.json';
import { type Prototype } from '@proto.ui/core';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { resolveRuntimeRootSurface } from '../../../adapters/base/src/host/root-surface';
import { styleScope } from '../src/style-scope';
import { checkboxRoot, checkboxIndicator } from '../src/checkbox';
import { tableRoot, tableCaption, tableRow, tableCell, tableHeaderCell } from '../src/table';
import inputRoot from '../src/input';
import textareaRoot from '../src/textarea';
import { imageRoot } from '../src/image';
import { textRoot } from '../src/text';
import { transition } from '../src/transition';
import { autocompleteLabel, autocompleteSeparator } from '../src/autocomplete';
import { comboboxLabel, comboboxSeparator } from '../src/combobox';
import { commandLabel, commandSeparator } from '../src/command';
import { calendarCaption, calendarWeekdays } from '../src/calendar';
import { virtualListContent } from '../src/virtual-list';

// Inspect real exported prototypes, including multi-declaration files, rather than a
// source spelling or a checked-in count. Hooks/functions are not standalone nodes.
type CorpusImportMeta = ImportMeta & {
  glob(pattern: string, options: { eager: true }): Record<string, Record<string, unknown>>;
};
const modules = {
  ...(import.meta as CorpusImportMeta).glob('../src/**/*.proto.ts', { eager: true }),
  ...(import.meta as CorpusImportMeta).glob('../src/**/index.ts', { eager: true }),
};
const prototypes = new Map<string, Prototype>();
for (const module of Object.values(modules)) {
  for (const exported of Object.values(module as Record<string, unknown>)) {
    if (!exported || typeof exported !== 'object') continue;
    const prototype = exported as Prototype;
    if (prototype.name?.startsWith('shadcn-') && typeof prototype.setup === 'function')
      prototypes.set(prototype.name, prototype);
  }
}

const flush = async () => {
  for (let index = 0; index < 8; index++) await Promise.resolve();
};
afterEach(() => document.body.replaceChildren());

describe('Shadcn explicit Root Surface contracts', () => {
  it.each([...prototypes.values()])('$name resolves one explicit DOM carrier', (prototype) => {
    expect(prototype.rootSurface).toBeDefined();
    // Admission checks declared tags against real native capability modules too.
    expect(() => AdaptToWebComponent(prototype, { register: false })).not.toThrow();
    for (const target of ['react', 'vue3', 'vue2', 'web-components'] as const) {
      const resolved = resolveRuntimeRootSurface(prototype, target);
      expect(resolved).toBeDefined();
      expect(resolved!.display).toBeTruthy();
      expect(resolved!.customElementIsSurface).toBe(
        target === 'web-components' && prototype.rootSurface!.resolution.kind === 'host'
      );
    }
  });

  it.each([
    ['autocomplete/label', autocompleteLabel],
    ['autocomplete/separator', autocompleteSeparator],
    ['combobox/label', comboboxLabel],
    ['combobox/separator', comboboxSeparator],
    ['command/label', commandLabel],
    ['command/separator', commandSeparator],
    ['calendar/caption', calendarCaption],
    ['calendar/weekdays', calendarWeekdays],
    ['virtual-list/content', virtualListContent],
  ] as const)('%s exports its standalone reviewed Root Surface', (part, prototype) => {
    const file = `packages/prototypes/shadcn/src/${part}.proto.ts`;
    const entry = manifest.entries.find((candidate) => candidate.file === file);
    expect(entry, file).toBeDefined();
    expect(prototype.name).toBe(entry!.name);
    expect(prototype.rootSurface).toEqual(entry!.rootSurface);
    expect(modules[`../src/${part}.proto.ts`].default).toBe(prototype);
  });

  it.each(manifest.manualFactories)(
    '$file/$declaration covers every instantiated public part',
    (entry) => {
      for (const name of entry.instances) {
        const prototype = prototypes.get(name);
        expect(prototype, name).toBeDefined();
        expect(prototype!.rootSurface).toEqual(entry.rootSurface);
      }
    }
  );

  it('keeps providers boxless but gives painted text and transition their own layout', async () => {
    expect(styleScope.rootSurface?.layout).toEqual({ kind: 'neutral' });
    expect(textRoot.rootSurface?.layout.kind).toBe('explicit');
    expect(transition.rootSurface?.layout.kind).toBe('explicit');
    AdaptToWebComponent(styleScope, { registerAs: 'rs-shadcn-scope' });
    const scope = document.createElement('rs-shadcn-scope');
    const child = document.createElement('span');
    child.textContent = 'Authored child';
    scope.append(child);
    document.body.append(scope);
    await flush();
    expect(scope.getAttribute('data-pui-root-layout')).toBe('contents');
    expect(scope.contains(child)).toBe(true);
    expect(scope.querySelector('[part~="surface"]')).toBeNull();
    expect(scope.hasAttribute('role')).toBe(false);
  });

  it('retains native editor/image requirements and structural table identities', () => {
    for (const [prototype, tag] of [
      [inputRoot, 'input'],
      [textareaRoot, 'textarea'],
      [imageRoot, 'img'],
      [tableRoot, 'table'],
      [tableCaption, 'caption'],
      [tableRow, 'tr'],
      [tableCell, 'td'],
      [tableHeaderCell, 'th'],
    ] as const) {
      expect(prototype.rootSurface?.resolution).toEqual({ kind: 'declared', tag });
    }
    expect(tableRow.rootSurface?.contentModel).toBe('table-row');
    expect(tableCell.rootSurface?.contentModel).toBe('table-cell');
    expect(tableHeaderCell.rootSurface?.contentModel).toBe('table-cell');
    expect(resolveRuntimeRootSurface(tableRoot, 'react')?.display).toBe('table');
    expect(resolveRuntimeRootSurface(tableCaption, 'react')?.display).toBe('table-caption');
  });

  it('renders the reviewed indicator child list without a second root wrapper', async () => {
    AdaptToWebComponent(checkboxRoot, { registerAs: 'rs-shadcn-checkbox' });
    AdaptToWebComponent(checkboxIndicator, { registerAs: 'rs-shadcn-checkbox-indicator' });
    const root = document.createElement('rs-shadcn-checkbox');
    const indicator = document.createElement('rs-shadcn-checkbox-indicator');
    const authored = document.createElement('span');
    authored.textContent = 'Authored indicator content';
    indicator.append(authored);
    root.append(indicator);
    setElementProps(root, { defaultChecked: true });
    document.body.append(root);
    await flush();
    expect(root.getAttribute('role')).toBe('checkbox');
    expect(root.getAttribute('aria-checked')).toBe('true');
    expect(indicator.querySelector('svg')?.parentElement).toBe(indicator);
    expect(indicator.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(indicator.querySelector('path')?.getAttribute('d')).toBe('m20 6-11 11-5-5');
    expect(indicator.contains(authored)).toBe(true);
    expect(indicator.querySelector('div')).toBeNull();
    expect(indicator.hasAttribute('role')).toBe(false);
  });
});
