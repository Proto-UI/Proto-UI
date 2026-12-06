import ts from 'typescript';
import { isLayerBinding, type PresentationKind } from '../presentation-ir.ts';
import {
  arrow,
  atSource,
  block,
  call,
  constDecl,
  f,
  id,
  member,
  object,
  param,
  property,
  str,
} from './ast.ts';
import { invoke, type Environment } from './behavior.ts';
import type { TsProgram } from './program.ts';
import { localTrait, type TraitAccess } from './traits.ts';

export const binding = (p: TsProgram, kind: PresentationKind) =>
  p.ir.presentation?.find((b) => b.kind === kind);
const statement = (expr: ts.Expression) => f.createExpressionStatement(expr);
export function viewValues(p: TsProgram, env: Environment) {
  const g = binding(p, 'geometry');
  const ordered = g
    ? ['revision', 'request'].flatMap((n) => g.inputs.filter((i) => i.name === n))
    : p.ir.presentation!.flatMap((b) => b.inputs);
  return ordered.map((i) => invoke(p.functions.get(i.fn)!, [], env));
}
export function publishView(
  p: TsProgram,
  values: ts.Expression[],
  access: TraitAccess = localTrait
) {
  return call(
    member(access('geometry'), binding(p, 'geometry') ? 'publish' : 'publishInputs'),
    ...values
  );
}
export function renderRevision(p: TsProgram, env: Environment, access: TraitAccess = localTrait) {
  const values = viewValues(p, env);
  return binding(p, 'geometry')
    ? values[0]!
    : call(member(access('geometry'), 'revisionFor'), ...values);
}
export function projection(p: TsProgram, kind: PresentationKind, name: string, env: Environment) {
  const input = binding(p, kind)?.inputs.find((i) => i.name === name);
  return input && invoke(p.functions.get(input.fn)!, [], env);
}
export function attachPresentation(
  p: TsProgram,
  root: ts.Expression,
  signal: ts.Expression,
  env: Environment,
  inputs: ts.Expression,
  dispatch: (fn: string, args: ts.Expression[]) => ts.Expression,
  access: TraitAccess,
  refresh: ts.Expression
) {
  if (!p.ir.presentation) return [];
  const geometry = access('geometry');
  const snapshot = p.ir.props.length || p.contexts.size ? [constDecl('$inputs', inputs)] : [];
  const read = (value: ts.Expression) =>
    arrow([], block([...snapshot, f.createReturnStatement(value)]));
  const report = (kind: PresentationKind) => {
    const fn = binding(p, kind)?.callback;
    return fn
      ? arrow([param('$facts')], call(p.use('observeNativeAction'), dispatch(fn, [id('$facts')])))
      : id('undefined');
  };
  const steps = [
    statement(call(member(geometry, 'attach'), root, signal, report('geometry'))),
    ...snapshot,
    statement(publishView(p, viewValues(p, env), access)),
  ];
  for (const op of p.ir.presentation) {
    if (op.kind === 'geometry') continue;
    if (isLayerBinding(op.kind)) {
      if (op.kind !== 'overlay') continue;
      const options = (kind: PresentationKind) => {
        const declaration = binding(p, kind)!;
        return [
          ...declaration.inputs.map((i) =>
            property(i.name, invoke(p.functions.get(i.fn)!, [], env))
          ),
          ...Object.entries(declaration.policies ?? {}).map(([k, v]) => property(k, str(v))),
        ];
      };
      const props = options('overlay');
      props.push(property('shown', keepsChildren(p, env, access)));
      for (const [kind, field] of [
        ['positioning', 'position'],
        ['focusScope', 'scope'],
        ['boundary', 'boundary'],
      ] as const) {
        if (binding(p, kind)) props.push(property(field, object(options(kind))));
      }
      const regions = [];
      if (op.regions) {
        const participant = access(p.unit.families.get(op.regions.family)!.slot);
        for (const key of ['trigger', 'anchor'] as const) {
          const role = op.regions[key];
          if (role) {
            const surfaces = f.createCallChain(
              f.createPropertyAccessChain(
                member(participant, 'domain'),
                f.createToken(ts.SyntaxKind.QuestionDotToken),
                'surfacesOf'
              ),
              undefined,
              undefined,
              [str(role)]
            );
            regions.push(
              property(
                key,
                arrow(
                  [],
                  f.createBinaryExpression(
                    surfaces,
                    ts.SyntaxKind.QuestionQuestionToken,
                    f.createArrayLiteralExpression()
                  )
                )
              )
            );
          }
        }
      }
      const host = p.unit.host.target;
      const owner =
        host === 'web-components'
          ? f.createThis()
          : host === 'vue2'
            ? member(f.createThis(), '$el')
            : member(access('overlay'), 'owner');
      if (host === 'web-components')
        steps.push(statement(call(p.use('bridgePortal'), root, owner, signal)));
      steps.push(
        atSource(
          statement(
            call(
              member(access('overlay'), 'attach'),
              geometry,
              root,
              f.createAsExpression(owner, f.createTypeReferenceNode('HTMLElement')),
              signal,
              read(object(props)),
              object(regions),
              report('boundary'),
              report('positioning')
            )
          ),
          op.source
        )
      );
      continue;
    }
    const props = op.inputs.map((i) => property(i.name, invoke(p.functions.get(i.fn)!, [], env)));
    const mode = str(op.mode ?? '');
    const args = [geometry, root, signal, mode, read(object(props)), report(op.kind)];
    let operation: ts.Expression | undefined;
    switch (op.kind) {
      case 'axis':
        operation = call(p.use('bindAxis'), ...args);
        break;
      case 'scroll':
        operation = call(
          p.use('bindScroll'),
          ...args,
          ...(binding(p, 'window') ? [f.createTrue()] : [])
        );
        break;
      case 'window': {
        const anchor = projection(p, 'scroll', 'preserveAnchor', env);
        if (anchor) props.push(property('preserveAnchor', anchor));
        operation = call(
          member(access('window'), 'attach'),
          geometry,
          root,
          signal,
          str(binding(p, 'scroll')!.mode!),
          read(object(props)),
          refresh,
          report('window')
        );
        break;
      }
      case 'presence':
        operation = call(
          member(access('presence'), 'attach'),
          geometry,
          signal,
          mode,
          read(object(props)),
          refresh,
          report('presence')
        );
        break;
    }
    if (operation) steps.push(atSource(statement(operation), op.source));
  }
  return steps;
}

export function commitView(
  p: TsProgram,
  revision: ts.Expression,
  request: ts.Expression,
  renderer: ts.Expression,
  access: TraitAccess = localTrait
) {
  const steps = [
    ...(binding(p, 'overlay') ? [statement(call(member(access('overlay'), 'project')))] : []),
    statement(call(member(access('geometry'), 'commit'), revision)),
  ];
  if (binding(p, 'window'))
    steps.push(
      statement(
        call(
          member(access('window'), 'commitDOM'),
          request,
          f.createLogicalNot(f.createLogicalNot(renderer))
        )
      )
    );
  return steps;
}
export function keepsChildren(p: TsProgram, env: Environment, access: TraitAccess = localTrait) {
  const open = projection(p, 'overlay', 'open', env);
  if (!binding(p, 'presence')) return open!;
  const present = call(
    member(access('presence'), 'keepsContent'),
    projection(p, 'presence', 'present', env)!
  );
  return open ? f.createLogicalOr(open, present) : present;
}
export function rendererFor(host: string) {
  if (host === 'react') return member(id('$props'), 'renderItem');
  if (host === 'vue3') return member(id('$slots'), 'item');
  return member(member(f.createThis(), '$scopedSlots'), 'item');
}
/** 生成宿主自己的键控 VNode。行内容由调用方在当前渲染中提供。 */
export function presentedChildren(
  p: TsProgram,
  env: Environment,
  children: ts.Expression[],
  access: TraitAccess = localTrait
) {
  const host = p.unit.host.target;
  if (binding(p, 'window')) {
    const h = host === 'vue2' ? id('h') : p.use(host === 'react' ? 'createElement' : 'h');
    const w = access('window'),
      req = id('$windowRequest'),
      k = id('$key');
    const attr = property('data-window-key', k);
    const data = object([
      property('key', host === 'vue2' ? f.createAdd(str(':'), k) : k),
      host === 'vue2' ? property('attrs', object([attr])) : attr,
      property(
        'style',
        call(member(w, 'rowStyle'), f.createAdd(member(req, 'start'), id('$index')))
      ),
    ]);
    const renderer = rendererFor(host);
    const content = f.createCallChain(
      renderer,
      f.createToken(ts.SyntaxKind.QuestionDotToken),
      undefined,
      [host === 'react' ? k : object([property('key', k)])]
    );
    const row = call(h, str('div'), data, content);
    const rows = f.createConditionalExpression(
      req,
      undefined,
      call(member(member(req, 'keys'), 'map'), arrow([param('$key'), param('$index')], row)),
      undefined,
      f.createArrayLiteralExpression()
    );
    children = [call(h, str('div'), object([property('style', member(w, 'trackStyle'))]), rows)];
  }
  const arr = f.createArrayLiteralExpression(children);
  return binding(p, 'presence') || binding(p, 'overlay')
    ? f.createConditionalExpression(
        keepsChildren(p, env, access),
        undefined,
        arr,
        undefined,
        f.createArrayLiteralExpression()
      )
    : arr;
}
