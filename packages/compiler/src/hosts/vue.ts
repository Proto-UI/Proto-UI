/** Vue native storage, VNode construction and lifecycle. No Proto IR or behavior traversal. */
import ts from 'typescript';
import { svgAttributeName } from '../capabilities.ts';
import { eventPropName, vueEvents, vueProp } from '../targets/host-props.ts';
import type {
  DeclarationBinding,
  LocalHostBinding,
  NativeInput,
  NativeContextRead,
  NativeContextProvider,
  NativePortalView,
  NativeSignal,
} from '../emit/typescript-local.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  property,
  propertyName,
  readonlyField,
  scalarType,
} from '../emit/typescript-ast.ts';
import {
  tsVariable as variable,
  tsParam as param,
  tsBlock as block,
} from '../emit/typescript-flow.ts';

const object = (entries: readonly ts.ObjectLiteralElementLike[]) =>
  f.createObjectLiteralExpression(entries, true);
const ret = f.createReturnStatement;
const stmt = f.createExpressionStatement;
const arrow = (params: readonly ts.ParameterDeclaration[], body: ts.Expression | ts.Block) =>
  f.createArrowFunction(undefined, undefined, params, undefined, undefined, body);
const method = (
  name: string,
  params: readonly ts.ParameterDeclaration[],
  body: readonly ts.Statement[],
  type?: ts.TypeNode
) =>
  f.createMethodDeclaration(
    undefined,
    undefined,
    name,
    undefined,
    undefined,
    params,
    type,
    block(body)
  );

// Vue's Boolean constructor casts absent props and attribute strings before validation.
// Preserve the raw value for the checked reader, including fixed-instance presence.
export function vuePropConstructor(domain: NativeInput['domain']) {
  if (domain === 'number') return 'Number';
  if (domain === 'text' || domain === 'text-literal') return 'String';
  if (domain === 'tokens' || domain === 'text-list' || domain === 'number-list') return 'Array';
  return null;
}

// Vue patches individual props in sequence. One pre-flush publication keeps sync
// observers of exposed getters on the last complete set until patching finishes.
export function vueInputFrame(props: string, name: string, vue: (name: string) => ts.Identifier) {
  const value = member(id(name), 'value');
  const init = f.createCallExpression(vue('shallowRef'), [f.createTypeQueryNode(id(props))], []);
  const publish = f.createAssignment(
    value,
    f.createObjectLiteralExpression([f.createSpreadAssignment(id(props))])
  );
  return {
    read: f.createNonNullExpression(value),
    setup: [
      variable(name, init),
      stmt(call(vue('watchEffect'), [arrow([], block([stmt(publish)]))])),
    ],
  };
}

// Vue 2 patches props sequentially in updateChildComponent. Publishing one frozen
// snapshot before the component renders keeps sync observers off torn prop states.
function vue2InputFrame(
  vm: ts.Identifier,
  Vue: ts.Identifier,
  name: string,
  readName: string,
  nextName: string,
  props: readonly string[]
) {
  const read = id(readName),
    value = member(id(name), 'value');
  const snapshot = call(member(id('Object'), 'freeze'), [
    object(props.map((prop) => property(prop, member(vm, prop)))),
  ]);
  return {
    setup: [
      variable(readName, arrow([], snapshot)),
      variable(name, call(member(Vue, 'observable'), [object([property('value', call(read))])])),
    ],
    watch: stmt(
      call(member(vm, '$watch'), [
        read,
        arrow([param(nextName)], block([stmt(f.createAssignment(value, id(nextName)))])),
      ])
    ),
  };
}

// Vue 2 can call render through a Proxy and hooks on the raw instance. A hidden
// property on the instance gives both receivers the same closure without data proxies.
export function vue2Instance(
  key: ts.Identifier,
  read: ts.Identifier,
  element: ts.TypeNode,
  vnode: ts.TypeNode,
  handle: string | undefined,
  provides: boolean,
  hooks: readonly string[]
) {
  const renderParams = [param('h', element)];
  const fields = [
    readonlyField('render', f.createFunctionTypeNode(undefined, renderParams, vnode)),
  ];
  const access = (key: string) => member(call(read, [f.createThis()]), key);
  const options: ts.ObjectLiteralElementLike[] = [
    method('render', renderParams, [ret(call(access('render'), [id('h')]))], vnode),
  ];
  if (handle) {
    const type = f.createTypeReferenceNode(handle);
    fields.push(readonlyField('handle', type));
    options.push(
      property('computed', object([method('handle', [], [ret(access('handle'))], type)]))
    );
  }
  if (provides) {
    const type = f.createTypeReferenceNode('Record', [
      f.createTypeReferenceNode('PropertyKey'),
      f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword),
    ]);
    fields.push(readonlyField('provide', f.createFunctionTypeNode(undefined, [], type)));
    options.push(method('provide', [], [ret(call(access('provide')))], type));
  }
  for (const name of hooks) {
    fields.push(readonlyField(name, f.createFunctionTypeNode(undefined, [], scalarType('unit'))));
    options.push(method(name, [], [stmt(call(access(name)))]));
  }
  const instance = f.createTypeLiteralNode([
    f.createPropertySignature(
      undefined,
      f.createComputedPropertyName(key),
      undefined,
      f.createTypeLiteralNode(fields)
    ),
  ]);
  const reader = arrow(
    [param('vm', f.createKeywordTypeNode(ts.SyntaxKind.ObjectKeyword))],
    f.createElementAccessExpression(f.createAsExpression(id('vm'), instance), key)
  );
  return { declarations: [variable(key, call(id('Symbol'))), variable(read, reader)], options };
}

const contextChecks = new WeakMap<ts.Expression, () => ts.Expression>();
const anatomyTables = new WeakMap<ts.Expression, string>();

export type VueApi = typeof vue2LocalBinding | typeof vue3LocalBinding;

/** The two versions use the same language compiler; this binding chooses only SDK operations. */
function vueLocalBinding<const T extends { target: string; composition: boolean }>(api: T) {
  const legacy = !api.composition;
  const declarationBinding: DeclarationBinding = ({ names, imports, declarations }) => {
    // Vue 2 has no typed injection key.
    const declare = (local: string, debugName: string, type: () => ts.TypeNode) =>
      declarations.push(
        variable(
          local,
          f.createCallExpression(id('Symbol'), undefined, [f.createStringLiteral(debugName)]),
          legacy
            ? undefined
            : f.createTypeReferenceNode(
                id(imports.add('vue', 'InjectionKey', 'InjectionKey', true)),
                [type()]
              )
        )
      );
    return {
      contextKey(key, value, imported) {
        const local = imported ?? names.take(key.binding.name);
        if (!imported)
          declare(local, key.debugName, () =>
            f.createFunctionTypeNode(undefined, [], value.type())
          );
        if (key.exportName)
          declarations.push(
            f.createExportDeclaration(
              undefined,
              false,
              f.createNamedExports([f.createExportSpecifier(false, id(local), id(key.exportName))])
            )
          );
        return id(local);
      },
      family(table, channel, imported) {
        if (imported) return id(channel);
        declare(channel, channel, () =>
          f.createUnionTypeNode([
            f.createTypeReferenceNode(
              id(
                imports.add('@proto.ui/compiler/support/anatomy', 'PartDomain', 'PartDomain', true)
              ),
              [f.createTypeReferenceNode(table)]
            ),
            f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword),
          ])
        );
        return id(channel);
      },
    };
  };
  const bind: LocalHostBinding = ({
    names,
    imports,
    declarations,
    localName,
    authoredName,
    props,
    hasChildren,
    hasEvents,
    hasOwner,
    projectsInputs,
    trustedHostTypes,
  }) => {
    const vue = (name: string, typeOnly = false) => id(imports.add('vue', name, name, typeOnly));
    const hName = legacy ? names.take('h') : vue('h').text;
    const h = id(hName),
      vm = id(names.take('$vm')),
      slots = id(names.take('$slots'));
    const frameName = projectsInputs ? names.take('publishedProps') : undefined;
    const frame = !legacy && frameName ? vueInputFrame(props, frameName, vue) : undefined;
    const rawInputs = legacy ? vm : id(props);
    const inputSource = frame?.read ?? (frameName ? member(id(frameName), 'value') : rawInputs);
    const active = id(names.take('$viewActive'));
    const owner = names.take('$owner');
    const ownerExpr = id(owner);
    const releaseOwner = () => [stmt(call(member(ownerExpr, 'release')))];
    let emit: ts.Identifier | undefined;
    const emits: ts.PropertyAssignment[] = [];
    let model: ts.PropertyAssignment | undefined;
    const watchers: ts.Statement[] = [];
    const mountedGeometry: ts.Statement[] = [];
    const mountedNativeViews: ts.Statement[] = [];
    const updatedNativeViews: ts.Statement[] = [];
    const activatedGeometry: ts.Statement[] = [];
    const beforeUpdateGeometry: ts.Statement[] = [];
    const updated: ts.Statement[] = [];
    let portalSurfaceRef: string | undefined;
    let watchBindRoot = false;
    let rootSvg = false;
    let portalOwnerRef: ts.Identifier | undefined;
    let usesWindowSlot = false;
    let refreshTickRef: ts.Identifier | undefined;
    let viewRefresh: { setup: readonly ts.Statement[]; trigger: ts.Expression } | undefined;
    let viewRefreshSetupTaken = false;
    let vueInst: ts.Identifier | undefined;
    let propTick: ts.Identifier | undefined;
    const hoistedRenderVars: { name: string; init: ts.Expression }[] = [];
    let commitViewActive = false;
    const tracked = (track: readonly ts.Expression[] | undefined) =>
      track?.length
        ? track.reduce<ts.Expression>(
            (left, right) => call(member(id('Object'), 'is'), [left, right]),
            id('undefined')
          )
        : undefined;
    const inputNames = new Set<string>();
    const declare = declarationBinding({ names, imports, declarations });
    const anatomyProvides: ts.Statement[] = [];
    const contextInjections: {
      name: string;
      key: ts.Expression;
      type: ts.TypeNode;
    }[] = [];
    let contextProviders: ts.PropertyAssignment[] | undefined;
    let ownerBinding:
      | {
          readonly statement: ts.Statement;
          readonly liveInputs: ts.Identifier;
          readonly reader: ts.Expression;
          published?: ts.Identifier;
        }
      | undefined;
    const assignActive = (on: ts.Expression) => stmt(f.createAssignment(active, on));
    const children = (value: ts.Expression) =>
      f.createBinaryExpression(
        value,
        ts.SyntaxKind.QuestionQuestionToken,
        f.createArrayLiteralExpression()
      );
    const slot = () =>
      children(
        legacy
          ? member(member(vm, '$slots'), 'default')
          : f.createCallChain(
              member(slots, 'default'),
              f.createToken(ts.SyntaxKind.QuestionDotToken),
              undefined,
              []
            )
      );
    const inputProperties: ts.PropertyAssignment[] = [];
    function input(spec: NativeInput) {
      const name = vueProp(spec.name);
      inputNames.add(name);
      const constructor = spec.fallback ? null : vuePropConstructor(spec.domain);
      const type = f.createAsExpression(
        f.createAsExpression(
          constructor ? id(constructor) : f.createNull(),
          f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)
        ),
        f.createTypeReferenceNode(vue('PropType', true), [spec.type])
      );
      const defaultValue = spec.fallback ? id('undefined') : (spec.defaultValue ?? id('undefined'));
      inputProperties.push(
        property(
          name,
          object([
            property('type', type),
            spec.optional
              ? property(
                  'default',
                  !spec.fallback && spec.defaultFactory ? arrow([], defaultValue) : defaultValue
                )
              : property('required', f.createTrue()),
          ])
        )
      );
      return member(inputSource, name);
    }
    const childVNode = (
      component: ts.Expression,
      key: string | ts.Expression,
      entries: readonly [string, ts.Expression][] = []
    ) => {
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
    };
    return {
      inputAbsence: 'defined-value',
      dynamicGeometryRevision: true,
      reactiveInputSync: true,
      hasFallbackInput(name) {
        const camel = vueProp(name);
        const kebab = eventPropName(name, 'kebab-case');
        const hasProp = id(imports.add('@proto.ui/compiler/support/values', 'hasVueProp'));
        if (legacy) {
          return call(hasProp, [
            member(member(vm, '$options'), 'propsData'),
            f.createStringLiteral(name),
            f.createStringLiteral(camel),
            f.createStringLiteral(kebab),
          ]);
        }
        vueInst ??= id(names.take('$vueInst'));
        propTick ??= id(names.take('$propTick'));
        return f.createParenthesizedExpression(
          f.createBinaryExpression(
            member(propTick, 'value'),
            ts.SyntaxKind.CommaToken,
            call(hasProp, [
              f.createPropertyAccessChain(
                f.createPropertyAccessChain(
                  vueInst,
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
      },
      input,
      signal(spec: NativeSignal) {
        const events = vueEvents(spec.name, spec.model, !legacy);
        if (legacy && spec.model !== undefined)
          model = property(
            'model',
            object([
              property('prop', f.createStringLiteral(vueProp(spec.model))),
              property('event', f.createStringLiteral(events[0]!)),
            ])
          );
        if (!legacy) {
          for (const name of events)
            emits.push(
              property(name, arrow(spec.unit ? [] : [param('_v', spec.type)], f.createTrue()))
            );
        }
        if (!hasOwner) return;
        if (!legacy) emit ??= id(names.take('$emit'));
        const send = (name: string, args: readonly ts.Expression[]) =>
          call(emit ?? member(vm, '$emit'), [f.createStringLiteral(name), ...args]);
        if (events.length === 1) return (args) => send(events[0]!, args);
        // Both public events observe the very same prepared payload, even on reentry.
        const publish = arrow(
          spec.unit ? [] : [param('value', spec.type)],
          block(events.map((name) => stmt(send(name, spec.unit ? [] : [id('value')]))))
        );
        return (args) => call(publish, args);
      },
      contextKey(key, value, imported) {
        const reference = declare.contextKey(key, value, imported);
        contextChecks.set(reference, value.check);
        return reference;
      },
      contextRead(key, type, debugName, origin, optional): NativeContextRead {
        const check = contextChecks.get(key)?.();
        if (!check) throw new TypeError(`Missing Vue context check for ${debugName}.`);
        if (legacy) {
          // Vue 2 still proxies injections and normalized props onto the same instance.
          let name;
          do name = names.take(`context_${debugName}`);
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
          ),
          provider = call(requireReader, [
            call(inject, [key, id('undefined')]),
            f.createStringLiteral(debugName),
            f.createStringLiteral(origin),
            check,
          ]);
        return { initialize: provider, value: (reference) => call(reference) };
      },
      contextProvide(key, _rendered, read): NativeContextProvider {
        if (legacy) {
          (contextProviders ??= []).push(
            f.createPropertyAssignment(f.createComputedPropertyName(key), read)
          );
          return { setup: [], wrap: (view) => view };
        }
        return {
          setup: [stmt(call(vue('provide'), [key, read]))],
          wrap: (view) => view,
        };
      },
      contextInputs() {
        if (!ownerBinding) return call(member(ownerExpr, 'read'));
        ownerBinding.published ??= id(names.take('$publishedInputs'));
        return call(ownerBinding.published);
      },
      styleProjection(type, origin) {
        const styleType = legacy
          ? f.createTypeReferenceNode(id('Partial'), [
              f.createTypeReferenceNode(id('CSSStyleDeclaration')),
            ])
          : f.createTypeReferenceNode(vue('CSSProperties', true));
        const raw = input({
          name: 'styleProjection',
          optional: true,
          type: f.createFunctionTypeNode(undefined, [param('projection', type)], styleType),
        });
        if (trustedHostTypes) return raw;
        const read = id(imports.add('@proto.ui/compiler/support/values', 'readCallback'));
        return call(read, [raw, f.createStringLiteral(origin)]);
      },
      storage(name, type, writable) {
        if (legacy && hasOwner && writable) {
          // Vue 2's setter considers +0 and -0 equal. A frozen scalar box
          // preserves both values while keeping handle watchers reactive.
          const numeric = type.kind === ts.SyntaxKind.NumberKeyword;
          const cell = member(id(name), 'value'),
            place = numeric ? member(cell, 'value') : cell;
          const boxed = (value: ts.Expression) =>
            numeric
              ? call(member(id('Object'), 'freeze'), [object([property('value', value)])])
              : value;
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
        const value = id(name),
          place = !legacy && writable ? member(value, 'value') : value;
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
      },
      slot,
      flattenSlots: true,
      windowRenderItem() {
        if (legacy) return member(member(vm, '$scopedSlots'), 'item');
        usesWindowSlot = true;
        return member(slots, 'item');
      },
      windowItem(renderer, key) {
        return children(
          f.createCallChain(renderer, f.createToken(ts.SyntaxKind.QuestionDotToken), undefined, [
            object([property('key', key)]),
          ])
        );
      },
      anatomy: {
        family(table, channel, imported) {
          const reference = declare.family(table, channel, imported);
          anatomyTables.set(reference, table);
          return reference;
        },
        bind(channel, participant, hint) {
          if (legacy) {
            const table = anatomyTables.get(channel);
            if (!table) throw new TypeError('Missing Vue anatomy table for channel.');
            const domain = id(
              imports.add('@proto.ui/compiler/support/anatomy', 'PartDomain', 'PartDomain', true)
            );
            let name;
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
            (contextProviders ??= []).push(
              f.createPropertyAssignment(f.createComputedPropertyName(channel), domain)
            );
          } else {
            anatomyProvides.push(stmt(call(vue('provide'), [channel, domain])));
          }
          return view;
        },
      },
      // Vue 2 indexes keyed VNodes on a plain object; prefix keys to avoid prototype collisions.
      keyedChild(component, key, entries = []) {
        return childVNode(component, key, entries);
      },
      child(component, key, entries = []) {
        return childVNode(component, key, entries);
      },
      publicOwner: {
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
          ownerBinding = { statement, liveInputs, reader };
          return [statement];
        },
        observe(read, accept) {
          const registration = stmt(
            call(legacy ? member(vm, '$watch') : vue('watch'), [read, accept])
          );
          if (!legacy) return [registration];
          watchers.push(registration);
          return [];
        },
      },
      stable: (name, initializer) => variable(name, initializer),
      geometryEffects({ beforePaint, afterLayout }) {
        // Vue has no insertion/layout effect pair. Keep the same ordering around
        // the framework's render hooks, including the first mounted view.
        mountedGeometry.push(...beforePaint, ...afterLayout);
        if (!legacy) activatedGeometry.push(...beforePaint, ...afterLayout);
        beforeUpdateGeometry.push(...beforePaint);
        updated.push(...afterLayout);
        return [];
      },
      sync(dependencies, effect) {
        const registration = stmt(
          call(legacy ? member(vm, '$watch') : vue('watch'), [
            arrow([], f.createArrayLiteralExpression([...dependencies])),
            effect,
            object([property('immediate', f.createTrue())]),
          ])
        );
        if (!legacy) return [registration];
        watchers.push(registration);
        return [];
      },
      commitView({ commit, livePublish }) {
        const revision = names.take('$rev');
        const live = livePublish();
        updated.push(variable(revision, live), commit(id(revision)));
        return {
          setup: [stmt(live)],
          attachCommit: commit,
        };
      },
      render(renderSetup, view) {
        if (!commitViewActive)
          return call(arrow([], block([...renderSetup, f.createReturnStatement(view)])));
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
              hoistedRenderVars.push({ name, init });
              statements.push(stmt(f.createAssignment(id(name), init)));
              continue;
            }
          }
          statements.push(statement);
        }
        return call(arrow([], block([...statements, f.createReturnStatement(view)])));
      },
      portal(): NativePortalView {
        if (legacy) {
          portalSurfaceRef = 'overlaySurface';
          return {
            setup: [],
            owner: () =>
              f.createAsExpression(member(vm, '$el'), f.createTypeReferenceNode('HTMLElement')),
            wrap: (view, _overlay, track) => {
              const wrapped = call(h, [
                f.createStringLiteral('span'),
                object([
                  property(
                    'style',
                    object([property('display', f.createStringLiteral('contents'))])
                  ),
                ]),
                f.createArrayLiteralExpression([view]),
              ]);
              const reads = tracked(track);
              return reads ? f.createCommaListExpression([reads, wrapped]) : wrapped;
            },
          };
        }
        watchBindRoot = true;
        const portalOwner = id(names.take('$portalOwner'));
        portalOwnerRef = portalOwner;
        const portalOwnerValue = member(portalOwner, 'value');
        return {
          setup: [
            variable(
              portalOwner.text,
              f.createCallExpression(
                vue('shallowRef'),
                [f.createTypeReferenceNode('HTMLElement')],
                []
              )
            ),
          ],
          owner: () =>
            f.createAsExpression(portalOwnerValue, f.createTypeReferenceNode('HTMLElement')),
          wrap: (view, overlay, track) => {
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
                      f.createArrayLiteralExpression([view]),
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
              (() => {
                const reads = tracked(track);
                return f.createConditionalExpression(
                  portalOwnerValue,
                  undefined,
                  reads ? f.createCommaListExpression([reads, children]) : children,
                  undefined,
                  f.createArrayLiteralExpression([])
                );
              })(),
            ]);
          },
        };
      },
      viewCommit: {
        refreshOnFieldWrite: true,
        refresh() {
          if (!viewRefresh) {
            const refresh = id(names.take('$refresh'));
            if (legacy) {
              viewRefresh = {
                setup: [variable(refresh.text, arrow([], call(member(vm, '$forceUpdate'))))],
                trigger: refresh,
              };
            } else {
              const tick = id(names.take('$refreshTick'));
              refreshTickRef = tick;
              viewRefresh = {
                setup: [
                  variable(tick.text, call(vue('shallowRef'), [f.createNumericLiteral(0)])),
                  variable(
                    refresh.text,
                    arrow([], block([stmt(f.createPostfixIncrement(member(tick, 'value')))]))
                  ),
                ],
                trigger: refresh,
              };
            }
          }
          const setup = viewRefreshSetupTaken ? [] : viewRefresh.setup;
          viewRefreshSetupTaken = true;
          return { setup, trigger: viewRefresh.trigger };
        },
        commit(publish, layout, revision, livePublish) {
          commitViewActive = true;
          const setupPublish = livePublish ?? publish;
          const commitSteps = revision
            ? [variable(revision.name, revision.render()), ...publish, ...layout]
            : [...layout];
          const commitViewName = names.take('$commitView');
          const callCommit = () => stmt(call(id(commitViewName)));
          if (!legacy && watchBindRoot) {
            updatedNativeViews.push(callCommit());
            mountedNativeViews.push(callCommit());
          } else {
            updated.push(callCommit());
            activatedGeometry.push(callCommit());
            mountedGeometry.push(callCommit());
          }
          return [variable(commitViewName, arrow([], block(commitSteps))), ...setupPublish];
        },
      },
      ...(hasEvents
        ? { inactive: f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, active) }
        : {}),
      ...(legacy ? { notify: () => stmt(call(member(vm, '$forceUpdate'))) } : {}),
      element(tag, svg, attributes, kids) {
        const plain: ts.PropertyAssignment[] = [],
          attrs: ts.PropertyAssignment[] = [];
        for (const [key, raw] of attributes) {
          if (!svg && key === 'onClick') {
            plain.push(
              legacy ? property('on', object([property('click', raw)])) : property(key, raw)
            );
          } else if (key === 'ref') {
            if (svg) rootSvg = true;
            if (!legacy) plain.push(property(key, raw));
            else if (portalSurfaceRef)
              plain.push(property(key, f.createStringLiteral(portalSurfaceRef)));
          } else if (!svg && key === 'key')
            plain.push(
              property(
                'key',
                legacy
                  ? f.createBinaryExpression(
                      f.createStringLiteral(':'),
                      ts.SyntaxKind.PlusToken,
                      raw
                    )
                  : raw
              )
            );
          else if (!svg && key === 'className') plain.push(property('class', raw));
          else if (!svg && key === 'style') plain.push(property(key, raw));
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
      },
      module(body, view, rootSlot, handle, lifetime) {
        const published = ownerBinding?.published;
        if (ownerBinding && published) {
          const { statement, liveInputs, reader } = ownerBinding;
          body = body.flatMap((entry) =>
            entry === statement
              ? [
                  variable(published, reader),
                  variable(owner, f.createNewExpression(liveInputs, undefined, [published])),
                ]
              : [entry]
          );
        }
        if (hoistedRenderVars.length) {
          const declarations = hoistedRenderVars.map(({ name, init }) =>
            variable(name, init, undefined, true)
          );
          const at = ownerBinding ? body.indexOf(ownerBinding.statement) : -1;
          body =
            at >= 0
              ? [...body.slice(0, at + 1), ...declarations, ...body.slice(at + 1)]
              : [...declarations, ...body];
        }
        const { bind, created, retire } = lifetime ?? { created: [], retire: [] };
        const epoch = bind && id(names.take('$viewEpoch'));
        const mountedNativeRoot =
          watchBindRoot && mountedNativeViews.length ? id(names.take('$mountedRoot')) : undefined;
        const mountedNativeOwner =
          watchBindRoot && mountedNativeViews.length ? id(names.take('$mountedOwner')) : undefined;
        const needsNativeCommit =
          mountedNativeRoot && mountedNativeOwner && epoch && bind && updatedNativeViews.length
            ? id(names.take('$needsNativeCommit'))
            : undefined;
        // A slot root owns no element; bind its view epoch to a stable token so
        // Vue 3 does not pass an unbound null ref and Vue 2 does not follow borrowed slot DOM.
        const rootToken = bind && rootSlot ? id(bind.name) : undefined;
        const bindRoot = (on: boolean) =>
          epoch && bind
            ? [
                (() => {
                  const callEpoch = stmt(
                    call(epoch, [
                      on
                        ? (rootToken ??
                          (legacy
                            ? portalSurfaceRef
                              ? f.createAsExpression(
                                  member(member(vm, '$refs'), portalSurfaceRef),
                                  f.createTypeReferenceNode('HTMLElement')
                                )
                              : member(vm, '$el')
                            : member(id(bind.name), 'value')))
                        : f.createNull(),
                    ])
                  );
                  return on && watchBindRoot && portalOwnerRef
                    ? f.createIfStatement(member(portalOwnerRef, 'value'), callEpoch)
                    : callEpoch;
                })(),
              ]
            : [];
        const publishMountedNative =
          mountedNativeRoot && mountedNativeOwner && epoch && bind
            ? (root: ts.Expression, owner: ts.Expression) =>
                f.createIfStatement(
                  f.createBinaryExpression(
                    f.createBinaryExpression(root, ts.SyntaxKind.AmpersandAmpersandToken, owner),
                    ts.SyntaxKind.AmpersandAmpersandToken,
                    f.createBinaryExpression(
                      f.createStrictInequality(root, mountedNativeRoot),
                      ts.SyntaxKind.BarBarToken,
                      f.createStrictInequality(owner, mountedNativeOwner)
                    )
                  ),
                  block([
                    ...(needsNativeCommit
                      ? [stmt(f.createAssignment(needsNativeCommit, f.createFalse()))]
                      : []),
                    stmt(call(epoch, [root])),
                    ...mountedNativeViews,
                    stmt(f.createAssignment(mountedNativeRoot, root)),
                    stmt(f.createAssignment(mountedNativeOwner, owner)),
                  ])
                )
            : undefined;
        const clearMountedNative =
          mountedNativeRoot && mountedNativeOwner
            ? [
                stmt(f.createAssignment(mountedNativeRoot, f.createNull())),
                stmt(f.createAssignment(mountedNativeOwner, f.createNull())),
              ]
            : [];
        const mount = [
          ...(publishMountedNative ? [f.createEmptyStatement()] : bindRoot(true)),
          ...created,
          ...mountedGeometry,
        ];
        const teardown = [...(hasOwner ? releaseOwner() : []), ...retire];
        // Failing view cleanup must still release the owner lease and retire owned tasks.
        const dispose =
          bind?.cleanup && teardown.length
            ? [f.createTryStatement(block(bindRoot(false)), undefined, block(teardown))]
            : [...bindRoot(false), ...teardown];
        const hooks =
          bind && epoch
            ? [
                ...(rootToken
                  ? [
                      variable(
                        rootToken,
                        f.createAsExpression(
                          f.createAsExpression(
                            f.createObjectLiteralExpression(),
                            f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)
                          ),
                          f.createTypeReferenceNode('HTMLElement')
                        )
                      ),
                    ]
                  : []),
                ...(needsNativeCommit
                  ? [variable(needsNativeCommit.text, f.createFalse(), undefined, true)]
                  : []),
                ...(mountedNativeRoot && mountedNativeOwner
                  ? [
                      variable(
                        mountedNativeRoot.text,
                        f.createNull(),
                        f.createUnionTypeNode([
                          f.createTypeReferenceNode('HTMLElement'),
                          f.createLiteralTypeNode(f.createNull()),
                        ]),
                        true
                      ),
                      variable(
                        mountedNativeOwner.text,
                        f.createNull(),
                        f.createUnionTypeNode([
                          f.createTypeReferenceNode('HTMLElement'),
                          f.createLiteralTypeNode(f.createNull()),
                        ]),
                        true
                      ),
                    ]
                  : []),
                variable(epoch.text, bind.initializer),
              ]
            : [];
        const entries: ts.ObjectLiteralElementLike[] = [
          property('name', f.createStringLiteral(authoredName)),
        ];
        if (model) entries.push(model);
        if (inputProperties.length) entries.push(property('props', object(inputProperties)));
        if (legacy && contextInjections.length) {
          entries.push(
            property(
              'inject',
              object(
                contextInjections.map(({ name, key }) =>
                  property(
                    name,
                    object([property('from', key), property('default', id('undefined'))])
                  )
                )
              )
            )
          );
        }
        const activity = hasEvents ? [variable(active.text, f.createTrue(), undefined, true)] : [];
        const activityStep = (on: boolean) =>
          hasEvents ? [assignActive(on ? f.createTrue() : f.createFalse())] : [];
        if (!legacy) {
          const bindings: ts.BindingElement[] = [];
          if (hasChildren || usesWindowSlot)
            bindings.push(f.createBindingElement(undefined, 'slots', slots));
          if (emits.length) entries.push(property('emits', object(emits)));
          if (emit) bindings.push(f.createBindingElement(undefined, 'emit', emit));
          const params = [param(props)];
          let lastVnodeProps: ts.Identifier | undefined;
          const vnodePropsExpr = () =>
            f.createPropertyAccessChain(
              f.createPropertyAccessChain(
                vueInst!,
                f.createToken(ts.SyntaxKind.QuestionDotToken),
                'vnode'
              ),
              undefined,
              'props'
            );
          if (vueInst && propTick) {
            lastVnodeProps = id(names.take('$lastVnodeProps'));
            const nextVnodeProps = id(names.take('$nextVnodeProps'));
            beforeUpdateGeometry.unshift(
              variable(nextVnodeProps.text, vnodePropsExpr()),
              f.createIfStatement(
                f.createStrictInequality(nextVnodeProps, lastVnodeProps),
                block([
                  stmt(f.createAssignment(lastVnodeProps, nextVnodeProps)),
                  stmt(f.createPostfixIncrement(member(propTick, 'value'))),
                ])
              )
            );
          }
          const setupBody = [
            ...(vueInst && propTick && lastVnodeProps
              ? [
                  variable(vueInst.text, call(vue('getCurrentInstance'))),
                  variable(lastVnodeProps.text, vnodePropsExpr(), undefined, true),
                  variable(propTick.text, call(vue('shallowRef'), [f.createNumericLiteral(0)])),
                ]
              : []),
            ...(frame?.setup ?? []),
            ...activity,
            ...body,
            ...anatomyProvides,
            ...hooks,
          ];
          if (bind && !rootToken)
            setupBody.push(
              variable(
                bind.name,
                f.createCallExpression(
                  vue('shallowRef'),
                  [
                    f.createUnionTypeNode([
                      f.createTypeReferenceNode(rootSvg ? 'Element' : 'HTMLElement'),
                      f.createLiteralTypeNode(f.createNull()),
                    ]),
                  ],
                  [f.createNull()]
                )
              )
            );
          if (bind && !rootToken && watchBindRoot) {
            const watchScope = names.scope();
            const el = id(watchScope.take('$el')),
              prev = id(watchScope.take('$prev'));
            setupBody.push(
              stmt(
                call(vue('watch'), [
                  id(bind.name),
                  arrow(
                    [param(el.text), param(prev.text)],
                    block([
                      f.createIfStatement(
                        f.createBinaryExpression(
                          el,
                          ts.SyntaxKind.AmpersandAmpersandToken,
                          f.createBinaryExpression(
                            f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, prev),
                            ts.SyntaxKind.BarBarToken,
                            f.createStrictInequality(el, prev)
                          )
                        ),
                        block(
                          publishMountedNative
                            ? [publishMountedNative(el, member(portalOwnerRef!, 'value'))]
                            : []
                        )
                      ),
                    ])
                  ),
                  object([property('flush', f.createStringLiteral('post'))]),
                ])
              )
            );
            if (portalOwnerRef) {
              const ownerScope = names.scope();
              const owner = id(ownerScope.take('$owner')),
                previousOwner = id(ownerScope.take('$previousOwner'));
              setupBody.push(
                stmt(
                  call(vue('watch'), [
                    portalOwnerRef,
                    arrow(
                      [param(owner.text), param(previousOwner.text)],
                      block([
                        f.createIfStatement(
                          f.createBinaryExpression(
                            owner,
                            ts.SyntaxKind.AmpersandAmpersandToken,
                            f.createStrictInequality(owner, previousOwner)
                          ),
                          block(
                            publishMountedNative
                              ? [publishMountedNative(member(id(bind.name), 'value'), owner)]
                              : []
                          )
                        ),
                      ])
                    ),
                    object([property('flush', f.createStringLiteral('post'))]),
                  ])
                )
              );
            }
          }
          const hook = (name: string, steps: ts.Statement[]) => {
            if (steps.length) setupBody.push(stmt(call(vue(name), [arrow([], block(steps))])));
          };
          hook('onMounted', mount);
          hook('onBeforeUpdate', beforeUpdateGeometry);
          if (
            needsNativeCommit &&
            mountedNativeRoot &&
            mountedNativeOwner &&
            bind &&
            portalOwnerRef
          ) {
            updated.push(
              f.createIfStatement(
                f.createBinaryExpression(
                  f.createBinaryExpression(
                    f.createBinaryExpression(
                      f.createBinaryExpression(
                        needsNativeCommit,
                        ts.SyntaxKind.AmpersandAmpersandToken,
                        mountedNativeRoot
                      ),
                      ts.SyntaxKind.AmpersandAmpersandToken,
                      f.createStrictEquality(member(id(bind.name), 'value'), mountedNativeRoot)
                    ),
                    ts.SyntaxKind.AmpersandAmpersandToken,
                    mountedNativeOwner
                  ),
                  ts.SyntaxKind.AmpersandAmpersandToken,
                  f.createStrictEquality(member(portalOwnerRef, 'value'), mountedNativeOwner)
                ),
                block([
                  stmt(f.createAssignment(needsNativeCommit, f.createFalse())),
                  ...updatedNativeViews,
                ])
              )
            );
          } else if (updatedNativeViews.length) {
            updated.push(...updatedNativeViews);
          }
          hook('onUpdated', updated);
          hook('onActivated', [
            ...activityStep(true),
            ...(publishMountedNative
              ? [
                  publishMountedNative(
                    member(id(bind!.name), 'value'),
                    member(portalOwnerRef!, 'value')
                  ),
                ]
              : [...bindRoot(true), ...mountedNativeViews]),
            ...activatedGeometry,
          ]);
          hook('onDeactivated', [
            ...activityStep(false),
            ...bindRoot(false),
            ...clearMountedNative,
          ]);
          hook('onBeforeUnmount', [...activityStep(false), ...dispose, ...clearMountedNative]);
          if (handle) {
            const expose = id(names.take('$expose'));
            bindings.push(f.createBindingElement(undefined, 'expose', expose));
            setupBody.push(stmt(call(expose, [object(handle.properties)])));
          }
          if (bindings.length)
            params.push(
              f.createParameterDeclaration(
                undefined,
                undefined,
                f.createObjectBindingPattern(bindings)
              )
            );
          const renderPreamble: ts.Statement[] = [];
          if (refreshTickRef) {
            renderPreamble.push(stmt(f.createVoidExpression(member(refreshTickRef, 'value'))));
          }
          if (needsNativeCommit) {
            renderPreamble.push(stmt(f.createAssignment(needsNativeCommit, f.createTrue())));
          }
          setupBody.push(
            ret(arrow([], renderPreamble.length ? block([...renderPreamble, ret(view)]) : view))
          );
          entries.push(method('setup', params, setupBody));
          return [variable(localName, call(vue('defineComponent'), [object(entries)]))];
        }
        const createElementType = f.createTypeReferenceNode(vue('CreateElement', true));
        const vnodeType = f.createTypeReferenceNode(vue('VNode', true));
        let renderBody: ts.Expression | ts.Block = view;
        if (rootSlot) {
          const selected = id(names.take('children'));
          renderBody = block([
            variable(selected, view),
            ret(
              f.createConditionalExpression(
                f.createStrictEquality(member(selected, 'length'), f.createNumericLiteral(1)),
                undefined,
                f.createNonNullExpression(f.createElementAccessExpression(selected, 0)),
                undefined,
                call(h, [
                  f.createStringLiteral('span'),
                  object([
                    property(
                      'style',
                      object([property('display', f.createStringLiteral('contents'))])
                    ),
                  ]),
                  selected,
                ])
              )
            ),
          ]);
        }
        const renderFn = f.createArrowFunction(
          undefined,
          undefined,
          [param(hName, createElementType)],
          vnodeType,
          undefined,
          renderBody
        );
        const state: ts.ObjectLiteralElementLike[] = [property('render', renderFn)];
        if (contextProviders) state.push(method('provide', [], [ret(object(contextProviders))]));
        if (handle)
          state.push(
            property('handle', call(member(id('Object'), 'freeze'), [object(handle.properties)]))
          );
        const Vue = id(imports.addDefault('vue', 'Vue'));
        const legacyFrame = frameName
          ? vue2InputFrame(vm, Vue, frameName, names.take('$readProps'), names.take('$next'), [
              ...inputNames,
            ])
          : undefined;
        if (legacyFrame) watchers.unshift(legacyFrame.watch);
        const hookNames: string[] = [];
        const hook = (name: string, steps: ts.Statement[]) => {
          if (!steps.length) return;
          hookNames.push(name);
          state.push(method(name, [], steps));
        };
        hook('created', watchers);
        hook('mounted', mount);
        hook('beforeUpdate', beforeUpdateGeometry);
        hook('updated', updated);
        hook('activated', [...activityStep(true), ...bindRoot(true), ...activatedGeometry]);
        hook('deactivated', [...activityStep(false), ...bindRoot(false)]);
        hook('beforeDestroy', [...activityStep(false), ...dispose]);
        const key = id(names.take(`${localName}Key`));
        const instance = vue2Instance(
          key,
          id(names.take(`read${localName}Owner`)),
          createElementType,
          vnodeType,
          handle?.typeName,
          Boolean(contextProviders),
          hookNames
        );
        const attach = call(member(id('Object'), 'defineProperty'), [
          vm,
          key,
          object([property('value', object(state))]),
        ]);
        entries.push(
          method(
            'data',
            [],
            [
              variable(vm, f.createThis()),
              ...(legacyFrame?.setup ?? []),
              ...activity,
              ...body,
              ...hooks,
              stmt(attach),
              ret(object([])),
            ]
          ),
          ...instance.options
        );
        // Vue 2 does not infer injected instance members from the inject option.
        const ctor = contextInjections.length
          ? f.createAsExpression(
              Vue,
              f.createTypeReferenceNode(vue('VueConstructor', true), [
                f.createIntersectionTypeNode([
                  f.createTypeReferenceNode(Vue),
                  f.createTypeLiteralNode(
                    contextInjections.map(({ name, type }) =>
                      f.createPropertySignature(
                        [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
                        propertyName(name),
                        f.createToken(ts.SyntaxKind.QuestionToken),
                        type
                      )
                    )
                  ),
                ]),
              ])
            )
          : Vue;
        return [
          ...instance.declarations,
          variable(localName, call(member(ctor, 'extend'), [object(entries)])),
        ];
      },
    };
  };
  return Object.freeze(Object.assign(bind, api, { declarations: declarationBinding }));
}
export const vue2LocalBinding = vueLocalBinding({ target: 'vue2', composition: false });
export const vue3LocalBinding = vueLocalBinding({ target: 'vue3', composition: true });
