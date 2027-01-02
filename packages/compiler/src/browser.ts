/**
 * Browser-safe checked-IR compiler. Applications may load this entry on demand;
 * the selected native target is the only printer imported by a compilation.
 * Source-to-IR construction remains a separate frontend boundary.
 */
import { PROTO_TARGETS, type ComponentIR, type ProtoTarget } from './ir.ts';
import { createTargetEmitBindings, type TargetEmitOptions } from './target-emit-bindings.ts';
import type { ComponentIRDiagnostic } from './targets/validate.ts';
import type {
  MultiPartInput,
  MultiPartSharedModule,
  MultiPartSharingOptions,
} from './multi-part-planner.ts';

export { COMPILER_STATUS, type CompilerTarget } from './index.ts';
export { PROTO_TARGETS };
export type {
  ComponentIR,
  ProtoTarget,
  MultiPartInput,
  MultiPartSharedModule,
  MultiPartSharingOptions,
};

export interface BrowserCompileRequest {
  readonly component: ComponentIR;
  readonly target: ProtoTarget;
  readonly options?: Partial<Omit<TargetEmitOptions, 'onWarning'>>;
}

export interface BrowserCompileResult {
  readonly target: ProtoTarget;
  readonly code: string;
  /** Accepted host limitations remain visible alongside the generated code. */
  readonly warnings: readonly ComponentIRDiagnostic[];
}

const targets = createTargetEmitBindings();

/**
 * Validate and lower checked IR through the same middle end and native AST
 * printer used by the CLI. No author source executes in this entry.
 * Invalid IR and unsupported operations retain their source-bound diagnostics.
 */
export async function compileComponent({
  component,
  target,
  options = {},
}: BrowserCompileRequest): Promise<BrowserCompileResult> {
  if (!Object.hasOwn(targets, target)) {
    throw new TypeError(`Unknown compiler target ${JSON.stringify(target)}.`);
  }
  const warnings: ComponentIRDiagnostic[] = [];
  const code = await targets[target].emit(component, {
    ...options,
    bindings: options.bindings ?? {},
    trustedHostTypes: options.trustedHostTypes ?? false,
    onWarning: (warning) => warnings.push(warning),
  });
  return { target, code, warnings };
}

export interface BrowserCompileComponentsRequest {
  readonly inputs: readonly MultiPartInput[];
  readonly target: ProtoTarget;
  readonly sharing?: MultiPartSharingOptions;
  readonly options?: Partial<Omit<TargetEmitOptions, 'onWarning' | 'shared' | 'sharedFunctions'>>;
}

export interface BrowserCompileComponentsResult {
  readonly target: ProtoTarget;
  readonly parts: readonly BrowserCompileResult[];
  readonly modules: readonly MultiPartSharedModule[];
}

/** Declaration paths are canonical identities from the source compiler, not filesystem lookups. */
function verifyDeclarationSites(
  inputs: readonly MultiPartInput[],
  { ComponentIRDiagnostic, validateComponent }: typeof import('./targets/validate.ts')
): void {
  for (const { component, declarations } of inputs) {
    validateComponent(component);
    const sites = new Set<string>();
    for (const [id, site] of declarations ?? []) {
      const key = component.keys.find((key) => key.binding.id === id);
      const family = component.families?.find((family) => family.id === id);
      const source = key?.binding.source ?? family?.source ?? component.source;
      const invalid = (message: string): never => {
        throw new ComponentIRDiagnostic('invalid-ir', source, message, [id]);
      };
      if (!key && !family) invalid('A shared declaration must name an existing key or family.');
      if (
        typeof site?.fileName !== 'string' ||
        !site.fileName ||
        site.fileName.includes('\0') ||
        site.fileName.split(/[\\/]/).some((part) => part === '.' || part === '..') ||
        typeof site.name !== 'string' ||
        !/^[$_\p{ID_Start}][$\u200c\u200d_\p{ID_Continue}]*$/u.test(site.name)
      )
        invalid('A shared declaration needs a canonical source identity and a declaration name.');
      if (key && key.binding.name !== site.name)
        invalid('The shared declaration name differs from the authored key.');
      const identity = `${site.fileName}\0${site.name}`;
      if (sites.has(identity))
        invalid('Two declarations in one part claim the same source identity.');
      sites.add(identity);
    }
  }
}

const plannerEnvironment = {
  normalizeFileName: (fileName: string) => fileName,
  verifySharedDeclarations: true,
  async hashOf(value: string) {
    const bytes = new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
    );
    return Array.from(bytes.slice(0, 4), (byte) => byte.toString(16).padStart(2, '0')).join('');
  },
  hasTargetSharedFunctions: (target: ProtoTarget) =>
    targets[target].loadSharedFunctions !== undefined,
  loadTargetDeclarationEmitter: (target: ProtoTarget) => targets[target].loadDeclaration(),
  loadTargetSharedFunctionsEmitter: (target: ProtoTarget) => targets[target].loadSharedFunctions!(),
  async targetDeclarationModule(target: ProtoTarget, name: string) {
    const binding = targets[target];
    return (
      (await binding.declarationModuleAsync?.(name)) ??
      binding.declarationModule?.(name) ?? { name, specifier: `./${name}` }
    );
  },
};

/** Compile checked IR for sibling modules. Each declaration site is the canonical identity
 * supplied by the same source-compilation batch; no author source or generated code is run. */
export async function compileComponents({
  inputs,
  target,
  sharing = {},
  options = {},
}: BrowserCompileComponentsRequest): Promise<BrowserCompileComponentsResult> {
  if (!Object.hasOwn(targets, target)) {
    throw new TypeError(`Unknown compiler target ${JSON.stringify(target)}.`);
  }
  const [{ planMultiPartSharingWith }, validation] = await Promise.all([
    import('./multi-part-planner.ts'),
    import('./targets/validate.ts'),
  ]);
  verifyDeclarationSites(inputs, validation);
  const plan = await planMultiPartSharingWith(plannerEnvironment, inputs, target, sharing);
  const parts: BrowserCompileResult[] = [];
  for (const [index, input] of inputs.entries()) {
    parts.push(
      await compileComponent({
        component: input.component,
        target,
        options: { ...options, ...plan.parts[index]! },
      })
    );
  }
  return { target, parts, modules: plan.modules };
}
