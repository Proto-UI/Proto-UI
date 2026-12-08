import {
  createDefaultConfig,
  loadCliConfig,
  mergeConfig,
  saveCliConfig,
} from '../config/project-config.js';
import { DEFAULT_ROOT_DIR, DEFAULT_STYLES_DIR, DEFAULT_STYLE_PRESET } from '../config/defaults.js';
import { getComponentEntry } from '../registry/components.js';
import { promptForStylesEnabled } from '../services/interactive.js';
import { preflightLegacyStylePreset, runLegacyStyleCommand } from '../services/legacy-styles.js';
import { ensureDir, relativeToCwd } from '../utils/fs.js';
import {
  isInteractiveDisabled,
  parseArgv,
  resolveBooleanOption,
  resolveStringOption,
} from '../utils/args.js';

export async function runInitCommand(argv: string[]): Promise<void> {
  const { options } = parseArgv(argv);
  const cwd = process.cwd();
  const rootDir = resolveStringOption(options, 'root-dir') ?? DEFAULT_ROOT_DIR;
  const { config: existingConfig, paths } = await loadCliConfig(cwd, rootDir);
  const stylesDir =
    resolveStringOption(options, 'styles-dir') ?? existingConfig?.stylesDir ?? DEFAULT_STYLES_DIR;
  const stylePreset = (
    resolveStringOption(options, 'prototypes') ??
    existingConfig?.styles?.preset ??
    DEFAULT_STYLE_PRESET
  ).toLowerCase();
  if (!['shadcn', 'brutalist'].includes(stylePreset)) {
    throw new Error(`unknown prototypes "${stylePreset}". supported: shadcn, brutalist`);
  }
  const interactive =
    !isInteractiveDisabled(options) &&
    process.stdin.isTTY &&
    process.stdout.isTTY &&
    options.y !== true &&
    options.yes !== true;

  const hasStyleOption = options.styles !== undefined || options.tailwind !== undefined;
  let stylesEnabled = hasStyleOption
    ? resolveBooleanOption(options, 'styles', true) &&
      resolveBooleanOption(options, 'tailwind', true)
    : (existingConfig?.styles?.enabled ?? true);

  if (interactive && !hasStyleOption) {
    stylesEnabled = await promptForStylesEnabled(stylesEnabled);
  }

  const nextConfig = createDefaultConfig({
    rootDir,
    stylesDir,
    stylesEnabled,
  });
  if (stylesEnabled) nextConfig.styles.preset = stylePreset;

  const mergedConfig = existingConfig ? mergeConfig(existingConfig, nextConfig) : nextConfig;
  const styleArgs = ['--styles-dir', stylesDir];
  if (stylesEnabled) {
    for (const componentId of Object.values(mergedConfig.components).flat()) {
      const requiredPreset = getComponentEntry(componentId)?.stylePreset;
      if (requiredPreset && requiredPreset !== stylePreset) {
        throw new Error(
          `${componentId} requires the ${requiredPreset} style preset, conflicting with the requested ${stylePreset} preset for ${relativeToCwd(paths.configPath, cwd)}. Keep a compatible preset, or re-run "proto-ui init" for this config with --no-styles and provide the required style tokens.`
        );
      }
    }
    await preflightLegacyStylePreset(stylePreset, styleArgs);
  }

  await ensureDir(paths.rootAbs);
  await ensureDir(paths.componentsDir);
  await ensureDir(paths.adaptersDir);
  await ensureDir(paths.prototypesDir);
  await saveCliConfig(paths, mergedConfig);

  console.log(`[proto-ui] init: wrote ${relativeToCwd(paths.configPath, cwd)}`);
  console.log(
    `[proto-ui] init: ensured ${relativeToCwd(paths.componentsDir, cwd)}, ${relativeToCwd(paths.adaptersDir, cwd)}, ${relativeToCwd(paths.prototypesDir, cwd)}`
  );

  if (stylesEnabled) {
    await runLegacyStyleCommand([stylePreset, ...styleArgs]);
  } else {
    console.log('[proto-ui] init: skipped style preset generation');
  }
}
