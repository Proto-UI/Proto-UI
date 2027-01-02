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
/** Issued by one editor for its last successful publication. A holder must also
 * ask that same editor whether the lease is still current before publishing a view. */
export interface CheckedStylePreviewLease {
  readonly publication: CheckedStylePublication;
  readonly generation: number;
}

/** Compiler outputs are fresh records, arrays, diagnostic errors and primitive text.
 * Freeze their reachable values without invoking accessors, including diagnostic
 * details. A checked publication cannot subsequently become replacement code. */
function freezeCompilerOutput(
  output: BrowserCompileComponentsResult
): BrowserCompileComponentsResult {
  const visited = new WeakSet<object>();
  const freeze = (value: unknown): void => {
    if (typeof value !== 'object' || value === null || visited.has(value)) return;
    visited.add(value);
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
      if ('value' in descriptor) freeze(descriptor.value);
    }
    Object.freeze(value);
  };
  freeze(output);
  return output;
}

export type CheckedStyleEditResult =
  | {
      readonly kind: 'ready';
      readonly publication: CheckedStylePublication;
      readonly reused: boolean;
    }
  | { readonly kind: 'rejected'; readonly error: unknown }
  | { readonly kind: 'superseded' };

export function resolveCheckedStyleField(
  inputs: readonly MultiPartInput[],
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

  return { baseline, part, behavior, statement, tokens, choices, rule: styles[0]! };
}

/** The consumer may publish output, inspect diagnostics, or reset. This object does
 * not evaluate authored source or generated text, and it owns no mounted host. */
export function createCheckedStyleEditor(
  inputs: readonly MultiPartInput[],
  target: ProtoTarget,
  field: CheckedStyleField
) {
  const { original } = field;
  const { baseline, part, behavior, statement, tokens, choices } = resolveCheckedStyleField(
    inputs,
    field
  );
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

  // This editor owns a private cloned baseline and a fixed target. Only successful,
  // frozen results for its explicitly allowed choices may be reused; a different
  // compiler implementation or interrupted/failed intent invalidates the small cache.
  const recent = new Map<string, BrowserCompileComponentsResult>();
  let compiler: typeof import('@proto.ui/compiler/browser').compileComponents | undefined;
  let pending = false;
  let generation = 0;
  let disposed = false;
  let lastGood: CheckedStylePublication | undefined;
  let previewLease: CheckedStylePreviewLease | undefined;
  async function apply(value: unknown): Promise<CheckedStyleEditResult> {
    if (disposed) return { kind: 'superseded' };
    const request = ++generation;
    previewLease = undefined;
    if (pending) recent.clear();
    pending = true;
    try {
      if (typeof value !== 'string' || !choices.has(value))
        throw new Error('The requested style token is not an allowed choice.');
      // Keep the asynchronous intent boundary even on a cache hit.
      const { compileComponents } = await import('@proto.ui/compiler/browser');
      if (disposed || request !== generation) return { kind: 'superseded' };
      if (compiler !== compileComponents) {
        recent.clear();
        compiler = compileComponents;
      }
      let output = recent.get(value);
      const reused = output !== undefined;
      if (!output) {
        const compiled = await compileComponents({ inputs: replace(value), target });
        if (disposed || request !== generation) return { kind: 'superseded' };
        output = freezeCompilerOutput(compiled);
      }
      recent.delete(value);
      recent.set(value, output);
      if (recent.size > 2) recent.delete(recent.keys().next().value!);
      // Even a cache hit needs a new identity-bound publication and preview lease.
      const publication = Object.freeze({ value, output });
      lastGood = publication;
      return { kind: 'ready', publication, reused };
    } catch (error) {
      if (disposed || request !== generation) return { kind: 'superseded' };
      recent.clear();
      return { kind: 'rejected', error };
    } finally {
      if (request === generation) pending = false;
    }
  }
  return {
    apply,
    lastGood: () => lastGood,
    reset: () => apply(original),
    /** Never issue a lease for a caller-created object, another editor's output,
     * or an earlier publication. Replacing a lease revokes the previous holder. */
    preparePreview(publication: unknown): CheckedStylePreviewLease | undefined {
      if (disposed || !lastGood || publication !== lastGood) return undefined;
      previewLease = Object.freeze({ publication: lastGood, generation });
      return previewLease;
    },
    canPublishPreview(lease: unknown): boolean {
      return (
        !disposed &&
        !!previewLease &&
        lease === previewLease &&
        previewLease.generation === generation &&
        previewLease.publication === lastGood
      );
    },
    dispose() {
      disposed = true;
      ++generation;
      previewLease = undefined;
      lastGood = undefined;
      recent.clear();
      compiler = undefined;
      pending = false;
    },
  };
}
