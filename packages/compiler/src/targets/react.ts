import type { ComponentIR } from '../ir.ts';
import { emitReactModule, supportsEarlierReact, type ReactEmitOptions } from '../emit/react.ts';

import { analyzeComponent } from '../middle.ts';
import { lowerLocalModule, supportsLocalModule } from '../emit/typescript-local.ts';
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
  if (supportsLocalModule(unit)) validateReactProps(unit.ir.props);
  const native = lowerLocalModule(unit, reactLocalBinding, {
    publicName: options.componentName,
    trustedHostTypes: options.trustedHostTypes,
    reactEarlier: earlier,
  });
  return native ? printFile(native) : emitReactModule(unit, options);
}
