import {
  asAccessible,
  asTrigger,
  tw,
  type ActionContext,
  type Definition,
  type OrderedParts,
  type PointerFacts,
} from '@proto.ui/core/authoring';
import type { SEARCH_SPEC } from './authoring';
import type { SearchFamilyEnv } from './family';
import { searchIncludes } from './membership';

export function setupSearchItem(def: Definition, env: SearchFamilyEnv) {
  const {
    slug,
    isCommand,
    isAutocomplete,
    isCombobox,
    family,
    groupScopeFamily,
    context,
    nextSequence,
    invoke,
  } = env;
  const id = `pui-${slug}-option-${nextSequence()}`;
  def.anatomy.claim(family, { role: 'item' });
  def.anatomy.claim(groupScopeFamily, { role: 'item' });
  const owner = def.context.consume(context);
  const props = def.props.define({
    value: { type: 'string', default: '', empty: 'fallback' },
    textValue: { type: 'string', default: '', empty: 'fallback' },
    keywords: { type: 'string', default: '', empty: 'fallback' },
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const completionText = isAutocomplete
    ? def.props.define({
        completionText: { type: 'string', default: '', empty: 'fallback' },
      }).completionText
    : null;
  const metadata = (run: ActionContext) => {
    const value = run.get(props.value);
    const textValue = run.get(props.textValue);
    const text = textValue !== '' ? textValue : value;
    const completion = completionText !== null ? run.get(completionText) : '';
    return {
      id,
      value,
      text,
      completion: completion !== '' ? completion : text,
      keywords: run.get(props.keywords),
      disabled: run.get(props.disabled),
    };
  };
  const position = (run: ActionContext, notified?: OrderedParts<typeof SEARCH_SPEC.roles.item>) => {
    try {
      const items = notified ?? run.anatomy.order.partsOf(family, 'item');
      const index = items.indexOfId(run.anatomy.order.idOfSelf(family));
      const total = items.length;
      return { index, total, first: index === 0, last: index >= 0 && index === total - 1 };
    } catch (error) {
      // 根节点先卸载时，最后一次顺序通知可能晚于当前条目的域失效。
      if ((error as { code?: string })?.code !== 'ANATOMY_CLAIM_INVALID') throw error;
      return { index: -1, total: 0, first: false, last: false };
    }
  };
  const index = def.state.define<number>('collectionIndex', { initialize: () => -1 });
  const total = def.state.define<number>('collectionTotal', { initialize: () => 0 });
  const first = def.state.define<boolean>('collectionFirst', { initialize: () => false });
  const last = def.state.define<boolean>('collectionLast', { initialize: () => false });
  const place = (run: ActionContext, pos: ReturnType<typeof position>) => {
    run.set(index, pos.index);
    run.set(total, pos.total);
    run.set(first, pos.first);
    run.set(last, pos.last);
  };
  def.lifecycle.onMounted(def.action('syncPosition', (run) => place(run, position(run))));
  def.anatomy.subscribeParts(family, 'item', (run, items) => place(run, position(run, items)));
  def.expose.state('collectionIndex', index);
  def.expose.state('collectionTotal', total);
  def.expose.state('collectionFirst', first);
  def.expose.state('collectionLast', last);
  def.expose.method(
    '__searchItemId',
    def.action('itemId', () => id)
  );
  def.expose.method('__collectionItem', def.action('metadata', metadata));
  def.expose.method(
    'getCollectionItem',
    def.action('snapshot', (run) => ({ ...metadata(run), ...position(run) }))
  );

  asTrigger();
  const active = def.state.define<boolean>('active', { initialize: () => false });
  const selected = def.state.define<boolean>('selected', { initialize: () => false });
  const visible = def.state.define<boolean>('visible', { initialize: () => true });
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const hidden = def.derive('hidden', (read) => !read.get(visible));
  const a11y = asAccessible();
  a11y.id(id);
  a11y.role('option');
  a11y.nameFromContent();
  a11y.state('selected', selected);
  a11y.state('disabled', disabled);
  a11y.tree({ hidden });
  def.expose.state('active', active);
  def.expose.state('selected', selected);
  def.expose.state('visible', visible);
  def.expose.state('disabled', disabled);
  const select = def.expose.event<{ value: string }>('select');
  const sync = def.action('syncItem', (run) => {
    const ctx = run.get(owner);
    const item = metadata(run);
    run.set(visible, searchIncludes(ctx.visible, id));
    run.set(disabled, ctx.disabled || item.disabled);
    run.set(active, ctx.open && ctx.active === id && !run.get(disabled));
    run.set(
      selected,
      isCommand
        ? run.get(active)
        : isCombobox && ctx.multiple
          ? searchIncludes(ctx.values, item.value)
          : isAutocomplete
            ? (ctx.completionTarget === 'token' && ctx.activeToken === item.completion) ||
              ctx.value === item.completion
            : ctx.value === item.value
    );
  });
  let mounted = false;
  def.observe(owner, sync);
  const fields = [
    props.value,
    props.textValue,
    props.keywords,
    props.disabled,
    ...(completionText !== null ? [completionText] : []),
  ] as const;
  def.observe(fields, sync);
  const refresh = def.action('refreshItems', (run) => {
    // A final prop notification can arrive after the logical Root has retired.
    if (run.anatomy.order.indexOfSelf(family) < 0) return;
    const roots = run.anatomy.order.partsOf(family, 'root');
    if (roots.length > 0) roots.at(0).call('__refresh');
  });
  def.observe(fields, refresh);
  def.lifecycle.onMounted(
    def.action('mountItem', () => {
      mounted = true;
    })
  );
  def.lifecycle.onMounted(sync);
  def.lifecycle.onMounted(refresh);
  const retire = def.action('retireItem', () => {
    mounted = false;
  });
  def.lifecycle.onUnmounted(retire);
  def.lifecycle.onBeforeDispose(retire);
  def.event.on(
    'pointer.down',
    def.action('retainInputFocus', () => {}),
    {
      preventDefault: (read) => read.get(visible) && !read.get(disabled),
    }
  );
  def.event.on(
    'pointer.move',
    def.action<[PointerFacts], void>('point', (run, event) => {
      if (event.pointerType !== 'mouse' || event.pointerButtons !== 'none') return;
      if (mounted && run.get(visible) && !run.get(disabled) && run.get(owner).open)
        invoke(run, '__activate', id);
    })
  );
  def.event.on(
    'press.commit',
    def.action('commit', (run) => {
      if (!mounted || !run.get(visible) || run.get(disabled)) return;
      const value = run.get(props.value);
      if (invoke(run, 'select', value, 'pointer') === true && run.isCurrentView())
        run.emit(select, { value: run.get(props.value) });
    })
  );
  def.rule({ when: (read) => read.get(hidden), style: tw('hidden') });
  return { active, selected, visible, disabled };
}
