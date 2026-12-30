import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { useOpenState } from '../tools';
import { DRAWER_CONTEXT, DRAWER_FAMILY } from './authoring';
import {
  createDrawerRootId,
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
    const openChange = def.expose.event<{
      open: boolean;
      reason: string;
      focusReason: DrawerOpenFocusReason;
    }>('openChange');
    def.expose.action(
      'requestFromCommand',
      def.action<[boolean, string, DrawerOpenFocusReason, string?], void>(
        'requestFromCommand',
        (run, next, reason, source, owner) => {
          const current = run.context.read(DRAWER_CONTEXT);
          if (owner === undefined ? current.disabled : current.rootId !== owner) return;
          if (!current.controlled) open.set(next, reason);
          run.emit(openChange, { open: next, reason, focusReason: source });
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
        }
      )
    );

    // 接纳租约属于逻辑实例。发布失败时只回滚仍归本次调用持有的租约。
    let contentId: string | null = null;
    let generation = 0;
    let dead = false;
    def.expose.action(
      '__admitContent',
      def.action<[string], number>('admitContent', (run, instanceId) => {
        if (dead) throw new Error('[Drawer] Content admission requires a live Root.');
        if (contentId !== null && contentId !== instanceId)
          throw new Error('[Drawer] Only one live Content may be admitted by a Root.');
        if (contentId === instanceId) return generation;
        contentId = instanceId;
        const accepted = ++generation;
        try {
          run.context.update(DRAWER_CONTEXT, (prev) => ({ ...prev, contentAdmitted: true }));
        } catch (error) {
          if (!dead && contentId === instanceId && generation === accepted) {
            contentId = null;
            generation++;
            try {
              run.context.update(DRAWER_CONTEXT, (prev) => ({ ...prev, contentAdmitted: false }));
            } catch (rollbackError) {
              throw new AggregateError(
                [error, rollbackError],
                '[Drawer] Admission publication and rollback failed.'
              );
            }
          }
          throw error;
        }
        if (dead || contentId !== instanceId || generation !== accepted)
          throw new Error('[Drawer] Content admission was interrupted.');
        return accepted;
      })
    );
    def.expose.action(
      '__releaseContent',
      def.action<[string, number], void>('releaseContent', (run, instanceId, lease) => {
        if (dead || contentId !== instanceId || generation !== lease) return;
        contentId = null;
        generation++;
        run.context.update(DRAWER_CONTEXT, (prev) => ({ ...prev, contentAdmitted: false }));
      })
    );
    def.lifecycle.onBeforeDispose(
      def.action('retireContent', () => {
        dead = true;
        contentId = null;
        generation++;
      })
    );
  },
});

export default definePrototype({
  name: 'base-drawer-root',
  setup() {
    asDrawerRoot();
    return (r) => r.slot();
  },
});
