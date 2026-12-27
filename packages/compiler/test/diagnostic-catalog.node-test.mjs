// Compiler diagnostic catalog boundary verification.
// Runs real frontend, producer and compiler CLI diagnostic paths and checks emitted
// public code bytes against both literal contract strings and DIAGNOSTIC_CODES.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runCompileCli } from '../src/compile-cli.mjs';
import {
  DIAGNOSTIC_CODES,
  DIAGNOSTIC_RULES,
  typescriptDiagnosticCode,
} from '../src/diagnostic-catalog.ts';
import {
  AUTHORING_DECLARATIONS,
  analyzeProtoProgram,
  createProtoProgram,
} from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';

const FND = 'C-COMPILER-FOUNDATION-0001-';
const catalogCodes = new Set(Object.values(DIAGNOSTIC_CODES));
const authoringPaths = { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] };

function analyzeSource(t, source, name = 'entry.ts') {
  const dir = mkdtempSync(path.join(tmpdir(), 'proto-diag-catalog-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fileName = path.join(dir, name);
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: dir,
    sourceOverrides: { [fileName]: source },
    compilerOptions: { paths: authoringPaths },
  });
  return { dir, fileName, program, analysis: analyzeProtoProgram(program) };
}

const componentSource = (body, extraImports = '') =>
  `import { definePrototype } from '@proto.ui/core/authoring';\n${extraImports}\nexport default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'catalog-probe', setup(def) {\n  ${body}\n} });\n`;

const inputFixture = fileURLToPath(
  new URL('./fixtures/authoring-input/input.proto.ts.txt', import.meta.url)
);
const inputProject = fileURLToPath(
  new URL('./fixtures/authoring-input/tsconfig.json', import.meta.url)
);
const traitsFixture = fileURLToPath(
  new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url)
);
const traitsProject = fileURLToPath(
  new URL('./fixtures/authoring-traits/tsconfig.json', import.meta.url)
);
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

test('catalog entries are well-formed, unique and bind lint rules to catalog codes', () => {
  const values = Object.values(DIAGNOSTIC_CODES);
  assert.ok(values.length >= 50, `expected full static catalog, got ${values.length}`);
  for (const value of values) {
    assert.match(
      value,
      /^(?:PUI_[A-Z0-9_]+|[a-z]+(?:-[a-z]+)*)$/,
      `unexpected code format: ${value}`
    );
  }
  assert.equal(
    new Set(values).size,
    values.length,
    'two catalog keys share one public code string'
  );

  assert.deepEqual(Object.keys(DIAGNOSTIC_RULES).sort(), [
    'bool',
    'cap',
    'coer',
    'eq',
    'mut',
    'pc',
    'pure',
    'resp',
    'text',
    'uni',
  ]);
  const ruleCodes = new Set();
  for (const [code, ruleId, criteria] of Object.values(DIAGNOSTIC_RULES)) {
    assert.ok(catalogCodes.has(code), `lint rule code missing from DIAGNOSTIC_CODES: ${code}`);
    ruleCodes.add(code);
    assert.ok(ruleId.startsWith('proto/'), `unexpected ruleId: ${ruleId}`);
    assert.ok(criteria.length > 0, `empty criteria for ${ruleId}`);
    for (const suffix of criteria) assert.match(suffix, /^[A-Z]+$/);
  }
  assert.equal(ruleCodes.size, 10, 'two lint rules share one public code string');

  assert.equal(typescriptDiagnosticCode(2322), 'PUI_TYPESCRIPT_2322');
  assert.equal(typescriptDiagnosticCode(18046), 'PUI_TYPESCRIPT_18046');
});

test('analyzeProtoProgram emits all ten lint rules with catalog codes and exact public metadata', (t) => {
  const cases = [
    {
      key: 'bool',
      code: 'PUI_BOOL_CONDITION',
      ruleId: 'proto/explicit-bool-condition',
      criteria: ['VALUES'],
      source: 'declare const x: number;\nif (x) {\n}\nexport {};\n',
    },
    {
      key: 'coer',
      code: 'PUI_IMPLICIT_COERCION',
      ruleId: 'proto/no-implicit-coercion',
      criteria: ['VALUES', 'EQUALITY'],
      source: 'declare const n: number, text: string; export const m = n + text;\n',
    },
    {
      key: 'text',
      code: 'PUI_TEXT_API',
      ruleId: 'proto/text-api',
      criteria: ['TEXT'],
      source: 'declare const text: string; export const units = text.length;\n',
    },
    {
      key: 'uni',
      code: 'PUI_UNICODE_LITERAL',
      ruleId: 'proto/text-api',
      criteria: ['TEXT'],
      source: String.raw`export const badLow = '\uDC00';` + '\n',
    },
    {
      key: 'pure',
      code: 'PUI_PURE_DERIVATION',
      ruleId: 'proto/pure-derivation',
      criteria: ['PHASES'],
      source: componentSource(
        `const s = def.state.define<number>('s', { initialize: () => 0 });\n  def.derive('d', (r: any) => { r.set(s, 1); return 1; });\n  return (v) => v.el('span', {}, ['x']);`
      ),
      name: 'pure.proto.ts',
    },
    {
      key: 'resp',
      code: 'PUI_INPUT_RESPONSE_EFFECT',
      ruleId: 'proto/input-response',
      criteria: ['EFFECTS'],
      source: `import { definePrototype, type ActionContext, type KeyFacts } from '@proto.ui/core/authoring';
declare function hostCommand(): boolean;
function helper() { return hostCommand(); }
export default definePrototype({ rootSurface: {resolution:{kind:'declared',tag:'button'},layout:{kind:'explicit',targets:{}}}, name: 'input-test', setup(def) {
  const enabled = def.state.define<boolean>('enabled', { initialize: () => true });
  def.event.onGlobal('key.down', def.action('run', () => {}), { preventDefault: () => helper() });
  return () => 'Test';
} });
`,
      fixtureProject: inputProject,
    },
    {
      key: 'cap',
      code: 'PUI_CAPABILITY_ASSERTION',
      ruleId: 'proto/no-capability-assertion',
      criteria: ['LANGUAGE', 'VALUES'],
      source:
        "import type { StateHandle } from '@proto.ui/core/authoring';\nconst fake = ({} as unknown) as StateHandle<number>;\nexport { fake };\n",
    },
    {
      key: 'mut',
      code: 'PUI_COMPOSITE_MUTATION',
      ruleId: 'proto/composite-value-semantics',
      criteria: ['VALUES', 'EQUALITY'],
      source: 'export const value = { count: 0 }; value.count = 1;\n',
    },
    {
      key: 'eq',
      code: 'PUI_COMPOSITE_OPERATOR_EQUALITY',
      ruleId: 'proto/composite-value-semantics',
      criteria: ['VALUES', 'EQUALITY'],
      source:
        'type Pair = { left: string };\nexport function same(a: Pair | null, b: Pair): boolean { return a === b; }\n',
    },
    {
      key: 'pc',
      code: 'PUI_PERSISTENT_CAPTURE',
      ruleId: 'proto/persistent-capture-state',
      criteria: ['CAPTURES'],
      source: 'let next = 0; export function bump(): void { next = next + 1; } bump();\n',
    },
  ];

  for (const row of cases) {
    const label = `rule ${row.key}`;
    assert.equal(DIAGNOSTIC_RULES[row.key][0], row.code, `${label} catalog tuple code drift`);
    assert.equal(DIAGNOSTIC_RULES[row.key][1], row.ruleId, `${label} catalog tuple ruleId drift`);
    assert.deepEqual([...DIAGNOSTIC_RULES[row.key][2]], row.criteria, `${label} criteria drift`);

    let diagnostics;
    if (row.fixtureProject) {
      const fileName = inputFixture;
      const program = createProtoProgram({
        rootNames: [fileName],
        project: row.fixtureProject,
        sourceOverrides: { [fileName]: row.source },
      });
      diagnostics = analyzeProtoProgram(program).diagnostics;
    } else {
      diagnostics = analyzeSource(t, row.source, row.name ?? 'entry.ts').analysis.diagnostics;
    }

    const matches = diagnostics.filter((d) => d.ruleId === row.ruleId);
    assert.ok(
      matches.length > 0,
      `${label}: expected ${row.ruleId}, got ${JSON.stringify(diagnostics)}`
    );
    for (const d of matches) {
      assert.equal(d.code, row.code, `${label}: public code bytes changed`);
      assert.equal(d.category, 'source-invalid', `${label}: category changed`);
      assert.equal(d.severity, 'error', `${label}: severity changed`);
      assert.deepEqual(
        d.criterion,
        row.criteria.map((s) => `${FND}${s}`),
        `${label}: criterion drift`
      );
      assert.ok(catalogCodes.has(d.code), `${label}: emitted code is not in DIAGNOSTIC_CODES`);
    }
    for (const d of diagnostics) {
      if (d.code.startsWith('PUI_') && !/^PUI_TYPESCRIPT_\d+$/.test(d.code)) {
        assert.ok(catalogCodes.has(d.code), `${label}: uncataloged PUI code emitted: ${d.code}`);
      }
    }
  }
});

test('producer emits catalog-owned rejectSource, completeness and trigger-branch codes', (t) => {
  const cases = [
    {
      label: 'unknownOption',
      code: 'PUI_UNKNOWN_OPTION',
      capabilityKey: 'options',
      ruleId: 'proto/options',
      body: "return r => r.el('div', { unknown: true } as any);",
    },
    {
      label: 'options',
      code: 'PUI_OPTIONS',
      capabilityKey: 'options',
      ruleId: 'proto/options',
      body: "asControlLabel().label(null as any); return r => r.el('div');",
      imports: "import { asControlLabel } from '@proto.ui/core/authoring';",
    },
    {
      label: 'propType',
      code: 'PUI_PROP_TYPE',
      capabilityKey: 'props',
      ruleId: 'proto/props',
      body: "def.props.define({ count: { type: 'integer', default: 1 } } as any); return r => r.el('div');",
    },
    {
      label: 'propSchema',
      code: 'PUI_PROP_SCHEMA',
      capabilityKey: 'props',
      ruleId: 'proto/props',
      body: "def.props.define({ count: { type: 'number', empty: 'fallback' } as any }); return r => r.el('div');",
    },
    {
      label: 'contextMethod',
      code: 'PUI_CONTEXT_METHOD',
      capabilityKey: 'context',
      ruleId: 'proto/context',
      body: "(def.context as any).publish(null); return r => r.el('div');",
    },
    {
      label: 'exposeMethod',
      code: 'PUI_EXPOSE_METHOD',
      capabilityKey: 'expose',
      ruleId: 'proto/expose',
      body: "(def.expose as any).unknown('wrong', null); return r => r.el('div');",
    },
    {
      label: 'operationArguments',
      code: 'PUI_OPERATION_ARGUMENTS',
      capabilityKey: 'arguments',
      ruleId: 'proto/arguments',
      body: "return r => (r.svg.path as any)({ d: 'M0 0' }, r.svg.g());",
    },
    {
      label: 'traitArgument',
      code: 'PUI_TRAIT_ARGUMENT',
      capabilityKey: 'trait-argument',
      ruleId: 'proto/trait-argument',
      body: "asAccessible().role(44 as any); return r => r.el('div');",
      imports: "import { asAccessible } from '@proto.ui/core/authoring';",
    },
    {
      label: 'anatomyCardinality',
      code: 'PUI_ANATOMY_CARDINALITY',
      capabilityKey: 'anatomy',
      ruleId: 'proto/anatomy',
      body: "def.anatomy.claim(fam, { role: 'root' }); return r => r.el('div');",
      imports:
        "import { createAnatomyFamily } from '@proto.ui/core/authoring';\nconst fam = createAnatomyFamily('cat-card', { roles: { root: {} }, cardinality: { root: { min: -1, max: 1 } } });",
    },
    {
      label: 'anatomyRelation',
      code: 'PUI_ANATOMY_RELATION',
      capabilityKey: 'anatomy',
      ruleId: 'proto/anatomy',
      body: "def.anatomy.claim(fam, { role: 'root' }); return r => r.el('div');",
      imports:
        "import { createAnatomyFamily } from '@proto.ui/core/authoring';\nconst fam = createAnatomyFamily('cat-rel', { roles: { root: {} }, relations: [{ kind: 'contains' as const, parent: 'root', child: 'absent' }] });",
    },
    {
      label: 'focusRequired',
      code: 'PUI_FOCUS_REQUIRED',
      capabilityKey: 'focus',
      ruleId: 'proto/focus',
      body: "const act = def.action('focusViaAction', (run) => { run.focusSelf(); }); def.expose.action('focusViaAction', act); return r => r.el('div');",
    },
    {
      label: 'a11yPart',
      code: 'PUI_A11Y_PART',
      capabilityKey: 'a11y-part',
      ruleId: 'proto/a11y-part',
      body: "asAccessible().part(fam, { key: 'k' }); return r => r.el('div');",
      imports:
        "import { asAccessible, createAnatomyFamily } from '@proto.ui/core/authoring';\nconst fam = createAnatomyFamily('cat-part', { roles: { root: {} } });",
    },
    {
      label: 'a11yRelation',
      code: 'PUI_A11Y_RELATION',
      capabilityKey: 'a11y-relation',
      ruleId: 'proto/a11y-relation',
      body: "asAccessible().relation(123 as any, { target: 'x' }); return r => r.el('div');",
      imports: "import { asAccessible } from '@proto.ui/core/authoring';",
    },
    {
      label: 'textControlOptions',
      code: 'PUI_TEXT_CONTROL_OPTIONS',
      capabilityKey: 'native',
      ruleId: 'proto/native',
      body: "def.native.textControl({ lineMode: 'single', rows: 4 }); return () => null;",
    },
  ];

  for (const row of cases) {
    const { program, fileName } = analyzeSource(
      t,
      componentSource(row.body, row.imports ?? ''),
      `${row.label}.proto.ts`
    );
    const result = produceComponentIR(program, { fileName, publicName: 'Probe' });
    assert.equal(result.status, 'unavailable', `${row.label}: expected unavailable`);
    assert.equal(result.component, undefined, `${row.label}: emitted component on refusal`);
    const matches = result.diagnostics.filter((d) => d.code === row.code);
    assert.ok(
      matches.length > 0,
      `${row.label}: expected ${row.code}, got ${JSON.stringify(result.diagnostics)}`
    );
    for (const d of matches) {
      assert.equal(d.category, 'source-invalid', row.label);
      assert.equal(d.severity, 'error', row.label);
      assert.equal(d.capabilityKey, row.capabilityKey, row.label);
      assert.equal(d.ruleId, row.ruleId, row.label);
      assert.ok(catalogCodes.has(d.code), `${row.label}: code not in catalog`);
    }
    assert.ok(
      result.diagnostics.every((d) => catalogCodes.has(d.code)),
      `${row.label}: uncataloged code in ${JSON.stringify(result.diagnostics)}`
    );
  }

  // Non-PUI-prefixed public code from producer source checks.
  {
    const program = createProtoProgram({
      rootNames: [traitsFixture],
      currentDirectory: repoRoot,
      project: traitsProject,
    });
    const result = produceComponentIR(program, {
      fileName: traitsFixture,
      publicName: 'Branched',
      exportName: 'Branched',
    });
    assert.equal(result.status, 'unavailable');
    assert.equal(result.diagnostics.length, 1);
    const [d] = result.diagnostics;
    assert.equal(d.code, 'trigger-branch');
    assert.equal(d.ruleId, 'proto/trigger-branch');
    assert.equal(d.category, 'source-invalid');
    assert.equal(d.severity, 'error');
    assert.equal(d.capabilityKey, 'trigger-branch');
    assert.ok(catalogCodes.has(d.code), 'trigger-branch missing from DIAGNOSTIC_CODES');
  }

  // Frontend reportMissing completeness path.
  {
    const { analysis } = analyzeSource(
      t,
      'declare const u: unknown; export const b = u + 1;\n',
      'missing-domain.ts'
    );
    const d = analysis.diagnostics.find(
      (item) => item.capabilityKey === 'frontend/addition-domains'
    );
    assert.ok(d, JSON.stringify(analysis.diagnostics));
    assert.equal(d.code, 'PUI_COMPILER_MISSING');
    assert.equal(d.ruleId, 'proto/no-implicit-coercion');
    assert.equal(d.category, 'compiler-missing');
    assert.equal(d.severity, 'info');
    assert.ok(catalogCodes.has(d.code));
  }

  // Producer fail() completeness path.
  {
    const { program, fileName } = analyzeSource(
      t,
      componentSource(
        "const impostor = { el: (tag: string) => 'not a node' as any }; return r => impostor.el('div');"
      ),
      'impostor.proto.ts'
    );
    const result = produceComponentIR(program, { fileName, publicName: 'Probe' });
    assert.equal(result.status, 'unavailable');
    const d = result.diagnostics.find((item) => item.capabilityKey === 'producer/view');
    assert.ok(d, JSON.stringify(result.diagnostics));
    assert.equal(d.code, 'PUI_COMPILER_MISSING');
    assert.equal(d.ruleId, 'proto/producer/view');
    assert.equal(d.category, 'compiler-missing');
    assert.equal(d.severity, 'info');
    assert.ok(catalogCodes.has(d.code));
  }

  // Missing-entry completeness path (complete source closure, unknown entry path).
  {
    const { program, dir } = analyzeSource(
      t,
      componentSource("return v => v.el('div');"),
      'real-entry.proto.ts'
    );
    const result = produceComponentIR(program, {
      fileName: path.join(dir, 'absent.proto.ts'),
      publicName: 'Absent',
    });
    assert.equal(result.status, 'unavailable');
    assert.equal(result.sourceClosure.complete, true);
    assert.equal(result.diagnostics.length, 1);
    const [d] = result.diagnostics;
    assert.equal(d.code, 'PUI_MISSING_ENTRY');
    assert.equal(d.ruleId, 'proto/entry');
    assert.deepEqual(d.criterion, [`${FND}LANGUAGE`]);
    assert.equal(d.category, 'compiler-missing');
    assert.equal(d.severity, 'info');
    assert.equal(d.capabilityKey, 'producer/entry');
    assert.ok(catalogCodes.has(d.code));
  }
});

test('TypeScript bridge codes and checked-IR passthrough codes keep exact public contract', (t) => {
  {
    const { analysis } = analyzeSource(
      t,
      "export const n: number = 'not a number';\n",
      'type-error.ts'
    );
    const d = analysis.diagnostics.find((item) => item.code === 'PUI_TYPESCRIPT_2322');
    assert.ok(d, JSON.stringify(analysis.diagnostics));
    assert.equal(d.ruleId, 'proto/typescript-type');
    assert.equal(d.category, 'source-invalid');
    assert.equal(d.severity, 'error');
    assert.equal(d.code, typescriptDiagnosticCode(2322));
  }

  // ComponentIRDiagnostic codes from validateComponent pass through producer unchanged;
  // they belong to the validator's open DiagnosticCode domain, not the static PUI_* catalog.
  {
    const { program, fileName } = analyzeSource(
      t,
      componentSource(
        "def.props.define({ count: { type: 'number', default: 'bad' } } as any); return r => r.el('div');"
      ),
      'checked-ir.proto.ts'
    );
    const result = produceComponentIR(program, { fileName, publicName: 'Probe' });
    assert.equal(result.status, 'unavailable');
    assert.equal(result.diagnostics.length, 1);
    const [d] = result.diagnostics;
    assert.equal(d.code, 'type-mismatch');
    assert.equal(d.ruleId, 'proto/checked-ir');
    assert.equal(d.category, 'compiler-missing');
    assert.equal(d.severity, 'info');
    assert.equal(d.capabilityKey, 'producer/checked-ir/type-mismatch');
    assert.equal(catalogCodes.has(d.code), false);
  }
});

test('F-04: bad tsconfig JSON and missing target lowering keep capability identity aligned with exit codes', async (t) => {
  async function invoke(args) {
    let stdout = '';
    let stderr = '';
    const exitCode = await runCompileCli(args, {
      stdout: {
        write: (text) => {
          stdout += text;
        },
      },
      stderr: {
        write: (text) => {
          stderr += text;
        },
      },
    });
    assert.equal(stdout, '');
    return { exitCode, body: JSON.parse(stderr) };
  }

  const dir = mkdtempSync(path.join(tmpdir(), 'proto-diag-f04-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const entry = path.join(dir, 'entry.proto.ts');
  const tsconfig = path.join(dir, 'tsconfig.json');
  writeFileSync(
    entry,
    "import { definePrototype } from '@proto.ui/core/authoring';\nexport default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'panel', setup(def) {\n  const act = def.action('constructor', () => undefined);\n  def.expose.action('constructor', act);\n  return v => v.el('div');\n} });\n"
  );

  writeFileSync(tsconfig, '{ "compilerOptions": ');
  const badProject = await invoke([entry, '--project', tsconfig, '--target', 'react', '--json']);
  assert.equal(badProject.exitCode, 64);
  assert.equal(badProject.body.diagnostics[0].code, 'PUI_PROJECT_ERROR');
  assert.equal(badProject.body.diagnostics[0].category, 'configuration');
  assert.equal(badProject.body.diagnostics[0].severity, 'error');

  rmSync(tsconfig);
  const hostName = await invoke([entry, '--target', 'web-components', '--json']);
  assert.equal(hostName.exitCode, 2);
  const [diag] = hostName.body.diagnostics;
  assert.equal(diag.code, 'host-name');
  assert.equal(diag.category, 'backend-missing');
  assert.equal(diag.severity, 'info');
  assert.equal(diag.capabilityKey, 'target/web-components/host-name');
  assert.ok('trackingRef' in diag);
  assert.ok(diag.trackingRef === null || typeof diag.trackingRef === 'string');
  assert.ok(Array.isArray(diag.criterion) && diag.criterion.length > 0);
});

test('compile CLI --json error envelopes emit catalog codes with exact public bytes and exit codes', async (t) => {
  async function invoke(args) {
    let stdout = '';
    let stderr = '';
    const exitCode = await runCompileCli(args, {
      stdout: {
        write: (text) => {
          stdout += text;
        },
      },
      stderr: {
        write: (text) => {
          stderr += text;
        },
      },
    });
    assert.equal(stdout, '', `unexpected CLI stdout for ${args.join(' ')}`);
    return { exitCode, body: JSON.parse(stderr) };
  }

  {
    const { exitCode, body } = await invoke(['--json', '--bogus-flag']);
    assert.equal(exitCode, 64);
    assert.equal(body.status, 'error');
    assert.equal(body.diagnostics.length, 1);
    const [d] = body.diagnostics;
    assert.equal(d.code, 'PUI_CLI_USAGE');
    assert.equal(d.category, 'configuration');
    assert.equal(d.severity, 'error');
    assert.equal(d.message, 'Unknown option: --bogus-flag');
    assert.ok(catalogCodes.has(d.code));
  }

  const dir = mkdtempSync(path.join(tmpdir(), 'proto-diag-catalog-cli-'));
  const entry = path.join(dir, 'entry.proto.ts');
  writeFileSync(
    entry,
    "import { definePrototype } from '@proto.ui/core/authoring';\nexport default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'cli-probe', setup() {\n  return v => v.el('div');\n} });\n"
  );
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  {
    const { exitCode, body } = await invoke([
      entry,
      '--project',
      path.join(dir, 'missing-tsconfig.json'),
      '--target',
      'react',
      '--json',
    ]);
    assert.equal(exitCode, 64);
    assert.equal(body.status, 'error');
    assert.equal(body.diagnostics.length, 1);
    const [d] = body.diagnostics;
    assert.equal(d.code, 'PUI_PROJECT_ERROR');
    assert.equal(d.category, 'configuration');
    assert.equal(d.severity, 'error');
    assert.ok(d.message.includes('missing-tsconfig.json'), d.message);
    assert.ok(catalogCodes.has(d.code));
  }

  {
    const { exitCode, body } = await invoke([
      entry,
      '--target',
      'react',
      '--out',
      // A file has no children, so this write fails for every user, root included.
      path.join(entry, 'out.tsx'),
      '--json',
    ]);
    assert.equal(exitCode, 1);
    assert.equal(body.status, 'error');
    assert.equal(body.diagnostics.length, 1);
    const [d] = body.diagnostics;
    assert.equal(d.code, 'PUI_COMPILE_ERROR');
    assert.equal(d.category, 'internal');
    assert.equal(d.severity, 'error');
    assert.ok(d.message.length > 0);
    assert.ok(catalogCodes.has(d.code));
  }
});
