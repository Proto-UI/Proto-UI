import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { inspectPackedTarball } from './inspect-packed-tarball.mjs';

const packageName = /^@proto\.ui\/[a-z0-9][a-z0-9.-]*$/;
const versionPattern = /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?$/;
const tarballPath = /^tarballs\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.tgz$/;
const integrityOf = (bytes) => 'sha512-' + createHash('sha512').update(bytes).digest('base64');

function validateManifest(manifest, expected) {
  const { version, names } = expected;
  if (typeof version !== 'string' || !versionPattern.test(version) ||
      !Array.isArray(names) || names.length === 0 ||
      names.some((name) => typeof name !== 'string' || !packageName.test(name)) ||
      manifest?.schemaVersion !== 1 || manifest.releaseVersion !== version ||
      !Array.isArray(manifest.packages) || manifest.packages.length !== names.length) {
    throw new Error('Invalid release pack manifest or expected package set');
  }
  const remaining = new Set(names);
  const paths = new Set();
  return manifest.packages.map((row) => {
    if (!remaining.delete(row?.name) || row.version !== version ||
        typeof row.tarball !== 'string' || !tarballPath.test(row.tarball) || paths.has(row.tarball)) {
      throw new Error('Pack manifest does not match the reviewed package set');
    }
    paths.add(row.tarball);
    const { name, tarball, integrity } = row;
    return { name, version, tarball, integrity };
  });
}

/**
 * Upload only already-packed bytes; do not build or pack in the upload adapter.
 * The caller gets expected from the reviewed release, not from manifest itself.
 * readIntegrity must return null only on confirmed absence; transport and
 * permission errors are not absence. No consumer tags or GitHub Release here.
 */
export async function stageReleaseTarballs({ manifest, expected, readTarball, registry }) {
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
    if (embedded.name !== name || embedded.version !== version || embedded.integrity !== integrity) {
      throw new Error('Packed identity mismatch for ' + name + '@' + version);
    }
    artifacts.push({ name, version, integrity, bytes });
  }

  const missing = new Set();
  for (const { name, version, integrity } of artifacts) {
    const current = await registry.readIntegrity(name, version);
    if (current === null) missing.add(name);
    else if (current !== integrity) throw new Error('Published version conflicts with the BOM: ' + name);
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
