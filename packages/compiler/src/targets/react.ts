import type { ComponentIR } from '../ir.ts';
import { supportsEarlierReact, type ReactEmitOptions } from '../emit/react.ts';

import { analyzeComponent } from '../middle.ts';
import { localModuleBlocker, lowerLocalModule } from '../emit/typescript-local.ts';
import { printFile } from '../emit/typescript-ast.ts';
import { validateReactProps } from './host-props.ts';
import { reactLocalBinding } from '../hosts/react.ts';
import { checkChildParentTopology } from '../emit/ts-common.ts';
import { reject } from './validate.ts';

export { supportsEarlierReact };
export type { ReactExternBindings } from './extern-bindings.ts';
export type EmitReactOptions = ReactEmitOptions;

/** Emit a typed React module directly from Structured HIR v6. */
export function emitReact(authored: ComponentIR, options: EmitReactOptions = {}): string {
  const earlier = supportsEarlierReact(options.minimumReact);
  const unit = analyzeComponent(authored, 'react');
  checkChildParentTopology(
    authored,
    (component) =>
      `The React backend does not yet support logical keyed child identity for ${JSON.stringify(component)} across different host element parents. This is a missing backend capability for valid component topology, even when the current keys are distinct.`
  );
  const native = lowerLocalModule(unit, (ctx) => reactLocalBinding(ctx, earlier), {
    validate: validateReactProps,
    publicName: options.componentName,
    bindings: options.bindings,
    identifierExports: true,
    keyedChildren: true,
    dynamicChildKeys: true,
    localOnlyContextKeys: true,
    elementActivate: true,
    anatomy: true,
    sharedControlledLocals: true,
    trustedHostTypes: options.trustedHostTypes,
    capabilities: [
      'accessible',
      'control-label',
      'file-picker',
      'image-view',
      'text-control',
      'geometry',
      'positioning',
      'focusScope',
      'boundary',
      'axis',
      'presence',
      'overlay',
      'scroll',
      'window',
      'preferences',
      'material',
      'material-rule',
    ],
  });
  if (!native) {
    reject(
      'host-lowering',
      authored.source,
      `The React target has no legacy fallback for this component (${localModuleBlocker(unit) ?? 'unsupported component'}).`
    );
  }
  return printFile(native);
}
