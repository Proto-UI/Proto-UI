import type { ChildView, ComponentBody, RootView, SourceSpan, ViewNode } from './component-ir.ts';

export interface ViewBinding {
  readonly role:
    | 'text'
    | 'style'
    | 'disabled'
    | 'tabIndex'
    | 'activate'
    | 'child-key'
    | 'child-prop'
    | 'trait'
    | 'rule'
    | 'attribute'
    | 'selector';
  readonly fn: string;
  readonly source: SourceSpan;
}

/** Walk validated view structure at compile time, including all finite shape alternatives. */
export function* viewNodes(view: ViewNode): Generator<ViewNode> {
  yield view;
  if (view.kind === 'element' || view.kind === 'svg') {
    for (const child of view.children) yield* viewNodes(child);
  } else if (view.kind === 'geometry-choice') {
    for (const arm of view.cases) for (const child of arm.children) yield* viewNodes(child);
  }
}

export function hasSlot(view: RootView): boolean {
  for (const node of viewNodes(view)) if (node.kind === 'slot') return true;
  return false;
}

export function viewBindings(view: RootView): ViewBinding[] {
  const bindings: ViewBinding[] = [];
  for (const node of viewNodes(view)) {
    const source = node.source;
    switch (node.kind) {
      case 'element':
        for (const role of ['style', 'disabled', 'tabIndex', 'activate'] as const) {
          const fn = node[role];
          if (fn !== undefined) bindings.push({ role, fn, source });
        }
        break;
      case 'text':
        bindings.push({ role: 'text', fn: node.value, source });
        break;
      case 'child':
        bindings.push({ role: 'child-key', fn: node.key, source });
        for (const prop of node.props)
          bindings.push({ role: 'child-prop', fn: prop.fn, source: prop.source });
        break;
      case 'svg':
        for (const attr of node.attributes)
          bindings.push({ role: 'attribute', fn: attr.fn, source: attr.source });
        break;
      case 'geometry-choice':
        bindings.push({ role: 'selector', fn: node.selector, source });
        break;
    }
  }
  return bindings;
}

export function childSites(view: RootView): ChildView[] {
  return [...viewNodes(view)].filter((node): node is ChildView => node.kind === 'child');
}

export function componentViewBindings(body: ComponentBody): ViewBinding[] {
  const bindings = viewBindings(body.view);
  for (const op of body.presentation ?? [])
    for (const input of op.inputs)
      bindings.push({ role: 'attribute', fn: input.fn, source: input.source });
  for (const input of body.nativeControl?.inputs ?? [])
    bindings.push({ role: 'attribute', fn: input.fn, source: input.source });
  const { focus, accessible } = body.traits ?? {};
  if (focus?.disabled) bindings.push({ role: 'trait', fn: focus.disabled, source: focus.source });
  if (accessible)
    for (const fn of [accessible.name, accessible.pressed, accessible.disabled]) {
      if (fn) bindings.push({ role: 'trait', fn, source: accessible.source });
    }
  for (const rule of body.rules ?? [])
    for (const fn of [rule.when, rule.style]) {
      bindings.push({ role: 'rule', fn, source: rule.source });
    }
  for (const rule of body.materialRules ?? []) {
    bindings.push({ role: 'rule', fn: rule.when, source: rule.source });
  }
  return bindings;
}
