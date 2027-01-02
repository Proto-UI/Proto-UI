import {
  createAnatomyFamily,
  createContextKey,
  asAccessible,
  asFocusable,
  asTrigger,
  defineAsHook,
  type Definition,
  type DismissReason,
  type ActionContext,
  type PointerFacts,
  type KeyFacts,
} from '@proto.ui/core/authoring';
import type { AsHookCaller, NativeLinkNavigate } from '@proto.ui/core';
import {
  collection,
  collectionItem,
  parts,
  focused,
  invoke,
  menuPrototype,
  type MenuPart,
} from './parts';
import { describeRow, MENU_ROLES, MENU_ROW, ownId, type MenuFamily } from './rows';
import { menuTypeahead } from './menu-typeahead';
import { createMenuExtensions } from './extensions';
import { closeFocusedSubmenu } from './submenu-setup';
import { menuPresence } from './menu-presence';
import type * as T from './types';
type Context = { id: string; value: string; current: string; disabled: boolean };
type Trigger = { id: string; value: string; disabled: boolean };
export function createMenuFamily(slug: string, navigation: boolean) {
  const family = createAnatomyFamily('base-' + slug, {
    roles: {
      root: {
        actions: { close: [], requestFromTrigger: ['boolean', 'string', 'string', 'string'] },
      },
      trigger: {},
      content: {},
      item: MENU_ROW,
      group: {},
      label: {},
      separator: {},
      radioGroup: {},
      sub: MENU_ROLES.sub,
      subTrigger: {},
      subContent: {},
    },
    cardinality: {
      root: { min: 1, max: 1 },
      trigger: { min: 1, max: '*' },
      content: { min: 0, max: '*' },
      item: { min: 0, max: '*' },
      group: { min: 0, max: '*' },
      label: { min: 0, max: '*' },
      separator: { min: 0, max: '*' },
      radioGroup: { min: 0, max: '*' },
      sub: { min: 0, max: '*' },
      subTrigger: { min: 0, max: '*' },
      subContent: { min: 0, max: '*' },
    },
    relations: [
      { kind: 'contains', parent: 'root', child: 'trigger' },
      { kind: 'contains', parent: 'root', child: 'content' },
      { kind: 'contains', parent: 'content', child: 'item' },
      { kind: 'contains', parent: 'content', child: 'group' },
      { kind: 'contains', parent: 'group', child: 'label' },
      { kind: 'contains', parent: 'content', child: 'separator' },
      { kind: 'contains', parent: 'content', child: 'radioGroup' },
      { kind: 'contains', parent: 'content', child: 'sub' },
      { kind: 'contains', parent: 'sub', child: 'subContent' },
    ],
  });
  const context = createContextKey<Context>('base-' + slug),
    contentContext = createContextKey<{ value: string; open: boolean }>(
      'base-' + slug + '-content'
    );
  const root = (run: ActionContext, method: string, ...args: unknown[]) =>
    invoke(parts(run, family, 'root')[0], method, ...args);
  const extensions = createMenuExtensions({
    slug,
    family: family as MenuFamily,
    parent(def) {
      const parent = def.context.consumeOptional(context);
      const panel = def.context.consumeOptional(contentContext);
      return {
        inside: def.derive<boolean>('insideMenu', (read) => read.get(parent).kind === 'some'),
        open: def.derive<boolean>('parentMenuOpen', (read) => {
          const menu = read.get(parent);
          const surface = read.get(panel);
          return (
            menu.kind === 'some' &&
            !menu.value.disabled &&
            surface.kind === 'some' &&
            surface.value.open
          );
        }),
        disabled: def.derive<boolean>('parentMenuDisabled', (read) => {
          const menu = read.get(parent);
          return menu.kind === 'some' && menu.value.disabled;
        }),
        level: def.derive<string>('parentMenuLevel', (read) => {
          const surface = read.get(panel);
          return surface.kind === 'some' ? surface.value.value : '';
        }),
      };
    },
    counted: false,
    focusableWhenDisabled: false,
    arrowsInParent: !navigation,
  });
  const triggers = (run: ActionContext) =>
    parts(run, family, 'trigger').flatMap((part) => {
      const data = invoke<Trigger>(part, '__collectionItem');
      return data !== undefined && data !== null ? [{ part, data }] : [];
    });
  const contentId = (id: string, value: string) => `${id}-content-${encodeURIComponent(value)}`;
  function rootSetup(def: Definition) {
    def.anatomy.claim(family, { role: 'root' });
    collection(def, family, 'trigger');
    const props = def.props.define({
      value: { type: 'string', optional: true, empty: 'fallback' },
      defaultValue: { type: 'string', default: '', empty: 'fallback' },
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      loop: { type: 'boolean', default: true, empty: 'fallback' },
      a11yLabel: { type: 'string', default: '', empty: 'fallback' },
    });
    def.view.focusRoving({
      navigation: 'arrow',
      orientation: 'horizontal',
      loop: props.loop,
      entry: 'first',
    });
    const id = ownId(def, family, 'pui-' + slug + '-');
    const value = def.state.define<string>('value', {
      initialize: (read) => {
        const next = read.get(props.value);
        return next.kind === 'present' ? next.value : read.get(props.defaultValue);
      },
    });
    const disabled = def.state.define<boolean>('disabled', {
      initialize: (read) => read.get(props.disabled),
    });
    const current = def.state.define<string>('current', { initialize: () => '' });
    const revision = def.state.define<number>('requestRevision', { initialize: () => 0 });
    def.expose.state('value', value);
    const change = def.expose.event<{ value: string; reason: string }>('valueChange');
    const a11y = asAccessible();
    a11y.role(navigation ? 'navigation' : 'menubar');
    a11y.name(props.a11yLabel);
    a11y.state('disabled', disabled);
    def.context.provide(context, (read) => ({
      id: read.get(id),
      value: read.get(value),
      disabled: read.get(disabled),
      current: read.get(current),
    }));
    const live = def.state.define<boolean>('__authoring_menuRootLive', { initialize: () => false });
    const pending = def.state.define<boolean>('__authoring_menuRootPending', {
      initialize: () => false,
    });
    const pendingValue = def.state.define<string>('__authoring_menuRootPendingValue', {
      initialize: () => '',
    });
    const pendingReason = def.state.define<string>('__authoring_menuRootPendingReason', {
      initialize: () => '',
    });
    const refresh = (run: ActionContext) => {
      const enabled = triggers(run).filter((t) => !t.data.disabled);
      if (!enabled.some((t) => t.data.id === run.get(current)))
        run.set(
          current,
          enabled.find((t) => t.data.value === run.get(value))?.data.id ?? enabled[0]?.data.id ?? ''
        );
    };
    const request = (run: ActionContext, next: string, reason: string = 'programmatic') => {
      if (!run.get(live) || run.get(disabled) || run.get(value) === next) return false;
      const matches = triggers(run).filter((t) => t.data.value === next);
      if (next !== '' && (matches.length !== 1 || matches[0]!.data.disabled)) return false;
      // The request is recorded before a public value observer can re-enter or retire the owner.
      run.set(pendingValue, next);
      run.set(pendingReason, reason);
      run.set(pending, true);
      if (run.get(props.value).kind === 'omitted') run.set(value, next);
      run.set(revision, run.get(revision) + 1);
      return true;
    };
    def.observe(
      revision,
      def.action('notifyRequest', (run) => {
        if (!run.get(pending)) return;
        const next = { value: run.get(pendingValue), reason: run.get(pendingReason) };
        run.set(pending, false);
        if (run.get(live)) run.emit(change, next);
      })
    );
    def.expose.action('requestValue', def.action('requestValue', request));
    def.expose.action(
      'close',
      def.action('close', (run) => {
        request(run, '', 'dismiss');
      })
    );
    // How a checkbox or radio row closes the menu.
    def.expose.action(
      'requestFromTrigger',
      def.action<[boolean, string, string, string], void>('closeFromRow', (run, next) => {
        if (!next) request(run, '', 'dismiss');
      })
    );
    def.expose.action(
      '__current',
      def.action('setCurrent', (run, key: string) => {
        if (run.get(live)) run.set(current, key);
      })
    );
    def.expose.action(
      '__refresh',
      def.action('refresh', (run) => {
        if (!run.get(live)) return;
        refresh(run);
        for (const panel of parts(run, family, 'content')) invoke(panel, '__syncAnchor');
      })
    );
    def.expose.action(
      '__navigate',
      def.action('navigate', (run, direction: number) => {
        if (!run.get(live) || run.get(disabled)) return;
        const enabled = triggers(run).filter((t) => !t.data.disabled);
        if (enabled.length === 0) return;
        const openIndex = enabled.findIndex((t) => t.data.value === run.get(value));
        const i =
          (openIndex >= 0 ? openIndex : enabled.findIndex((t) => t.data.id === run.get(current))) +
          direction;
        const next =
          enabled[
            run.get(props.loop)
              ? (i + enabled.length) % enabled.length
              : Math.max(0, Math.min(enabled.length - 1, i))
          ]!;
        invoke(next.part, 'focusSelf', { reason: 'keyboard' });
        if (!run.get(live) || focused(next.part)) return;
        run.set(current, next.data.id);
        if (run.get(value) !== '') request(run, next.data.value, 'horizontal-navigation');
      })
    );
    const sync = def.action('syncRoot', (run) => {
      const input = run.get(props.value);
      if (input.kind === 'present') run.set(value, input.value);
      run.set(disabled, run.get(props.disabled));
      refresh(run);
    });
    const attach = def.action('attach', (run) => {
      run.set(live, true);
    });
    const detach = def.action('detach', (run) => {
      run.set(live, false);
      run.set(pending, false);
    });
    def.lifecycle.onCreated(attach);
    def.lifecycle.onMounted(attach);
    def.lifecycle.onUnmounted(detach);
    def.lifecycle.onBeforeDispose(detach);
    def.lifecycle.onCreated(sync);
    def.lifecycle.onMounted(sync);
    def.observe([props.value, props.disabled], sync);
    def.anatomy.subscribeParts(family, 'trigger', def.action('syncOrder', refresh));
    return { value, disabled };
  }
  function triggerSetup(def: Definition) {
    const props = def.props.define({
      value: { type: 'string', default: '', empty: 'fallback' },
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
    });
    collectionItem(def, family, 'trigger', (read) => ({
      id: read.get(id),
      value: read.get(props.value),
      disabled: read.get(props.disabled),
    }));
    const id = ownId(def, family, 'pui-' + slug + '-trigger-');
    asTrigger();
    const parent = def.context.consumeOptional(context);
    const focus = asFocusable();
    const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
    const expanded = def.state.define<boolean>('expanded', { initialize: () => false });
    const current = def.derive('current', (read) => {
      const ctx = read.get(parent);
      return ctx.kind === 'some' && ctx.value.current === read.get(id);
    });
    focus.configure({ disabled, participates: true });
    focus.roving({ active: current });
    const a11y = asAccessible();
    a11y.role(navigation ? 'button' : 'menuitem');
    a11y.nameFromContent();
    a11y.state('expanded', expanded);
    a11y.state('disabled', disabled);
    a11y.state(
      'hasPopup',
      def.derive<'true' | 'menu'>('hasPopup', () => (navigation ? 'true' : 'menu'))
    );
    a11y.relation('controls', {
      target: def.derive('controls', (read) => {
        const ctx = read.get(parent);
        return ctx.kind === 'some' ? contentId(ctx.value.id, read.get(props.value)) : '';
      }),
    });
    def.expose.state('expanded', expanded);
    def.expose.state('disabled', disabled);
    def.expose.state('focused', focus.focused);
    def.expose.state('focusVisible', focus.focusVisible);
    def.expose.method('focusSelf', focus.focusSelf);
    const mounted = def.state.define<boolean>('__authoring_menuTriggerMounted', {
      initialize: () => false,
    });
    const epoch = def.state.define<number>('__authoring_menuTriggerEpoch', { initialize: () => 0 });
    const entryTicket = def.state.define<number>('__authoring_menuEntryTicket', {
      initialize: () => 0,
    });
    const entryLast = def.state.define<boolean>('__authoring_menuEntryLast', {
      initialize: () => false,
    });
    const entryKeyboard = def.state.define<boolean>('__authoring_menuEntryKeyboard', {
      initialize: () => false,
    });
    const sync = def.action('syncTrigger', (run) => {
      const ctx = run.context.tryRead(context);
      run.set(disabled, ctx?.disabled === true || run.get(props.disabled));
      run.set(expanded, ctx !== null && ctx.value !== '' && ctx.value === run.get(props.value));
    });
    def.observe([parent, props.disabled, props.value], sync);
    def.lifecycle.onCreated(sync);
    def.lifecycle.onMounted(sync);
    def.lifecycle.onMounted(
      def.action('attach', (run) => {
        run.set(mounted, true);
        root(run, '__refresh');
      })
    );
    def.lifecycle.onUnmounted(
      def.action('detach', (run) => {
        run.set(epoch, run.get(epoch) + 1);
        run.set(mounted, false);
      })
    );
    def.observe(
      [props.value, props.disabled],
      def.action('refresh', (run) => {
        run.set(epoch, run.get(epoch) + 1);
        root(run, '__refresh');
      })
    );
    if (!navigation)
      def.view.boundary({
        onFocusOutside: def.action('focusOutside', (run) => {
          run.set(epoch, run.get(epoch) + 1);
        }),
      });
    def.observe(
      focus.focused,
      def.action('focusTrigger', (run) => {
        run.set(epoch, run.get(epoch) + 1);
        if (!run.get(focus.focused) || run.get(disabled)) return;
        root(run, '__current', run.get(id));
        const ctx = run.context.tryRead(context);
        if (!navigation && ctx !== null && ctx.value !== '' && ctx.value !== run.get(props.value))
          root(run, 'requestValue', run.get(props.value), 'focus-switch');
      })
    );
    def.expose.query('__entryEpoch', (read) =>
      read.get(mounted) && !read.get(disabled) ? read.get(epoch) : -1
    );
    const enter = (run: ActionContext, last: boolean, keyboard: boolean) => {
      const ticket = run.get(epoch) + 1;
      run.set(epoch, ticket);
      run.set(entryLast, last);
      run.set(entryKeyboard, keyboard);
      run.set(entryTicket, ticket);
    };
    // Admit the request only after its ticket has committed. A nested root
    // request can synchronously retire this view; the existing exposed query
    // reads the current owner's committed ticket without keeping this segment.
    def.observe(
      entryTicket,
      def.action('deliverMenuEntry', (run) => {
        const ticket = run.get(entryTicket);
        if (ticket === 0 || ticket !== run.get(epoch) || !run.get(mounted)) return;
        const value = run.get(props.value);
        const last = run.get(entryLast);
        const keyboard = run.get(entryKeyboard);
        const rows = run.anatomy.order.partsOf(family, 'trigger');
        const self = rows.indexOfId(run.anatomy.order.idOfSelf(family));
        const currentEpoch =
          self < 0 ? undefined : rows.at(self).getExpose<() => number>('__entryEpoch');
        const operation = run.captureViewOperation();
        for (const panel of parts(run, family, 'content')) {
          const token = invoke<number | null>(panel, '__prepareEntry', value);
          if (typeof token !== 'number') continue;
          const enterView =
            panel.getExpose<
              (
                last: boolean,
                id: string,
                ticket: number,
                token: number,
                keyboard: boolean,
                operation: { isCurrent(): boolean }
              ) => void
            >('__requestViewEntry');
          const request =
            panel.getExpose<(last: boolean, current: () => boolean, token: number) => void>(
              '__requestEntry'
            );
          root(run, 'requestValue', value, keyboard ? 'keyboard' : 'trigger');
          // The admitted view operation, not a captured boolean, owns the
          // lifetime across root delivery and later Content reconciliation.
          const current = () => operation.isCurrent() && currentEpoch?.() === ticket;
          if (!current()) return;
          if (enterView) enterView(last, run.get(id), ticket, token, keyboard, operation);
          else request?.(last, current, token);
          return;
        }
        root(run, 'requestValue', value, keyboard ? 'keyboard' : 'trigger');
      })
    );
    def.event.on(
      'press.commit',
      def.action('press', (run) => {
        if (run.get(disabled)) return;
        if (!navigation && !run.get(expanded)) enter(run, false, false);
        else root(run, 'requestValue', run.get(expanded) ? '' : run.get(props.value), 'trigger');
      })
    );
    def.event.on(
      'pointer.enter',
      def.action('hover', (run) => {
        const ctx = run.context.tryRead(context);
        if (!run.get(disabled) && ctx !== null && ctx.value !== '')
          root(run, 'requestValue', run.get(props.value), 'pointer-switch');
      })
    );
    def.event.on(
      'pointer.move',
      def.action('point', (run, event: PointerFacts) => {
        if (
          run.get(expanded) &&
          !run.get(disabled) &&
          event.pointerType === 'mouse' &&
          event.pointerButtons === 'none'
        )
          run.focusSelf({ reason: 'pointer', preventScroll: true });
      })
    );
    def.event.onGlobal(
      'key.down',
      def.action('openMenu', (run, event: KeyFacts) => {
        if (
          run.get(focus.focused) &&
          !run.get(disabled) &&
          (event.key === 'ArrowDown' || event.key === 'ArrowUp')
        )
          enter(run, event.key === 'ArrowUp', true);
      }),
      {
        preventDefault: (read, event) =>
          read.get(focus.focused) &&
          !read.get(disabled) &&
          (event.key === ' ' || event.key === 'ArrowDown' || event.key === 'ArrowUp'),
      }
    );
    return { disabled, expanded, focused: focus.focused, focusVisible: focus.focusVisible };
  }
  function contentSetup(def: Definition) {
    def.anatomy.claim(family, { role: 'content' });
    const props = def.props.define({
      value: { type: 'string', default: '', empty: 'fallback' },
      sideOffset: { type: 'number', default: 4, empty: 'fallback' },
      a11yLabel: { type: 'string', default: '', empty: 'fallback' },
    });
    const parent = def.context.consumeOptional(context);
    const open = def.state.define<boolean>('open', {
      initialize: (read) => {
        const ctx = read.get(parent);
        return (
          ctx.kind === 'some' && ctx.value.value !== '' && ctx.value.value === read.get(props.value)
        );
      },
    });
    def.expose.state('open', open);
    const a11y = asAccessible();
    a11y.role(navigation ? 'region' : 'menu');
    a11y.id(
      def.derive('contentId', (read) => {
        const ctx = read.get(parent);
        return ctx.kind === 'some' ? contentId(ctx.value.id, read.get(props.value)) : '';
      })
    );
    a11y.name(
      def.derive('label', (read) => {
        const label = read.get(props.a11yLabel);
        return label === '' ? read.get(props.value) : label;
      })
    );
    def.context.provide(contentContext, (read) => ({
      value: read.get(props.value),
      open: read.get(open),
    }));
    const roving = def.view.focusRoving({
      navigation: navigation ? 'none' : 'arrow',
      orientation: 'vertical',
      entry: 'first',
      loop: true,
    });
    const overlay = def.view.overlay({ open, family, trigger: 'trigger', portal: true });
    def.view.positioning({
      placement: 'bottom',
      align: 'start',
      strategy: 'fixed',
      sideOffset: props.sideOffset,
      collisionPadding: 8,
      avoidCollisions: true,
    });
    def.view.boundary({
      closeOnEscape: true,
      closeOnOutsidePress: true,
      onDismiss: def.action('dismiss', (run, reason: DismissReason) => {
        if (!run.get(open)) return;
        root(run, 'close');
        if (reason === 'escape' && run.context.tryRead(context)?.value !== run.get(props.value))
          invoke(
            triggers(run).find((t) => t.data.value === run.get(props.value))?.part,
            'focusSelf',
            { reason: 'keyboard' }
          );
      }),
    });
    menuPresence(def, open);
    const options = navigation ? { defer: true } : { defer: true, preventScroll: true };
    def.expose.action(
      'focusFirst',
      def.action('first', () => roving.focusFirst(options))
    );
    def.expose.action(
      'focusLast',
      def.action('last', () => roving.focusLast(options))
    );
    const anchor = def.action('anchor', (run) =>
      overlay.registerAnchorId(
        triggers(run)
          .find((t) => t.data.value === run.get(props.value))
          ?.part.id() ?? null
      )
    );
    def.expose.action('__syncAnchor', anchor);
    def.lifecycle.onMounted(anchor);
    def.anatomy.subscribeParts(family, 'trigger', anchor);
    def.observe(props.value, anchor);
    const mounted = def.state.define<boolean>('__authoring_menuContentMounted', {
      initialize: () => false,
    });
    const epoch = def.state.define<number>('__authoring_menuContentEpoch', {
      initialize: () => 0,
    });
    let cancel: (() => void) | undefined;
    let pendingEntry: (() => void) | undefined;
    const retire = (run: ActionContext) => {
      run.set(epoch, run.get(epoch) + 1);
      pendingEntry = undefined;
      cancel?.();
      cancel = undefined;
    };
    def.expose.query('__contentEntryEpoch', (read) => read.get(epoch));
    const sync = def.action('syncContent', (run) => {
      const ctx = run.context.tryRead(context);
      const next = ctx !== null && ctx.value !== '' && ctx.value === run.get(props.value);
      if (!next && run.get(open)) retire(run);
      run.set(open, next);
    });
    def.observe([parent, props.value], sync);
    def.lifecycle.onCreated(sync);
    def.lifecycle.onMounted(sync);
    def.lifecycle.onMounted(
      def.action('mountPanel', (run) => {
        run.set(mounted, true);
        const entry = pendingEntry;
        pendingEntry = undefined;
        entry?.();
      })
    );
    def.lifecycle.onUnmounted(
      def.action('retire', (run) => {
        run.set(mounted, false);
        retire(run);
      })
    );
    def.expose.action(
      '__prepareEntry',
      def.action('prepareEntry', (run, value: string) => {
        if (value !== run.get(props.value)) return null;
        retire(run);
        return run.get(epoch);
      })
    );
    def.expose.action(
      '__requestViewEntry',
      def.action(
        'requestEntry',
        (
          run,
          last: boolean,
          id: string,
          ticket: number,
          token: number,
          keyboard: boolean,
          operation: { isCurrent(): boolean }
        ) => {
          if (token !== run.get(epoch) || !run.get(open)) return;
          const rows = run.anatomy.order.partsOf(family, 'content');
          const self = rows.indexOfId(run.anatomy.order.idOfSelf(family));
          const currentContentEpoch =
            self < 0 ? undefined : rows.at(self).getExpose<() => number>('__contentEntryEpoch');
          const source = triggers(run).find((t) => t.data.id === id)?.part;
          const current = source?.getExpose<() => number>('__entryEpoch');
          const hasFocus = source?.getExpose<{ get(): boolean }>('focused');
          const valid = () =>
            operation.isCurrent() &&
            currentContentEpoch?.() === token &&
            current?.() === ticket &&
            (!keyboard || hasFocus?.get() === true);
          if (!valid()) return;
          const deliver = () => {
            if (valid())
              cancel = overlay.afterViewReconciled(() => {
                cancel = undefined;
                if (!valid()) return;
                if (last) roving.focusLast(options);
                else roving.focusFirst(options);
              });
          };
          if (run.get(mounted)) deliver();
          else pendingEntry = deliver;
        }
      )
    );
    const closeSub = closeFocusedSubmenu(family as MenuFamily);
    if (!navigation)
      menuTypeahead(def, family as MenuFamily, { open, level: props.value, skipDisabled: true });
    if (!navigation)
      def.event.onGlobal(
        'key.down',
        def.action('movePanel', (run, event: KeyFacts) => {
          if (!run.get(open)) return;
          const rows = run.anatomy.order.partsOf(family, 'item');
          const at = rows.indexOfState('focused', true);
          if (at < 0) return;
          const row = rows.at(at);
          if (event.key === 'Tab') {
            root(run, 'close');
            return;
          }
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          const enterSub = (row as MenuPart).getExpose<() => void>('__enterSubmenu');
          if (event.key === 'ArrowRight' && enterSub !== undefined) {
            if (!row.get('disabled')) enterSub();
            return;
          }
          if (event.key === 'ArrowLeft' && row.get('rowLevel') !== run.get(props.value)) {
            closeSub(run);
            return;
          }
          root(run, '__navigate', event.key === 'ArrowLeft' ? -1 : 1);
        }),
        {
          preventDefault: (read, event) =>
            read.get(open) && (event.key === 'ArrowLeft' || event.key === 'ArrowRight'),
        }
      );
    return { open };
  }
  function itemSetup(def: Definition, link = false) {
    def.anatomy.claim(family, { role: 'item' });
    if (!link) asTrigger();
    const props = def.props.define({
      value: { type: 'string', default: '', empty: 'fallback' },
      textValue: { type: 'string', default: '', empty: 'fallback' },
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      closeOnSelect: { type: 'boolean', default: true, empty: 'fallback' },
    });
    const parent = def.context.consumeOptional(context),
      panel = def.context.consumeOptional(contentContext),
      sub = def.context.consumeOptional(extensions.subContext);
    const open = def.derive('levelOpen', (read) => {
      const level = read.get(sub),
        surface = read.get(panel);
      return level.kind === 'some'
        ? level.value.open && level.value.parentOpen
        : surface.kind === 'some' && surface.value.open;
    });
    const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
    const hovered = def.state.define<boolean>('hovered', { initialize: () => false }),
      pressed = def.state.define<boolean>('pressed', { initialize: () => false });
    const focus = asFocusable();
    focus.configure({ disabled, participates: open });
    const a11y = asAccessible();
    a11y.role(link ? 'link' : navigation ? 'button' : 'menuitem');
    a11y.nameFromContent();
    a11y.state('disabled', disabled);
    def.expose.state('disabled', disabled);
    def.expose.state('hovered', hovered);
    def.expose.state('pressed', pressed);
    def.expose.state('focused', focus.focused);
    def.expose.state('focusVisible', focus.focusVisible);
    def.expose.method('focusSelf', focus.focusSelf);
    describeRow(def, {
      value: props.value,
      textValue: props.textValue,
      disabled: props.disabled,
      level: def.derive<string>('ownLevel', (read) => {
        const level = read.get(sub);
        const surface = read.get(panel);
        if (level.kind === 'some') return level.value.subId;
        return surface.kind === 'some' ? surface.value.value : '';
      }),
    });
    const clear = (run: ActionContext) => {
      run.set(hovered, false);
      run.set(pressed, false);
    };
    const sync = def.action('syncItem', (run) => {
      const next =
        run.get(props.disabled) ||
        run.context.tryRead(context)?.disabled === true ||
        run.context.tryRead(extensions.subContext)?.disabled === true;
      run.set(disabled, next);
      if (next || !run.get(open)) clear(run);
    });
    def.observe([parent, panel, sub, props.disabled], sync);
    def.lifecycle.onCreated(sync);
    def.lifecycle.onMounted(sync);
    const reset = def.action('resetPointer', clear);
    def.event.on('pointer.leave', reset);
    def.event.on('pointer.cancel', reset);
    def.lifecycle.onUnmounted(reset);
    def.event.on(
      'pointer.enter',
      def.action('hover', (run) => {
        if (!run.get(disabled) && run.get(open)) run.set(hovered, true);
      })
    );
    def.event.on(
      'pointer.down',
      def.action('press', (run) => {
        if (!run.get(disabled) && run.get(open)) run.set(pressed, true);
      })
    );
    def.event.on(
      'pointer.up',
      def.action('release', (run) => run.set(pressed, false))
    );
    def.event.on(
      'pointer.move',
      def.action('point', (run, event: PointerFacts) => {
        if (
          !run.get(disabled) &&
          run.get(open) &&
          event.pointerType === 'mouse' &&
          event.pointerButtons === 'none'
        )
          run.focusSelf({ reason: 'pointer', preventScroll: true });
      })
    );
    const select = def.expose.event<{ value: string; menuValue: string }>('select');
    const navigate = link ? def.expose.event<NativeLinkNavigate>('navigate') : null;
    function commit(run: ActionContext, native?: NativeLinkNavigate) {
      if (run.get(disabled) || !run.get(open)) return;
      run.emit(select, {
        value: run.get(props.value),
        menuValue: run.context.tryRead(contentContext)?.value ?? '',
      });
      if (native !== undefined && navigate !== null) run.emit(navigate, native);
      if (
        run.get(props.closeOnSelect) &&
        (native === undefined || (!native.modified && native.target !== '_blank'))
      ) {
        const roots = run.anatomy.order.partsOf(family, 'root');
        if (roots.length > 0) roots.at(0).call('close');
      }
    }
    if (link) {
      const target = def.props.define({
        href: { type: 'string', default: '', empty: 'fallback' },
        rel: { type: 'string', default: '', empty: 'fallback' },
        current: { type: 'boolean', default: false, empty: 'fallback' },
        target: { type: 'enum', options: ['_self', '_blank'], default: '_self', empty: 'fallback' },
      });
      a11y.state(
        'current',
        def.derive<'page' | ''>('current', (read) => (read.get(target.current) ? 'page' : ''))
      );
      def.native.link({
        href: target.href,
        target: target.target,
        rel: target.rel,
        disabled,
        onNavigate: def.action('navigate', (run, event: NativeLinkNavigate) => commit(run, event)),
      });
    } else {
      def.event.on(
        'press.commit',
        def.action('select', (run) => commit(run))
      );
      def.event.onGlobal(
        'key.down',
        def.action('space', () => {}),
        {
          preventDefault: (read, event) =>
            event.key === ' ' && read.get(focus.focused) && !read.get(disabled),
        }
      );
    }
    return { disabled, focused: focus.focused, focusVisible: focus.focusVisible, hovered, pressed };
  }
  // 在同一词法作用域声明各部件的 hook，保留 setup 与捕获状态的静态关联。
  const rootHook = defineAsHook({
    name: `as-${slug}-root`,
    setup: rootSetup,
  }) as unknown as AsHookCaller<T.MenuRootProps, T.MenuRootExposes, T.MenuRootAsHookContract>;
  const triggerHook = defineAsHook({
    name: `as-${slug}-trigger`,
    setup: triggerSetup,
  }) as unknown as AsHookCaller<
    T.MenuTriggerProps,
    T.MenuTriggerExposes,
    T.MenuTriggerAsHookContract
  >;
  const contentHook = defineAsHook({
    name: `as-${slug}-content`,
    setup: contentSetup,
  }) as unknown as AsHookCaller<
    T.MenuContentProps,
    T.MenuContentExposes,
    T.MenuContentAsHookContract
  >;
  const itemHook = defineAsHook({
    name: `as-${slug}-item`,
    setup: itemSetup,
  }) as unknown as AsHookCaller<T.MenuItemProps, T.MenuItemExposes, T.MenuItemAsHookContract>;
  const linkHook = defineAsHook({
    name: `as-${slug}-link`,
    setup: (def) => itemSetup(def, true),
  }) as unknown as AsHookCaller<T.MenuLinkProps, T.MenuLinkExposes, T.MenuLinkAsHookContract>;
  return {
    family,
    context,
    groupScopeFamily: extensions.groupScopeFamily,
    radioGroupFamily: extensions.radioGroupFamily,
    subFamily: extensions.subFamily,
    subContext: extensions.subContext,
    group: extensions.group,
    groupHook: extensions.groupHook,
    label: extensions.label,
    labelHook: extensions.labelHook,
    separator: extensions.separator,
    separatorHook: extensions.separatorHook,
    checkboxItem: extensions.checkboxItem,
    checkboxItemHook: extensions.checkboxItemHook,
    radioGroup: extensions.radioGroup,
    radioGroupHook: extensions.radioGroupHook,
    radioItem: extensions.radioItem,
    radioItemHook: extensions.radioItemHook,
    sub: extensions.sub,
    subHook: extensions.subHook,
    subTrigger: extensions.subTrigger,
    subTriggerHook: extensions.subTriggerHook,
    subContent: extensions.subContent,
    subContentHook: extensions.subContentHook,
    rootHook,
    triggerHook,
    contentHook,
    itemHook,
    linkHook,
    root: menuPrototype<T.MenuRootProps, T.MenuRootExposes>(`${slug}-root`, rootHook),
    trigger: menuPrototype<T.MenuTriggerProps, T.MenuTriggerExposes>(
      `${slug}-trigger`,
      triggerHook
    ),
    content: menuPrototype<T.MenuContentProps, T.MenuContentExposes>(
      `${slug}-content`,
      contentHook,
      'panel'
    ),
    item: menuPrototype<T.MenuItemProps, T.MenuItemExposes>(`${slug}-item`, itemHook),
    link: menuPrototype<T.MenuLinkProps, T.MenuLinkExposes>(`${slug}-link`, linkHook),
  };
}
