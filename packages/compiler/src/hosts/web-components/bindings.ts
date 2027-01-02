/** Web Components LocalHost hook implementations for signals, rendering, storage, sync, and nodes. */
import ts from 'typescript';
import type { LocalHost, NativeSignal, RenderInputs } from '../../emit/typescript-local.ts';
import { call, factory as f, identifier as id, member } from '../../emit/typescript-ast.ts';
import {
  tsBlock as block,
  tsParam as param,
  tsVariable as variable,
} from '../../emit/typescript-flow.ts';
import {
  type Attributes,
  arrow,
  assign,
  callIfSet,
  leave,
  optional,
  optionalThunk,
  stmt,
  typeRef,
} from './ast.ts';
import {
  type WcHostState,
  capturedHost,
  notifyHost,
  refuseWc,
  registerInput,
  valuesSupport,
} from './state.ts';

// A public owner dispatches a CustomEvent from the element; without one nothing can.
export function bindSignal(
  state: WcHostState,
  spec: NativeSignal
): ReturnType<LocalHost['signal']> {
  state.signals.push(spec);
  if (!state.hasOwner) return undefined;
  const window = f.createPropertyAccessChain(
    member(member(id(state.self), 'ownerDocument'), 'defaultView'),
    f.createToken(ts.SyntaxKind.QuestionDotToken),
    'CustomEvent'
  );
  const event = f.createParenthesizedExpression(
    f.createBinaryExpression(window, ts.SyntaxKind.QuestionQuestionToken, id('CustomEvent'))
  );
  return (args) =>
    call(member(capturedHost(state), 'dispatchEvent'), [
      f.createNewExpression(event, undefined, [
        f.createStringLiteral(spec.name),
        f.createObjectLiteralExpression([
          f.createPropertyAssignment('detail', spec.unit ? f.createNull() : args[0]!),
          f.createPropertyAssignment('bubbles', f.createTrue()),
          f.createPropertyAssignment('cancelable', f.createTrue()),
        ]),
      ]),
    ]);
}

export function bindRender(
  state: WcHostState,
  setup: readonly ts.Statement[],
  view: ts.Expression,
  inputs?: RenderInputs
): ts.Expression {
  if (inputs) {
    const { name, read } = inputs;
    state.syncAfterInputs = state.syncs.length > 0;
    if (name && state.syncAfterInputs) {
      // Render setup may read a live Context before synchronization. Share the
      // assignment node while keeping a fresh sample at each boundary.
      const refresh = assign(id(name), read);
      state.syncedInputs = { initial: variable(name, read, undefined, true), refresh };
      state.renderSetup.push(refresh);
    } else state.renderSetup.push(name ? variable(name, read) : stmt(read));
  }
  state.renderSetup.push(...setup);
  return view;
}

export function bindStyleProjection(
  state: WcHostState,
  type: ts.TypeNode,
  origin: string
): ts.Expression {
  const raw = registerInput(state, {
    name: 'styleProjection',
    optional: true,
    type: f.createFunctionTypeNode(
      undefined,
      [param('projection', type)],
      typeRef('Partial', [typeRef('CSSStyleDeclaration')])
    ),
  });
  return state.trustedHostTypes
    ? raw
    : call(valuesSupport(state, 'readCallback'), [raw, f.createStringLiteral(origin)]);
}

/** An element that draws its root as a child takes the caller's classes for that root here. */
export function bindSurfaceClass(state: WcHostState): ts.Expression {
  const raw = registerInput(state, {
    name: 'surfaceClass',
    optional: true,
    type: f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword),
  });
  state.callerSurfaceStyle = registerInput(state, {
    name: 'surfaceStyle',
    optional: true,
    type: typeRef('Readonly', [
      typeRef('Record', [
        f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword),
        f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword),
      ]),
    ]),
  });
  return f.createBinaryExpression(
    raw,
    ts.SyntaxKind.QuestionQuestionToken,
    f.createStringLiteral('')
  );
}

export function bindSlot(state: WcHostState, attributes?: Attributes): ts.Identifier {
  const handle = f.createIdentifier('slot');
  state.slotNodes.add(handle);
  if (attributes?.length) state.slotAttributes.set(handle, attributes);
  return handle;
}

export function bindViewChoice(
  state: WcHostState,
  condition: ts.Expression,
  whenTrue: readonly ts.Expression[],
  whenFalse: readonly ts.Expression[]
): ts.Expression {
  const expression = f.createConditionalExpression(
    condition,
    undefined,
    f.createArrayLiteralExpression(whenTrue),
    undefined,
    f.createArrayLiteralExpression(whenFalse)
  );
  state.viewChoices.add(expression);
  return expression;
}

export function bindWindowRenderItem(state: WcHostState): ts.Expression {
  return registerInput(state, {
    name: 'renderItem',
    optional: true,
    type: f.createFunctionTypeNode(
      undefined,
      [param('key', f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword))],
      typeRef('HTMLElement')
    ),
  });
}

export function bindWindowTrack(
  state: WcHostState,
  window: ts.Expression,
  renderer: ts.Expression
): ts.Identifier {
  const handle = f.createIdentifier('windowTrack');
  state.windowTracks.set(handle, { window, renderer });
  return handle;
}

export function bindGeometryEffects(
  state: WcHostState,
  { beforePaint, afterLayout }: Parameters<NonNullable<LocalHost['geometryEffects']>>[0]
): ts.Statement[] {
  state.geometryBeforePaint.push(...beforePaint);
  state.geometryAfterLayout.push(...afterLayout);
  return [];
}

export function createViewCommit(state: WcHostState): NonNullable<LocalHost['viewCommit']> {
  return {
    refresh() {
      state.invalidates = true;
      return { setup: [], trigger: id(state.invalidate) };
    },
    commit(publish, layout, revision, livePublish) {
      if (revision)
        state.geometryBeforePaint.push(variable(revision.name, revision.render(), revision.type));
      state.geometryBeforePaint.push(...publish);
      state.geometryAfterLayout.push(...layout);
      if (livePublish?.length) state.liveViewPublishes.push(...livePublish);
      return [];
    },
  };
}

export function bindPortal(
  state: WcHostState,
  retainClosedContent = false
): ReturnType<NonNullable<LocalHost['portal']>> {
  const ownerHost = capturedHost(state);
  const bridge = id(state.imports.add('@proto.ui/compiler/support/overlay', 'bridgePortal'));
  return {
    setup: [],
    owner: () => ownerHost,
    beforeAttach: (rootEl, ownerEl, signal, overlay) => [
      stmt(call(bridge, [rootEl, ownerEl, signal])),
      ...(retainClosedContent ? [stmt(call(member(overlay, 'wrapRoot'), [ownerEl, rootEl]))] : []),
    ],
    wrap: (view) => view,
  };
}

export function bindSync(
  state: WcHostState,
  dependencies: readonly ts.Expression[],
  effect: ts.Expression,
  onRender?: boolean
): ts.Statement[] {
  if (!dependencies.length) return [stmt(call(effect))];
  if (onRender) state.syncOnRender = true;
  const read = id(state.names.take('$syncDeps')),
    apply = id(state.names.take('$syncEffect')),
    previous = id(state.names.take('$prevDeps')),
    next = id(state.names.take('$nextDeps')),
    run = id(state.names.take('$sync'));
  const comparisons: ts.Expression[] = dependencies.map((_, index) =>
    call(member(id('Object'), 'is'), [
      f.createElementAccessExpression(previous, index),
      f.createElementAccessExpression(next, index),
    ])
  );
  const same = comparisons.reduce((left, right) => f.createLogicalAnd(left, right));
  state.syncs.push(run);
  return [
    variable(
      read.text,
      f.createArrowFunction(
        undefined,
        undefined,
        [],
        undefined,
        undefined,
        f.createArrayLiteralExpression([...dependencies])
      )
    ),
    variable(apply.text, effect),
    variable(previous.text, call(read), undefined, true),
    stmt(call(apply)),
    variable(
      run.text,
      arrow([
        variable(next.text, call(read)),
        leave(same),
        assign(previous, next),
        stmt(call(apply)),
      ])
    ),
  ];
}

export function createPublicOwner(
  state: WcHostState,
  providesInputs = false
): LocalHost['publicOwner'] {
  return {
    expression: id(state.owner),
    admit: (read, check, fallback) =>
      call(
        valuesSupport(
          state,
          fallback ? (check ? 'fallbackInputs' : 'retainInputs') : 'acceptedInputs'
        ),
        check ? [read, check] : [read]
      ),
    publishInput(name, publish) {
      state.publishers.set(name, [`publish${state.publishers.size}`, publish]);
    },
    observe(reader, accept) {
      const last = id(state.names.take('$lastInputs')),
        before = id(state.names.take('$before')),
        after = id(state.names.take('$after')),
        run = state.names.take('$observeInputs'),
        hasContext = state.readers.length > 0,
        capture = hasContext ? state.names.take('$captureObserved') : undefined,
        reset = hasContext ? state.names.take('$resetObserved') : undefined;
      state.inputObserver = {
        name: run,
        captureName: capture,
        resetName: reset,
      };
      if (hasContext && capture && reset) {
        return [
          variable(
            last.text,
            undefined,
            optional(typeRef('ReturnType', [f.createTypeQueryNode(reader as ts.Identifier)])),
            true
          ),
          variable(
            capture,
            f.createArrowFunction(
              undefined,
              undefined,
              [],
              optionalThunk(),
              undefined,
              block([
                leave(f.createLogicalNot(call(member(id(state.owner), 'active')))),
                f.createIfStatement(
                  f.createStrictEquality(last, id('undefined')),
                  block([assign(last, call(reader)), f.createReturnStatement()])
                ),
                variable(before.text, last),
                variable(after.text, call(reader)),
                assign(last, after),
                f.createReturnStatement(arrow([stmt(call(accept, [after, before]))])),
              ])
            )
          ),
          variable(run, arrow([stmt(callIfSet(call(id(capture))))])),
          variable(reset, arrow([assign(last, id('undefined'))])),
        ];
      }
      return [
        variable(last.text, call(reader), undefined, true),
        variable(
          run,
          arrow([
            leave(f.createLogicalNot(call(member(id(state.owner), 'active')))),
            variable(before.text, last),
            variable(after.text, call(reader)),
            assign(last, after),
            stmt(call(accept, [after, before])),
          ])
        ),
      ];
    },
    initialize(_inputs, reader) {
      const preamble: ts.Statement[] = [];
      if (providesInputs) {
        if (!ts.isIdentifier(reader)) {
          const published = id(state.names.take('$publishedInputs'));
          preamble.push(variable(published.text, reader));
          reader = published;
        }
        state.ownerReader = reader;
      }
      state.ownerStatement = variable(
        state.owner,
        f.createNewExpression(
          id(state.imports.add('@proto.ui/compiler/support/actions', 'LiveInputs')),
          undefined,
          [reader]
        )
      );
      return [...preamble, state.ownerStatement];
    },
  };
}

export function bindStorage(
  state: WcHostState,
  name: string,
  type: ts.TypeNode,
  writable: boolean,
  select?: Parameters<LocalHost['storage']>[4]
): ReturnType<LocalHost['storage']> {
  if (select) refuseWc('input-selected storage');
  const place = id(name);
  return {
    live: place,
    rendered: place,
    initialize: (value) => [variable(name, value, type, writable)],
    // Public actions write storage directly; the mounted view follows in one render.
    write: (value) =>
      state.hasOwner
        ? [
            f.createIfStatement(
              f.createLogicalNot(
                call(member(id('Object'), 'is'), [place, f.createAssignment(place, value)])
              ),
              notifyHost(state)
            ),
          ]
        : [assign(place, value)],
  };
}

export function bindElement(
  state: WcHostState,
  tag: string,
  svg: boolean,
  attributes: Attributes,
  children: readonly ts.Expression[]
): ts.Identifier {
  const handle = f.createIdentifier(tag);
  state.elements.set(handle, { tag, svg, attributes, children });
  return handle;
}

export function bindKeyedChild(
  state: WcHostState,
  component: ts.Expression,
  key: string | ts.Expression,
  props: readonly [string, ts.Expression][] = []
): ts.Identifier {
  const componentName = ts.isIdentifier(component)
    ? component
    : refuseWc('non-identifier keyed child');
  const handle = id(state.names.take('child'));
  if (typeof key === 'string') {
    state.childNodes.set(handle, {
      type: typeRef(componentName),
      create: call(id(state.imports.add('@proto.ui/compiler/support/elements', 'createChild')), [
        component,
        f.createStringLiteral(key),
      ]),
      props,
    });
  } else {
    state.dynamicChildNodes.set(handle, {
      component: componentName,
      key,
      props,
    });
  }
  return handle;
}

export function bindChild(
  state: WcHostState,
  component: ts.Expression,
  key: ts.Expression,
  props: readonly [string, ts.Expression][] = []
): ts.Identifier {
  const componentName = ts.isIdentifier(component)
    ? component
    : refuseWc('non-identifier keyed child');
  const handle = id(state.names.take('child'));
  state.dynamicChildNodes.set(handle, {
    component: componentName,
    key,
    props,
  });
  return handle;
}
