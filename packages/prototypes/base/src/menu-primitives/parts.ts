import {
  defineAsHook,
  definePrototype,
  text,
  tw,
  type ActionContext,
  type AnatomyFamily,
  type Definition,
  type ReadContext,
  type ReadHandle,
  type Renderer,
  type StateHandle,
  type PartView,
} from '@proto.ui/core/authoring';
import type { AsHookCaller, AsHookResult, Prototype } from '@proto.ui/core';

export type MenuFamily = AnatomyFamily<any>;
export type MenuPart = PartView<{}>;

/** What a row tells its menu. It stands at a level: the menu itself, or the id of its submenu. */
export const MENU_ROW = {
  states: {
    rowValue: 'string',
    rowTextValue: 'string',
    rowLabel: 'string',
    rowLevel: 'string',
    rowDisabled: 'boolean',
    disabled: 'boolean',
    focused: 'boolean',
  },
  focusSelf: true,
} as const;

/** The parts of a menu that opens at a trigger or at a point. */
export const MENU_ROLES = {
  root: {
    actions: {
      // Open, reason, focus reason, and the first or last row (empty for none).
      requestFromTrigger: ['boolean', 'string', 'string', 'string'],
      // Reason, focus reason, row, the point, and whether the menu stands at it.
      __requestAt: ['string', 'string', 'string', 'number', 'number', 'boolean'],
      clearActive: [],
      __activate: ['string'],
    },
  },
  trigger: { focusSelf: true },
  content: { actions: { focusFirst: [], focusLast: [] } },
  item: MENU_ROW,
  group: {},
  label: {},
  separator: {},
  shortcut: {},
  radioGroup: {},
  sub: {},
  subTrigger: {},
  subContent: {},
} as const;
export type ActionMenuFamily = AnatomyFamily<typeof MENU_ROLES>;

export type CloseMenu = (run: ActionContext, reason: string, source: string) => void;

/** Asks the menu to close. The caller knows that it is inside a menu. */
export function closeMenu(family: ActionMenuFamily): CloseMenu {
  return (run, reason, source) => {
    const roots = run.anatomy.order.partsOf(family, 'root');
    if (roots.length > 0) roots.at(0).call('requestFromTrigger', false, reason, source, '');
  };
}

export function parts(run: ActionContext, family: MenuFamily, role: string): MenuPart[] {
  try {
    const ordered = run.anatomy.order.partsOf(family, role);
    return Array.from({ length: ordered.length }, (_, index) => ordered.at(index));
  } catch (error) {
    if ((error as { code?: string }).code === 'ANATOMY_CLAIM_INVALID') return [];
    throw error;
  }
}

export function invoke<T>(part: MenuPart | undefined, name: string, ...args: unknown[]) {
  return part?.getExpose<(...args: unknown[]) => T>(name)?.(...args);
}

// 焦点请求在关闭状态提交后送达，避免被离场中的内容覆盖。
export function restoreTrigger(
  run: ActionContext,
  family: MenuFamily,
  reason: 'keyboard' | 'pointer' | 'programmatic'
) {
  const trigger: PartView<{ focusSelf: true }> | undefined = parts(run, family, 'trigger')[0];
  trigger?.focusSelf({ reason });
}

export function focused(part: MenuPart) {
  return part.getExpose<{ get(): boolean }>('focused')?.get() === true;
}

export function menuPart<P extends object, E extends object, C extends object>(
  slug: string,
  setup: (def: Definition) => object,
  surface: 'panel' | 'separator' | 'part' = 'part'
) {
  return defineMenuPart<P, E, C>(`as-${slug}`, `base-${slug}`, setup, surface);
}

// 旧包装层从捕获帧读取借用状态。原型与包装层安装同一个声明。
export function defineMenuPart<P extends object, E, C, H = AsHookResult<P, C>>(
  hookName: string,
  prototypeName: string,
  setup: (def: Definition) => object,
  surface: 'panel' | 'separator' | 'part' = 'part'
) {
  const hook = defineAsHook({ name: hookName, setup });
  const prototype = definePrototype({ name: prototypeName, setup: menuSetup(hook, surface) });
  return {
    hook: hook as unknown as AsHookCaller<P, E, C, H>,
    prototype: prototype as Prototype<P, E>,
  };
}

function menuSetup(hook: () => unknown, surface: 'panel' | 'separator' | 'part') {
  return () => {
    hook();
    return (r: Renderer) =>
      r.el(
        'div',
        surface === 'panel' ? { style: tw('absolute z-40') } : {},
        surface === 'separator' ? [] : [r.slot()]
      );
  };
}

export function menuPrototype<P extends object, E extends object>(
  slug: string,
  hook: () => unknown,
  surface: 'panel' | 'separator' | 'part' = 'part'
) {
  return definePrototype({ name: `base-${slug}`, setup: menuSetup(hook, surface) }) as Prototype<
    P,
    E
  >;
}

export function collection(def: Definition, family: MenuFamily, role = 'item') {
  const count = def.state.define<number>('collectionCount', { initialize: () => 0 });
  const sync = def.action('syncCollection', (run) =>
    run.set(count, run.anatomy.order.partsOf(family, role).length)
  );
  def.anatomy.subscribeParts(family, role, sync);
  def.lifecycle.onMounted(sync);
  def.expose.state('count', count);
  def.expose.action(
    'getCollectionCount',
    def.action('countItems', (run) => run.anatomy.order.partsOf(family, role).length)
  );
  def.expose.action(
    'getCollectionItems',
    def.action('readItems', (run) => {
      const rows = parts(run, family, role);
      return rows.map((part, index) => ({
        ...invoke<object>(part, '__collectionItem'),
        ...position(index, rows.length),
      }));
    })
  );
  return count;
}

function position(index: number, total: number) {
  return { index, total, first: index === 0, last: index >= 0 && index === total - 1 };
}

export function collectionItem(
  def: Definition,
  family: MenuFamily,
  role: string,
  metadata: (run: ReadContext) => object
) {
  def.anatomy.claim(family, { role });
  const index = def.state.define<number>('collectionIndex', { initialize: () => -1 });
  const total = def.state.define<number>('collectionTotal', { initialize: () => 0 });
  const first = def.state.define<boolean>('collectionFirst', { initialize: () => false });
  const last = def.state.define<boolean>('collectionLast', { initialize: () => false });
  const read = (run: ActionContext) => {
    try {
      return position(
        run.anatomy.order.indexOfSelf(family),
        run.anatomy.order.partsOf(family, role).length
      );
    } catch (error) {
      if ((error as { code?: string }).code === 'ANATOMY_CLAIM_INVALID') return position(-1, 0);
      throw error;
    }
  };
  const sync = def.action('syncPosition', (run) => {
    const next = read(run);
    run.set(index, next.index);
    run.set(total, next.total);
    run.set(first, next.first);
    run.set(last, next.last);
  });
  def.anatomy.subscribeParts(family, role, sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);
  def.expose.state('collectionIndex', index);
  def.expose.state('collectionTotal', total);
  def.expose.state('collectionFirst', first);
  def.expose.state('collectionLast', last);
  def.expose.query('__collectionItem', metadata);
  def.expose.action(
    'getCollectionItem',
    def.action('readItem', (run) => ({ ...metadata(run), ...read(run) }))
  );
}

type RowRecord = {
  value: string;
  textValue: string;
  disabled: boolean;
  index: number;
  total: number;
  first: boolean;
  last: boolean;
};

export function rowCollection(def: Definition, family: ActionMenuFamily): StateHandle<number> {
  const count = def.state.define<number>('collectionCount', { initialize: () => 0 });
  const countRows = def.action<[], number>(
    'countRows',
    (run) => run.anatomy.order.partsOf(family, 'item').length
  );
  def.anatomy.subscribeParts(family, 'item', (run, rows) => run.set(count, rows.length));
  def.lifecycle.onMounted(
    def.action('mountCollection', (run) =>
      run.set(count, run.anatomy.order.partsOf(family, 'item').length)
    )
  );
  def.expose.state('count', count);
  def.expose.action('getCollectionCount', countRows);
  def.expose.action(
    '__collectionItemAt',
    def.action<[number], RowRecord>('rowAt', (run, index) => {
      const rows = run.anatomy.order.partsOf(family, 'item');
      const row = rows.at(index);
      return {
        value: row.get('rowValue'),
        textValue: row.get('rowTextValue'),
        disabled: row.get('rowDisabled'),
        index,
        total: rows.length,
        first: index === 0,
        last: index === rows.length - 1,
      };
    })
  );
  // One synchronous read gives the ordered list of records.
  def.expose.value(
    'getCollectionItems',
    function (this: {
      getCollectionCount(): number;
      __collectionItemAt(index: number): RowRecord;
    }) {
      const total = this.getCollectionCount();
      let result: RowRecord[] = [];
      for (let i = 0; i < total; i += 1) result = [...result, this.__collectionItemAt(i)];
      return result;
    }
  );
  return count;
}

/** Tells the menu about this row. */
export function describeRow(
  def: Definition,
  row: {
    value: ReadHandle<string>;
    textValue: ReadHandle<string>;
    disabled: ReadHandle<boolean>;
    level: ReadHandle<string>;
  }
): void {
  def.expose.state(
    'rowValue',
    def.derive<string>('rowValue', (read) => read.get(row.value))
  );
  def.expose.state(
    'rowTextValue',
    def.derive<string>('rowTextValue', (read) => read.get(row.textValue))
  );
  def.expose.state(
    'rowLabel',
    def.derive<string>('rowLabel', (read) =>
      read.get(row.textValue) === '' ? read.get(row.value) : read.get(row.textValue)
    )
  );
  def.expose.state(
    'rowLevel',
    def.derive<string>('rowLevel', (read) => read.get(row.level))
  );
  def.expose.state(
    'rowDisabled',
    def.derive<boolean>('rowDisabled', (read) => read.get(row.disabled))
  );
}

export function collectionRow(
  def: Definition,
  family: ActionMenuFamily,
  /** Whether the row is inside a menu. */
  inside: ReadHandle<boolean>,
  row: {
    value: ReadHandle<string>;
    textValue: ReadHandle<string>;
    disabled: ReadHandle<boolean>;
  }
): void {
  const index = def.state.define<number>('collectionIndex', { initialize: () => -1 });
  const total = def.state.define<number>('collectionTotal', { initialize: () => 0 });
  const first = def.state.define<boolean>('collectionFirst', { initialize: () => false });
  const last = def.state.define<boolean>('collectionLast', { initialize: () => false });
  const place = (run: ActionContext, at: number, length: number) => {
    run.set(index, at);
    run.set(total, length);
    run.set(first, at === 0);
    run.set(last, at >= 0 && at === length - 1);
  };
  def.anatomy.subscribeParts(family, 'item', (run, rows) => {
    // The last notice can come after the Root has gone, with no rows.
    if (run.get(inside) && rows.length > 0)
      place(run, rows.indexOfId(run.anatomy.order.idOfSelf(family)), rows.length);
    else place(run, -1, 0);
  });
  def.lifecycle.onMounted(
    def.action('mountPosition', (run) => {
      if (!run.get(inside)) return;
      const rows = run.anatomy.order.partsOf(family, 'item');
      place(run, rows.indexOfId(run.anatomy.order.idOfSelf(family)), rows.length);
    })
  );
  def.expose.state('collectionIndex', index);
  def.expose.state('collectionTotal', total);
  def.expose.state('collectionFirst', first);
  def.expose.state('collectionLast', last);
  def.expose.action(
    'getCollectionItem',
    def.action<[], RowRecord>('readRow', (run) => ({
      value: run.get(row.value),
      textValue: run.get(row.textValue),
      disabled: run.get(row.disabled),
      index: run.get(index),
      total: run.get(total),
      first: run.get(first),
      last: run.get(last),
    }))
  );
}

/** 部件自己的标识，由前缀和它在部件关系中的标识组成。创建以前为空。 */
export function ownId(def: Definition, family: MenuFamily, prefix: string): StateHandle<string> {
  const id = def.state.define<string>('__authoring_ownId', { initialize: () => '' });
  def.lifecycle.onCreated(
    def.action('nameSelf', (run) => {
      const part = run.anatomy.order.idOfSelf(family);
      const own = text.sliceUtf16(part, 0, 9) === 'pui-part-';
      run.set(id, prefix + (own ? text.sliceUtf16(part, 9, text.utf16Length(part)) : part));
    })
  );
  return id;
}
