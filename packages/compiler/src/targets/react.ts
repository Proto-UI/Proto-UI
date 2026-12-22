import type { ComponentIR } from '../ir.ts';
import type { EmittedArtifact, SourceMapEmitOptions } from '../sourcemap.ts';
import type { ReactExternBindings } from './extern-bindings.ts';

import { analyzeComponent } from '../middle.ts';
import { localModuleBlocker, lowerLocalModule } from '../emit/typescript-local.ts';
import { printFile, printFileWithSourceMap } from '../emit/typescript-ast.ts';
import { validateReactProps } from './host-props.ts';
import { reactLocalBinding } from '../hosts/react.ts';
import { checkChildParentTopology } from './host-props.ts';
import { reject } from './validate.ts';

export type { ReactExternBindings };

export interface ReactEmitOptions {
  readonly bindings?: ReactExternBindings;
  readonly trustedHostTypes?: boolean;
  readonly componentName?: string;
  readonly minimumReact?: string;
}

export type EmitReactOptions = ReactEmitOptions;
export type EmitReactSourceMapOptions = EmitReactOptions & SourceMapEmitOptions;

/** Return true when the target React floor still needs React 18.3-19.1 lifecycle shims. */
export function supportsEarlierReact(minimum?: string): boolean {
  if (minimum === undefined) return true;
  const m = /^(\d+)\.(\d+)$/.exec(minimum);
  if (!m)
    throw new TypeError(
      `minimumReact must be a major.minor release such as "19.2", not ${JSON.stringify(minimum)}.`
    );
  const maj = Number(m[1]),
    min = Number(m[2]);
  if (maj < 18 || (maj === 18 && min < 3))
    throw new RangeError(
      `minimumReact ${minimum} is before React 18.3, the earliest supported release.`
    );
  return maj < 19 || (maj === 19 && min < 2);
}

function lowerReactFile(authored: ComponentIR, options: EmitReactOptions) {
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
      'focusRoving',
      'focusEntry',
      'control-label',
      'file-picker',
      'image-view',
      'text-control',
      'geometry',
      'hitParticipation',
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
  return native;
}

/** Emit a typed React module directly from Structured HIR v6. */
export function emitReact(authored: ComponentIR, options: EmitReactOptions = {}): string {
  return printFile(lowerReactFile(authored, options));
}

/** Emit a typed React module alongside its Source Map v3 and authored origin table. */
export function emitReactWithSourceMap(
  authored: ComponentIR,
  options: EmitReactSourceMapOptions = {}
): EmittedArtifact {
  return printFileWithSourceMap(lowerReactFile(authored, options), {
    file: options.file,
    sources: options.sources,
  });
}
