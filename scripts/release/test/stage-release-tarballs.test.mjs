import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { stageReleaseTarballs } from '../stage-release-tarballs.mjs';

const version = '1.2.0-rc.2';
const names = ['@proto.ui/a', '@proto.ui/b', '@proto.ui/c'];
const integrityOf = (bytes) => 'sha512-' + createHash('sha512').update(bytes).digest('base64');

function fixture() {
  const packages = names.map((name) => {
    const tarball = 'tarballs/' + name.split('/')[1] + '.tgz';
    return { name, version, tarball, integrity: integrityOf(Buffer.from(tarball)) };
  });
  const versions = new Map();
  const tags = new Map(names.flatMap((name) =>
    [['latest', '1.0.0'], ['next', '1.1.0-rc.1']].map(([tag, target]) => [name + ':' + tag, target])));
  const oldTags = new Map(tags);
  const events = [];
  const registry = {
    readIntegrity: async (name, seenVersion) => {
      assert.equal(seenVersion, version);
      events.push('registry:' + name);
      return versions.get(name) ?? null;
    },
    upload: async ({ name, version: seenVersion, bytes, tag }) => {
      assert.equal(seenVersion, version);
      assert.equal(tag, 'proto-stage-' + version);
      assert.deepEqual(bytes, Buffer.from(packages.find((p) => p.name === name).tarball));
      events.push('upload:' + name);
      versions.set(name, integrityOf(bytes));
      tags.set(name + ':' + tag, seenVersion);
    },
  };
  const request = {
    manifest: { schemaVersion: 1, releaseVersion: version, packages },
    expected: { version, names },
    readTarball: async (tarball) => {
      events.push('read:' + tarball);
      return Buffer.from(tarball);
    },
    registry,
  };
  const consumerTagsUnchanged = () => {
    assert.deepEqual(new Map([...tags].filter(([k]) => !k.includes(':proto-stage-'))), oldTags);
  };
  return { request, registry, versions, events, consumerTagsUnchanged };
}

test('mismatching local package set or bytes cannot upload any package', async () => {
  const f = fixture();
  const incomplete = { ...f.request.manifest, packages: f.request.manifest.packages.slice(0, 2) };
  await assert.rejects(stageReleaseTarballs({ ...f.request, manifest: incomplete }), /pack manifest/);
  const duplicate = structuredClone(f.request.manifest);
  duplicate.packages[2] = duplicate.packages[1];
  await assert.rejects(stageReleaseTarballs({ ...f.request, manifest: duplicate }), /reviewed package set/);
  const bad = structuredClone(f.request.manifest);
  bad.packages[2].integrity = integrityOf(Buffer.from('changed bytes'));
  await assert.rejects(stageReleaseTarballs({ ...f.request, manifest: bad }), /integrity mismatch.*c/);
  assert.equal(f.versions.size, 0);
  assert.equal(f.events.some((s) => s.startsWith('registry:')), false);
  f.consumerTagsUnchanged();
});

test('partial upload never changes consumer tags and retry skips exact existing versions', async () => {
  const f = fixture();
  const upload = f.registry.upload;
  await assert.rejects(stageReleaseTarballs({
    ...f.request,
    registry: { ...f.registry, upload: async (row) => {
      if (row.name === names[1]) throw new Error('denied');
      return upload(row);
    } },
  }), /incomplete.*b/);
  assert.deepEqual([...f.versions.keys()], names.slice(0, 1));
  f.consumerTagsUnchanged();
  const receipt = await stageReleaseTarballs(f.request);
  assert.deepEqual(f.events.filter((e) => e.startsWith('upload:')), names.map((name) => 'upload:' + name));
  assert.deepEqual(receipt, {
    phase: 'staged', stageTag: 'proto-stage-' + version,
    entries: f.request.manifest.packages.map(({ name, version, integrity }) => ({ name, version, integrity })),
  });
  f.consumerTagsUnchanged();
});

test('conflicting preexisting version aborts rather than republishing or staging other packages', async () => {
  const f = fixture();
  f.versions.set(names[2], integrityOf(Buffer.from('different published bytes')));
  await assert.rejects(stageReleaseTarballs(f.request), /conflicts.*c/);
  assert.equal(f.events.some((e) => e.startsWith('upload:')), false);
  f.consumerTagsUnchanged();
});

test('a successful upload acknowledgement without matching readback cannot issue a staged receipt', async () => {
  const f = fixture();
  await assert.rejects(stageReleaseTarballs({
    ...f.request, registry: { ...f.registry, upload: async () => {} },
  }), /readback mismatch/);
  f.consumerTagsUnchanged();
});

test('verification freezes exact local bytes before invoking potentially slow uploads', async () => {
  const f = fixture();
  const originalUpload = f.registry.upload;
  const cache = new Map(f.request.manifest.packages.map(({ tarball }) => [tarball, Buffer.from(tarball)]));
  const receipt = await stageReleaseTarballs({
    ...f.request,
    readTarball: async (path) => cache.get(path),
    registry: { ...f.registry, upload: async (row) => {
      cache.get(f.request.manifest.packages[2].tarball).fill(0);
      await originalUpload(row);
    } },
  });
  assert.equal(receipt.phase, 'staged');
  f.consumerTagsUnchanged();
});
