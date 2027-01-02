// The Dart printer adds the parentheses Dart's grammar needs and breaks lines where `dart format`
// (tall style, language 3.7+) does. The expected text was checked with `dart format
// --language-version=latest` (Dart 3.14.3) and left unchanged by it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { printLibrary } from '../src/emit/dart-ast.ts';

test('the Dart printer keeps precedence and prints dart format output', () => {
  const n = (name) => ({ kind: 'name', name });
  const d = (value) => ({ kind: 'double', value });
  const bin = (op, left, right) => ({ kind: 'binary', op, left, right });
  const call = (f, args) => ({ kind: 'call', fn: typeof f === 'string' ? n(f) : f, args });
  const ret = (value) => ({ kind: 'return', value });
  const long = (s) => n(s.padEnd(24, 'x'));
  const list = { name: 'List', args: [{ name: 'String' }] };
  const copy = (field) =>
    call(
      {
        kind: 'member',
        on: { kind: 'name', name: 'List', types: [{ name: 'String' }] },
        name: 'unmodifiable',
      },
      [n(field)]
    );
  const same = (field) =>
    call('sameTokens', [n(field), { kind: 'member', on: n('other'), name: field }]);
  const lib = {
    header: ['ignore_for_file: unnecessary_cast'],
    imports: [{ uri: 'package:flutter/widgets.dart' }, { uri: 'support.dart', as: 'support' }],
    decls: [
      {
        kind: 'class',
        modifier: 'final',
        name: 'Sample',
        members: [
          {
            kind: 'ctor',
            const: true,
            params: [],
            named: [
              { name: 'key', formal: 'super' },
              { name: 'label', formal: 'this', default: { kind: 'string', value: "it's $5\n" } },
              { name: 'count', formal: 'this', required: true },
              { name: 'onChange', formal: 'this' },
            ],
          },
          undefined,
          { kind: 'field', final: true, type: { name: 'String' }, name: 'label' },
          { kind: 'field', final: true, type: { name: 'double' }, name: 'count' },
          {
            kind: 'field',
            final: true,
            type: { name: 'ValueChanged', args: [{ name: 'String' }], nullable: true },
            name: 'onChange',
          },
          undefined,
          {
            kind: 'method',
            ret: { name: 'double' },
            name: 'precedence',
            params: [
              { name: 'a', type: { name: 'double' } },
              { name: 'b', type: { name: 'double' } },
            ],
            body: [
              {
                kind: 'final',
                name: 'x',
                init: { kind: 'unary', op: '-', expr: { kind: 'unary', op: '-', expr: n('a') } },
              },
              {
                kind: 'final',
                name: 'y',
                init: bin('*', bin('+', n('a'), n('b')), bin('-', n('a'), bin('-', n('b'), d(-0)))),
              },
              {
                kind: 'final',
                name: 'z',
                init: bin('==', bin('==', n('a'), n('b')), { kind: 'bool', value: true }),
              },
              {
                kind: 'final',
                name: 'w',
                init: call({ kind: 'member', on: bin('+', n('x'), n('y')), name: 'remainder' }, [
                  d(NaN),
                ]),
              },
              {
                kind: 'if',
                cond: {
                  kind: 'unary',
                  op: '!',
                  expr: bin('&&', n('z'), {
                    kind: 'cond',
                    test: n('z'),
                    then: { kind: 'bool', value: false },
                    else: n('z'),
                  }),
                },
                then: [],
                else: [
                  {
                    kind: 'if',
                    cond: bin(
                      '<',
                      call({ kind: 'member', on: n('label'), name: 'compareTo' }, [
                        { kind: 'string', value: 'b' },
                      ]),
                      { kind: 'int', value: 0 }
                    ),
                    then: [ret(d(1e21))],
                    else: [ret(d(Infinity))],
                  },
                ],
              },
              ret(bin('+', n('w'), d(-1.5))),
            ],
          },
          undefined,
          {
            kind: 'method',
            ret: { name: 'String' },
            name: 'layout',
            params: [
              { name: 'firstParameterName', type: { name: 'String' } },
              { name: 'secondParameterName', type: { name: 'String', nullable: true } },
              { name: 'third', type: { name: 'bool' } },
            ],
            body: [
              {
                kind: 'if',
                cond: n('secondParameterName'),
                bind: 'second',
                then: [ret(n('second'))],
              },
              {
                kind: 'block',
                label: 'scope',
                body: [
                  { kind: 'if', cond: n('third'), then: [{ kind: 'break', label: 'scope' }] },
                  {
                    kind: 'expr',
                    expr: bin(
                      '=',
                      n('firstParameterName'),
                      bin('+', long('alpha'), bin('+', long('beta'), long('gamma')))
                    ),
                  },
                ],
              },
              ret({
                kind: 'cond',
                test: bin('&&', long('condition'), long('other')),
                then: bin('+', long('whenTrue'), long('more')),
                else: long('whenFalse'),
              }),
            ],
          },
          undefined,
          {
            kind: 'method',
            override: true,
            ret: { name: 'Widget' },
            name: 'build',
            params: [{ name: 'context', type: { name: 'BuildContext' } }],
            body: [
              { kind: 'expr', expr: call('setState', [{ kind: 'closure', body: [] }]) },
              {
                kind: 'final',
                name: 'tokens',
                init: call(
                  {
                    kind: 'member',
                    on: { kind: 'name', name: 'List', types: [{ name: 'String' }] },
                    name: 'unmodifiable',
                  },
                  [
                    {
                      kind: 'list',
                      type: { name: 'String' },
                      items: ['first-token-value', 'second-token-value', 'third'].map((value) => ({
                        kind: 'string',
                        value,
                      })),
                    },
                  ]
                ),
              },
              ret(
                call('Column', [
                  {
                    kind: 'named',
                    name: 'mainAxisSize',
                    value: { kind: 'member', on: n('MainAxisSize'), name: 'min' },
                  },
                  {
                    kind: 'named',
                    name: 'children',
                    value: {
                      kind: 'list',
                      items: [
                        call('Text', [n('label')]),
                        call('TokenStyle', [
                          { kind: 'named', name: 'tokens', value: n('tokens') },
                          {
                            kind: 'named',
                            name: 'child',
                            value: {
                              kind: 'call',
                              const: true,
                              fn: { kind: 'member', on: n('SizedBox'), name: 'shrink' },
                              args: [],
                            },
                          },
                        ]),
                      ],
                    },
                  },
                ])
              ),
            ],
          },
          undefined,
          {
            kind: 'method',
            getter: true,
            ret: { name: 'bool' },
            name: 'ready',
            body: bin('>=', n('count'), d(0)),
          },
        ],
      },
      {
        kind: 'class',
        modifier: 'sealed',
        name: 'Shape',
        members: [
          { kind: 'ctor', const: true, params: [] },
          undefined,
          { kind: 'method', getter: true, ret: { name: 'String' }, name: 'kind' },
        ],
      },
      {
        kind: 'class',
        modifier: 'final',
        name: 'Lists',
        extends: { name: 'Shape' },
        members: [
          {
            kind: 'ctor',
            params: [],
            named: [{ name: 'first', type: list, required: true }],
            inits: [
              { field: 'first', value: copy('first') },
              { field: 'second', value: copy('first') },
            ],
          },
          {
            kind: 'ctor',
            selector: 'both',
            params: [],
            named: [
              { name: 'first', type: list, required: true },
              { name: 'secondxxxxxxxxxxxxxxxxxxxxxxx', type: list, required: true },
            ],
            inits: [
              { field: 'first', value: copy('first') },
              { field: 'second', value: copy('secondxxxxxxxxxxxxxxxxxxxxxxx') },
            ],
          },
          undefined,
          { kind: 'field', final: true, type: list, name: 'first' },
          { kind: 'field', final: true, type: list, name: 'second' },
          undefined,
          {
            kind: 'method',
            override: true,
            getter: true,
            ret: { name: 'String' },
            name: 'kind',
            body: {
              kind: 'cond',
              test: { kind: 'member', on: n('first'), name: 'isEmpty' },
              then: { kind: 'string', value: 'empty' },
              else: { kind: 'cond', test: n('flag'), then: n('second'), else: n('third') },
            },
          },
          undefined,
          {
            kind: 'operator',
            op: '==',
            override: true,
            ret: { name: 'bool' },
            params: [{ name: 'other', type: { name: 'Object' } }],
            body: bin(
              '&&',
              bin('&&', { kind: 'is', expr: n('other'), type: { name: 'Lists' } }, same('first')),
              same('second')
            ),
          },
          undefined,
          {
            kind: 'method',
            override: true,
            getter: true,
            ret: { name: 'int' },
            name: 'hashCode',
            body: call({ kind: 'member', on: n('Object'), name: 'hash' }, [
              n('Lists'),
              call({ kind: 'member', on: n('Object'), name: 'hashAll' }, [n('first')]),
              call({ kind: 'member', on: n('Object'), name: 'hashAll' }, [n('second')]),
            ]),
          },
          undefined,
          {
            kind: 'method',
            ret: { name: 'String' },
            name: 'pick',
            params: [{ name: 'shape', type: { name: 'Shape' } }],
            body: [
              {
                kind: 'switch',
                subject: n('shape'),
                cases: [
                  {
                    type: { name: 'Lists' },
                    body: [ret({ kind: 'member', on: n('shape'), name: 'kind' })],
                  },
                  { type: { name: 'Other' }, body: [{ kind: 'break' }] },
                ],
              },
              ret({
                kind: 'member',
                on: { kind: 'as', expr: n('shape'), type: { name: 'Lists' } },
                name: 'kind',
              }),
            ],
          },
        ],
      },
    ],
  };
  assert.equal(
    printLibrary(lib),
    String.raw`// ignore_for_file: unnecessary_cast

import 'package:flutter/widgets.dart';

import 'support.dart' as support;

final class Sample {
  const Sample({
    super.key,
    this.label = 'it\'s \$5\n',
    required this.count,
    this.onChange,
  });

  final String label;
  final double count;
  final ValueChanged<String>? onChange;

  double precedence(double a, double b) {
    final x = -(-a);
    final y = (a + b) * (a - (b - -0.0));
    final z = (a == b) == true;
    final w = (x + y).remainder(double.nan);
    if (!(z && (z ? false : z))) {
    } else if (label.compareTo('b') < 0) {
      return 1e+21;
    } else {
      return double.infinity;
    }
    return w + -1.5;
  }

  String layout(
    String firstParameterName,
    String? secondParameterName,
    bool third,
  ) {
    if (secondParameterName case final second?) {
      return second;
    }
    scope:
    {
      if (third) {
        break scope;
      }
      firstParameterName =
          alphaxxxxxxxxxxxxxxxxxxx +
          (betaxxxxxxxxxxxxxxxxxxxx + gammaxxxxxxxxxxxxxxxxxxx);
    }
    return conditionxxxxxxxxxxxxxxx && otherxxxxxxxxxxxxxxxxxxx
        ? whenTruexxxxxxxxxxxxxxxx + morexxxxxxxxxxxxxxxxxxxx
        : whenFalsexxxxxxxxxxxxxxx;
  }

  @override
  Widget build(BuildContext context) {
    setState(() {});
    final tokens = List<String>.unmodifiable(<String>[
      'first-token-value',
      'second-token-value',
      'third',
    ]);
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(label),
        TokenStyle(tokens: tokens, child: const SizedBox.shrink()),
      ],
    );
  }

  bool get ready => count >= 0.0;
}

sealed class Shape {
  const Shape();

  String get kind;
}

final class Lists extends Shape {
  Lists({required List<String> first})
    : first = List<String>.unmodifiable(first),
      second = List<String>.unmodifiable(first);
  Lists.both({
    required List<String> first,
    required List<String> secondxxxxxxxxxxxxxxxxxxxxxxx,
  }) : first = List<String>.unmodifiable(first),
       second = List<String>.unmodifiable(secondxxxxxxxxxxxxxxxxxxxxxxx);

  final List<String> first;
  final List<String> second;

  @override
  String get kind => first.isEmpty
      ? 'empty'
      : flag
      ? second
      : third;

  @override
  bool operator ==(Object other) =>
      other is Lists &&
      sameTokens(first, other.first) &&
      sameTokens(second, other.second);

  @override
  int get hashCode =>
      Object.hash(Lists, Object.hashAll(first), Object.hashAll(second));

  String pick(Shape shape) {
    switch (shape) {
      case Lists():
        return shape.kind;
      case Other():
        break;
    }
    return (shape as Lists).kind;
  }
}
`
  );
  assert.equal(
    printLibrary({ imports: [{ uri: '\u202Eabc\u202C/proto_support.dart' }], decls: [] }),
    "import '\\u202Eabc\\u202C/proto_support.dart';\n"
  );
});

test('Dart calls keep their receiver and type arguments across line breaks', () => {
  const print = (body) =>
    printLibrary({
      imports: [],
      decls: [{ kind: 'fn', name: 'read', ret: { name: 'Object' }, params: [], body }],
    });
  const call = (on, name, types) => ({
    kind: 'call',
    fn: { kind: 'member', on, name },
    args: [],
    types,
  });
  const strings = (on) => call(on, 'whereType', [{ name: 'String' }]);
  const negative = { kind: 'int', value: -7 };
  assert.equal(print(call(negative, 'abs')), 'Object read() => (-7).abs();\n');
  assert.equal(print({ kind: 'unary', op: '-', expr: negative }), 'Object read() => -(-7);\n');
  assert.equal(
    print(call({ kind: 'arrow', value: negative }, 'call')),
    'Object read() => (() => -7).call();\n'
  );

  const selected = {
    kind: 'binary',
    op: '??',
    left: { kind: 'name', name: 'currentlySelectedItems' },
    right: { kind: 'name', name: 'previouslySelectedItems' },
  };
  assert.equal(
    print(call(strings(selected), 'toList')),
    `Object read() => (currentlySelectedItems ?? previouslySelectedItems)
    .whereType<String>()
    .toList();
`
  );
  const values = {
    kind: 'list',
    type: { name: 'Object' },
    items: [
      { kind: 'string', value: '$currentSelection' },
      { kind: 'string', value: 'Use the previously selected items when none are available' },
    ],
  };
  assert.equal(
    print(strings(values)),
    `Object read() => <Object>[
  '\\$currentSelection',
  'Use the previously selected items when none are available',
].whereType<String>();
`
  );
});

test('Dart prints statement closures inside callees and chained collection calls', () => {
  const invoke = (fn, args = []) => ({ kind: 'call', fn, args });
  const member = (on, name) => ({ kind: 'member', on, name });
  const returning = (value, params = []) => ({
    kind: 'closure',
    params,
    body: [{ kind: 'return', value }],
  });
  const seven = { kind: 'int', value: 7 };
  const values = { kind: 'list', type: { name: 'int' }, items: [seven] };
  const stringify = returning(invoke(member({ kind: 'name', name: 'n' }, 'toString')), [
    { name: 'n' },
  ]);
  const mapped = {
    ...invoke(member(values, 'map'), [stringify]),
    types: [{ name: 'String' }],
  };
  const collected = invoke(member(mapped, 'toList'), [
    { kind: 'named', name: 'growable', value: { kind: 'bool', value: false } },
  ]);
  const fn = (name, body) => ({ kind: 'fn', name, ret: { name: 'Object' }, params: [], body });
  assert.equal(
    printLibrary({
      imports: [],
      decls: [fn('read', invoke(returning(seven))), fn('labels', collected)],
    }),
    `Object read() => (() {
  return 7;
})();

Object labels() => <int>[7].map<String>((n) {
  return n.toString();
}).toList(growable: false);
`
  );
});

test('the Dart printer formats top-level consts, arrow closures and null-coalescing', () => {
  const n = (name) => ({ kind: 'name', name });
  const m = (on, name) => ({ kind: 'member', on, name });
  const bin = (op, left, right) => ({ kind: 'binary', op, left, right });
  const call = (fn, args) => ({ kind: 'call', fn: typeof fn === 'string' ? n(fn) : fn, args });
  const lib = {
    imports: [{ uri: 'package:flutter/widgets.dart' }, { uri: 'proto_support.dart' }],
    decls: [
      {
        kind: 'class',
        modifier: 'final',
        name: 'Marker',
        members: [{ kind: 'ctor', const: true, selector: '_', params: [] }],
      },
      {
        kind: 'const',
        name: 'SHORT',
        init: call(
          {
            kind: 'name',
            name: 'ProtoContextKey',
            types: [{ name: 'Marker' }, { name: 'double' }],
          },
          [{ kind: 'string', value: 'short' }, n('sameNumber')]
        ),
      },
      {
        kind: 'const',
        name: 'LONG_CONTEXT_KEY',
        init: call(
          {
            kind: 'name',
            name: 'ProtoContextKey',
            types: [{ name: 'ContextProviderContext0' }, { name: 'String' }],
          },
          [{ kind: 'string', value: 'level' }, n('sameValue')]
        ),
      },
      {
        kind: 'const',
        name: 'VERY_LONG_CONTEXT_KEY_NAME',
        init: call(
          {
            kind: 'name',
            name: 'ProtoContextKey',
            types: [{ name: 'VeryLongProviderNameContext0' }, { name: 'String' }],
          },
          [{ kind: 'string', value: 'v' }, n('sameValue')]
        ),
      },
      {
        kind: 'class',
        name: 'Host',
        members: [
          {
            kind: 'method',
            ret: { name: 'Widget' },
            name: 'build',
            params: [{ name: 'context', type: { name: 'BuildContext' } }],
            body: [
              { kind: 'final', name: 'p0', init: m(n('widget'), 'value') },
              {
                kind: 'return',
                value: call(m(n('LONG_CONTEXT_KEY'), 'provideValue'), [
                  { kind: 'named', name: 'sourceToken', value: n('this') },
                  { kind: 'named', name: 'value', value: n('p0') },
                  {
                    kind: 'named',
                    name: 'read',
                    value: {
                      kind: 'closure',
                      body: {
                        kind: 'cond',
                        test: n('mounted'),
                        then: m(n('widget'), 'value'),
                        else: n('p0'),
                      },
                    },
                  },
                  {
                    kind: 'named',
                    name: 'child',
                    value: bin('??', bin('??', m(n('widget'), 'first'), m(n('widget'), 'second')), {
                      kind: 'call',
                      const: true,
                      fn: m(n('SizedBox'), 'shrink'),
                      args: [],
                    }),
                  },
                ]),
              },
            ],
          },
          undefined,
          {
            kind: 'method',
            ret: { name: 'bool' },
            name: 'precedence',
            params: [
              { name: 'a', type: { name: 'bool', nullable: true } },
              { name: 'b', type: { name: 'bool', nullable: true } },
              { name: 'c', type: { name: 'bool' } },
            ],
            body: [
              {
                kind: 'return',
                value: bin(
                  '??',
                  { kind: 'cond', test: n('c'), then: n('a'), else: n('b') },
                  bin('??', n('b'), bin('||', n('c'), { kind: 'bool', value: false }))
                ),
              },
            ],
          },
        ],
      },
    ],
  };
  assert.equal(
    printLibrary(lib),
    String.raw`import 'package:flutter/widgets.dart';

import 'proto_support.dart';

final class Marker {
  const Marker._();
}

const SHORT = ProtoContextKey<Marker, double>('short', sameNumber);

const LONG_CONTEXT_KEY = ProtoContextKey<ContextProviderContext0, String>(
  'level',
  sameValue,
);

const VERY_LONG_CONTEXT_KEY_NAME =
    ProtoContextKey<VeryLongProviderNameContext0, String>('v', sameValue);

class Host {
  Widget build(BuildContext context) {
    final p0 = widget.value;
    return LONG_CONTEXT_KEY.provideValue(
      sourceToken: this,
      value: p0,
      read: () => mounted ? widget.value : p0,
      child: widget.first ?? widget.second ?? const SizedBox.shrink(),
    );
  }

  bool precedence(bool? a, bool? b, bool c) {
    return (c ? a : b) ?? (b ?? c || false);
  }
}
`
  );
});

test('the Dart printer formats transactional, record, pattern, lifecycle and cleanup nodes', () => {
  const n = (name) => ({ kind: 'name', name });
  const mem = (on, name, nullAware = false) => ({
    kind: 'member',
    on,
    name,
    ...(nullAware ? { nullAware: true } : {}),
  });
  const call = (fn, args = [], types) => ({
    kind: 'call',
    fn: typeof fn === 'string' ? n(fn) : fn,
    ...(types ? { types } : {}),
    args,
  });
  const bin = (op, left, right) => ({ kind: 'binary', op, left, right });
  const named = (name, value) => ({ kind: 'named', name, value });
  const ret = (value) => ({ kind: 'return', ...(value !== undefined ? { value } : {}) });
  const lib = {
    imports: [{ uri: 'package:flutter/widgets.dart' }, { uri: 'proto_support.dart' }],
    decls: [
      {
        kind: 'class',
        name: 'TxState',
        members: [
          {
            kind: 'field',
            late: true,
            final: true,
            name: '_actions',
            init: call('ProtoActionDispatcher', [{ kind: 'closure', body: n('mounted') }]),
          },
          undefined,
          {
            kind: 'method',
            override: true,
            ret: { name: 'void' },
            name: 'didUpdateWidget',
            params: [{ name: 'oldWidget', type: { name: 'Tx' }, covariant: true }],
            body: [
              { kind: 'expr', expr: call(mem(n('super'), 'didUpdateWidget'), [n('oldWidget')]) },
              {
                kind: 'final',
                name: 'fallback',
                init: bin('??', n('a'), { kind: 'cond', test: n('b'), then: n('c'), else: n('d') }),
              },
              {
                kind: 'final',
                name: 'chosen',
                init: { kind: 'cond', test: bin('??', n('a'), n('b')), then: n('c'), else: n('d') },
              },
            ],
          },
          undefined,
          {
            kind: 'method',
            ret: { name: 'void' },
            name: '_endView',
            optionalParams: [
              {
                name: 'parentErrors',
                type: { name: 'List', args: [{ name: 'FlutterErrorDetails' }], nullable: true },
              },
            ],
            body: [
              {
                kind: 'final',
                name: 'errors',
                init: bin('??', n('parentErrors'), {
                  kind: 'list',
                  type: { name: 'FlutterErrorDetails' },
                  items: [],
                }),
              },
              {
                kind: 'try',
                body: [{ kind: 'expr', expr: call('_cleanup') }],
                error: 'error',
                stack: 'stack',
                catchBody: [
                  {
                    kind: 'expr',
                    expr: call(mem(n('errors'), 'add'), [
                      call('FlutterErrorDetails', [
                        named('exception', n('error')),
                        named('stack', n('stack')),
                        named('library', { kind: 'string', value: 'proto_ui' }),
                      ]),
                    ]),
                  },
                ],
              },
              {
                kind: 'forIn',
                name: 'error',
                iterable: n('errors'),
                body: [
                  { kind: 'expr', expr: call(mem(n('FlutterError'), 'reportError'), [n('error')]) },
                ],
              },
            ],
          },
          undefined,
          {
            kind: 'method',
            ret: { name: 'ProtoActionDispatch', args: [{ name: 'double' }] },
            name: '_run',
            params: [{ name: 'amount', type: { name: 'double' } }],
            body: [
              ret(
                call(
                  mem(n('_actions'), 'run'),
                  [
                    {
                      kind: 'closure',
                      body: [
                        { kind: 'var', name: 'pending', init: n('_count') },
                        {
                          kind: 'fn',
                          ret: { name: 'double' },
                          name: 'read_sum',
                          params: [],
                          body: [ret(bin('+', n('pending'), n('amount')))],
                        },
                        { kind: 'var', name: 'emptySlot', type: { record: [], nullable: true } },
                        {
                          kind: 'var',
                          name: 'oneSlot',
                          type: { record: [{ name: 'double' }], nullable: true },
                        },
                        {
                          kind: 'var',
                          name: 'pairSlot',
                          type: {
                            record: [{ name: 'double' }, { name: 'String' }],
                            nullable: true,
                          },
                        },
                        {
                          kind: 'expr',
                          expr: bin('=', n('emptySlot'), { kind: 'record', items: [] }),
                        },
                        {
                          kind: 'expr',
                          expr: bin('=', n('oneSlot'), { kind: 'record', items: [n('pending')] }),
                        },
                        {
                          kind: 'expr',
                          expr: bin('=', n('pairSlot'), {
                            kind: 'record',
                            items: [call('read_sum'), { kind: 'string', value: 'ok' }],
                          }),
                        },
                        {
                          kind: 'if',
                          cond: n('emptySlot'),
                          pattern: { kind: 'emptyRecord' },
                          then: [
                            {
                              kind: 'expr',
                              expr: call(mem(n('_actions'), 'effect'), [
                                {
                                  kind: 'closure',
                                  body: [
                                    {
                                      kind: 'expr',
                                      expr: call(mem(mem(n('widget'), 'onPing'), 'call', true)),
                                    },
                                  ],
                                },
                              ]),
                            },
                          ],
                        },
                        {
                          kind: 'if',
                          cond: n('oneSlot'),
                          pattern: {
                            kind: 'typedVar',
                            type: { record: [{ name: 'double' }] },
                            name: 'one',
                          },
                          then: [
                            {
                              kind: 'expr',
                              expr: call(mem(n('_actions'), 'effect'), [
                                {
                                  kind: 'closure',
                                  body: [
                                    {
                                      kind: 'expr',
                                      expr: call(mem(mem(n('widget'), 'onOne'), 'call', true), [
                                        mem(n('one'), '$1'),
                                      ]),
                                    },
                                  ],
                                },
                              ]),
                            },
                          ],
                        },
                        {
                          kind: 'if',
                          cond: n('pairSlot'),
                          pattern: {
                            kind: 'typedVar',
                            type: { record: [{ name: 'double' }, { name: 'String' }] },
                            name: 'prepared',
                          },
                          then: [
                            {
                              kind: 'expr',
                              expr: call(mem(n('_actions'), 'effect'), [
                                {
                                  kind: 'closure',
                                  body: [
                                    {
                                      kind: 'expr',
                                      expr: call(mem(mem(n('widget'), 'onPair'), 'call', true), [
                                        mem(n('prepared'), '$1'),
                                      ]),
                                    },
                                  ],
                                },
                              ]),
                            },
                          ],
                        },
                        {
                          kind: 'expr',
                          expr: call(
                            mem(mem(n('WidgetsBinding'), 'instance'), 'addPostFrameCallback'),
                            [{ kind: 'closure', params: [{ name: '_' }], body: [ret()] }]
                          ),
                        },
                        ret(n('pending')),
                      ],
                    },
                  ],
                  [{ name: 'double' }]
                )
              ),
            ],
          },
        ],
      },
    ],
  };
  assert.equal(
    printLibrary(lib),
    String.raw`import 'package:flutter/widgets.dart';

import 'proto_support.dart';

class TxState {
  late final _actions = ProtoActionDispatcher(() => mounted);

  @override
  void didUpdateWidget(covariant Tx oldWidget) {
    super.didUpdateWidget(oldWidget);
    final fallback = a ?? (b ? c : d);
    final chosen = a ?? b ? c : d;
  }

  void _endView([List<FlutterErrorDetails>? parentErrors]) {
    final errors = parentErrors ?? <FlutterErrorDetails>[];
    try {
      _cleanup();
    } catch (error, stack) {
      errors.add(
        FlutterErrorDetails(
          exception: error,
          stack: stack,
          library: 'proto_ui',
        ),
      );
    }
    for (final error in errors) {
      FlutterError.reportError(error);
    }
  }

  ProtoActionDispatch<double> _run(double amount) {
    return _actions.run<double>(() {
      var pending = _count;
      double read_sum() {
        return pending + amount;
      }
      ()? emptySlot;
      (double,)? oneSlot;
      (double, String)? pairSlot;
      emptySlot = ();
      oneSlot = (pending,);
      pairSlot = (read_sum(), 'ok');
      if (emptySlot case ()) {
        _actions.effect(() {
          widget.onPing?.call();
        });
      }
      if (oneSlot case final (double,) one) {
        _actions.effect(() {
          widget.onOne?.call(one.$1);
        });
      }
      if (pairSlot case final (double, String) prepared) {
        _actions.effect(() {
          widget.onPair?.call(prepared.$1);
        });
      }
      WidgetsBinding.instance.addPostFrameCallback((_) {
        return;
      });
      return pending;
    });
  }
}
`
  );
});

test('Dart string literals and import URIs retain exact escaping', () => {
  const cases = [
    ['', "''"],
    ['plain-样式 [&] extra', "'plain-样式 [&] extra'"],
    ['a\'double"\\$\n\u0000', String.raw`'a\'double"\\\$\n\u0000'`],
    ['\u202a\u202e\u2066\u2069', String.raw`'\u202A\u202E\u2066\u2069'`],
    ['\ud800', String.raw`'\ud800'`],
    ['🌈', "'🌈'"],
  ];
  for (const [value, expected] of cases) {
    const lib = {
      imports: [{ uri: value }],
      decls: [{ kind: 'const', name: 'value', init: { kind: 'string', value } }],
    };
    assert.equal(printLibrary(lib), `import ${expected};\n\nconst value = ${expected};\n`);
  }
});
