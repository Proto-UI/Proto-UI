import {
  asAccessible,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import {
  containsString,
  normalizeValues,
  TOGGLE_GROUP_CONTEXT,
  TOGGLE_GROUP_FAMILY,
  type ToggleGroupContext,
  type ToggleGroupOrientation,
} from './shared';
import type { ToggleGroupRootHookResult } from './types';

const ROOT_ORIENTATIONS = ['horizontal', 'vertical'] as const;

function syncReconciledParts(
  run: ActionContext,
  count: StateHandle<number>,
  current: StateHandle<string>,
  currentExplicit: StateHandle<boolean>,
  selected: readonly string[]
) {
  const parts = run.anatomy.order.partsOf(TOGGLE_GROUP_FAMILY, 'item');
  const enabled = parts.where('disabled', false);
  run.set(count, parts.length);
  const activeId = run.get(current);
  const activeEnabled = activeId !== '' && enabled.indexOfId(activeId) >= 0;
  if (run.get(currentExplicit)) {
    if (activeEnabled) return;
    run.set(currentExplicit, false);
  }
  let preferred = enabled.length > 0 ? enabled.at(0).id() : '';
  for (let index = 0; index < enabled.length; index++) {
    const candidate = enabled.at(index);
    if (containsString(selected, candidate.get('value'))) {
      preferred = candidate.id();
      break;
    }
  }
  run.set(current, preferred);
}

export const asToggleGroupRoot: AsHook<ToggleGroupRootHookResult> =
  defineAsHook<ToggleGroupRootHookResult>({
    name: 'as-toggle-group-root',
    setup(def) {
      def.anatomy.claim(TOGGLE_GROUP_FAMILY, { role: 'root' });
      const props = def.props.define({
        value: { type: 'string-list', optional: true },
        defaultValue: { type: 'string-list', default: [], empty: 'fallback' },
        multiple: { type: 'boolean', default: false, empty: 'fallback' },
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
        readOnly: { type: 'boolean', default: false, empty: 'fallback' },
        orientation: {
          type: 'enum',
          options: ROOT_ORIENTATIONS,
          optional: true,
          controlMode: 'dynamic',
          empty: 'fallback',
        },
        loop: { type: 'boolean', default: true, empty: 'fallback' },
        a11yLabel: { type: 'string', default: '', empty: 'fallback' },
      });

      const value = def.state.define<string[]>('value', {
        initialize: (read) => {
          const controlled = read.get(props.value);
          const multiple = read.get(props.multiple);
          return normalizeValues(
            controlled.kind === 'present' ? controlled.value : read.get(props.defaultValue),
            multiple
          );
        },
      });
      const disabled = def.state.define<boolean>('disabled', {
        initialize: (read) => read.get(props.disabled),
      });
      const orientation = def.state.define<ToggleGroupOrientation>('orientation', {
        initialize: (read) => {
          const provided = read.get(props.orientation);
          return provided.kind === 'present' ? provided.value : 'horizontal';
        },
      });
      const label = def.state.define<string>('label', {
        initialize: (read) => read.get(props.a11yLabel),
      });
      const current = def.state.define<string>('current', { initialize: () => '' });
      const currentExplicit = def.state.define<boolean>('currentExplicit', {
        initialize: () => false,
      });
      const count = def.state.define<number>('count', { initialize: () => 0 });

      const roving = def.view.focusRoving({
        navigation: 'arrow',
        orientation,
        loop: props.loop,
        entry: 'first',
      });

      def.context.provide(TOGGLE_GROUP_CONTEXT, (read): ToggleGroupContext => {
        const currentId = read.get(current);
        return {
          value: [...read.get(value)],
          disabled: read.get(disabled),
          readOnly: read.get(props.readOnly),
          current: currentId === '' ? { kind: 'none' } : { kind: 'some', value: currentId },
        };
      });

      const reconcileSelection = def.action('reconcileSelection', (run) => {
        syncReconciledParts(run, count, current, currentExplicit, run.get(value));
      });

      const setCurrent = def.action<[string], void>('setCurrent', (run, requested) => {
        const enabled = run.anatomy.order
          .partsOf(TOGGLE_GROUP_FAMILY, 'item')
          .where('disabled', false);
        if (requested !== '' && enabled.indexOfId(requested) >= 0) {
          run.set(current, requested);
          run.set(currentExplicit, true);
          return;
        }
        if (requested !== '') run.set(currentExplicit, false);
        syncReconciledParts(run, count, current, currentExplicit, run.get(value));
      });

      const valueChange = def.expose.event<{ value: readonly string[] }>('valueChange');
      const requestToggle = def.action<[string], boolean>('requestToggle', (run, itemValue) => {
        if (run.get(props.disabled) || run.get(props.readOnly)) return false;
        if (itemValue === '') return false;
        const matches = run.anatomy.order
          .partsOf(TOGGLE_GROUP_FAMILY, 'item')
          .where('value', itemValue);
        if (matches.length !== 1 || matches.at(0).get('disabled')) return false;
        const previous = [...run.get(value)];
        let next: string[] = [];
        if (containsString(previous, itemValue)) {
          for (let index = 0; index < previous.length; index++) {
            const entry = previous[index];
            if (entry !== itemValue) next = [...next, entry];
          }
        } else if (run.get(props.multiple)) {
          next = [...previous, itemValue];
        } else {
          next = [itemValue];
        }
        if (run.get(props.value).kind === 'omitted') run.set(value, next);
        run.set(current, matches.at(0).id());
        run.set(currentExplicit, true);
        run.emit(valueChange, { value: next });
        return true;
      });

      const syncValue = def.action('syncValue', (run) => {
        const controlled = run.get(props.value);
        const multiple = run.get(props.multiple);
        if (controlled.kind === 'present') {
          run.set(value, normalizeValues(controlled.value, multiple));
        } else {
          run.set(value, normalizeValues(run.get(value), multiple));
        }
        syncReconciledParts(run, count, current, currentExplicit, run.get(value));
      });

      const syncProps = def.action('syncProps', (run) => {
        const nextOrientation = run.get(props.orientation);
        run.set(disabled, run.get(props.disabled));
        run.set(
          orientation,
          nextOrientation.kind === 'present' ? nextOrientation.value : 'horizontal'
        );
        run.set(label, run.get(props.a11yLabel));
      });

      const getValue = def.action('getValue', (run) => [...run.get(value)]);
      const focusFirst = def.action('focusFirst', () => roving.focusFirst());
      const focusLast = def.action('focusLast', () => roving.focusLast());

      def.observe([props.value, props.multiple], syncValue);
      def.observe([props.disabled, props.orientation, props.a11yLabel], syncProps);
      def.anatomy.subscribeParts(TOGGLE_GROUP_FAMILY, 'item', reconcileSelection);
      def.lifecycle.onCreated(reconcileSelection);
      def.lifecycle.onCreated(syncValue);

      const accessible = asAccessible();
      accessible.role('group');
      accessible.name(label);
      accessible.state('disabled', disabled);
      accessible.state('orientation', orientation);

      def.expose.state('value', value);
      def.expose.state('disabled', disabled);
      def.expose.state('count', count);
      def.expose.action('getValue', getValue);
      def.expose.action('requestToggle', requestToggle);
      def.expose.action('setCurrent', setCurrent);
      def.expose.action('reconcileSelection', reconcileSelection);
      def.expose.action('focusFirst', focusFirst);
      def.expose.action('focusLast', focusLast);

      return { value, disabled, orientation, count, setCurrent, requestToggle };
    },
  });

const toggleGroupRoot = definePrototype({
  name: 'base-toggle-group-root',
  setup() {
    asToggleGroupRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toggleGroupRoot;
