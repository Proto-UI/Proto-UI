/** Vue input fallbacks, signals, storage, VNodes, public owner, observers, and view-commit bindings. */
import ts from 'typescript';
import { svgAttributeName } from '../../capabilities.ts';
import { eventPropName, vueEvents, vueProp } from '../../targets/host-props.ts';
import type { NativeSignal } from '../../emit/typescript-local.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  property,
  withStyleVariables,
} from '../../emit/typescript-ast.ts';
import {
  tsBlock as block,
  tsParam as param,
  tsVariable as variable,
} from '../../emit/typescript-flow.ts';
import {
  arrow,
  childrenExpr,
  object,
  registerInput,
  stmt,
  type VueHostState,
  type VueLocalStorage,
  type VuePublicOwner,
  type VueViewCommit,
} from './ast.ts';

export function hasFallbackInput(state: VueHostState, name: string) {
  const camel = vueProp(name);
  const kebab = eventPropName(name, 'kebab-case');
  const hasProp = id(state.imports.add('@proto.ui/compiler/support/values', 'hasVueProp'));
  if (state.legacy) {
    return call(hasProp, [
      member(member(state.vm, '$options'), 'propsData'),
      f.createStringLiteral(name),
      f.createStringLiteral(camel),
      f.createStringLiteral(kebab),
    ]);
  }
  state.vueInst ??= id(state.names.take('$vueInst'));
  state.propTick ??= id(state.names.take('$propTick'));
  return f.createParenthesizedExpression(
    f.createBinaryExpression(
      member(state.propTick, 'value'),
      ts.SyntaxKind.CommaToken,
      call(hasProp, [
        f.createPropertyAccessChain(
          f.createPropertyAccessChain(
            state.vueInst,
            f.createToken(ts.SyntaxKind.QuestionDotToken),
            'vnode'
          ),
          undefined,
          'props'
        ),
        f.createStringLiteral(name),
        f.createStringLiteral(camel),
        f.createStringLiteral(kebab),
      ])
    )
  );
}

export function bindSignal(
  state: VueHostState,
  spec: NativeSignal
): ((args: readonly ts.Expression[]) => ts.Expression) | undefined {
  const { legacy, names, vm, emits, hasOwner } = state;
  const events = vueEvents(spec.name, spec.model, !legacy);
  if (legacy && spec.model !== undefined)
    state.model = property(
      'model',
      object([
        property('prop', f.createStringLiteral(vueProp(spec.model))),
        property('event', f.createStringLiteral(events[0]!)),
      ])
    );
  if (!legacy) {
    for (const name of events)
      emits.push(property(name, arrow(spec.unit ? [] : [param('_v', spec.type)], f.createTrue())));
  }
  if (!hasOwner) return;
  if (!legacy) state.emit ??= id(names.take('$emit'));
  const send = (name: string, args: readonly ts.Expression[]) =>
    call(state.emit ?? member(vm, '$emit'), [f.createStringLiteral(name), ...args]);
  if (events.length === 1) return (args) => send(events[0]!, args);
  // Both public events observe the very same prepared payload, even on reentry.
  const publish = arrow(
    spec.unit ? [] : [param('value', spec.type)],
    block(events.map((name) => stmt(send(name, spec.unit ? [] : [id('value')]))))
  );
  return (args) => call(publish, args);
}

export function bindStyleProjection(state: VueHostState, type: ts.TypeNode, origin: string) {
  const styleType = state.legacy
    ? f.createTypeReferenceNode(id('Partial'), [
        f.createTypeReferenceNode(id('CSSStyleDeclaration')),
      ])
    : f.createTypeReferenceNode(state.vue('CSSProperties', true));
  const raw = registerInput(state, {
    name: 'styleProjection',
    optional: true,
    type: f.createFunctionTypeNode(undefined, [param('projection', type)], styleType),
  });
  if (state.trustedHostTypes) return raw;
  const read = id(state.imports.add('@proto.ui/compiler/support/values', 'readCallback'));
  return call(read, [raw, f.createStringLiteral(origin)]);
}

export function bindStorage(
  state: VueHostState,
  name: string,
  type: ts.TypeNode,
  writable: boolean
): VueLocalStorage {
  const { legacy, hasOwner, imports, vue } = state;
  if (legacy && hasOwner && writable) {
    // Vue 2's setter considers +0 and -0 equal. A frozen scalar box
    // preserves both values while keeping handle watchers reactive.
    const numeric = type.kind === ts.SyntaxKind.NumberKeyword;
    const cell = member(id(name), 'value');
    const place = numeric ? member(cell, 'value') : cell;
    const boxed = (value: ts.Expression) =>
      numeric ? call(member(id('Object'), 'freeze'), [object([property('value', value)])]) : value;
    const Vue = id(imports.addDefault('vue', 'Vue'));
    return {
      live: place,
      rendered: place,
      initialize(initial) {
        const value = f.createAsExpression(initial, type);
        return [
          variable(
            name,
            call(member(Vue, 'observable'), [object([property('value', boxed(value))])])
          ),
        ];
      },
      write(next) {
        return [stmt(f.createAssignment(cell, boxed(next)))];
      },
    };
  }
  const value = id(name);
  const place = !legacy && writable ? member(value, 'value') : value;
  return {
    live: place,
    rendered: place,
    initialize(initial) {
      return [
        legacy || !writable
          ? variable(name, initial, type, legacy && writable)
          : variable(name, f.createCallExpression(vue('shallowRef'), [type], [initial])),
      ];
    },
    write(next) {
      if (!writable) throw new TypeError('Cannot write a readonly Vue storage place.');
      return [stmt(f.createAssignment(place, next))];
    },
  };
}

export function bindWindowRenderItem(state: VueHostState) {
  if (state.legacy) return member(member(state.vm, '$scopedSlots'), 'item');
  state.usesWindowSlot = true;
  return member(state.slots, 'item');
}

export function bindWindowItem(renderer: ts.Expression, key: ts.Expression) {
  return childrenExpr(
    f.createCallChain(renderer, f.createToken(ts.SyntaxKind.QuestionDotToken), undefined, [
      object([property('key', key)]),
    ])
  );
}

export function childVNodeExpr(
  state: VueHostState,
  component: ts.Expression,
  key: string | ts.Expression,
  entries: readonly [string, ts.Expression][] = []
) {
  const { legacy, h } = state;
  const keyProp = property(
    'key',
    typeof key === 'string'
      ? f.createStringLiteral(legacy ? `:${key}` : key)
      : legacy
        ? f.createBinaryExpression(f.createStringLiteral(':'), ts.SyntaxKind.PlusToken, key)
        : key
  );
  const renderItem = entries.find(([name]) => name === 'renderItem')?.[1];
  const props = entries
    .filter(([name]) => name !== 'renderItem')
    .map(([name, value]) => property(vueProp(name), value));
  const dataProps: ts.PropertyAssignment[] = props.length
    ? legacy
      ? [keyProp, property('props', object(props))]
      : [keyProp, ...props]
    : [keyProp];
  if (legacy && renderItem) {
    dataProps.push(property('scopedSlots', object([property('item', renderItem)])));
  }
  return call(h, [
    component,
    f.createObjectLiteralExpression(dataProps),
    ...(!legacy && renderItem ? [object([property('item', renderItem)])] : []),
  ]);
}

export function elementVNodeExpr(
  state: VueHostState,
  tag: string,
  svg: boolean,
  attributes: readonly [string, ts.Expression][],
  kids: readonly ts.Expression[]
) {
  const { legacy, h } = state;
  const plain: ts.PropertyAssignment[] = [];
  const attrs: ts.PropertyAssignment[] = [];
  for (const [key, raw] of withStyleVariables(attributes)) {
    if (!svg && key === 'onClick') {
      plain.push(legacy ? property('on', object([property('click', raw)])) : property(key, raw));
    } else if (key === 'ref') {
      if (svg) state.rootSvg = true;
      if (!legacy) plain.push(property(key, raw));
      else if (state.portalSurfaceRef)
        plain.push(property(key, f.createStringLiteral(state.portalSurfaceRef)));
    } else if (!svg && key === 'key')
      plain.push(
        property(
          'key',
          legacy
            ? f.createBinaryExpression(f.createStringLiteral(':'), ts.SyntaxKind.PlusToken, raw)
            : raw
        )
      );
    else if (!svg && key === 'className') plain.push(property('class', raw));
    else if (key === 'style') plain.push(property(key, raw));
    else {
      const name = svg ? svgAttributeName(key) : key === 'tabIndex' ? 'tabindex' : key;
      const value = !svg && key === 'tabIndex' ? call(id('String'), [raw]) : raw;
      (legacy ? attrs : plain).push(property(name, value));
    }
  }
  if (attrs.length) plain.push(property('attrs', object(attrs)));
  return call(h, [
    f.createStringLiteral(tag),
    plain.length || legacy ? object(plain) : f.createNull(),
    f.createArrayLiteralExpression(kids),
  ]);
}

export function createPublicOwner(state: VueHostState): VuePublicOwner {
  const { legacy, imports, vm, vue, owner, ownerExpr, watchers } = state;
  return {
    expression: ownerExpr,
    admit(read, check, fallback) {
      return call(
        id(
          imports.add(
            '@proto.ui/compiler/support/values',
            fallback ? 'fallbackInputs' : 'acceptedInputs'
          )
        ),
        check ? [read, check] : [read]
      );
    },
    initialize(_inputs, reader) {
      const liveInputs = id(imports.add('@proto.ui/compiler/support/actions', 'LiveInputs'));
      const statement = variable(owner, f.createNewExpression(liveInputs, undefined, [reader]));
      state.ownerBinding = { statement, liveInputs, reader };
      return [statement];
    },
    observe(read, accept) {
      const registration = stmt(call(legacy ? member(vm, '$watch') : vue('watch'), [read, accept]));
      if (!legacy) return [registration];
      watchers.push(registration);
      return [];
    },
  };
}

export function bindGeometryEffects(
  state: VueHostState,
  {
    beforePaint,
    afterLayout,
  }: { beforePaint: readonly ts.Statement[]; afterLayout: readonly ts.Statement[] }
) {
  // Vue has no insertion/layout effect pair. Keep the same ordering around
  // the framework's render hooks, including the first mounted view.
  state.mountedGeometry.push(...beforePaint, ...afterLayout);
  if (!state.legacy) state.activatedGeometry.push(...beforePaint, ...afterLayout);
  state.beforeUpdateGeometry.push(...beforePaint);
  state.updated.push(...afterLayout);
  return [];
}

export function bindSync(
  state: VueHostState,
  dependencies: readonly ts.Expression[],
  effect: ts.Expression
) {
  const registration = stmt(
    call(state.legacy ? member(state.vm, '$watch') : state.vue('watch'), [
      arrow([], f.createArrayLiteralExpression([...dependencies])),
      effect,
      object([property('immediate', f.createTrue())]),
    ])
  );
  if (!state.legacy) return [registration];
  state.watchers.push(registration);
  return [];
}

export function bindRender(
  state: VueHostState,
  renderSetup: readonly ts.Statement[],
  view: ts.Expression
) {
  if (!renderSetup.length && !state.renderCaptures.length) return view;
  if (!state.commitViewActive)
    return call(
      arrow([], block([...renderSetup, ...state.renderCaptures, f.createReturnStatement(view)]))
    );
  const statements: ts.Statement[] = [];
  for (const statement of renderSetup) {
    if (ts.isVariableStatement(statement)) {
      const declarations = statement.declarationList.declarations;
      if (
        declarations.length === 1 &&
        ts.isIdentifier(declarations[0]!.name) &&
        declarations[0]!.name.text.startsWith('$renderInputs') &&
        declarations[0]!.initializer
      ) {
        const name = declarations[0]!.name.text;
        const init = declarations[0]!.initializer;
        state.hoistedRenderVars.push({ name, init });
        statements.push(stmt(f.createAssignment(id(name), init)));
        continue;
      }
    }
    statements.push(statement);
  }
  return call(
    arrow([], block([...statements, ...state.renderCaptures, f.createReturnStatement(view)]))
  );
}

export function createViewCommit(state: VueHostState): VueViewCommit {
  return {
    refresh() {
      const refresh = id(state.names.take('$refresh'));
      if (state.legacy) {
        return {
          setup: [variable(refresh.text, arrow([], call(member(state.vm, '$forceUpdate'))))],
          trigger: refresh,
        };
      }
      const tick = id(state.names.take('$refreshTick'));
      state.refreshTickRef = tick;
      return {
        setup: [
          variable(tick.text, call(state.vue('shallowRef'), [f.createNumericLiteral(0)])),
          variable(
            refresh.text,
            arrow([], block([stmt(f.createPostfixIncrement(member(tick, 'value')))]))
          ),
        ],
        trigger: refresh,
      };
    },
    commit(publish, layout, revision, livePublish) {
      const setupPublish = livePublish ?? (revision ? [] : publish);
      if (revision) {
        const { name, type } = revision;
        state.renderedRevisions.push({ name, type });
        state.renderCaptures.push(
          stmt(f.createAssignment(id(name), revision.render())),
          ...publish
        );
      } else state.commitViewActive = true;
      const commitViewName = state.names.take('$commitView');
      const callCommit = () => stmt(call(id(commitViewName)));
      if (!state.legacy && state.watchBindRoot) {
        state.updatedNativeViews.push(callCommit());
        state.mountedNativeViews.push(callCommit());
      } else {
        state.updated.push(callCommit());
        state.activatedGeometry.push(callCommit());
        state.mountedGeometry.push(callCommit());
      }
      return [variable(commitViewName, arrow([], block(layout))), ...setupPublish];
    },
  };
}
