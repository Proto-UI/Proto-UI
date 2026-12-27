import {
  asAccessible,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  type AsHook,
  type EventHandle,
  type Focusable,
  type KeyFacts,
  type PressCommitFacts,
  type StateHandle,
} from '@proto.ui/core/authoring';
import type { SelectableRowProps } from './types';

export interface SelectableRowHookResult {
  readonly selected: StateHandle<boolean>;
  readonly disabled: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly focusSelf: Focusable['focusSelf'];
  readonly selectionChange: EventHandle<{ value: string }>;
  readonly activate: EventHandle<{ value: string }>;
}

/**
 * A controlled selectable row, not a grid owner. The consumer supplies accepted
 * selection and performs activation effects; it never receives host identities.
 * Double activation is an explicit Web extension, not a portable timer heuristic.
 */
export const asSelectableRow: AsHook<SelectableRowHookResult> =
  defineAsHook<SelectableRowHookResult>({
    name: 'as-selectable-row',
    setup(def) {
      const props = def.props.define({
        itemKey: { type: 'string', empty: 'fallback', default: '' },
        selected: { type: 'boolean', empty: 'fallback', default: false },
        disabled: { type: 'boolean', empty: 'fallback', default: false },
        activatable: { type: 'boolean', empty: 'fallback', default: false },
      });

      const selected = def.state.define<boolean>('selected', {
        initialize: (read) => read.get(props.selected),
      });
      const disabled = def.state.define<boolean>('disabled', {
        initialize: (read) => read.get(props.disabled),
      });
      const focusDisabled = def.state.define<boolean>('focusDisabled', {
        initialize: (read) => read.get(props.disabled),
      });
      const activatable = def.state.define<boolean>('activatable', {
        initialize: (read) => read.get(props.activatable),
      });

      // Expose policy states before focus participation so blur observers see
      // accepted disabled state and a reentrant disabled rejection cancels focus disabling.
      def.expose.state('selected', selected);
      def.expose.state('disabled', disabled);

      const focus = asFocusable();
      focus.configure({ disabled: focusDisabled });
      asTrigger();

      const accessible = asAccessible();
      accessible.role('row');
      accessible.nameFromContent();
      accessible.state('selected', selected);
      accessible.state('disabled', disabled);

      const selectionChange = def.expose.event<{ value: string }>('selectionChange');
      const activateEvent = def.expose.event<{ value: string }>('activate');
      def.expose.state('focused', focus.focused);
      def.expose.state('focusVisible', focus.focusVisible);
      def.expose.method('focusSelf', focus.focusSelf);

      const accessibleActivate = def.action('activate', () => {});
      accessible.action('activate', accessibleActivate);

      const syncProps = def.action('syncProps', (run) => {
        run.set(disabled, run.get(props.disabled));
        run.set(selected, run.get(props.selected));
        run.set(activatable, run.get(props.activatable));
      });
      const syncFocus = def.action('syncFocus', (run) => {
        run.set(focusDisabled, run.get(props.disabled));
      });
      def.observe([props.selected, props.disabled, props.activatable], syncProps);
      def.observe(disabled, syncFocus);
      def.lifecycle.onCreated(syncProps);

      const onKeyDown = def.action<[KeyFacts], void>('onKeyDown', () => {});
      def.event.on('key.down', onKeyDown, {
        preventDefault: (read, event) =>
          !read.get(disabled) &&
          read.get(focus.focused) &&
          !event.altKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.shiftKey &&
          (event.key === ' ' || (event.key === 'Enter' && read.get(activatable))),
      });

      const onPressCommit = def.action<[PressCommitFacts], void>('onPressCommit', (run, facts) => {
        if (
          run.get(disabled) ||
          (facts.key !== '' && (facts.altKey || facts.ctrlKey || facts.metaKey || facts.shiftKey))
        ) {
          return;
        }
        if (facts.key === 'Enter') {
          if (run.get(activatable)) {
            run.emit(activateEvent, { value: run.get(props.itemKey) });
          }
          return;
        }
        run.emit(selectionChange, { value: run.get(props.itemKey) });
      });
      def.event.on('press.commit', onPressCommit);

      const onDblclick = def.action('onDblclick', (run) => {
        if (!run.get(disabled) && run.get(activatable)) {
          run.emit(activateEvent, { value: run.get(props.itemKey) });
        }
      });
      def.event.on('host:dblclick', onDblclick);

      return {
        selected,
        disabled,
        focused: focus.focused,
        focusVisible: focus.focusVisible,
        focusSelf: focus.focusSelf,
        selectionChange,
        activate: activateEvent,
      };
    },
  });

const selectableRow = definePrototype({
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
  name: 'base-selectable-row',
  setup() {
    asSelectableRow();
    return (render) => render.slot();
  },
});

export default selectableRow;
