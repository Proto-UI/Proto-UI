/**
 * Setup sandbox execution, authoring library bindings, and closure capture / mutability guards.
 */
import ts from 'typescript';
import { AUTHORING_TRAIT_EXPORTS } from '@proto.ui/core/internal';
import { equalValues } from '@proto.ui/core/value-equality';
import { writtenTargets } from '../frontend.ts';
import type * as IR from '../ir.ts';
import { installHook, lowerTrait } from './capabilities.ts';
import { installLazySetupModules } from './setup-modules.ts';
import {
  TRAIT_CAPS,
  TW,
  ProducerIssue,
  fail,
  init,
  pick,
  twTokens,
  type CapturedFn,
  type CompBuilder,
  type HandleValue,
  type ProducerHost,
  type StaticEnv,
  type StaticVal,
} from './context.ts';

export function dataOf(host: ProducerHost, v: unknown, what: string, at: ts.Node): unknown {
  if (v === null || /^(string|number|boolean|undefined)$/.test(typeof v)) return v;
  if (Array.isArray(v)) return v.map((x) => dataOf(host, x, what, at));
  if (typeof v === 'object' && isData(host, v!))
    return Object.fromEntries(
      Object.entries(v as object).map(([k, x]) => [k, dataOf(host, x, what, at)])
    );
  return fail('producer/static', at, `${what} is not plain data.`);
}

/** Plain data as the runtime's `equals` sees it: not a handle or Made, and of setup's plain or a null prototype. */
export function isData(host: ProducerHost, v: object): boolean {
  return (
    !host.handles.has(v) &&
    !host.made.has(v) &&
    [null, Object.getPrototypeOf(host.run.library)].includes(Object.getPrototypeOf(v))
  );
}

export function fnOf(
  host: ProducerHost,
  v: unknown,
  at: ts.Node,
  code: string,
  msg: string
): CapturedFn | undefined {
  if (v === undefined) return undefined;
  const info = host.run.fnInfo(v) ?? fail(code, at, msg);
  return { decl: info.decl, bound: boundOf(host, v, at), env: capturedEnv(host, v, at) };
}

export function optFn(
  host: ProducerHost,
  o: unknown,
  k: string,
  site: ts.Node
): CapturedFn | undefined {
  return fnOf(
    host,
    pick(o, k),
    host.at(o, k, site),
    'producer/options',
    `${k} is not a function the compiler can read.`
  );
}

export function lowerFn(
  host: ProducerHost,
  comp: CompBuilder,
  id: string,
  name: string,
  phase: IR.Behavior['phase'],
  f: CapturedFn,
  rt: IR.ValueType,
  o: { argTypes?: IR.ValueType[] } = {}
): void {
  comp.behaviors.push(
    host.lowerBehavior(comp, id, name, phase, f.decl, rt, {
      ...o,
      ...f,
      ctxSyms: host.callbackContext(f.decl),
    })
  );
}

function reassigned(host: ProducerHost, sym: ts.Symbol, d: ts.Node): boolean {
  const visit = (n: ts.Node): boolean =>
    writtenTargets(n).some((t) => ts.isIdentifier(t) && host.symOf(t) === sym) ||
    !!ts.forEachChild(n, visit);
  return (
    host.writes.get(sym) ??
    host.writes
      .set(
        sym,
        visit(ts.findAncestor(d.parent, (n) => ts.isFunctionLike(n) || ts.isSourceFile(n))!)
      )
      .get(sym)!
  );
}

/**
 * What a function closes over, read now; a name not yet initialised is left out. What is read cannot change later: a
 * binding written anywhere is compiler-missing, and author data read here must not change before setup ends.
 */
export function captured(host: ProducerHost, fn: unknown, at: ts.Node): Map<ts.Symbol, unknown> {
  const out = new Map<ts.Symbol, unknown>();
  for (const [sym, read] of host.run.fnInfo(fn)?.captures ?? []) {
    const d = sym.valueDeclaration,
      list = d && ts.findAncestor(d, ts.isVariableDeclarationList);
    if (
      d &&
      (ts.isVariableDeclaration(d) || ts.isParameter(d) || ts.isBindingElement(d)) &&
      !(list && list.flags & ts.NodeFlags.Const) &&
      reassigned(host, sym, d)
    )
      fail(
        'producer/mutable-capture',
        at,
        `${sym.name} can change after setup, and a function here reads it.`
      );
    let v: unknown;
    try {
      v = read();
    } catch {
      continue; /* not yet initialised */
    }
    host.run.watch(v, at);
    out.set(sym, v);
  }
  return out;
}

export function boundOf(host: ProducerHost, fn: unknown, at: ts.Node): Map<ts.Symbol, HandleValue> {
  return new Map([...captured(host, fn, at)].map(([s, v]) => [s, host.asHandle(v)]));
}

/** Captured values stay values. Each closure owns its environment; no synthesized source nodes or global flattening. */
export function capturedEnv(host: ProducerHost, fn: unknown, at: ts.Node): StaticEnv {
  const memo = new Map<unknown, StaticVal>();
  const convert = (v: unknown, anchor: ts.Node): StaticVal => {
    if (v !== null && (typeof v === 'object' || typeof v === 'function')) {
      const cached = memo.get(v);
      if (cached) return cached;
      const info = host.run.fnInfo(v);
      if (info) {
        const value: StaticVal = { kind: 'fn', decl: info.decl, env: new Map(), value: v };
        memo.set(v, value);
        environment(v, value.env);
        return value;
      }
      if (Array.isArray(v)) {
        const value: StaticVal = { kind: 'arr', items: [], node: anchor };
        memo.set(v, value);
        value.items.push(...v.map((item) => convert(item, anchor)));
        return value;
      }
      if (isData(host, v)) {
        const value: StaticVal = { kind: 'obj', props: new Map(), node: anchor };
        memo.set(v, value);
        for (const [key, item] of Object.entries(v)) {
          const entry = host.at(v, key, anchor);
          value.props.set(key, { ...convert(item, init(entry)), at: entry });
        }
        return value;
      }
    }
    return { kind: 'value', value: v, node: anchor };
  };
  const environment = (value: unknown, env: StaticEnv): void => {
    for (const [symbol, capVal] of captured(host, value, at)) {
      env.set(symbol, convert(capVal, symbol.valueDeclaration ?? at));
    }
  };
  const env: StaticEnv = new Map();
  environment(fn, env);
  return env;
}

/** A refusal stays one even if author code caught it: the first one the run made fails where it was made. */
function refused(host: ProducerHost, at: ts.Node): void {
  const u = host.run.unset;
  if (u) fail('producer/setup', u.at ?? at, `Setup threw: ${u.error.message}`);
}

/**
 * Runs author code; a compiler error inside it wins even if author code caught it. What author code throws is
 * compiler-missing; an error the host made, other than the time limit or a full stack, is a compiler fault and stays one.
 */
export function execSetup<T>(host: ProducerHost, at: ts.Node, f: () => T): T {
  let out: T;
  try {
    out = f();
  } catch (e) {
    if (host.run.issue) throw host.run.issue;
    const err = e as { code?: string; message?: unknown } | undefined;
    if (
      e instanceof ProducerIssue ||
      (e instanceof Error &&
        err?.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT' &&
        !(e instanceof RangeError))
    )
      throw e;
    refused(host, at);
    // Reads the message as data: a toString or getter of author code would run here, untimed.
    const m = Object(e) === e ? Object.getOwnPropertyDescriptor(e, 'message')?.value : e;
    const text =
      Object(m) === m || (m === undefined && e !== undefined) ? 'a value with no text' : String(m);
    fail(
      'producer/setup',
      at,
      err?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT'
        ? 'Setup did not finish within the time limit.'
        : `Setup threw: ${text}`
    );
  }
  if (host.run.issue) throw host.run.issue;
  refused(host, at);
  const moved = host.run.changed();
  if (moved !== undefined)
    fail(
      'producer/setup',
      moved ?? at,
      'Setup changes data after the compiler read it; the runtime would read the changed data.'
    );
  return out;
}

/**
 * An authoring function. It runs at the call written for it: one author code makes directly, so that call's type
 * arguments and span are its own. The first compiler error it raises is kept, since author code may catch it.
 */
export function authFn(
  host: ProducerHost,
  label: string,
  impl: (site: ts.CallExpression, ...a: unknown[]) => unknown
): (...a: unknown[]) => unknown {
  const fn = host.run.fn((...a: unknown[]): unknown => {
    try {
      if (host.run.ended)
        fail(
          'producer/setup',
          host.run.site ?? host.entryFile,
          `${label} runs after setup returned; the runtime rejects it.`
        );
      for (const x of a) host.run.watch(x, host.run.site);
      return impl(
        host.run.callee === fn
          ? host.run.site!
          : fail(
              'producer/setup',
              host.run.site ?? host.entryFile,
              `The compiler cannot tell where ${label} is called.`
            ),
        ...a
      );
    } catch (e) {
      if (e instanceof ProducerIssue) host.run.issue ??= e;
      // A promise job has no caller to take the error, and a rejection would reach the host; the issue already fails the run.
      if (host.run.ended) return undefined;
      throw e;
    }
  });
  return fn;
}

function textOf(host: ProducerHost, v: unknown): string {
  return typeof v === 'string'
    ? v
    : fail('producer/setup', host.run.site ?? host.entryFile, 'Text operations take text.');
}

function numberOf(host: ProducerHost, v: unknown): number {
  return typeof v === 'number'
    ? v
    : fail('producer/setup', host.run.site ?? host.entryFile, 'text.fromNumber takes a number.');
}

export function makeAuthoringLib(host: ProducerHost): object {
  installLazySetupModules(host);
  return host.run.obj({
    definePrototype: host.authFn('definePrototype', (site, decl) =>
      host.make({ kind: 'proto', site, decl })
    ),
    defineAsHook: host.authFn('defineAsHook', (hsite, decl) => {
      const caller = host.authFn('a hook', (site) => installHook(host, caller, decl, hsite, site));
      return caller;
    }),
    createContextKey: host.authFn('createContextKey', (site, name) =>
      host.make({ kind: 'key', site, name })
    ),
    createAnatomyFamily: host.authFn('createAnatomyFamily', (site, name, spec) => {
      if (host.setupDepth > 0)
        fail(
          'producer/anatomy-family-lifetime',
          site,
          'An anatomy family created during setup has instance lifetime; only module-level families can be emitted.'
        );
      return host.make({ kind: 'family', site, name, spec });
    }),
    declareExtern: host.authFn('declareExtern', (site, decl) =>
      host.make({ kind: 'extern', site, decl })
    ),
    delay: host.make({ kind: 'delay' }),
    // Open, as at runtime; the change guard holds it from the start, so the tokens it records are the ones that run.
    tw: host.run.fn((...t: unknown[]) => {
      const tokens = twTokens(t),
        o = host.run.obj({ kind: 'tw', tokens: host.run.list(...tokens) }, true);
      TW.set(o, tokens);
      host.run.watch(o, host.run.site, false);
      return o;
    }),
    text: host.run.obj({
      fold: host.run.fn((v: unknown) =>
        textOf(host, v).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
      ),
      contains: host.run.fn((v: unknown, q: unknown) => textOf(host, v).includes(textOf(host, q))),
      fromNumber: host.run.fn((v: unknown) => String(numberOf(host, v))),
    }),
    list: host.run.obj({
      copy: host.run.fn((values: unknown) => {
        if (!Array.isArray(values))
          fail('producer/setup', host.run.site ?? host.entryFile, 'List operations take a list.');
        return [...values];
      }),
      contains: host.run.fn((values: unknown, item: unknown) => {
        if (!Array.isArray(values))
          fail('producer/setup', host.run.site ?? host.entryFile, 'List operations take a list.');
        return values.includes(item);
      }),
      unique: host.run.fn((values: unknown) => {
        if (!Array.isArray(values))
          fail('producer/setup', host.run.site ?? host.entryFile, 'List operations take a list.');
        const out: unknown[] = [];
        for (const value of values) if (!out.includes(value)) out.push(value);
        return out;
      }),
      without: host.run.fn((values: unknown, item: unknown) => {
        if (!Array.isArray(values))
          fail('producer/setup', host.run.site ?? host.entryFile, 'List operations take a list.');
        return values.filter((value) => value !== item);
      }),
      append: host.run.fn((values: unknown, item: unknown) => {
        if (!Array.isArray(values))
          fail('producer/setup', host.run.site ?? host.entryFile, 'List operations take a list.');
        return [...values, item];
      }),
      take: host.run.fn((values: unknown, count: unknown) => {
        if (!Array.isArray(values))
          fail('producer/setup', host.run.site ?? host.entryFile, 'List operations take a list.');
        if (typeof count !== 'number')
          fail('producer/setup', host.run.site ?? host.entryFile, 'list.take takes a number.');
        return Number.isNaN(count) || count <= 0 ? [] : values.slice(0, Math.trunc(count));
      }),
    }),
    equals: host.run.fn((x: unknown, y: unknown) =>
      equalValues(x, y, (a, b) =>
        [a, b].every((v) => isData(host, v) && !Object.getOwnPropertySymbols(v).length)
      )
    ),
    // A trait is a named hook, so it installs once per component; a focus scope lowers its options at each call.
    ...Object.fromEntries(
      AUTHORING_TRAIT_EXPORTS.map((n) => [
        n,
        host.authFn(n, (site, ...a) => {
          const r = lowerTrait(host, n, a, site),
            done = (host.cur!.traits ??= new Map());
          return TRAIT_CAPS[n].takesConfig ? r : (done.get(n) ?? (done.set(n, r), r));
        }),
      ])
    ),
  });
}
