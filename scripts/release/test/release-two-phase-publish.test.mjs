import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createNpmRegistryAdapter } from '../npm-registry-adapter.mjs';
import { createFilePromotionStore } from '../promotion-store.mjs';
import { runTwoPhaseRelease } from '../two-phase-publish.mjs';

const VERSION = '1.2.0-rc.1';
const PREV_NEXT = '1.1.0-rc.1';
const PREV_LATEST = '1.1.0';
const SOURCE_SHA = 'b'.repeat(40);
const NAMES = ['@proto.ui/two-phase-a', '@proto.ui/two-phase-b', '@proto.ui/two-phase-c'];
const integrityOf = (bytes) => 'sha512-' + createHash('sha512').update(bytes).digest('base64');

async function createLoopbackRegistry(t) {
  const packages = new Map();
  for (const name of NAMES) {
    const prevDigest = integrityOf(Buffer.from(`${name}@${PREV_LATEST}`));
    const prevNextDigest = integrityOf(Buffer.from(`${name}@${PREV_NEXT}`));
    packages.set(name, {
      name,
      versions: {
        [PREV_LATEST]: { name, version: PREV_LATEST, dist: { integrity: prevDigest } },
        [PREV_NEXT]: { name, version: PREV_NEXT, dist: { integrity: prevNextDigest } },
      },
      'dist-tags': {
        latest: PREV_LATEST,
        next: PREV_NEXT,
      },
    });
  }

  const hooks = {
    onPublish: null,
    onDistTagAdd: null,
    onDistTagRemove: null,
  };
  const log = [];

  const readBody = async (req) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    return Buffer.concat(chunks).toString('utf8');
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const path = url.pathname;
    log.push({ method: req.method, path });

    // Dist-tags endpoints: /-/package/<encodedName>/dist-tags[/<tag>]
    const distTagMatch = /^\/-\/package\/([^/]+)\/dist-tags(?:\/([^/]+))?$/.exec(path);
    if (distTagMatch) {
      const pkgName = decodeURIComponent(distTagMatch[1]);
      const tag = distTagMatch[2] ? decodeURIComponent(distTagMatch[2]) : null;
      const doc = packages.get(pkgName);
      if (!doc) {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Not found' }));
        return;
      }
      if (req.method === 'GET' && !tag) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(doc['dist-tags']));
        return;
      }
      if (req.method === 'PUT' && tag) {
        const raw = await readBody(req);
        const targetVersion = JSON.parse(raw);
        if (hooks.onDistTagAdd) {
          const override = hooks.onDistTagAdd({ name: pkgName, tag, version: targetVersion });
          if (override) {
            res.writeHead(override.status, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: override.error }));
            return;
          }
        }
        if (!Object.hasOwn(doc.versions, targetVersion)) {
          res.writeHead(404, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: `Version ${targetVersion} does not exist` }));
          return;
        }
        doc['dist-tags'][tag] = targetVersion;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (req.method === 'DELETE' && tag) {
        if (hooks.onDistTagRemove) {
          const override = hooks.onDistTagRemove({ name: pkgName, tag });
          if (override) {
            res.writeHead(override.status, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: override.error }));
            return;
          }
        }
        delete doc['dist-tags'][tag];
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
    }

    // Package metadata & publish: /<encodedName>
    const pkgName = decodeURIComponent(path.slice(1));
    const doc = packages.get(pkgName);
    if (!doc) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    if (req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(doc));
      return;
    }

    if (req.method === 'PUT') {
      const payload = JSON.parse(await readBody(req));
      const [uploadedVersion] = Object.keys(payload.versions ?? {});
      const [uploadedTag] = Object.keys(payload['dist-tags'] ?? {});
      const [attachment] = Object.values(payload._attachments ?? {});
      const tgzBytes = Buffer.from(attachment.data, 'base64');
      const digest = integrityOf(tgzBytes);

      if (hooks.onPublish) {
        const override = hooks.onPublish({
          name: pkgName,
          version: uploadedVersion,
          tag: uploadedTag,
          integrity: digest,
        });
        if (override) {
          res.writeHead(override.status, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: override.error }));
          return;
        }
      }

      if (Object.hasOwn(doc.versions, uploadedVersion)) {
        res.writeHead(403, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            error: `You cannot publish over the previously published versions: ${uploadedVersion}.`,
          })
        );
        return;
      }

      doc.versions[uploadedVersion] = {
        name: pkgName,
        version: uploadedVersion,
        dist: { integrity: digest },
      };
      if (uploadedTag) {
        doc['dist-tags'][uploadedTag] = uploadedVersion;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    res.writeHead(405, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Method not allowed' }));
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await once(server, 'close');
  });

  const { port } = server.address();
  const registryUrl = `http://127.0.0.1:${port}/`;
  return {
    registryUrl,
    port,
    packages,
    hooks,
    log,
    channelTags(channel) {
      return NAMES.map((name) => packages.get(name)['dist-tags'][channel]);
    },
    stageTag(tag) {
      return NAMES.map((name) => packages.get(name)['dist-tags'][tag] ?? null);
    },
  };
}

function createReleaseWorkspace(t, port) {
  const root = mkdtempSync(join(tmpdir(), 'proto-two-phase-e2e-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const stageDir = join(root, 'stage');
  const tarballsDir = join(stageDir, 'tarballs');
  const promotionStateDir = join(root, 'promotion-state');
  const npmCacheDir = join(root, 'npm-cache');
  const userConfigPath = join(root, '.npmrc');

  mkdirSync(tarballsDir, { recursive: true });
  mkdirSync(join(root, 'internal', 'releases', VERSION), { recursive: true });
  writeFileSync(
    userConfigPath,
    `//127.0.0.1:${port}/:_authToken=fake-loopback-token\nfetch-retries=0\n`
  );

  const manifestPackages = [];
  const bomPackages = [];
  for (const [index, name] of NAMES.entries()) {
    const slug = name.split('/')[1];
    const pkgWork = join(root, 'pkg-src', slug);
    mkdirSync(join(pkgWork, 'package'), { recursive: true });
    writeFileSync(
      join(pkgWork, 'package', 'package.json'),
      JSON.stringify({ name, version: VERSION, main: './index.js' })
    );
    writeFileSync(
      join(pkgWork, 'package', 'index.js'),
      `export const id = ${JSON.stringify(slug)};\n`
    );
    const tarballName = `${slug}-${VERSION}.tgz`;
    const tgzBytes = execFileSync('tar', ['-czf', '-', '-C', pkgWork, 'package']);
    writeFileSync(join(tarballsDir, tarballName), tgzBytes);
    manifestPackages.push({
      name,
      version: VERSION,
      tarball: `tarballs/${tarballName}`,
      integrity: integrityOf(tgzBytes),
    });
    bomPackages.push({
      name,
      version: VERSION,
      publishOrder: index + 1,
    });
  }

  writeFileSync(
    join(stageDir, 'pack-manifest.json'),
    JSON.stringify(
      { schemaVersion: 1, releaseVersion: VERSION, packages: manifestPackages },
      null,
      2
    )
  );
  writeFileSync(
    join(root, 'internal', 'releases', VERSION, 'package-bom.json'),
    JSON.stringify(
      {
        format: 'proto-ui-package-bom-v1',
        releaseVersion: VERSION,
        npmDistTag: 'next',
        packageCount: bomPackages.length,
        packages: bomPackages,
      },
      null,
      2
    )
  );

  return { root, stageDir, promotionStateDir, npmCacheDir, userConfigPath };
}

test('rejects insufficient npm CLI before any registry request', async (t) => {
  const fake = await createLoopbackRegistry(t);
  const ws = createReleaseWorkspace(t, fake.port);
  const adapter = createNpmRegistryAdapter({
    registry: fake.registryUrl,
    npmCacheDir: ws.npmCacheDir,
    userConfigPath: ws.userConfigPath,
    retryDelayMs: 0,
  });

  await assert.rejects(
    runTwoPhaseRelease({
      rootDir: ws.root,
      stageDir: ws.stageDir,
      promotionStateDir: ws.promotionStateDir,
      version: VERSION,
      sourceSha: SOURCE_SHA,
      registry: adapter,
      checkCli: () => {
        throw new Error('npm OIDC publish and dist-tag management require npm >= 11.21.0');
      },
    }),
    /require npm >= 11\.21\.0/
  );
  assert.deepEqual(fake.log, []);
});

test('upload failure after package 1 leaves consumer channels unchanged and resumes by exact integrity', async (t) => {
  const fake = await createLoopbackRegistry(t);
  const ws = createReleaseWorkspace(t, fake.port);
  const uploaded = [];

  fake.hooks.onPublish = ({ name, tag }) => {
    assert.equal(tag, `proto-stage-${VERSION}`);
    if (name === NAMES[1]) {
      return { status: 401, error: 'ENEEDAUTH simulated upload failure' };
    }
    uploaded.push(name);
    return null;
  };

  const makeAdapter = () =>
    createNpmRegistryAdapter({
      registry: fake.registryUrl,
      npmCacheDir: ws.npmCacheDir,
      userConfigPath: ws.userConfigPath,
      maxPublishRetries: 0,
      retryDelayMs: 0,
    });

  await assert.rejects(
    runTwoPhaseRelease({
      rootDir: ws.root,
      stageDir: ws.stageDir,
      promotionStateDir: ws.promotionStateDir,
      version: VERSION,
      sourceSha: SOURCE_SHA,
      registry: makeAdapter(),
    }),
    /Staging upload incomplete at @proto\.ui\/two-phase-b/
  );

  // Package 1 is staged, packages 2-3 absent, and consumer channels are 100% untouched.
  assert.deepEqual(uploaded, [NAMES[0]]);
  assert.deepEqual(fake.channelTags('next'), [PREV_NEXT, PREV_NEXT, PREV_NEXT]);
  assert.deepEqual(fake.channelTags('latest'), [PREV_LATEST, PREV_LATEST, PREV_LATEST]);
  assert.equal(await createFilePromotionStore(ws.promotionStateDir).readReceipt(), null);

  // Without resumePublished, existing staged package 1 fails closed.
  fake.hooks.onPublish = ({ name, tag }) => {
    assert.equal(tag, `proto-stage-${VERSION}`);
    uploaded.push(name);
    return null;
  };
  await assert.rejects(
    runTwoPhaseRelease({
      rootDir: ws.root,
      stageDir: ws.stageDir,
      promotionStateDir: ws.promotionStateDir,
      version: VERSION,
      sourceSha: SOURCE_SHA,
      resumePublished: false,
      registry: makeAdapter(),
    }),
    /already exists without resume opt-in/
  );
  assert.deepEqual(uploaded, [NAMES[0]]);

  // With resumePublished, package 1 is verified and skipped; 2 & 3 upload; probe & promotion finish.
  const summary = await runTwoPhaseRelease({
    rootDir: ws.root,
    stageDir: ws.stageDir,
    promotionStateDir: ws.promotionStateDir,
    version: VERSION,
    sourceSha: SOURCE_SHA,
    resumePublished: true,
    registry: makeAdapter(),
  });

  assert.equal(summary.phase, 'complete');
  assert.deepEqual(uploaded, NAMES);
  assert.deepEqual(fake.channelTags('next'), [VERSION, VERSION, VERSION]);
  assert.deepEqual(fake.channelTags('latest'), [PREV_LATEST, PREV_LATEST, PREV_LATEST]);
  // Probe tag was cleaned up on all packages.
  assert.deepEqual(fake.stageTag(`proto-promote-${VERSION}`), [null, null, null]);

  const savedReceipt = JSON.parse(
    readFileSync(join(ws.promotionStateDir, 'release-receipt.json'), 'utf8')
  );
  assert.equal(savedReceipt.phase, 'complete');
  assert.equal(savedReceipt.receipt.phase, 'complete');
});

test('per-package dist-tag authorization failure aborts before touching any consumer channel', async (t) => {
  const fake = await createLoopbackRegistry(t);
  const ws = createReleaseWorkspace(t, fake.port);
  const probed = [];

  fake.hooks.onDistTagAdd = ({ name, tag }) => {
    probed.push(`${name}:${tag}`);
    if (name === NAMES[1] && tag === `proto-promote-${VERSION}`) {
      return { status: 403, error: 'E403 dist-tag permission not configured on trusted publisher' };
    }
    return null;
  };

  const adapter = createNpmRegistryAdapter({
    registry: fake.registryUrl,
    npmCacheDir: ws.npmCacheDir,
    userConfigPath: ws.userConfigPath,
    maxPublishRetries: 0,
    retryDelayMs: 0,
  });

  await assert.rejects(
    runTwoPhaseRelease({
      rootDir: ws.root,
      stageDir: ws.stageDir,
      promotionStateDir: ws.promotionStateDir,
      version: VERSION,
      sourceSha: SOURCE_SHA,
      registry: adapter,
    }),
    /npm dist-tag add @proto\.ui\/two-phase-b@1\.2\.0-rc\.1 proto-promote-1\.2\.0-rc\.1 failed/
  );

  assert.deepEqual(probed, [
    `${NAMES[0]}:proto-promote-${VERSION}`,
    `${NAMES[1]}:proto-promote-${VERSION}`,
  ]);
  // Zero consumer channel mutations across the entire BOM.
  assert.deepEqual(fake.channelTags('next'), [PREV_NEXT, PREV_NEXT, PREV_NEXT]);
  assert.deepEqual(fake.channelTags('latest'), [PREV_LATEST, PREV_LATEST, PREV_LATEST]);
  assert.equal(await createFilePromotionStore(ws.promotionStateDir).readReceipt(), null);
});

test('mid-promotion failure records incomplete receipt and recovers via resumePromotion without re-initializing plan', async (t) => {
  const fake = await createLoopbackRegistry(t);
  const ws = createReleaseWorkspace(t, fake.port);
  const consumerWrites = [];

  fake.hooks.onDistTagAdd = ({ name, tag }) => {
    if (tag === 'next') {
      consumerWrites.push(name);
      if (name === NAMES[1]) {
        return { status: 503, error: 'simulated registry outage during promotion' };
      }
    }
    return null;
  };

  const makeAdapter = () =>
    createNpmRegistryAdapter({
      registry: fake.registryUrl,
      npmCacheDir: ws.npmCacheDir,
      userConfigPath: ws.userConfigPath,
      maxPublishRetries: 0,
      retryDelayMs: 0,
    });

  await assert.rejects(
    runTwoPhaseRelease({
      rootDir: ws.root,
      stageDir: ws.stageDir,
      promotionStateDir: ws.promotionStateDir,
      version: VERSION,
      sourceSha: SOURCE_SHA,
      registry: makeAdapter(),
    }),
    (error) => {
      assert.match(error.message, /Tag promotion incomplete/);
      assert.equal(error.receipt?.phase, 'incomplete');
      assert.deepEqual(
        error.receipt.results.map(({ name, state, observed }) => ({ name, state, observed })),
        [
          { name: NAMES[0], state: 'promoted', observed: VERSION },
          { name: NAMES[1], state: 'unconfirmed', observed: PREV_NEXT },
          { name: NAMES[2], state: 'pending', observed: PREV_NEXT },
        ]
      );
      return true;
    }
  );

  // Persisted receipt must NOT claim complete (gating Git tag / GitHub Release).
  const store = createFilePromotionStore(ws.promotionStateDir);
  const failedReceipt = await store.readReceipt();
  assert.equal(failedReceipt.phase, 'incomplete');
  assert.equal(failedReceipt.receipt.phase, 'incomplete');
  assert.deepEqual(fake.channelTags('next'), [VERSION, PREV_NEXT, PREV_NEXT]);

  // Clear simulated outage; fresh run without resumePromotion refuses to overwrite immutable plan.
  fake.hooks.onDistTagAdd = ({ name, tag }) => {
    if (tag === 'next') consumerWrites.push(name);
    return null;
  };

  await assert.rejects(
    runTwoPhaseRelease({
      rootDir: ws.root,
      stageDir: ws.stageDir,
      promotionStateDir: ws.promotionStateDir,
      version: VERSION,
      sourceSha: SOURCE_SHA,
      resumePublished: true,
      resumePromotion: false,
      registry: makeAdapter(),
    }),
    (error) => error.code === 'EEXIST'
  );

  // Resuming with resumePromotion: true promotes only remaining packages (2 & 3) and finishes.
  consumerWrites.length = 0;
  const recovered = await runTwoPhaseRelease({
    rootDir: ws.root,
    stageDir: ws.stageDir,
    promotionStateDir: ws.promotionStateDir,
    version: VERSION,
    sourceSha: SOURCE_SHA,
    resumePromotion: true,
    registry: makeAdapter(),
  });

  assert.equal(recovered.phase, 'complete');
  assert.deepEqual(consumerWrites, [NAMES[1], NAMES[2]]);
  assert.deepEqual(
    recovered.receipt.results.map(({ name, state }) => ({ name, state })),
    [
      { name: NAMES[0], state: 'already-target' },
      { name: NAMES[1], state: 'promoted' },
      { name: NAMES[2], state: 'promoted' },
    ]
  );
  assert.deepEqual(fake.channelTags('next'), [VERSION, VERSION, VERSION]);
  assert.deepEqual(fake.channelTags('latest'), [PREV_LATEST, PREV_LATEST, PREV_LATEST]);
  assert.equal((await store.readReceipt()).phase, 'complete');
});

test('adapter structurally blocks consumer tags in upload() and removeTag()', async (t) => {
  const fake = await createLoopbackRegistry(t);
  const adapter = createNpmRegistryAdapter({ registry: fake.registryUrl });
  const bytes = Buffer.from('placeholder');

  for (const tag of ['latest', 'next', 'custom']) {
    await assert.rejects(
      adapter.upload({ name: NAMES[0], version: VERSION, bytes, tag }),
      /staging dist-tag/
    );
    await assert.rejects(adapter.removeTag(NAMES[0], tag), /non-staging dist-tag/);
  }
  assert.deepEqual(fake.log, []);
});
