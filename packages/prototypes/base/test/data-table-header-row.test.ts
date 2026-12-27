import { rootSurface } from './root-surface';
import { afterEach, describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as base from '../src/data-table';
import * as shadcn from '../../shadcn/src/data-table';
import * as brutalist from '../../brutalist/src/data-table';
import * as bootstrap from '../../duostrap/src/data-table';
import * as liquid from '../../liquid-glass/src/data-table';
import { styleScope } from '../../shadcn/src/style-scope';
import shadcnButton from '../../shadcn/src/button';
import shadcnInput from '../../shadcn/src/input';
import brutalistButton from '../../brutalist/src/button';
import brutalistInput from '../../brutalist/src/input';
import bootstrapButton from '../../duostrap/src/button';
import bootstrapInput from '../../duostrap/src/input';
import liquidButton from '../../liquid-glass/src/button';
import liquidInput from '../../liquid-glass/src/input';
import type { DemoChild } from '../../../../apps/www/src/components/PrototypePreviewer/demo-types';
import baseDemo from '../../../../apps/www/src/content/docs/zh-cn/demo-base-data-table.demo';
import shadcnDemo from '../../../../apps/www/src/content/docs/zh-cn/demo-shadcn-data-table.demo';
import brutalistDemo from '../../../../apps/www/src/content/docs/zh-cn/demo-brutalist-data-table.demo';
import bootstrapDemo from '../../../../apps/www/src/content/docs/zh-cn/demo-duostrap-data-table.demo';
import liquidDemo from '../../../../apps/www/src/content/docs/zh-cn/demo-liquid-glass-data-table.demo';
const families = { base, shadcn, brutalist, bootstrap, liquid };
const tags = new Map<object, string>();
let disposed = 0;
tags.set(styleScope, 'header-row-test-shadcn-style-scope');
AdaptToWebComponent(styleScope, { registerAs: tags.get(styleScope)! });
for (const family of Object.values(families)) {
  for (const proto of [
    family.dataTableRoot,
    family.dataTableRow,
    family.dataTableCell,
    family.dataTableHeader,
    family.dataTableHeaderRow,
    family.dataTableCaption,
    family.dataTablePrevious,
    family.dataTableNext,
  ]) {
    const tag = `header-row-test-${proto.name}`;
    tags.set(proto, tag);
    AdaptToWebComponent(proto, {
      registerAs: tag,
      diagnostics: {
        onLifecycleEvent(event) {
          if (event.type === 'instance.dispose.done') disposed++;
        },
      },
    });
  }
}
const demoExtras = [
  shadcnButton,
  shadcnInput,
  brutalistButton,
  brutalistInput,
  bootstrapButton,
  bootstrapInput,
  liquidButton,
  liquidInput,
];
for (const proto of demoExtras) {
  const tag = `header-row-test-${proto.name}`;
  tags.set(proto, tag);
  AdaptToWebComponent(proto, { registerAs: tag });
}
// Header rows own passive family paint. Selectable body rows now add their own
// cursor, hover, typography and selection recipes; equality would erase that split.
const headerRecipes: Record<keyof typeof families, string> = {
  base: '',
  shadcn: 'table-row border-b border-border transition-colors',
  brutalist:
    'table-row min-w-0 max-w-full bg-background text-foreground border-b-2 border-black font-heading font-bold',
  bootstrap: 'table-row',
  liquid:
    'table-row min-w-0 max-w-full border-b border-border bg-background/60 text-muted-foreground',
};
const rows = [
  { id: 'a', name: 'Zeta', requests: 3 },
  { id: 'b', name: 'Alpha', requests: 9 },
];
const node = (proto: object, props: Record<string, unknown> = {}) => {
  const el = document.createElement(tags.get(proto)!) as HTMLElement & { getExposes(): any };
  setElementProps(el, props);
  return el;
};
const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});
type Family = Pick<
  typeof base,
  'dataTableRoot' | 'dataTableRow' | 'dataTableCell' | 'dataTableHeader' | 'dataTableHeaderRow'
>;
function fixture(
  family: Family = base,
  props: Record<string, unknown> = {},
  headerProto: object = family.dataTableHeaderRow
) {
  const root = node(family.dataTableRoot, { rows, pageSize: 2, ...props });
  const head = node(headerProto);
  const headers = ['name', 'requests'].map((headerKey) => {
    const el = node(family.dataTableHeader, { headerKey, headerKind: 'column' });
    el.textContent = headerKey;
    return el;
  });
  head.append(...headers);
  const body = [0, 1].map((index) => {
    const row = node(family.dataTableRow, { index });
    for (const columnKey of ['name', 'requests'])
      row.append(node(family.dataTableCell, { columnKey, headers: [columnKey] }));
    return row;
  });
  root.append(head, ...body);
  document.body.append(root);
  const requests: Array<{ sortKey: string; sortDirection: string }> = [];
  const selections: unknown[] = [];
  root.addEventListener('sortChange', (event) => requests.push((event as CustomEvent).detail));
  root.addEventListener('selectionChange', (event) =>
    selections.push((event as CustomEvent).detail)
  );
  return { root, head, headers, body, requests, selections };
}
for (const [name, family] of Object.entries(families))
  describe(name, () => {
    it('mounts two independent sorting headers with passive topology and no data-slot count', async () => {
      const f = fixture(family);
      await flush();
      const structure = f.root.getExposes().getStructure();
      expect(structure).toMatchObject({ valid: true, rowCount: 3, columnCount: 2 });
      expect(rootSurface(f.root).getAttribute('role')).toBe('table');
      expect(rootSurface(f.head).getAttribute('role')).toBe('row');
      if (rootSurface(f.root) !== f.root) expect(f.root.hasAttribute('role')).toBe(false);
      if (rootSurface(f.head) !== f.head) expect(f.head.hasAttribute('role')).toBe(false);
      expect(f.root.getExposes().count.get()).toBe(2);
      expect(Object.keys(f.head.getExposes())).toEqual([]);
      expect(rootSurface(f.head).tabIndex).toBe(-1);
      expect(rootSurface(f.head).getAttribute('aria-selected')).toBeNull();
      const staticRecipe = rootSurface(f.head).getAttribute('data-pui-style');
      expect((staticRecipe ?? '').split(/\s+/).filter(Boolean).sort()).toEqual(
        headerRecipes[name as keyof typeof families].split(/\s+/).filter(Boolean).sort()
      );
      expect((staticRecipe ?? '').split(/\s+/)).not.toContain('cursor-pointer');
      expect(staticRecipe ?? '').not.toMatch(/data-\[(focus-visible|selected)\]:/);
      expect(structure.rows[1].cells[0].columnHeaders).toEqual([structure.rows[0].cells[0].ref]);
      expect(structure.rows[1].cells[1].columnHeaders).toEqual([structure.rows[0].cells[1].ref]);
      rootSurface(f.head).click();
      rootSurface(f.head).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
      );
      rootSurface(f.head).dispatchEvent(
        new KeyboardEvent('keyup', { key: 'Enter', bubbles: true })
      );
      await flush();
      expect(f.requests).toEqual([]);
      expect(f.selections).toEqual([]);
      rootSurface(f.headers[0]!).click();
      await flush();
      expect(f.requests).toEqual([{ sortKey: 'name', sortDirection: 'ascending' }]);
      expect(rootSurface(f.headers[0]!).getAttribute('aria-sort')).toBe('ascending');
      expect(
        f.root
          .getExposes()
          .getRows()
          .map((r: { id: string }) => r.id)
      ).toEqual(['b', 'a']);
      for (const key of ['Enter', ' ']) {
        const before = f.requests.length;
        rootSurface(f.headers[1]!).focus();
        rootSurface(f.headers[1]!).dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true })
        );
        rootSurface(f.headers[1]!).dispatchEvent(
          new KeyboardEvent('keyup', { key, bubbles: true })
        );
        await flush();
        expect(f.requests).toHaveLength(before + 1);
        expect(f.requests.at(-1)?.sortKey).toBe('requests');
      }
      expect(f.selections).toEqual([]);
      rootSurface(f.body[0]!).click();
      await flush();
      expect(f.selections).toHaveLength(1);
      expect(f.body[0]!.getExposes().selected.get()).toBe(true);
      expect(rootSurface(f.head).getAttribute('data-pui-style')).toBe(staticRecipe);
      expect(Object.keys(f.head.getExposes())).toEqual([]);
    });
  });
it('preserves controlled sort refusal then accepts owner-provided canonical values', async () => {
  const f = fixture(base, { sortKey: '', sortDirection: 'none' });
  await flush();
  rootSurface(f.headers[0]!).click();
  await flush();
  expect(f.requests).toEqual([{ sortKey: 'name', sortDirection: 'ascending' }]);
  expect(rootSurface(f.headers[0]!).getAttribute('aria-sort')).toBe('none');
  expect(
    f.root
      .getExposes()
      .getRows()
      .map((r: { id: string }) => r.id)
  ).toEqual(['a', 'b']);
  f.root.addEventListener('sortChange', (event) =>
    setElementProps(f.root, { rows, pageSize: 2, ...(event as CustomEvent).detail })
  );
  rootSurface(f.headers[1]!).click();
  await flush();
  expect(f.requests).toHaveLength(2);
  expect(rootSurface(f.headers[1]!).getAttribute('aria-sort')).toBe('ascending');
  setElementProps(f.root, { rows, pageSize: 2, sortKey: 'name', sortDirection: 'ascending' });
  await flush();
  expect(rootSurface(f.headers[0]!).getAttribute('aria-sort')).toBe('ascending');
  expect(
    f.root
      .getExposes()
      .getRows()
      .map((r: { id: string }) => r.id)
  ).toEqual(['b', 'a']);
});
it('keeps disabled sorting blocked and existing readOnly row-selection policy unchanged', async () => {
  const f = fixture(base, { disabled: true });
  await flush();
  rootSurface(f.headers[0]!).click();
  await flush();
  expect(f.requests).toEqual([]);
  expect(rootSurface(f.headers[0]!).tabIndex).toBe(-1);
  setElementProps(f.root, { rows, pageSize: 2, readOnly: true });
  await flush();
  rootSurface(f.headers[0]!).click();
  rootSurface(f.body[0]!).click();
  await flush();
  expect(f.requests).toHaveLength(1);
  expect(f.selections).toEqual([]);
});
it('releases and rebinds the passive structure without changing data slots or acquiring activation', async () => {
  const f = fixture();
  await flush();
  const before = disposed;
  f.head.remove();
  await expect.poll(() => disposed).toBeGreaterThan(before);
  expect(f.root.getExposes().getStructure().valid).toBe(false);
  expect(f.root.getExposes().count.get()).toBe(2);
  f.root.prepend(f.head);
  await flush();
  expect(f.root.getExposes().getStructure()).toMatchObject({ valid: true, rowCount: 3 });
  expect(rootSurface(f.head).getAttribute('role')).toBe('row');
  expect(rootSurface(f.head).tabIndex).toBe(-1);
  rootSurface(f.headers[1]!).click();
  await flush();
  expect(f.requests).toHaveLength(1);
  f.headers[0]!.remove();
  f.head.append(f.headers[0]!);
  await flush();
  expect(f.root.getExposes().getStructure().rows[0].cells[0].ref).toBe(
    f.root.getExposes().getStructure().rows[1].cells[1].columnHeaders[0]
  );
  expect(f.root.getExposes().count.get()).toBe(2);
});
it('exposes no authored state or Button child while preserving the inherited slot render', async () => {
  let captured: ReturnType<typeof base.asDataTableHeaderRow> | undefined;
  const proto = definePrototype<base.DataTableHeaderRowProps, base.DataTableHeaderRowExposes>({
    name: 'header-row-capture',
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    setup() {
      captured = base.asDataTableHeaderRow();
      return captured.render;
    },
  });
  tags.set(proto, proto.name);
  AdaptToWebComponent(proto);
  const f = fixture(base, {}, proto);
  await flush();
  expect(captured).toBeDefined();
  expect(Object.keys(captured!.stateHandles ?? {})).toEqual([]);
  expect(typeof captured!.getAsHookHandle).toBe('function');
  expect(captured!.getAsHookHandle?.('as-button')).toBeUndefined();
  expect(f.head.textContent).toBe('namerequests');
  expect(f.root.getExposes().getStructure().valid).toBe(true);
});
it('retains legacy dynamic header policy and its diagnostic for two direct Trigger children', async () => {
  const root = node(base.dataTableRoot, { rows, pageSize: 2, defaultSelectedKeys: ['a'] });
  const legacy = node(base.dataTableRow, { header: true });
  const first = node(base.dataTableHeader, { headerKey: 'name' });
  const second = node(base.dataTableHeader, { headerKey: 'requests' });
  legacy.append(first);
  root.append(legacy);
  document.body.append(root);
  await flush();
  expect(legacy.getExposes().rowKey.get()).toBe('');
  setElementProps(legacy, { header: false });
  await flush();
  expect(legacy.getExposes().rowKey.get()).toBe('a');
  expect(legacy.getExposes().selected.get()).toBe(true);
  setElementProps(legacy, { header: true });
  await flush();
  expect(legacy.getExposes().rowKey.get()).toBe('');
  expect(legacy.getExposes().selected.get()).toBe(false);
  expect(rootSurface(legacy).tabIndex).toBe(-1);
  expect(() => legacy.append(second)).toThrow(/continuous chain.*sibling Trigger/);
});
const demos = [baseDemo, shadcnDemo, brutalistDemo, bootstrapDemo, liquidDemo];
for (const [index, family] of Object.values(families).entries())
  it(`materializes migrated ${family.dataTableRoot.name} DemoSpec using exact local exports`, async () => {
    const protos = new Map(
      [
        family.dataTableRoot,
        family.dataTableRow,
        family.dataTableHeaderRow,
        family.dataTableHeader,
        family.dataTableCell,
        family.dataTableCaption,
        family.dataTablePrevious,
        family.dataTableNext,
        styleScope,
        ...demoExtras,
      ].map((proto) => [proto.name, proto])
    );
    // This checks authored source/local exports; shared Previewer/CLI registration
    // is integrated and tested by its separate owner, not simulated here.
    const render = (spec: DemoChild): Node => {
      if (typeof spec === 'string') return document.createTextNode(spec);
      if (spec.kind === 'text') return document.createTextNode(spec.text);
      let element: HTMLElement;
      if (spec.kind === 'box') {
        element = document.createElement(spec.tag ?? 'div');
        for (const [key, value] of Object.entries(spec.attrs ?? {}))
          element.setAttribute(key, value);
      } else {
        const proto = protos.get(spec.prototypeId);
        if (!proto) throw new Error(`Missing exact local prototype ${spec.prototypeId}`);
        element = node(proto, spec.props ?? {});
      }
      if (spec.className) element.className = spec.className;
      for (const child of spec.children ?? []) element.append(render(child));
      return element;
    };
    const rendered = render(demos[index]!.root) as HTMLElement;
    document.body.append(rendered);
    const root = (
      rendered.matches(tags.get(family.dataTableRoot)!)
        ? rendered
        : rendered.querySelector(tags.get(family.dataTableRoot)!)!
    ) as HTMLElement & { getExposes(): any };
    await flush();
    const isBaseDemo = index === 0;
    expect(root.getExposes().getStructure()).toMatchObject({
      valid: true,
      rowCount: isBaseDemo ? 4 : 5,
      columnCount: isBaseDemo ? 2 : 3,
    });
    expect(root.getExposes().count.get()).toBe(isBaseDemo ? 3 : 4);
    const headerRow = root.querySelector(tags.get(family.dataTableHeaderRow)!)!;
    expect(rootSurface(headerRow).getAttribute('role')).toBe('row');
    expect(headerRow.querySelectorAll(tags.get(family.dataTableHeader)!)).toHaveLength(
      isBaseDemo ? 2 : 3
    );
    expect(Object.keys((headerRow as HTMLElement & { getExposes(): object }).getExposes())).toEqual(
      []
    );
    expect(rootSurface(headerRow).getAttribute('aria-selected')).toBeNull();
  });
