import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  createProtoProgram,
  isTrustedRuntimeImplementationSource,
  locationOf,
  ProtoProjectError,
  type ProtoDiagnostic,
  type ProtoSourceClosure,
} from '@proto.ui/compiler/frontend';
import {
  produceComponentIR,
  type ComponentProduction,
  type DeclarationSite,
} from '@proto.ui/compiler/producer';
import { findSpanSourceFile } from '@proto.ui/compiler/sourcemap';
import { ComponentIRDiagnostic, validateComponent } from '@proto.ui/compiler/targets/validate';
import { TARGET_DESCRIPTIONS } from '@proto.ui/compiler/target-description';
import { planMultiPartSharing } from '@proto.ui/compiler/multi-part';
import {
  emitTargetComponent,
  loadTargetDeclarationEmitter,
  targetDeclarationModule,
  targetErrorDescriptor,
} from '@proto.ui/compiler/target-dispatch';
import type { ProtoTarget } from './config.ts';
import type { Project, Unit } from './project.ts';

/** What a failure means for the command's exit status: 1, 2 or 64. */
export type FailureKind = 'compile' | 'unavailable' | 'configuration';

export function exitStatus(kinds: Iterable<FailureKind | undefined>): 0 | 1 | 2 | 64 {
  const failures = new Set(kinds);
  if (failures.has('configuration')) return 64;
  if (failures.has('compile')) return 1;
  return failures.has('unavailable') ? 2 : 0;
}

export function categoryToFailureKind(category: string): FailureKind {
  switch (category) {
    case 'configuration':
      return 'configuration';
    case 'compiler-missing':
    case 'backend-missing':
    case 'extern-unbound':
    case 'host-unavailable':
      return 'unavailable';
    default:
      return 'compile';
  }
}

function categorySeverity(category: string): 'error' | 'info' | 'warning' {
  if (category === 'host-limit') return 'warning';
  return categoryToFailureKind(category) === 'unavailable' ? 'info' : 'error';
}

const TARGET_DIAGNOSTIC_CRITERION = [
  'C-COMPILER-FOUNDATION-0001-LANGUAGE',
  'C-COMPILER-FOUNDATION-0001-DIAGNOSTICS',
];

export interface UnitDiagnostic {
  code: string;
  category: string;
  message: string;
  severity?: 'error' | 'info' | 'warning';
  ruleId?: string;
  criterion?: string[];
  trackingRef?: string | null;
  /** One-based position in an absolute source file. */
  location?: { file: string; line: number; column: number; length?: number };
  callChain?: string[];
  capabilityKey?: string;
}

/** What a compile saw at one path: the SHA-256 of a file it read, whether a looked-up
 * file or directory was there (following symlinks), and optionally whether a directory
 * entry or symbolic link itself stood at the path (`lstat`). Empty when the path was not read. */
export interface Seen {
  sha256?: string;
  /** Runtime trust of the source tree that the frontend actually loaded. */
  trustedRuntime?: boolean;
  /** Following a link changed trust when the frontend opened the source. */
  linkedRuntime?: true;
  /** Target of a lexical file lookup at module resolution time. */
  resolvedPath?: string;
  file?: boolean;
  directory?: boolean;
  present?: boolean;
  symbolicLink?: boolean;
}

export type Compilation = {
  /** Existing files the unit was compiled from. An output may not replace one of them. */
  inputs: string[];
  /** Every path whose change can alter the result, including lookups that found nothing,
   * with what the compile saw there. */
  dependencies: Map<string, Seen>;
} & (
  | {
      ok: true;
      name: string;
      text: string;
      boundExterns?: string[];
      /** What the target accepts but cannot express. */
      warnings?: UnitDiagnostic[];
      /** Modules this one imports for its Context keys and anatomy families. */
      shared?: SharedModule[];
    }
  | { ok: false; failure: FailureKind; diagnostics: UnitDiagnostic[] }
);

/** A module that declares one Context key or anatomy family. Every unit that uses the
 * declaration imports this module, so parts compiled into separate files find each other. */
export interface SharedModule {
  /** Absolute path of the source file with the declaration. */
  source: string;
  /** The constant that holds it there. */
  exportName: string;
  /** File name without extension. Two packages can use one constant name, and two targets
   * can write one directory, so it ends in a hash of the source path and target. */
  name: string;
  /** What the target's units name the module by. */
  specifier: string;
  text: string;
}

/** The extension of the host source each target prints. */
export const OUTPUT_EXTENSIONS = Object.fromEntries(
  Object.entries(TARGET_DESCRIPTIONS).map(([target, description]) => [
    target,
    description.fileExtension.slice(1),
  ])
) as Record<ProtoTarget, string>;

type Program = ReturnType<typeof createProtoProgram>;
type Component = Extract<ComponentProduction, { status: 'produced' }>['component'];
type Paths = Pick<Compilation, 'inputs' | 'dependencies'>;

async function sharedModules(
  project: Project,
  target: ProtoTarget,
  component: Component,
  declarations: ReadonlyMap<string, DeclarationSite>
): Promise<Map<string, SharedModule>> {
  const modules = new Map<string, SharedModule>();
  if (!declarations.size) return modules;
  const emit = await loadTargetDeclarationEmitter(target);
  for (const [id, { fileName, name }] of declarations) {
    const source = path.normalize(fileName);
    const from = path.relative(project.root, source).split(path.sep).join('/');
    const hash = createHash('sha256').update(`${from}@${target}`).digest('hex').slice(0, 8);
    modules.set(id, {
      source,
      exportName: name,
      ...targetDeclarationModule(target, `${name}-${hash}`),
      text: emit(component, id),
    });
  }
  return modules;
}

function fromFrontend(diagnostic: ProtoDiagnostic): UnitDiagnostic {
  const at = diagnostic.location;
  return {
    code: diagnostic.code,
    category: diagnostic.category,
    message: diagnostic.message,
    severity: diagnostic.severity,
    ruleId: diagnostic.ruleId,
    criterion: [...diagnostic.criterion],
    ...(diagnostic.trackingRef !== undefined ? { trackingRef: diagnostic.trackingRef } : {}),
    ...(at
      ? {
          location: {
            file: at.file,
            line: at.line,
            column: at.column,
            ...(at.length !== undefined ? { length: at.length } : {}),
          },
        }
      : {}),
    ...(diagnostic.callChain?.length ? { callChain: [...diagnostic.callChain] } : {}),
    ...(diagnostic.capabilityKey ? { capabilityKey: diagnostic.capabilityKey } : {}),
  };
}

/** Locate a target's diagnostic in the project's sources. */
function fromTarget(
  project: Project,
  target: ProtoTarget,
  program: Program | undefined,
  error: ComponentIRDiagnostic
): UnitDiagnostic {
  const span = error.source;
  const sourceFile =
    span?.file && program ? findSpanSourceFile(program, project.root, span.file) : undefined;
  const located =
    span && sourceFile ? locationOf(sourceFile, span.start, span.end - span.start) : undefined;
  // The class prefixes its message with the span in offsets. Replace it only when the
  // span belongs to one resolved source file; an ambiguous basename keeps the raw span.
  const prefix = span ? `${span.file}:${span.start}-${span.end}: ` : '';
  const missingCapability =
    error.category === 'compiler-missing' || error.category === 'backend-missing';
  return {
    code: error.code,
    category: error.category,
    severity: categorySeverity(error.category),
    ruleId: 'proto/target-lowering',
    criterion: error.criterion ? [...error.criterion] : [...TARGET_DIAGNOSTIC_CRITERION],
    message:
      located && error.message.startsWith(prefix)
        ? error.message.slice(prefix.length)
        : error.message,
    ...(located
      ? { location: { file: located.file, line: located.line, column: located.column } }
      : {}),
    ...(error.bindings.length ? { callChain: [...error.bindings] } : {}),
    ...(missingCapability || error.capabilityKey !== undefined
      ? {
          capabilityKey: error.capabilityKey ?? `target/${target}/${error.code}`,
          trackingRef: error.trackingRef ?? null,
        }
      : {}),
  };
}

function closurePaths(
  closure: Pick<ProtoSourceClosure, 'rootNames' | 'files' | 'resolutionFiles' | 'resolutionProbes'>,
  program?: Program
): Paths {
  const inputs = new Set<string>(closure.rootNames);
  const dependencies = new Map<string, Seen>();
  const at = (file: string): Seen => {
    let seen = dependencies.get(file);
    if (!seen) dependencies.set(file, (seen = {}));
    return seen;
  };
  for (const file of closure.rootNames) at(file);
  for (const file of closure.files) {
    inputs.add(file.path);
    const seen = at(file.path);
    seen.sha256 = file.sha256;
    if (file.trustedRuntime !== undefined) {
      seen.trustedRuntime = file.trustedRuntime;
      seen.linkedRuntime = true;
    } else {
      const source = program?.getSourceFile(file.path);
      if (source) seen.trustedRuntime = isTrustedRuntimeImplementationSource(source);
    }
  }
  for (const file of closure.resolutionFiles) {
    inputs.add(file.path);
    at(file.path).sha256 = file.sha256;
  }
  for (const probe of closure.resolutionProbes) {
    const seen = at(probe.path);
    seen[probe.kind] = probe.exists;
    if (probe.resolvedPath === undefined) continue;
    seen.resolvedPath = probe.resolvedPath;
    // An output must preserve both the package entry and the physical file we read.
    if (
      probe.path !== probe.resolvedPath &&
      dependencies.get(probe.resolvedPath)?.sha256 !== undefined
    ) {
      inputs.add(probe.path);
    }
  }
  return { inputs: [...inputs], dependencies };
}

/** Without a Program there is no closure: the source and the configurations above it decide,
 * until a project error names what its lookup read. */
function fallbackPaths(project: Project, unit: Unit): Paths {
  const dependencies = [unit.source];
  if (project.tsconfig) dependencies.push(project.tsconfig);
  else {
    for (let directory = path.dirname(unit.source); ; directory = path.dirname(directory)) {
      dependencies.push(path.join(directory, 'tsconfig.json'));
      if (directory === project.root || directory === path.dirname(directory)) break;
    }
  }
  return { inputs: [unit.source], dependencies: new Map(dependencies.map((file) => [file, {}])) };
}

/** Compile one unit in memory. Nothing is written here. */
export async function compileUnit(
  project: Project,
  unit: Unit,
  audit = false
): Promise<Compilation> {
  let paths = fallbackPaths(project, unit);
  let program: ReturnType<typeof createProtoProgram> | undefined;
  try {
    program = createProtoProgram({
      rootNames: [unit.source],
      currentDirectory: project.root,
      project: project.tsconfig,
    });
    const result = produceComponentIR(program, {
      fileName: unit.source,
      exportName: unit.exportName,
      publicName: unit.name,
    });
    paths = closurePaths(result.sourceClosure, program);
    if (result.status === 'unavailable') {
      const diagnostics = result.diagnostics.map(fromFrontend);
      if (!diagnostics.length) {
        diagnostics.push({
          code: 'PUI_COMPILER_MISSING',
          category: 'compiler-missing',
          severity: categorySeverity('compiler-missing'),
          message: `The source closure is incomplete. ${result.sourceClosure.missing.map((item) => item.reason).join(' ')}`,
        });
      }
      const kinds = new Set(diagnostics.map((item) => categoryToFailureKind(item.category)));
      const failure: FailureKind = kinds.has('configuration')
        ? 'configuration'
        : kinds.has('compile')
          ? 'compile'
          : 'unavailable';
      return { ...paths, ok: false, failure, diagnostics };
    }
    const component = result.component;
    const shared = await sharedModules(project, unit.target, component, result.declarations);
    const warnings: UnitDiagnostic[] = [];
    const text = await emitTargetComponent(unit.target, component, {
      bindings: project.bindings,
      minimumReact: project.minimumReact,
      trustedHostTypes: unit.trustedHostTypes,
      onWarning: (warning) => warnings.push(fromTarget(project, unit.target, program, warning)),
      shared: new Map([...shared].map(([id, { specifier }]) => [id, specifier])),
    });
    const boundExterns =
      audit && component.externs.length
        ? [
            ...new Set(
              validateComponent(component)
                .filter(({ extern }) => !extern.intrinsic)
                .map(({ extern }) => extern.name)
            ),
          ].sort()
        : undefined;
    return {
      ...paths,
      ok: true,
      name: component.name,
      text,
      boundExterns,
      warnings,
      shared: [...shared.values()],
    };
  } catch (error) {
    if (error instanceof ProtoProjectError) {
      return {
        // The configurations that were read, wherever `extends` led, decide when the
        // project is whole again.
        ...closurePaths({
          rootNames: [unit.source],
          files: [],
          resolutionFiles: error.resolutionFiles,
          resolutionProbes: error.resolutionProbes,
        }),
        ok: false,
        failure: 'configuration',
        diagnostics: [
          {
            code: 'project',
            category: 'configuration',
            severity: categorySeverity('configuration'),
            message: error.message,
          },
        ],
      };
    }
    if (error instanceof ComponentIRDiagnostic) {
      return {
        ...paths,
        ok: false,
        failure: categoryToFailureKind(error.category),
        diagnostics: [fromTarget(project, unit.target, program, error)],
      };
    }
    return {
      ...paths,
      ok: false,
      failure: 'compile',
      diagnostics: [targetErrorDescriptor(unit.target, error)],
    };
  }
}

/** Shared modules produced by a batch compile, returned once beside the unit outputs. */
export interface BatchSharedModule {
  readonly fileName: string;
  readonly name: string;
  readonly specifier: string;
  readonly text: string;
}

export interface BatchCompilation {
  /** One result per input unit, in the same order. */
  readonly results: readonly Compilation[];
  /** Modules that two or more units in the batch import. */
  readonly modules: readonly BatchSharedModule[];
}

function thrownFailure(
  project: Project,
  unit: Unit,
  program: ReturnType<typeof createProtoProgram> | undefined,
  paths: Pick<Compilation, 'inputs' | 'dependencies'>,
  error: unknown
): Compilation {
  if (error instanceof ProtoProjectError) {
    return {
      ...closurePaths({
        rootNames: [unit.source],
        files: [],
        resolutionFiles: error.resolutionFiles,
        resolutionProbes: error.resolutionProbes,
      }),
      ok: false,
      failure: 'configuration',
      diagnostics: [
        {
          code: 'project',
          category: 'configuration',
          severity: categorySeverity('configuration'),
          message: error.message,
        },
      ],
    };
  }
  if (error instanceof ComponentIRDiagnostic) {
    return {
      ...paths,
      ok: false,
      failure: categoryToFailureKind(error.category),
      diagnostics: [fromTarget(project, unit.target, program, error)],
    };
  }
  return {
    ...paths,
    ok: false,
    failure: 'compile',
    diagnostics: [targetErrorDescriptor(unit.target, error)],
  };
}

/**
 * Compile sibling units together and share Context keys and identical pure functions across
 * them. Nothing is written here: callers write `modules` beside the unit outputs using each
 * output's target extension. Units that fail compile individually without aborting the batch.
 */
export async function compileUnits(
  project: Project,
  units: readonly Unit[],
  audit = false
): Promise<BatchCompilation> {
  const results: (Compilation | undefined)[] = units.map(() => undefined);
  const sharedFiles = new Map<string, BatchSharedModule>();
  const byTarget = new Map<ProtoTarget, number[]>();
  units.forEach((unit, index) => {
    const list = byTarget.get(unit.target) ?? [];
    list.push(index);
    byTarget.set(unit.target, list);
  });

  for (const [target, indices] of byTarget) {
    if (indices.length < 2) {
      for (const index of indices)
        results[index] = await compileUnit(project, units[index]!, audit);
      continue;
    }
    let program: ReturnType<typeof createProtoProgram> | undefined;
    try {
      program = createProtoProgram({
        rootNames: indices.map((index) => units[index]!.source),
        currentDirectory: project.root,
        project: project.tsconfig,
      });
    } catch (error) {
      for (const index of indices) {
        const unit = units[index]!;
        results[index] = thrownFailure(
          project,
          unit,
          undefined,
          fallbackPaths(project, unit),
          error
        );
      }
      continue;
    }

    const produced: {
      index: number;
      unit: Unit;
      component: Extract<ComponentProduction, { status: 'produced' }>['component'];
      declarations: ReadonlyMap<string, { fileName: string; name: string }>;
      paths: Pick<Compilation, 'inputs' | 'dependencies'>;
    }[] = [];
    for (const index of indices) {
      const unit = units[index]!;
      let paths = fallbackPaths(project, unit);
      try {
        const result = produceComponentIR(program, {
          fileName: unit.source,
          exportName: unit.exportName,
          publicName: unit.name,
        });
        paths = closurePaths(result.sourceClosure, program);
        if (result.status === 'unavailable') {
          // A sibling's source error marks the shared Program unavailable; retry this unit alone.
          results[index] = await compileUnit(project, unit, audit);
          continue;
        }
        produced.push({
          index,
          unit,
          component: result.component,
          declarations: result.declarations,
          paths,
        });
      } catch (error) {
        results[index] = thrownFailure(project, unit, program, paths, error);
      }
    }
    if (!produced.length) continue;

    const sharing = await planMultiPartSharing(
      produced.map((entry) => ({
        component: entry.component,
        declarations: entry.declarations,
      })),
      target
    );
    for (const mod of sharing.modules) {
      if (!sharedFiles.has(mod.fileName))
        sharedFiles.set(mod.fileName, {
          fileName: mod.fileName,
          name: mod.name,
          specifier: mod.specifier,
          text: mod.text,
        });
    }

    for (const [k, entry] of produced.entries()) {
      const unit = entry.unit;
      try {
        const warnings: UnitDiagnostic[] = [];
        const text = await emitTargetComponent(unit.target, entry.component, {
          bindings: project.bindings,
          minimumReact: project.minimumReact,
          trustedHostTypes: unit.trustedHostTypes,
          onWarning: (warning) => warnings.push(fromTarget(project, unit.target, program, warning)),
          shared: sharing.parts[k]!.shared,
          sharedFunctions: sharing.parts[k]!.sharedFunctions,
        });
        const boundExterns =
          audit && entry.component.externs.length
            ? [
                ...new Set(
                  validateComponent(entry.component)
                    .filter(({ extern }) => !extern.intrinsic)
                    .map(({ extern }) => extern.name)
                ),
              ].sort()
            : undefined;
        results[entry.index] = {
          ...entry.paths,
          ok: true,
          name: entry.component.name,
          text,
          boundExterns,
          warnings,
        };
      } catch (error) {
        results[entry.index] = thrownFailure(project, unit, program, entry.paths, error);
      }
    }
  }

  return {
    results: results.map(
      (result, index) => result ?? compileFailureFallback(project, units[index]!)
    ),
    modules: [...sharedFiles.values()].sort((left, right) =>
      left.fileName < right.fileName ? -1 : left.fileName > right.fileName ? 1 : 0
    ),
  };
}

function compileFailureFallback(project: Project, unit: Unit): Compilation {
  return {
    ...fallbackPaths(project, unit),
    ok: false,
    failure: 'compile',
    diagnostics: [
      {
        code: 'internal',
        category: 'internal',
        severity: 'error',
        message: `Unit ${unit.source} was not compiled.`,
      },
    ],
  };
}
