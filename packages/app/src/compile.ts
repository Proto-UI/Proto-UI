import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  createProtoProgram,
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
import { ComponentIRDiagnostic, validateComponent } from '@proto.ui/compiler/targets/validate';
import { TARGET_DESCRIPTIONS } from '@proto.ui/compiler/target-description';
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

export interface UnitDiagnostic {
  code: string;
  category: string;
  message: string;
  /** One-based position in an absolute source file. */
  location?: { file: string; line: number; column: number };
  callChain?: string[];
  capabilityKey?: string;
}

/** What a compile saw at one path: the SHA-256 of a file it read, whether a looked-up
 * file or directory was there (following symlinks), and optionally whether a directory
 * entry or symbolic link itself stood at the path (`lstat`). Empty when the path was not read. */
export interface Seen {
  sha256?: string;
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
  text: string;
}

/** The extension of the host source each target prints. */
export const OUTPUT_EXTENSIONS = Object.fromEntries(
  Object.entries(TARGET_DESCRIPTIONS).map(([target, description]) => [
    target,
    description.fileExtension.slice(1),
  ])
) as Record<ProtoTarget, string>;

type Component = Extract<ComponentProduction, { status: 'produced' }>['component'];

const emitters: {
  [Target in ProtoTarget]: (
    component: Component,
    project: Pick<Project, 'bindings' | 'minimumReact'>,
    trustedHostTypes: boolean,
    shared: ReadonlyMap<string, string>
  ) => Promise<string>;
} = {
  react: async (component, { bindings, minimumReact }, trustedHostTypes, shared) =>
    (await import('@proto.ui/compiler/targets/react')).emitReact(component, {
      bindings: bindings.react,
      shared,
      trustedHostTypes,
      ...(minimumReact === undefined ? {} : { minimumReact }),
    }),
  vue3: async (component, { bindings }, trustedHostTypes, shared) =>
    (await import('@proto.ui/compiler/targets/vue3')).emitVue3(component, {
      bindings: bindings.vue3,
      shared,
      trustedHostTypes,
    }),
  vue2: async (component, { bindings }, trustedHostTypes, shared) =>
    (await import('@proto.ui/compiler/targets/vue2')).emitVue2(component, {
      bindings: bindings.vue2,
      shared,
      trustedHostTypes,
    }),
  'web-components': async (component, { bindings }, trustedHostTypes, shared) =>
    (await import('@proto.ui/compiler/targets/web-components')).emitWebComponents(component, {
      bindings: bindings['web-components'],
      shared,
      trustedHostTypes,
    }),
  // Direct TS -> GPUI Rust emitter on Structured HIR v6.
  gpui: async (component, { bindings }) =>
    (await import('@proto.ui/compiler/targets/gpui')).emitGpui(component, {
      bindings: bindings.gpui,
    }),
  flutter: async (component, { bindings }, _trustedHostTypes, shared) =>
    (await import('@proto.ui/compiler/targets/flutter')).emitFlutter(component, {
      bindings: bindings.flutter,
      shared,
    }),
};

/** Targets that print shared declarations as modules of their own. */
const declarationEmitters: {
  [Target in ProtoTarget]?: () => Promise<(component: Component, id: string) => string>;
} = {
  react: async () => (await import('@proto.ui/compiler/targets/react')).emitReactDeclaration,
  vue3: async () => (await import('@proto.ui/compiler/targets/vue3')).emitVue3Declaration,
  vue2: async () => (await import('@proto.ui/compiler/targets/vue2')).emitVue2Declaration,
  'web-components': async () =>
    (await import('@proto.ui/compiler/targets/web-components')).emitWebComponentsDeclaration,
  flutter: async () => (await import('@proto.ui/compiler/targets/flutter')).emitFlutterDeclaration,
};

async function sharedModules(
  project: Project,
  target: ProtoTarget,
  component: Component,
  declarations: ReadonlyMap<string, DeclarationSite>
): Promise<Map<string, SharedModule>> {
  const modules = new Map<string, SharedModule>();
  const emit = declarations.size ? await declarationEmitters[target]?.() : undefined;
  if (!emit) return modules;
  for (const [id, { fileName, name }] of declarations) {
    const source = path.normalize(fileName);
    const from = path.relative(project.root, source).split(path.sep).join('/');
    const hash = createHash('sha256').update(`${from}@${target}`).digest('hex').slice(0, 8);
    modules.set(id, {
      source,
      exportName: name,
      name: `${name}-${hash}`,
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
    ...(at ? { location: { file: at.file, line: at.line, column: at.column } } : {}),
    ...(diagnostic.callChain?.length ? { callChain: [...diagnostic.callChain] } : {}),
    ...(diagnostic.capabilityKey ? { capabilityKey: diagnostic.capabilityKey } : {}),
  };
}

function closurePaths(
  closure: Pick<ProtoSourceClosure, 'rootNames' | 'files' | 'resolutionFiles' | 'resolutionProbes'>
): Pick<Compilation, 'inputs' | 'dependencies'> {
  const inputs = new Set<string>(closure.rootNames);
  const dependencies = new Map<string, Seen>();
  const at = (file: string): Seen => {
    const seen = dependencies.get(file) ?? {};
    dependencies.set(file, seen);
    return seen;
  };
  for (const file of closure.rootNames) at(file);
  for (const file of [...closure.files, ...closure.resolutionFiles]) {
    inputs.add(file.path);
    at(file.path).sha256 = file.sha256;
  }
  for (const probe of closure.resolutionProbes) at(probe.path)[probe.kind] = probe.exists;
  return { inputs: [...inputs], dependencies };
}

/** Without a Program there is no closure: the source and the configurations above it decide,
 * until a project error names what its lookup read. */
function fallbackPaths(project: Project, unit: Unit): Pick<Compilation, 'inputs' | 'dependencies'> {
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
    paths = closurePaths(result.sourceClosure);
    if (result.status === 'unavailable') {
      const diagnostics = result.diagnostics.map(fromFrontend);
      if (!diagnostics.length) {
        diagnostics.push({
          code: 'PUI_COMPILER_MISSING',
          category: 'compiler-missing',
          message: `The source closure is incomplete. ${result.sourceClosure.missing.map((item) => item.reason).join(' ')}`,
        });
      }
      const invalid = diagnostics.some((item) => item.category === 'source-invalid');
      return { ...paths, ok: false, failure: invalid ? 'compile' : 'unavailable', diagnostics };
    }
    const component = result.component;
    const shared = await sharedModules(project, unit.target, component, result.declarations);
    const text = await emitters[unit.target](
      component,
      project,
      unit.trustedHostTypes,
      new Map(
        [...shared].map(([id, { name }]) => [
          id,
          unit.target === 'flutter' ? `${name}.dart` : `./${name}`,
        ])
      )
    );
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
        diagnostics: [{ code: 'project', category: 'configuration', message: error.message }],
      };
    }
    if (error instanceof ComponentIRDiagnostic) {
      const span = error.source;
      const spanFile = span?.file;
      const files =
        spanFile && program
          ? program.getSourceFiles().filter((file) => {
              const relative = path.relative(project.root, file.fileName);
              const recorded =
                relative && !relative.startsWith('..') && !path.isAbsolute(relative)
                  ? relative.split(path.sep).join('/')
                  : path.basename(file.fileName);
              return recorded === spanFile;
            })
          : [];
      const [sourceFile, ...other] = files;
      const located =
        span && sourceFile && other.length === 0
          ? locationOf(sourceFile, span.start, span.end - span.start)
          : undefined;
      // The class prefixes its message with the span in offsets. Replace it only when the
      // span belongs to one resolved source file; an ambiguous basename keeps the raw span.
      const prefix = span ? `${span.file}:${span.start}-${span.end}: ` : '';
      const unavailable =
        error.category === 'compiler-missing' ||
        error.category === 'extern-unbound' ||
        error.category === 'backend-missing';
      return {
        ...paths,
        ok: false,
        failure: unavailable ? 'unavailable' : 'compile',
        diagnostics: [
          {
            code: error.code,
            category: error.category,
            message:
              located && error.message.startsWith(prefix)
                ? error.message.slice(prefix.length)
                : error.message,
            ...(located
              ? { location: { file: located.file, line: located.line, column: located.column } }
              : {}),
            ...(error.bindings.length ? { callChain: [...error.bindings] } : {}),
          },
        ],
      };
    }
    const missingCargo =
      unit.target === 'gpui' && (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
    return {
      ...paths,
      ok: false,
      failure: missingCargo ? 'unavailable' : 'compile',
      diagnostics: [
        missingCargo
          ? {
              code: 'generator',
              category: 'host-unavailable',
              message:
                'The gpui target runs the Rust generator. Install Cargo or set PROTO_UI_GPUI_GENERATOR to a built generator.',
            }
          : {
              code: 'internal',
              category: 'internal',
              message: error instanceof Error ? error.message : String(error),
            },
      ],
    };
  }
}
