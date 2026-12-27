import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import {
  COLLAPSIBLE_CONTEXT,
  COLLAPSIBLE_FAMILY,
  rejectDuplicateCollapsibleContent,
  rejectDuplicateCollapsibleTrigger,
} from './shared';
import type { CollapsibleOpenReason } from './shared';
import type { CollapsibleRootHookResult } from './types';

export const asCollapsibleRoot: AsHook<CollapsibleRootHookResult> =
  defineAsHook<CollapsibleRootHookResult>({
    name: 'as-collapsible-root',
    setup(def) {
      def.anatomy.claim(COLLAPSIBLE_FAMILY, { role: 'root' });
      const props = def.props.define({
        open: { type: 'boolean', optional: true },
        defaultOpen: { type: 'boolean', default: false },
        disabled: { type: 'boolean', default: false },
      });
      const open = def.state.define<boolean>('open', {
        initialize: (read) => {
          const controlled = read.get(props.open);
          return controlled.kind === 'present' ? controlled.value : read.get(props.defaultOpen);
        },
      });
      const disabled = def.state.define<boolean>('disabled', {
        initialize: (read) => read.get(props.disabled),
      });
      const openChange = def.expose.event<{ open: boolean; reason: CollapsibleOpenReason }>(
        'openChange'
      );
      def.context.provide(COLLAPSIBLE_CONTEXT, (read) => ({
        open: read.get(open),
        controlled: read.get(props.open).kind === 'present',
        disabled: read.get(disabled),
      }));
      const rejectDuplicateTrigger = def.action('rejectDuplicateTrigger', (run) => {
        rejectDuplicateCollapsibleTrigger(run);
      });
      const rejectDuplicateContent = def.action('rejectDuplicateContent', (run) => {
        rejectDuplicateCollapsibleContent(run);
      });
      const syncProps = def.action('syncProps', (run) => {
        rejectDuplicateCollapsibleTrigger(run);
        rejectDuplicateCollapsibleContent(run);
        const controlled = run.get(props.open);
        if (controlled.kind === 'present') run.set(open, controlled.value);
        run.set(disabled, run.get(props.disabled));
      });
      const requestOpen = def.action<[boolean, string], void>(
        'requestOpen',
        (run, next, rawReason) => {
          if (run.get(disabled) || next === run.get(open)) return;
          const reason: CollapsibleOpenReason =
            rawReason === 'pointer' || rawReason === 'keyboard' ? rawReason : 'programmatic';
          if (run.get(props.open).kind === 'omitted') run.set(open, next);
          run.emit(openChange, { open: next, reason });
        }
      );
      const openCollapsible = def.action('openCollapsible', (run) => {
        if (run.get(disabled) || run.get(open)) return;
        if (run.get(props.open).kind === 'omitted') run.set(open, true);
        const reason: CollapsibleOpenReason = 'programmatic';
        run.emit(openChange, { open: true, reason });
      });
      const close = def.action('close', (run) => {
        if (run.get(disabled) || !run.get(open)) return;
        if (run.get(props.open).kind === 'omitted') run.set(open, false);
        const reason: CollapsibleOpenReason = 'programmatic';
        run.emit(openChange, { open: false, reason });
      });
      const toggle = def.action('toggle', (run) => {
        if (run.get(disabled)) return;
        const next = !run.get(open);
        if (run.get(props.open).kind === 'omitted') run.set(open, next);
        const reason: CollapsibleOpenReason = 'programmatic';
        run.emit(openChange, { open: next, reason });
      });
      def.observe([props.open, props.disabled], syncProps);
      def.lifecycle.onCreated(syncProps);
      def.anatomy.subscribeParts(COLLAPSIBLE_FAMILY, 'trigger', rejectDuplicateTrigger);
      def.anatomy.subscribeParts(COLLAPSIBLE_FAMILY, 'content', rejectDuplicateContent);
      const accessible = asAccessible();
      accessible.role('group');
      def.expose.state('open', open);
      def.expose.state('disabled', disabled);
      def.expose.action('openCollapsible', openCollapsible);
      def.expose.action('close', close);
      def.expose.action('toggle', toggle);
      def.expose.action('requestOpen', requestOpen);
      return { open, openCollapsible, close, toggle, openChange };
    },
  });

const collapsibleRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-collapsible-root',
  setup() {
    asCollapsibleRoot();
    return (r) => r.slot();
  },
});

export default collapsibleRoot;
