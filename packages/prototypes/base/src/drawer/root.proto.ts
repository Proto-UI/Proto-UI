import {
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
} from '@proto.ui/core/authoring';
import { defineOpenChange } from '../dialog/open-change';
import { useDrawerAdmission } from './admission';
import { DRAWER_FAMILY } from './authoring';
import {
  drawerOwner as DRAWER_CONTEXT,
  type DrawerContextValue,
  type DrawerOpenFocusReason,
} from './shared';

// 固定字段只声明一次，保留组合宿主观察 open 的子 hook 边界。
export const useDrawerOpenState = defineAsHook({
  name: 'useOpenState',
  setup(def) {
    const props = def.props.define({
      open: { type: 'boolean', optional: true, empty: 'fallback' },
      defaultOpen: { type: 'boolean', default: false, empty: 'fallback' },
    });
    const open = def.state.define<boolean>('open', {
      initialize: (read) => {
        const input = read.get(props.open);
        return input.kind === 'present' ? input.value : read.get(props.defaultOpen);
      },
    });
    def.expose.state('open', open);
    return { open, input: props.open };
  },
});

export const asDrawerRoot: AsHook<void> = defineAsHook({
  name: 'as-drawer-root',
  setup(def) {
    def.anatomy.claim(DRAWER_FAMILY, { role: 'root' });
    const props = def.props.define({
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      a11yLabel: { type: 'string', default: '', empty: 'fallback' },
    });
    const { open, input } = useDrawerOpenState();
    const initial = def.state.define<DrawerContextValue>('initialContext', {
      initialize: (read) => ({
        rootId: '',
        open: read.get(open),
        contentAdmitted: false,
        openFocusReason: null,
        returnFocusReason: null,
        controlled: read.get(input).kind === 'present',
        disabled: read.get(props.disabled),
        alert: false,
        a11yLabel: read.get(props.a11yLabel),
        requestedOpen: false,
        requestReason: null,
        requestFocusReason: null,
        requestVersion: 0,
      }),
    });
    def.context.provide(DRAWER_CONTEXT, (read) => read.get(initial));
    def.lifecycle.onCreated(
      def.action('claimRootIdentity', (run) => {
        const rootId = run.anatomy.order.idOfSelf(DRAWER_FAMILY);
        run.context.update(DRAWER_CONTEXT, (current) => ({ ...current, rootId }));
      })
    );
    def.observe(
      [input, props.disabled, props.a11yLabel],
      def.action('syncOwner', (run) => {
        const owned = run.get(input);
        if (owned.kind === 'present') run.set(open, owned.value);
        run.context.update(DRAWER_CONTEXT, (current) => ({
          ...current,
          open: owned.kind === 'present' ? owned.value : run.get(open),
          controlled: owned.kind === 'present',
          disabled: run.get(props.disabled),
          a11yLabel: run.get(props.a11yLabel),
        }));
      })
    );
    const publishChange = defineOpenChange(def);
    const request = (
      run: ActionContext,
      next: boolean,
      reason: string,
      source: DrawerOpenFocusReason,
      owner?: string
    ) => {
      const current = run.context.read(DRAWER_CONTEXT);
      if (owner === undefined ? current.disabled : current.rootId !== owner) return;
      publishChange(run, { open: next, reason, focusReason: source }, () => {
        run.context.update(DRAWER_CONTEXT, {
          ...current,
          open: current.controlled ? current.open : next,
          openFocusReason: next ? source : null,
          returnFocusReason: next ? null : source,
          requestedOpen: next,
          requestReason: reason,
          requestFocusReason: source,
          requestVersion: current.requestVersion + 1,
        });
        const latest = run.context.read(DRAWER_CONTEXT);
        if (!latest.controlled) run.set(open, latest.open);
      });
    };
    def.expose.action(
      'requestFromCommand',
      def.action<[boolean, string, DrawerOpenFocusReason, string?], void>(
        'requestFromCommand',
        request
      )
    );
    def.expose.action(
      'openDrawer',
      def.action<[reason?: string], void>('openDrawer', (run, reason) =>
        request(run, true, reason ?? 'reason: useOpenState.openNow', 'programmatic')
      )
    );
    def.expose.action(
      'close',
      def.action<[reason?: string], void>('close', (run, reason) =>
        request(run, false, reason ?? 'reason: useOpenState.close', 'programmatic')
      )
    );
    def.expose.action(
      'toggle',
      def.action<[reason?: string], void>('toggle', (run, reason) =>
        request(
          run,
          !run.context.read(DRAWER_CONTEXT).open,
          reason ?? 'reason: useOpenState.toggle',
          'programmatic'
        )
      )
    );
    useDrawerAdmission();
  },
});

export default definePrototype({
  name: 'base-drawer-root',
  setup() {
    asDrawerRoot();
    return (r) => r.slot();
  },
});
