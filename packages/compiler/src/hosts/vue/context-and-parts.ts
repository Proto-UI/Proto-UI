/** Vue context injection/provision, anatomy part bindings, and portal overlay hosts. */
import ts from 'typescript';
import type {
  NativeContextProvider,
  NativeContextRead,
  NativePortalView,
} from '../../emit/typescript-local.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  property,
} from '../../emit/typescript-ast.ts';
import { tsBlock as block, tsVariable as variable } from '../../emit/typescript-flow.ts';
import {
  object,
  stmt,
  type VueAnatomyHost,
  type VueContextKeyIR,
  type VueContextValue,
  type VueHostState,
} from './ast.ts';
import { anatomyTables, contextChecks } from './declarations.ts';

export function bindContextKey(
  state: VueHostState,
  key: VueContextKeyIR,
  value: VueContextValue,
  imported?: string
) {
  const reference = state.declare.contextKey(key, value, imported);
  contextChecks.set(reference, value.check);
  return reference;
}

export function bindContextRead(
  state: VueHostState,
  key: ts.Expression,
  type: ts.TypeNode,
  debugName: string,
  origin: string,
  optional?: boolean
): NativeContextRead {
  const check = contextChecks.get(key)?.();
  if (!check) throw new TypeError(`Missing Vue context check for ${debugName}.`);
  const { legacy, names, imports, vm, vue, inputNames, contextInjections } = state;
  if (legacy) {
    // Vue 2 still proxies injections and normalized props onto the same instance.
    let name: string;
    do name = names.take(optional ? 'puiContext' : `context_${debugName}`);
    while (inputNames.has(name));
    contextInjections.push({
      name,
      key,
      type: f.createFunctionTypeNode(undefined, [], type),
    });
    if (optional) {
      const optionalReader = id(
        imports.add('@proto.ui/compiler/support/context', 'optionalContextReader')
      );
      return {
        initialize: call(optionalReader, [member(vm, name), check]),
        value: (reference) => call(reference, []),
      };
    }
    const requireReader = id(
      imports.add('@proto.ui/compiler/support/context', 'requireContextReader')
    );
    return {
      initialize: call(requireReader, [
        member(vm, name),
        f.createStringLiteral(debugName),
        f.createStringLiteral(origin),
        check,
      ]),
      value: (reference) => call(reference, []),
    };
  }
  const inject = vue('inject');
  if (optional) {
    const optionalReader = id(
      imports.add('@proto.ui/compiler/support/context', 'optionalContextReader')
    );
    return {
      initialize: call(optionalReader, [call(inject, [key, id('undefined')]), check]),
      value: (reference) => call(reference),
    };
  }
  const requireReader = id(
    imports.add('@proto.ui/compiler/support/context', 'requireContextReader')
  );
  const provider = call(requireReader, [
    call(inject, [key, id('undefined')]),
    f.createStringLiteral(debugName),
    f.createStringLiteral(origin),
    check,
  ]);
  return { initialize: provider, value: (reference) => call(reference) };
}

export function bindContextProvide(
  state: VueHostState,
  key: ts.Expression,
  _rendered: ts.Expression,
  read: ts.Expression
): NativeContextProvider {
  if (state.legacy) {
    (state.contextProviders ??= []).push(
      f.createPropertyAssignment(f.createComputedPropertyName(key), read)
    );
    return { setup: [], wrap: (view) => view };
  }
  return {
    setup: [stmt(call(state.vue('provide'), [key, read]))],
    wrap: (view) => view,
  };
}

export function bindContextInputs(state: VueHostState) {
  if (!state.ownerBinding) return call(member(state.ownerExpr, 'read'));
  state.ownerBinding.published ??= id(state.names.take('$publishedInputs'));
  return call(state.ownerBinding.published);
}

export function createAnatomyHost(state: VueHostState): VueAnatomyHost {
  const { legacy, names, imports, vm, vue, inputNames, contextInjections, anatomyProvides } = state;
  return {
    family(table, channel, imported) {
      const reference = state.declare.family(table, channel, imported);
      anatomyTables.set(reference, table);
      return reference;
    },
    bind(channel, participant, hint) {
      if (legacy) {
        const table = anatomyTables.get(channel);
        if (!table) throw new TypeError('Missing Vue anatomy table for channel.');
        const domain = id(
          imports.add('@proto.ui/compiler/support/anatomy', 'PartScope', 'PartScope', true)
        );
        let name: string;
        do name = names.take(hint);
        while (inputNames.has(name));
        contextInjections.push({
          name,
          key: channel,
          type: f.createTypeReferenceNode(domain, [f.createTypeReferenceNode(table)]),
        });
        return [stmt(call(member(participant, 'bind'), [member(vm, name)]))];
      }
      const injected = names.take(hint);
      return [
        variable(injected, call(vue('inject'), [channel, id('undefined')])),
        stmt(call(member(participant, 'bind'), [id(injected)])),
      ];
    },
    provide(channel, domain, view) {
      if (legacy) {
        (state.contextProviders ??= []).push(
          f.createPropertyAssignment(f.createComputedPropertyName(channel), domain)
        );
      } else {
        anatomyProvides.push(stmt(call(vue('provide'), [channel, domain])));
      }
      return view;
    },
  };
}

/** The element of a portalled view with other data. */
function withData(view: ts.Expression, data: (own: ts.ObjectLiteralExpression) => ts.Expression) {
  if (!ts.isCallExpression(view)) throw new TypeError('A Vue portal needs one element.');
  const [tag, own, ...children] = view.arguments;
  return call(view.expression, [
    tag!,
    data(own && ts.isObjectLiteralExpression(own) ? own : object([])),
    ...children,
  ]);
}

function bindVue2Portal(state: VueHostState, retainClosedContent: boolean): NativePortalView {
  state.portalSurfaceRef = 'overlaySurface';
  state.portalAttrs = member(state.vm, '$attrs');
  const placed = f.createPropertyAccessChain(
    member(state.vm, '$vnode'),
    f.createToken(ts.SyntaxKind.QuestionDotToken),
    'data'
  );
  const given = (name: string) =>
    f.createPropertyAccessChain(placed, f.createToken(ts.SyntaxKind.QuestionDotToken), name);
  /** The placeholder draws nothing, so the element repeats what Vue merges into it. */
  const adopt = (own: ts.ObjectLiteralExpression) => {
    const read = (name: string) =>
      own.properties
        .filter(ts.isPropertyAssignment)
        .find((item) => ts.isIdentifier(item.name) && item.name.text === name)?.initializer;
    const merged = ['class', 'style', 'attrs'];
    const attrs = read('attrs');
    return object([
      ...own.properties.filter(
        (item) => !(item.name && ts.isIdentifier(item.name) && merged.includes(item.name.text))
      ),
      property(
        'class',
        f.createArrayLiteralExpression([
          ...(read('class') ? [read('class')!] : []),
          given('staticClass'),
          given('class'),
        ])
      ),
      // Vue 2 merges a list of objects, not a list inside it.
      property(
        'style',
        call(
          member(
            f.createAsExpression(
              f.createArrayLiteralExpression([
                ...(read('style') ? [read('style')!] : []),
                given('staticStyle'),
              ]),
              f.createArrayTypeNode(
                f.createUnionTypeNode(
                  [
                    ts.SyntaxKind.ObjectKeyword,
                    ts.SyntaxKind.StringKeyword,
                    ts.SyntaxKind.UndefinedKeyword,
                  ].map((kind) => f.createKeywordTypeNode(kind as ts.KeywordTypeSyntaxKind))
                )
              )
            ),
            'concat'
          ),
          [given('style')]
        )
      ),
      property(
        'attrs',
        f.createObjectLiteralExpression([
          ...(attrs && ts.isObjectLiteralExpression(attrs) ? attrs.properties : []),
          f.createSpreadAssignment(member(state.vm, '$attrs')),
        ])
      ),
    ]);
  };
  return {
    setup: [],
    owner: () =>
      f.createAsExpression(member(state.vm, '$el'), f.createTypeReferenceNode('HTMLElement')),
    ...(retainClosedContent && {
      beforeAttach: (_root, owner, _signal, overlay) => [
        stmt(
          call(member(overlay, 'adoptHolder'), [
            owner,
            f.createAsExpression(
              member(member(state.vm, '$refs'), 'overlayContentHolder'),
              f.createTypeReferenceNode('HTMLElement')
            ),
          ])
        ),
      ],
    }),
    wrap: (view) => {
      const child = withData(view, adopt);
      return call(state.h, [
        f.createStringLiteral('span'),
        object([
          property('style', object([property('display', f.createStringLiteral('contents'))])),
        ]),
        f.createArrayLiteralExpression([
          retainClosedContent
            ? call(state.h, [
                f.createStringLiteral('span'),
                object([
                  property('ref', f.createStringLiteral('overlayContentHolder')),
                  property(
                    'style',
                    object([property('display', f.createStringLiteral('contents'))])
                  ),
                ]),
                f.createArrayLiteralExpression([child]),
              ])
            : child,
        ]),
      ]);
    },
  };
}

function bindVue3Portal(state: VueHostState): NativePortalView {
  const { names, h, vue } = state;
  state.watchBindRoot = true;
  const portalOwner = id(names.take('$portalOwner'));
  const attrs = (state.portalAttrs = id(names.take('$attrs')));
  state.portalOwnerRef = portalOwner;
  const portalOwnerValue = member(portalOwner, 'value');
  return {
    setup: [
      variable(
        portalOwner.text,
        f.createCallExpression(vue('shallowRef'), [f.createTypeReferenceNode('HTMLElement')], [])
      ),
    ],
    owner: () => f.createAsExpression(portalOwnerValue, f.createTypeReferenceNode('HTMLElement')),
    wrap: (view, overlay) => {
      const target = id(names.take('$portalTarget'));
      const teleported = call(
        f.createArrowFunction(
          undefined,
          undefined,
          [],
          undefined,
          undefined,
          block([
            variable(target, call(member(overlay, 'target'), [portalOwnerValue])),
            f.createIfStatement(
              f.createPrefixUnaryExpression(
                ts.SyntaxKind.ExclamationToken,
                member(target, 'parentNode')
              ),
              stmt(call(member(portalOwnerValue, 'append'), [target]))
            ),
            f.createReturnStatement(
              call(h, [
                vue('Teleport'),
                object([property('to', target)]),
                f.createArrayLiteralExpression([
                  withData(view, (own) => call(vue('mergeProps'), [own, attrs])),
                ]),
              ])
            ),
          ])
        ),
        []
      );
      const children = f.createArrayLiteralExpression([teleported]);
      return call(h, [
        f.createStringLiteral('span'),
        object([
          property('ref', portalOwner),
          property('style', object([property('display', f.createStringLiteral('contents'))])),
        ]),
        f.createConditionalExpression(
          portalOwnerValue,
          undefined,
          children,
          undefined,
          f.createArrayLiteralExpression([])
        ),
      ]);
    },
  };
}

export function bindPortal(state: VueHostState, retainClosedContent = false): NativePortalView {
  return state.legacy ? bindVue2Portal(state, retainClosedContent) : bindVue3Portal(state);
}
