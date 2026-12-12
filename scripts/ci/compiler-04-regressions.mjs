import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import path from 'node:path';

// A regression names the original executable cases. Test locations come from this run,
// so moving a case within its file does not break the link back to its input and oracle.
const archive = [
  {
    id: 'record-initializers',
    criterion: 'C01',
    expected: 'Evaluate every projected or overwritten initializer once, in authored order, or diagnose the effect at its source.',
    file: 'packages/compiler/test/producer-evaluation-provenance.node-test.mjs',
    cases: [
      'an unsupported effectful initializer diagnoses before overwritten property can erase it',
      'an unsupported effectful initializer diagnoses before empty record projection can erase it',
      'an unsupported effectful initializer diagnoses before computed key argument can erase it',
      'an unsupported effectful initializer diagnoses before inline property projection can erase it',
      'record construction evaluates retained, overwritten and projected operands in source order',
    ],
  },
  {
    id: 'token-evaluation',
    criterion: 'C01',
    expected: 'Token folding preserves the number and order of clock reads and never erases a write.',
    file: 'packages/compiler/test/producer-evaluation-provenance.node-test.mjs',
    cases: [
      'static tw tokens retain runtime evaluation through direct argument',
      'static tw tokens retain runtime evaluation through multiple helper arguments',
      'static tw tokens retain runtime evaluation through empty record projection',
      'static tw tokens retain runtime evaluation through overwritten property',
      'static tw tokens retain runtime evaluation through inline property projection',
      'literal and captured static tw arguments stay direct token literals',
      'tw cannot hide an unsupported effectful argument inside a discarded property',
    ],
  },
  {
    id: 'constant-names',
    criterion: 'C01',
    expected: 'Switch and anatomy names may use already evaluated constants. Decline inline computations that would disappear.',
    file: 'packages/compiler/test/producer-evaluation-provenance.node-test.mjs',
    cases: [
      'switch case computations are diagnosed before losing their evaluation for input.kind',
      'switch case computations are diagnosed before losing their evaluation for \'a\'',
      'switch cases accept captured and already evaluated local constants without repeating initializers',
      'anatomy partsOf diagnoses name computations instead of erasing their evaluation',
      'anatomy where diagnoses name computations instead of erasing their evaluation',
      'anatomy indexOfState diagnoses name computations instead of erasing their evaluation',
      'anatomy get diagnoses name computations instead of erasing their evaluation',
      'anatomy call diagnoses name computations instead of erasing their evaluation',
      'anatomy accepts captured and already evaluated local names without repeating initializers',
    ],
  },
  {
    id: 'focus-configuration',
    criterion: 'C01',
    expected: 'Focus reaches the real host element and consumes configuration operands once, even when projected away.',
    file: 'packages/compiler/test/producer-evaluation-provenance.node-test.mjs',
    cases: [
      'focusSelf preserves computed inline configuration evaluation',
      'focusSelf preserves overwritten inline configuration evaluation',
      'focusSelf preserves projected inline configuration evaluation',
      'focusSelf preserves literal configuration evaluation',
      'focusSelf preserves captured configuration evaluation',
      'focusSelf preserves already evaluated local configuration evaluation',
    ],
  },
  {
    id: 'context-origin',
    criterion: 'C01',
    expected: 'Only author bindings and their aliases can perform context operations. A type assertion cannot create a capability.',
    file: 'packages/compiler/test/producer-evaluation-provenance.node-test.mjs',
    cases: [
      'ordinary ReadContext object does not acquire a Proto capability by its type name',
      'ordinary ActionContext object does not acquire a Proto capability by its type name',
      'ordinary TaskContext object does not acquire a Proto capability by its type name',
      'ordinary InputReadContext object does not acquire a Proto capability by its type name',
      'ordinary Renderer object does not acquire a Proto capability by its type name',
      'an assertion of the genuine Context type cannot turn a fake object into a capability',
      'an ordinary data type named ReadContext remains an ordinary function argument',
      'genuine Context aliases and multiple forwarded Context parameters preserve function behavior',
      'ordinary object result cannot acquire task.await by its member name',
      'ordinary object discarded result cannot acquire task.await by its member name',
      'asserted genuine TaskContext cannot acquire task.await by its member name',
      'actual task Context aliases await the declared operation and retain read/write behavior',
    ],
  },
  {
    id: 'hook-installation',
    criterion: 'C01',
    expected: 'Aliases install once per owner. Independent declarations with the same name cannot collapse into one hook.',
    file: 'packages/compiler/test/producer-hook-identity.node-test.mjs',
    cases: [
      'different hooks with one public name decline: independent declarations',
      'different hooks with one public name decline: fresh declarations from one factory site',
      'different hooks with one public name decline: separate declarations using one specification object',
      'different hooks with one public name decline: a distinct declaration reached during installation',
      'different hooks with one public name decline: separate resolved modules',
      'a repeated in-progress call to the same declaration remains a recursion diagnostic',
      'distinct hook names preserve both declarations',
      'aliases, re-exports and nested calls install once while component instances retain independent state',
    ],
  },
  {
    id: 'host-identifiers',
    criterion: 'C01',
    expected: 'Keep distinct React slots and task names. Rust literals preserve original scalars and reject malformed text.',
    file: 'packages/compiler/test/target-representation.node-test.mjs',
    cases: [
      'React keeps hook state identities and legal task names through execution, cancellation and retirement',
      'actual GPUI-generated string functions preserve backslashes, controls and Unicode under rustc',
      'GPUI diagnoses unpaired UTF-16 rather than replacing it or emitting invalid Rust',
    ],
  },
  {
    id: 'host-listener-errors',
    criterion: 'C01',
    expected: 'A listener exception cannot undo a committed write or discard later deliveries.',
    file: 'packages/compiler/test/listener-errors-web.node-test.mjs',
    cases: [
      'public listener exceptions follow the host dispatch boundary without undoing commit or later delivery',
    ],
  },
  {
    id: 'flutter-lifetime',
    criterion: 'C01',
    expected: 'Release every acquired resource, preserve signed-zero changes, initialize text and publish task fields in order in the SDK.',
    file: 'packages/compiler/test/flutter-segments.node-test.mjs',
    cases: [
      'Flutter executes atomic actions, owned tasks, observers and native outcomes in the real SDK',
    ],
  },
  {
    id: 'conditional-joins',
    criterion: 'C01',
    expected: 'After an interleaved action, each optional await resumes the reference trace with fresh state.',
    file: 'packages/compiler/test/structured-interleaving.node-test.mjs',
    cases: [
      'conditional task joins preserve independent reference traces under public-action interleaving',
    ],
  },
  {
    id: 'suspension-suffix',
    criterion: 'C01',
    expected: 'A conditional suspension shares its continuation and retains pending effects in the generated Rust consumer.',
    file: 'packages/compiler/test/gpui-continuations.node-test.mjs',
    cases: [
      'GPUI optional awaits have shared linear continuations, including nested pending effects',
    ],
  },
  {
    id: 'lexical-exits',
    criterion: 'C01',
    expected: 'No dead caller tail is executed. Incomplete matches retain fallthrough and complete matches prune it.',
    file: 'packages/compiler/test/unreachable-segments.node-test.mjs',
    cases: [
      'live occurrence copying prunes nested return/fail tails in root and child bodies',
      'only a fully covered checked match domain makes the following tail unreachable',
      'partial match fallthrough retains its helper and executes, while exhaustive matches omit dead helpers',
    ],
  },
  {
    id: 'native-ownership',
    criterion: 'C01',
    expected: 'Do not move one expression occurrence twice, shadow continuation parameters or publish an aborted segment.',
    file: 'packages/compiler/test/native-semantics.node-test.mjs',
    cases: [
      'GPUI carry bindings do not shadow the continuation parameters they read',
      'Flutter realizes effectful transactions through the shared commit boundary',
      'incomplete presence and tagged matches preserve their fallthrough continuation',
      'large helpers and early returns retain caller continuation and transaction failure',
      'shared expression objects become distinct occurrences before native last-use analysis',
      'emitted Rust ownership and continuation carry fragments compile and preserve distinct values',
    ],
  },
  {
    id: 'commit-operands',
    criterion: 'C01',
    expected: 'A prepared operand is confined to its matching publication guard, with its original arity and type.',
    file: 'packages/compiler/test/effect-slot-validation.node-test.mjs',
    cases: [
      'lexical helper exits are admitted only after expansion and end their own scope',
      'an inline action scope cannot suspend or be introduced in a pure behavior',
      'fixed slots type their prepared operands inside the matching committed guard',
      'slot declarations belong to one behavior entry and have checked identities and types',
      'preparation checks operand arity and types before target printing',
      'a prepared operand cannot escape or borrow a different effect guard',
      'the checked pass boundary admits scopes at expansion and slots only at realization',
    ],
  },
  {
    id: 'call-site-order',
    criterion: 'C02',
    expected: 'Evaluate the callee before arguments, preserve the receiver and only take the selected arm. The first failure wins.',
    file: 'packages/compiler/test/producer-evaluation-provenance.node-test.mjs',
    cases: [
      'projected index cannot erase an earlier clock read or failure',
      'computed callee cannot erase an earlier clock read or failure',
      'returned callee cannot erase an earlier clock read or failure',
      'bound lookups, short circuiting and conditional arguments preserve the JavaScript trace',
    ],
  },
  {
    id: 'setup-receivers',
    criterion: 'C02',
    expected: 'Resolve a member once. A missing receiver fails before argument evaluation while a non-callable reference fails after it.',
    file: 'packages/compiler/test/setup-run.node-test.mjs',
    cases: [
      'setup member calls retain their receiver through parentheses and type wrappers',
      'setup resolves a member once before arguments and retains the selected function',
      'setup evaluates arguments before rejecting a non-callable direct reference',
      'setup rejects a missing member receiver before evaluating arguments',
      'setup preserves super and private method receivers',
      'a parenthesized optional member evaluates arguments after its chain short-circuits',
    ],
  },
  {
    id: 'switch-control',
    criterion: 'C02',
    expected: 'Execute JavaScript fallthrough and default selection. An unsupported break must produce a diagnostic.',
    file: 'packages/compiler/test/source-switch.node-test.mjs',
    cases: [
      'source switch selection, default, break and fallthrough execute like ordinary JavaScript',
      'a conditional break is diagnosed rather than turned into a different branch',
    ],
  },
  {
    id: 'factory-captures',
    criterion: 'C03',
    expected: 'The re-exported closure returns 11 and the second factory returns 22 even when a caller parameter shadows both.',
    file: 'packages/compiler/test/producer-evaluation-provenance.node-test.mjs',
    cases: [
      're-exported factory closures preserve shorthand captures despite a shadowing parameter',
    ],
  },
  {
    id: 'numeric-prelude-bindings',
    criterion: 'C03',
    expected: 'Reject ambient declarations without a value. Read the prelude constants and a same-named action argument from their own bindings.',
    file: 'packages/compiler/test/producer-evaluation-provenance.node-test.mjs',
    cases: [
      "a module's ambient NaN cannot supply the prelude value",
      "a module's ambient Infinity cannot supply the prelude value",
      'numeric prelude constants and same-named action parameters keep distinct values',
    ],
  },
  {
    id: 'renderer-identity',
    criterion: 'C03',
    expected: 'Each factory retains its own tag and text. Capture signed zero and NaN without substitution.',
    file: 'packages/compiler/test/producer-fail-closed.node-test.mjs',
    cases: [
      'recorded closure values preserve NaN, negative zero and distinct factory calls',
      'render helper factories retain their separate captured tag and text values',
    ],
  },
  {
    id: 'authored-first-render',
    criterion: 'C03',
    expected: 'Compare the emitted first render with ordinary authoring execution, including erased this parameters and independent closures.',
    file: 'packages/compiler/test/differential.node-test.mjs',
    cases: [
      'the compiled first render matches the reference run, or the compiler declines',
    ],
  },
  {
    id: 'checked-calls',
    criterion: 'C04',
    expected: 'Reject a missing argument before returning IR. A default cannot read a shadowing caller binding.',
    file: 'packages/compiler/test/producer-fail-closed.node-test.mjs',
    cases: [
      'a malformed helper call is diagnosed at its authored use before any target runs',
      'a default that reads an earlier parameter cannot capture a same-named caller binding',
    ],
  },
  {
    id: 'checked-references',
    criterion: 'C04',
    expected: 'Reject invalid references, branch-local escapes, mismatched domains and incomplete returns before emission.',
    file: 'packages/compiler/test/strict-ir-validation.node-test.mjs',
    cases: [
      'unknown ref references fail before code generation',
      'unknown prop references fail before code generation',
      'unknown state references fail before code generation',
      'unknown capture references fail before code generation',
      'unknown context references fail before code generation',
      'unknown derived references fail before code generation',
      'unknown expression calls, statement calls, signals and views are rejected',
      'a branch keeps sequential locals and does not leak them into siblings or the parent',
      'conditions, signals and arithmetic obey their declared value domains',
      'return types and all successful return paths are verified',
    ],
  },
  {
    id: 'extern-contract',
    criterion: 'C05',
    expected: 'Reject a surplus operand, unknown target, incorrect phase, wrong lifetime or synchronous operation at an await.',
    file: 'packages/compiler/test/producer-evaluation-provenance.node-test.mjs',
    cases: [
      'an asserted await cannot drop an argument outside the extern tuple',
      'an awaited extern never silently rewrites its contract: unknown target among valid targets',
      'an awaited extern never silently rewrites its contract: wrong phase',
      'an awaited extern never silently rewrites its contract: wrong lifetime',
      'an awaited extern never silently rewrites its contract: synchronous command',
    ],
  },
  {
    id: 'retained-operands',
    criterion: 'C05',
    expected: 'Preserve void evaluation, renderer declarations, SVG children and clock and write arity. Valid wrappers remain callable.',
    file: 'packages/compiler/test/producer-fail-closed.node-test.mjs',
    cases: [
      'void cannot erase an observable initializer when options are omitted',
      'an unsupported renderer binding cannot silently discard its initializer',
      'an extra svg argument cannot silently disappear',
      'extra clock operands cannot disappear when the call is asserted',
      'an omitted write value is a diagnostic, not an undefined expression',
      'a literal void operand can still denote absent options and children',
      'transparent wrappers retain the clock, write and SVG operations at valid arity',
    ],
  },
  {
    id: 'declaration-refusal',
    criterion: 'C05',
    expected: 'Invalid options and declarations cannot silently become defaults. Preserve explicit false, empty and valid values.',
    file: 'packages/compiler/test/producer-fail-closed.node-test.mjs',
    cases: [
      'a runtime tag never silently becomes div',
      'an unsupported literal tag does not enter portable IR',
      'the native sentinel requires its renderer operation',
      'unknown el options fail despite an any assertion',
      'unknown undefined el options are not silently discarded',
      'unknown captured render options are checked',
      'onMounted does not become onUnmounted',
      'lifecycle rejects a non-action instead of omitting it',
      'unknown prop types never become string',
      'unknown property schema fields are diagnosed',
      'a capability does not ignore another capability option',
      'a capability callback cannot be forged with any',
      'unknown context operations do not disappear',
      'unknown expose operations do not disappear',
      'same-named methods do not manufacture a renderer capability',
      'a non-text accessible role is not silently removed',
      'an undefined accessible role is not an omitted declaration',
      'an undefined accessible name is not an omitted declaration',
      'content naming rejects extra arguments',
      'an unknown accessible state key is diagnosed',
      'accessible states reject a read handle of the wrong type',
      'accessible states require the declared read handle',
      'an unknown accessible action key is not treated as activate',
      'accessible actions reject a plain callback',
      'accessible actions require a zero-argument action',
      'accessible actions require a unit result',
      'accessible actions reject a missing handle',
      'control label targets reject a pure read handle',
      'control label targets reject undefined handles',
      'control label naming does not coerce text to true',
      'control label activation does not coerce numbers to false',
      'control labels require both declared boolean options',
      'control labels reject unknown options even when undefined',
      'control labels require a plain options record',
      'focus configuration rejects unknown options even when undefined',
      'focus configuration requires its disabled input',
      'focus configuration rejects a text disabled value',
      'positioning rejects a viewport point with only one coordinate',
      'trait declarations retain valid roles, typed reads and nominal action handles',
      'label false values and an explicit empty accessible name remain meaningful',
      'focus scope keeps its optional configuration defaults',
      'positioning retains both viewport coordinates',
      'constant captured tags resolve to their own value',
      'lifecycle registrations retain their declared phase',
      'action return types are inferred from the actual callback',
    ],
  },
  {
    id: 'setup-isolation',
    criterion: 'C06',
    expected: 'Each compilation initializes one module graph. Preserve the primary throw and reject data changes after a captured read.',
    file: 'packages/compiler/test/setup-run.node-test.mjs',
    cases: [
      'promise cleanup preserves a primary throw and restores the enclosing setup phase',
      'each compilation gets fresh module state while imports within one run share it',
      'restoring setup data cannot hide a different captured read',
    ],
  },
  {
    id: 'setup-environment',
    criterion: 'C06',
    expected: 'Refuse machine-dependent operations and observed changes even when restored. Repeated reads of unchanged data remain valid.',
    file: 'packages/compiler/test/producer.node-test.mjs',
    cases: [
      'setup capture rejects restored changes through a direct array',
      'setup capture rejects restored changes through a nested array with unchanged parent properties',
      'setup capture rejects restored changes through an inherited array',
      'setup capture rejects restored changes through an author catch around the capture',
      'setup capture accepts unchanged data shared by multiple branches and callbacks',
      'setup reaches only values of its own realm, and what depends on the machine refuses',
    ],
  },
  {
    id: 'converging-actions',
    criterion: 'C07',
    expected: 'At depths 4, 12 and 20 emission grows linearly. Both paths resume the caller once and failures publish nothing.',
    file: 'packages/compiler/test/semantic-segments-web.node-test.mjs',
    cases: [
      'converging action calls keep one emitted body per branch depth',
      'the web targets execute shared helper, failure, publication and task traces',
    ],
  },
  {
    id: 'control-flow-size',
    criterion: 'C07',
    expected: 'Grow with statements and effect slots, not paths. Eight thousand writes complete without recursive list overflow.',
    file: 'packages/compiler/test/structured-control-flow.node-test.mjs',
    cases: [
      'independent conditions keep one common suffix on all six printers',
      'eight thousand flat writes compile without a recursive-list stack overflow',
      'conditional effects have bounded storage and a late failure never creates a commit',
    ],
  },
  {
    id: 'late-parameter',
    criterion: 'C07',
    expected: 'A parameter survives 2048 optional suspensions until first use. Release a dead condition at the final join.',
    file: 'packages/compiler/test/analysis-traversal.node-test.mjs',
    cases: [
      'long conditional tasks carry the original parameter up to its first read',
      'task plans retain first-use carries through sequential awaits, if arms and match arms',
    ],
  },
  {
    id: 'setup-and-purity',
    criterion: 'C08',
    expected: 'The final spread selects the active setup. Resolve the concrete overloaded implementation behind a typed alias.',
    file: 'packages/compiler/test/frontend.node-test.mjs',
    cases: [
      'only the last bound setup owns persistent writes through reexports and shorthand',
      'a typed derivation and an overload use their concrete bodies across module aliases',
    ],
  },
  {
    id: 'input-purity',
    criterion: 'C08',
    expected: 'A checked pure overload is admitted. A clock read in the same implementation is rejected at its own source.',
    file: 'packages/compiler/test/input-response.node-test.mjs',
    cases: [
      'input purity follows the overloaded implementation even through a typed alias',
    ],
  },
];

/** Called after complete file summaries have been reconciled with the selected inventory. */
export function regressionArchive(events, root, groups = archive) {
  const directory = realpathSync(root);
  const slots = new Map();
  const ids = new Set();
  const key = (file, name) => `${file}\0${name}`;
  for (const { id, file, cases } of groups) {
    assert.ok(!ids.has(id) && cases.length > 0, `Empty or duplicate regression group ${id}`);
    ids.add(id);
    for (const name of cases) {
      const identity = key(file, name);
      assert.ok(!slots.has(identity), `Duplicate regression case ${file} / ${name}`);
      slots.set(identity, null);
    }
  }
  for (const { type, data } of events) {
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    if (data.nesting !== 0 || !data.file) continue;
    const file = path.relative(directory, data.file).replaceAll('\\', '/');
    const identity = key(file, data.name);
    if (!slots.has(identity)) continue;
    assert.ok(
      type === 'test:pass' && data.details?.type === 'test' && !data.skip && !data.todo &&
        data.entryFile === data.file && Number.isInteger(data.line) && data.line > 0,
      `Regression did not run successfully in its original file: ${file} / ${data.name}`
    );
    assert.equal(slots.get(identity), null, `Ambiguous regression result: ${file} / ${data.name}`);
    slots.set(identity, { name: data.name, line: data.line, column: data.column });
  }
  return groups.map(({ cases, ...group }) => ({
    ...group,
    cases: cases.map((name) => {
      const observed = slots.get(key(group.file, name));
      assert.ok(observed, `Missing regression ${group.id}: ${group.file} / ${name}`);
      return observed;
    }),
  }));
}
