/** Declaration-only model of the existing socket-free inventory and plan module. */
export const READY_ROUTES: readonly string[];
export const BROWSER_SUITES: readonly string[];
export const SEARCH_BROWSER_SUITES: readonly string[];
export const PRODUCTION_BROWSER_SUITES: readonly string[];
export const PRODUCTION_BOOTSTRAP_NAVBAR_SUITE: string;
export const PRODUCTION_BUILT_NAVIGATION_SUITES: readonly string[];
export const LIQUID_ELEVATION_PRODUCTION_SUITE: string;
export const OPT_IN_PRODUCTION_BROWSER_OWNERS: Readonly<Record<string, string>>;
export const PRODUCTION_BROWSER_OWNERS: Readonly<Record<string, string>>;
export const BROWSER_SHARD_COUNT: number;
export const GENERAL_SHARD_COUNT: number;
export const BROWSER_SUITE_WEIGHT_SECONDS: Readonly<Record<string, number>>;
export function corepackInvocation(platform?: string): {
  executable: 'corepack' | 'corepack.cmd';
  shell: boolean;
};
export function discoverGeneralSuites(root?: string): string[];
export function discoverBrowserSuites(root?: string): string[];
export function assertBrowserInventory(
  discovered?: readonly string[],
  development?: readonly string[],
  production?: readonly string[]
): void;
export function generalShards(suites?: readonly string[], count?: number): string[][];
export function browserShards(suites?: readonly string[], count?: number): string[][];
export function selectGeneralShard(shard?: string, shards?: readonly string[][]): string[];
export function selectBrowserShard(shard?: string): string[];
export function createRuntimeTestPlan(
  rawArgs: string[],
  options?: { phase?: string; shard?: string }
): Array<{ needsServer: boolean; args: string[] }>;
