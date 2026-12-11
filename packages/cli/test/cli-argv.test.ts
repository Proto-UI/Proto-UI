// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { run } from '../src/index';
import { isInteractiveDisabled, parseArgv } from '../src/utils/args';

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function runInDir(dir: string, argv: string[]): Promise<void> {
  const previous = process.cwd();
  process.chdir(dir);
  try {
    await run(argv);
  } finally {
    process.chdir(previous);
  }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('CLI argument parsing', () => {
  it('supports --key=value for style, tokens, theme, and preset commands', async () => {
    const dir = await makeTempDir('pui-argv-eq-');
    await fs.mkdir(path.join(dir, 'a'));
    await fs.writeFile(path.join(dir, 'a/sample.ts'), `const s = tw('p-2 bg-primary');\n`, 'utf8');

    await runInDir(dir, ['style', '--out=./x.css']);
    expect(await fs.readFile(path.join(dir, 'x.css'), 'utf8')).toContain('@layer theme, proto-ui;');

    await runInDir(dir, ['tokens', '--input=./a', '--out=./b.css']);
    const tokensCss = await fs.readFile(path.join(dir, 'b.css'), 'utf8');
    expect(tokensCss).toContain('[data-pui-style~="p-2"]');
    expect(tokensCss).toContain('[data-pui-style~="bg-primary"]');

    await runInDir(dir, ['theme', 'shadcn', '--out=./t.css']);
    expect(await fs.readFile(path.join(dir, 't.css'), 'utf8')).toContain('--pui-background');

    await runInDir(dir, ['shadcn', '--styles-dir=./custom-styles']);
    expect(await fs.readFile(path.join(dir, 'custom-styles/proto-ui-style.css'), 'utf8')).toContain(
      '@layer theme, proto-ui;'
    );
  });

  it('rejects valueless legacy style options cleanly without creating ./true', async () => {
    const dir = await makeTempDir('pui-argv-missing-val-');
    await fs.mkdir(path.join(dir, 'a'));
    await fs.writeFile(path.join(dir, 'a/sample.ts'), `const s = tw('p-2');\n`, 'utf8');

    await expect(runInDir(dir, ['style', '--out'])).rejects.toThrow(/--out/);
    await expect(fs.access(path.join(dir, 'true'))).rejects.toMatchObject({ code: 'ENOENT' });

    await expect(runInDir(dir, ['style', '--out='])).rejects.toThrow(/--out/);

    await expect(runInDir(dir, ['tokens', '--input=./a', '--out'])).rejects.toThrow(/--out/);
    await expect(fs.access(path.join(dir, 'true'))).rejects.toMatchObject({ code: 'ENOENT' });

    await expect(runInDir(dir, ['shadcn', '--styles-dir'])).rejects.toThrow(/--styles-dir/);
    await expect(fs.access(path.join(dir, 'true'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('preserves leading flags before init, add, and legacy style commands', async () => {
    const dir = await makeTempDir('pui-argv-leading-');
    await fs.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'pui-argv-leading',
        private: true,
        dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
      }),
      'utf8'
    );

    await runInDir(dir, ['--no-styles', '--no-interactive', 'init']);
    const config = JSON.parse(await fs.readFile(path.join(dir, 'proto-ui/config.json'), 'utf8'));
    expect(config.styles).toEqual({ enabled: false, preset: null });
    await expect(fs.access(path.join(dir, 'src/styles'))).rejects.toMatchObject({ code: 'ENOENT' });

    await runInDir(dir, ['--no-install', 'add', 'react', 'shadcn-button']);
    const reactIndex = await fs.readFile(
      path.join(dir, 'proto-ui/components/react/index.js'),
      'utf8'
    );
    expect(reactIndex).toContain('export const ShadcnButton = adapt(shadcnButton);');

    await runInDir(dir, ['--out=./leading.css', 'style']);
    expect(await fs.readFile(path.join(dir, 'leading.css'), 'utf8')).toContain(
      '@layer theme, proto-ui;'
    );
  });

  it('removes only the command positional token when an option value matches the command name', async () => {
    const dir = await makeTempDir('pui-argv-same-name-');
    await runInDir(dir, ['--root-dir', 'init', 'init', '--no-interactive', '--no-styles']);
    const config = JSON.parse(await fs.readFile(path.join(dir, 'init/config.json'), 'utf8'));
    expect(config.rootDir).toBe('init');
    expect(config.styles).toEqual({ enabled: false, preset: null });
  });

  it('rejects valueless string options in init and add without crashing with TypeError', async () => {
    const dir = await makeTempDir('pui-argv-init-missing-');
    await fs.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'pui-argv-init-missing',
        private: true,
        dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
      }),
      'utf8'
    );

    for (const argv of [
      ['init', '--no-interactive', '--prototypes'],
      ['init', '--no-interactive', '--prototypes='],
      ['init', '--no-interactive', '--root-dir'],
      ['init', '--no-interactive', '--styles-dir'],
    ]) {
      let caught: unknown;
      try {
        await runInDir(dir, argv);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(caught).not.toBeInstanceOf(TypeError);
      expect((caught as Error).message).toMatch(/requires a .*value/);
    }

    let addCaught: unknown;
    try {
      await runInDir(dir, ['add', 'react', 'shadcn-button', '--no-install', '--root-dir']);
    } catch (err) {
      addCaught = err;
    }
    expect(addCaught).toBeInstanceOf(Error);
    expect(addCaught).not.toBeInstanceOf(TypeError);
    expect((addCaught as Error).message).toMatch(/--root-dir/);
  });

  it('does not consume positional commands or arguments after positive boolean flags', async () => {
    expect(parseArgv(['--yes', 'init'])).toEqual({
      options: { yes: true },
      positionals: ['init'],
      positionalIndices: [1],
    });
    expect(parseArgv(['--no-interactive', '--styles', 'init'])).toEqual({
      options: { interactive: false, styles: true },
      positionals: ['init'],
      positionalIndices: [2],
    });
    expect(parseArgv(['add', '--help', 'react', 'shadcn-button'])).toEqual({
      options: { help: true },
      positionals: ['add', 'react', 'shadcn-button'],
      positionalIndices: [0, 2, 3],
    });

    const dir = await makeTempDir('pui-argv-bool-pos-');
    await fs.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'pui-argv-bool-pos',
        private: true,
        dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
      }),
      'utf8'
    );

    await runInDir(dir, ['--yes', '--no-styles', 'init']);
    const config = JSON.parse(await fs.readFile(path.join(dir, 'proto-ui/config.json'), 'utf8'));
    expect(config.styles).toEqual({ enabled: false, preset: null });

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await runInDir(dir, ['add', '--help', 'react', 'shadcn-button']);
      expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('proto-ui add'));
    } finally {
      logSpy.mockRestore();
    }
  });

  it('parses --<bool>=true|false as booleans and applies them in init and add', async () => {
    expect(
      parseArgv([
        '--styles=false',
        '--install=false',
        '--interactive=false',
        '--yes=true',
        '--help=FALSE',
        '--tailwind=TRUE',
      ]).options
    ).toEqual({
      styles: false,
      install: false,
      interactive: false,
      yes: true,
      help: false,
      tailwind: true,
    });
    expect(parseArgv(['style', '--out=false']).options).toEqual({ out: 'false' });

    vi.stubEnv('CI', '');
    try {
      expect(isInteractiveDisabled(parseArgv(['--interactive=false']).options)).toBe(true);
      expect(isInteractiveDisabled(parseArgv(['--interactive=true']).options)).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }

    const dir = await makeTempDir('pui-argv-bool-eq-');
    await fs.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'pui-argv-bool-eq',
        private: true,
        dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
      }),
      'utf8'
    );

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await runInDir(dir, ['init', '--styles=false', '--interactive=false']);
      const config = JSON.parse(await fs.readFile(path.join(dir, 'proto-ui/config.json'), 'utf8'));
      expect(config.styles).toEqual({ enabled: false, preset: null });
      await expect(fs.access(path.join(dir, 'src/styles'))).rejects.toMatchObject({
        code: 'ENOENT',
      });

      await runInDir(dir, [
        'add',
        'react',
        'shadcn-button',
        '--install=false',
        '--interactive=false',
      ]);
      const reactIndex = await fs.readFile(
        path.join(dir, 'proto-ui/components/react/index.js'),
        'utf8'
      );
      expect(reactIndex).toContain('export const ShadcnButton = adapt(shadcnButton);');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('rejects invalid values on --<bool>=<value> before mutating project files', async () => {
    expect(() => parseArgv(['init', '--styles=maybe'])).toThrow(/--styles.*boolean/);
    expect(() => parseArgv(['init', '--styles='])).toThrow(/--styles.*boolean/);
    expect(() => parseArgv(['add', '--install=0'])).toThrow(/--install.*boolean/);

    const dir = await makeTempDir('pui-argv-bool-invalid-');
    await expect(runInDir(dir, ['init', '--styles=maybe', '--no-interactive'])).rejects.toThrow(
      /--styles.*boolean/
    );
    await expect(fs.access(path.join(dir, 'proto-ui/config.json'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('rejects values attached to negated --no-<flag>=<value> options', async () => {
    expect(() => parseArgv(['init', '--no-styles=false'])).toThrow(
      /--no-styles does not accept a value/
    );
    expect(() => parseArgv(['init', '--no-styles=true'])).toThrow(
      /--no-styles does not accept a value/
    );
    expect(() => parseArgv(['add', '--no-install='])).toThrow(
      /--no-install does not accept a value/
    );

    const dir = await makeTempDir('pui-argv-no-flag-eq-');
    await expect(runInDir(dir, ['init', '--no-styles=false', '--no-interactive'])).rejects.toThrow(
      /--no-styles does not accept a value/
    );
    await expect(fs.access(path.join(dir, 'proto-ui/config.json'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });
});
