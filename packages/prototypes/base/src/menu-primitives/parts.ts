import {
  defineAsHook,
  definePrototype,
  text,
  tw,
  type ActionContext,
  type AnatomyFamily,
  type Definition,
  type ReadContext,
  type Renderer,
  type StateHandle,
  type PartView,
} from '@proto.ui/core/authoring';
import type { AsHookCaller, AsHookResult, Prototype } from '@proto.ui/core';

export type MenuFamily = AnatomyFamily<any>;
export type MenuPart = PartView<{}>;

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
