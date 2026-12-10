const BOOLEAN_OPTIONS = new Set(['help', 'yes', 'styles', 'tailwind', 'interactive', 'install']);

function parseBooleanOptionValue(key: string, raw: string): boolean {
  const normalized = raw.toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  throw new Error(`option --${key} requires a boolean value ("true" or "false")`);
}

export function parseArgv(argv: string[]): {
  options: Record<string, string | boolean>;
  positionals: string[];
  positionalIndices: number[];
} {
  const options: Record<string, string | boolean> = {};
  const positionals: string[] = [];
  const positionalIndices: number[] = [];
  let stop = false;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];

    if (stop) {
      positionals.push(token);
      positionalIndices.push(i);
      continue;
    }

    if (token === '--') {
      stop = true;
      continue;
    }

    if (token.startsWith('--no-')) {
      const eqIndex = token.indexOf('=');
      if (eqIndex !== -1) {
        const key = token.slice(5, eqIndex);
        throw new Error(`option --no-${key} does not accept a value`);
      }
      options[token.slice(5)] = false;
      continue;
    }

    if (token.startsWith('--')) {
      const eqIndex = token.indexOf('=');
      if (eqIndex !== -1) {
        const key = token.slice(2, eqIndex);
        const value = token.slice(eqIndex + 1);
        options[key] = BOOLEAN_OPTIONS.has(key) ? parseBooleanOptionValue(key, value) : value;
        continue;
      }

      const key = token.slice(2);
      const next = argv[i + 1];
      if (!BOOLEAN_OPTIONS.has(key) && next !== undefined && !next.startsWith('-')) {
        options[key] = next;
        i += 1;
      } else {
        options[key] = true;
      }
      continue;
    }

    if (token.startsWith('-') && token.length > 1) {
      const flags = token.slice(1).split('');
      for (const flag of flags) options[flag] = true;
      continue;
    }

    positionals.push(token);
    positionalIndices.push(i);
  }

  return { options, positionals, positionalIndices };
}

export function isHelpToken(token: string): boolean {
  return token === '--help' || token === '-h' || token === '-help' || token === 'help';
}

export function isInteractiveDisabled(options: Record<string, string | boolean>): boolean {
  return options.interactive === false || process.env.CI === 'true' || process.env.CI === '1';
}

export function resolveBooleanOption(
  options: Record<string, string | boolean>,
  key: string,
  fallback = false
): boolean {
  if (Object.hasOwn(options, key) && typeof options[key] === 'boolean') {
    return options[key] as boolean;
  }
  return fallback;
}

export function resolveStringOption(
  options: Record<string, string | boolean>,
  key: string
): string | undefined {
  if (!Object.hasOwn(options, key)) return undefined;
  const value = options[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`option --${key} requires a non-empty value`);
  }
  return value;
}
