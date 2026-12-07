import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { inspectPackedTarball } from './inspect-packed-tarball.mjs';

const packageName = /^@proto\.ui\/[a-z0-9][a-z0-9.-]*$/;
const versionPattern =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const tarballPath = /^tarballs\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.tgz$/;
const integrityPattern = /^sha512-[A-Za-z0-9+/]{86}==$/;
const integrityOf = (bytes) => 'sha512-' + createHash('sha512').update(bytes).digest('base64');

function expectedChannelForVersion(version) {
  return version.includes('-') ? 'next' : 'latest';
}

function validateManifest(manifest, expected) {
  const { version, names } = expected;
  if (
    typeof version !== 'string' ||
    !versionPattern.test(version) ||
    !Array.isArray(names) ||
    names.length === 0 ||
    new Set(names).size !== names.length ||
    names.some((name) => typeof name !== 'string' || !packageName.test(name)) ||
    manifest?.schemaVersion !== 1 ||
    manifest.releaseVersion !== version ||
    !Array.isArray(manifest.packages) ||
    manifest.packages.length !== names.length
  ) {
    throw new Error('Invalid release pack manifest or expected package set');
  }
  const paths = new Set();
  return manifest.packages.map((row, index) => {
    if (
      row?.name !== names[index] ||
      row.version !== version ||
      typeof row.tarball !== 'string' ||
      !tarballPath.test(row.tarball) ||
      paths.has(row.tarball) ||
      typeof row.integrity !== 'string' ||
      !integrityPattern.test(row.integrity)
    ) {
      throw new Error('Pack manifest does not match the reviewed package set');
    }
    paths.add(row.tarball);
    const { name, tarball, integrity } = row;
    return { name, version, tarball, integrity };
  });
}

/**
 * Load the reviewed release BOM and staged pack manifest from disk with
 * path-confined tarball reads (rejecting symlinks or path escapes).
 */
export function loadReviewedReleaseStage({ rootDir, stageDir, version }) {
  if (typeof version !== 'string' || !versionPattern.test(version)) {
    throw new Error('Invalid release version: ' + String(version));
  }
  const resolvedRoot = resolve(rootDir);
  const resolvedStage = resolve(stageDir);
  const bomPath = join(resolvedRoot, 'internal', 'releases', version, 'package-bom.json');
  const bom = JSON.parse(readFileSync(bomPath, 'utf8'));
  const expectedChannel = expectedChannelForVersion(version);
  if (
    bom?.format !== 'proto-ui-package-bom-v1' ||
    bom.releaseVersion !== version ||
    bom.npmDistTag !== expectedChannel ||
    !Array.isArray(bom.packages) ||
    bom.packages.length === 0 ||
    bom.packageCount !== bom.packages.length
  ) {
    throw new Error('Invalid reviewed release BOM for ' + version);
  }
  const seen = new Set();
  const names = bom.packages.map((entry, index) => {
    if (
      typeof entry?.name !== 'string' ||
      !packageName.test(entry.name) ||
      seen.has(entry.name) ||
      entry.version !== version ||
      entry.publishOrder !== index + 1
    ) {
      throw new Error('Invalid reviewed release BOM entry at index ' + index);
    }
    seen.add(entry.name);
    return entry.name;
  });

  const manifestPath = join(resolvedStage, 'pack-manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const tarballsRoot = realpathSync(join(resolvedStage, 'tarballs'));

  const readTarball = async (relPath) => {
    if (typeof relPath !== 'string' || !tarballPath.test(relPath)) {
      throw new Error('Invalid staged tarball path: ' + String(relPath));
    }
    const candidate = join(resolvedStage, relPath);
    const stats = lstatSync(candidate);
    if (!stats.isFile() || stats.isSymbolicLink()) {
      throw new Error('Staged tarball must be a regular file: ' + relPath);
    }
    const real = realpathSync(candidate);
    const rel = relative(tarballsRoot, real);
    if (
      !rel ||
      rel === '..' ||
      rel.startsWith('../') ||
      rel.startsWith('..\\') ||
      isAbsolute(rel)
    ) {
      throw new Error('Staged tarball escapes tarballs directory: ' + relPath);
    }
    return readFileSync(real);
  };

  return {
    expected: { version, names, channel: expectedChannel },
    manifest,
    readTarball,
  };
}

/**
 * Upload only already-packed bytes; do not build or pack in the upload adapter.
 * The caller gets expected from the reviewed release, not from manifest itself.
 * readIntegrity must return null only on confirmed absence; transport and
 * permission errors are not absence. No consumer tags or GitHub Release here.
 */
export async function stageReleaseTarballs({
  manifest,
  expected,
  readTarball,
  registry,
  allowExistingExact = true,
}) {
  const rows = validateManifest(manifest, expected);
  const stageTag = 'proto-stage-' + rows[0].version;
  const artifacts = [];
  for (const { name, version, tarball, integrity } of rows) {
    const input = await readTarball(tarball);
    if (!(input instanceof Uint8Array)) throw new Error('Expected raw packed bytes for ' + name);
    const bytes = Buffer.from(input);
    if (!bytes.length || integrityOf(bytes) !== integrity) {
      throw new Error('Pack manifest integrity mismatch for ' + name);
    }
    let embedded;
    try {
      embedded = inspectPackedTarball(bytes);
    } catch (cause) {
      throw new Error('Cannot inspect packed identity for ' + name, { cause });
    }
    if (
      embedded.name !== name ||
      embedded.version !== version ||
      embedded.integrity !== integrity
    ) {
      throw new Error('Packed identity mismatch for ' + name + '@' + version);
    }
    artifacts.push({ name, version, integrity, bytes });
  }

  const missing = new Set();
  for (const { name, version, integrity } of artifacts) {
    const current = await registry.readIntegrity(name, version);
    if (current === null) missing.add(name);
    else if (current !== integrity) {
      throw new Error('Published version conflicts with the BOM: ' + name);
    } else if (!allowExistingExact) {
      throw new Error('Published version already exists without resume opt-in: ' + name);
    }
  }

  for (const { name, version, bytes } of artifacts) {
    if (!missing.has(name)) continue;
    try {
      await registry.upload({ name, version, bytes, tag: stageTag });
    } catch (cause) {
      throw new Error('Staging upload incomplete at ' + name, { cause });
    }
  }
  const entries = artifacts.map(({ name, version, integrity }) => ({ name, version, integrity }));
  for (const { name, version, integrity } of entries) {
    if ((await registry.readIntegrity(name, version)) !== integrity) {
      throw new Error('Staging integrity readback mismatch for ' + name);
    }
  }
  return { phase: 'staged', stageTag, entries };
}
