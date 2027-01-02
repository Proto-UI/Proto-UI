import { asAccessible, tw, type Definition, type DismissReason } from '@proto.ui/core/authoring';
import { setupSearchPresence } from './presence';
import type { SearchFamilyEnv, SearchItem } from './authoring';
import { searchIncludes } from './membership';

export function setupSearchContent(
  def: Definition,
  env: Pick<SearchFamilyEnv, 'inline' | 'isCombobox' | 'family' | 'context'>
) {
  const { inline, isCombobox, family, context } = env;
  def.anatomy.claim(family, { role: 'content' });
  const owner = def.context.consume(context);
  const open = def.state.define<boolean>('open', { initialize: () => inline });
  const target = def.derive('target', (read) => read.get(owner).open);
  const sync = def.action('syncOpen', (run) => run.set(open, run.get(target)));
  def.observe(target, sync);
  def.lifecycle.onCreated(sync);
  def.expose.state('open', open);
  const a11y = asAccessible();
  a11y.id(def.derive('id', (read) => read.get(owner).id + '-content'));
  a11y.role('listbox');
  a11y.name(def.derive('label', (read) => read.get(owner).label));
  if (isCombobox) {
    const multiple = def.derive('multiSelectable', (read) => read.get(owner).multiple);
    a11y.state('multiSelectable', multiple, { when: multiple });
  }
  const props = def.props.define({
    side: {
      type: 'enum',
      default: 'bottom',
      empty: 'fallback',
      options: ['top', 'right', 'bottom', 'left'],
    },
    align: {
      type: 'enum',
      default: 'start',
      empty: 'fallback',
      options: ['start', 'center', 'end'],
    },
    sideOffset: { type: 'number', default: 4, empty: 'fallback' },
    collisionPadding: { type: 'number', default: 8, empty: 'fallback' },
  });
  if (!inline) {
    def.view.overlay({ open: target, portal: true, family, anchor: 'input' });
    def.view.positioning({
      placement: props.side,
      align: props.align,
      sideOffset: props.sideOffset,
      collisionPadding: props.collisionPadding,
      strategy: 'fixed',
      avoidCollisions: true,
    });
    def.view.boundary({
      closeOnEscape: false,
      closeOnOutsidePress: true,
      closeOnFocusOutside: false,
      onDismiss: def.action<[DismissReason], void>('dismiss', (run) => {
        if (!run.get(target)) return;
        const roots = run.anatomy.order.partsOf(family, 'root');
        if (roots.length > 0) roots.at(0).call('close');
      }),
    });
  }
  const presence = setupSearchPresence(def, target);
  def.rule({
    when: (read) => !read.get(target) && !read.get(presence.isPresent),
    style: tw('hidden'),
  });
  const scroll = def.view.scroll({ mode: 'vertical' });
  let mounted = false;
  let generation = 0;
  def.lifecycle.onMounted(
    def.action('mountContent', () => {
      mounted = true;
      generation++;
    })
  );
  const retire = def.action('retireContent', () => {
    mounted = false;
    generation++;
  });
  def.lifecycle.onUnmounted(retire);
  def.lifecycle.onBeforeDispose(retire);
  def.expose.method(
    '__revealActive',
    def.action<[string], void>('revealActive', (run, targetId) => {
      const epoch = generation;
      const current = () => {
        if (!mounted || epoch !== generation) return false;
        const ctx = run.context.tryRead(context);
        return (
          ctx !== null &&
          ctx.open &&
          !ctx.disabled &&
          !ctx.readOnly &&
          ctx.active === targetId &&
          searchIncludes(ctx.visible, targetId)
        );
      };
      if (!current()) return;
      const items = run.anatomy.order.partsOf(family, 'item');
      for (let i = 0; i < items.length; i++) {
        const part = items.at(i);
        const raw = part.getExpose<SearchItem | (() => SearchItem)>('__collectionItem');
        const item = typeof raw === 'function' ? raw() : raw;
        if (!mounted || epoch !== generation) return;
        if (item?.id !== targetId || item.disabled) continue;
        if (current()) scroll.request({ kind: 'reveal', axis: 'vertical', family, part });
        return;
      }
    })
  );
  return { open, ...presence };
}
