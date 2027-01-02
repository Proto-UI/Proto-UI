import {
  asAccessible,
  asFocusable,
  asTrigger,
  list,
  tw,
  type AnatomyFamily,
  type ActionContext,
  type createContextKey,
  type StateHandle,
  type ContextKey,
  type Definition,
  type Focusable,
} from '@proto.ui/core/authoring';

export type SearchCompletionMode = 'list' | 'inline' | 'both' | 'none';
export type SearchCompletionTarget = 'input' | 'token';

export interface SearchTriggerProps {
  disabled?: boolean;
}

export type SearchContext = {
  id: string;
  value: string;
  values: readonly string[];
  multiple: boolean;
  query: string;
  displayQuery: string;
  activeToken: string;
  open: boolean;
  disabled: boolean;
  readOnly: boolean;
  active: string;
  activeValue: string;
  visible: readonly string[];
  visibleGroups: readonly string[];
  label: string;
  completionMode: SearchCompletionMode;
  completionTarget: SearchCompletionTarget;
};
export type SearchChipContext = {
  value: string;
  disabled: boolean;
};

export const SEARCH_SPEC = {
  roles: {
    root: {
      actions: { __refresh: [], openPopup: [], close: [], removeValue: ['string', 'string'] },
    },
    input: { focusSelf: true },
    trigger: {},
    content: {},
    group: {},
    label: {},
    separator: {},
    item: {},
    empty: {},
    chips: {},
    chip: {},
    chipRemove: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    input: { min: 1, max: 1 },
    trigger: { min: 0, max: 1 },
    content: { min: 1, max: 1 },
    empty: { min: 0, max: 1 },
    chips: { min: 0, max: 1 },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'input' },
    { kind: 'contains', parent: 'root', child: 'trigger' },
    { kind: 'contains', parent: 'root', child: 'content' },
    { kind: 'contains', parent: 'root', child: 'chips' },
    { kind: 'contains', parent: 'chips', child: 'chip' },
    { kind: 'contains', parent: 'chip', child: 'chipRemove' },
    { kind: 'contains', parent: 'content', child: 'group' },
    { kind: 'contains', parent: 'group', child: 'label' },
    { kind: 'contains', parent: 'content', child: 'separator' },
    { kind: 'contains', parent: 'content', child: 'item' },
    { kind: 'contains', parent: 'content', child: 'empty' },
  ],
} as const;

export const SEARCH_GROUP_SCOPE_SPEC = {
  roles: {
    root: {},
    label: {},
    item: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    label: { min: 0, max: 1 },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'label' },
    { kind: 'contains', parent: 'root', child: 'item' },
  ],
} as const;

export type SearchFamily = AnatomyFamily<typeof SEARCH_SPEC.roles>;
export type SearchGroupScopeFamily = AnatomyFamily<typeof SEARCH_GROUP_SCOPE_SPEC.roles>;

export type SearchItem = {
  id: string;
  value: string;
  text: string;
  completion: string;
  keywords: string;
  disabled: boolean;
};

export type SearchFamilyMode = 'autocomplete' | 'combobox' | 'command';

export type SearchFamilyEnv = Readonly<{
  slug: string;
  mode: SearchFamilyMode;
  inline: boolean;
  isAutocomplete: boolean;
  isCombobox: boolean;
  isCommand: boolean;
  family: SearchFamily;
  groupScopeFamily: SearchGroupScopeFamily;
  context: ReturnType<typeof createContextKey<SearchContext>>;
  chipContext: ReturnType<typeof createContextKey<SearchChipContext>>;
  nextSequence: () => number;
  invoke: (run: ActionContext, method: string, ...args: unknown[]) => unknown;
  itemsOf: (run: ActionContext) => SearchItem[];
  inputFocus: (run: ActionContext) => void;
}>;

export function setupGroup(
  def: Definition,
  family: SearchFamily,
  groupScopeFamily: SearchGroupScopeFamily,
  key: ContextKey<SearchContext>
) {
  def.anatomy.claim(family, { role: 'group' });
  def.anatomy.claim(groupScopeFamily, { role: 'root' });
  const context = def.context.consume(key);
  const visible = def.state.define<boolean>('visible', { initialize: () => false });
  const hidden = def.derive<boolean>('hidden', (read) => !read.get(visible));
  const sync = def.action('syncVisibility', (run) => {
    const id = run.anatomy.order.idOfSelf(family);
    run.set(visible, id !== '' && list.contains(run.get(context).visibleGroups, id));
  });
  const refresh = def.action('refreshGroups', (run) => {
    const roots = run.anatomy.order.partsOf(family, 'root');
    if (roots.length > 0) roots.at(0).call('__refresh');
  });
  def.observe(context, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onCreated(refresh);
  def.anatomy.subscribeParts(groupScopeFamily, 'item', refresh);
  const accessible = asAccessible();
  accessible.role('group');
  accessible.relation('labelledBy', {
    target: { kind: 'part', family: groupScopeFamily, role: 'label', key: 'label' },
  });
  accessible.tree({ hidden });
  def.expose.state('visible', visible);
  def.rule({ when: (read) => read.get(hidden), style: tw('hidden') });
  return { visible };
}

export function projectGroup(_captured: unknown, result: { visible: StateHandle<boolean> }) {
  return { ...result, render: (renderer: { slot(): unknown }) => [renderer.slot()] };
}

export function setupLabel(
  def: Definition,
  family: SearchFamily,
  groupScopeFamily: SearchGroupScopeFamily
) {
  def.anatomy.claim(family, { role: 'label' });
  def.anatomy.claim(groupScopeFamily, { role: 'label' });
  asAccessible().part(groupScopeFamily, { key: 'label' });
}

export function setupSeparator(def: Definition, family: SearchFamily) {
  def.anatomy.claim(family, { role: 'separator' });
  asAccessible().tree({ hidden: true });
}

export function setupEmpty(def: Definition, family: SearchFamily, key: ContextKey<SearchContext>) {
  def.anatomy.claim(family, { role: 'empty' });
  const context = def.context.consume(key);
  const visible = def.derive('visible', (read) => list.length(read.get(context).visible) === 0);
  def.expose.state('visible', visible);
  def.rule({ when: (read) => !read.get(visible), style: tw('hidden') });
  return { visible };
}

/** The Root may retire this view synchronously while publishing its event. */
export function setupInputReturn(def: Definition, family: SearchFamily) {
  const pending = def.state.define<boolean>('returnFocus', { initialize: () => false });
  def.lifecycle.onUnmounted(def.action('cancelReturn', (run) => run.set(pending, false)));
  def.observe(
    pending,
    def.action('returnToInput', (run) => {
      if (!run.get(pending)) return;
      run.set(pending, false);
      const inputs = run.anatomy.order.partsOf(family, 'input');
      if (inputs.length > 0) inputs.at(0).focusSelf({ reason: 'programmatic' });
    })
  );
  return pending;
}

export type SearchButtonResult = {
  disabled: StateHandle<boolean>;
  focused: Focusable['focused'];
  focusVisible: Focusable['focusVisible'];
};

export function setupSearchButton(
  def: Definition,
  disabled: StateHandle<boolean>
): SearchButtonResult {
  asTrigger();
  const focus = asFocusable();
  focus.configure({ disabled });
  const accessible = asAccessible();
  accessible.role('button');
  accessible.state('disabled', disabled);
  def.expose.state('disabled', disabled);
  def.expose.state('focused', focus.focused);
  def.expose.state('focusVisible', focus.focusVisible);
  return { disabled, focused: focus.focused, focusVisible: focus.focusVisible };
}

export function setupTrigger(
  def: Definition,
  family: SearchFamily,
  key: ContextKey<SearchContext>
): SearchButtonResult {
  def.anatomy.claim(family, { role: 'trigger' });
  const props = def.props.define({
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const context = def.context.consume(key);
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const sync = def.action('syncDisabled', (run) => {
    const owner = run.get(context);
    run.set(disabled, owner.disabled || owner.readOnly || run.get(props.disabled));
  });
  def.observe([context, props.disabled], sync);
  def.lifecycle.onCreated(sync);
  const button = setupSearchButton(def, disabled);
  const accessible = asAccessible();
  accessible.nameFromContent();
  accessible.state(
    'expanded',
    def.derive('expanded', (read) => read.get(context).open)
  );
  const pending = setupInputReturn(def, family);
  def.event.onGlobal(
    'key.down',
    def.action('space', () => {}),
    {
      preventDefault: (read, event) =>
        event.key === ' ' && read.get(button.focused) && !read.get(disabled),
    }
  );
  def.event.on(
    'press.commit',
    def.action('togglePopup', (run) => {
      if (run.get(disabled)) return;
      const roots = run.anatomy.order.partsOf(family, 'root');
      if (roots.length === 0) return;
      if (run.get(context).open) roots.at(0).call('close');
      else roots.at(0).call('openPopup');
      run.set(pending, true);
    })
  );
  return button;
}

export function setupChips(def: Definition, family: SearchFamily, key: ContextKey<SearchContext>) {
  def.anatomy.claim(family, { role: 'chips' });
  const props = def.props.define({
    a11yLabel: { type: 'string', default: '', empty: 'fallback' },
  });
  const context = def.context.consume(key);
  const count = def.derive('count', (read) => list.length(read.get(context).values));
  const label = def.derive('label', (read) => {
    const own = read.get(props.a11yLabel);
    return own === '' ? read.get(context).label : own;
  });
  const accessible = asAccessible();
  accessible.role('list');
  accessible.name(label);
  def.expose.state('count', count);
  return { count };
}

export function setupChipRemove(
  def: Definition,
  family: SearchFamily,
  key: ContextKey<SearchContext>,
  chipKey: ContextKey<SearchChipContext>
) {
  def.anatomy.claim(family, { role: 'chipRemove' });
  const props = def.props.define({
    a11yLabel: { type: 'string', default: '', empty: 'fallback' },
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const context = def.context.consume(key);
  const chip = def.context.consumeOptional(chipKey);
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const sync = def.action('syncDisabled', (run) => {
    const owner = run.get(context);
    const item = run.get(chip);
    run.set(
      disabled,
      owner.disabled ||
        owner.readOnly ||
        (item.kind === 'some' && item.value.disabled) ||
        run.get(props.disabled)
    );
  });
  def.observe([context, chip, props.disabled], sync);
  def.lifecycle.onCreated(sync);
  const button = setupSearchButton(def, disabled);
  asAccessible().name(props.a11yLabel);
  const pending = setupInputReturn(def, family);
  def.event.on(
    'press.commit',
    def.action('removeChip', (run) => {
      const item = run.get(chip);
      if (run.get(disabled) || item.kind === 'none' || item.value.value === '') return;
      if (!list.contains(run.get(context).values, item.value.value)) return;
      const roots = run.anatomy.order.partsOf(family, 'root');
      if (roots.length === 0) return;
      roots.at(0).call('removeValue', item.value.value, 'chip-remove');
      run.set(pending, true);
    })
  );
  return button;
}
