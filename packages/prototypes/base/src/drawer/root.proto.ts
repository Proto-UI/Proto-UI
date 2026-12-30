import {
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
} from '@proto.ui/core/authoring';
import { defineOpenChange } from '../dialog/open-change';
import { useOpenState } from '../tools/use-open-state';
import { useDrawerAdmission } from './admission';
import { DRAWER_FAMILY } from './authoring';
import {
  createDrawerRootId,
  drawerOwner as DRAWER_CONTEXT,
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
    const { open } = useOpenState({
      exposeOpenMethodKey: 'openDrawer',
      requestOpen(run, next, reason) {
        request(run, next, reason, 'programmatic');
      },
    });
    const initial = def.state.define<DrawerContextValue>('initialContext', {
      initialize: (read) => ({
        rootId: createDrawerRootId(),
        open: read.get(open),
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
        // 同步订阅者可以直接重入 toggle，因此先更新它所读取的子状态。
        if (!current.controlled) run.set(open, next);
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
    };
    def.expose.action(
      'requestFromCommand',
      def.action<[boolean, string, DrawerOpenFocusReason, string?], void>(
        'requestFromCommand',
        request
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
