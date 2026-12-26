import { createRequire } from 'node:module';
import { PROTO_TARGETS, type ProtoTarget } from '@proto.ui/compiler/ir';
import type {
  ExternBindingDocument,
  selectExternBindings,
} from '@proto.ui/compiler/targets/extern-bindings';
import type { supportsEarlierReact } from '@proto.ui/compiler/targets/react';

// Manifest parsing is synchronous. Help and scaffolding need neither validator nor printer.
const require = createRequire(import.meta.url);

export type { ExternBindingDocument, ProtoTarget };

/** One compile unit named by the manifest. */
export interface ComponentConfig {
  /** Source file, relative to the project root. */
  source: string;
  /** Export to compile. Default: `default`. */
  export?: string;
  /** Public component name, which is also the output file name. Default: the compiler's name. */
  name?: string;
  /** Target for this unit. Default: the manifest's `target`. */
  target?: ProtoTarget;
  trustedHostTypes?: boolean;
}

/** The default export of `proto.config.ts`. */
export interface ProtoConfig {
  /** Target of every unit that does not name its own. */
  target: ProtoTarget;
  trustedHostTypes?: boolean;
  /** The earliest React release the application runs on, as `major.minor`, such as `"19.2"`. React units
   * from 19.2 on use React's own retained-instance hooks; earlier floors import the 18.3–19.1 shims.
   * Default: `"18.3"`. */
  minimumReact?: string;
  /** Directory that receives generated source, relative to the project root. Default: `src/generated`. */
  outDir?: string;
  /** A tsconfig path, relative to the project root. Default: the nearest tsconfig.json of each source. */
  project?: string;
  /** Compile units. Default: every `*.proto.ts` under `src`. */
  components?: ReadonlyArray<string | ComponentConfig>;
  /** Extern binding tables per target, as `proto-compiler compile --bindings` reads them. */
  bindings?: ExternBindingDocument;
  /** The host's own commands, run from the project root with `node_modules/.bin` on the path. */
  host?: HostConfig;
}

export interface HostConfig {
  /** The host's development command, such as `vite`. `pui dev` starts it after the first
   * build and ends when it does. */
  dev?: string;
  /** Build the host application after all Proto units compile successfully. */
  build?: string;
  /** Run the application after compilation and the optional host build. */
  run?: string;
  /** Package the application after compilation and the optional host build. */
  package?: string;
}

/** Identity helper that types a manifest. */
export function defineConfig(config: ProtoConfig): ProtoConfig {
  return config;
}

/** An invalid manifest or project layout. The command line reports it with exit status 64. */
export class ConfigError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ConfigError';
  }
}

export interface ResolvedComponent {
  source: string;
  exportName: string;
  name: string | undefined;
  target: ProtoTarget;
  trustedHostTypes: boolean;
}

export interface ResolvedConfig {
  target: ProtoTarget;
  trustedHostTypes: boolean;
  minimumReact: string | undefined;
  outDir: string;
  project: string | undefined;
  /** `undefined` selects every `*.proto.ts` under `src`. */
  components: ResolvedComponent[] | undefined;
  bindings: ExternBindingDocument;
  host: Record<keyof HostConfig, string | undefined>;
}

const configKeys = [
  'target',
  'trustedHostTypes',
  'minimumReact',
  'outDir',
  'project',
  'components',
  'bindings',
  'host',
];
const hostKeys = ['dev', 'build', 'run', 'package'] as const;
const componentKeys = ['source', 'export', 'name', 'target', 'trustedHostTypes'];
const identifier = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function show(value: unknown): string {
  return typeof value === 'string'
    ? JSON.stringify(value)
    : Array.isArray(value)
      ? 'an array'
      : value === null
        ? 'null'
        : typeof value;
}

/** Check a manifest value. Every message names the key at fault. */
export function parseConfig(value: unknown, label: string): ResolvedConfig {
  const fail = (message: string): never => {
    throw new ConfigError(`${label}: ${message}`);
  };
  const known = (record: Record<string, unknown>, keys: readonly string[], prefix: string) => {
    for (const key of Object.keys(record)) {
      if (!keys.includes(key)) {
        fail(`unknown key ${JSON.stringify(prefix + key)}. Known keys: ${keys.join(', ')}.`);
      }
    }
  };
  const text = (input: unknown, key: string): string => {
    if (typeof input !== 'string' || input.length === 0) {
      fail(`${JSON.stringify(key)} must be a nonempty string; received ${show(input)}.`);
    }
    return input as string;
  };
  const target = (input: unknown, key: string): ProtoTarget => {
    if (!PROTO_TARGETS.includes(input as ProtoTarget)) {
      fail(
        `${JSON.stringify(key)} must be one of ${PROTO_TARGETS.join(', ')}; received ${show(input)}.`
      );
    }
    return input as ProtoTarget;
  };

  if (!isRecord(value)) {
    return fail(`the default export must be a manifest object; received ${show(value)}.`);
  }
  known(value, configKeys, '');
  const defaultTarget = target(value.target, 'target');
  const trust = (input: unknown, key: string, fallback: boolean): boolean => {
    if (input === undefined) return fallback;
    if (typeof input === 'boolean') return input;
    return fail(`${JSON.stringify(key)} must be a boolean; received ${show(input)}.`);
  };
  const trustedHostTypes = trust(value.trustedHostTypes, 'trustedHostTypes', false);
  const checkTarget = (selected: ProtoTarget, trusted: boolean, key: string) => {
    if (trusted && (selected === 'gpui' || selected === 'flutter')) {
      fail(
        `${JSON.stringify(key)} requires a TypeScript target; received ${JSON.stringify(selected)}.`
      );
    }
  };
  const minimumReact =
    value.minimumReact === undefined ? undefined : text(value.minimumReact, 'minimumReact');
  if (minimumReact !== undefined) {
    // The React printer owns what a floor means, so the manifest asks it rather than restating it.
    const validateFloor: typeof supportsEarlierReact =
      require('@proto.ui/compiler/targets/react').supportsEarlierReact;
    try {
      validateFloor(minimumReact);
    } catch (error) {
      fail(`"minimumReact" is invalid. ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const outDir = value.outDir === undefined ? 'src/generated' : text(value.outDir, 'outDir');
  const project = value.project === undefined ? undefined : text(value.project, 'project');

  let components: ResolvedComponent[] | undefined;
  if (value.components !== undefined) {
    if (!Array.isArray(value.components)) {
      fail(`"components" must be an array; received ${show(value.components)}.`);
    }
    components = [];
    const rawComponents = value.components as unknown[];
    for (let index = 0; index < rawComponents.length; index += 1) {
      const at = `components[${index}]`;
      if (!(index in rawComponents)) {
        fail(`${JSON.stringify(at)} must be a source path or an object; received undefined.`);
      }
      const item = rawComponents[index];
      const entry = typeof item === 'string' ? { source: text(item, at) } : item;
      if (!isRecord(entry)) {
        return fail(
          `${JSON.stringify(at)} must be a source path or an object; received ${show(entry)}.`
        );
      }
      known(entry, componentKeys, `${at}.`);
      const name = entry.name === undefined ? undefined : text(entry.name, `${at}.name`);
      if (name !== undefined && !identifier.test(name)) {
        fail(
          `${JSON.stringify(`${at}.name`)} must be an identifier such as StatusBadge; received ${show(name)}.`
        );
      }
      const selected =
        entry.target === undefined ? defaultTarget : target(entry.target, `${at}.target`);
      const key = `${at}.trustedHostTypes`;
      const trusted = trust(entry.trustedHostTypes, key, trustedHostTypes);
      checkTarget(selected, trusted, key);
      components.push({
        source: text(entry.source, `${at}.source`),
        exportName: entry.export === undefined ? 'default' : text(entry.export, `${at}.export`),
        name,
        target: selected,
        trustedHostTypes: trusted,
      });
    }
  }
  if (!components?.length) checkTarget(defaultTarget, trustedHostTypes, 'trustedHostTypes');

  const bindings = value.bindings;
  if (bindings !== undefined) {
    const select: typeof selectExternBindings =
      require('@proto.ui/compiler/targets/extern-bindings').selectExternBindings;
    try {
      for (const name of PROTO_TARGETS) select(bindings, name, 'The binding document');
    } catch (error) {
      fail(`"bindings" is invalid. ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const host = value.host === undefined ? {} : value.host;
  if (!isRecord(host)) {
    return fail(`"host" must be an object; received ${show(host)}.`);
  }
  known(host, hostKeys, 'host.');
  return {
    target: defaultTarget,
    trustedHostTypes,
    minimumReact,
    outDir,
    project,
    components,
    bindings: bindings === undefined ? {} : (bindings as ExternBindingDocument),
    host: Object.fromEntries(
      hostKeys.map((key) => {
        const command = host[key] === undefined ? undefined : text(host[key], `host.${key}`);
        if (command !== undefined && !command.trim()) {
          fail(`"host.${key}" must contain a command.`);
        }
        return [key, command];
      })
    ) as ResolvedConfig['host'],
  };
}
