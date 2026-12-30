import type { ProjectionFamilyId } from './projection-families';

type Part = CustomElementConstructor;
type Host = HTMLElement & { setProps(props: Record<string, unknown>): void };

/** The Toggle Group of each library, as compiled. A page loads only its own. */
const parts: Record<ProjectionFamilyId, () => Promise<{ root: Part; item: Part; mark?: Part }>> = {
  shadcn: async () => {
    const [root, item] = await Promise.all([
      import('virtual:proto-ui/wc/shadcn-toggle-group-root'),
      import('virtual:proto-ui/wc/shadcn-toggle-group-item'),
    ]);
    return { root: root.ShadcnToggleGroupRoot, item: item.ShadcnToggleGroupItem };
  },
  brutalist: async () => {
    const [root, item] = await Promise.all([
      import('virtual:proto-ui/wc/brutalist-toggle-group-root'),
      import('virtual:proto-ui/wc/brutalist-toggle-group-item'),
    ]);
    return { root: root.BrutalistToggleGroupRoot, item: item.BrutalistToggleGroupItem };
  },
  duostrap: async () => {
    const [root, item] = await Promise.all([
      import('virtual:proto-ui/wc/duostrap-toggle-group-root'),
      import('virtual:proto-ui/wc/duostrap-toggle-group-item'),
    ]);
    return { root: root.DuostrapToggleGroupRoot, item: item.DuostrapToggleGroupItem };
  },
  'liquid-glass': async () => {
    const [root, item, mark] = await Promise.all([
      import('virtual:proto-ui/wc/liquid-glass-toggle-group-root'),
      import('virtual:proto-ui/wc/liquid-glass-toggle-group-item'),
      import('virtual:proto-ui/wc/liquid-glass-toggle-group-indicator'),
    ]);
    return {
      root: root.LiquidGlassToggleGroupRoot,
      item: item.LiquidGlassToggleGroupItem,
      mark: mark.LiquidGlassToggleGroupIndicator,
    };
  },
};

const look: Record<ProjectionFamilyId, Record<string, unknown>> = {
  shadcn: { styleProfile: 'rhea', variant: 'outline', size: 'sm', spacing: 0 },
  brutalist: { variant: 'outline', size: 'sm', spacing: 0 },
  duostrap: { size: 'small' },
  'liquid-glass': { material: 'opaque' },
};

export type Segments<T extends string> = {
  element: HTMLElement;
  value: T;
  disabled: boolean;
  dispose(): void;
};

/** One choice of a few, drawn by the library of the page. */
export async function createSegments<T extends string>(options: {
  document: Document;
  family: ProjectionFamilyId;
  label: string;
  /** Names the control for tests and styles. */
  name: string;
  choices: readonly (readonly [value: T, label: string])[];
  value: T;
  onChoose(value: T): void;
}): Promise<Segments<T>> {
  const { document: doc, family, name, choices, onChoose } = options;
  const registry = doc.defaultView!.customElements;
  const constructors = await parts[family]();
  const create = (part: keyof typeof constructors) => {
    const tag = `pui-preview-${family}-segments-${part}`;
    // The demo may use the same constructor under its own tag.
    if (!registry.get(tag)) registry.define(tag, class extends (constructors[part]!) {});
    return doc.createElement(tag) as Host;
  };
  const root = create('root');
  root.dataset.previewSegments = name;
  let { value } = options;
  let disabled = false;
  const update = () =>
    root.setProps({ ...look[family], a11yLabel: options.label, value: [value], disabled });
  update();
  if (constructors.mark) root.append(create('mark'));
  for (const [choice, label] of choices) {
    const item = create('item');
    item.setProps({ value: choice });
    item.dataset.value = choice;
    item.textContent = label;
    root.append(item);
  }
  const choose = (event: Event) => {
    if (event.target !== root) return;
    const next = (event as CustomEvent<{ value?: readonly T[] }>).detail?.value?.[0];
    // One choice always stays.
    if (next === undefined || next === value) return;
    onChoose(next);
  };
  root.addEventListener('valueChange', choose);
  return {
    element: root,
    get value() {
      return value;
    },
    set value(next) {
      if (next === value) return;
      value = next;
      update();
    },
    get disabled() {
      return disabled;
    },
    set disabled(next) {
      if (next === disabled) return;
      disabled = next;
      update();
    },
    dispose() {
      root.removeEventListener('valueChange', choose);
      root.remove();
    },
  };
}
