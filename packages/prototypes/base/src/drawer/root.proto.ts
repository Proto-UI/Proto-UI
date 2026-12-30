import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { defineOpenChange } from '../dialog/open-change';
import { useOpenState } from '../tools';
import { useDrawerAdmission } from './admission';
import { DRAWER_FAMILY } from './authoring';
import {
  createDrawerRootId,
  drawerOwner as DRAWER_CONTEXT,
  requestDrawerOpen,
  type DrawerContextValue,
  type DrawerOpenFocusReason,
} from './shared';

export const asDrawerRoot: AsHook<void> = defineAsHook({
  name: 'as-drawer-root',
  setup(def) {
    def.anatomy.claim(DRAWER_FAMILY, { role: 'root' });
    const props = def.props.define({
      open: { type: 'boolean', optional: true, empty: 'fallback' },
      defaultOpen: { type: 'boolean', default: false, empty: 'fallback' },
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      a11yLabel: { type: 'string', default: '', empty: 'fallback' },
    });
    // 组合方通过 useOpenState 子句柄观察 open，Root 不重复声明该状态。
    const openState = useOpenState({
      exposeOpenMethodKey: 'openDrawer',
      requestOpen(run, next, reason) {
        requestDrawerOpen(run, next, reason, 'programmatic');
      },
    });
    const open = openState.getState?.('open');
    if (!open) throw new Error('[Drawer] Missing useOpenState.open.');
    const initial = def.state.define<DrawerContextValue>('initialContext', {
      initialize: (read) => ({
        rootId: createDrawerRootId(),
        open: open.get(),
        contentAdmitted: false,
        openFocusReason: null,
        returnFocusReason: null,
        controlled: read.get(props.open).kind === 'present',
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
    def.observe(
      [props.open, props.disabled, props.a11yLabel],
      def.action('syncOwner', (run) => {
        const owned = run.get(props.open);
        run.context.update(DRAWER_CONTEXT, (current) => ({
          ...current,
          open: owned.kind === 'present' ? owned.value : open.get(),
          controlled: owned.kind === 'present',
          disabled: run.get(props.disabled),
          a11yLabel: run.get(props.a11yLabel),
        }));
      })
    );
    const publishChange = defineOpenChange(def);
    def.expose.action(
      'requestFromCommand',
      def.action<[boolean, string, DrawerOpenFocusReason, string?], void>(
        'requestFromCommand',
        (run, next, reason, source, owner) => {
          const current = run.context.read(DRAWER_CONTEXT);
          if (owner === undefined ? current.disabled : current.rootId !== owner) return;
          publishChange(run, { open: next, reason, focusReason: source }, () => {
            // useOpenState.toggle 从子句柄读取当前值。Context 订阅者重入前先同步它。
            if (!current.controlled) open.set(next, reason);
            const latest = run.context.read(DRAWER_CONTEXT);
            if (latest.requestVersion !== current.requestVersion) return;
            run.context.update(DRAWER_CONTEXT, {
              ...latest,
              open: latest.controlled ? latest.open : next,
              openFocusReason: next ? source : null,
              returnFocusReason: next ? null : source,
              requestedOpen: next,
              requestReason: reason,
              requestFocusReason: source,
              requestVersion: current.requestVersion + 1,
            });
          });
        }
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
