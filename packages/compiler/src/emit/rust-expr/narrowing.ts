/** Place paths, discriminants and tag-set narrowing for Rust expression environments. */
import type { DataType, Expr, ValueType } from '../../ir.ts';
import type { NarrowedTags, RustExprs, RustPath } from '../rust-expr.ts';
import type { RustEnv } from '../rust-expr.ts';
import type { RustTypes } from '../rust-data.ts';

export interface RustNarrowing extends Pick<RustExprs, 'narrow' | 'pathOf' | 'discriminant'> {
  declaredTags(type: ValueType): readonly string[];
  survivingTags(
    key: string,
    dt: Extract<DataType, { kind: 'tagged' }>,
    env: RustEnv
  ): ReadonlySet<string>;
}

export function createRustNarrowing(types: RustTypes): RustNarrowing {
  const declaredTags = (type: ValueType): readonly string[] => {
    const dt = types.data(type);
    return dt?.kind === 'presence' || dt?.kind === 'nullable'
      ? ['omitted', 'present']
      : dt?.kind === 'tagged'
        ? dt.cases.map((c) => c.tag)
        : [];
  };

  const survivingTags = (
    key: string,
    dt: Extract<DataType, { kind: 'tagged' }>,
    env: RustEnv
  ): ReadonlySet<string> => env.tags?.get(key)?.tags ?? new Set(dt.cases.map((c) => c.tag));

  const pathOf = (e: Expr, env: RustEnv): RustPath | undefined => {
    if (e.kind === 'ref') {
      const local = env.locals.get(e.id);
      return local ? { key: JSON.stringify(e.id), root: e.id, type: local.t } : undefined;
    }
    if (e.kind !== 'field') return undefined;
    const parent = pathOf(e.value, env);
    if (!parent) return undefined;
    const dt = types.data(parent.type);
    let type: ValueType | undefined;
    if (dt?.kind === 'record') {
      type = dt.fields.find((f) => f.name === e.field)?.type;
    } else if ((dt?.kind === 'presence' || dt?.kind === 'nullable') && e.field === 'value') {
      type = dt.value;
    } else if (dt?.kind === 'tagged') {
      if (e.field === dt.discriminant) {
        type = 'text';
      } else {
        const surviving = survivingTags(parent.key, dt, env);
        const first = dt.cases.find((c) => {
          if (!surviving.has(c.tag)) return false;
          const r = types.data(c.payload);
          return r?.kind === 'record' && r.fields.some((f) => f.name === e.field);
        });
        const rec = first ? types.data(first.payload) : undefined;
        if (rec?.kind === 'record') type = rec.fields.find((f) => f.name === e.field)?.type;
      }
    }
    return type
      ? { key: `${parent.key}.${JSON.stringify(e.field)}`, root: parent.root, type }
      : undefined;
  };

  const discriminant = (e: Expr, env: RustEnv): RustPath | undefined => {
    if (e.kind === 'tag') return pathOf(e.value, env);
    if (e.kind === 'ref') return env.discriminants?.get(e.id);
    if (e.kind === 'field') {
      const parent = pathOf(e.value, env);
      const dt = parent ? types.data(parent.type) : undefined;
      if (parent && dt?.kind === 'tagged' && e.field === dt.discriminant) return parent;
    }
    return undefined;
  };

  const refine = (env: RustEnv, target: RustPath, tag: string, equals: boolean): RustEnv => {
    const declared = declaredTags(target.type);
    if (!declared.length) return env;
    const prev = env.tags?.get(target.key);
    const current = prev?.tags ?? new Set(declared);
    const next = new Set([...current].filter((item) => (item === tag) === equals));
    const keptPayload =
      next.size === 1 && prev?.payload && prev.tags.size === 1 && prev.tags.has([...next][0]!)
        ? prev.payload
        : undefined;
    const tags = new Map<string, NarrowedTags>(env.tags).set(
      target.key,
      keptPayload
        ? { path: target, tags: next, payload: keptPayload }
        : { path: target, tags: next }
    );
    return { ...env, tags };
  };

  const narrow = (test: Expr, truthy: boolean, env: RustEnv): RustEnv => {
    if (test.kind === 'unary' && test.op === 'not') return narrow(test.value, !truthy, env);
    if (test.kind === 'bin' && ((test.op === 'and' && truthy) || (test.op === 'or' && !truthy)))
      return narrow(test.right, truthy, narrow(test.left, truthy, env));
    if (test.kind === 'hasValue') {
      const target = pathOf(test.value, env);
      return target ? refine(env, target, 'present', truthy) : env;
    }
    if (test.kind === 'bin' && (test.op === 'eq' || test.op === 'neq')) {
      const left = discriminant(test.left, env);
      const right = discriminant(test.right, env);
      const target = left ?? right;
      const literal = left ? test.right : test.left;
      if (target && literal.kind === 'lit' && literal.value.kind === 'text')
        return refine(env, target, literal.value.value, (test.op === 'eq') === truthy);
    }
    return env;
  };
  return { narrow, pathOf, discriminant, declaredTags, survivingTags };
}
