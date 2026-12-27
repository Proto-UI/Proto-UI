/** View tree lowering, context/anatomy wrapping, render setup, and final component module assembly. */
import ts from 'typescript';
import { trivialPureValue, type ViewNode } from '../../ir.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  property,
  textType,
  withOrigin,
} from '../typescript-ast.ts';
import { tsBlock as block, tsParam as param, tsVariable as variable } from '../typescript-flow.ts';
import {
  lowerRootA11yAttributes,
  lowerStyleRuleClassName,
  lowerStyleVariables,
} from './a11y-and-style.ts';
import { invokeBehavior, readBehavior } from './expressions.ts';
import {
  arrow,
  capInputFn,
  exprStmt,
  functionArrow,
  staticChildKey,
  type Environment,
  type LowerBodyContext,
  type RenderInputs,
} from './types.ts';

/** Declares the first input record for its readers, and returns the one of each render. */
function declareInputRecords(ctx: LowerBodyContext): RenderInputs | undefined {
  const { ir, info, publicOwner, admitReader, joined, fixed, initial, initialRead } = ctx;
  if (!publicOwner) return undefined;
  const reads = (environment: Environment) =>
    ir.props.some((input) => ctx.resolved.has(environment.get(input.id)!));
  if (admitReader) {
    const read = call(admitReader);
    return reads(ctx.rendered) ? { name: ctx.renderInputs, read } : { read };
  }
  if (!initialRead) return undefined;
  // A read reports a rejected input and lets a reactive host track the inputs. It does nothing
  // when no input can be rejected and no behavior reads one.
  const readsMatter =
    fixed.length > 0 ||
    ir.props.some((input) => input.empty !== 'fallback') ||
    [...info.behaviors.values()].some((facts) => facts.readsInputs);
  if (joined || reads(ctx.live))
    ctx.body.splice(initialRead.at, 0, variable(initial, initialRead.read));
  else if (readsMatter) ctx.body.splice(initialRead.at, 0, exprStmt(initialRead.read));
  // A material revision also reads the source pair from the accepted input record.
  const named =
    !!ctx.material || (fixed.length > 0 && ir.projections.length > 0) || reads(ctx.rendered);
  if (!named && !readsMatter) return undefined;
  const read = call(member(publicOwner.expression, 'read'));
  return named ? { name: ctx.renderInputs, read } : { read };
}

export function lowerViewTree(ctx: LowerBodyContext): ts.Expression {
  const {
    ir,
    unit,
    info,
    host,
    click,
    names,
    componentNames,
    childBodies,
    publicOwner,
    focus,
    windowCap,
    windowName,
    windowRenderRequestName,
    windowRenderItem,
    typeOf,
    actions,
    functions,
    current,
    live,
    rendered,
    lifecycle,
    accepted,
    triggerRoute,
    hasTriggerChild,
    publicAppearance,
    presenceGate,
    nativeCap,
    nativeControlTag,
    nativeInputType,
    overlayOpen,
  } = ctx;

  // Explicit Root Surface contracts own root attributes outside TemplateChildren. Legacy callers
  // retain the old root-node behavior only while they have no contract metadata.
  const explicitWebHost =
    unit.target === 'web-components' && info.resolvedRootSurface?.resolution.kind === 'host';
  const rootSurfaceOwner = info.resolvedRootSurface === undefined;
  const isRootOwner = (node: ViewNode): boolean => node === ir.view && rootSurfaceOwner;

  const rootSurfaceAttributes = (): [string, ts.Expression][] => {
    const attributes: [string, ts.Expression][] = [];
    if (lifecycle?.bind) {
      const epoch = id(lifecycle.bind.name);
      attributes.push([
        'ref',
        lifecycle.bind.cleanup ? (host.reattachableRoot?.(epoch) ?? epoch) : epoch,
      ]);
    }
    const rules = ir.capabilities.filter((cap) => cap.kind === 'style-rule');
    const authored = rules.length ? lowerStyleRuleClassName(ctx, undefined, rules) : undefined;
    const className = ctx.materialClassName ? ctx.materialClassName(authored) : authored;
    if (host.rootClassName) attributes.push(['className', host.rootClassName(className)]);
    else if (className) attributes.push(['className', className]);
    if (publicAppearance)
      attributes.push([
        'style',
        f.createCallChain(
          publicAppearance,
          f.createToken(ts.SyntaxKind.QuestionDotToken),
          undefined,
          [
            call(member(id('Object'), 'freeze'), [
              f.createObjectLiteralExpression(
                ir.projections.map((item) =>
                  property(item.name, invokeBehavior(ctx, item.fn, [], rendered))
                ),
                true
              ),
            ]),
          ]
        ),
      ]);
    attributes.push(...lowerStyleVariables(ctx));
    if (nativeInputType) attributes.push(['type', f.createStringLiteral(nativeInputType)]);
    else if (
      info.resolvedRootSurface?.resolution.kind === 'declared' &&
      info.resolvedRootSurface.resolution.tag === 'button'
    )
      attributes.push(['type', f.createStringLiteral('button')]);
    if (nativeControlTag === 'textarea' && host.textareaDefaultValue && nativeCap) {
      const initialValue = nativeCap.inputs.find((input) => input.name === 'defaultValue');
      if (initialValue)
        attributes.push(['defaultValue', readBehavior(ctx, initialValue.fn, rendered)]);
    }
    const resolvedTag =
      info.resolvedRootSurface?.resolution.kind === 'declared'
        ? info.resolvedRootSurface.resolution.tag
        : undefined;
    if (focus && !hasTriggerChild && (resolvedTag !== 'button' || capInputFn(focus, 'disabled'))) {
      const disabled = capInputFn(focus, 'disabled');
      attributes.push([
        'tabIndex',
        disabled
          ? f.createConditionalExpression(
              readBehavior(ctx, disabled),
              undefined,
              f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, f.createNumericLiteral(1)),
              undefined,
              f.createNumericLiteral(0)
            )
          : f.createNumericLiteral(0),
      ]);
    }
    if (!hasTriggerChild) attributes.push(...lowerRootA11yAttributes(ctx));
    if (click?.fn) {
      const steps: ts.Statement[] = [];
      if (host.inactive) steps.push(f.createIfStatement(host.inactive, f.createReturnStatement()));
      if (publicOwner)
        steps.push(
          f.createIfStatement(
            f.createPrefixUnaryExpression(
              ts.SyntaxKind.ExclamationToken,
              call(member(publicOwner.expression, 'active'))
            ),
            f.createReturnStatement()
          )
        );
      const dispatch = invokeBehavior(ctx, click.fn, [], live);
      steps.push(
        exprStmt(publicOwner ? call(actions('observeNativeAction'), [dispatch]) : dispatch)
      );
      attributes.push(['onClick', arrow(block(steps))]);
    }
    return attributes;
  };

  const addRootLayout = (attributes: [string, ts.Expression][], layout: string): void => {
    attributes.push(['data-pui-root-layout', f.createStringLiteral(layout)]);
    // WC installs the baseline in its element lifecycle, not through JSX refs.
    if (!host.rootSurfaceHost) {
      const ref = attributes.findIndex(([key]) => key === 'ref');
      const bindLayout = id(
        ctx.imports.add('@proto.ui/module-feedback/web/host-display', 'rootSurfaceLayoutRef')
      );
      const value = call(bindLayout, ref < 0 ? [] : [attributes[ref]![1]]);
      if (ref < 0) attributes.push(['ref', value]);
      else attributes[ref] = ['ref', value];
    }
  };

  const rootContent = (children: ts.Expression[]): ts.Expression[] => {
    if (windowCap && windowName && windowRenderRequestName && windowRenderItem) {
      if (host.windowTrack) {
        children = [host.windowTrack(id(windowName), windowRenderItem)];
      } else {
        const k = names.scope().take('$k');
        const i = names.scope().take('$i');
        const request = id(windowRenderRequestName);
        const itemView = host.windowItem
          ? host.windowItem(windowRenderItem, id(k))
          : f.createCallChain(
              windowRenderItem,
              f.createToken(ts.SyntaxKind.QuestionDotToken),
              undefined,
              [id(k)]
            );
        const row = host.element(
          'div',
          false,
          [
            ['key', id(k)],
            ['data-window-key', id(k)],
            [
              'style',
              call(member(id(windowName), 'rowStyle'), [
                f.createBinaryExpression(member(request, 'start'), ts.SyntaxKind.PlusToken, id(i)),
              ]),
            ],
          ],
          [host.flattenSlots ? f.createSpreadElement(itemView) : itemView]
        );
        const trackChildren = f.createConditionalExpression(
          request,
          undefined,
          call(member(member(request, 'keys'), 'map'), [functionArrow([param(k), param(i)], row)]),
          undefined,
          f.createArrayLiteralExpression([])
        );
        const track = host.element(
          'div',
          false,
          [['style', member(id(windowName), 'trackStyle')]],
          [host.flattenSlots ? f.createSpreadElement(trackChildren) : trackChildren]
        );
        children = [track];
      }
    }
    return children;
  };

  const view = (node: ViewNode): ts.Expression =>
    withOrigin(
      lowerViewNode(node),
      node.source,
      node.kind === 'element' || node.kind === 'svg' ? node.tag : node.kind
    );

  const lowerViewNode = (node: ViewNode): ts.Expression => {
    if (node.kind === 'text') return readBehavior(ctx, node.value);
    if (node.kind === 'fragment')
      return f.createArrayLiteralExpression(renderChildren(node.children));
    if (node.kind === 'slot') {
      if (isRootOwner(node)) {
        const slotAttrs: [string, ts.Expression][] = [];
        const rules = ir.capabilities.filter((cap) => cap.kind === 'style-rule');
        if (rules.length) {
          slotAttrs.push(['className', lowerStyleRuleClassName(ctx, undefined, rules)]);
        }
        if (!hasTriggerChild) {
          slotAttrs.push(...lowerRootA11yAttributes(ctx));
        }
        slotAttrs.push(...lowerStyleVariables(ctx));
        if (slotAttrs.length) return host.slot(slotAttrs);
      }
      return host.slot();
    }
    if (node.kind === 'child') {
      const name = componentNames.get(node.component);
      const key = staticChildKey(trivialPureValue(functions.get(node.key)));
      if (!name) throw new TypeError('Expected an admitted native keyed child.');
      const childBody = childBodies.get(node.component);
      if (!childBody) throw new TypeError('Expected an admitted native keyed child.');
      const props = node.props.map((prop): [string, ts.Expression] => {
        const input = childBody.props.find((candidate) => candidate.name === prop.name);
        if (!input) throw new TypeError(`Expected an admitted child prop ${prop.name}.`);
        const value = readBehavior(ctx, prop.fn);
        return [
          prop.name,
          input.options?.length
            ? f.createAsExpression(
                f.createParenthesizedExpression(value),
                f.createUnionTypeNode(input.options.map(textType))
              )
            : value,
        ];
      });
      if (unit.bodies.get(node.component)?.rendersWindow) {
        if (!windowRenderItem) throw new TypeError('Expected an admitted window renderer prop.');
        props.push(['renderItem', windowRenderItem]);
      }
      if (
        hasTriggerChild &&
        triggerRoute &&
        childBody.capabilities.some((cap) => cap.kind === 'trigger')
      )
        props.push(['puiTriggerParent', triggerRoute]);
      if (key !== undefined && host.keyedChild) return host.keyedChild(id(name), key, props);
      if (!node.props.length && host.keyedChild)
        return host.keyedChild(id(name), key ?? readBehavior(ctx, node.key));
      if (!host.child) throw new TypeError('Expected an admitted native keyed child.');
      return host.child(id(name), readBehavior(ctx, node.key), props);
    }
    if (node.kind === 'geometry-choice') {
      const selector = names.take('geometry');
      const cases: ts.CaseOrDefaultClause[] = node.cases.map((arm) =>
        f.createCaseClause(f.createStringLiteral(arm.key), [
          f.createReturnStatement(f.createArrayLiteralExpression(arm.children.map(view))),
        ])
      );
      cases.push(
        f.createDefaultClause([f.createReturnStatement(f.createArrayLiteralExpression())])
      );
      return call(
        f.createArrowFunction(
          undefined,
          undefined,
          [param(selector, typeOf('text'))],
          undefined,
          undefined,
          block([f.createSwitchStatement(id(selector), f.createCaseBlock(cases))])
        ),
        [readBehavior(ctx, node.selector)]
      );
    }
    if (node.kind === 'view-choice') {
      const condition = readBehavior(ctx, node.selector);
      if (host.viewChoice)
        return host.viewChoice(
          condition,
          renderChildren(node.whenTrue),
          renderChildren(node.whenFalse)
        );
      return f.createConditionalExpression(
        condition,
        undefined,
        f.createArrayLiteralExpression(renderChildren(node.whenTrue)),
        undefined,
        f.createArrayLiteralExpression(renderChildren(node.whenFalse))
      );
    }
    if (node.kind === 'empty') return f.createNull();
    const attributes: [string, ts.Expression][] = [];
    if (isRootOwner(node) && lifecycle?.bind) {
      const epoch = id(lifecycle.bind.name);
      attributes.push([
        'ref',
        lifecycle.bind.cleanup ? (host.reattachableRoot?.(epoch) ?? epoch) : epoch,
      ]);
    }
    if (node.kind === 'svg') {
      attributes.push(
        ...node.attributes.map((attr): [string, ts.Expression] => [
          attr.name,
          readBehavior(ctx, attr.fn),
        ])
      );
    } else {
      if (node.tag === 'button') attributes.push(['type', f.createStringLiteral('button')]);
      if (isRootOwner(node) && nativeInputType)
        attributes.push(['type', f.createStringLiteral(nativeInputType)]);
      if (
        isRootOwner(node) &&
        nativeControlTag === 'textarea' &&
        host.textareaDefaultValue &&
        nativeCap
      ) {
        const defaultValueInput = nativeCap.inputs.find((input) => input.name === 'defaultValue');
        if (defaultValueInput)
          attributes.push(['defaultValue', readBehavior(ctx, defaultValueInput.fn, rendered)]);
      }
    }
    // Rules contribute to the root in authored order; a withdrawn rule restores earlier tokens.
    const rules = isRootOwner(node)
      ? ir.capabilities.filter((cap) => cap.kind === 'style-rule')
      : [];
    const style = node.kind === 'svg' ? undefined : node.style;
    const authored = style || rules.length ? lowerStyleRuleClassName(ctx, style, rules) : undefined;
    const className =
      isRootOwner(node) && ctx.materialClassName ? ctx.materialClassName(authored) : authored;
    if (isRootOwner(node) && host.rootClassName)
      attributes.push(['className', host.rootClassName(className)]);
    else if (className) attributes.push(['className', className]);
    if (node.kind === 'svg') {
      if (isRootOwner(node)) attributes.push(...lowerStyleVariables(ctx));
    } else {
      if (isRootOwner(node) && publicAppearance)
        attributes.push([
          'style',
          f.createCallChain(
            publicAppearance,
            f.createToken(ts.SyntaxKind.QuestionDotToken),
            undefined,
            [
              call(member(id('Object'), 'freeze'), [
                f.createObjectLiteralExpression(
                  ir.projections.map((item) =>
                    property(item.name, invokeBehavior(ctx, item.fn, [], rendered))
                  ),
                  true
                ),
              ]),
            ]
          ),
        ]);
      if (isRootOwner(node)) attributes.push(...lowerStyleVariables(ctx));
      if (node.disabled) attributes.push(['disabled', readBehavior(ctx, node.disabled)]);
      if (node.tabIndex) attributes.push(['tabIndex', readBehavior(ctx, node.tabIndex)]);
      else if (isRootOwner(node) && focus && node.tag !== 'button' && !hasTriggerChild) {
        const focusDisabled = capInputFn(focus, 'disabled');
        const disabled = [node.disabled, focusDisabled]
          .filter((fn): fn is string => fn !== undefined)
          .map((fn) => readBehavior(ctx, fn))
          .filter((expr) => expr.kind !== ts.SyntaxKind.FalseKeyword);
        attributes.push([
          'tabIndex',
          disabled.some((expr) => expr.kind === ts.SyntaxKind.TrueKeyword)
            ? f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, f.createNumericLiteral(1))
            : disabled.length
              ? f.createConditionalExpression(
                  disabled.reduce((left, right) => f.createLogicalOr(left, right)),
                  undefined,
                  f.createPrefixUnaryExpression(
                    ts.SyntaxKind.MinusToken,
                    f.createNumericLiteral(1)
                  ),
                  undefined,
                  f.createNumericLiteral(0)
                )
              : f.createNumericLiteral(0),
        ]);
      } else if (
        isRootOwner(node) &&
        focus &&
        node.tag === 'button' &&
        !hasTriggerChild &&
        capInputFn(focus, 'disabled')
      )
        attributes.push([
          'tabIndex',
          f.createConditionalExpression(
            readBehavior(ctx, capInputFn(focus, 'disabled')!),
            undefined,
            f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, f.createNumericLiteral(1)),
            undefined,
            f.createNumericLiteral(0)
          ),
        ]);
      if (isRootOwner(node) && !hasTriggerChild) attributes.push(...lowerRootA11yAttributes(ctx));
      const action = node.activate ?? (isRootOwner(node) ? click?.fn : undefined);
      if (action) {
        const steps: ts.Statement[] = [];
        if (host.inactive)
          steps.push(f.createIfStatement(host.inactive, f.createReturnStatement()));
        if (publicOwner)
          steps.push(
            f.createIfStatement(
              f.createPrefixUnaryExpression(
                ts.SyntaxKind.ExclamationToken,
                call(member(publicOwner.expression, 'active'))
              ),
              f.createReturnStatement()
            )
          );
        if (node.disabled) {
          if (publicOwner && info.behaviors.get(node.disabled)!.readsInputs)
            steps.push(variable(current, call(member(publicOwner.expression, 'read'))));
          steps.push(
            f.createIfStatement(
              readBehavior(ctx, node.disabled, accepted),
              f.createReturnStatement()
            )
          );
        }
        const dispatch = invokeBehavior(ctx, action, [], live);
        steps.push(
          withOrigin(
            exprStmt(publicOwner ? call(actions('observeNativeAction'), [dispatch]) : dispatch),
            node.source,
            functions.get(action)?.binding.name
          )
        );
        attributes.push(['onClick', arrow(block(steps))]);
      }
    }
    const children = isRootOwner(node)
      ? rootContent(renderChildren(node.children))
      : renderChildren(node.children);
    if (isRootOwner(node) && info.hostRoot) return host.slot(attributes);
    return host.element(
      isRootOwner(node) && nativeControlTag ? nativeControlTag : node.tag,
      node.kind === 'svg',
      attributes,
      isRootOwner(node) && presenceGate && children.length
        ? [
            f.createSpreadElement(
              f.createParenthesizedExpression(
                f.createConditionalExpression(
                  presenceGate,
                  undefined,
                  f.createArrayLiteralExpression(children),
                  undefined,
                  f.createArrayLiteralExpression([])
                )
              )
            ),
          ]
        : isRootOwner(node) && overlayOpen && children.length
          ? [
              f.createSpreadElement(
                f.createParenthesizedExpression(
                  f.createConditionalExpression(
                    overlayOpen(),
                    undefined,
                    f.createArrayLiteralExpression(children),
                    undefined,
                    f.createArrayLiteralExpression([])
                  )
                )
              ),
            ]
          : children
    );
  };

  function renderChildren(nodes: readonly ViewNode[]): ts.Expression[] {
    return nodes.map((child) =>
      child.kind === 'fragment' ||
      child.kind === 'geometry-choice' ||
      child.kind === 'view-choice' ||
      (child.kind === 'slot' && host.flattenSlots)
        ? f.createSpreadElement(view(child))
        : view(child)
    );
  }

  const templateChildren = view(ir.view);
  const resolved = info.resolvedRootSurface;
  if (resolved === undefined) return templateChildren;
  if (explicitWebHost) {
    const attributes = rootSurfaceAttributes();
    addRootLayout(attributes, resolved.layout);
    host.rootSurfaceHost!(attributes, presenceGate ?? overlayOpen?.());
    return ir.view.kind === 'empty' ? host.slot() : rootContent([templateChildren])[0]!;
  }
  const carrierTag =
    nativeControlTag ?? (resolved.resolution.kind === 'declared' ? resolved.resolution.tag : 'div');
  const attributes = rootSurfaceAttributes();
  addRootLayout(attributes, resolved.layout);
  if (resolved.splitSurface) attributes.push(['part', f.createStringLiteral('surface')]);
  const content = rootContent(
    ir.view.kind === 'empty'
      ? []
      : ir.view.kind === 'fragment'
        ? renderChildren(ir.view.children)
        : [templateChildren]
  );
  const children = presenceGate
    ? [
        f.createSpreadElement(
          f.createParenthesizedExpression(
            f.createConditionalExpression(
              presenceGate,
              undefined,
              f.createArrayLiteralExpression(content),
              undefined,
              f.createArrayLiteralExpression([])
            )
          )
        ),
      ]
    : overlayOpen
      ? [
          f.createSpreadElement(
            f.createParenthesizedExpression(
              f.createConditionalExpression(
                overlayOpen(),
                undefined,
                f.createArrayLiteralExpression(content),
                undefined,
                f.createArrayLiteralExpression([])
              )
            )
          ),
        ]
      : content;
  return host.element(carrierTag, false, attributes, children);
}

export function assembleComponentModule(
  ctx: LowerBodyContext,
  rootView: ts.Expression
): readonly ts.Statement[] {
  const {
    ir,
    unit,
    info,
    publicName,
    localName,
    host,
    contextKeys,
    trustedHostTypes,
    publicOwner,
    captureInRender,
    windowCap,
    windowName,
    windowRequestName,
    windowRenderRequestName,
    fixed,
    providerReads,
    inputs,
    materialRules,
    current,
    rendered,
    claims,
    declarations,
    body,
    renderPreamble,
    lifecycle,
    accepted,
    publicHandle,
    publicAppearance,
    overlayWrap,
  } = ctx;

  let wrappedView = rootView;
  if (overlayWrap) wrappedView = overlayWrap(wrappedView);
  for (const [index, provide] of [...ir.provides.entries()].toReversed()) {
    const key = contextKeys.get(provide.key)!,
      reads = providerReads[index]!,
      currentValue = readBehavior(ctx, provide.fn, accepted),
      reader =
        publicOwner && info.behaviors.get(provide.fn)!.readsInputs
          ? arrow(
              block([
                variable(
                  current,
                  host.contextInputs?.() ?? call(member(publicOwner.expression, 'read'))
                ),
                f.createReturnStatement(currentValue),
              ])
            )
          : arrow(currentValue);
    const provider = host.contextProvide(key, readBehavior(ctx, provide.fn), reader, {
      index,
      inputs: ir.props.flatMap((input) => (reads.has(input.id) ? [input.name] : [])),
      contexts: ir.consumes.flatMap((item, at) => (reads.has(item.binding.id) ? [at] : [])),
    });
    body.push(...provider.setup);
    wrappedView = provider.wrap(wrappedView);
  }
  if (host.anatomy) {
    for (const claim of claims) {
      if (claim.role === 'root') {
        wrappedView = host.anatomy.provide(
          claim.family.channel,
          member(id(claim.partName), 'domain'),
          wrappedView
        );
      }
    }
  }
  // The material revision already reads its sources and every guard in the render,
  // including on a root with no authored class. Only follow the remaining inputs.
  const followedReads: ts.Statement[] = [];
  if (host.reactiveInputSync) {
    const captured =
      materialRules.length && info.undrawnInputs.length
        ? new Set(materialRules.map((rule) => capInputFn(rule, 'when')!))
        : undefined;
    for (const fn of info.undrawnInputs) {
      if (captured?.has(fn)) continue;
      followedReads.push(exprStmt(f.createVoidExpression(readBehavior(ctx, fn, rendered))));
    }
  }
  const renderSetup = [
    ...(captureInRender ? inputs : []),
    ...followedReads,
    ...(windowCap &&
    windowName &&
    windowRequestName &&
    windowRenderRequestName &&
    host.dynamicGeometryRevision
      ? [
          host.windowTrack
            ? exprStmt(f.createAssignment(id(windowRequestName), member(id(windowName), 'request')))
            : variable(
                windowRenderRequestName,
                f.createAssignment(id(windowRequestName), member(id(windowName), 'request'))
              ),
        ]
      : []),
    ...(ir.view.kind === 'slot' && publicAppearance && !fixed.length && !trustedHostTypes
      ? [exprStmt(publicAppearance)]
      : []),
    ...(host.render ? renderPreamble : []),
  ];
  if (!host.render && renderPreamble.length) body.push(...renderPreamble);
  if (windowCap && windowName && windowRequestName)
    body.push(
      variable(
        windowRequestName,
        member(id(windowName), 'request'),
        undefined,
        host.dynamicGeometryRevision === true
      )
    );
  const renderRecord = declareInputRecords(ctx);
  const result = host.render
    ? host.render(renderSetup, wrappedView, renderRecord)
    : renderSetup.length
      ? call(arrow(block([...renderSetup, f.createReturnStatement(wrappedView)])))
      : wrappedView;
  const components = host.module(
    body,
    result,
    info.resolvedRootSurface === undefined
      ? ir.view.kind === 'slot' || info.hostRoot
      : info.resolvedRootSurface.resolution.kind === 'host' && unit.target === 'web-components',
    publicHandle,
    lifecycle,
    info.localOnly
  );
  if (components.length > 0) withOrigin(components[0]!, ir.source, publicName);
  const exports = f.createExportDeclaration(
    undefined,
    false,
    f.createNamedExports([
      f.createExportSpecifier(
        false,
        localName === publicName ? undefined : id(localName),
        id(publicName)
      ),
    ])
  );
  return [...declarations, ...components, exports];
}
