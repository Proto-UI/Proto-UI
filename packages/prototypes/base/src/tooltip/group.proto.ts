import { defineAsHook, definePrototype, delay, type AsHook } from '@proto.ui/core/authoring';
import {
  DEFAULT_TOOLTIP_CLOSE_DELAY,
  DEFAULT_TOOLTIP_OPEN_DELAY,
  DEFAULT_TOOLTIP_SKIP_DELAY,
  TOOLTIP_GROUP_CONTEXT,
  TOOLTIP_GROUP_FAMILY,
} from './authoring';

export {
  DEFAULT_TOOLTIP_CLOSE_DELAY,
  DEFAULT_TOOLTIP_OPEN_DELAY,
  DEFAULT_TOOLTIP_SKIP_DELAY,
} from './authoring';

export const asTooltipGroup: AsHook<void> = defineAsHook<void>({
  name: 'as-tooltip-group',
  setup(def) {
    // P-BASE-TOOLTIP-GROUP-CONTEXT: Group coordinates sibling Roots in its own
    // adjacent family and never claims a role in an individual Tooltip Anatomy.
    def.anatomy.claim(TOOLTIP_GROUP_FAMILY, { role: 'root' });
    const props = def.props.define({
      openDelay: { type: 'number', default: DEFAULT_TOOLTIP_OPEN_DELAY, empty: 'fallback' },
      closeDelay: { type: 'number', default: DEFAULT_TOOLTIP_CLOSE_DELAY, empty: 'fallback' },
      skipDelay: { type: 'number', default: DEFAULT_TOOLTIP_SKIP_DELAY, empty: 'fallback' },
    });

    const openDelay = def.derive<number>('openDelay', (read) => {
      const value = read.get(props.openDelay);
      return value === value && value >= 0 && value !== Infinity
        ? value
        : DEFAULT_TOOLTIP_OPEN_DELAY;
    });
    const closeDelay = def.derive<number>('closeDelay', (read) => {
      const value = read.get(props.closeDelay);
      return value === value && value >= 0 && value !== Infinity
        ? value
        : DEFAULT_TOOLTIP_CLOSE_DELAY;
    });
    const skipDelay = def.derive<number>('skipDelay', (read) => {
      const value = read.get(props.skipDelay);
      return value === value && value >= 0 && value !== Infinity
        ? value
        : DEFAULT_TOOLTIP_SKIP_DELAY;
    });

    const warm = def.state.define<boolean>('warm', { initialize: () => false });
    const activeTooltipId = def.state.define<string>('activeTooltipId', { initialize: () => '' });
    const activePartId = def.state.define<string>('activePartId', { initialize: () => '' });
    const requestTooltipId = def.state.define<string>('requestTooltipId', { initialize: () => '' });
    const requestOpen = def.state.define<boolean>('requestOpen', { initialize: () => false });
    const requestReason = def.state.define<string>('requestReason', { initialize: () => '' });
    const requestVersion = def.state.define<number>('requestVersion', { initialize: () => 0 });

    def.context.provide(TOOLTIP_GROUP_CONTEXT, (read) => ({
      openDelay: read.get(openDelay),
      closeDelay: read.get(closeDelay),
      skipDelay: read.get(skipDelay),
      warm: read.get(warm),
      activeTooltipId: read.get(activeTooltipId),
      requestTooltipId: read.get(requestTooltipId),
      requestOpen: read.get(requestOpen),
      requestReason: read.get(requestReason),
      requestVersion: read.get(requestVersion),
    }));

    const cooldownTask = def.task<[number, number], void>(
      'cooldown',
      { policy: 'latest', lifetime: 'view' },
      async (task, expectedVersion, duration) => {
        const waited = await task.await(delay, duration);
        if (waited.kind !== 'ok') return;
        if (task.get(activeTooltipId) !== '' || task.get(requestVersion) !== expectedVersion)
          return;
        task.set(warm, false);
      }
    );

    const announce = def.action<[string, string, boolean, string], void>(
      '__announce',
      (run, tooltipId, partId, nextOpen, reason) => {
        if (tooltipId === '') return;
        const nextVersion = run.get(requestVersion) + 1;
        run.set(requestTooltipId, tooltipId);
        run.set(requestOpen, nextOpen);
        run.set(requestReason, reason);
        run.set(requestVersion, nextVersion);
        if (nextOpen) {
          run.cancel(cooldownTask);
          run.set(warm, true);
          run.set(activeTooltipId, tooltipId);
          run.set(activePartId, partId);
          return;
        }
        if (run.get(activeTooltipId) === tooltipId) {
          run.set(activeTooltipId, '');
          run.set(activePartId, '');
          run.set(warm, true);
          run.start(cooldownTask, nextVersion, run.get(skipDelay));
        }
      }
    );

    const retire = def.action<[string], void>('__retire', (run, tooltipId) => {
      if (tooltipId === '' || run.get(activeTooltipId) !== tooltipId) return;
      run.cancel(cooldownTask);
      run.set(activeTooltipId, '');
      run.set(activePartId, '');
      run.set(warm, false);
      run.set(requestTooltipId, '');
      run.set(requestOpen, false);
      run.set(requestReason, 'root.retired');
      run.set(requestVersion, run.get(requestVersion) + 1);
    });

    // If the active Tooltip Root unmounts or disposes after detaching from its
    // anatomy domain, Group retires that owner immediately and restores cold delay.
    def.anatomy.subscribeParts(TOOLTIP_GROUP_FAMILY, 'item', (run) => {
      const activePart = run.get(activePartId);
      if (activePart === '' || run.get(activeTooltipId) === '') return;
      const items = run.anatomy.order.partsOf(TOOLTIP_GROUP_FAMILY, 'item');
      if (items.indexOfId(activePart) >= 0) return;
      run.cancel(cooldownTask);
      run.set(activeTooltipId, '');
      run.set(activePartId, '');
      run.set(warm, false);
      run.set(requestTooltipId, '');
      run.set(requestOpen, false);
      run.set(requestReason, 'root.retired');
      run.set(requestVersion, run.get(requestVersion) + 1);
    });

    def.lifecycle.onUnmounted(
      def.action('groupUnmounted', (run) => {
        run.cancel(cooldownTask);
        if (run.get(warm) && run.get(activeTooltipId) === '') {
          run.set(warm, false);
        }
      })
    );

    def.expose.action('__announce', announce);
    def.expose.action('__retire', retire);
  },
});

const tooltipGroup = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-tooltip-group',
  setup() {
    asTooltipGroup();
    return (r) => r.slot();
  },
});

export default tooltipGroup;
