/**
 * Multi-part sharing planner for components compiled into sibling modules. Context keys
 * (and other declarations) defined once and used by several parts are imported from one
 * declaration module, and identical self-contained pure functions are exported once from
 * one shared module instead of being duplicated in every part.
 */
import type { ComponentIR, ProtoTarget } from './ir.ts';
import { TARGET_DESCRIPTIONS } from './target-description.ts';
import type { DeclarationModule, TargetEmitBinding } from './target-emit-bindings.ts';
import type { SharedModules } from './shared-declarations.ts';
import { ComponentIRDiagnostic } from './targets/validate.ts';
import {
  planSharedPureFunctions,
  sharedFunctionsForModule,
  type SharedFunctions,
} from './shared-functions.ts';

export interface MultiPartDeclarationSite {
  readonly fileName: string;
  readonly name: string;
}

export interface MultiPartInput {
  readonly component: ComponentIR;
  /** Declaration sites produced with `component`, used to recognize shared declarations. */
  readonly declarations?: ReadonlyMap<string, MultiPartDeclarationSite>;
}

export interface MultiPartSharedModule {
  /** File name without extension. */
  readonly name: string;
  /** Full file name including the target's file extension. */
  readonly fileName: string;
  /** Module specifier the parts import. */
  readonly specifier: string;
  readonly text: string;
}

export interface MultiPartPartOptions {
  readonly shared: SharedModules;
  readonly sharedFunctions: SharedFunctions;
}

export interface MultiPartSharingPlan {
  readonly parts: readonly MultiPartPartOptions[];
  readonly modules: readonly MultiPartSharedModule[];
}

export interface MultiPartSharingOptions {
  readonly minUsers?: number;
  /** Share Context keys / module declarations across parts. Default true. */
  readonly contextKeys?: boolean;
  /** Hoist identical self-contained pure functions on supporting targets. Default true. */
  readonly pureFunctions?: boolean;
}

/** Host services for the shared planner. The declaration identity and module naming
 * policy stay with the compiler entry that supplies the checked IR. */
export interface MultiPartPlannerEnvironment {
  normalizeFileName(fileName: string): string;
  /** A detached checked-IR batch must establish declaration consistency without a shared frontend. */
  readonly verifySharedDeclarations?: boolean;
  /** The existing eight-character SHA-256 prefix used in generated module names. */
  hashOf(value: string): string | Promise<string>;
  hasTargetSharedFunctions(target: ProtoTarget): boolean;
  loadTargetDeclarationEmitter(
    target: ProtoTarget
  ): ReturnType<TargetEmitBinding['loadDeclaration']>;
  loadTargetSharedFunctionsEmitter(
    target: ProtoTarget
  ): ReturnType<NonNullable<TargetEmitBinding['loadSharedFunctions']>>;
  targetDeclarationModule(
    target: ProtoTarget,
    name: string
  ): DeclarationModule | Promise<DeclarationModule>;
}

/** Plan shared modules and per-part import maps for a batch of sibling components. */
export async function planMultiPartSharingWith(
  environment: MultiPartPlannerEnvironment,
  inputs: readonly MultiPartInput[],
  target: ProtoTarget,
  options: MultiPartSharingOptions = {}
): Promise<MultiPartSharingPlan> {
  const minUsers = options.minUsers === 1 ? 1 : Math.max(2, options.minUsers ?? 2);
  const shareContext = options.contextKeys ?? true;
  const sharePure = (options.pureFunctions ?? true) && environment.hasTargetSharedFunctions(target);
  const extension = TARGET_DESCRIPTIONS[target].fileExtension;
  const partCount = inputs.length;
  const sharedByPart = inputs.map(() => new Map<string, string>());
  const functionsByPart: SharedFunctions[] = inputs.map(() => new Map());
  const modules: MultiPartSharedModule[] = [];
  const seenModules = new Set<string>();

  if (partCount >= minUsers && shareContext) {
    interface DeclarationGroup {
      readonly fileName: string;
      readonly exportName: string;
      readonly users: Map<number, string>;
    }
    const groups = new Map<string, DeclarationGroup>();
    inputs.forEach((input, partIndex) => {
      for (const [localId, site] of input.declarations ?? []) {
        const fileName = environment.normalizeFileName(site.fileName);
        const key = `${fileName}\0${site.name}`;
        const group = groups.get(key) ?? { fileName, exportName: site.name, users: new Map() };
        if (!group.users.has(partIndex)) group.users.set(partIndex, localId);
        groups.set(key, group);
      }
    });

    const emitDeclaration = await environment.loadTargetDeclarationEmitter(target);
    const ordered = [...groups.values()]
      .filter((group) => group.users.size >= minUsers)
      .sort(
        (left, right) =>
          (left.exportName < right.exportName ? -1 : left.exportName > right.exportName ? 1 : 0) ||
          (left.fileName < right.fileName ? -1 : left.fileName > right.fileName ? 1 : 0)
      );
    for (const group of ordered) {
      const representativeIndex = Math.min(...group.users.keys());
      const representativeId = group.users.get(representativeIndex)!;
      const moduleName = `${group.exportName}-${await environment.hashOf(`${group.fileName}@${target}`)}`;
      const { name, specifier } = await environment.targetDeclarationModule(target, moduleName);
      if (environment.verifySharedDeclarations && seenModules.has(name)) {
        throw new ComponentIRDiagnostic(
          'invalid-ir',
          inputs[representativeIndex]!.component.source,
          'Shared declaration module names must be distinct.',
          [representativeId]
        );
      }
      if (!seenModules.has(name)) {
        const text = emitDeclaration(inputs[representativeIndex]!.component, representativeId);
        if (environment.verifySharedDeclarations) {
          for (const [partIndex, localId] of group.users) {
            if (partIndex === representativeIndex) continue;
            if (emitDeclaration(inputs[partIndex]!.component, localId) !== text) {
              throw new ComponentIRDiagnostic(
                'invalid-ir',
                inputs[partIndex]!.component.source,
                'Parts disagree on the shared declaration.',
                [localId]
              );
            }
          }
        }
        seenModules.add(name);
        modules.push({
          name,
          fileName: `${name}${extension}`,
          specifier,
          text,
        });
      }
      for (const [partIndex, localId] of group.users)
        sharedByPart[partIndex]!.set(localId, specifier);
    }
  }

  if (partCount >= 2 && sharePure) {
    const plan = planSharedPureFunctions(
      inputs.map((input) => input.component),
      target,
      { minUsers }
    );
    if (plan.moduleItems.length) {
      const emitModule = await environment.loadTargetSharedFunctionsEmitter(target);
      const text = emitModule(plan.moduleItems);
      const moduleName = `shared-pure-${await environment.hashOf(`${text}@${target}`)}`;
      const { name, specifier } = await environment.targetDeclarationModule(target, moduleName);
      if (!seenModules.has(name)) {
        seenModules.add(name);
        modules.push({ name, fileName: `${name}${extension}`, specifier, text });
      }
      plan.components.forEach((exportNames, partIndex) => {
        if (exportNames.size)
          functionsByPart[partIndex] = sharedFunctionsForModule(exportNames, specifier);
      });
    }
  }

  return {
    parts: inputs.map((_, index) => ({
      shared: sharedByPart[index]!,
      sharedFunctions: functionsByPart[index]!,
    })),
    modules,
  };
}
