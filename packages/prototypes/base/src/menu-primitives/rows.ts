import {
  text,
  type ActionContext,
  type AnatomyFamily,
  type Definition,
  type ReadHandle,
  type StateHandle,
} from '@proto.ui/core/authoring';

export type MenuFamily = AnatomyFamily<any>;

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
  sub: {
    states: { subId: 'string', parentSubId: 'string', open: 'boolean' },
    actions: {
      // Open, reason, focus reason, and the first or last row (empty for none).
      __requestSub: ['boolean', 'string', 'string', 'string'],
      // The id of the submenu that opens beside this one.
      __yieldTo: ['string'],
    },
  },
  subTrigger: {},
  subContent: {},
} as const;
export type ActionMenuFamily = AnatomyFamily<typeof MENU_ROLES>;

/** The parts of one submenu. */
export const MENU_SUB_ROLES = {
  root: { actions: { __requestSub: ['boolean', 'string', 'string', 'string'] } },
  trigger: { focusSelf: true },
  content: {},
} as const;
export const MENU_SUB_RULES = {
  cardinality: {
    root: { min: 1, max: 1 },
    trigger: { min: 0, max: 1 },
    content: { min: 0, max: 1 },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'trigger' },
    { kind: 'contains', parent: 'root', child: 'content' },
  ],
} as const;
export type MenuSubFamily = AnatomyFamily<typeof MENU_SUB_ROLES>;

/** The parts of one group of radio rows. */
export const MENU_RADIO_ROLES = {
  root: { actions: { requestValue: ['string', 'string'] } },
  radioItem: {},
} as const;
export const MENU_RADIO_RULES = {
  cardinality: { root: { min: 1, max: 1 }, radioItem: { min: 0, max: '*' } },
  relations: [{ kind: 'contains', parent: 'root', child: 'radioItem' }],
} as const;
export type MenuRadioFamily = AnatomyFamily<typeof MENU_RADIO_ROLES>;

/** A group of rows and its label. */
export const MENU_GROUP_ROLES = { root: {}, label: {} } as const;
export const MENU_GROUP_RULES = {
  cardinality: { root: { min: 1, max: 1 }, label: { min: 0, max: 1 } },
  relations: [{ kind: 'contains', parent: 'root', child: 'label' }],
} as const;
export type MenuGroupFamily = AnatomyFamily<typeof MENU_GROUP_ROLES>;

export type CloseMenu = (run: ActionContext, reason: string, source: string) => void;

/** Asks the menu to close. The caller knows that it is inside a menu. */
export function closeMenu(family: ActionMenuFamily): CloseMenu {
  return (run, reason, source) => {
    const roots = run.anatomy.order.partsOf(family, 'root');
    if (roots.length > 0) roots.at(0).call('requestFromTrigger', false, reason, source, '');
  };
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
