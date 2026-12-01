// @vitest-environment node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runAddCommand } from '../src/commands/add';
import {
  assertRequiredProtoUiRelease,
  canRestoreProjectDependencies,
  CLI_RELEASE_VERSION,
  detectPackageManager,
} from '../src/services/package-manager';

vi.mock('node:child_process', () => ({ spawnSync: vi.fn() }));

const adapter = '@proto.ui/adapter-react';
const prototype = '@proto.ui/prototypes-shadcn';
const roots: string[] = [];

function project(manifest: Record<string, unknown>) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'pui-release-admission-'));
  roots.push(cwd);
  fs.writeFileSync(path.join(cwd, 'package.json'), JSON.stringify(manifest));
  return {
    cwd,
    check: () =>
      assertRequiredProtoUiRelease({
        cwd,
        projectPkg: manifest,
        requiredPackages: [adapter, prototype],
        packageManager: 'npm',
      }),
    install: (name: string, metadata: unknown) => {
      const directory = path.join(cwd, 'node_modules', name);
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify(metadata));
      return directory;
    },
  };
}

function initializedProject(manifest: Record<string, unknown>) {
  const fixture = project(manifest);
  const configPath = path.join(fixture.cwd, 'proto-ui/config.json');
  const config = JSON.stringify({
    version: 1,
    rootDir: 'proto-ui',
    stylesDir: 'src/styles',
    styles: { enabled: false, preset: null },
    adapters: {},
    components: {},
  });
  fs.mkdirSync(path.dirname(configPath));
  fs.writeFileSync(configPath, config);
  return { ...fixture, configPath, config };
}

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('package manager detection', () => {
  it('inherits pnpm from a workspace when the app has no local lockfile', async () => {
    const { cwd } = project({});
    const app = path.join(cwd, 'apps/site');
    fs.mkdirSync(app, { recursive: true });
    fs.writeFileSync(path.join(cwd, 'pnpm-workspace.yaml'), "packages:\n  - 'apps/*'\n");
    fs.writeFileSync(path.join(cwd, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
    expect(await detectPackageManager(app)).toBe('pnpm');
  });

  it('keeps npm when only an unrelated parent pnpm lockfile exists', async () => {
    const { cwd } = project({});
    const app = path.join(cwd, 'app');
    fs.mkdirSync(app);
    fs.writeFileSync(path.join(cwd, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
    expect(await detectPackageManager(app)).toBe('npm');
  });

  it.each(['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock'])(
    'stops pnpm inheritance at a nearer %s',
    async (lockfile) => {
      const { cwd } = project({});
      const nearer = path.join(cwd, 'other');
      const app = path.join(nearer, 'site');
      fs.mkdirSync(app, { recursive: true });
      fs.writeFileSync(path.join(cwd, 'pnpm-workspace.yaml'), "packages:\n  - 'apps/*'\n");
      fs.writeFileSync(path.join(nearer, lockfile), '');
      expect(await detectPackageManager(nearer)).toBe(lockfile === 'yarn.lock' ? 'yarn' : 'npm');
      expect(await detectPackageManager(app)).toBe('npm');
    }
  );

  it('keeps a nearer explicit npm project independent before it has a lockfile', async () => {
    const { cwd } = project({});
    const nearer = path.join(cwd, 'other');
    const app = path.join(nearer, 'site');
    fs.mkdirSync(app, { recursive: true });
    fs.writeFileSync(path.join(cwd, 'pnpm-workspace.yaml'), "packages:\n  - 'apps/*'\n");
    fs.writeFileSync(
      path.join(nearer, 'package.json'),
      JSON.stringify({ packageManager: 'npm@11.19.0' })
    );
    expect(await detectPackageManager(nearer)).toBe('npm');
    expect(await detectPackageManager(app)).toBe('npm');
  });

  it.each([
    ['apps/site', 'yarn'],
    ['tools/independent', 'npm'],
  ] as const)('checks Yarn workspace membership for %s', async (location, expected) => {
    const { cwd } = project({ packageManager: 'yarn@4.9.4', workspaces: ['apps/*'] });
    const app = path.join(cwd, location);
    fs.mkdirSync(app, { recursive: true });
    fs.writeFileSync(path.join(cwd, 'yarn.lock'), '');
    const stdout = '{"location":".","name":"root"}\n{"location":"apps/site","name":"site"}\n';
    vi.mocked(spawnSync).mockReturnValueOnce({
      pid: 0,
      status: 0,
      signal: null,
      output: [null, stdout, null],
      stdout,
      stderr: '',
    });
    expect(await detectPackageManager(app)).toBe(expected);
    expect(spawnSync).toHaveBeenLastCalledWith(
      'yarn',
      ['workspaces', 'list', '--json'],
      expect.objectContaining({ cwd })
    );
  });

  it('does not query Yarn across a nearer explicit npm declaration', async () => {
    const { cwd } = project({ packageManager: 'yarn@4.9.4', workspaces: ['apps/*'] });
    const app = path.join(cwd, 'apps/site');
    fs.mkdirSync(app, { recursive: true });
    fs.writeFileSync(path.join(cwd, 'yarn.lock'), '');
    fs.writeFileSync(
      path.join(app, 'package.json'),
      JSON.stringify({ packageManager: 'npm@11.19.0' })
    );
    const before = vi.mocked(spawnSync).mock.calls.length;
    expect(await detectPackageManager(app)).toBe('npm');
    expect(spawnSync).toHaveBeenCalledTimes(before);
  });

  it.each([false, true])(
    'preserves generation-only behavior when a Yarn membership query fails (noInstall=%s)',
    async (noInstall) => {
      const { cwd } = project({ packageManager: 'yarn@4.9.4', workspaces: ['apps/*'] });
      const app = path.join(cwd, 'apps/site');
      fs.mkdirSync(app, { recursive: true });
      fs.writeFileSync(path.join(cwd, 'yarn.lock'), '');
      vi.mocked(spawnSync).mockReturnValueOnce({
        pid: 0,
        status: 1,
        signal: null,
        output: [],
        stdout: '',
        stderr: '',
      });
      const detection = detectPackageManager(app, { noInstall });
      if (noInstall) {
        await expect(detection).resolves.toBe('npm');
      } else {
        await expect(detection).rejects.toThrow('Could not verify Yarn workspace membership');
      }
    }
  );
});

it.each([
  ['"node-modules"', true],
  ['"pnpm"', true],
  ['"pnp"', false],
  ['{"type":"log","data":"undefined"}', false],
  ['{"type":"log","data":"node-modules"}', false],
] as const)('checks Yarn nodeLinker output %s before restoring packages', (linker, expected) => {
  const cwd = project({}).cwd;
  const stdout = `${linker}\n`;
  vi.mocked(spawnSync).mockReturnValueOnce({
    pid: 0,
    status: 0,
    signal: null,
    output: [null, stdout, null],
    stdout,
    stderr: '',
  });
  expect(canRestoreProjectDependencies('yarn', cwd)).toBe(expected);
  expect(spawnSync).toHaveBeenLastCalledWith(
    'yarn',
    ['config', 'get', 'nodeLinker', '--json'],
    expect.objectContaining({ cwd })
  );
});

it.each(['missing', 'installed'] as const)(
  'rejects a successful exact add if a previously %s required package is omitted',
  async (before) => {
    const webAdapter = '@proto.ui/adapter-web-component';
    const manifest = { devDependencies: { [webAdapter]: CLI_RELEASE_VERSION } };
    const fixture = initializedProject(manifest);
    if (before === 'installed') {
      fixture.install(webAdapter, { name: webAdapter, version: CLI_RELEASE_VERSION });
    }
    vi.mocked(spawnSync).mockImplementationOnce((command, args) => {
      expect(command).toBe('npm');
      expect(args).toEqual([
        'install',
        '--save',
        '--save-exact',
        `${prototype}@${CLI_RELEASE_VERSION}`,
      ]);
      fs.rmSync(path.join(fixture.cwd, 'node_modules', webAdapter), {
        recursive: true,
        force: true,
      });
      fixture.install(prototype, { name: prototype, version: CLI_RELEASE_VERSION });
      fs.writeFileSync(
        path.join(fixture.cwd, 'package.json'),
        JSON.stringify({ ...manifest, dependencies: { [prototype]: CLI_RELEASE_VERSION } })
      );
      return { pid: 0, status: 0, signal: null, output: [], stdout: '', stderr: '' };
    });
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(fixture.cwd);
    try {
      await expect(runAddCommand(['wc', 'shadcn-button'])).rejects.toThrow(
        `still missing after npm install: ${webAdapter}`
      );
      expect(fs.readFileSync(fixture.configPath, 'utf8')).toBe(fixture.config);
      expect(fs.existsSync(path.join(fixture.cwd, 'proto-ui/components/index.js'))).toBe(false);
    } finally {
      cwd.mockRestore();
    }
  }
);

it.each([
  ['dry-run', 'were not declared in package.json after npm install'],
  ['package-lock-only', 'are still missing after npm install'],
] as const)(
  'rejects a successful exact npm add in %s mode before generating',
  async (mode, error) => {
    const webAdapter = '@proto.ui/adapter-web-component';
    const fixture = initializedProject({});
    vi.mocked(spawnSync).mockImplementationOnce((command, args) => {
      expect(command).toBe('npm');
      expect(args).toEqual([
        'install',
        '--save',
        '--save-exact',
        `${webAdapter}@${CLI_RELEASE_VERSION}`,
        `${prototype}@${CLI_RELEASE_VERSION}`,
      ]);
      if (mode === 'package-lock-only') {
        fs.writeFileSync(
          path.join(fixture.cwd, 'package.json'),
          JSON.stringify({
            dependencies: { [webAdapter]: CLI_RELEASE_VERSION, [prototype]: CLI_RELEASE_VERSION },
          })
        );
      }
      return { pid: 0, status: 0, signal: null, output: [], stdout: '', stderr: '' };
    });
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(fixture.cwd);
    try {
      await expect(runAddCommand(['wc', 'shadcn-button'])).rejects.toThrow(error);
      expect(fs.readFileSync(fixture.configPath, 'utf8')).toBe(fixture.config);
      expect(fs.existsSync(path.join(fixture.cwd, 'proto-ui/components/index.js'))).toBe(false);
    } finally {
      cwd.mockRestore();
    }
  }
);

describe('required official package release admission', () => {
  it('requires durable declarations for installed official packages after an add', () => {
    const fixture = project({});
    fixture.install(adapter, { name: adapter, version: CLI_RELEASE_VERSION });
    fixture.install(prototype, { name: prototype, version: CLI_RELEASE_VERSION });
    expect(() =>
      assertRequiredProtoUiRelease({
        cwd: fixture.cwd,
        projectPkg: {},
        requiredPackages: [adapter, prototype],
        packageManager: 'pnpm',
        afterInstall: true,
      })
    ).toThrow(`were not declared in package.json after pnpm install: ${adapter}, ${prototype}`);
  });

  it('preserves exact declarations before first install and missing-package planning', () => {
    const fixture = project({ dependencies: { [adapter]: CLI_RELEASE_VERSION, react: '^19' } });
    const before = fs.readFileSync(path.join(fixture.cwd, 'package.json'), 'utf8');
    expect(fixture.check).not.toThrow();
    expect(fs.readFileSync(path.join(fixture.cwd, 'package.json'), 'utf8')).toBe(before);
    expect(fs.existsSync(path.join(fixture.cwd, 'node_modules'))).toBe(false);
  });

  it.each(['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'])(
    'rejects a different release in %s even before installation',
    (field) => {
      const fixture = project({ [field]: { [adapter]: '0.2.0' } });
      expect(fixture.check).toThrow(`${field} declares "0.2.0"`);
      expect(fixture.check).toThrow(
        `npm install --save --save-exact ${adapter}@${CLI_RELEASE_VERSION}`
      );
    }
  );

  it.each(['next', 'latest', '*', `^${CLI_RELEASE_VERSION}`, `>=${CLI_RELEASE_VERSION}`, 42, null])(
    'rejects a non-exact declaration %s even with a matching installed version',
    (value) => {
      const fixture = project({ dependencies: { [adapter]: value } });
      fixture.install(adapter, { name: adapter, version: CLI_RELEASE_VERSION });
      expect(fixture.check).toThrow('release mismatch');
    }
  );

  it('does not hide a conflicting duplicate dependency behind the first matching declaration', () => {
    const fixture = project({
      dependencies: { [adapter]: CLI_RELEASE_VERSION },
      devDependencies: { [adapter]: '0.2.0' },
    });
    expect(fixture.check).toThrow('devDependencies declares "0.2.0"');
  });

  it('rejects stale installed metadata despite an exact updated declaration', () => {
    const fixture = project({ dependencies: { [adapter]: CLI_RELEASE_VERSION } });
    fixture.install(adapter, { name: adapter, version: '0.2.0' });
    expect(fixture.check).toThrow('installed identity is "@proto.ui/adapter-react"@"0.2.0"');
  });

  it.each([
    'file:../candidate.tgz',
    'link:../candidate',
    'workspace:*',
    `npm:${adapter}@${CLI_RELEASE_VERSION}`,
  ])('accepts %s only with the actual matching package identity', (specifier) => {
    const fixture = project({ dependencies: { [adapter]: specifier } });
    expect(fixture.check).toThrow('no installed package identity');
    const directory = fixture.install(adapter, {
      name: adapter,
      version: CLI_RELEASE_VERSION,
      exports: {},
    });
    // Admission must not execute package code or require an exported metadata path.
    fs.writeFileSync(path.join(directory, 'index.js'), 'throw new Error("must not execute");');
    expect(fixture.check).not.toThrow();
  });

  it.each([
    ['file:../candidate.tgz', { name: '@unrelated/adapter', version: CLI_RELEASE_VERSION }],
    ['file:../candidate.tgz', { name: adapter, version: '0.2.0' }],
    [
      `npm:${adapter}@${CLI_RELEASE_VERSION}`,
      { name: '@unrelated/adapter', version: CLI_RELEASE_VERSION },
    ],
    [`npm:${adapter}@${CLI_RELEASE_VERSION}`, { name: adapter, version: '0.2.0' }],
  ])('rejects a misleading installed identity for %s', (specifier, metadata) => {
    const fixture = project({ dependencies: { [adapter]: specifier } });
    fixture.install(adapter, metadata);
    expect(fixture.check).toThrow('installed identity');
  });

  it.each([
    `npm:@unrelated/adapter@${CLI_RELEASE_VERSION}`,
    `npm:${adapter}@next`,
    `npm:${adapter}@0.2.0`,
  ])('does not admit the alias %s through matching installed metadata', (specifier) => {
    const fixture = project({ dependencies: { [adapter]: specifier } });
    fixture.install(adapter, { name: adapter, version: CLI_RELEASE_VERSION });
    expect(fixture.check).toThrow('release mismatch');
  });

  it.each([null, [], { name: adapter }, 'invalid'])(
    'rejects invalid installed metadata %s',
    (metadata) => {
      const fixture = project({ dependencies: { [adapter]: CLI_RELEASE_VERSION } });
      fixture.install(adapter, metadata);
      expect(fixture.check).toThrow('release mismatch');
    }
  );

  it('ignores unrelated framework and Proto UI packages outside this required consumer', () => {
    const fixture = project({
      dependencies: { [adapter]: CLI_RELEASE_VERSION, react: '^18', '@proto.ui/cli': '0.2.0' },
    });
    expect(fixture.check).not.toThrow();
  });

  it('reads a hoisted local package from a consumer ancestor without requiring package exports', () => {
    const manifest = { dependencies: { [adapter]: 'workspace:*' } };
    const fixture = project(manifest);
    fixture.install(adapter, { name: adapter, version: CLI_RELEASE_VERSION, exports: {} });
    const child = path.join(fixture.cwd, 'apps', 'consumer');
    fs.mkdirSync(child, { recursive: true });
    fs.writeFileSync(path.join(child, 'package.json'), JSON.stringify(manifest));
    expect(() =>
      assertRequiredProtoUiRelease({
        cwd: child,
        projectPkg: manifest,
        requiredPackages: [adapter],
        packageManager: 'pnpm',
      })
    ).not.toThrow();
  });

  it('reads the actual metadata behind a local package symlink', () => {
    const fixture = project({ dependencies: { [adapter]: 'link:../candidate' } });
    const candidate = path.join(fixture.cwd, 'candidate');
    fs.mkdirSync(candidate);
    fs.writeFileSync(
      path.join(candidate, 'package.json'),
      JSON.stringify({ name: adapter, version: CLI_RELEASE_VERSION })
    );
    fs.mkdirSync(path.join(fixture.cwd, 'node_modules', '@proto.ui'), { recursive: true });
    fs.symlinkSync(candidate, path.join(fixture.cwd, 'node_modules', adapter), 'junction');
    expect(fixture.check).not.toThrow();
    fs.writeFileSync(
      path.join(candidate, 'package.json'),
      JSON.stringify({ name: adapter, version: '0.2.0' })
    );
    expect(fixture.check).toThrow('installed identity');
  });
});
