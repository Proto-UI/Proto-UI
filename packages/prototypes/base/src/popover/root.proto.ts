import {
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { POPOVER_CONTEXT, POPOVER_FAMILY, type PopoverOpenFocusReason } from './authoring';

export type PopoverRoot = { open: StateHandle<boolean> };

export const asPopoverRoot: AsHook<PopoverRoot> = defineAsHook<PopoverRoot>({
  name: 'as-popover-root',
  setup(def) {
    def.anatomy.claim(POPOVER_FAMILY, { role: 'root' });
    const props = def.props.define({
      open: { type: 'boolean', optional: true, empty: 'fallback' },
      defaultOpen: { type: 'boolean', default: false, empty: 'fallback' },
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      a11yLabel: { type: 'string', default: '', empty: 'fallback' },
    });
    const open = def.state.define<boolean>('open', {
      initialize: (read) => {
        const owned = read.get(props.open);
        return owned.kind === 'present' ? owned.value : read.get(props.defaultOpen);
      },
    });
    const session = def.state.define<number>('openSessionId', {
      initialize: (read) => (read.get(open) ? 1 : 0),
    });
    const requestedOpen = def.state.define<boolean>('requestedOpen', { initialize: () => false });
    const requestReason = def.state.define<string>('requestReason', { initialize: () => '' });
    const requestFocus = def.state.define<PopoverOpenFocusReason>('requestFocusReason', {
      initialize: () => 'programmatic',
    });
    const openChange = def.expose.event<{
      open: boolean;
      reason: string;
      focusReason: PopoverOpenFocusReason;
    }>('openChange');

    def.context.provide(POPOVER_CONTEXT, (read) => ({
      open: read.get(open),
      openSessionId: read.get(session),
      disabled: read.get(props.disabled),
      a11yLabel: read.get(props.a11yLabel),
      requestReason: read.get(requestReason),
      // An owner that opens or closes without a request moves the focus itself.
      focusReason:
        read.get(requestedOpen) === read.get(open) ? read.get(requestFocus) : 'programmatic',
    }));

    const accept = (run: ActionContext, next: boolean) => {
      if (run.get(open) === next) return;
      run.set(open, next);
      if (next) run.set(session, run.get(session) + 1);
    };
    const ask = (
      run: ActionContext,
      next: boolean,
      reason: string,
      focusReason: PopoverOpenFocusReason
    ) => {
      run.set(requestedOpen, next);
      run.set(requestReason, reason);
      run.set(requestFocus, focusReason);
      if (run.get(props.open).kind === 'omitted') accept(run, next);
      run.emit(openChange, { open: next, reason, focusReason });
    };
    const syncOwner = def.action('syncOwner', (run) => {
      const owned = run.get(props.open);
      if (owned.kind === 'present') accept(run, owned.value);
    });
    def.observe(props.open, syncOwner);

    const request = def.action<[boolean, string, string], void>(
      'request',
      (run, next, reason, source) =>
        ask(
          run,
          next,
          reason,
          source === 'keyboard' || source === 'pointer' ? source : 'programmatic'
        )
    );
    // The closed panel asks for the focus to go back to the trigger. That is a step of its own,
    // because an owner who heard of the close may have opened the root again before.
    const returning = def.state.define<boolean>('returning', { initialize: () => false });
    const returnFocus = def.action('returnFocus', (run) => run.set(returning, true));
    const focusTrigger = def.action('focusTrigger', (run) => {
      if (!run.get(returning)) return;
      run.set(returning, false);
      const reason = run.get(requestReason);
      // The person has already gone somewhere else.
      if (run.get(open) || reason === 'outside.press' || reason === 'focus.outside') return;
      const triggers = run.anatomy.order.partsOf(POPOVER_FAMILY, 'trigger');
      if (triggers.length === 0) return;
      const asked = !run.get(requestedOpen);
      const target = triggers.at(0);
      if (asked) {
        const focusReason = run.get(requestFocus);
        if (focusReason === 'keyboard') target.focusSelf({ reason: 'keyboard' });
        else if (focusReason === 'pointer') target.focusSelf({ reason: 'pointer' });
        else target.focusSelf({ reason: 'programmatic' });
      } else {
        target.focusSelf({ reason: 'programmatic' });
      }
    });
    def.observe(returning, focusTrigger);
    const byMethod = (run: ActionContext, next: boolean, reason: string) => {
      if (!run.get(props.disabled)) ask(run, next, reason, 'programmatic');
    };
    def.expose.state('open', open);
    def.expose.action('request', request);
    def.expose.action('returnFocus', returnFocus);
    def.expose.action(
      'openPopover',
      def.action<[reason?: string], void>('openPopover', (run, reason = 'programmatic') =>
        byMethod(run, true, reason)
      )
    );
    def.expose.action(
      'close',
      def.action<[reason?: string], void>('close', (run, reason = 'programmatic') =>
        byMethod(run, false, reason)
      )
    );
    def.expose.action(
      'toggle',
      def.action<[reason?: string], void>('toggle', (run, reason = 'programmatic') =>
        byMethod(run, !run.get(open), reason)
      )
    );
    return { open };
  },
});

const popoverRoot = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-popover-root',
  setup() {
    asPopoverRoot();
    return (r) => r.slot();
  },
});

export default popoverRoot;
