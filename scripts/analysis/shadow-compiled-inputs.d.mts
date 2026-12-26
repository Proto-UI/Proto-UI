import type { Metafile, Plugin } from 'esbuild';
export declare function shadowCompiledPlugin(): Plugin;
export declare function assertShadowCompiledInputs(inputs: Metafile['inputs']): void;
export declare function prepareShadowCompiledPlugin(): Promise<Plugin>;
