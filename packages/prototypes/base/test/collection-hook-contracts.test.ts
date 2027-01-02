import type { ProtoAdapterExposes } from '@proto.ui/adapter-base';
import { afterEach, expect, it } from 'vitest';
import { definePrototype, type AsHookResult } from '@proto.ui/core';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as message from '../src/message-scroller';
import * as virtual from '../src/virtual-list';
import * as table from '../src/data-table';

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});
let serial = 0;
function consumer(name: string, use: () => object, props: Record<string, unknown> = {}) {
  let handle: AsHookResult<any, any> | undefined;
  const tag = `contract-${name}-${serial++}`;
  const proto = definePrototype({
    name: tag,
    setup() {
      handle = use() as AsHookResult<any, any>;
      return handle.render;
    },
  });
  AdaptToWebComponent(proto, { registerAs: tag });
  const element = document.createElement(tag);
  setElementProps(element, props);
  return {
    element,
    get handle() {
      if (!handle) throw new Error(`${name}: setup did not run`);
      return handle;
    },
  };
}
it('inspects real authored hook frames and nested child handles', async () => {
  const mr = consumer('message-root', message.asMessageScrollerRoot),
    mv = consumer('message-viewport', message.asMessageScrollerViewport),
    mj = consumer('message-jump', message.asMessageScrollerJump);
  mr.element.append(mv.element, mj.element);
  const vr = consumer('virtual-root', virtual.asVirtualListRoot),
    vv = consumer('virtual-viewport', virtual.asVirtualListViewport),
    vc = consumer('virtual-content', virtual.asVirtualListContent);
  vv.element.append(vc.element);
  vr.element.append(vv.element);
  const dr = consumer('table-root', table.asDataTableRoot, { rows: [{ id: 'a', name: 'A' }] }),
    dw = consumer('table-row', table.asDataTableRow),
    dc = consumer('table-cell', table.asDataTableCell, { columnKey: 'name' }),
    dh = consumer('table-header', table.asDataTableHeader, { headerKey: 'name' }),
    dcap = consumer('table-caption', table.asDataTableCaption),
    dp = consumer('table-previous', table.asDataTablePrevious),
    dn = consumer('table-next', table.asDataTableNext);
  dw.element.append(dc.element);
  dr.element.append(dh.element, dw.element, dcap.element, dp.element, dn.element);
  document.body.append(mr.element, vr.element, dr.element);
  await flush();
  type Domains<H extends { readonly stateHandles?: object }> = {
    [K in keyof NonNullable<H['stateHandles']>]: NonNullable<H['stateHandles']>[K] extends {
      get(): infer V;
    }
      ? V extends boolean
        ? 'boolean'
        : V extends number
          ? 'number'
          : V extends string
            ? 'string'
            : never
      : never;
  };
  // Exhaustive at compile time against each public contract; exact at runtime against each real frame.
  const expected = {
    mr: { atEnd: 'boolean', following: 'boolean' } satisfies Domains<
      ReturnType<typeof message.asMessageScrollerRoot>
    >,
    mv: {
      focused: 'boolean',
      focusVisible: 'boolean',
    } satisfies Domains<ReturnType<typeof message.asMessageScrollerViewport>>,
    mj: { atEnd: 'boolean', newContentCount: 'number' } satisfies Domains<
      ReturnType<typeof message.asMessageScrollerJump>
    >,
    vr: { a11yLabel: 'string', logicalCount: 'number' } satisfies Domains<
      ReturnType<typeof virtual.asVirtualListRoot>
    >,
    vv: {} satisfies Domains<ReturnType<typeof virtual.asVirtualListViewport>>,
    vc: {} satisfies Domains<ReturnType<typeof virtual.asVirtualListContent>>,
    dr: {
      collectionCount: 'number',
      filteredCount: 'number',
      pageSelection: 'string',
    } satisfies Domains<ReturnType<typeof table.asDataTableRoot>>,
    dw: {
      collectionFirst: 'boolean',
      collectionIndex: 'number',
      collectionLast: 'boolean',
      collectionTotal: 'number',
      focusVisible: 'boolean',
      focused: 'boolean',
      hidden: 'boolean',
      rowKey: 'string',
      selected: 'boolean',
    } satisfies Domains<ReturnType<typeof table.asDataTableRow>>,
    dc: { displayValue: 'string', hidden: 'boolean' } satisfies Domains<
      ReturnType<typeof table.asDataTableCell>
    >,
    dh: { sort: 'string', hidden: 'boolean' } satisfies Domains<
      ReturnType<typeof table.asDataTableHeader>
    >,
    dcap: {} satisfies Domains<ReturnType<typeof table.asDataTableCaption>>,
    dp: {} satisfies Domains<ReturnType<typeof table.asDataTablePrevious>>,
    dn: {} satisfies Domains<ReturnType<typeof table.asDataTableNext>>,
  };
  const exposeKeys = {
    mr: {} satisfies Record<keyof ProtoAdapterExposes<typeof message.messageScrollerRoot>, true>,
    mv: {
      focused: true,
      focusVisible: true,
      scrollAxes: true,
      scrolling: true,
      scrollProjection: true,
      scrollXPosition: true,
      scrollXVisibleRatio: true,
      canScrollLeft: true,
      canScrollRight: true,
      scrollYPosition: true,
      scrollYVisibleRatio: true,
      canScrollUp: true,
      canScrollDown: true,
      atEnd: true,
      following: true,
      jumpToEnd: true,
      pauseFollowing: true,
    } satisfies Record<keyof ProtoAdapterExposes<typeof message.messageScrollerViewport>, true>,
    mj: {
      disabled: true,
      hovered: true,
      focused: true,
      focusVisible: true,
      pressed: true,
      focusSelf: true,
      atEnd: true,
      newContentCount: true,
    } satisfies Record<keyof ProtoAdapterExposes<typeof message.messageScrollerJump>, true>,
    vr: { logicalCount: true, getCollection: true, getWindow: true } satisfies Record<
      keyof ProtoAdapterExposes<typeof virtual.virtualListRoot>,
      true
    >,
    vv: {
      focused: true,
      focusVisible: true,
      scrollAxes: true,
      scrolling: true,
      scrollProjection: true,
      scrollXPosition: true,
      scrollXVisibleRatio: true,
      canScrollLeft: true,
      canScrollRight: true,
      scrollYPosition: true,
      scrollYVisibleRatio: true,
      canScrollUp: true,
      canScrollDown: true,
    } satisfies Record<keyof ProtoAdapterExposes<typeof virtual.virtualListViewport>, true>,
    vc: {} satisfies Record<keyof ProtoAdapterExposes<typeof virtual.virtualListContent>, true>,
    dr: {
      getStructure: true,
      count: true,
      getCollectionItems: true,
      getCollectionCount: true,
      filteredCount: true,
      pageSelection: true,
      getRows: true,
      getRecord: true,
      getSelectedKeys: true,
      requestSort: true,
      requestPage: true,
      requestSelection: true,
      requestPageSelection: true,
    } satisfies Record<keyof ProtoAdapterExposes<typeof table.dataTableRoot>, true>,
    dw: {
      collectionIndex: true,
      collectionTotal: true,
      collectionFirst: true,
      collectionLast: true,
      getCollectionItem: true,
      rowKey: true,
      selected: true,
      focused: true,
      focusVisible: true,
    } satisfies Record<keyof ProtoAdapterExposes<typeof table.dataTableRow>, true>,
    dc: { displayValue: true } satisfies Record<
      keyof ProtoAdapterExposes<typeof table.dataTableCell>,
      true
    >,
    dh: { sort: true } satisfies Record<
      keyof ProtoAdapterExposes<typeof table.dataTableHeader>,
      true
    >,
    dcap: {} satisfies Record<keyof ProtoAdapterExposes<typeof table.dataTableCaption>, true>,
    dp: {
      disabled: true,
      hovered: true,
      focused: true,
      focusVisible: true,
      pressed: true,
      focusSelf: true,
    } satisfies Record<keyof ProtoAdapterExposes<typeof table.dataTablePrevious>, true>,
    dn: {
      disabled: true,
      hovered: true,
      focused: true,
      focusVisible: true,
      pressed: true,
      focusSelf: true,
    } satisfies Record<keyof ProtoAdapterExposes<typeof table.dataTableNext>, true>,
  };
  const consumers = { mr, mv, mj, vr, vv, vc, dr, dw, dc, dh, dcap, dp, dn };
  for (const name of Object.keys(consumers) as (keyof typeof consumers)[]) {
    const c = consumers[name],
      states = c.handle.stateHandles ?? {};
    const exposed = (
      c.element as unknown as { getExposes(): Record<string, unknown> }
    ).getExposes();
    // Parts of one family call each other by names with two underscores. They are not public.
    const names = Object.keys(exposed).filter((key) => !key.startsWith('__'));
    expect(names.sort(), `${name} public exposes`).toEqual(Object.keys(exposeKeys[name]).sort());
    const facts = Object.keys(expected[name]);
    // The frame of a surface also holds the States of its modules and its own ones.
    expect(Object.keys(states).sort(), name).toEqual(
      name === 'mv' ? expect.arrayContaining(facts) : facts.sort()
    );
    for (const [key, domain] of Object.entries(expected[name])) {
      const state = (states as Record<string, { get(): unknown }>)[key];
      expect(typeof state.get(), `${name}.${key}`).toBe(domain);
    }
  }
  for (const command of [mj, dp, dn]) {
    const button = command.handle.getAsHookHandle?.('as-button') as
      | ReturnType<typeof import('../src/button').asButton>
      | undefined;
    expect(button?.stateHandles?.focusVisible.get()).toBe(false);
    expect(button?.stateHandles?.disabled.get()).toBe(false);
    expect(command.handle.stateHandles ?? {}).not.toHaveProperty('focusVisible');
  }
  for (const viewport of [vv]) {
    const scroll = viewport.handle.getAsHookHandle?.('as-scroll-area-viewport') as
      | ReturnType<typeof import('../src/scroll-area').asScrollAreaViewport>
      | undefined;
    expect(scroll?.stateHandles?.focused.get()).toBe(false);
    expect(scroll?.stateHandles?.focusVisible.get()).toBe(false);
    expect(viewport.handle.stateHandles ?? {}).not.toHaveProperty('focusVisible');
  }
});
