import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPublicPackages } from '../../build/public-packages.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

function binding() {
  assert.equal(
    git('status', '--porcelain', '--untracked-files=normal'),
    '',
    'Dirty package inputs'
  );
  return {
    sha: git('rev-parse', 'HEAD'),
    tree: git('rev-parse', 'HEAD^{tree}'),
    platform: process.platform,
    architecture: process.arch,
    node: process.version,
    pnpm: execFileSync('corepack', ['pnpm@10.32.1', '--version'], { encoding: 'utf8' }).trim(),
    typescript: JSON.parse(readFileSync('node_modules/typescript/package.json')).version,
    lock: createHash('sha256').update(readFileSync('pnpm-lock.yaml')).digest('hex'),
  };
}

function files(root, sub = '') {
  const result = {};
  for (const entry of readdirSync(path.join(root, sub), { withFileTypes: true })) {
    const name = path.join(sub, entry.name);
    if (entry.isDirectory()) Object.assign(result, files(root, name));
    else {
      assert.ok(entry.isFile(), `Unexpected package output ${name}`);
      result[name] = createHash('sha256')
        .update(readFileSync(path.join(root, name)))
        .digest('hex');
    }
  }
  return result;
}

function publish(directory) {
  const context = binding();
  mkdirSync(directory);
  const outputs = {};
  for (const pkg of getPublicPackages()) {
    const source = path.join(pkg.dir, 'dist');
    const target = path.join(directory, pkg.relDir);
    outputs[pkg.name] = files(source);
    assert.ok(Object.keys(outputs[pkg.name]).length, `Empty build for ${pkg.name}`);
    cpSync(source, target, { recursive: true });
  }
  writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify({ context, outputs }));
}

export function packageArtifact(directory, packages) {
  const stat = lstatSync(directory);
  assert.ok(
    stat.isDirectory() && stat.uid === 0 && !(stat.mode & 0o022),
    'Expected image-owned package outputs'
  );
  const manifest = JSON.parse(readFileSync(path.join(directory, 'manifest.json')));
  assert.deepEqual(manifest.context, binding(), 'Package artifact source or toolchain mismatch');
  assert.deepEqual(Object.keys(manifest.outputs).sort(), packages.map((pkg) => pkg.name).sort());
  return (pkg, staging) => {
    const source = path.join(directory, pkg.relDir);
    const expected = manifest.outputs[pkg.name];
    assert.ok(Object.keys(expected).length, `Empty artifact for ${pkg.name}`);
    cpSync(source, staging, { recursive: true });
    assert.deepEqual(files(staging), expected, `Package artifact content mismatch for ${pkg.name}`);
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv[2], 'publish');
  publish(process.argv[3]);
}
