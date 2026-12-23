import {
  asAccessible,
  defineAsHook,
  definePrototype,
  tw,
  type AsHook,
} from '@proto.ui/core/authoring';
import {
  COLLAPSIBLE_CONTEXT,
  COLLAPSIBLE_FAMILY,
  rejectDuplicateCollapsibleContent,
} from './shared';
import type { TransitionHandles } from '../transition/types';
import type { CollapsibleContentHandles, CollapsibleContentHookResult } from './types';

export const asCollapsibleContent: AsHook<CollapsibleContentHandles> =
  defineAsHook<CollapsibleContentHandles>({
    name: 'as-collapsible-content',
    setup(def) {
      def.anatomy.claim(COLLAPSIBLE_FAMILY, { role: 'content' });
      const props = def.props.define({ keepMounted: { type: 'boolean', default: false } });
      const open = def.state.define<boolean>('open', { initialize: () => false });
      const hidden = def.state.define<boolean>('hidden', { initialize: () => true });
      const keepMountedState = def.state.define<boolean>('keepMounted', {
        initialize: (read) => read.get(props.keepMounted),
      });
      const presenceBound = def.state.define<boolean>('presenceBound', { initialize: () => false });
      const presencePresent = def.state.define<boolean>('presencePresent', {
        initialize: () => false,
      });
      const context = def.context.consumeOptional(COLLAPSIBLE_CONTEXT);
      const presenceRefs = new Map<string, TransitionHandles>();
      const presenceSyncFns = new Map<string, (present: boolean) => unknown>();
      const keepMountedHandles = new Map<
        string,
        {
          get(): unknown;
          watch(cb: (run: unknown, event: { type: string }) => void): () => void;
        }
      >();

      const syncPresence = def.action<[boolean], void>('syncPresence', (run, nextPresent) => {
        run.set(presenceBound, true);
        run.set(presencePresent, nextPresent);
        run.set(hidden, !nextPresent);
      });
      def.expose.action('__collapsiblePresenceSync', syncPresence);

      const sync = def.action('syncContext', (run) => {
        rejectDuplicateCollapsibleContent(run);
        const next = run.get(context);
        const nextOpen = next.kind === 'some' ? next.value.open : false;
        run.set(open, nextOpen);
        run.set(keepMountedState, run.get(props.keepMounted));
        run.set(hidden, run.get(presenceBound) ? !run.get(presencePresent) : !nextOpen);
      });
      def.observe([context, props.keepMounted], sync);
      def.lifecycle.onCreated(sync);

      const accessible = asAccessible();
      accessible.part(COLLAPSIBLE_FAMILY, { key: 'content' });
      accessible.state('hidden', hidden);

      const present = def.derive(
        'present',
        (read) => read.get(props.keepMounted) || read.get(open) || !read.get(hidden)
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
        const keepMountedHandle = keepMountedHandles.get('state');
        if (keepMountedHandle && typeof keepMountedHandle.watch === 'function') {
          keepMountedHandle.watch((_run, event) => {
            if (event.type === 'next') {
              next.retainClosedView(Boolean(keepMountedHandle.get()));
            }
          });
        }
        next.isPresent.watch((_run, event) => {
          if (event.type === 'next') {
            const invoke = presenceSyncFns.get('run');
            if (typeof invoke === 'function') {
              try {
                invoke(next.isPresent.get());
              } catch {
                // Ignore late transition updates after host disposal.
              }
            }
          }
        });
      };

      const installPresenceSync = (method: unknown, keepMountedHandle?: unknown) => {
        if (typeof method === 'function') {
          presenceSyncFns.set('run', method as (present: boolean) => unknown);
        }
        if (
          keepMountedHandle &&
          typeof keepMountedHandle === 'object' &&
          typeof (keepMountedHandle as { watch?: unknown }).watch === 'function'
        ) {
          keepMountedHandles.set(
            'state',
            keepMountedHandle as {
              get(): unknown;
              watch(cb: (run: unknown, event: { type: string }) => void): () => void;
            }
          );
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
        installPresenceSync?: (method: unknown, keepMountedHandle?: unknown) => void;
      };
      if (typeof internal.installPresenceSync === 'function') {
        internal.installPresenceSync(
          captured.getMethod?.('__collapsiblePresenceSync'),
          captured.getState?.('keepMounted')
        );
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
