/** DOM tree, SVG geometry choice, attribute/ARIA/style, slot, child, and host-root lowering. */
import ts from 'typescript';
import { svgAttributeName } from '../../capabilities.ts';
import {
  call,
  factory as f,
  getOrigin,
  identifier as id,
  member,
  property,
  withOrigin,
  withStyleVariables,
} from '../../emit/typescript-ast.ts';
import {
  tsBlock as block,
  tsParam as param,
  tsVariable as variable,
} from '../../emit/typescript-flow.ts';
import {
  NAMED,
  SVG_NAMESPACE,
  WITHDRAWABLE,
  type Attributes,
  arrow,
  assign,
  callIfSet,
  global,
  leave,
  memberIfSet,
  optional,
  priv,
  release,
  stmt,
  typeRef,
} from './ast.ts';
import { type WcHostState, elementsSupport, NATIVE_CONTROL_INPUTS, refuseWc } from './state.ts';

/** A child with a reflected input needs the complete props record in a single call. */
function writeChildProps(child: ts.Identifier, props: readonly [string, ts.Expression][]) {
  if (props.some(([name]) => NATIVE_CONTROL_INPUTS.has(name)))
    return [
      stmt(
        call(member(child, 'setProps'), [
          f.createObjectLiteralExpression(props.map(([name, value]) => property(name, value))),
        ])
      ),
    ];
  return props.map(([name, value]) => assign(member(child, name), value));
}

/** Template shape and capability ownership are independent, including host + element template. */
export interface WcRootView {
  readonly kind: 'host' | 'inner';
  readonly hasTemplate: boolean;
  readonly fragment?: boolean;
}

export interface LoweredDomView {
  readonly build: ts.Statement[];
  readonly patch: ts.Statement[];
  readonly ownerChildren: ts.Statement[];
  readonly slotMarkers: readonly [string, string] | undefined;
  readonly hostWrites: Attributes;
  readonly writesHost: boolean;
  readonly releaseHost: ts.Statement[];
  readonly rootType: ts.TypeNode;
  readonly templateType: ts.TypeNode;

  readonly hasGeometry: boolean;
  readonly schedules: boolean;
  readonly draws: boolean;
  readonly reconnectRender: boolean;
}

export function hoistRenderInputs(
  state: WcHostState,
  body: readonly ts.Statement[]
): readonly ts.Statement[] {
  const { ownerStatement, syncedInputs } = state;
  if (!syncedInputs) return body;
  const at = ownerStatement ? body.indexOf(ownerStatement) : -1;
  if (at < 0) refuseWc('a live input declaration without its owner');
  const scoped = [...body];
  scoped.splice(at + 1, 0, syncedInputs.initial);
  return scoped;
}

export function lowerDomView(
  state: WcHostState,
  view: ts.Expression,
  rootView: WcRootView
): LoweredDomView {
  const {
    names,
    imports,
    root,
    document,
    hasOwner,
    slotNodes,
    viewChoices,
    elements,
    childNodes,
    dynamicChildNodes,
    windowTracks,
    inputs,
    readers,
    renderSetup,
    geometryBeforePaint,
    geometryAfterLayout,
    retireExtras,
    windowResets,
    syncAfterInputs,
    synchronizer,
    syncOnRender,
  } = state;
  const build: ts.Statement[] = [],
    patch: ts.Statement[] = [],
    ownerChildren: ts.Statement[] = [];
  let slotMarkers: readonly [string, string] | undefined;
  let slotFragment: string | undefined;

  const make = (tag: string, svg: boolean) =>
    svg
      ? call(member(document, 'createElementNS'), [
          f.createStringLiteral(SVG_NAMESPACE),
          f.createStringLiteral(tag),
        ])
      : call(member(document, 'createElement'), [f.createStringLiteral(tag)]);

  const setAttribute = (node: ts.Expression, key: string, value: ts.Expression) =>
    stmt(
      call(member(node, 'setAttribute'), [
        f.createStringLiteral(svgAttributeName(key)),
        ts.isStringLiteral(value)
          ? value
          : ts.isNumericLiteral(value)
            ? f.createStringLiteral(String(Number(value.text)))
            : call(id('String'), [value]),
      ])
    );

  const containsSlot = (node: ts.Node): boolean =>
    slotNodes.has(node as ts.Expression) || !!ts.forEachChild(node, containsSlot);

  const ensureConditionalSlot = () => {
    if (slotMarkers) refuseWc('multiple slots');
    const start = names.take('slotStart'),
      end = names.take('slotEnd'),
      factory = names.take('slotFragment'),
      fragment = names.take('$fragment');
    slotMarkers = [start, end];
    slotFragment = factory;
    build.push(
      variable(start, call(member(document, 'createTextNode'), [f.createStringLiteral('')])),
      variable(end, call(member(document, 'createTextNode'), [f.createStringLiteral('')])),
      variable(
        factory,
        arrow([
          variable(fragment, call(member(document, 'createDocumentFragment'), [])),
          stmt(call(member(id(fragment), 'append'), [id(start), id(end)])),
          f.createReturnStatement(id(fragment)),
        ])
      )
    );
  };

  // A geometry choice is rebuilt between two markers on every render, as before.
  const construct = (expression: ts.Expression, allowHtml = false): ts.Expression =>
    ts.transform(expression, [
      (context) => {
        const visit = (node: ts.Node): ts.Node => {
          if (slotNodes.has(node as ts.Expression)) {
            const factory = slotFragment;
            if (!factory) refuseWc('a conditional slot without its markers');
            return call(id(factory!));
          }
          if (
            ts.isArrayLiteralExpression(node) &&
            node.elements.filter((element) => slotNodes.has(element as ts.Expression)).length > 1
          )
            refuseWc('multiple slots');
          const shape = elements.get(node as ts.Expression);
          if (!shape) return ts.visitEachChild(node, visit, context);
          if (!shape.svg && !allowHtml) refuseWc('an HTML element inside a geometry choice');
          const local = names.take(shape.svg ? 'g' : 'node');
          const origin = getOrigin(node);
          return call(
            arrow([
              withOrigin(variable(local, make(shape.tag, shape.svg)), origin?.source, origin?.name),
              ...shape.attributes.map(([key, value]) =>
                shape.svg
                  ? key === 'ref'
                    ? refuseWc('a reference inside SVG')
                    : setAttribute(id(local), key, value)
                  : key === 'ref'
                    ? refuseWc('a reference inside a conditional HTML element')
                    : key === 'className'
                      ? assign(member(id(local), 'className'), value)
                      : refuseWc(`the ${key} attribute inside a conditional HTML element`)
              ),
              ...(shape.children.length
                ? [
                    stmt(
                      call(
                        member(id(local), 'append'),
                        shape.children.map((child) => {
                          if (shape.svg && elements.has(child) && !elements.get(child)?.svg)
                            refuseWc('an HTML element inside SVG');
                          if (
                            shape.svg &&
                            !elements.has(child) &&
                            !slotNodes.has(child) &&
                            !ts.isSpreadElement(child)
                          )
                            refuseWc(
                              shape.svg
                                ? 'text inside SVG'
                                : 'text inside a conditional HTML element'
                            );
                          return visit(child) as ts.Expression;
                        })
                      )
                    ),
                  ]
                : []),
              f.createReturnStatement(id(local)),
            ])
          );
        };
        return (node) => visit(node) as ts.Expression;
      },
    ]).transformed[0]!;

  const hasGeometry = geometryBeforePaint.length > 0 || geometryAfterLayout.length > 0;
  const setVariable = (node: ts.Expression, key: string, value: ts.Expression) =>
    stmt(call(member(member(node, 'style'), 'setProperty'), [f.createStringLiteral(key), value]));

  /** Prints a role, `hidden` or an ARIA attribute; false for any other. */
  const setAria = (node: ts.Expression, key: string, value: ts.Expression): boolean => {
    const attribute = f.createStringLiteral(key);
    const constant =
      key === 'role' || key === 'data-pui-a11y-actions' || key === 'data-pui-root-layout';
    if (key === 'hidden' || key === 'inert')
      patch.push(stmt(call(member(node, 'toggleAttribute'), [attribute, value])));
    else if (WITHDRAWABLE.has(key) || (NAMED.has(key) && !ts.isStringLiteral(value))) {
      const next = names.take('$aria');
      patch.push(
        variable(next, value),
        f.createIfStatement(
          f.createStrictEquality(id(next), id('undefined')),
          stmt(call(member(node, 'removeAttribute'), [attribute])),
          stmt(call(member(node, 'setAttribute'), [attribute, call(id('String'), [id(next)])]))
        )
      );
    } else if (constant || key.startsWith('aria-'))
      (constant ? build : patch).push(stmt(call(member(node, 'setAttribute'), [attribute, value])));
    else return false;
    return true;
  };

  const emitElementAttributes = (
    node: ts.Identifier,
    tag: string,
    svg: boolean,
    attributes: Attributes
  ) => {
    for (const [key, value] of attributes)
      if (key === 'ref') continue;
      else if (key.startsWith('--')) patch.push(setVariable(node, key, value));
      else if (svg) patch.push(setAttribute(node, key, value));
      else if (key === 'type') build.push(assign(member(node, key), value));
      else if (key === 'onClick') {
        const composes = childNodes.size > 0 || dynamicChildNodes.size > 0;
        const listener = composes
          ? (() => {
              const ev = names.take('$ev');
              return f.createArrowFunction(
                undefined,
                undefined,
                [param(ev)],
                undefined,
                undefined,
                block([
                  leave(
                    f.createLogicalNot(
                      call(elementsSupport(state, 'ownsInput'), [f.createThis(), id(ev)])
                    )
                  ),
                  stmt(call(value)),
                ])
              );
            })()
          : value;
        build.push(
          stmt(call(member(node, 'addEventListener'), [f.createStringLiteral('click'), listener]))
        );
      } else if (key === 'className' || key === 'disabled')
        patch.push(assign(member(node, key), value));
      else if (key === 'tabIndex')
        patch.push(
          stmt(
            call(member(node, 'setAttribute'), [
              f.createStringLiteral('tabindex'),
              call(id('String'), [value]),
            ])
          )
        );
      else if (key === 'part')
        patch.push(
          stmt(call(member(node, 'setAttribute'), [f.createStringLiteral('part'), value]))
        );
      else if (setAria(node, key, value)) continue;
      // A whole replacement: properties the projection no longer sets are cleared.
      // When geometry hooks or native image-view own inline style properties (e.g. scroll
      // overflow or objectFit), clear only keys written by the previous appearance projection
      // instead of wiping the style attribute.
      else if (key === 'style') {
        if (hasGeometry || (!svg && tag === 'img')) {
          const keys = names.take('$styleKeys'),
            nextStyle = names.take('$style'),
            prop = names.take('$k');
          build.push(
            variable(
              keys,
              f.createArrayLiteralExpression([]),
              f.createArrayTypeNode(f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword)),
              true
            )
          );
          patch.push(
            f.createIfStatement(
              member(id(keys), 'length'),
              stmt(
                call(member(id('Object'), 'assign'), [
                  member(node, 'style'),
                  call(member(id('Object'), 'fromEntries'), [
                    call(member(id(keys), 'map'), [
                      f.createArrowFunction(
                        undefined,
                        undefined,
                        [param(prop)],
                        undefined,
                        undefined,
                        f.createArrayLiteralExpression([id(prop), f.createStringLiteral('')])
                      ),
                    ]),
                  ]),
                ])
              )
            ),
            variable(nextStyle, value),
            assign(
              id(keys),
              f.createConditionalExpression(
                id(nextStyle),
                undefined,
                call(member(id('Object'), 'keys'), [id(nextStyle)]),
                undefined,
                f.createArrayLiteralExpression([])
              )
            ),
            stmt(call(member(id('Object'), 'assign'), [member(node, 'style'), id(nextStyle)]))
          );
        } else
          patch.push(
            stmt(call(member(node, 'removeAttribute'), [f.createStringLiteral('style')])),
            stmt(call(member(id('Object'), 'assign'), [member(node, 'style'), value]))
          );
      } else if (key !== 'ref') refuseWc(`the ${key} attribute`);
  };

  const createWindow = (handle: ts.Expression, track: string, parent?: ts.Expression) => {
    const { window: winExpr, renderer } = windowTracks.get(handle)!;
    const rows = names.take('$rows');
    build.push(
      variable(track, make('div', false)),
      ...(parent ? [stmt(call(member(parent, 'append'), [id(track)]))] : []),
      variable(
        rows,
        f.createNewExpression(
          id(imports.add('@proto.ui/compiler/support/viewport', 'ElementWindowRows')),
          undefined,
          []
        )
      )
    );
    patch.push(stmt(call(member(id(rows), 'render'), [id(track), winExpr, renderer])));
    retireExtras.push(stmt(call(member(id(rows), 'clear'))));
    windowResets.push(stmt(call(member(id(rows), 'clear'))), stmt(call(member(winExpr, 'retry'))));
  };

  const create = (handle: ts.Expression, name: string) => {
    const fragment = ts.isArrayLiteralExpression(handle);
    const { tag, svg, attributes, children } = fragment
        ? { tag: 'div', svg: false, attributes: [] as Attributes, children: handle.elements }
        : elements.get(handle)!,
      node = id(name);
    const disabledNonButton =
      !svg && tag !== 'button' && attributes.some(([key]) => key === 'disabled');
    const nodeType = disabledNonButton
      ? f.createIntersectionTypeNode([
          f.createTypeReferenceNode('HTMLElement'),
          f.createTypeLiteralNode([
            f.createPropertySignature(
              undefined,
              'disabled',
              f.createToken(ts.SyntaxKind.QuestionToken),
              f.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword)
            ),
          ]),
        ])
      : undefined;
    const origin = getOrigin(handle);
    build.push(
      withOrigin(
        variable(
          name,
          fragment
            ? f.createNewExpression(elementsSupport(state, 'TemplateRange'), undefined, [document])
            : make(tag, svg),
          nodeType
        ),
        origin?.source,
        origin?.name
      )
    );
    emitElementAttributes(node, tag, svg, attributes);

    const visitChild = (
      child: ts.Expression,
      childIndex: number,
      siblings: readonly ts.Expression[]
    ) => {
      if (elements.has(child)) {
        const inner = names.take('node');
        create(child, inner);
        build.push(stmt(call(member(node, 'append'), [id(inner)])));
      } else if (windowTracks.has(child)) {
        createWindow(child, names.take('_track'), node);
      } else if (childNodes.has(child)) {
        const inner = names.take('child');
        const entry = childNodes.get(child)!;
        if (hasOwner || entry.props.length > 0) {
          const needsAnchor = siblings
            .slice(childIndex + 1)
            .some((sibling) => !childNodes.has(sibling));
          const anchor = needsAnchor ? names.take('childAnchor') : undefined;
          const insertChild = stmt(
            anchor
              ? call(member(id(anchor), 'replaceWith'), [id(inner)])
              : call(member(node, 'append'), [id(inner)])
          );
          build.push(
            variable(
              inner,
              undefined,
              f.createUnionTypeNode([entry.type, typeRef('undefined')]),
              true
            ),
            ...(anchor
              ? [
                  variable(
                    anchor,
                    call(member(node, 'appendChild'), [
                      call(member(document, 'createTextNode'), [f.createStringLiteral('')]),
                    ])
                  ),
                ]
              : [])
          );
          if (entry.props.length > 0) {
            const mountChild = names.take('$mountChild'),
              mountedChild = names.take('$child');
            const insertMountedChild = stmt(
              anchor
                ? call(member(id(anchor), 'replaceWith'), [id(mountedChild)])
                : call(member(node, 'append'), [id(mountedChild)])
            );
            patch.push(
              variable(mountChild, f.createStrictEquality(id(inner), id('undefined'))),
              variable(
                mountedChild,
                f.createBinaryExpression(
                  id(inner),
                  ts.SyntaxKind.QuestionQuestionToken,
                  f.createParenthesizedExpression(f.createAssignment(id(inner), entry.create))
                )
              ),
              ...writeChildProps(id(mountedChild), entry.props),
              f.createIfStatement(id(mountChild), insertMountedChild)
            );
          } else {
            (inputs.length > 0 || readers.length > 0 ? patch : ownerChildren).push(
              f.createIfStatement(
                f.createStrictEquality(id(inner), id('undefined')),
                block([assign(id(inner), entry.create), insertChild])
              )
            );
          }
        } else {
          build.push(variable(inner, entry.create));
          build.push(stmt(call(member(node, 'append'), [id(inner)])));
        }
      } else if (slotNodes.has(child)) {
        if (slotMarkers) refuseWc('multiple slots');
        const start = names.take('slotStart'),
          end = names.take('slotEnd');
        build.push(
          variable(
            start,
            call(member(node, 'appendChild'), [
              call(member(document, 'createTextNode'), [f.createStringLiteral('')]),
            ])
          ),
          variable(
            end,
            call(member(node, 'appendChild'), [
              call(member(document, 'createTextNode'), [f.createStringLiteral('')]),
            ])
          )
        );
        slotMarkers = [start, end];
      } else if (ts.isSpreadElement(child)) {
        const unwrapped = ts.isParenthesizedExpression(child.expression)
          ? child.expression.expression
          : child.expression;
        if (
          ts.isConditionalExpression(unwrapped) &&
          !viewChoices.has(unwrapped) &&
          ts.isArrayLiteralExpression(unwrapped.whenTrue) &&
          ts.isArrayLiteralExpression(unwrapped.whenFalse) &&
          unwrapped.whenFalse.elements.length === 0
        ) {
          const park = names.take('$park');
          build.push(variable(park, undefined, optional(global('DocumentFragment')), true));
          retireExtras.push(
            stmt(memberIfSet(id(park), 'replaceChildren')),
            assign(id(park), id('undefined'))
          );
          const gatedPatchStart = patch.length;
          const gatedChildren = unwrapped.whenTrue.elements;
          visitChildren(gatedChildren);
          const gatedPatches = patch.splice(gatedPatchStart);
          patch.push(
            f.createIfStatement(
              unwrapped.condition,
              block([
                f.createIfStatement(
                  id(park),
                  block([
                    stmt(call(member(node, 'append'), [id(park)])),
                    assign(id(park), id('undefined')),
                  ])
                ),
                ...gatedPatches,
              ]),
              f.createIfStatement(
                f.createLogicalNot(id(park)),
                block([
                  assign(id(park), call(member(document, 'createDocumentFragment'))),
                  stmt(
                    call(member(id(park), 'append'), [
                      f.createSpreadElement(member(node, 'childNodes')),
                    ])
                  ),
                ])
              )
            )
          );
          return;
        }
        const [start, end, shapes, range] = ['start', 'end', '$s', '$r'].map((hint) =>
          names.take(hint)
        ) as [string, string, string, string];
        const withSlot = slotNodes.size > 0 && containsSlot(child.expression);
        if (withSlot) ensureConditionalSlot();
        for (const marker of [start, end])
          build.push(
            variable(
              marker,
              call(member(node, 'appendChild'), [
                call(member(document, 'createTextNode'), [f.createStringLiteral('')]),
              ])
            )
          );
        if (withSlot) {
          patch.push(
            ...(hasOwner ? [stmt(memberIfSet(priv('#view'), 'unslot'))] : release(priv('#unslot')))
          );
          // Keep an absent slot's boundaries off-document so caller content is
          // parked, not leaked beside the template. A selected slot moves them.
          patch.push(stmt(call(id(slotFragment!))));
        }
        patch.push(
          block([
            variable(shapes, construct(child.expression, viewChoices.has(unwrapped))),
            variable(range, call(member(document, 'createRange'))),
            stmt(call(member(id(range), 'setStartAfter'), [id(start)])),
            stmt(call(member(id(range), 'setEndBefore'), [id(end)])),
            stmt(call(member(id(range), 'deleteContents'))),
            stmt(call(member(id(end), 'before'), [f.createSpreadElement(id(shapes))])),
          ])
        );
        if (withSlot)
          patch.push(
            hasOwner
              ? stmt(memberIfSet(priv('#view'), 'slot'))
              : assign(
                  priv('#unslot'),
                  call(elementsSupport(state, 'bindContentSlot'), [
                    f.createThis(),
                    id(root),
                    ...slotMarkers!.map((name) => id(name)),
                  ])
                )
          );
      } else {
        const text = names.take('text');
        build.push(
          variable(
            text,
            call(member(node, 'appendChild'), [
              call(member(document, 'createTextNode'), [f.createStringLiteral('')]),
            ])
          )
        );
        patch.push(assign(member(id(text), 'data'), child));
      }
    };

    const visitChildren = (list: readonly ts.Expression[]) => {
      const groups = new Map<string, string>();
      const runs: [ts.Expression, string[]][] = [];
      for (let i = 0; i < list.length; ) {
        const child = list[i]!;
        if (dynamicChildNodes.has(child)) {
          const vars: string[] = [];
          while (i < list.length && dynamicChildNodes.has(list[i]!)) {
            const entry = dynamicChildNodes.get(list[i++]!)!;
            let group = groups.get(entry.component.text);
            if (!group) {
              group = names.take('keyed');
              groups.set(entry.component.text, group);
              build.push(
                variable(
                  group,
                  f.createNewExpression(elementsSupport(state, 'KeyedChildren'), undefined, [
                    f.createArrowFunction(
                      undefined,
                      undefined,
                      [],
                      undefined,
                      undefined,
                      call(elementsSupport(state, 'createChild'), [
                        entry.component,
                        f.createStringLiteral(entry.component.text),
                      ])
                    ),
                  ])
                )
              );
            }
            const childVar = names.take('child');
            patch.push(
              variable(childVar, call(member(id(group), 'claim'), [entry.key])),
              ...writeChildProps(id(childVar), entry.props)
            );
            vars.push(childVar);
          }
          if (i < list.length) {
            const anchor = names.take('anchor');
            build.push(
              variable(
                anchor,
                call(member(node, 'appendChild'), [
                  call(member(document, 'createTextNode'), [f.createStringLiteral('')]),
                ])
              )
            );
            runs.push([id(anchor), vars]);
          } else {
            runs.push([f.createNull(), vars]);
          }
          continue;
        }
        visitChild(child, i, list);
        i++;
      }
      for (const group of groups.values()) {
        patch.push(stmt(call(member(id(group), 'settle'))));
      }
      for (const [anchor, vars] of runs) {
        patch.push(
          stmt(
            call(elementsSupport(state, 'placeChildren'), [
              node,
              anchor,
              f.createArrayLiteralExpression(vars.map((v) => id(v))),
            ])
          )
        );
      }
    };
    visitChildren(children);
  };

  const schedules = inputs.length > 0 || readers.length > 0;
  const hostRoot = priv('#hostRoot');
  const hostWrites = withStyleVariables(state.rootSurfaceAttributes ?? []);
  const writesHost = hostWrites.length > 0;
  const releaseHost = writesHost ? [stmt(call(member(hostRoot, 'release')))] : [];
  if (
    hostWrites.some(([key]) => key === 'data-pui-root-layout') ||
    elements.get(view)?.attributes.some(([key]) => key === 'data-pui-root-layout')
  )
    build.push(
      stmt(
        call(
          id(
            imports.add('@proto.ui/compiler/support/root-surface', 'installRootSurfaceLayoutRule')
          ),
          [document]
        )
      )
    );
  if (windowTracks.has(view)) createWindow(view, root);
  else if (rootView.hasTemplate) create(view, root);
  if (writesHost) {
    // Reversible writes only: explicit host resolution placed these attributes on
    // the component element. Inner carriers never populate this boundary record.
    const write = (methodName: string, args: readonly ts.Expression[] = []) =>
      stmt(call(member(hostRoot, methodName), args));
    for (const [key, value] of hostWrites)
      if (key === 'ref' || key === 'className') continue;
      else if (key === 'onClick') patch.push(write('onClick', [value]));
      else if (key === 'style') patch.push(write('styles', [value]));
      else if (key === 'hidden')
        // A visible part leaves the attribute to the caller, who may hide it too.
        patch.push(
          write('attribute', [
            f.createStringLiteral(key),
            f.createConditionalExpression(
              value,
              undefined,
              f.createStringLiteral(''),
              undefined,
              id('undefined')
            ),
          ])
        );
      else if (key === 'tabIndex' || key === 'role' || /^(aria|data-pui)-/.test(key))
        patch.push(write('attribute', [f.createStringLiteral(key.toLowerCase()), value]));
      else refuseWc(`the ${key} attribute on a root that is the element`);
    // Without a class rule, the root still needs its default display.
    const className = hostWrites.find(([key]) => key === 'className')?.[1];
    patch.unshift(write('classes', [className ?? f.createStringLiteral('')]));
  }
  // Caller nodes are content inputs, not implicit TemplateChildren. A template
  // without a slot parks them off-document using the same reversible projection
  // lifetime as a visible slot; no layout node or second surface is created.
  if (rootView.hasTemplate && !slotMarkers) {
    const parked = names.take('$unprojected');
    const start = names.take('contentStart');
    const end = names.take('contentEnd');
    build.push(
      variable(parked, call(member(document, 'createDocumentFragment'))),
      variable(start, call(member(document, 'createTextNode'), [f.createStringLiteral('')])),
      variable(end, call(member(document, 'createTextNode'), [f.createStringLiteral('')])),
      stmt(call(member(id(parked), 'append'), [id(start), id(end)]))
    );
    slotMarkers = [start, end];
  }
  const gate = state.rootSurfaceChildrenGate;
  if (gate) {
    if (rootView.hasTemplate) {
      patch.push(
        f.createIfStatement(
          gate,
          block([
            f.createIfStatement(
              f.createStrictInequality(member(id(root), 'parentNode'), f.createThis()),
              stmt(
                rootView.fragment
                  ? call(member(id(root), 'mount'), [f.createThis()])
                  : call(member(f.createThis(), 'append'), [id(root)])
              )
            ),
          ]),
          stmt(call(member(id(root), 'remove')))
        )
      );
    } else {
      // A host slot has no generated template node. Park only its light-DOM content,
      // retaining the carrier and returning the caller's nodes when the view retires.
      const parked = names.take('$parked');
      build.push(variable(parked, call(member(document, 'createDocumentFragment'))));
      patch.push(
        f.createIfStatement(
          gate,
          stmt(call(member(f.createThis(), 'append'), [id(parked)])),
          stmt(
            call(member(id(parked), 'append'), [
              f.createSpreadElement(member(f.createThis(), 'childNodes')),
            ])
          )
        )
      );
      retireExtras.push(stmt(call(member(f.createThis(), 'append'), [id(parked)])));
    }
  }
  const templateType = rootView.fragment
    ? typeRef(imports.add('@proto.ui/compiler/support/elements', 'TemplateRange'))
    : typeRef(elements.get(view)?.svg ? 'SVGElement' : 'HTMLElement');
  const rootType = rootView.kind === 'inner' ? templateType : typeRef('HTMLElement');
  patch.unshift(...renderSetup, ...geometryBeforePaint);
  if (syncAfterInputs || syncOnRender)
    patch.splice(renderSetup.length, 0, stmt(callIfSet(synchronizer)));
  patch.push(...geometryAfterLayout);
  if (schedules) state.invalidates = true;
  const draws = state.invalidates || patch.length > 0;
  const reconnectRender = !hasOwner && draws && readers.length > 0;
  return {
    build,
    patch,
    ownerChildren,
    slotMarkers,
    hostWrites,
    writesHost,
    releaseHost,
    rootType,
    templateType,
    hasGeometry,
    schedules,
    draws,
    reconnectRender,
  };
}
