import { componentBodies, type ComponentIR } from '../ir.ts';
import { emitReactModule, supportsEarlierReact, type ReactEmitOptions } from '../emit/react.ts';

import { analyzeComponent } from '../middle.ts';
import { checkTaskExterns, moduleExports } from '../emit/typescript-extern.ts';
import { lowerLocalModule, missesOnlyExternTargets } from '../emit/typescript-local.ts';
import { printFile } from '../emit/typescript-ast.ts';
import { validateReactProps } from './host-props.ts';
import { reactLocalBinding } from '../hosts/react.ts';
import { checkChildParentTopology } from '../emit/ts-common.ts';
export { supportsEarlierReact };

export type { ReactExternBindings } from './extern-bindings.ts';
export type EmitReactOptions = ReactEmitOptions;

/** Emit a typed React module directly from Structured HIR v6. */
export function emitReact(authored: ComponentIR, options: EmitReactOptions = {}): string {
  const earlier = supportsEarlierReact(options.minimumReact);
  checkChildParentTopology(
    authored,
    (component) =>
      `The React backend does not yet support logical keyed child identity for ${JSON.stringify(component)} across different host element parents. This is a missing backend capability for valid component topology, even when the current keys are distinct.`
  );
  const unit = analyzeComponent(authored, 'react');
  const native = lowerLocalModule(unit, (ctx) => reactLocalBinding(ctx, earlier), {
    validate: validateReactProps,
    publicName: options.componentName,
    bindings: options.bindings,
    identifierExports: true,
    keyedChildren: true,
    elementActivate: true,
    anatomy: true,
    sharedControlledLocals: true,
    trustedHostTypes: options.trustedHostTypes,
    capabilities: ['geometry'],
  });
  if (native) return printFile(native);
  if (missesOnlyExternTargets(unit, true)) {
    const claim = moduleExports(unit);
    for (const body of componentBodies(unit.ir)) {
      const pub = body === unit.ir && options.componentName ? options.componentName : body.name;
      validateReactProps(body, unit.bodies.get(body.id)!);
      claim(pub, body.id, body.source);
      claim(`${pub}Props`, body.id, body.source);
      if (body.projections.length) claim(`${pub}Projection`, body.id, body.source);
      if (body.projections.length || body.actions.length)
        claim(`${pub}Handle`, body.id, body.source);
    }
    checkTaskExterns(unit, options.bindings, claim, true);
  }
  return emitReactModule(unit, options);
}
