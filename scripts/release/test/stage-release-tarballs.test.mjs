import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { loadReviewedReleaseStage, stageReleaseTarballs } from '../stage-release-tarballs.mjs';
import { createReleaseRegistryReader } from '../registry-readback.mjs';

const version = '1.2.0-rc.2';
const names = ['@proto.ui/a', '@proto.ui/b', '@proto.ui/c'];
const integrityOf = (bytes) => 'sha512-' + createHash('sha512').update(bytes).digest('base64');

function packFixture(name, version) {
  const dir = mkdtempSync(join(tmpdir(), 'proto-release-fixture-'));
  try {
    mkdirSync(join(dir, 'package'));
    writeFileSync(
      join(dir, 'package/package.json'),
      JSON.stringify({
        name,
        version,
        scripts: { prepack: 'node -e "process.exit(23)"' },
      })
    );
    return execFileSync('tar', ['-czf', '-', '-C', dir, 'package/package.json']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const workspaces = new Map(
  names.map((name) => ['tarballs/' + name.split('/')[1] + '.tgz', packFixture(name, version)])
);

function fixture() {
  const packages = names.map((name) => {
    const tarball = 'tarballs/' + name.split('/')[1] + '.tgz';
    return { name, version, tarball, integrity: integrityOf(workspaces.get(tarball)) };
  });
  const versions = new Map();
  const tags = new Map(
    names.flatMap((name) =>
      [
        ['latest', '1.0.0'],
        ['next', '1.1.0-rc.1'],
      ].map(([tag, target]) => [name + ':' + tag, target])
    )
  );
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
      assert.deepEqual(bytes, workspaces.get(packages.find((p) => p.name === name).tarball));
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
      return Buffer.from(workspaces.get(tarball));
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
  await assert.rejects(
    stageReleaseTarballs({ ...f.request, manifest: incomplete }),
    /pack manifest/
  );
  const duplicate = structuredClone(f.request.manifest);
  duplicate.packages[2] = duplicate.packages[1];
  await assert.rejects(
    stageReleaseTarballs({ ...f.request, manifest: duplicate }),
    /reviewed package set/
  );
  const bad = structuredClone(f.request.manifest);
  bad.packages[2].integrity = integrityOf(Buffer.from('changed bytes'));
  await assert.rejects(
    stageReleaseTarballs({ ...f.request, manifest: bad }),
    /integrity mismatch.*c/
  );
  assert.equal(f.versions.size, 0);
  assert.equal(
    f.events.some((s) => s.startsWith('registry:')),
    false
  );
  f.consumerTagsUnchanged();
});

test('partial upload never changes consumer tags and retry skips exact existing versions', async () => {
  const f = fixture();
  const upload = f.registry.upload;
  await assert.rejects(
    stageReleaseTarballs({
      ...f.request,
      registry: {
        ...f.registry,
        upload: async (row) => {
          if (row.name === names[1]) throw new Error('denied');
          return upload(row);
        },
      },
    }),
    /incomplete.*b/
  );
  assert.deepEqual([...f.versions.keys()], names.slice(0, 1));
  f.consumerTagsUnchanged();
  const receipt = await stageReleaseTarballs(f.request);
  assert.deepEqual(
    f.events.filter((e) => e.startsWith('upload:')),
    names.map((name) => 'upload:' + name)
  );
  assert.deepEqual(receipt, {
    phase: 'staged',
    stageTag: 'proto-stage-' + version,
    entries: f.request.manifest.packages.map(({ name, version, integrity }) => ({
      name,
      version,
      integrity,
    })),
  });
  f.consumerTagsUnchanged();
});

test('conflicting preexisting version aborts rather than republishing or staging other packages', async () => {
  const f = fixture();
  f.versions.set(names[2], integrityOf(Buffer.from('different published bytes')));
  await assert.rejects(stageReleaseTarballs(f.request), /conflicts.*c/);
  assert.equal(
    f.events.some((e) => e.startsWith('upload:')),
    false
  );
  f.consumerTagsUnchanged();
});

test('a successful upload acknowledgement without matching readback cannot issue a staged receipt', async () => {
  const f = fixture();
  await assert.rejects(
    stageReleaseTarballs({
      ...f.request,
      registry: { ...f.registry, upload: async () => {} },
    }),
    /readback mismatch/
  );
  f.consumerTagsUnchanged();
});

test('verification freezes exact local bytes before invoking potentially slow uploads', async () => {
  const f = fixture();
  const originalUpload = f.registry.upload;
  const cache = new Map(
    f.request.manifest.packages.map(({ tarball }) => [
      tarball,
      Buffer.from(workspaces.get(tarball)),
    ])
  );
  const receipt = await stageReleaseTarballs({
    ...f.request,
    readTarball: async (path) => cache.get(path),
    registry: {
      ...f.registry,
      upload: async (row) => {
        cache.get(f.request.manifest.packages[2].tarball).fill(0);
        await originalUpload(row);
      },
    },
  });
  assert.equal(receipt.phase, 'staged');
  f.consumerTagsUnchanged();
});

test('valid digests on swapped real tarballs still fail before any registry access', async () => {
  const f = fixture();
  const manifest = structuredClone(f.request.manifest);
  const [a, b] = manifest.packages;
  [a.tarball, b.tarball] = [b.tarball, a.tarball];
  [a.integrity, b.integrity] = [b.integrity, a.integrity];
  await assert.rejects(
    stageReleaseTarballs({ ...f.request, manifest }),
    /Packed identity mismatch.*a/
  );
  assert.equal(
    f.events.some((e) => e.startsWith('registry:') || e.startsWith('upload:')),
    false
  );
  f.consumerTagsUnchanged();
});

test('wrong embedded version in the final real tarball fails before any registry access', async () => {
  const f = fixture();
  const manifest = structuredClone(f.request.manifest);
  const last = manifest.packages.at(-1);
  const wrong = packFixture(last.name, '1.2.0-rc.3');
  last.integrity = integrityOf(wrong);
  await assert.rejects(
    stageReleaseTarballs({
      ...f.request,
      manifest,
      readTarball: async (path) => (path === last.tarball ? wrong : f.request.readTarball(path)),
    }),
    /Packed identity mismatch.*c/
  );
  assert.equal(
    f.events.some((e) => e.startsWith('registry:') || e.startsWith('upload:')),
    false
  );
  f.consumerTagsUnchanged();
});

test('a dangling registry tag blocks staging even after an earlier package looks absent', async (t) => {
  const f = fixture();
  const previous = '1.1.0';
  const server = createServer((request, response) => {
    const name = decodeURIComponent(request.url.slice(1));
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        name,
        versions: { [previous]: { name, version: previous } },
        'dist-tags': { latest: previous, ...(name === names[1] && { next: version }) },
      })
    );
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    const closed = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections();
    await closed;
  });
  const reader = createReleaseRegistryReader({
    registry: 'http://127.0.0.1:' + server.address().port,
  });
  await assert.rejects(
    stageReleaseTarballs({
      ...f.request,
      registry: { ...f.registry, ...reader },
    }),
    /Invalid registry tag next for @proto\.ui\/b/
  );
  assert.deepEqual(
    f.events.filter((event) => event.startsWith('upload:')),
    []
  );
});

test('out-of-order pack manifest or leading-zero semver is rejected before reading tarballs or registry', async () => {
  const f = fixture();
  const reordered = structuredClone(f.request.manifest);
  [reordered.packages[0], reordered.packages[1]] = [reordered.packages[1], reordered.packages[0]];
  await assert.rejects(
    stageReleaseTarballs({ ...f.request, manifest: reordered }),
    /reviewed package set/
  );
  const leadingZero = structuredClone(f.request.manifest);
  leadingZero.releaseVersion = '01.2.0';
  leadingZero.packages.forEach((p) => {
    p.version = '01.2.0';
  });
  await assert.rejects(
    stageReleaseTarballs({
      ...f.request,
      manifest: leadingZero,
      expected: { version: '01.2.0', names },
    }),
    /Invalid release pack manifest/
  );
  assert.deepEqual(f.events, []);
  f.consumerTagsUnchanged();
});

test('allowExistingExact=false rejects preexisting exact versions without uploading remaining packages', async () => {
  const f = fixture();
  f.versions.set(names[0], f.request.manifest.packages[0].integrity);
  await assert.rejects(
    stageReleaseTarballs({ ...f.request, allowExistingExact: false }),
    /already exists without resume opt-in.*a/
  );
  assert.deepEqual(
    f.events.filter((e) => e.startsWith('upload:')),
    []
  );
  f.consumerTagsUnchanged();
});

test('loadReviewedReleaseStage validates BOM order, rejects symlinks, and stages exact disk tarballs', async (t) => {
  const f = fixture();
  const workDir = mkdtempSync(join(tmpdir(), 'proto-reviewed-stage-'));
  t.after(() => rmSync(workDir, { recursive: true, force: true }));

  const bomDir = join(workDir, 'internal', 'releases', version);
  const stageDir = join(workDir, 'stage');
  const tarballsDir = join(stageDir, 'tarballs');
  mkdirSync(bomDir, { recursive: true });
  mkdirSync(tarballsDir, { recursive: true });

  const writeBom = (override = {}) => {
    const bom = {
      format: 'proto-ui-package-bom-v1',
      releaseVersion: version,
      gitTag: 'v' + version,
      npmDistTag: 'next',
      packageCount: names.length,
      packages: names.map((name, index) => ({
        name,
        version,
        path: 'packages/' + name.split('/')[1],
        publishOrder: index + 1,
      })),
      ...override,
    };
    writeFileSync(join(bomDir, 'package-bom.json'), JSON.stringify(bom, null, 2));
  };

  writeBom();
  writeFileSync(join(stageDir, 'pack-manifest.json'), JSON.stringify(f.request.manifest, null, 2));
  for (const [relPath, bytes] of workspaces) {
    writeFileSync(join(stageDir, relPath), bytes);
  }

  const loaded = loadReviewedReleaseStage({ rootDir: workDir, stageDir, version });
  assert.deepEqual(loaded.expected, { version, names, channel: 'next' });
  const receipt = await stageReleaseTarballs({ ...loaded, registry: f.registry });
  assert.equal(receipt.phase, 'staged');
  assert.deepEqual(
    receipt.entries.map((e) => e.name),
    names
  );
  f.consumerTagsUnchanged();

  // Reject wrong channel for prerelease BOM
  writeBom({ npmDistTag: 'latest' });
  assert.throws(
    () => loadReviewedReleaseStage({ rootDir: workDir, stageDir, version }),
    /Invalid reviewed release BOM/
  );

  // Reject non-sequential publishOrder
  writeBom({
    packages: names.map((name, index) => ({
      name,
      version,
      publishOrder: index === 0 ? 2 : index + 1,
    })),
  });
  assert.throws(
    () => loadReviewedReleaseStage({ rootDir: workDir, stageDir, version }),
    /Invalid reviewed release BOM entry/
  );

  // Reject symlinked tarball inside tarballs/
  writeBom();
  const outsideFile = join(workDir, 'outside.tgz');
  writeFileSync(outsideFile, workspaces.get('tarballs/a.tgz'));
  rmSync(join(tarballsDir, 'a.tgz'));
  symlinkSync(outsideFile, join(tarballsDir, 'a.tgz'));
  const loadedWithSymlink = loadReviewedReleaseStage({ rootDir: workDir, stageDir, version });
  await assert.rejects(loadedWithSymlink.readTarball('tarballs/a.tgz'), /regular file/);
  await assert.rejects(
    loadedWithSymlink.readTarball('../outside.tgz'),
    /Invalid staged tarball path/
  );
});
