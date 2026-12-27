/** A bounded proof over pure boolean reads, not a replacement for predicate evaluation. */
export function necessaryPositiveReads<Key>(
  predicate: (read: (key: Key) => boolean) => unknown,
  isBoolean: (key: Key) => boolean
): readonly Key[] | null {
  const values = new Map<Key, boolean>();
  const unknown = {};
  let requested: Key;
  let intersection: Set<Key> | undefined;
  let evaluations = 0;
  const visit = (): void => {
    if (++evaluations > 511) throw unknown;
    let result: unknown;
    let missed = false;
    let unproved = false;
    try {
      result = predicate((key) => {
        if (!isBoolean(key)) {
          unproved = true;
          throw unknown;
        }
        if (values.has(key)) return values.get(key)!;
        missed = true;
        requested = key;
        throw needRead;
      });
      if (unproved) throw unknown;
      if (missed) throw needRead;
    } catch (error) {
      if (unproved || error !== needRead) throw unknown;
      if (values.size >= 8) throw unknown;
      const key = requested!;
      values.set(key, false);
      visit();
      values.set(key, true);
      visit();
      values.delete(key);
      return;
    }
    if (typeof result !== 'boolean') throw unknown;
    if (!result) return;
    const positive = new Set([...values].filter(([, value]) => value).map(([key]) => key));
    if (!intersection) intersection = positive;
    else for (const key of intersection) if (!positive.has(key)) intersection.delete(key);
  };
  const needRead = {};
  try {
    visit();
    return intersection?.size ? [...intersection] : null;
  } catch {
    // Unknown reads, nonboolean results and budget exhaustion retain the original evaluator.
    return null;
  }
}

/** Authoring projection always names canonical data truth, never a native pseudo-class. */
export function positiveDataVariant(attribute: string): string | null {
  return /^data-[a-zA-Z0-9-]+$/.test(attribute) ? `data-[${attribute.slice(5)}]` : null;
}

// Internal proof carried from the authoring bridge to Rule compilation. No author API
// or name-based inference can mark an arbitrary Rule as selector-equivalent.
const projections = new WeakMap<object, readonly unknown[]>();
export function attachAuthoringRuleProjection(spec: object, states: readonly unknown[]): void {
  projections.set(spec, Object.freeze([...states]));
}
export function authoringRuleProjection(spec: object): readonly unknown[] | undefined {
  return projections.get(spec);
}

/** Match the CLI's closed callback expression language before executing the proof.
 * Opaque helper calls still run in the authoritative evaluator, but cannot acquire
 * selector tokens that a source-only stylesheet collector cannot prove. */
export function hasClosedBooleanReadSyntax(predicate: Function): boolean {
  const source = Function.prototype.toString.call(predicate).trim();
  if (source.length > 4096) return false;
  const id = '[A-Za-z_$][\\w$]*';
  const arrow = source.match(
    new RegExp(`^(?:\\(\\s*(${id})\\s*\\)|(${id}))\\s*=>\\s*([\\s\\S]*)$`)
  );
  const fn = arrow
    ? null
    : source.match(
        new RegExp(`^function(?:\\s+${id})?\\s*\\(\\s*(${id})\\s*\\)\\s*(\\{[\\s\\S]*\\})$`)
      );
  const receiver = arrow?.[1] ?? arrow?.[2] ?? fn?.[1];
  let body = arrow?.[3] ?? fn?.[2];
  if (!receiver || !body) return false;
  if (body.startsWith('{')) {
    const returned = body.match(/^\{\s*return\s+([\s\S]*?);?\s*\}$/);
    if (!returned) return false;
    body = returned[1];
  }
  const tokens = body.match(/===|!==|&&|\|\||[A-Za-z_$][\w$]*|[!().]/g) ?? [];
  // Whitespace is insignificant; every other character must belong to this
  // grammar. In particular, calls, assignments, literals and computed getters
  // inside a read argument are not silently evaluated as a stable State path.
  if (tokens.length > 512 || tokens.join('') !== body.replace(/\s/g, '')) return false;
  let index = 0;
  const take = (token: string): boolean => tokens[index] === token && ++index > 0;
  const identifier = (): boolean => /^[A-Za-z_$][\w$]*$/.test(tokens[index] ?? '') && ++index > 0;
  const primary = (): boolean => {
    if (take('!')) return primary();
    if (take('(')) return expression() && take(')');
    if (take('true') || take('false')) return true;
    if (!take(receiver) || !take('.') || !take('get') || !take('(') || !identifier()) return false;
    while (take('.')) if (!identifier()) return false;
    return take(')');
  };
  const equality = (): boolean => {
    if (!primary()) return false;
    while (take('===') || take('!==')) if (!primary()) return false;
    return true;
  };
  const conjunction = (): boolean => {
    if (!equality()) return false;
    while (take('&&')) if (!equality()) return false;
    return true;
  };
  const expression = (): boolean => {
    if (!conjunction()) return false;
    while (take('||')) if (!conjunction()) return false;
    return true;
  };
  return expression() && index === tokens.length;
}
