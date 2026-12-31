/**
 * View tree, SVG geometry, child composition, and post-view validation lowering for prototypes.
 */
import ts from 'typescript';
import { nativeControlIssue } from '../capabilities.ts';
import { DIAGNOSTIC_CODES } from '../diagnostic-catalog.ts';
import type * as IR from '../ir.ts';
import { lookupDataType } from '../ir.ts';
import {
  paramsOf,
  rejectAnatomy,
  rejectSource,
  type CompBuilder,
  type ProducerHost,
} from './context.ts';
import { createViewLoweringContext } from './view/context.ts';
import { lowerRenderRoot } from './view/nodes.ts';

export function validateAnatomyClaims(
  host: ProducerHost,
  comp: CompBuilder,
  call: ts.CallExpression
): void {
  for (const cap of comp.capabilities) {
    if (cap.kind !== 'anatomy') continue;
    const capNode = comp.capNodes?.get(cap) ?? call;
    const famId = cap.meta?.family,
      roleName = cap.meta?.role;
    const fam = host.families.find((f) => f.id === famId);
    const roleSpec = fam?.roles.find((r) => r.name === roleName);
    if (!fam || !roleSpec)
      rejectAnatomy(
        DIAGNOSTIC_CODES.anatomyRole,
        capNode,
        'Anatomy usage requires a valid role claim.'
      );
    const missing = (what: string) =>
      rejectAnatomy(
        DIAGNOSTIC_CODES.anatomyContract,
        capNode,
        `Role ${roleSpec.name} requires exposed ${what}.`
      );
    for (const st of roleSpec.states) {
      const proj = comp.projections.find((p) => p.name === st.name);
      const beh = proj && comp.behaviors.find((b) => b.binding.id === proj.fn);
      const required = lookupDataType(host.types, st.type);
      if (required?.kind === 'dynamic' && beh && beh.binding.type !== st.type) {
        const actual = lookupDataType(host.types, beh.binding.type);
        rejectAnatomy(
          DIAGNOSTIC_CODES.anatomyContract,
          capNode,
          `Role ${roleSpec.name} state ${st.name} requires dynamic shape ${JSON.stringify(required.shape)}, received ${actual?.kind === 'dynamic' ? JSON.stringify(actual.shape) : beh.binding.type}.`
        );
      }
      if (!beh || beh.binding.type !== st.type) missing(`state ${st.name}: ${st.type}`);
    }
    for (const act of roleSpec.actions) {
      const expAct = comp.actions.find((a) => a.name === act.name);
      const beh = expAct && comp.behaviors.find((b) => b.binding.id === expAct.fn);
      if (
        !beh ||
        (act.result !== undefined && (beh.binding.type !== act.result || beh.phase !== 'action')) ||
        beh.params.length !== act.params.length ||
        beh.params.some((p, i) => p.type !== act.params[i])
      )
        missing(`action ${act.name}`);
    }
    if (roleSpec.focusSelf) {
      const foc = comp.capabilities.find((c) => c.kind === 'focus');
      if (foc?.meta?.command !== 'focusSelf') missing('method focusSelf');
    }
  }
}

export function lowerPrototypeView(
  host: ProducerHost,
  comp: CompBuilder,
  renderFn: ts.FunctionLikeDeclaration
): IR.RootView {
  const renderer = paramsOf(renderFn)[0]?.name;
  const renderSym = renderer && ts.isIdentifier(renderer) ? host.symOf(renderer) : undefined;
  const ctx = createViewLoweringContext(host, comp, renderFn, renderSym);
  const childExprs = ctx.childExprs;
  const { rootExpr, rootView } = lowerRenderRoot(ctx);
  if (comp.decorations) {
    const unbound = new Set(comp.decorations.values());
    if (rootView.kind === 'element' && rootView.tag !== 'native-control') {
      for (const child of rootView.children) {
        if (child.kind === 'element' && child.decoration && !unbound.delete(child.decoration))
          rejectSource(
            DIAGNOSTIC_CODES.ruleTarget,
            'rule',
            rootExpr,
            'Duplicate decoration binding.'
          );
      }
    }
    if (unbound.size)
      rejectSource(
        DIAGNOSTIC_CODES.ruleTarget,
        'rule',
        rootExpr,
        'Bind each decoration once as a fixed child of the root.'
      );
  }
  const controlIssue = nativeControlIssue(comp.capabilities, rootView);
  if (controlIssue)
    rejectSource(DIAGNOSTIC_CODES.nativeRoot, 'native-control', rootExpr, controlIssue);
  if (comp.capabilities.some((c) => c.kind === 'trigger')) {
    let directTriggers = 0;
    const walkView = (n: IR.ViewNode) => {
      if (n.kind === 'child') {
        const target = host.components.find((c) => c.id === n.component);
        if (target?.capabilities.some((c) => c.kind === 'trigger') && ++directTriggers > 1) {
          rejectSource(
            DIAGNOSTIC_CODES.triggerBranch,
            'trigger-branch',
            childExprs.get(n) ?? rootExpr!,
            'Trigger cannot directly contain multiple trigger children.'
          );
        }
      } else if (n.kind === 'element') {
        n.children.forEach(walkView);
      }
    };
    walkView(rootView);
  }
  return rootView;
}
