import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const compiler = await realpath(new URL('../../', import.meta.url));
// The compiler package needs it to compile. A consumer of generated code does not load it.
const buildOnly = new Set(['typescript']);

const notInstalled = new Set(['node_modules', 'test']);
const copy = (from, to) =>
  cp(from, to, {
    recursive: true,
    filter: (file) => !notInstalled.has(path.relative(from, file).split(path.sep)[0]),
  });

/**
 * Copies packages and their dependencies into one flat node_modules, as a package manager does.
 * `nested` maps a package to the dependencies that it gets a second copy of.
 */
export async function installPackages(t, packages, nested = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-installed-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const modules = path.join(directory, 'node_modules');
  const installed = new Map();
  const install = async (name, from) => {
    if (installed.has(name))
      return assert.equal(from, installed.get(name), `two versions of ${name}`);
    installed.set(name, from);
    await copy(from, path.join(modules, name));
    const { dependencies = {} } = JSON.parse(
      await readFile(path.join(from, 'package.json'), 'utf8')
    );
    for (const dependency of Object.keys(dependencies))
      if (!buildOnly.has(dependency)) await install(dependency, await locate(dependency, from));
  };
  for (const [name, from] of Object.entries(packages)) await install(name, await realpath(from));
  for (const [name, dependencies] of Object.entries(nested))
    for (const dependency of dependencies)
      await copy(installed.get(dependency), path.join(modules, name, 'node_modules', dependency));
  return modules;
}

/** The directory of a package as `from` resolves it, whether or not it exports its manifest. */
async function locate(name, from) {
  for (let at = from; ; at = path.dirname(at)) {
    try {
      return await realpath(path.join(at, 'node_modules', name));
    } catch (error) {
      if (error.code !== 'ENOENT' || at === path.dirname(at)) throw error;
    }
  }
}

export const workspacePackages = async () => ({
  '@proto.ui/compiler': compiler,
  '@proto.ui/adapter-base': path.resolve(compiler, '../adapters/base'),
  vue: await locate('vue', compiler),
});
