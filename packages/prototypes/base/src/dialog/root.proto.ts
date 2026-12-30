import {
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { DIALOG_CONTEXT, DIALOG_FAMILY } from './command';
import { createDialogRootId, type DialogOpenFocusReason } from './shared';

export type DialogRoot = { open: StateHandle<boolean> };

// P-BASE-DIALOG-ROLE-MODAL-WINDOW, P-BASE-DIALOG-ROOT-OWNER
export const asDialogRoot: AsHook<DialogRoot> = defineAsHook<DialogRoot>({
  name: 'as-dialog-root',
  setup(def) {
    def.anatomy.claim(DIALOG_FAMILY, { role: 'root' });
    // P-BASE-DIALOG-PROPS
    const props = def.props.define({
      open: { type: 'boolean', optional: true, empty: 'fallback' },
      defaultOpen: { type: 'boolean', default: false, empty: 'fallback' },
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      alert: { type: 'boolean', default: false, empty: 'fallback' },
      a11yLabel: { type: 'string', default: '', empty: 'fallback' },
    });
    const rootId = def.state.define<string>('rootId', { initialize: createDialogRootId });
    const open = def.state.define<boolean>('open', {
      initialize: (read) => {
        const owned = read.get(props.open);
        return owned.kind === 'present' ? owned.value : read.get(props.defaultOpen);
      },
    });
    const requestedOpen = def.state.define<boolean>('requestedOpen', { initialize: () => false });
    const requestReason = def.state.define<string | null>('requestReason', { initialize: () => null });
    const requestFocus = def.state.define<DialogOpenFocusReason | null>('requestFocusReason', {
      initialize: () => null,
    });
    const requestVersion = def.state.define<number>('requestVersion', { initialize: () => 0 });
    const focusVersion = def.state.define<number>('focusVersion', { initialize: () => 0 });
    const focus = def.state.define<DialogOpenFocusReason | null>('focusReason', {
      initialize: () => null,
    });

    // P-BASE-DIALOG-CONTEXT
    def.context.provide(DIALOG_CONTEXT, (read) => ({
      rootId: read.get(rootId),
      open: read.get(open),
      controlled: read.get(props.open).kind === 'present',
      disabled: read.get(props.disabled),
      alert: read.get(props.alert),
      a11yLabel: read.get(props.a11yLabel),
      openFocusReason: read.get(requestedOpen) ? read.get(focus) : null,
      returnFocusReason: read.get(requestedOpen) ? null : read.get(focus),
      requestedOpen: read.get(requestedOpen),
      requestReason: read.get(requestReason),
      requestFocusReason: read.get(requestFocus),
      requestVersion: read.get(requestVersion),
    }));

    // P-BASE-DIALOG-CONTROLLED-OWNER
    def.observe(
      props.open,
      def.action('syncOwner', (run) => {
        const owned = run.get(props.open);
        if (owned.kind !== 'present' || owned.value === run.get(open)) return;
        // 每次请求只为匹配的首次受控切换提供焦点来源。
        const version = run.get(requestVersion);
        if (version > run.get(focusVersion) && owned.value === run.get(requestedOpen)) {
          run.set(focusVersion, version);
        } else {
          run.set(focus, null);
        }
        run.set(open, owned.value);
      })
    );
    // P-BASE-DIALOG-OPEN-CHANGE
    const openChange = def.expose.event<{
      open: boolean;
      reason: string;
      focusReason: DialogOpenFocusReason;
    }>('openChange');
    const request = (
      run: ActionContext,
      next: boolean,
      reason: string,
      source: DialogOpenFocusReason = 'programmatic',
      owner?: string
    ) => {
      // Content 的关闭请求绑定原 Root，独立于 Trigger 的 disabled 策略。
      if (owner === undefined ? run.get(props.disabled) : owner !== run.get(rootId)) return;
      const version = run.get(requestVersion) + 1;
      run.set(requestVersion, version);
      run.set(requestedOpen, next);
      run.set(requestReason, reason);
      run.set(requestFocus, source);
      run.set(focus, source);
      if (run.get(props.open).kind === 'omitted') {
        run.set(open, next);
        run.set(focusVersion, version);
      }
      run.emit(openChange, { open: next, reason, focusReason: source });
    };
    // P-BASE-DIALOG-OPEN-EXPOSE
    def.expose.state('open', open);
    def.expose.action(
      'openDialog',
      def.action<[reason?: string], void>('openDialog', (run, reason) =>
        request(run, true, reason ?? 'reason: useOpenState.openNow')
      )
    );
    def.expose.action(
      'close',
      def.action<[reason?: string, source?: DialogOpenFocusReason, owner?: string], void>(
        'close',
        (run, reason, source, owner) =>
          request(run, false, reason ?? 'reason: useOpenState.close', source, owner)
      )
    );
    def.expose.action(
      'toggle',
      def.action<[reason?: string, source?: DialogOpenFocusReason], void>('toggle', (run, reason, source) =>
        request(run, !run.get(open), reason ?? 'reason: useOpenState.toggle', source)
      )
    );
    return { open };
  },
});

// P-BASE-DIALOG-AUTHORING-ENTRIES
export default definePrototype({
  name: 'base-dialog-root',
  setup() {
    asDialogRoot();
    return (r) => r.slot();
  },
});
