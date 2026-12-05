import type { ChildView, ComponentBody, ElementView, SourceSpan } from './component-ir.ts';

export interface ViewBinding {
  readonly role:
    | 'text'
    | 'style'
    | 'disabled'
    | 'activate'
    | 'child-key'
    | 'child-prop'
    | 'trait'
    | 'rule';
  readonly fn: string;
  readonly source: SourceSpan;
}

/** Called only after the receiver has validated the tree. The generated
 * application does not retain the tree or this compile-time traversal. */
export function viewBindings(view: ElementView): ViewBinding[] {
  const bindings: ViewBinding[] = [];
  function visit(element: ElementView): void {
    for (const role of ['style', 'disabled', 'activate'] as const) {
      const fn = element[role];
      if (fn !== undefined) bindings.push({ role, fn, source: element.source });
    }
    for (const child of element.children) {
      if (child.kind === 'text') {
        bindings.push({ role: 'text', fn: child.value, source: child.source });
      } else if (child.kind === 'child') {
        bindings.push({ role: 'child-key', fn: child.key, source: child.source });
        for (const prop of child.props)
          bindings.push({ role: 'child-prop', fn: prop.fn, source: prop.source });
      } else {
        visit(child);
      }
    }
  }
  visit(view);
  return bindings;
}

export function childSites(view: ElementView): ChildView[] {
  return view.children.flatMap((child): ChildView[] =>
    child.kind === 'child' ? [child] : child.kind === 'element' ? childSites(child) : []
  );
}

export function componentViewBindings(body: ComponentBody): ViewBinding[] {
  const bindings = viewBindings(body.view);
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
  return bindings;
}
