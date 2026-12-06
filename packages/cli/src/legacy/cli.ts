import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

import {
  DEFAULT_THEME_NAME,
  DEFAULT_THEME_IMPORT,
  DEFAULT_TOKENS_IMPORT,
  SHADCN_STYLE_TOKENS,
  SHADCN_THEME_CSS,
  BRUTALIST_STYLE_TOKENS,
  BRUTALIST_THEME_CSS,
} from './type.js';
import {
  renderPrefixedThemeCss,
  renderProtoStyleEntryCss,
  renderProtoStyleTokenCss,
} from '../services/proto-style-css.js';
import {
  collectProtoStyleTokens,
  collectProtoShadowStyleTokenUsage,
} from '../services/prototype-style-tokens.js';
import { generateShadowStyleOutputs, shadowOutputPath } from '../services/shadow-style-output.js';

export async function run(argv: string[]): Promise<void> {
  const [command, ...rest] = argv;
  if (!command) return;

  if (command === 'tokens') {
    await runGenerateTokens(rest);
    return;
  }

  if (command === 'tailwindcss') {
    throw new Error('The tailwindcss command has been removed. Use `proto-ui style` instead.');
  }

  if (command === 'style') {
    await runGenerateStyleCss(rest);
    return;
  }

  if (command === 'theme') {
    await runGenerateTheme(rest);
    return;
  }

  await runPreset(command, rest);
}

function presetOutputPaths(themeName: string, options: Record<string, string>) {
  const stylesDir = options['styles-dir'] ?? './src/styles';
  return {
    stylesDir,
    tokensOut: path.join(stylesDir, options['tokens-file'] ?? 'proto-ui-tokens.generated.css'),
    themeOut: path.join(stylesDir, options['theme-file'] ?? `${themeName}-theme.css`),
    styleOut: path.join(
      stylesDir,
      options['style-file'] ?? options['tailwind-file'] ?? 'proto-ui-style.css'
    ),
  };
}

export async function preflightPresetOutputs(themeName: string, args: string[]): Promise<void> {
  const { tokensOut, themeOut, styleOut } = presetOutputPaths(themeName, parseOptions(args));
  for (const output of [tokensOut, themeOut, styleOut]) {
    const outputFile = path.resolve(output);
    try {
      // Ordinary style writes follow symlinks to writable regular files.
      if (!(await fs.stat(outputFile)).isFile()) {
        throw new Error(`Preset style output must be a regular file: ${outputFile}`);
      }
      await fs.access(outputFile, fs.constants.W_OK);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      await preflightMissingPresetOutput(outputFile);
    }
  }
}

async function preflightMissingPresetOutput(outputFile: string): Promise<void> {
  try {
    // A dangling output link can write through to a different parent.
    await fs.lstat(outputFile);
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  for (let directory = path.dirname(outputFile); ; directory = path.dirname(directory)) {
    try {
      await fs.access(directory, fs.constants.W_OK | fs.constants.X_OK);
      return;
    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code !== 'ENOENT' ||
        path.dirname(directory) === directory
      )
        throw error;
    }
  }
}

async function runPreset(themeName: string, args: string[]): Promise<void> {
  const shadowPath = shadowOutputPath(args);
  const options = parseOptions(args);
  const normalizedTheme = themeName.toLowerCase();
  if (normalizedTheme !== DEFAULT_THEME_NAME && normalizedTheme !== 'brutalist') {
    throw new Error(
      `unsupported theme "${themeName}". currently supported: ${DEFAULT_THEME_NAME}, brutalist.`
    );
  }
  const { stylesDir, tokensOut, themeOut, styleOut } = presetOutputPaths(normalizedTheme, options);

  const tokensOutputFile = path.resolve(process.cwd(), tokensOut);
  const presetTokens =
    normalizedTheme === 'brutalist' ? BRUTALIST_STYLE_TOKENS : SHADCN_STYLE_TOKENS;
  if (shadowPath) {
    const styleAbs = path.resolve(styleOut);
    const themeAbs = path.resolve(themeOut);
    await generateShadowStyleOutputs({
      shadowPath,
      cssPath: tokensOutputFile,
      tokens: async () => presetTokens,
      additional: [
        {
          path: themeAbs,
          content: renderPrefixedThemeCss(
            normalizedTheme === 'brutalist' ? BRUTALIST_THEME_CSS : SHADCN_THEME_CSS
          ),
        },
        {
          path: styleAbs,
          content: renderProtoStyleEntryCss({
            themeImport: toCssImportPath(styleAbs, themeAbs),
            tokensImport: toCssImportPath(styleAbs, tokensOutputFile),
          }),
        },
      ],
    });
    return;
  }
  await ensureDirectory(tokensOutputFile);
  await fs.writeFile(tokensOutputFile, renderTokenCss(presetTokens), 'utf8');
  console.log(`[proto-ui] tokens(preset): wrote ${relativeToCwd(tokensOutputFile)}`);

  await runGenerateTheme([normalizedTheme, '--out', themeOut]);

  const styleAbs = path.resolve(process.cwd(), styleOut);
  const themeImport = toCssImportPath(styleAbs, path.resolve(process.cwd(), themeOut));
  const tokensImport = toCssImportPath(styleAbs, path.resolve(process.cwd(), tokensOut));

  await runGenerateStyleCss([
    '--out',
    styleOut,
    '--theme-import',
    themeImport,
    '--tokens-import',
    tokensImport,
  ]);

  console.log(
    `[proto-ui] setup(${normalizedTheme}): completed tokens + theme + proto-ui style in ${stylesDir}`
  );
}

async function runGenerateTokens(args: string[]): Promise<void> {
  const shadowPath = shadowOutputPath(args);
  const options = parseOptions(args);
  const input = requiredOption(options, 'input');
  const outFile = requiredOption(options, 'out');
  const root = path.resolve(process.cwd(), input);
  const outputFile = path.resolve(process.cwd(), outFile);

  if (shadowPath) {
    await generateShadowStyleOutputs({
      shadowPath,
      cssPath: outputFile,
      tokens: async () =>
        (await collectProtoShadowStyleTokenUsage(root)) as {
          tokens: readonly string[];
          rootTokens: readonly string[];
          templateTokens: readonly string[];
        },
    });
    return;
  }

  const tokens = await collectProtoStyleTokens(root);
  const css = renderTokenCss(tokens);
  await ensureDirectory(outputFile);
  await fs.writeFile(outputFile, css, 'utf8');
  console.log(`[proto-ui] tokens: wrote ${tokens.length} tokens -> ${relativeToCwd(outputFile)}`);
}

async function runGenerateStyleCss(args: string[]): Promise<void> {
  const options = parseOptions(args);
  const outFile = requiredOption(options, 'out');
  const themeImport = options['theme-import'] ?? DEFAULT_THEME_IMPORT;
  const tokensImport = options['tokens-import'] ?? DEFAULT_TOKENS_IMPORT;
  const outputFile = path.resolve(process.cwd(), outFile);
  const css = renderProtoStyleEntryCss({ themeImport, tokensImport });

  await ensureDirectory(outputFile);
  await fs.writeFile(outputFile, css, 'utf8');
  console.log(`[proto-ui] style: wrote ${relativeToCwd(outputFile)}`);
}

async function runGenerateTheme(args: string[]): Promise<void> {
  const [name, ...rest] = args;
  if (!name || name.startsWith('-')) {
    throw new Error(
      'theme name is required. Example: proto-ui theme shadcn --out ./src/styles/shadcn-theme.css'
    );
  }

  const options = parseOptions(rest);
  const outFile = requiredOption(options, 'out');
  const outputFile = path.resolve(process.cwd(), outFile);
  const normalizedName = name.toLowerCase();

  let css = '';
  if (normalizedName === DEFAULT_THEME_NAME) {
    css = renderPrefixedThemeCss(SHADCN_THEME_CSS);
  } else if (normalizedName === 'brutalist') {
    css = renderPrefixedThemeCss(BRUTALIST_THEME_CSS);
  } else {
    throw new Error(
      `unsupported theme "${name}". currently supported: ${DEFAULT_THEME_NAME}, brutalist.`
    );
  }

  await ensureDirectory(outputFile);
  await fs.writeFile(outputFile, css, 'utf8');
  console.log(`[proto-ui] theme(${normalizedName}): wrote ${relativeToCwd(outputFile)}`);
}

function parseOptions(args: string[]): Record<string, string> {
  const options: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = args[i + 1];
    if (!next || next.startsWith('--')) {
      options[key] = 'true';
      continue;
    }
    options[key] = next;
    i += 1;
  }
  return options;
}

function requiredOption(options: Record<string, string>, key: string): string {
  const value = options[key];
  if (!value) throw new Error(`missing required option: --${key}`);
  return value;
}

async function ensureDirectory(filePath: string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
}

function relativeToCwd(filePath: string): string {
  return path.relative(process.cwd(), filePath) || '.';
}

function toCssImportPath(fromFile: string, toFile: string): string {
  const fromDir = path.dirname(fromFile);
  const relative = path.relative(fromDir, toFile).replace(/\\/g, '/');
  if (relative.startsWith('.')) return relative;
  return `./${relative}`;
}

function renderTokenCss(tokens: readonly string[]): string {
  return renderProtoStyleTokenCss([...tokens]);
}
