export {
  ConfigError,
  defineConfig,
  type ComponentConfig,
  type ExternBindingDocument,
  type ProtoConfig,
  type ProtoTarget,
} from './config.ts';
export type { FailureKind, UnitDiagnostic } from './compile.ts';
export { loadProject, type Project, type Unit } from './project.ts';
export { build, type BuildResult, type RemovedOutput, type UnitResult } from './session.ts';
export { watch, type WatchEvent, type WatchOptions, type Watcher } from './watch.ts';
