import {
  rootBehaviorIds,
  stmtExprs,
  walkExpr,
  walkStmts,
  type Expr,
  type InputBinding,
} from '@proto.ui/compiler/ir';
import type { MultiPartInput } from '@proto.ui/compiler/browser';
import {
  createCheckedStyleEditor,
  resolveCheckedStyleField,
  type CheckedStyleField,
  type CheckedStylePreviewLease,
  type CheckedStylePublication,
} from './checked-style-editor.ts';

// A generated preview-only input, not a new authoring API or a renderer CSS override.
const inputName = 'puiCheckedStyleToken';
const inputId = 'prop:puiCheckedStyleToken';

function resolveRootStyleSlot(inputs: readonly MultiPartInput[], field: CheckedStyleField) {
  const resolved = resolveCheckedStyleField(inputs, field);
  const { part, behavior, rule, choices } = resolved;
  const { component } = part;
  if (component.view.kind !== 'element' || rule.kind !== 'style-rule' || rule.meta?.target)
    throw new Error('A checked style slot requires an element-rooted style rule.');
  if (choices.size < 2) throw new Error('A checked style slot requires two or more choices.');
  if (rootBehaviorIds(component).filter((id) => id === behavior.binding.id).length !== 1)
    throw new Error('A checked style slot cannot replace a shared behavior.');
  for (const other of component.behaviors) {
    if (other.dependencies.includes(behavior.binding.id))
      throw new Error('A checked style slot cannot replace a shared behavior.');
    walkStmts(other.body, (statement) => {
      if (statement.kind === 'call' && statement.fn === behavior.binding.id)
        throw new Error('A checked style slot cannot replace a shared behavior.');
      for (const expression of stmtExprs(statement))
        walkExpr(expression, (node) => {
          if (
            (node.kind === 'call' && node.fn === behavior.binding.id) ||
            (node.kind === 'derived' && node.id === behavior.binding.id)
          )
            throw new Error('A checked style slot cannot replace a shared behavior.');
        });
    });
  }
  if (
    component.props.some((prop) => prop.id === inputId || prop.name === inputName) ||
    component.signals.some((signal) => signal.id === inputId || signal.name === inputName) ||
    component.actions.some((action) => action.name === inputName) ||
    component.projections.some((projection) => projection.name === inputName) ||
    component.fields.some((field) => field.binding.id === inputId) ||
    component.behaviors.some((fn) => fn.binding.id === inputId)
  )
    throw new Error('The generated checked style input conflicts with an existing binding.');
  return resolved;
}

/** Build-time only: make one static style rule read a finite, ordinary enum input.
 * The original rule condition, target, order, and all other behavior stay intact.
 * The standard compiler subsequently validates and emits this checked batch. */
export function prepareCheckedStyleSlot(
  inputs: readonly MultiPartInput[],
  field: CheckedStyleField
): readonly MultiPartInput[] {
  const { baseline, part, behavior, statement, tokens, choices } = resolveRootStyleSlot(
    inputs,
    field
  );
  const style = (choice: string): Expr => ({
    kind: 'lit',
    value: {
      kind: 'tokens',
      values: tokens.map((token) => (token === field.original ? choice : token)),
    },
  });
  let value = style(field.original);
  for (const choice of [...choices].filter((choice) => choice !== field.original).reverse()) {
    value = {
      kind: 'cond',
      test: {
        kind: 'bin',
        op: 'eq',
        operandType: 'text',
        left: { kind: 'prop', id: inputId },
        right: { kind: 'lit', value: { kind: 'text', value: choice } },
      },
      then: style(choice),
      else: value,
    };
  }
  const input: InputBinding = {
    id: inputId,
    name: inputName,
    type: 'text',
    source: behavior.binding.source,
    default: { kind: 'text', value: field.original },
    options: [...choices],
  };
  return baseline.map((item) =>
    item === part
      ? {
          ...item,
          component: {
            ...item.component,
            props: [...item.component.props, input],
            behaviors: item.component.behaviors.map((fn) =>
              fn === behavior
                ? { ...fn, dependencies: [inputId], body: [{ ...statement, value }] }
                : fn
            ),
          },
        }
      : item
  );
}

/** The trusted host supplies only its own data sink for the build-time generated
 * slot. Compile the original literal edit before any visible publication; accept
 * only the matching editor's current immutable receipt, never its generated text. */
export function createCheckedStyleSlotPreview(
  inputs: readonly MultiPartInput[],
  field: CheckedStyleField,
  setProps: (props: Readonly<Record<typeof inputName, string>>) => void
) {
  resolveRootStyleSlot(inputs, field);
  const editor = createCheckedStyleEditor(inputs, 'web-components', field);
  let ready: CheckedStylePublication | undefined;
  let intent = 0;
  const apply = async (value: unknown) => {
    const request = ++intent;
    ready = undefined;
    const result = await editor.apply(value);
    if (request !== intent) return { kind: 'superseded' } as const;
    if (result.kind === 'ready' && editor.lastGood() === result.publication)
      ready = result.publication;
    return result;
  };
  const { original } = field;
  return {
    apply,
    reset: () => apply(original),
    lastGood: editor.lastGood,
    preparePreview(publication: unknown) {
      // A failed intent preserves the mounted view, not permission to issue
      // a new receipt for its earlier result. Reset issues a new checked intent.
      return ready && publication === ready ? editor.preparePreview(publication) : undefined;
    },
    publish(lease: CheckedStylePreviewLease): boolean {
      if (!ready || !editor.canPublishPreview(lease) || lease.publication !== ready) return false;
      setProps({ [inputName]: ready.value });
      return true;
    },
    dispose() {
      ++intent;
      ready = undefined;
      editor.dispose();
    },
  };
}
