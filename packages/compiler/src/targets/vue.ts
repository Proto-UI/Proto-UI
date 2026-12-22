import type { VueApi } from '../hosts/vue.ts';
import type { ComponentIR } from '../ir.ts';
import type { EmittedArtifact, SourceMapEmitOptions } from '../sourcemap.ts';
import { analyzeComponent } from '../middle.ts';
import { printFile, printFileWithSourceMap } from '../emit/typescript-ast.ts';
import { localModuleBlocker, lowerLocalModule } from '../emit/typescript-local.ts';
import type { TsEmitOptions } from '../emit/typescript-extern.ts';
import { validateVueProps } from './host-props.ts';
import { reject } from './validate.ts';

export type EmitVueOptions = TsEmitOptions;
export type EmitVueSourceMapOptions = EmitVueOptions & SourceMapEmitOptions;

const VUE_RESERVED_GLOBALS = ['Error', 'RangeError', 'Boolean', 'globalThis'];

function lowerVueFile(authored: ComponentIR, host: VueApi, options: EmitVueOptions) {
  const unit = analyzeComponent(authored, host.target);
  const native = lowerLocalModule(unit, host, {
    validate: (body, analysis) => validateVueProps(body, analysis, host),
    localName: options.componentName,
    bindings: options.bindings,
    capabilities: [
      'scroll',
      'overlay',
      'positioning',
      'focusScope',
      'axis',
      'file-picker',
      'image-view',
      'text-control',
      'accessible',
      'focusRoving',
      'focusEntry',
      'control-label',
      'geometry',
      'hitParticipation',
      'presence',
      'boundary',
      'window',
      'preferences',
      'material',
      'material-rule',
    ],
    trustedHostTypes: options.trustedHostTypes,
    keyedChildren: true,
    dynamicChildKeys: true,
    localOnlyContextKeys: true,
    elementActivate: true,
    sharedControlledLocals: true,
    slotRoot: true,
    anatomy: true,
    reservedGlobals: VUE_RESERVED_GLOBALS,
  });
  if (!native) {
    reject(
      'host-lowering',
      authored.source,
      `The ${host.target} target has no legacy fallback for this component (${localModuleBlocker(unit) ?? 'unsupported component'}).`
    );
  }
  return native;
}

export function emitVue(authored: ComponentIR, host: VueApi, options: EmitVueOptions): string {
  return printFile(lowerVueFile(authored, host, options));
}

export function emitVueWithSourceMap(
  authored: ComponentIR,
  host: VueApi,
  options: EmitVueSourceMapOptions
): EmittedArtifact {
  return printFileWithSourceMap(lowerVueFile(authored, host, options), {
    file: options.file,
    sources: options.sources,
  });
}
