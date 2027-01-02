import type {
  BrowserCompileComponentsResult,
  MultiPartInput,
  ProtoTarget,
} from '@proto.ui/compiler/browser';

/** Generated page metadata selects one static style literal in the same checked batch.
 * A visitor supplies only a choice value, never an IR path, declaration, or compiler options. */
export interface CheckedStyleField {
  readonly componentId: string;
  readonly behaviorId: string;
  readonly original: string;
  readonly choices: readonly string[];
}
export interface CheckedStylePublication {
  readonly value: string;
  readonly output: BrowserCompileComponentsResult;
}
export type CheckedStyleEditResult =
  | { readonly kind: 'ready'; readonly publication: CheckedStylePublication }
  | { readonly kind: 'rejected'; readonly error: unknown }
  | { readonly kind: 'superseded' };

/** The consumer may publish output, inspect diagnostics, or reset. This object does
 * not evaluate authored source or generated text, and it owns no mounted host. */
export function createCheckedStyleEditor(
  inputs: readonly MultiPartInput[],
  target: ProtoTarget,
  field: CheckedStyleField
) {
  // Keep the checked IR and canonical declaration identities from the same batch.
  const baseline = structuredClone(inputs);
  const { componentId, behaviorId, original } = field;
  const choices = new Set(field.choices);
  if (
    !choices.has(original) ||
    choices.size !== field.choices.length ||
    [...choices].some((choice) => !/^[\w-]+$/.test(choice))
  )
    throw new Error('The checked style field requires explicit, simple token choices.');
  const parts = baseline.filter(({ component }) => component.id === componentId);
  if (parts.length !== 1)
    throw new Error('The checked style field must identify exactly one part.');
  const part = parts[0]!;
  const styles = part.component.capabilities.filter(
    (cap) =>
      cap.kind === 'style-rule' &&
      cap.inputs.some((input) => input.name === 'style' && input.fn === behaviorId)
  );
  const behaviors = part.component.behaviors.filter(
    (behavior) => behavior.binding.id === behaviorId
  );
  const behavior = behaviors[0];
  const statement = behavior?.body[0];
  if (
    styles.length !== 1 ||
    behaviors.length !== 1 ||
    !behavior ||
    behavior.binding.type !== 'tokens' ||
    behavior.phase !== 'pure' ||
    behavior.params.length !== 0 ||
    behavior.dependencies.length !== 0 ||
    behavior.body.length !== 1 ||
    statement?.kind !== 'return' ||
    statement.value?.kind !== 'lit' ||
    statement.value.value.kind !== 'tokens'
  )
    throw new Error('The checked style field must name a single static style-rule literal.');
  const tokens = statement.value.value.values;
  if (
    tokens.filter((token) => token === original).length !== 1 ||
    tokens.some((token) => token !== original && choices.has(token))
  )
    throw new Error('The checked style field is inconsistent with its original token list.');

  const replace = (choice: string): readonly MultiPartInput[] =>
    baseline.map((input) =>
      input === part
        ? {
            ...input,
            component: {
              ...input.component,
              behaviors: input.component.behaviors.map((candidate) =>
                candidate === behavior
                  ? {
                      ...candidate,
                      body: [
                        {
                          ...statement,
                          value: {
                            kind: 'lit',
                            value: {
                              kind: 'tokens',
                              values: tokens.map((token) => (token === original ? choice : token)),
                            },
                          },
                        },
                      ],
                    }
                  : candidate
              ),
            },
          }
        : input
    );

  let generation = 0;
  let disposed = false;
  let lastGood: CheckedStylePublication | undefined;
  async function apply(value: unknown): Promise<CheckedStyleEditResult> {
    if (disposed) return { kind: 'superseded' };
    const request = ++generation;
    if (typeof value !== 'string' || !choices.has(value))
      return {
        kind: 'rejected',
        error: new Error('The requested style token is not an allowed choice.'),
      };
    try {
      // The actual checked-IR compiler and target printer load on demand.
      const { compileComponents } = await import('@proto.ui/compiler/browser');
      if (disposed || request !== generation) return { kind: 'superseded' };
      const output = await compileComponents({ inputs: replace(value), target });
      if (disposed || request !== generation) return { kind: 'superseded' };
      const publication = Object.freeze({ value, output });
      lastGood = publication;
      return { kind: 'ready', publication };
    } catch (error) {
      if (disposed || request !== generation) return { kind: 'superseded' };
      return { kind: 'rejected', error };
    }
  }
  return {
    apply,
    lastGood: () => lastGood,
    reset: () => apply(original),
    dispose() {
      disposed = true;
      ++generation;
      lastGood = undefined;
    },
  };
}
