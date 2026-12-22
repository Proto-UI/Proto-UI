import { defineAsHook, definePrototype, tw, type AsHook } from '@proto.ui/core/authoring';
import { COLLAPSIBLE_CONTEXT, COLLAPSIBLE_FAMILY } from './shared';
import type { TransitionHandles } from '../transition/types';
import type { CollapsibleContentHandles, CollapsibleContentHookResult } from './types';

export const asCollapsibleContent: AsHook<CollapsibleContentHandles> = defineAsHook<
  CollapsibleContentHandles
>({
  name: 'as-collapsible-content',
  setup(def) {
    def.anatomy.claim(COLLAPSIBLE_FAMILY, { role: 'content' });
    const props = def.props.define({ keepMounted: { type: 'boolean', default: false } });
    const open = def.state.define<boolean>('open', { initialize: () => false });
    const hidden = def.state.define<boolean>('hidden', { initialize: () => true });
    const context = def.context.consumeOptional(COLLAPSIBLE_CONTEXT);
    const presenceRefs = new Map<string, TransitionHandles>();
    const presenceSyncFns = new Map<string, (present: boolean) => unknown>();

    const syncPresence = def.action<[boolean], void>('syncPresence', (run, nextPresent) => {
      run.set(hidden, !nextPresent);
    });
    def.expose.action('__collapsiblePresenceSync', syncPresence);

    const sync = def.action('syncContext', (run) => {
      const next = run.get(context);
      if (next.kind === 'some') {
        run.set(open, next.value.open);
        run.set(hidden, !next.value.open);
      } else {
        run.set(open, false);
        run.set(hidden, true);
      }
    });
    def.observe([context, props.keepMounted], sync);
    def.lifecycle.onCreated(sync);

    const present = def.derive(
      'present',
      (read) => read.get(props.keepMounted) || read.get(open)
    );
    def.view.presence({ present, mode: 'immediate' });

    const bindPresence = (next: TransitionHandles) => {
      if (typeof next.bindOpenContext !== 'function' || typeof next.isPresent !== 'object') {
        throw new Error('[asCollapsibleContent] presence binding requires a Transition handle.');
      }
      if (presenceRefs.has('transition')) {
        if (Object.is(presenceRefs.get('transition'), next)) return;
        throw new Error('[asCollapsibleContent] presence is already bound.');
      }
      next.bindOpenContext({ context: COLLAPSIBLE_CONTEXT, field: 'open' } as never);
      presenceRefs.set('transition', next);
      next.isPresent.watch((_run, event) => {
        if (event.type === 'next') {
          const invoke = presenceSyncFns.get('run');
          if (typeof invoke === 'function') invoke(next.isPresent.get());
        }
      });
    };

    const installPresenceSync = (method: unknown) => {
      if (typeof method === 'function') {
        presenceSyncFns.set('run', method as (present: boolean) => unknown);
      }
    };

    def.rule({
      when: (read) => read.get(hidden),
      style: tw('hidden'),
    });
    def.expose.state('open', open);
    def.expose.state('hidden', hidden);
    return { open, hidden, bindPresence, installPresenceSync };
  },
  projectHandle(captured, setupResult): CollapsibleContentHandles {
    const internal = setupResult as CollapsibleContentHookResult & {
      bindPresence: (transition: TransitionHandles) => void;
      installPresenceSync?: (method: unknown) => void;
    };
    if (typeof internal.installPresenceSync === 'function') {
      internal.installPresenceSync(captured.getMethod?.('__collapsiblePresenceSync'));
    }
    return { open: internal.open, hidden: internal.hidden, bindPresence: internal.bindPresence };
  },
});

const collapsibleContent = definePrototype({
  name: 'base-collapsible-content',
  setup() {
    asCollapsibleContent();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default collapsibleContent;
