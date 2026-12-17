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
        mods: 'final',
        name: 'Sample',
        members: [
          {
            kind: 'ctor',
            const: true,
            name: 'Sample',
            params: [],
            named: [
              { name: 'key', formal: 'super' },
              { name: 'label', formal: 'this', default: { kind: 'string', value: "it's $5\n" } },
              { name: 'count', formal: 'this', required: true },
              { name: 'onChange', formal: 'this' },
            ],
          },
          undefined,
          { kind: 'field', mods: 'final', type: { name: 'String' }, name: 'label' },
          { kind: 'field', mods: 'final', type: { name: 'double' }, name: 'count' },
          {
            kind: 'field',
            mods: 'final',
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
        mods: 'sealed',
        name: 'Shape',
        members: [
          { kind: 'ctor', const: true, name: 'Shape', params: [] },
          undefined,
          { kind: 'method', getter: true, ret: { name: 'String' }, name: 'kind' },
        ],
      },
      {
        kind: 'class',
        mods: 'final',
        name: 'Lists',
        extends: { name: 'Shape' },
        members: [
          {
            kind: 'ctor',
            name: 'Lists',
            params: [],
            named: [{ name: 'first', type: list, required: true }],
            inits: [
              { field: 'first', value: copy('first') },
              { field: 'second', value: copy('first') },
            ],
          },
          {
            kind: 'ctor',
            name: 'Lists.both',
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
          { kind: 'field', mods: 'final', type: list, name: 'first' },
          { kind: 'field', mods: 'final', type: list, name: 'second' },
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
            kind: 'method',
            override: true,
            ret: { name: 'bool' },
            name: 'operator ==',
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
});
