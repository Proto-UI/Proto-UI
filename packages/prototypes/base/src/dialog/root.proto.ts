import {
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { defineOpenChange } from './open-change';
import { DIALOG_FAMILY } from './command';
import {
  dialogOwner as DIALOG_CONTEXT,
  requestDialogOpen,
  type DialogContextValue,
  type DialogOpenFocusReason,
} from './shared';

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
    const open = def.state.define<boolean>('open', {
      initialize: (read) => {
        const owned = read.get(props.open);
        return owned.kind === 'present' ? owned.value : read.get(props.defaultOpen);
      },
    });
    // P-BASE-DIALOG-CONTEXT：后续输入和请求都在现有 Context 上更新，保留请求序号。
    const initial = def.state.define<DialogContextValue>('initialContext', {
      initialize: (read) => ({
        rootId: '',
        open: read.get(open),
        controlled: read.get(props.open).kind === 'present',
        disabled: read.get(props.disabled),
        alert: read.get(props.alert),
        a11yLabel: read.get(props.a11yLabel),
        openFocusReason: null,
        returnFocusReason: null,
        requestedOpen: false,
        requestReason: null,
        requestFocusReason: null,
        requestVersion: 0,
      }),
    });
    def.context.provide(DIALOG_CONTEXT, (read) => read.get(initial));
    def.lifecycle.onCreated(
      def.action('claimRootIdentity', (run) => {
        const rootId = run.anatomy.order.idOfSelf(DIALOG_FAMILY);
        run.context.update(DIALOG_CONTEXT, (current) => ({ ...current, rootId }));
      })
    );
    const focusVersion = def.state.define<number>('focusVersion', { initialize: () => 0 });
    // P-BASE-DIALOG-CONTROLLED-OWNER
    def.observe(
      [props.open, props.disabled, props.alert, props.a11yLabel],
      def.action('syncOwner', (run) => {
        const owned = run.get(props.open);
        const controlled = owned.kind === 'present';
        const next = controlled ? owned.value : run.get(open);
        const current = run.context.read(DIALOG_CONTEXT);
        const accepted =
          current.requestVersion > run.get(focusVersion) && current.requestedOpen === next;
        const changed = current.open !== next;
        if (changed && accepted) run.set(focusVersion, current.requestVersion);
        run.set(open, next);
        run.context.update(DIALOG_CONTEXT, {
          ...current,
          open: next,
          controlled,
          disabled: run.get(props.disabled),
          alert: run.get(props.alert),
          a11yLabel: run.get(props.a11yLabel),
          openFocusReason: changed && !accepted ? null : current.openFocusReason,
          returnFocusReason: changed && !accepted ? null : current.returnFocusReason,
        });
      })
    );
    // P-BASE-DIALOG-OPEN-CHANGE
    const publishChange = defineOpenChange(def);
    const request = (
      run: ActionContext,
      next: boolean,
      reason: string,
      source: DialogOpenFocusReason = 'programmatic',
      owner?: string
    ) => {
      const current = run.context.read(DIALOG_CONTEXT);
      if (owner === undefined ? current.disabled : owner !== current.rootId) return;
      publishChange(run, { open: next, reason, focusReason: source }, () => {
        requestDialogOpen(run, next, reason, source, owner);
        const latest = run.context.read(DIALOG_CONTEXT);
        if (!latest.controlled) {
          run.set(open, latest.open);
          run.set(focusVersion, latest.requestVersion);
        }
      });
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
      def.action<[reason?: string, source?: DialogOpenFocusReason], void>(
        'toggle',
        (run, reason, source) =>
          request(
            run,
            !run.context.read(DIALOG_CONTEXT).open,
            reason ?? 'reason: useOpenState.toggle',
            source
          )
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
