import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { createReleaseRegistryReader } from '../registry-readback.mjs';

const name = '@proto.ui/readback-fixture';
const version = '1.2.0-rc.1';
const stable = '1.1.0';
const digest = 'sha512-' + createHash('sha512').update('fixture').digest('base64');
const entry = (v) => ({ name, version: v, dist: { integrity: digest } });
const packument = () => ({
  name,
  versions: { [version]: entry(version), [stable]: entry(stable) },
  'dist-tags': { latest: stable },
});

async function fixture(t) {
  const state = { status: 200, metadata: packument(), requests: [] };
  const server = createServer((request, response) => {
    state.requests.push({
      method: request.method,
      path: request.url,
      cache: request.headers['cache-control'],
      authorization: request.headers.authorization,
    });
    if (state.status === 302) response.setHeader('location', '/must-not-be-read');
    response.writeHead(state.status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(state.metadata));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await once(server, 'close');
  });
  const reader = createReleaseRegistryReader({
    registry: 'http://127.0.0.1:' + server.address().port,
  });
  return { state, reader };
}

test('reads exact integrity and tags fresh without credentials or mutations', async (t) => {
  const { state, reader } = await fixture(t);
  assert.equal(await reader.readIntegrity(name, version), digest);
  assert.equal(await reader.readTag(name, 'latest'), stable);
  assert.equal(await reader.readTag(name, 'next'), null);
  state.metadata['dist-tags'].next = version;
  assert.equal(await reader.readTag(name, 'next'), version);
  assert.equal(await reader.readIntegrity(name, '1.2.0-rc.2'), null);
  assert.equal(state.requests.length, 5);
  for (const request of state.requests) {
    assert.equal(request.method, 'GET');
    assert.equal(decodeURIComponent(request.path), '/' + name);
    assert.match(request.cache, /no-cache/);
    assert.equal(request.authorization, undefined);
  }
});

test('partial HTTP or failed/redirected responses never look like a missing version', async (t) => {
  const { state, reader } = await fixture(t);
  for (const status of [206, 403, 404, 500]) {
    state.status = status;
    await assert.rejects(reader.readIntegrity(name, version), new RegExp('HTTP ' + status));
    await assert.rejects(reader.readTag(name, 'next'), new RegExp('HTTP ' + status));
  }
  state.status = 302;
  await assert.rejects(reader.readIntegrity(name, version), /fetch failed/);
  assert.equal(state.requests.length, 9);
});

test('incomplete or mismatched metadata fails closed instead of enabling release writes', async (t) => {
  const { state, reader } = await fixture(t);
  state.metadata = { name, versions: {} };
  await assert.rejects(reader.readIntegrity(name, version), /Invalid registry metadata/);
  state.metadata = packument();
  state.metadata.versions[version].version = stable;
  await assert.rejects(reader.readIntegrity(name, version), /Invalid registry integrity/);
  state.metadata.versions[version] = { ...entry(version), dist: {} };
  await assert.rejects(reader.readIntegrity(name, version), /Invalid registry integrity/);
  state.metadata['dist-tags'].next = '1.2.0-rc.2';
  await assert.rejects(reader.readTag(name, 'next'), /Invalid registry tag/);
});

test('nonexact queries, unknown channels and nonloopback plain HTTP are rejected', async (t) => {
  const { state, reader } = await fixture(t);
  await assert.rejects(reader.readIntegrity(name, '^1.0.0'), /exact release version/);
  await assert.rejects(reader.readTag(name, 'stage-tag'), /consumer channel/);
  await assert.rejects(reader.readStageTag(name, 'latest'), /stage\/probe dist-tag/);
  await assert.rejects(reader.readStageTag(name, 'next'), /stage\/probe dist-tag/);
  await assert.rejects(reader.readIntegrity('@elsewhere/a', version), /release package/);
  assert.deepEqual(state.requests, []);
  assert.throws(
    () => createReleaseRegistryReader({ registry: 'http://example.invalid/' }),
    /HTTPS registry/
  );
});

test('readStageTag reads proto-stage-* and proto-promote-* tags cleanly', async (t) => {
  const { state, reader } = await fixture(t);
  const stageTag = 'proto-stage-' + version;
  const probeTag = 'proto-promote-' + version;
  assert.equal(await reader.readStageTag(name, stageTag), null);
  state.metadata['dist-tags'][stageTag] = version;
  state.metadata['dist-tags'][probeTag] = version;
  assert.equal(await reader.readStageTag(name, stageTag), version);
  assert.equal(await reader.readStageTag(name, probeTag), version);
});
