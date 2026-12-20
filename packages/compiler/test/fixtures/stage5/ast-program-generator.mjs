// C47: Deterministic seeded TypeScript-AST generator for well-typed valid Proto 0.4 programs
// and strictly separated explicit-rejection negative programs.
//
// Every generated .proto.ts module is synthesized strictly as a TypeScript AST via ts.factory
// and printed with printFile() — zero string-concatenation program templates.
import ts from 'typescript';
import {
  call,
  factory as f,
  identifier as id,
  member,
  printFile,
  property,
  readonlyArray,
  readonlyField,
  sourceFile,
} from '../../../src/emit/typescript-ast.ts';
import { numberBits } from '../../../src/ir.ts';
import {
  createReplayRecord,
  createRng,
  deepSame,
  protoStructuralEquals,
} from './prng.mjs';

const AUTH_SPECIFIER = '@proto.ui/core/authoring';

// --- Reusable TypeScript AST builders ---

const numLit = (value) => {
  if (Number.isNaN(value)) {
    return f.createBinaryExpression(
      f.createNumericLiteral(0),
      ts.SyntaxKind.SlashToken,
      f.createNumericLiteral(0)
    );
  }
  if (value === Infinity) return id('Infinity');
  if (value === -Infinity) {
    return f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, id('Infinity'));
  }
  if (value < 0 || Object.is(value, -0)) {
    return f.createPrefixUnaryExpression(
      ts.SyntaxKind.MinusToken,
      f.createNumericLiteral(Math.abs(value))
    );
  }
  return f.createNumericLiteral(value);
};

const boolLit = (value) => (value ? f.createTrue() : f.createFalse());
const strLit = (value) => f.createStringLiteral(value);
const constDecl = (name, init, typeNode) =>
  f.createVariableStatement(
    undefined,
    f.createVariableDeclarationList(
      [f.createVariableDeclaration(id(name), undefined, typeNode, init)],
      ts.NodeFlags.Const
    )
  );
const exprStmt = (expr) => f.createExpressionStatement(expr);
const block = (stmts) => f.createBlock(stmts, true);
const param = (name, typeNode) =>
  f.createParameterDeclaration(undefined, undefined, id(name), undefined, typeNode);
const arrow = (params, body, returnType, isAsync = false) =>
  f.createArrowFunction(
    isAsync ? [f.createModifier(ts.SyntaxKind.AsyncKeyword)] : undefined,
    undefined,
    params,
    returnType,
    undefined,
    body
  );
const typeRef = (name, typeArgs) => f.createTypeReferenceNode(id(name), typeArgs);
const kwType = (kind) => f.createKeywordTypeNode(kind);
const NUM_T = () => kwType(ts.SyntaxKind.NumberKeyword);
const STR_T = () => kwType(ts.SyntaxKind.StringKeyword);
const BOOL_T = () => kwType(ts.SyntaxKind.BooleanKeyword);
const VOID_T = () => kwType(ts.SyntaxKind.VoidKeyword);

const importAuthoring = (values, types = []) => {
  const specifiers = [
    ...values.map((name) => f.createImportSpecifier(false, undefined, id(name))),
    ...types.map((name) => f.createImportSpecifier(true, undefined, id(name))),
  ];
  return f.createImportDeclaration(
    undefined,
    f.createImportClause(false, undefined, f.createNamedImports(specifiers)),
    strLit(AUTH_SPECIFIER)
  );
};

const callWithTypes = (callee, typeArgs, args) => f.createCallExpression(callee, typeArgs, args);

const binOpToken = {
  '+': ts.SyntaxKind.PlusToken,
  '-': ts.SyntaxKind.MinusToken,
  '*': ts.SyntaxKind.AsteriskToken,
  '/': ts.SyntaxKind.SlashToken,
  '%': ts.SyntaxKind.PercentToken,
  '===': ts.SyntaxKind.EqualsEqualsEqualsToken,
  '!==': ts.SyntaxKind.ExclamationEqualsEqualsToken,
  '<': ts.SyntaxKind.LessThanToken,
  '<=': ts.SyntaxKind.LessThanEqualsToken,
  '>': ts.SyntaxKind.GreaterThanToken,
  '>=': ts.SyntaxKind.GreaterThanEqualsToken,
  '&&': ts.SyntaxKind.AmpersandAmpersandToken,
  '||': ts.SyntaxKind.BarBarToken,
};

// --- Expression AST + pure evaluator (shared by Archetype A, C49 metamorphic, C50 minimizer) ---

const NUM_OPS = ['+', '-', '*'];
const CMP_OPS = ['===', '!==', '<', '<=', '>', '>='];
const UNICODE_SAMPLES = Object.freeze([
  '',
  'alpha',
  'Cafe\u0301',
  '\u00e9',
  'e\u0301',
  '\u96ea',
  '\u{1F680}',
  'a\u0000b',
]);
const BINARY64_EDGES = Object.freeze([0, -0, 1, -1, 0.5, -2.25, 42, Number.MAX_SAFE_INTEGER]);

export function generateNumExpr(rng, depth, vars) {
  if (depth <= 0 || rng.bool(1, 3)) {
    if (vars.length > 0 && rng.bool(2, 3)) {
      return { kind: 'var', name: rng.pick(vars) };
    }
    return { kind: 'num', value: rng.range(-4, 4) };
  }
  const op = rng.pick(NUM_OPS);
  return {
    kind: 'bin',
    op,
    left: generateNumExpr(rng, depth - 1, vars),
    right: generateNumExpr(rng, depth - 1, vars),
  };
}

export function generateBoolExpr(rng, numVars) {
  const op = rng.pick(CMP_OPS);
  const left = generateNumExpr(rng, 1, numVars);
  const right = generateNumExpr(rng, 1, numVars);
  const base = { kind: 'cmp', op, left, right };
  if (rng.bool(1, 3)) {
    return { kind: 'not', expr: base };
  }
  return base;
}

export function evalNumExpr(expr, env) {
  switch (expr.kind) {
    case 'num':
      return expr.value;
    case 'var':
      return env[expr.name];
    case 'neg':
      return -evalNumExpr(expr.expr, env);
    case 'bin': {
      const l = evalNumExpr(expr.left, env);
      const r = evalNumExpr(expr.right, env);
      if (expr.op === '+') return l + r;
      if (expr.op === '-') return l - r;
      if (expr.op === '*') return l * r;
      if (expr.op === '/') return l / r;
      if (expr.op === '%') return l % r;
      throw new Error(`Unknown numeric op ${expr.op}`);
    }
    default:
      throw new Error(`Unknown num expr kind ${expr.kind}`);
  }
}

export function evalBoolExpr(expr, env) {
  switch (expr.kind) {
    case 'bool':
      return expr.value;
    case 'not':
      return !evalBoolExpr(expr.expr, env);
    case 'cmp': {
      const l = evalNumExpr(expr.left, env);
      const r = evalNumExpr(expr.right, env);
      if (expr.op === '===') return l === r;
      if (expr.op === '!==') return l !== r;
      if (expr.op === '<') return l < r;
      if (expr.op === '<=') return l <= r;
      if (expr.op === '>') return l > r;
      if (expr.op === '>=') return l >= r;
      throw new Error(`Unknown cmp op ${expr.op}`);
    }
    case 'logic': {
      const l = evalBoolExpr(expr.left, env);
      const r = evalBoolExpr(expr.right, env);
      return expr.op === '&&' ? l && r : l || r;
    }
    default:
      throw new Error(`Unknown bool expr kind ${expr.kind}`);
  }
}

function lowerNumExprTs(expr, resolveVar) {
  switch (expr.kind) {
    case 'num':
      return numLit(expr.value);
    case 'var':
      return resolveVar(expr.name);
    case 'neg':
      return f.createPrefixUnaryExpression(
        ts.SyntaxKind.MinusToken,
        f.createParenthesizedExpression(lowerNumExprTs(expr.expr, resolveVar))
      );
    case 'bin':
      return f.createParenthesizedExpression(
        f.createBinaryExpression(
          lowerNumExprTs(expr.left, resolveVar),
          binOpToken[expr.op],
          lowerNumExprTs(expr.right, resolveVar)
        )
      );
    default:
      throw new Error(`Unsupported num expr ${expr.kind}`);
  }
}

function lowerBoolExprTs(expr, resolveVar) {
  switch (expr.kind) {
    case 'bool':
      return boolLit(expr.value);
    case 'not':
      return f.createPrefixUnaryExpression(
        ts.SyntaxKind.ExclamationToken,
        f.createParenthesizedExpression(lowerBoolExprTs(expr.expr, resolveVar))
      );
    case 'cmp':
      return f.createParenthesizedExpression(
        f.createBinaryExpression(
          lowerNumExprTs(expr.left, resolveVar),
          binOpToken[expr.op],
          lowerNumExprTs(expr.right, resolveVar)
        )
      );
    case 'logic':
      return f.createParenthesizedExpression(
        f.createBinaryExpression(
          lowerBoolExprTs(expr.left, resolveVar),
          binOpToken[expr.op],
          lowerBoolExprTs(expr.right, resolveVar)
        )
      );
    default:
      throw new Error(`Unsupported bool expr ${expr.kind}`);
  }
}

// ============================================================================
// Archetype A: Values, Branches (if + match), Staged Writes, Read-Your-Writes,
// Observers, External Effects, Re-entry, and Direct-IR Rollback/Fail
// ============================================================================

export function generateValuesBranchesSpec(seed, index = 0) {
  const rng = createRng(seed);
  const initialCount = rng.pick([0, 1, -2, 3]);
  const initialSecond = rng.pick([0, 2, -1]);
  const initialTag = rng.pick(['init', '\u96ea', 'Cafe\u0301', '']);
  const queryFold = rng.pick(['cafe', '\u96ea', 'a']);
  const branchThreshold = rng.range(-2, 4);
  const scoreExpr = generateNumExpr(rng, 2, ['count', 'second']);
  const branchCond = generateBoolExpr(rng, ['count', 'delta']);
  const thenDeltaExpr = generateNumExpr(rng, 1, ['count', 'delta']);
  const elseDeltaExpr = generateNumExpr(rng, 1, ['second', 'delta']);
  const listBaseline = [rng.range(-2, 2), rng.range(1, 5)];

  const spec = {
    archetype: 'values-branches-actions',
    seed: seed >>> 0,
    index,
    publicName: `Stage5Values${index}`,
    protoName: `stage5-values-${index}`,
    initialCount,
    initialSecond,
    initialTag,
    queryFold,
    branchThreshold,
    scoreExpr,
    branchCond,
    thenDeltaExpr,
    elseDeltaExpr,
    listBaseline,
    // Structural knobs used by C49 metamorphic transforms & C50 minimizer:
    options: {
      ids: {
        props: 'props',
        count: 'count',
        second: 'second',
        tag: 'tag',
        flag: 'flag',
        log: 'log',
        score: 'score',
        recordSame: 'recordSame',
        listSame: 'listSame',
        foldedMatch: 'foldedMatch',
        matchTag: 'matchTag',
        caption: 'caption',
        changed: 'changed',
        onCount: 'onCount',
        onPair: 'onPair',
        onScore: 'onScore',
        step: 'step',
        setScalar: 'setScalar',
        setTag: 'setTag',
        reset: 'reset',
        helper: 'computeScore',
        delta: 'delta',
        piece: 'piece',
        nextCount: 'nextCount',
      },
      useHelper: true,
      invertBranch: false,
      reorderIndependentWrites: false,
      wrapViewElement: false,
      enableObservers: true,
      enableObserverPair: true,
      enableObserverScore: true,
      enableSecondWrite: true,
      enableSignal: true,
      enableReadYourWrites: true,
      enableMatchStep: true,
      enableListCheck: true,
      enableRecordCheck: true,
      enableUnicodeCheck: true,
      swapBranchesBug: false,
      reorderDependentBug: false,
      swapObserversBug: false,
    },
  };

  // Deterministic schedule exercising binary64, Unicode, branches, match, observers, and reentry
  const schedule = [
    { kind: 'action', name: 'step', args: [rng.pick([1, 2, -1]), rng.pick(['a', '\u96ea'])] },
    {
      kind: 'action',
      name: 'step',
      args: [rng.pick([-2, 0, 3]), rng.pick(['\u{1F680}', 'e\u0301'])],
    },
    { kind: 'action', name: 'setScalar', args: [rng.pick(BINARY64_EDGES)] },
    { kind: 'action', name: 'setTag', args: [rng.pick(UNICODE_SAMPLES)] },
    { kind: 'action', name: 'step', args: [rng.pick([1, -1, 2]), 'ok'] },
    { kind: 'action', name: 'setScalar', args: [-0] },
    { kind: 'action', name: 'setScalar', args: [0] },
    { kind: 'action', name: 'reset', args: [] },
    { kind: 'action', name: 'step', args: [2, 'end'] },
  ];

  return { spec, schedule };
}

export function emitValuesBranchesSource(spec) {
  const { ids } = spec.options;
  const opt = spec.options;
  const stmts = [];

  const needsEquals = opt.enableRecordCheck || opt.enableListCheck;
  const importVals = ['definePrototype'];
  if (needsEquals) importVals.push('equals');
  const importTypes = opt.enableMatchStep ? ['Result'] : [];
  stmts.push(importAuthoring(importVals, importTypes));

  // type Pair = { readonly a: number; readonly b: string };
  if (opt.enableRecordCheck) {
    stmts.push(
      f.createTypeAliasDeclaration(
        undefined,
        id('Pair'),
        undefined,
        f.createTypeLiteralNode([readonlyField('a', NUM_T()), readonlyField('b', STR_T())])
      )
    );
  }

  // Optional pure helper function: computeScore(count: number, second: number): number
  if (opt.useHelper) {
    const bodyExpr = lowerNumExprTs(spec.scoreExpr, (name) =>
      id(name === 'count' ? 'cVal' : 'sVal')
    );
    stmts.push(
      f.createFunctionDeclaration(
        undefined,
        undefined,
        id(ids.helper),
        undefined,
        [param('cVal', NUM_T()), param('sVal', NUM_T())],
        NUM_T(),
        block([f.createReturnStatement(bodyExpr)])
      )
    );
  }

  // Helper to build `read.get(handle)` / `run.get(handle)`
  const getCall = (ctx, handleName) => call(member(id(ctx), 'get'), [id(handleName)]);
  const setCall = (ctx, handleName, valExpr) =>
    exprStmt(call(member(id(ctx), 'set'), [id(handleName), valExpr]));

  const setupBody = [];

  // def.props.define({ seedOffset: { type: 'number', default: 0 } })
  setupBody.push(
    constDecl(
      ids.props,
      call(member(member(id('def'), 'props'), 'define'), [
        f.createObjectLiteralExpression([
          property(
            'seedOffset',
            f.createObjectLiteralExpression([
              property('type', strLit('number')),
              property('default', numLit(0)),
            ])
          ),
        ]),
      ])
    )
  );

  // States
  setupBody.push(
    constDecl(
      ids.count,
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [NUM_T()],
        [
          strLit('count'),
          f.createObjectLiteralExpression([
            property(
              'initialize',
              arrow(
                [param('read')],
                f.createBinaryExpression(
                  numLit(spec.initialCount),
                  ts.SyntaxKind.PlusToken,
                  call(member(id('read'), 'get'), [member(id(ids.props), 'seedOffset')])
                )
              )
            ),
          ]),
        ]
      )
    )
  );
  setupBody.push(
    constDecl(
      ids.second,
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [NUM_T()],
        [
          strLit('second'),
          f.createObjectLiteralExpression([
            property('initialize', arrow([], numLit(spec.initialSecond))),
          ]),
        ]
      )
    )
  );
  setupBody.push(
    constDecl(
      ids.tag,
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [STR_T()],
        [
          strLit('tag'),
          f.createObjectLiteralExpression([
            property('initialize', arrow([], strLit(spec.initialTag))),
          ]),
        ]
      )
    )
  );
  setupBody.push(
    constDecl(
      ids.flag,
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [BOOL_T()],
        [
          strLit('flag'),
          f.createObjectLiteralExpression([property('initialize', arrow([], boolLit(false)))]),
        ]
      )
    )
  );
  setupBody.push(
    constDecl(
      ids.log,
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [STR_T()],
        [
          strLit('log'),
          f.createObjectLiteralExpression([property('initialize', arrow([], strLit('')))]),
        ]
      )
    )
  );

  // Derived: score
  const scoreBody = opt.useHelper
    ? call(id(ids.helper), [getCall('read', ids.count), getCall('read', ids.second)])
    : lowerNumExprTs(spec.scoreExpr, (name) =>
        getCall('read', name === 'count' ? ids.count : ids.second)
      );
  setupBody.push(
    constDecl(
      ids.score,
      callWithTypes(
        member(id('def'), 'derive'),
        [NUM_T()],
        [strLit('score'), arrow([param('read')], scoreBody)]
      )
    )
  );

  // Derived: recordSame (structural equals on Pair record)
  if (opt.enableRecordCheck) {
    setupBody.push(
      constDecl(
        ids.recordSame,
        callWithTypes(
          member(id('def'), 'derive'),
          [BOOL_T()],
          [
            strLit('recordSame'),
            arrow(
              [param('read')],
              block([
                constDecl(
                  'leftPair',
                  f.createObjectLiteralExpression([
                    property('a', getCall('read', ids.count)),
                    property('b', getCall('read', ids.tag)),
                  ]),
                  typeRef('Pair')
                ),
                constDecl(
                  'rightPair',
                  f.createObjectLiteralExpression([
                    property('a', getCall('read', ids.count)),
                    property('b', getCall('read', ids.tag)),
                  ]),
                  typeRef('Pair')
                ),
                f.createReturnStatement(call(id('equals'), [id('leftPair'), id('rightPair')])),
              ])
            ),
          ]
        )
      )
    );
  }

  // Derived: listSame (structural equals on readonly number[])
  if (opt.enableListCheck) {
    setupBody.push(
      constDecl(
        ids.listSame,
        callWithTypes(
          member(id('def'), 'derive'),
          [BOOL_T()],
          [
            strLit('listSame'),
            arrow(
              [param('read')],
              block([
                constDecl(
                  'curList',
                  f.createArrayLiteralExpression([
                    getCall('read', ids.count),
                    getCall('read', ids.second),
                  ]),
                  readonlyArray(NUM_T())
                ),
                constDecl(
                  'baseList',
                  f.createArrayLiteralExpression(spec.listBaseline.map((n) => numLit(n))),
                  readonlyArray(NUM_T())
                ),
                f.createReturnStatement(call(id('equals'), [id('curList'), id('baseList')])),
              ])
            ),
          ]
        )
      )
    );
  }

  // Derived: foldedMatch (Unicode UTF-16 exact scalar equality: composed vs decomposed vs astral vs CJK)
  if (opt.enableUnicodeCheck) {
    setupBody.push(
      constDecl(
        ids.foldedMatch,
        callWithTypes(
          member(id('def'), 'derive'),
          [BOOL_T()],
          [
            strLit('foldedMatch'),
            arrow(
              [param('read')],
              f.createBinaryExpression(
                f.createBinaryExpression(
                  f.createBinaryExpression(
                    getCall('read', ids.tag),
                    ts.SyntaxKind.EqualsEqualsEqualsToken,
                    strLit('\u00e9')
                  ),
                  ts.SyntaxKind.BarBarToken,
                  f.createBinaryExpression(
                    getCall('read', ids.tag),
                    ts.SyntaxKind.EqualsEqualsEqualsToken,
                    strLit('\u{1F680}')
                  )
                ),
                ts.SyntaxKind.BarBarToken,
                f.createBinaryExpression(
                  getCall('read', ids.tag),
                  ts.SyntaxKind.EqualsEqualsEqualsToken,
                  strLit('\u96ea')
                )
              )
            ),
          ]
        )
      )
    );
  }

  // Derived: matchTag (tagged union Result<number, string> + match via if/switch)
  if (opt.enableMatchStep) {
    setupBody.push(
      constDecl(
        ids.matchTag,
        callWithTypes(
          member(id('def'), 'derive'),
          [STR_T()],
          [
            strLit('matchTag'),
            arrow(
              [param('read')],
              block([
                constDecl(
                  'outcome',
                  f.createConditionalExpression(
                    f.createBinaryExpression(
                      getCall('read', ids.count),
                      ts.SyntaxKind.GreaterThanEqualsToken,
                      numLit(spec.branchThreshold)
                    ),
                    undefined,
                    f.createObjectLiteralExpression([
                      property('kind', strLit('ok')),
                      property('value', getCall('read', ids.count)),
                    ]),
                    undefined,
                    f.createObjectLiteralExpression([
                      property('kind', strLit('err')),
                      property('error', getCall('read', ids.tag)),
                    ])
                  ),
                  typeRef('Result', [NUM_T(), STR_T()])
                ),
                f.createIfStatement(
                  f.createBinaryExpression(
                    member(id('outcome'), 'kind'),
                    ts.SyntaxKind.EqualsEqualsEqualsToken,
                    strLit('ok')
                  ),
                  block([
                    f.createReturnStatement(
                      f.createConditionalExpression(
                        f.createBinaryExpression(
                          member(id('outcome'), 'value'),
                          ts.SyntaxKind.EqualsEqualsEqualsToken,
                          numLit(0)
                        ),
                        undefined,
                        strLit('ok:zero'),
                        undefined,
                        strLit('ok:nz')
                      )
                    ),
                  ]),
                  block([
                    f.createReturnStatement(
                      f.createBinaryExpression(
                        strLit('err:'),
                        ts.SyntaxKind.PlusToken,
                        member(id('outcome'), 'error')
                      )
                    ),
                  ])
                ),
              ])
            ),
          ]
        )
      )
    );
  }

  // Derived: caption (string projection rendered in view)
  const flagStr = f.createConditionalExpression(
    getCall('read', ids.flag),
    undefined,
    strLit('T'),
    undefined,
    strLit('F')
  );
  let captionExpr = f.createBinaryExpression(
    f.createBinaryExpression(getCall('read', ids.tag), ts.SyntaxKind.PlusToken, strLit('|')),
    ts.SyntaxKind.PlusToken,
    flagStr
  );
  if (opt.enableMatchStep) {
    captionExpr = f.createBinaryExpression(
      f.createBinaryExpression(captionExpr, ts.SyntaxKind.PlusToken, strLit('|')),
      ts.SyntaxKind.PlusToken,
      getCall('read', ids.matchTag)
    );
  }
  captionExpr = f.createBinaryExpression(
    f.createBinaryExpression(captionExpr, ts.SyntaxKind.PlusToken, strLit('|')),
    ts.SyntaxKind.PlusToken,
    getCall('read', ids.log)
  );
  setupBody.push(
    constDecl(
      ids.caption,
      callWithTypes(
        member(id('def'), 'derive'),
        [STR_T()],
        [strLit('caption'), arrow([param('read')], captionExpr)]
      )
    )
  );

  // External event signal
  if (opt.enableSignal) {
    setupBody.push(
      constDecl(
        ids.changed,
        callWithTypes(member(member(id('def'), 'expose'), 'event'), [STR_T()], [strLit('changed')])
      )
    );
  }

  // Observers (count, [count, second], score)
  if (opt.enableObservers) {
    setupBody.push(
      constDecl(
        ids.onCount,
        call(member(id('def'), 'action'), [
          strLit('onCount'),
          arrow(
            [param('run')],
            block([
              setCall(
                'run',
                ids.log,
                f.createBinaryExpression(
                  getCall('run', ids.log),
                  ts.SyntaxKind.PlusToken,
                  strLit('C;')
                )
              ),
            ])
          ),
        ])
      )
    );
    if (opt.enableObserverPair) {
      setupBody.push(
        constDecl(
          ids.onPair,
          call(member(id('def'), 'action'), [
            strLit('onPair'),
            arrow(
              [param('run')],
              block([
                setCall(
                  'run',
                  ids.log,
                  f.createBinaryExpression(
                    getCall('run', ids.log),
                    ts.SyntaxKind.PlusToken,
                    strLit('P;')
                  )
                ),
              ])
            ),
          ])
        )
      );
    }
    if (opt.enableObserverScore) {
      setupBody.push(
        constDecl(
          ids.onScore,
          call(member(id('def'), 'action'), [
            strLit('onScore'),
            arrow(
              [param('run')],
              block([
                setCall(
                  'run',
                  ids.log,
                  f.createBinaryExpression(
                    getCall('run', ids.log),
                    ts.SyntaxKind.PlusToken,
                    strLit('S;')
                  )
                ),
              ])
            ),
          ])
        )
      );
    }

    const obsCountStmt = exprStmt(
      call(member(id('def'), 'observe'), [id(ids.count), id(ids.onCount)])
    );
    const obsPairStmt = exprStmt(
      call(member(id('def'), 'observe'), [
        f.createArrayLiteralExpression([id(ids.count), id(ids.second)]),
        id(ids.onPair),
      ])
    );
    const obsScoreStmt = exprStmt(
      call(member(id('def'), 'observe'), [id(ids.score), id(ids.onScore)])
    );

    setupBody.push(obsCountStmt);
    if (opt.enableObserverPair && opt.enableObserverScore) {
      if (opt.swapObserversBug) {
        setupBody.push(obsScoreStmt, obsPairStmt);
      } else {
        setupBody.push(obsPairStmt, obsScoreStmt);
      }
    } else if (opt.enableObserverPair) {
      setupBody.push(obsPairStmt);
    } else if (opt.enableObserverScore) {
      setupBody.push(obsScoreStmt);
    }
  }

  // Action: step(delta: number, piece: string): number
  const resolveStepVar = (name) => {
    if (name === 'count') return getCall('run', ids.count);
    if (name === 'second') return getCall('run', ids.second);
    if (name === 'delta') return id(ids.delta);
    throw new Error(`Unknown step var ${name}`);
  };
  const stepStmts = [];
  const condAst = lowerBoolExprTs(spec.branchCond, resolveStepVar);
  const thenExprAst = lowerNumExprTs(spec.thenDeltaExpr, resolveStepVar);
  const elseExprAst = lowerNumExprTs(spec.elseDeltaExpr, resolveStepVar);

  const thenBlockStmts = [
    setCall('run', ids.count, thenExprAst),
    ...(opt.enableSecondWrite
      ? [
          setCall(
            'run',
            ids.second,
            opt.enableReadYourWrites
              ? f.createBinaryExpression(
                  getCall('run', ids.count),
                  ts.SyntaxKind.PlusToken,
                  numLit(1)
                )
              : elseExprAst
          ),
        ]
      : []),
    setCall('run', ids.flag, boolLit(true)),
  ];
  const elseBlockStmts = [
    setCall('run', ids.count, elseExprAst),
    ...(opt.enableSecondWrite
      ? [
          setCall(
            'run',
            ids.second,
            opt.enableReadYourWrites
              ? f.createBinaryExpression(
                  getCall('run', ids.count),
                  ts.SyntaxKind.MinusToken,
                  numLit(1)
                )
              : thenExprAst
          ),
        ]
      : []),
    setCall('run', ids.flag, boolLit(false)),
  ];

  // If reorderDependentBug is set (C49 negative control), swap count and second write in then-branch
  if (opt.reorderDependentBug && opt.enableSecondWrite && opt.enableReadYourWrites) {
    [thenBlockStmts[0], thenBlockStmts[1]] = [thenBlockStmts[1], thenBlockStmts[0]];
  }

  // Independent write: tag = piece (does not depend on count/second/flag; count/second/flag do not read tag)
  const writeTagStmt = setCall('run', ids.tag, id(ids.piece));

  const effectiveCond = opt.invertBranch
    ? f.createPrefixUnaryExpression(
        ts.SyntaxKind.ExclamationToken,
        f.createParenthesizedExpression(condAst)
      )
    : condAst;
  const effectiveThen = opt.invertBranch || opt.swapBranchesBug ? elseBlockStmts : thenBlockStmts;
  const effectiveElse = opt.invertBranch || opt.swapBranchesBug ? thenBlockStmts : elseBlockStmts;

  const ifStmt = f.createIfStatement(effectiveCond, block(effectiveThen), block(effectiveElse));

  if (opt.reorderIndependentWrites) {
    stepStmts.push(writeTagStmt, ifStmt);
  } else {
    stepStmts.push(ifStmt, writeTagStmt);
  }

  if (opt.enableSignal) {
    stepStmts.push(
      exprStmt(call(member(id('run'), 'emit'), [id(ids.changed), getCall('run', ids.tag)]))
    );
  }
  stepStmts.push(f.createReturnStatement(getCall('run', ids.count)));

  setupBody.push(
    constDecl(
      ids.step,
      call(member(id('def'), 'action'), [
        strLit('step'),
        arrow(
          [param('run'), param(ids.delta, NUM_T()), param(ids.piece, STR_T())],
          block(stepStmts),
          NUM_T()
        ),
      ])
    )
  );

  // Action: setScalar(value: number)
  setupBody.push(
    constDecl(
      ids.setScalar,
      call(member(id('def'), 'action'), [
        strLit('setScalar'),
        arrow(
          [param('run'), param('value', NUM_T())],
          block([setCall('run', ids.count, id('value'))])
        ),
      ])
    )
  );

  // Action: setTag(value: string)
  setupBody.push(
    constDecl(
      ids.setTag,
      call(member(id('def'), 'action'), [
        strLit('setTag'),
        arrow(
          [param('run'), param('value', STR_T())],
          block([setCall('run', ids.tag, id('value'))])
        ),
      ])
    )
  );

  // Action: reset()
  setupBody.push(
    constDecl(
      ids.reset,
      call(member(id('def'), 'action'), [
        strLit('reset'),
        arrow(
          [param('run')],
          block([
            setCall('run', ids.count, numLit(spec.initialCount)),
            setCall('run', ids.second, numLit(spec.initialSecond)),
            setCall('run', ids.tag, strLit(spec.initialTag)),
            setCall('run', ids.flag, boolLit(false)),
            setCall('run', ids.log, strLit('')),
          ])
        ),
      ])
    )
  );

  // Exposes
  const exposeState = (pubName, handleName) =>
    exprStmt(call(member(member(id('def'), 'expose'), 'state'), [strLit(pubName), id(handleName)]));
  const exposeAction = (pubName, handleName) =>
    exprStmt(
      call(member(member(id('def'), 'expose'), 'action'), [strLit(pubName), id(handleName)])
    );

  setupBody.push(
    exposeState('count', ids.count),
    exposeState('second', ids.second),
    exposeState('tag', ids.tag),
    exposeState('flag', ids.flag),
    exposeState('log', ids.log),
    exposeState('score', ids.score),
    exposeState('caption', ids.caption)
  );
  if (opt.enableRecordCheck) setupBody.push(exposeState('recordSame', ids.recordSame));
  if (opt.enableListCheck) setupBody.push(exposeState('listSame', ids.listSame));
  if (opt.enableUnicodeCheck) setupBody.push(exposeState('foldedMatch', ids.foldedMatch));
  if (opt.enableMatchStep) setupBody.push(exposeState('matchTag', ids.matchTag));

  setupBody.push(
    exposeAction('step', ids.step),
    exposeAction('setScalar', ids.setScalar),
    exposeAction('setTag', ids.setTag),
    exposeAction('reset', ids.reset)
  );

  // Render: view.el('span', {}, [view.get(caption)]) or wrapped in 'div' for C49 composition restructure
  const innerSpan = call(member(id('view'), 'el'), [
    strLit('span'),
    f.createObjectLiteralExpression([]),
    f.createArrayLiteralExpression([getCall('view', ids.caption)]),
  ]);
  const rootView = opt.wrapViewElement
    ? call(member(id('view'), 'el'), [
        strLit('div'),
        f.createObjectLiteralExpression([]),
        f.createArrayLiteralExpression([innerSpan]),
      ])
    : innerSpan;

  setupBody.push(f.createReturnStatement(arrow([param('view')], rootView)));

  stmts.push(
    f.createExportAssignment(
      undefined,
      false,
      call(id('definePrototype'), [
        f.createObjectLiteralExpression([
          property('name', strLit(spec.protoName)),
          property('setup', arrow([param('def')], block(setupBody))),
        ]),
      ])
    )
  );

  return printFile(sourceFile(stmts, `${spec.protoName}.proto.ts`));
}

/** Direct-IR augmentation adding a typed `fail` rollback action (tested on Reference + all Web targets). */
export function augmentIrWithRollbackFail(ir) {
  const countField = ir.fields.find((field) => field.binding.name === 'count');
  const tagField = ir.fields.find((field) => field.binding.name === 'tag');
  const changedSignal = ir.signals.find((signal) => signal.name === 'changed');
  const source = ir.source;
  const body = [];
  if (countField) {
    body.push({
      kind: 'set',
      target: countField.binding.id,
      value: { kind: 'lit', value: { kind: 'number', bits: numberBits(9999) } },
      source,
    });
  }
  if (tagField) {
    body.push({
      kind: 'set',
      target: tagField.binding.id,
      value: { kind: 'lit', value: { kind: 'text', value: 'ROLLED_BACK' } },
      source,
    });
  }
  if (changedSignal) {
    body.push({
      kind: 'emit',
      target: changedSignal.id,
      value: { kind: 'lit', value: { kind: 'text', value: 'SHOULD_NOT_EMIT' } },
      source,
    });
  }
  body.push({ kind: 'fail', reason: 'stage5-rollback', source });
  return {
    ...ir,
    actions: [...ir.actions, { name: 'abortRollback', fn: 'abortRollback' }],
    behaviors: [
      ...ir.behaviors,
      {
        binding: { id: 'abortRollback', name: 'abortRollback', type: 'unit', source },
        phase: 'action',
        params: [],
        dependencies: [],
        body,
      },
    ],
  };
}

/** Independent JavaScript oracle for Archetype A — zero compiler IR or emitter involvement. */
export function createValuesBranchesOracle(spec) {
  const opt = spec.options;
  const computeScore = (count, second) => evalNumExpr(spec.scoreExpr, { count, second });
  const initialState = () => ({
    count: spec.initialCount,
    second: spec.initialSecond,
    tag: spec.initialTag,
    flag: false,
    log: '',
  });

  const deriveSnapshot = (s) => {
    const score = computeScore(s.count, s.second);
    const out = {
      count: s.count,
      second: s.second,
      tag: s.tag,
      flag: s.flag,
      log: s.log,
      score,
    };
    if (opt.enableRecordCheck) {
      const p1 = { a: s.count, b: s.tag };
      const p2 = { a: s.count, b: s.tag };
      out.recordSame = protoStructuralEquals(p1, p2);
    }
    if (opt.enableListCheck) {
      out.listSame = protoStructuralEquals([s.count, s.second], spec.listBaseline);
    }
    if (opt.enableUnicodeCheck) {
      out.foldedMatch = s.tag === '\u00e9' || s.tag === '\u{1F680}' || s.tag === '\u96ea';
    }
    if (opt.enableMatchStep) {
      out.matchTag =
        s.count >= spec.branchThreshold ? (s.count === 0 ? 'ok:zero' : 'ok:nz') : `err:${s.tag}`;
    }
    const parts = [s.tag, s.flag ? 'T' : 'F'];
    if (opt.enableMatchStep) parts.push(out.matchTag);
    parts.push(s.log);
    out.caption = parts.join('|');
    out.text = out.caption;
    return out;
  };

  function applyObservers(before, after) {
    if (!opt.enableObservers) return after;
    const beforeScore = computeScore(before.count, before.second);
    const afterScore = computeScore(after.count, after.second);
    let log = after.log;
    const countChanged = !Object.is(before.count, after.count);
    const secondChanged = !Object.is(before.second, after.second);
    const scoreChanged = !Object.is(beforeScore, afterScore);
    if (countChanged) log += 'C;';
    const pairEvent = opt.enableObserverPair && (countChanged || secondChanged) ? 'P;' : '';
    const scoreEvent = opt.enableObserverScore && scoreChanged ? 'S;' : '';
    if (opt.swapObserversBug) {
      log += scoreEvent + pairEvent;
    } else {
      log += pairEvent + scoreEvent;
    }
    return { ...after, log };
  }

  let state = initialState();
  const emitted = [];

  return {
    initialSnapshot: () => deriveSnapshot(state),
    emitted: () => [...emitted],
    apply(op) {
      const before = { ...state };
      if (op.kind === 'action' && op.name === 'abortRollback') {
        return {
          receipt: { status: 'failed', reason: 'stage5-rollback' },
          snapshot: deriveSnapshot(state),
          emitted: [...emitted],
        };
      }
      if (op.kind === 'action' && op.name === 'reset') {
        state = applyObservers(before, initialState());
        return {
          receipt: { status: 'committed' },
          snapshot: deriveSnapshot(state),
          emitted: [...emitted],
        };
      }
      if (op.kind === 'action' && op.name === 'setScalar') {
        const next = { ...before, count: op.args[0] };
        state = applyObservers(before, next);
        return {
          receipt: { status: 'committed' },
          snapshot: deriveSnapshot(state),
          emitted: [...emitted],
        };
      }
      if (op.kind === 'action' && op.name === 'setTag') {
        const next = { ...before, tag: op.args[0] };
        state = applyObservers(before, next);
        return {
          receipt: { status: 'committed' },
          snapshot: deriveSnapshot(state),
          emitted: [...emitted],
        };
      }
      if (op.kind === 'action' && op.name === 'step') {
        const [delta, piece] = op.args;
        const rawCond = evalBoolExpr(spec.branchCond, {
          count: before.count,
          second: before.second,
          delta,
        });
        const takeThen = opt.swapBranchesBug ? !rawCond : rawCond;
        let nextCount = before.count;
        let nextSecond = before.second;
        let nextFlag = before.flag;
        if (takeThen) {
          if (opt.reorderDependentBug && opt.enableSecondWrite && opt.enableReadYourWrites) {
            nextSecond = before.count + 1;
            nextCount = evalNumExpr(spec.thenDeltaExpr, {
              count: before.count,
              second: nextSecond,
              delta,
            });
          } else {
            nextCount = evalNumExpr(spec.thenDeltaExpr, {
              count: before.count,
              second: before.second,
              delta,
            });
            if (opt.enableSecondWrite) {
              nextSecond = opt.enableReadYourWrites
                ? nextCount + 1
                : evalNumExpr(spec.elseDeltaExpr, {
                    count: nextCount,
                    second: before.second,
                    delta,
                  });
            }
          }
          nextFlag = true;
        } else {
          nextCount = evalNumExpr(spec.elseDeltaExpr, {
            count: before.count,
            second: before.second,
            delta,
          });
          if (opt.enableSecondWrite) {
            nextSecond = opt.enableReadYourWrites
              ? nextCount - 1
              : evalNumExpr(spec.thenDeltaExpr, {
                  count: nextCount,
                  second: before.second,
                  delta,
                });
          }
          nextFlag = false;
        }
        const staged = {
          count: nextCount,
          second: nextSecond,
          tag: piece,
          flag: nextFlag,
          log: before.log,
        };
        const committed = applyObservers(before, staged);
        state = committed;
        if (opt.enableSignal) emitted.push({ signal: 'changed', payload: piece });
        return {
          receipt: { status: 'committed', value: nextCount },
          snapshot: deriveSnapshot(state),
          emitted: [...emitted],
        };
      }
      throw new Error(`Unknown Archetype A op: ${JSON.stringify(op)}`);
    },
  };
}

// ============================================================================
// Archetype B: Async Tasks (latest / serial / parallel, cancellation,
// multi-await carried locals, view vs instance lifetime, owner disposal)
// ============================================================================

export function generateAsyncTasksSpec(seed, index = 0) {
  const rng = createRng(seed);
  const policies = ['latest', 'serial', 'parallel'];
  const primaryPolicy = policies[index % policies.length];
  const secondaryPolicy = policies[(index + 1) % policies.length];
  const externName = `stage5.async-load-${index}`;
  const spec = {
    archetype: 'async-tasks-lifecycle',
    seed: seed >>> 0,
    index,
    publicName: `Stage5Tasks${index}`,
    protoName: `stage5-tasks-${index}`,
    externName,
    primaryPolicy,
    secondaryPolicy,
    primaryLifetime: primaryPolicy === 'serial' ? 'view' : 'instance',
    targets: ['react', 'vue3', 'vue2', 'web-components'],
  };

  // Schedule interleaving start, supersede/queue, resolve, cancel, late resolve, dispose + replacement
  const schedule = [
    { kind: 'mount', owner: 'first' },
    { kind: 'start', owner: 'first', task: 'primary', arg: 'A' },
    { kind: 'start', owner: 'first', task: 'primary', arg: 'B' },
    { kind: 'start', owner: 'first', task: 'secondary', arg: 'X' },
    { kind: 'resolve', reqLabel: 'A:1', value: 'rA1' },
    { kind: 'resolve', reqLabel: 'B:1', value: 'rB1' },
    { kind: 'resolve', reqLabel: 'X:1', value: 'rX1' },
    { kind: 'cancel', owner: 'first', task: 'primary' },
    { kind: 'resolve', reqLabel: 'A:2', value: 'lateA2' },
    { kind: 'resolve', reqLabel: 'B:2', value: 'lateB2' },
    { kind: 'resolve', reqLabel: 'X:2', value: 'rX2' },
    { kind: 'start', owner: 'first', task: 'primary', arg: 'C' },
    { kind: 'dispose', owner: 'first' },
    { kind: 'mount', owner: 'second' },
    { kind: 'resolve', reqLabel: 'C:1', value: 'staleC1' },
    { kind: 'start', owner: 'second', task: 'primary', arg: 'D' },
    { kind: 'resolve', reqLabel: 'D:1', value: 'rD1' },
    { kind: 'resolve', reqLabel: 'D:2', value: 'rD2' },
  ];

  // Add seeded extra start/resolve for variety across seeds
  const extraTag = rng.pick(['E', 'F', 'G']);
  schedule.push(
    { kind: 'start', owner: 'second', task: 'secondary', arg: extraTag },
    { kind: 'resolve', reqLabel: `${extraTag}:1`, value: `v${extraTag}1` },
    { kind: 'resolve', reqLabel: `${extraTag}:2`, value: `v${extraTag}2` }
  );

  return { spec, schedule };
}

export function emitAsyncTasksSource(spec) {
  const stmts = [importAuthoring(['declareExtern', 'definePrototype'])];

  // const load = declareExtern<[id: string], string>({ ... })
  stmts.push(
    constDecl(
      'load',
      callWithTypes(
        id('declareExtern'),
        [
          f.createTupleTypeNode([
            f.createNamedTupleMember(undefined, id('id'), undefined, STR_T()),
          ]),
          STR_T(),
        ],
        [
          f.createObjectLiteralExpression([
            property('name', strLit(spec.externName)),
            property('effect', strLit('after-state-commit')),
            property('lifetime', strLit('task')),
            property('async', boolLit(true)),
            property('targets', f.createArrayLiteralExpression(spec.targets.map(strLit))),
          ]),
        ]
      )
    )
  );

  const buildTask = (varName, taskName, policy, lifetime) => {
    const opts = [property('policy', strLit(policy))];
    if (lifetime === 'view') opts.push(property('lifetime', strLit('view')));
    return constDecl(
      varName,
      callWithTypes(
        member(id('def'), 'task'),
        [
          f.createTupleTypeNode([
            f.createNamedTupleMember(undefined, id('id'), undefined, STR_T()),
          ]),
          VOID_T(),
        ],
        [
          strLit(taskName),
          f.createObjectLiteralExpression(opts),
          arrow(
            [param('task'), param('id')],
            block([
              constDecl('snap', call(member(id('task'), 'get'), [id('log')])),
              exprStmt(
                call(member(id('task'), 'set'), [
                  id('log'),
                  f.createBinaryExpression(
                    call(member(id('task'), 'get'), [id('log')]),
                    ts.SyntaxKind.PlusToken,
                    f.createBinaryExpression(id('id'), ts.SyntaxKind.PlusToken, strLit(':s;'))
                  ),
                ])
              ),
              constDecl(
                'first',
                f.createAwaitExpression(
                  call(member(id('task'), 'await'), [
                    id('load'),
                    f.createBinaryExpression(id('id'), ts.SyntaxKind.PlusToken, strLit(':1')),
                  ])
                )
              ),
              constDecl(
                'carried',
                f.createBinaryExpression(
                  f.createBinaryExpression(id('first'), ts.SyntaxKind.PlusToken, strLit('@')),
                  ts.SyntaxKind.PlusToken,
                  id('snap')
                )
              ),
              exprStmt(
                call(member(id('task'), 'set'), [
                  id('log'),
                  f.createBinaryExpression(
                    call(member(id('task'), 'get'), [id('log')]),
                    ts.SyntaxKind.PlusToken,
                    f.createBinaryExpression(
                      f.createBinaryExpression(id('id'), ts.SyntaxKind.PlusToken, strLit(':1=')),
                      ts.SyntaxKind.PlusToken,
                      f.createBinaryExpression(id('carried'), ts.SyntaxKind.PlusToken, strLit(';'))
                    )
                  ),
                ])
              ),
              constDecl(
                'second',
                f.createAwaitExpression(
                  call(member(id('task'), 'await'), [
                    id('load'),
                    f.createBinaryExpression(id('id'), ts.SyntaxKind.PlusToken, strLit(':2')),
                  ])
                )
              ),
              exprStmt(
                call(member(id('task'), 'set'), [
                  id('log'),
                  f.createBinaryExpression(
                    call(member(id('task'), 'get'), [id('log')]),
                    ts.SyntaxKind.PlusToken,
                    f.createBinaryExpression(
                      f.createBinaryExpression(id('id'), ts.SyntaxKind.PlusToken, strLit(':2=')),
                      ts.SyntaxKind.PlusToken,
                      f.createBinaryExpression(
                        f.createBinaryExpression(
                          id('second'),
                          ts.SyntaxKind.PlusToken,
                          strLit('/')
                        ),
                        ts.SyntaxKind.PlusToken,
                        f.createBinaryExpression(
                          id('carried'),
                          ts.SyntaxKind.PlusToken,
                          strLit(';')
                        )
                      )
                    )
                  ),
                ])
              ),
            ]),
            undefined,
            true
          ),
        ]
      )
    );
  };

  const setupBody = [
    constDecl(
      'log',
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [STR_T()],
        [
          strLit('log'),
          f.createObjectLiteralExpression([property('initialize', arrow([], strLit('')))]),
        ]
      )
    ),
    buildTask('primaryTask', 'primary', spec.primaryPolicy, spec.primaryLifetime),
    buildTask('secondaryTask', 'secondary', spec.secondaryPolicy, 'instance'),
    constDecl(
      'startPrimary',
      callWithTypes(
        member(id('def'), 'action'),
        [
          f.createTupleTypeNode([
            f.createNamedTupleMember(undefined, id('id'), undefined, STR_T()),
          ]),
          VOID_T(),
        ],
        [
          strLit('startPrimary'),
          arrow(
            [param('run'), param('id')],
            block([exprStmt(call(member(id('run'), 'start'), [id('primaryTask'), id('id')]))])
          ),
        ]
      )
    ),
    constDecl(
      'startSecondary',
      callWithTypes(
        member(id('def'), 'action'),
        [
          f.createTupleTypeNode([
            f.createNamedTupleMember(undefined, id('id'), undefined, STR_T()),
          ]),
          VOID_T(),
        ],
        [
          strLit('startSecondary'),
          arrow(
            [param('run'), param('id')],
            block([exprStmt(call(member(id('run'), 'start'), [id('secondaryTask'), id('id')]))])
          ),
        ]
      )
    ),
    constDecl(
      'cancelPrimary',
      callWithTypes(
        member(id('def'), 'action'),
        [f.createTupleTypeNode([]), VOID_T()],
        [
          strLit('cancelPrimary'),
          arrow(
            [param('run')],
            block([exprStmt(call(member(id('run'), 'cancel'), [id('primaryTask')]))])
          ),
        ]
      )
    ),
    constDecl(
      'cancelSecondary',
      callWithTypes(
        member(id('def'), 'action'),
        [f.createTupleTypeNode([]), VOID_T()],
        [
          strLit('cancelSecondary'),
          arrow(
            [param('run')],
            block([exprStmt(call(member(id('run'), 'cancel'), [id('secondaryTask')]))])
          ),
        ]
      )
    ),
    exprStmt(call(member(member(id('def'), 'expose'), 'state'), [strLit('log'), id('log')])),
    exprStmt(
      call(member(member(id('def'), 'expose'), 'action'), [
        strLit('startPrimary'),
        id('startPrimary'),
      ])
    ),
    exprStmt(
      call(member(member(id('def'), 'expose'), 'action'), [
        strLit('startSecondary'),
        id('startSecondary'),
      ])
    ),
    exprStmt(
      call(member(member(id('def'), 'expose'), 'action'), [
        strLit('cancelPrimary'),
        id('cancelPrimary'),
      ])
    ),
    exprStmt(
      call(member(member(id('def'), 'expose'), 'action'), [
        strLit('cancelSecondary'),
        id('cancelSecondary'),
      ])
    ),
    f.createReturnStatement(
      arrow(
        [param('view')],
        call(member(id('view'), 'el'), [
          strLit('span'),
          f.createObjectLiteralExpression([]),
          f.createArrayLiteralExpression([call(member(id('view'), 'get'), [id('log')])]),
        ])
      )
    ),
  ];

  stmts.push(
    f.createExportAssignment(
      undefined,
      false,
      call(id('definePrototype'), [
        f.createObjectLiteralExpression([
          property('name', strLit(spec.protoName)),
          property('setup', arrow([param('def')], block(setupBody))),
        ]),
      ])
    )
  );

  return printFile(sourceFile(stmts, `${spec.protoName}.proto.ts`));
}

/** Independent JavaScript oracle for Archetype B async task policies & disposal. */
export function createAsyncTasksOracle(spec) {
  const owners = new Map();
  const requests = [];

  const issue = (inv, label) => {
    const req = { label, owner: inv.owner, inv, aborted: false, resolved: false };
    inv.pending = req;
    requests.push(req);
  };

  const beginInv = (inv) => {
    inv.snap = inv.owner.log;
    inv.owner.log += `${inv.arg}:s;`;
    inv.phase = 'await1';
    issue(inv, `${inv.arg}:1`);
  };

  const cancelGroup = (owner, taskName) => {
    const group = owner.groups[taskName];
    for (const inv of group.entries) {
      inv.active = false;
      if (inv.pending && !inv.pending.resolved) inv.pending.aborted = true;
    }
    group.entries.length = 0;
  };

  const startInv = (owner, taskName, arg) => {
    if (owner.disposed) return;
    const group = owner.groups[taskName];
    if (group.policy === 'latest') cancelGroup(owner, taskName);
    const inv = {
      owner,
      taskName,
      arg,
      active: true,
      phase: 'queued',
      snap: '',
      carried: '',
      pending: null,
    };
    if (group.policy === 'serial' && group.entries.length > 0) {
      group.entries.push(inv);
      return;
    }
    group.entries.push(inv);
    beginInv(inv);
  };

  const finishInv = (inv) => {
    if (!inv.active) return;
    inv.active = false;
    const group = inv.owner.groups[inv.taskName];
    const idx = group.entries.indexOf(inv);
    if (idx >= 0) group.entries.splice(idx, 1);
    if (group.policy === 'serial' && group.entries.length > 0 && !inv.owner.disposed) {
      const head = group.entries[0];
      if (head.phase === 'queued') beginInv(head);
    }
  };

  const snapshot = () => {
    const logs = {};
    for (const [idKey, owner] of owners) {
      if (!owner.disposed) logs[idKey] = owner.log;
    }
    return {
      logs,
      requests: requests.map((r) => [
        r.label,
        r.resolved ? false : r.aborted,
        r.resolved ? 'resolved' : 'pending',
      ]),
    };
  };

  return {
    snapshot,
    apply(op) {
      if (op.kind === 'mount') {
        owners.set(op.owner, {
          log: '',
          disposed: false,
          groups: {
            primary: { policy: spec.primaryPolicy, entries: [] },
            secondary: { policy: spec.secondaryPolicy, entries: [] },
          },
        });
      } else if (op.kind === 'dispose') {
        const owner = owners.get(op.owner);
        if (owner && !owner.disposed) {
          owner.disposed = true;
          cancelGroup(owner, 'primary');
          cancelGroup(owner, 'secondary');
        }
      } else if (op.kind === 'start') {
        startInv(owners.get(op.owner), op.task, op.arg);
      } else if (op.kind === 'cancel') {
        cancelGroup(owners.get(op.owner), op.task);
      } else if (op.kind === 'resolve') {
        const req = requests.find((r) => !r.resolved && r.label === op.reqLabel);
        if (req) {
          req.resolved = true;
          const inv = req.inv;
          if (inv.active && !inv.owner.disposed) {
            if (inv.phase === 'await1') {
              inv.carried = `${op.value}@${inv.snap}`;
              inv.owner.log += `${inv.arg}:1=${inv.carried};`;
              inv.phase = 'await2';
              issue(inv, `${inv.arg}:2`);
            } else if (inv.phase === 'await2') {
              inv.owner.log += `${inv.arg}:2=${op.value}/${inv.carried};`;
              finishInv(inv);
            }
          }
        }
      }
      return snapshot();
    },
  };
}

// ============================================================================
// Archetype C: Composition (Keyed Children) + Required & Optional Context
// ============================================================================

export function generateCompositionContextSpec(seed, index = 0) {
  const rng = createRng(seed);
  const initialCtx = rng.pick(['theme-a', 'ctx-\u96ea', 'mode-1']);
  const keys = [rng.pick(['k1', 'alpha', 'slot-a']), rng.pick(['k2', 'beta', '\u96ea'])];
  const initialNote = rng.pick(['n0', 'base']);

  const spec = {
    archetype: 'composition-context-keys',
    seed: seed >>> 0,
    index,
    publicName: `Stage5Composed${index}`,
    protoName: `stage5-composed-${index}`,
    initialCtx,
    initialKey: keys[0],
    alternateKey: keys[1],
    initialNote,
    options: {
      wrapChild: false,
    },
  };

  const schedule = [
    { kind: 'action', name: 'setCtx', args: [rng.pick(['theme-b', 'updated'])] },
    { kind: 'action', name: 'setNote', args: ['n1'] },
    { kind: 'action', name: 'setKey', args: [keys[1]] },
    { kind: 'action', name: 'setCtx', args: ['theme-c'] },
    { kind: 'action', name: 'setKey', args: [keys[0]] },
  ];

  return { spec, schedule };
}

export function emitCompositionContextSource(spec) {
  const stmts = [
    importAuthoring(['createContextKey', 'definePrototype']),
    constDecl(
      'THEME',
      callWithTypes(id('createContextKey'), [STR_T()], [strLit(`stage5-theme-${spec.index}`)])
    ),
    constDecl(
      'OPTIONAL_BADGE',
      callWithTypes(id('createContextKey'), [STR_T()], [strLit(`stage5-opt-${spec.index}`)])
    ),
  ];

  // Child prototype consuming required THEME + optional OPTIONAL_BADGE + latching initial THEME into state
  const childSetup = [
    constDecl(
      'props',
      call(member(member(id('def'), 'props'), 'define'), [
        f.createObjectLiteralExpression([
          property(
            'note',
            f.createObjectLiteralExpression([
              property('type', strLit('string')),
              property('default', strLit('')),
            ])
          ),
        ]),
      ])
    ),
    constDecl('theme', call(member(member(id('def'), 'context'), 'consume'), [id('THEME')])),
    constDecl(
      'badge',
      call(member(member(id('def'), 'context'), 'consumeOptional'), [id('OPTIONAL_BADGE')])
    ),
    // Mount-latched state captures THEME when this keyed child owner is created!
    constDecl(
      'latched',
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [STR_T()],
        [
          strLit('latched'),
          f.createObjectLiteralExpression([
            property(
              'initialize',
              arrow([param('read')], call(member(id('read'), 'get'), [id('theme')]))
            ),
          ]),
        ]
      )
    ),
    constDecl(
      'summary',
      callWithTypes(
        member(id('def'), 'derive'),
        [STR_T()],
        [
          strLit('summary'),
          arrow(
            [param('read')],
            block([
              constDecl('opt', call(member(id('read'), 'get'), [id('badge')])),
              constDecl(
                'optText',
                f.createConditionalExpression(
                  f.createBinaryExpression(
                    member(id('opt'), 'kind'),
                    ts.SyntaxKind.EqualsEqualsEqualsToken,
                    strLit('some')
                  ),
                  undefined,
                  member(id('opt'), 'value'),
                  undefined,
                  strLit('none')
                )
              ),
              f.createReturnStatement(
                f.createBinaryExpression(
                  f.createBinaryExpression(
                    f.createBinaryExpression(
                      f.createBinaryExpression(
                        call(member(id('read'), 'get'), [id('latched')]),
                        ts.SyntaxKind.PlusToken,
                        strLit('/')
                      ),
                      ts.SyntaxKind.PlusToken,
                      call(member(id('read'), 'get'), [id('theme')])
                    ),
                    ts.SyntaxKind.PlusToken,
                    strLit('/')
                  ),
                  ts.SyntaxKind.PlusToken,
                  f.createBinaryExpression(
                    f.createBinaryExpression(
                      call(member(id('read'), 'get'), [member(id('props'), 'note')]),
                      ts.SyntaxKind.PlusToken,
                      strLit('/')
                    ),
                    ts.SyntaxKind.PlusToken,
                    id('optText')
                  )
                )
              ),
            ])
          ),
        ]
      )
    ),
    f.createReturnStatement(
      arrow(
        [param('view')],
        call(member(id('view'), 'el'), [
          strLit('span'),
          f.createObjectLiteralExpression([]),
          f.createArrayLiteralExpression([call(member(id('view'), 'get'), [id('summary')])]),
        ])
      )
    ),
  ];

  stmts.push(
    constDecl(
      'ChildPanel',
      call(id('definePrototype'), [
        f.createObjectLiteralExpression([
          property('name', strLit(`${spec.protoName}-child`)),
          property('setup', arrow([param('def')], block(childSetup))),
        ]),
      ])
    )
  );

  // Parent prototype providing THEME and rendering keyed ChildPanel
  const childNode = call(member(id('view'), 'child'), [
    id('ChildPanel'),
    f.createObjectLiteralExpression([
      property('key', call(member(id('view'), 'get'), [id('childKey')])),
      property(
        'props',
        f.createObjectLiteralExpression([
          property('note', call(member(id('view'), 'get'), [id('note')])),
        ])
      ),
    ]),
  ]);

  const parentChildren = [
    call(member(id('view'), 'get'), [id('childKey')]),
    strLit(':'),
    spec.options.wrapChild
      ? call(member(id('view'), 'el'), [
          strLit('span'),
          f.createObjectLiteralExpression([]),
          f.createArrayLiteralExpression([childNode]),
        ])
      : childNode,
  ];

  const parentSetup = [
    constDecl(
      'ctxValue',
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [STR_T()],
        [
          strLit('ctxValue'),
          f.createObjectLiteralExpression([
            property('initialize', arrow([], strLit(spec.initialCtx))),
          ]),
        ]
      )
    ),
    constDecl(
      'childKey',
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [STR_T()],
        [
          strLit('childKey'),
          f.createObjectLiteralExpression([
            property('initialize', arrow([], strLit(spec.initialKey))),
          ]),
        ]
      )
    ),
    constDecl(
      'note',
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [STR_T()],
        [
          strLit('note'),
          f.createObjectLiteralExpression([
            property('initialize', arrow([], strLit(spec.initialNote))),
          ]),
        ]
      )
    ),
    exprStmt(
      call(member(member(id('def'), 'context'), 'provide'), [
        id('THEME'),
        arrow([param('read')], call(member(id('read'), 'get'), [id('ctxValue')])),
      ])
    ),
    constDecl(
      'setCtx',
      call(member(id('def'), 'action'), [
        strLit('setCtx'),
        arrow(
          [param('run'), param('next', STR_T())],
          block([exprStmt(call(member(id('run'), 'set'), [id('ctxValue'), id('next')]))])
        ),
      ])
    ),
    constDecl(
      'setKey',
      call(member(id('def'), 'action'), [
        strLit('setKey'),
        arrow(
          [param('run'), param('next', STR_T())],
          block([exprStmt(call(member(id('run'), 'set'), [id('childKey'), id('next')]))])
        ),
      ])
    ),
    constDecl(
      'setNote',
      call(member(id('def'), 'action'), [
        strLit('setNote'),
        arrow(
          [param('run'), param('next', STR_T())],
          block([exprStmt(call(member(id('run'), 'set'), [id('note'), id('next')]))])
        ),
      ])
    ),
    exprStmt(
      call(member(member(id('def'), 'expose'), 'state'), [strLit('ctxValue'), id('ctxValue')])
    ),
    exprStmt(
      call(member(member(id('def'), 'expose'), 'state'), [strLit('childKey'), id('childKey')])
    ),
    exprStmt(call(member(member(id('def'), 'expose'), 'state'), [strLit('note'), id('note')])),
    exprStmt(call(member(member(id('def'), 'expose'), 'action'), [strLit('setCtx'), id('setCtx')])),
    exprStmt(call(member(member(id('def'), 'expose'), 'action'), [strLit('setKey'), id('setKey')])),
    exprStmt(
      call(member(member(id('def'), 'expose'), 'action'), [strLit('setNote'), id('setNote')])
    ),
    f.createReturnStatement(
      arrow(
        [param('view')],
        call(member(id('view'), 'el'), [
          strLit('div'),
          f.createObjectLiteralExpression([]),
          f.createArrayLiteralExpression(parentChildren),
        ])
      )
    ),
  ];

  stmts.push(
    f.createExportAssignment(
      undefined,
      false,
      call(id('definePrototype'), [
        f.createObjectLiteralExpression([
          property('name', strLit(spec.protoName)),
          property('setup', arrow([param('def')], block(parentSetup))),
        ]),
      ])
    )
  );

  return printFile(sourceFile(stmts, `${spec.protoName}.proto.ts`));
}

/** Independent JavaScript oracle for Archetype C (keyed owner lifecycle + live Context). */
export function createCompositionContextOracle(spec) {
  let ctxValue = spec.initialCtx;
  let childKey = spec.initialKey;
  let note = spec.initialNote;
  let latched = spec.initialCtx; // Re-latched ONLY when childKey changes!

  const snap = () => ({
    ctxValue,
    childKey,
    note,
    text: `${childKey}:${latched}/${ctxValue}/${note}/none`,
  });

  return {
    initialSnapshot: snap,
    apply(op) {
      if (op.name === 'setCtx') {
        ctxValue = op.args[0];
      } else if (op.name === 'setNote') {
        note = op.args[0];
      } else if (op.name === 'setKey') {
        if (op.args[0] !== childKey) {
          childKey = op.args[0];
          latched = ctxValue;
        }
      }
      return { receipt: { status: 'committed' }, snapshot: snap() };
    },
  };
}

// ============================================================================
// Archetype D: View/Owner Lifetimes (onCreated, onUnmounted, presence) +
// Input Response Deadline (key.down preventDefault)
// ============================================================================

export function generateViewInputSpec(seed, index = 0) {
  const rng = createRng(seed);
  const blockKey = rng.pick([' ', 'Enter', 'ArrowDown']);
  const allowKey = rng.pick(['a', 'x', 'Escape']);
  const spec = {
    archetype: 'view-owner-input-response',
    seed: seed >>> 0,
    index,
    publicName: `Stage5ViewInput${index}`,
    protoName: `stage5-view-input-${index}`,
    blockKey,
    allowKey,
  };
  const schedule = [
    { kind: 'keydown', key: blockKey, code: blockKey === ' ' ? 'Space' : blockKey },
    { kind: 'keydown', key: allowKey, code: `Key${allowKey.toUpperCase()}` },
    { kind: 'action', name: 'setGuarded', args: [false] },
    { kind: 'keydown', key: blockKey, code: blockKey === ' ' ? 'Space' : blockKey },
    { kind: 'action', name: 'setVisible', args: [false] },
    { kind: 'action', name: 'setVisible', args: [true] },
    { kind: 'action', name: 'setGuarded', args: [true] },
    { kind: 'keydown', key: blockKey, code: blockKey === ' ' ? 'Space' : blockKey },
  ];
  return { spec, schedule };
}

export function emitViewInputSource(spec) {
  const stmts = [importAuthoring(['definePrototype'], ['KeyFacts'])];

  const setupBody = [
    constDecl(
      'guarded',
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [BOOL_T()],
        [
          strLit('guarded'),
          f.createObjectLiteralExpression([property('initialize', arrow([], boolLit(true)))]),
        ]
      )
    ),
    constDecl(
      'visible',
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [BOOL_T()],
        [
          strLit('visible'),
          f.createObjectLiteralExpression([property('initialize', arrow([], boolLit(true)))]),
        ]
      )
    ),
    constDecl(
      'keys',
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [STR_T()],
        [
          strLit('keys'),
          f.createObjectLiteralExpression([property('initialize', arrow([], strLit('')))]),
        ]
      )
    ),
    constDecl(
      'entry',
      callWithTypes(member(member(id('def'), 'expose'), 'event'), [STR_T()], [strLit('entry')])
    ),
    constDecl(
      'onKey',
      call(member(id('def'), 'action'), [
        strLit('onKey'),
        arrow(
          [param('run'), param('facts', typeRef('KeyFacts'))],
          block([
            exprStmt(
              call(member(id('run'), 'set'), [
                id('keys'),
                f.createBinaryExpression(
                  f.createBinaryExpression(
                    call(member(id('run'), 'get'), [id('keys')]),
                    ts.SyntaxKind.PlusToken,
                    member(id('facts'), 'key')
                  ),
                  ts.SyntaxKind.PlusToken,
                  strLit(';')
                ),
              ])
            ),
          ])
        ),
      ])
    ),
    constDecl(
      'onCreate',
      call(member(id('def'), 'action'), [
        strLit('onCreate'),
        arrow(
          [param('run')],
          block([exprStmt(call(member(id('run'), 'emit'), [id('entry'), strLit('created')]))])
        ),
      ])
    ),
    constDecl(
      'onUnmount',
      call(member(id('def'), 'action'), [
        strLit('onUnmount'),
        arrow(
          [param('run')],
          block([exprStmt(call(member(id('run'), 'emit'), [id('entry'), strLit('unmounted')]))])
        ),
      ])
    ),
    constDecl(
      'setGuarded',
      call(member(id('def'), 'action'), [
        strLit('setGuarded'),
        arrow(
          [param('run'), param('next', BOOL_T())],
          block([exprStmt(call(member(id('run'), 'set'), [id('guarded'), id('next')]))])
        ),
      ])
    ),
    constDecl(
      'setVisible',
      call(member(id('def'), 'action'), [
        strLit('setVisible'),
        arrow(
          [param('run'), param('next', BOOL_T())],
          block([exprStmt(call(member(id('run'), 'set'), [id('visible'), id('next')]))])
        ),
      ])
    ),
    exprStmt(
      call(member(member(id('def'), 'view'), 'presence'), [
        f.createObjectLiteralExpression([
          property('present', id('visible')),
          property('mode', strLit('immediate')),
        ]),
      ])
    ),
    exprStmt(call(member(member(id('def'), 'lifecycle'), 'onCreated'), [id('onCreate')])),
    exprStmt(call(member(member(id('def'), 'lifecycle'), 'onUnmounted'), [id('onUnmount')])),
    exprStmt(
      call(member(member(id('def'), 'event'), 'on'), [
        strLit('key.down'),
        id('onKey'),
        f.createObjectLiteralExpression([
          property(
            'preventDefault',
            arrow(
              [param('read'), param('facts')],
              f.createBinaryExpression(
                call(member(id('read'), 'get'), [id('guarded')]),
                ts.SyntaxKind.AmpersandAmpersandToken,
                f.createBinaryExpression(
                  member(id('facts'), 'key'),
                  ts.SyntaxKind.EqualsEqualsEqualsToken,
                  strLit(spec.blockKey)
                )
              )
            )
          ),
        ]),
      ])
    ),
    exprStmt(
      call(member(member(id('def'), 'expose'), 'state'), [strLit('guarded'), id('guarded')])
    ),
    exprStmt(
      call(member(member(id('def'), 'expose'), 'state'), [strLit('visible'), id('visible')])
    ),
    exprStmt(call(member(member(id('def'), 'expose'), 'state'), [strLit('keys'), id('keys')])),
    exprStmt(
      call(member(member(id('def'), 'expose'), 'action'), [strLit('setGuarded'), id('setGuarded')])
    ),
    exprStmt(
      call(member(member(id('def'), 'expose'), 'action'), [strLit('setVisible'), id('setVisible')])
    ),
    f.createReturnStatement(
      arrow(
        [param('view')],
        call(member(id('view'), 'el'), [
          strLit('button'),
          f.createObjectLiteralExpression([]),
          f.createArrayLiteralExpression([call(member(id('view'), 'get'), [id('keys')])]),
        ])
      )
    ),
  ];

  stmts.push(
    f.createExportAssignment(
      undefined,
      false,
      call(id('definePrototype'), [
        f.createObjectLiteralExpression([
          property('name', strLit(spec.protoName)),
          property('setup', arrow([param('def')], block(setupBody))),
        ]),
      ])
    )
  );

  return printFile(sourceFile(stmts, `${spec.protoName}.proto.ts`));
}

export function createViewInputOracle(spec) {
  let guarded = true;
  let visible = true;
  let keys = '';
  const entries = ['created'];

  const snap = (defaultPrevented = null) => ({
    guarded,
    visible,
    keys,
    entries: [...entries],
    defaultPrevented,
  });

  return {
    initialSnapshot: () => snap(null),
    apply(op) {
      if (op.kind === 'keydown') {
        const prevented = guarded && op.key === spec.blockKey;
        keys += `${op.key};`;
        return snap(prevented);
      }
      if (op.kind === 'action' && op.name === 'setGuarded') {
        guarded = op.args[0];
        return snap(null);
      }
      if (op.kind === 'action' && op.name === 'setVisible') {
        const wasVisible = visible;
        visible = op.args[0];
        if (wasVisible && !visible) entries.push('unmounted');
        return snap(null);
      }
      throw new Error(`Unknown Archetype D op: ${JSON.stringify(op)}`);
    },
    onDispose() {
      if (visible) entries.push('unmounted');
      return snap(null);
    },
  };
}

// ============================================================================
// Archetype E: Mount-Latched Capture Identity + Constrained Numeric Rollback
// ============================================================================

export function generateCaptureConstraintSpec(seed, index = 0) {
  const rng = createRng(seed);
  const min = -10;
  const max = 10;
  const step = 2;
  const initialVal = rng.pick([-4, 0, 2, 6]);
  const initialTag = rng.pick(['cap-a', 'cap-b', 'cap-\u96ea']);
  const updatedTag = rng.pick(['live-x', 'live-y']);

  const spec = {
    archetype: 'capture-identity-and-constraints',
    seed: seed >>> 0,
    index,
    publicName: `Stage5Capture${index}`,
    protoName: `stage5-capture-${index}`,
    min,
    max,
    step,
    initialVal,
    initialTag,
    updatedTag,
  };
  const schedule = [
    { kind: 'setProps', props: { seedTag: updatedTag } },
    { kind: 'action', name: 'trySet', args: [initialVal + 2], expectReject: false },
    { kind: 'action', name: 'trySet', args: [max + 2], expectReject: true },
    { kind: 'action', name: 'trySet', args: [initialVal + 1], expectReject: true },
    { kind: 'action', name: 'trySet', args: [min], expectReject: false },
  ];
  return { spec, schedule };
}

export function emitCaptureConstraintSource(spec) {
  const stmts = [importAuthoring(['definePrototype', 'text'])];

  const setupBody = [
    constDecl(
      'props',
      call(member(member(id('def'), 'props'), 'define'), [
        f.createObjectLiteralExpression([
          property(
            'seedTag',
            f.createObjectLiteralExpression([
              property('type', strLit('string')),
              property('default', strLit(spec.initialTag)),
            ])
          ),
        ]),
      ])
    ),
    // Mount-latched capture: initialized once from props.seedTag, immune to later prop updates.
    constDecl(
      'captured',
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [STR_T()],
        [
          strLit('captured'),
          f.createObjectLiteralExpression([
            property(
              'initialize',
              arrow(
                [param('read')],
                call(member(id('read'), 'get'), [member(id('props'), 'seedTag')])
              )
            ),
          ]),
        ]
      )
    ),
    constDecl(
      'val',
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [NUM_T()],
        [
          strLit('val'),
          f.createObjectLiteralExpression([
            property('initialize', arrow([], numLit(spec.initialVal))),
            property(
              'constraints',
              f.createObjectLiteralExpression([
                property('integer', boolLit(true)),
                property('min', numLit(spec.min)),
                property('max', numLit(spec.max)),
                property('step', numLit(spec.step)),
              ])
            ),
          ]),
        ]
      )
    ),
    constDecl(
      'companion',
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [NUM_T()],
        [
          strLit('companion'),
          f.createObjectLiteralExpression([property('initialize', arrow([], numLit(0)))]),
        ]
      )
    ),
    constDecl(
      'changed',
      callWithTypes(member(member(id('def'), 'expose'), 'event'), [NUM_T()], [strLit('changed')])
    ),
    constDecl(
      'trySet',
      call(member(id('def'), 'action'), [
        strLit('trySet'),
        arrow(
          [param('run'), param('next', NUM_T())],
          block([
            exprStmt(
              call(member(id('run'), 'set'), [
                id('companion'),
                f.createBinaryExpression(
                  call(member(id('run'), 'get'), [id('companion')]),
                  ts.SyntaxKind.PlusToken,
                  numLit(1)
                ),
              ])
            ),
            exprStmt(call(member(id('run'), 'emit'), [id('changed'), id('next')])),
            exprStmt(call(member(id('run'), 'set'), [id('val'), id('next')])),
          ])
        ),
      ])
    ),
    constDecl(
      'liveTag',
      callWithTypes(
        member(id('def'), 'derive'),
        [STR_T()],
        [
          strLit('liveTag'),
          arrow([param('read')], call(member(id('read'), 'get'), [member(id('props'), 'seedTag')])),
        ]
      )
    ),
    constDecl(
      'foldedLive',
      callWithTypes(
        member(id('def'), 'derive'),
        [BOOL_T()],
        [
          strLit('foldedLive'),
          arrow(
            [param('read')],
            call(member(id('text'), 'contains'), [
              call(member(id('text'), 'fold'), [
                call(member(id('read'), 'get'), [member(id('props'), 'seedTag')]),
              ]),
              strLit('live'),
            ])
          ),
        ]
      )
    ),
    exprStmt(
      call(member(member(id('def'), 'expose'), 'state'), [strLit('captured'), id('captured')])
    ),
    exprStmt(
      call(member(member(id('def'), 'expose'), 'state'), [strLit('liveTag'), id('liveTag')])
    ),
    exprStmt(
      call(member(member(id('def'), 'expose'), 'state'), [strLit('foldedLive'), id('foldedLive')])
    ),
    exprStmt(call(member(member(id('def'), 'expose'), 'state'), [strLit('val'), id('val')])),
    exprStmt(
      call(member(member(id('def'), 'expose'), 'state'), [strLit('companion'), id('companion')])
    ),
    exprStmt(call(member(member(id('def'), 'expose'), 'action'), [strLit('trySet'), id('trySet')])),
    f.createReturnStatement(
      arrow(
        [param('view')],
        call(member(id('view'), 'el'), [
          strLit('span'),
          f.createObjectLiteralExpression([]),
          f.createArrayLiteralExpression([
            f.createBinaryExpression(
              f.createBinaryExpression(
                call(member(id('view'), 'get'), [id('captured')]),
                ts.SyntaxKind.PlusToken,
                strLit('::')
              ),
              ts.SyntaxKind.PlusToken,
              call(member(id('view'), 'get'), [id('liveTag')])
            ),
          ]),
        ])
      )
    ),
  ];

  stmts.push(
    f.createExportAssignment(
      undefined,
      false,
      call(id('definePrototype'), [
        f.createObjectLiteralExpression([
          property('name', strLit(spec.protoName)),
          property('setup', arrow([param('def')], block(setupBody))),
        ]),
      ])
    )
  );

  return printFile(sourceFile(stmts, `${spec.protoName}.proto.ts`));
}

// ============================================================================
// Unified Spec -> Source Dispatcher & Valid/Negative Corpus Generators (C47)
// ============================================================================

export function emitProgramSource(spec) {
  switch (spec.archetype) {
    case 'values-branches-actions':
      return emitValuesBranchesSource(spec);
    case 'async-tasks-lifecycle':
      return emitAsyncTasksSource(spec);
    case 'composition-context-keys':
      return emitCompositionContextSource(spec);
    case 'view-owner-input-response':
      return emitViewInputSource(spec);
    case 'capture-identity-and-constraints':
      return emitCaptureConstraintSource(spec);
    default:
      throw new Error(`Unknown archetype: ${spec.archetype}`);
  }
}

export function generateValidCorpus(config) {
  const { baseSeed, seedCount } = config;
  const master = createRng(baseSeed);
  const programs = [];

  for (let i = 0; i < seedCount; i += 1) {
    const seedA = master.deriveSeed(`values-${i}`);
    const entryA = generateValuesBranchesSpec(seedA, i);
    const srcA = emitProgramSource(entryA.spec);
    programs.push({
      ...entryA,
      sourceText: srcA,
      replay: createReplayRecord({
        seed: seedA,
        archetype: entryA.spec.archetype,
        config,
        sourceText: srcA,
        schedule: entryA.schedule,
      }),
    });

    const seedB = master.deriveSeed(`tasks-${i}`);
    const entryB = generateAsyncTasksSpec(seedB, i);
    const srcB = emitProgramSource(entryB.spec);
    programs.push({
      ...entryB,
      sourceText: srcB,
      replay: createReplayRecord({
        seed: seedB,
        archetype: entryB.spec.archetype,
        config,
        sourceText: srcB,
        schedule: entryB.schedule,
      }),
    });

    const seedC = master.deriveSeed(`composed-${i}`);
    const entryC = generateCompositionContextSpec(seedC, i);
    const srcC = emitProgramSource(entryC.spec);
    programs.push({
      ...entryC,
      sourceText: srcC,
      replay: createReplayRecord({
        seed: seedC,
        archetype: entryC.spec.archetype,
        config,
        sourceText: srcC,
        schedule: entryC.schedule,
      }),
    });

    const seedD = master.deriveSeed(`view-input-${i}`);
    const entryD = generateViewInputSpec(seedD, i);
    const srcD = emitProgramSource(entryD.spec);
    programs.push({
      ...entryD,
      sourceText: srcD,
      replay: createReplayRecord({
        seed: seedD,
        archetype: entryD.spec.archetype,
        config,
        sourceText: srcD,
        schedule: entryD.schedule,
      }),
    });

    const seedE = master.deriveSeed(`capture-${i}`);
    const entryE = generateCaptureConstraintSpec(seedE, i);
    const srcE = emitProgramSource(entryE.spec);
    programs.push({
      ...entryE,
      sourceText: srcE,
      replay: createReplayRecord({
        seed: seedE,
        archetype: entryE.spec.archetype,
        config,
        sourceText: srcE,
        schedule: entryE.schedule,
      }),
    });
  }

  return programs;
}

/** Strictly separated explicit-rejection negative corpus (C47). */
export function generateNegativeCorpus(config) {
  const rng = createRng(config.baseSeed ^ 0xbad00bad);
  const randNum = rng.range(1, 9);

  const wrapProto = (name, setupStmts, extraImports = [], extraTop = []) => {
    const stmts = [
      importAuthoring(['definePrototype', ...extraImports]),
      ...extraTop,
      f.createExportAssignment(
        undefined,
        false,
        call(id('definePrototype'), [
          f.createObjectLiteralExpression([
            property('name', strLit(name)),
            property('setup', arrow([param('def')], block(setupStmts))),
          ]),
        ])
      ),
    ];
    return printFile(sourceFile(stmts, `${name}.proto.ts`));
  };

  const renderEmpty = () =>
    f.createReturnStatement(
      arrow(
        [param('view')],
        call(member(id('view'), 'el'), [
          strLit('span'),
          f.createObjectLiteralExpression([]),
          f.createArrayLiteralExpression([strLit('neg')]),
        ])
      )
    );

  // 1. Truthy non-boolean condition in if() -> source-invalid
  const truthyCondition = wrapProto('neg-truthy-if', [
    constDecl(
      'n',
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [NUM_T()],
        [
          strLit('n'),
          f.createObjectLiteralExpression([property('initialize', arrow([], numLit(randNum)))]),
        ]
      )
    ),
    constDecl(
      'bad',
      call(member(id('def'), 'derive'), [
        strLit('bad'),
        arrow(
          [param('read')],
          block([
            f.createIfStatement(
              call(member(id('read'), 'get'), [id('n')]),
              block([f.createReturnStatement(strLit('yes'))]),
              block([f.createReturnStatement(strLit('no'))])
            ),
          ])
        ),
      ])
    ),
    exprStmt(call(member(member(id('def'), 'expose'), 'state'), [strLit('bad'), id('bad')])),
    renderEmpty(),
  ]);

  // 2. Implicit number + string coercion -> source-invalid
  const implicitCoercion = wrapProto('neg-implicit-coercion', [
    constDecl(
      'n',
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [NUM_T()],
        [
          strLit('n'),
          f.createObjectLiteralExpression([property('initialize', arrow([], numLit(randNum)))]),
        ]
      )
    ),
    constDecl(
      'bad',
      call(member(id('def'), 'derive'), [
        strLit('bad'),
        arrow(
          [param('read')],
          f.createBinaryExpression(
            strLit('n='),
            ts.SyntaxKind.PlusToken,
            call(member(id('read'), 'get'), [id('n')])
          )
        ),
      ])
    ),
    exprStmt(call(member(member(id('def'), 'expose'), 'state'), [strLit('bad'), id('bad')])),
    renderEmpty(),
  ]);

  // 3. Direct composite === comparison instead of equals() -> source-invalid
  const directRecordEq = wrapProto(
    'neg-record-eq',
    [
      constDecl(
        'n',
        callWithTypes(
          member(member(id('def'), 'state'), 'define'),
          [NUM_T()],
          [
            strLit('n'),
            f.createObjectLiteralExpression([property('initialize', arrow([], numLit(randNum)))]),
          ]
        )
      ),
      constDecl(
        'bad',
        callWithTypes(
          member(id('def'), 'derive'),
          [BOOL_T()],
          [
            strLit('bad'),
            arrow(
              [param('read')],
              block([
                constDecl(
                  'a',
                  f.createObjectLiteralExpression([
                    property('v', call(member(id('read'), 'get'), [id('n')])),
                  ]),
                  typeRef('Box')
                ),
                constDecl(
                  'b',
                  f.createObjectLiteralExpression([
                    property('v', call(member(id('read'), 'get'), [id('n')])),
                  ]),
                  typeRef('Box')
                ),
                f.createReturnStatement(
                  f.createBinaryExpression(id('a'), ts.SyntaxKind.EqualsEqualsEqualsToken, id('b'))
                ),
              ])
            ),
          ]
        )
      ),
      exprStmt(call(member(member(id('def'), 'expose'), 'state'), [strLit('bad'), id('bad')])),
      renderEmpty(),
    ],
    [],
    [
      f.createTypeAliasDeclaration(
        undefined,
        id('Box'),
        undefined,
        f.createTypeLiteralNode([readonlyField('v', NUM_T())])
      ),
    ]
  );

  // 4. Effectful preventDefault response calling set -> source-invalid
  const effectfulResponse = wrapProto('neg-effectful-response', [
    constDecl(
      'enabled',
      callWithTypes(
        member(member(id('def'), 'state'), 'define'),
        [BOOL_T()],
        [
          strLit('enabled'),
          f.createObjectLiteralExpression([property('initialize', arrow([], boolLit(true)))]),
        ]
      )
    ),
    constDecl('noop', call(member(id('def'), 'action'), [strLit('noop'), arrow([], block([]))])),
    exprStmt(
      call(member(member(id('def'), 'event'), 'on'), [
        strLit('key.down'),
        id('noop'),
        f.createObjectLiteralExpression([
          property(
            'preventDefault',
            arrow(
              [param('read', typeRef('any'))],
              block([
                exprStmt(call(member(id('read'), 'set'), [id('enabled'), boolLit(false)])),
                f.createReturnStatement(boolLit(true)),
              ])
            )
          ),
        ]),
      ])
    ),
    renderEmpty(),
  ]);

  // 5. Recursive data type -> source-invalid
  const recursiveData = wrapProto(
    'neg-recursive-data',
    [
      constDecl(
        'node',
        callWithTypes(
          member(member(id('def'), 'state'), 'define'),
          [typeRef('NodeRec')],
          [
            strLit('node'),
            f.createObjectLiteralExpression([
              property(
                'initialize',
                arrow([], f.createObjectLiteralExpression([property('kind', strLit('leaf'))]))
              ),
            ]),
          ]
        )
      ),
      exprStmt(call(member(member(id('def'), 'expose'), 'state'), [strLit('node'), id('node')])),
      renderEmpty(),
    ],
    [],
    [
      f.createTypeAliasDeclaration(
        undefined,
        id('NodeRec'),
        undefined,
        f.createUnionTypeNode([
          f.createTypeLiteralNode([readonlyField('kind', f.createLiteralTypeNode(strLit('leaf')))]),
          f.createTypeLiteralNode([
            readonlyField('kind', f.createLiteralTypeNode(strLit('branch'))),
            readonlyField('next', typeRef('NodeRec')),
          ]),
        ])
      ),
    ]
  );

  // 6. Extern missing target ('vue3') -> produces valid IR, fails closed on emitVue3 (backend-missing / extern target)
  const targetRestrictedExtern = wrapProto(
    'neg-extern-target',
    [
      constDecl(
        'val',
        callWithTypes(
          member(member(id('def'), 'state'), 'define'),
          [STR_T()],
          [
            strLit('val'),
            f.createObjectLiteralExpression([property('initialize', arrow([], strLit('')))]),
          ]
        )
      ),
      constDecl(
        'job',
        callWithTypes(
          member(id('def'), 'task'),
          [f.createTupleTypeNode([]), VOID_T()],
          [
            strLit('job'),
            f.createObjectLiteralExpression([property('policy', strLit('latest'))]),
            arrow(
              [param('task')],
              block([
                constDecl(
                  'res',
                  f.createAwaitExpression(call(member(id('task'), 'await'), [id('reactOnly')]))
                ),
                exprStmt(call(member(id('task'), 'set'), [id('val'), id('res')])),
              ]),
              undefined,
              true
            ),
          ]
        )
      ),
      constDecl(
        'go',
        call(member(id('def'), 'action'), [
          strLit('go'),
          arrow([param('run')], block([exprStmt(call(member(id('run'), 'start'), [id('job')]))])),
        ])
      ),
      exprStmt(call(member(member(id('def'), 'expose'), 'action'), [strLit('go'), id('go')])),
      renderEmpty(),
    ],
    ['declareExtern'],
    [
      constDecl(
        'reactOnly',
        callWithTypes(
          id('declareExtern'),
          [f.createTupleTypeNode([]), STR_T()],
          [
            f.createObjectLiteralExpression([
              property('name', strLit('stage5.react-only')),
              property('effect', strLit('after-state-commit')),
              property('lifetime', strLit('task')),
              property('async', boolLit(true)),
              property('targets', f.createArrayLiteralExpression([strLit('react')])),
            ]),
          ]
        )
      ),
    ]
  );

  // 7. Required Context consumer without provider -> produces valid IR, fails closed at runtime with missing-provider
  const missingRequiredContext = wrapProto(
    'neg-missing-context',
    [
      constDecl('req', call(member(member(id('def'), 'context'), 'consume'), [id('REQ_KEY')])),
      f.createReturnStatement(
        arrow(
          [param('view')],
          call(member(id('view'), 'el'), [
            strLit('span'),
            f.createObjectLiteralExpression([]),
            f.createArrayLiteralExpression([call(member(id('view'), 'get'), [id('req')])]),
          ])
        )
      ),
    ],
    ['createContextKey'],
    [
      constDecl(
        'REQ_KEY',
        callWithTypes(id('createContextKey'), [STR_T()], [strLit('stage5-missing-req')])
      ),
    ]
  );

  return [
    {
      name: 'truthy-non-boolean-condition',
      stage: 'produce',
      expectedCategory: 'source-invalid',
      sourceText: truthyCondition,
    },
    {
      name: 'implicit-number-string-coercion',
      stage: 'produce',
      expectedCategory: 'source-invalid',
      sourceText: implicitCoercion,
    },
    {
      name: 'direct-record-operator-equality',
      stage: 'produce',
      expectedCategory: 'source-invalid',
      sourceText: directRecordEq,
    },
    {
      name: 'effectful-prevent-default',
      stage: 'produce',
      expectedCategory: 'source-invalid',
      sourceText: effectfulResponse,
    },
    {
      name: 'recursive-data-type',
      stage: 'produce',
      expectedCategory: 'compiler-missing',
      sourceText: recursiveData,
    },
    {
      name: 'extern-unsupported-target-vue3',
      stage: 'emit',
      target: 'vue3',
      expectedCategory: 'extern-unbound-or-backend',
      sourceText: targetRestrictedExtern,
    },
    {
      name: 'missing-required-context-provider',
      stage: 'runtime',
      expectedErrorCode: 'missing-provider',
      sourceText: missingRequiredContext,
    },
  ];
}

export { deepSame };
