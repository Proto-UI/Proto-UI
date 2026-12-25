// Stage 2 (C18 / C19 / C20) architecture convergence guards:
// - C18: single authoritative middle-end owner (`middle.ts`, `segments.ts`, `passes.ts`)
// - C19: clean language-backend vs host-binding split over one shared continuation driver (`emitFlow`)
// - C20: native AST/printer backends with zero CodeWriter, zero legacy emitters, and zero string-reparse AST bridges
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { statementsTerminate } from '../src/middle/body-facts.ts';
import * as tsAst from '../src/emit/typescript-ast.ts';

const at = (rel) => new URL(`../${rel}`, import.meta.url);
const read = (rel) => readFileSync(at(rel), 'utf8');
const listTs = (dir) =>
  readdirSync(at(dir))
    .filter((f) => f.endsWith('.ts'))
    .sort()
    .map((f) => `${dir}/${f}`);

const stripComments = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

test('C18: every target entry consumes analyzeComponent and hosts never walk IR statements directly', () => {
  const entryTargets = [
    'src/targets/react.ts',
    'src/targets/vue.ts',
    'src/targets/web-components.ts',
    'src/targets/gpui.ts',
    'src/targets/flutter.ts',
  ];
  for (const file of entryTargets) {
    const code = stripComments(read(file));
    assert.match(
      code,
      /\banalyzeComponent\(/,
      `${file} must enter through middle.ts analyzeComponent`
    );
  }

  const hostAndTargetFiles = [...listTs('src/hosts'), ...listTs('src/targets')].filter(
    (file) => file !== 'src/targets/validate.ts'
  );
  const irStmtPattern =
    /\b(?:case\s+'(?:if|match|scope|await|commit|set|let|return|fail|exit)'|\.kind\s*===\s*'(?:if|match|scope|await|commit|set|let|return|fail|exit)')/;
  for (const file of hostAndTargetFiles) {
    const code = stripComments(read(file));
    assert.doesNotMatch(
      code,
      irStmtPattern,
      `${file} must not walk IR statements directly; use middle-end facts or language backends`
    );
  }
});

test('C18: middle.ts statementsTerminate resolves returns, failures, scoped exits, branches and matches', () => {
  const src = { file: 'test.proto.ts', start: 0, end: 1 };
  const ret = { kind: 'return', source: src };
  const fail = { kind: 'fail', reason: 'boom', source: src };
  const ref = (id) => ({ kind: 'ref', id });
  const litBool = (value) => ({ kind: 'lit', value: { kind: 'bool', value } });
  const types = [
    { kind: 'presence', value: 'number' },
    {
      kind: 'tagged',
      discriminant: 'kind',
      cases: [
        { tag: 'a', payload: 'data:2', source: src },
        { tag: 'b', payload: 'data:2', source: src },
      ],
      source: src,
    },
    { kind: 'record', fields: [], source: src },
  ];
  const typeOf = (expr) =>
    expr.kind === 'ref' && expr.id === 'opt'
      ? 'data:0'
      : expr.kind === 'ref' && expr.id === 'tag'
        ? 'data:1'
        : undefined;

  assert.equal(statementsTerminate([], types, typeOf), false);
  assert.equal(statementsTerminate([ret], types, typeOf), true);
  assert.equal(statementsTerminate([fail], types, typeOf), true);
  // Exit targeting an outer scope terminates the inner sequence; exit targeting this scope does not.
  assert.equal(
    statementsTerminate([{ kind: 'exit', label: 'outer', source: src }], types, typeOf),
    true
  );
  assert.equal(
    statementsTerminate(
      [
        {
          kind: 'scope',
          label: 'inner',
          body: [{ kind: 'exit', label: 'inner', source: src }],
          source: src,
        },
      ],
      types,
      typeOf
    ),
    false
  );
  assert.equal(
    statementsTerminate(
      [
        {
          kind: 'scope',
          label: 'inner',
          body: [{ kind: 'exit', label: 'outer', source: src }],
          source: src,
        },
      ],
      types,
      typeOf
    ),
    true
  );
  // Branches terminate only when both arms terminate.
  assert.equal(
    statementsTerminate(
      [{ kind: 'if', test: litBool(true), then: [ret], else: [fail], source: src }],
      types,
      typeOf
    ),
    true
  );
  assert.equal(
    statementsTerminate(
      [{ kind: 'if', test: litBool(true), then: [ret], else: [], source: src }],
      types,
      typeOf
    ),
    false
  );
  // Exhaustive presence and tagged matches terminate when all cases terminate; partial matches do not.
  assert.equal(
    statementsTerminate(
      [
        {
          kind: 'match',
          mode: 'presence',
          value: ref('opt'),
          cases: [
            { tag: 'present', body: [ret], source: src },
            { tag: 'omitted', body: [fail], source: src },
          ],
          source: src,
        },
      ],
      types,
      typeOf
    ),
    true
  );
  assert.equal(
    statementsTerminate(
      [
        {
          kind: 'match',
          mode: 'tagged',
          value: ref('tag'),
          cases: [
            { tag: 'a', body: [ret], source: src },
            { tag: 'b', body: [ret], source: src },
          ],
          source: src,
        },
      ],
      types,
      typeOf
    ),
    true
  );
  assert.equal(
    statementsTerminate(
      [
        {
          kind: 'match',
          mode: 'tagged',
          value: ref('tag'),
          cases: [{ tag: 'a', body: [ret], source: src }],
          source: src,
        },
      ],
      types,
      typeOf
    ),
    false
  );
});

test('C19: all three language backends share emitFlow and remain free of framework-host leakage', () => {
  for (const file of [
    'src/emit/typescript-flow.ts',
    'src/emit/rust-flow.ts',
    'src/emit/dart-local.ts',
  ]) {
    const code = stripComments(read(file));
    assert.match(
      code,
      /\bemitFlow(?:<[^>]+>)?\(/,
      `${file} must drive control flow through shared emitFlow`
    );
  }
  for (const file of [
    'src/emit/typescript-local.ts',
    'src/emit/rust-local.ts',
    'src/emit/dart-local.ts',
  ]) {
    const code = stripComments(read(file));
    assert.match(
      code,
      /\baffectedObservers\(/,
      `${file} must consume authoritative affectedObservers from body-facts.ts`
    );
  }

  const hostImportLeak = /from\s+['"](?:react|vue|\.\.\/hosts\/)/;
  const frameworkPrimitiveLeak =
    /\b(?:useState|useEffect|useLayoutEffect|useInsertionEffect|useReducer|useRef|createContext|defineComponent|shallowRef|customElements|attachShadow|ShadowRoot|cx\.notify|StatefulWidget|BuildContext)\b/;
  for (const file of listTs('src/emit')) {
    const code = stripComments(read(file));
    assert.doesNotMatch(
      code,
      hostImportLeak,
      `${file} is a language backend and must not import host bindings or UI frameworks`
    );
    if (!file.endsWith('-names.ts')) {
      assert.doesNotMatch(
        code,
        frameworkPrimitiveLeak,
        `${file} is a language backend and must not emit host framework primitives directly`
      );
    }
  }
});

test('C20: legacy emitters, CodeWriter and string-reparse AST bridges remain completely retired', () => {
  for (const retired of [
    'src/emit/code-writer.ts',
    'src/emit/ts-common.ts',
    'src/emit/react.ts',
    'src/emit/vue.ts',
    'src/emit/web-components.ts',
    'src/emit/gpui.ts',
    'src/emit/flutter.ts',
  ]) {
    assert.equal(existsSync(at(retired)), false, `${retired} must remain deleted`);
  }
  for (const file of listTs('src/emit')) {
    const code = stripComments(read(file));
    assert.doesNotMatch(
      code,
      /\bts\.createSourceFile\(/,
      `${file} must build AST nodes directly without re-parsing source text`
    );
    assert.doesNotMatch(code, /\bCodeWriter\b/, `${file} must not reference CodeWriter`);
  }
  for (const helper of ['hostExpression', 'hostStatements', 'hostType']) {
    assert.equal(helper in tsAst, false, `${helper} must stay removed from typescript-ast.ts`);
  }
});
