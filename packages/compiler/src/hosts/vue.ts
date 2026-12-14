/** Vue native storage, VNode construction and lifecycle. No Proto IR or behavior traversal. */
import ts from 'typescript';
import { svgAttributeName } from '../capabilities.ts';
import { eventPropName } from '../emit/ts-common.ts';
import { vueProp } from '../targets/host-props.ts';
import type {
  LocalHostBinding,
  LocalPublicHandle,
  NativeContextRead,
  NativeContextProvider,
  NativeLifecycle,
  NativeSignal,
  NativeTaskGroup,
} from '../emit/typescript-local.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  property,
  propertyName,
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

/** The two versions use the same language compiler; this binding chooses only SDK operations. */
function vueLocalBinding(legacy: boolean): LocalHostBinding {
  return ({
    names,
    imports,
    localName,
    publicName,
    authoredName,
    props,
    hasChildren,
    hasEvents,
  }) => {
    const vue = (name: string, typeOnly = false) => id(imports.add('vue', name, name, typeOnly));
    const hName = legacy ? names.take('h') : vue('h').text;
    const h = id(hName),
      vm = id(names.take('$vm')),
      slots = id(names.take('$slots'));
    const active = id(names.take('$viewActive'));
    const owner = names.take('$owner');
    const ownerExpr = id(owner);
    const releaseOwner = () => [stmt(call(member(ownerExpr, 'release')))];
    let renderName = names.take('puiRender'),
      activityName = names.take('puiActivity'),
      disposeName: string | undefined;
    const inputNames = new Set<string>();
    const contextDeclarations: ts.Statement[] = [];
    const contextInjections: {
      name: string;
      key: ts.Expression;
      debugName: string;
      origin: string;
    }[] = [];
    const contextProviders: { key: ts.Expression; value: ts.Expression }[] = [];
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
    return {
      inputAbsence: 'defined-value',
      input(spec) {
        inputNames.add(vueProp(spec.name));
        const type = f.createAsExpression(
          f.createAsExpression(
            f.createNull(),
            f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)
          ),
          f.createTypeReferenceNode(vue('PropType', true), [spec.type])
        );
        const defaultValue = spec.defaultValue ?? id('undefined');
        inputProperties.push(
          property(
            vueProp(spec.name),
            object([
              property('type', type),
              spec.optional
                ? property('default', spec.defaultFactory ? arrow([], defaultValue) : defaultValue)
                : property('required', f.createTrue()),
            ])
          )
        );
        return member(legacy ? vm : id(props), vueProp(spec.name));
      },
      signal(spec: NativeSignal, origin) {
        const name = eventPropName(spec.name, legacy ? 'kebab-case' : 'onCamelCase');
        if (legacy)
          return arrow(
            spec.unit ? [] : [param('value', spec.type)],
            block([
              stmt(
                call(member(vm, '$emit'), [
                  f.createStringLiteral(name),
                  ...(spec.unit ? [] : [id('value')]),
                ])
              ),
            ])
          );
        inputNames.add(name);
        inputProperties.push(
          property(
            name,
            object([
              property(
                'type',
                f.createAsExpression(
                  f.createAsExpression(
                    f.createNull(),
                    f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)
                  ),
                  f.createTypeReferenceNode(vue('PropType', true), [
                    f.createFunctionTypeNode(
                      undefined,
                      spec.unit ? [] : [param('value', spec.type)],
                      f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
                    ),
                  ])
                )
              ),
              property('default', id('undefined')),
            ])
          )
        );
        const readCallback = id(imports.add('@proto.ui/compiler/support/values', 'readCallback'));
        return call(readCallback, [member(id(props), name), f.createStringLiteral(origin)]);
      },
      contextKey(key, type, _check, _same) {
        const local = names.take(key.binding.name),
          valueType = f.createFunctionTypeNode(undefined, [], type),
          keyType = !legacy
            ? f.createTypeReferenceNode(vue('InjectionKey', true), [valueType])
            : undefined;
        contextDeclarations.push(
          variable(
            local,
            f.createCallExpression(id('Symbol'), undefined, [f.createStringLiteral(key.debugName)]),
            keyType
          )
        );
        if (key.exportName)
          contextDeclarations.push(
            f.createExportDeclaration(
              undefined,
              false,
              f.createNamedExports([f.createExportSpecifier(false, id(local), id(key.exportName))])
            )
          );
        return id(local);
      },
      contextRead(key, _type, debugName, origin): NativeContextRead {
        if (legacy) {
          const name = names.take(`context_${debugName}`);
          contextInjections.push({ name, key, debugName, origin });
          return {
            initialize: member(vm, name),
            value: (reference) => call(reference, []),
          };
        }
        const inject = vue('inject'),
          requireProvider = id(
            imports.add('@proto.ui/compiler/support/context', 'requireProvider')
          ),
          provider = call(requireProvider, [
            call(inject, [key, id('undefined')]),
            f.createStringLiteral(debugName),
            f.createStringLiteral(origin),
          ]);
        if (legacy)
          return {
            initialize: provider,
            value: (reference) => call(reference, []),
          };
        const providerName = names.take(`context_${debugName}_provider`),
          computed = vue('computed'),
          value = call(
            f.createArrowFunction(
              undefined,
              undefined,
              [],
              undefined,
              undefined,
              block([
                variable(providerName, provider),
                ret(
                  f.createCallExpression(computed, undefined, [
                    f.createArrowFunction(
                      undefined,
                      undefined,
                      [],
                      undefined,
                      undefined,
                      call(id(providerName), [])
                    ),
                  ])
                ),
              ])
            ),
            []
          );
        return {
          initialize: value,
          value: (reference) => member(reference, 'value'),
        };
      },
      contextProvide(key, value, _origin): NativeContextProvider {
        if (legacy) {
          contextProviders.push({ key, value });
          return { setup: [], wrap: (view) => view };
        }
        return {
          setup: [stmt(call(vue('provide'), [key, arrow([], value)]))],
          wrap: (view) => view,
        };
      },
      appearance(type, origin) {
        const styleType = legacy
          ? f.createTypeReferenceNode(id('Partial'), [
              f.createTypeReferenceNode(id('CSSStyleDeclaration')),
            ])
          : f.createTypeReferenceNode(vue('CSSProperties', true));
        inputNames.add('appearance');
        inputProperties.push(
          property(
            'appearance',
            object([
              property(
                'type',
                f.createAsExpression(
                  f.createAsExpression(
                    f.createNull(),
                    f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)
                  ),
                  f.createTypeReferenceNode(vue('PropType', true), [
                    f.createFunctionTypeNode(undefined, [param('projection', type)], styleType),
                  ])
                )
              ),
              property('default', id('undefined')),
            ])
          )
        );
        const readCallback = id(imports.add('@proto.ui/compiler/support/values', 'readCallback'));
        return call(readCallback, [
          member(legacy ? vm : id(props), 'appearance'),
          f.createStringLiteral(origin || `${publicName}.appearance`),
        ]);
      },
      storage(name, type, writable) {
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
      publicOwner: {
        expression: ownerExpr,
        initialize(_inputs, reader) {
          const liveInputs = id(imports.add('@proto.ui/compiler/support/actions', 'LiveInputs'));
          return [variable(owner, f.createNewExpression(liveInputs, undefined, [reader]))];
        },
        release: releaseOwner,
      },
      lifecycle(created, unmounted): NativeLifecycle {
        if (legacy) throw new TypeError('Vue 2 has no native local lifecycle realization.');
        const setup: ts.Statement[] = [];
        if (created) setup.push(stmt(call(vue('onMounted'), [arrow([], created)])));
        if (unmounted) setup.push(stmt(call(vue('onBeforeUnmount'), [arrow([], unmounted)])));
        return { setup };
      },
      taskGroup(name, initializer): NativeTaskGroup {
        if (legacy) throw new TypeError('Vue 2 has no native local task realization.');
        const group = id(name);
        return {
          expression: group,
          setup: [
            variable(name, initializer),
            stmt(
              call(vue('onBeforeUnmount'), [
                arrow([], block([stmt(call(member(group, 'dispose')))])),
              ])
            ),
          ],
        };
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
          } else if (!svg && key === 'className') plain.push(property('class', raw));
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
      module(body, view, rootSlot, handle?: LocalPublicHandle) {
        if (handle && !disposeName) {
          disposeName = names.take('puiDispose');
          while (inputNames.has(disposeName)) disposeName = names.take('puiDispose');
        }
        const entries: ts.ObjectLiteralElementLike[] = [
          property('name', f.createStringLiteral(authoredName)),
        ];
        if (inputProperties.length) entries.push(property('props', object(inputProperties)));
        if (legacy && contextInjections.length) {
          const missingProvider = id(
            imports.add('@proto.ui/compiler/support/context', 'missingProvider')
          );
          entries.push(
            property(
              'inject',
              object(
                contextInjections.map(({ name, key, debugName, origin }) =>
                  property(
                    name,
                    object([
                      property('from', key),
                      property(
                        'default',
                        arrow(
                          [],
                          call(missingProvider, [
                            f.createStringLiteral(debugName),
                            f.createStringLiteral(origin),
                          ])
                        )
                      ),
                    ])
                  )
                )
              )
            )
          );
        }
        if (legacy && contextProviders.length)
          entries.push(
            method(
              'provide',
              [],
              [
                variable(vm, f.createThis()),
                ret(
                  object(
                    contextProviders.map(({ key, value }) =>
                      f.createPropertyAssignment(
                        f.createComputedPropertyName(key),
                        arrow([], value)
                      )
                    )
                  )
                ),
              ]
            )
          );
        const activity = hasEvents ? [variable(active.text, f.createTrue(), undefined, true)] : [];
        if (!legacy) {
          const expose = handle ? names.take('$expose') : undefined;
          const lifecycle = hasEvents
            ? [
                stmt(call(vue('onActivated'), [arrow([], block([assignActive(f.createTrue())]))])),
                stmt(
                  call(vue('onDeactivated'), [arrow([], block([assignActive(f.createFalse())]))])
                ),
                stmt(
                  call(vue('onBeforeUnmount'), [arrow([], block([assignActive(f.createFalse())]))])
                ),
              ]
            : [];
          if (handle)
            lifecycle.push(stmt(call(vue('onBeforeUnmount'), [arrow([], block(releaseOwner()))])));
          const params = [
            param(props),
            ...(hasChildren || handle
              ? [
                  f.createParameterDeclaration(
                    undefined,
                    undefined,
                    f.createObjectBindingPattern([
                      ...(hasChildren ? [f.createBindingElement(undefined, 'slots', slots)] : []),
                      ...(handle ? [f.createBindingElement(undefined, 'expose', expose!)] : []),
                    ])
                  ),
                ]
              : []),
          ];
          const setupBody = [...activity, ...body, ...lifecycle];
          if (handle)
            setupBody.push(
              stmt(call(id(expose!), [f.createObjectLiteralExpression(handle.properties, true)]))
            );
          setupBody.push(ret(arrow([], view)));
          entries.push(method('setup', params, setupBody));
          return [variable(localName, call(vue('defineComponent'), [object(entries)]))];
        }
        // Vue 2 proxies data and props onto the same instance. Delegate
        // member names may not shadow a normalized public input.
        while (inputNames.has(renderName)) renderName = names.take('puiRender');
        while (inputNames.has(activityName)) activityName = names.take('puiActivity');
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
        const state: ts.ObjectLiteralElementLike[] = [property(renderName, renderFn)];
        if (handle)
          state.push(
            property(
              'handle',
              call(member(id('Object'), 'freeze'), [
                f.createObjectLiteralExpression(handle.properties, true),
              ])
            )
          );
        if (handle) state.push(method(disposeName!, [], releaseOwner()));
        if (hasEvents)
          state.push(
            method(activityName, [param('on', scalarType('bool'))], [assignActive(id('on'))])
          );
        entries.push(
          method(
            'data',
            [],
            [variable(vm, f.createThis()), ...activity, ...body, ret(object(state))]
          )
        );
        const setActivity = (on: boolean) =>
          stmt(call(member(f.createThis(), activityName), [on ? f.createTrue() : f.createFalse()]));
        if (hasEvents)
          entries.push(
            method('activated', [], [setActivity(true)]),
            method('deactivated', [], [setActivity(false)]),
            method(
              'beforeDestroy',
              [],
              [
                setActivity(false),
                ...(handle ? [stmt(call(member(f.createThis(), disposeName!)))] : []),
              ]
            )
          );
        else if (handle)
          entries.push(
            method('beforeDestroy', [], [stmt(call(member(f.createThis(), disposeName!)))])
          );
        entries.push(
          method(
            'render',
            [param(hName, createElementType)],
            [ret(call(member(f.createThis(), renderName), [h]))],
            vnodeType
          )
        );
        return [
          variable(
            localName,
            call(member(id(imports.addDefault('vue', 'Vue')), 'extend'), [object(entries)])
          ),
        ];
      },
      declarations() {
        return contextDeclarations;
      },
    };
  };
}
export const vue2LocalBinding = vueLocalBinding(true);
export const vue3LocalBinding = vueLocalBinding(false);
