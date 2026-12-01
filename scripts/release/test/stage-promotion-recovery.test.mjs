import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { stageReleaseTarballs } from '../stage-release-tarballs.mjs';
import { initializeTagPromotion, runStoredTagPromotion } from '../stored-tag-promotion.mjs';

const version = '1.2.0-rc.2';
const names = ['@proto.ui/a', '@proto.ui/b', '@proto.ui/c'];
const integrityOf = (bytes) => 'sha512-' + createHash('sha512').update(bytes).digest('base64');
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'proto-stage-promote-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const planPath = join(root, 'plan.json');
  const progressPath = join(root, 'progress.json');
  const readProgress = () => JSON.parse(readFileSync(progressPath, 'utf8'));
  const artifacts = new Map();
  const packages = names.map((name) => {
    const id = name.split('/')[1];
    const workspace = join(root, id);
    mkdirSync(join(workspace, 'package'), { recursive: true });
    writeFileSync(join(workspace, 'package/package.json'), JSON.stringify({ name, version }));
    const tarball = 'tarballs/' + id + '.tgz';
    const bytes = execFileSync('tar', ['-czf', '-', '-C', workspace, 'package/package.json']);
    artifacts.set(tarball, bytes);
    return { name, version, tarball, integrity: integrityOf(bytes) };
  });
  const installed = new Map();
  const tags = new Map(names.flatMap((name) => [
    [name + ':next', '1.1.0-rc.1'], [name + ':latest', '1.1.0'],
  ]));
  const tagValues = (channel) => names.map((name) => tags.get(name + ':' + channel));
  const uploads = [];
  const writes = [];
  const registry = {
    async readIntegrity(name, v) {
      assert.equal(v, version);
      return installed.get(name) ?? null;
    },
    async upload({ name, version: v, bytes, tag }) {
      assert.equal(v, version);
      assert.equal(tag, 'proto-stage-' + version);
      assert.ok(!installed.has(name));
      installed.set(name, integrityOf(bytes));
      tags.set(name + ':' + tag, v);
      uploads.push(name);
    },
    async readTag(name, channel) {
      assert.equal(channel, 'next');
      return tags.get(name + ':' + channel);
    },
    async setTag(name, v, channel) {
      assert.equal(channel, 'next');
      assert.equal(v, version);
      const saved = readProgress();
      assert.equal(saved.receipt.results.find((r) => r.name === name).state, 'attempted');
      tags.set(name + ':' + channel, v);
      writes.push(name);
    },
  };
  const store = () => ({
    async createPlan(_key, value) {
      writeFileSync(planPath, JSON.stringify(value), { flag: 'wx' });
    },
    async loadPlan() {
      try { return JSON.parse(readFileSync(planPath, 'utf8')); }
      catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    },
    async saveProgress(_key, value) {
      writeFileSync(progressPath + '.tmp', JSON.stringify(value));
      renameSync(progressPath + '.tmp', progressPath);
    },
  });
  const request = {
    manifest: { schemaVersion: 1, releaseVersion: version, packages },
    expected: { version, names },
    readTarball: async (path) => artifacts.get(path),
  };
  const release = (entries) => ({ sourceSha: 'a'.repeat(40), version, channel: 'next', entries });
  return { installed, tagValues, uploads, writes, registry, store, request, release, readProgress, packages };
}

test('partial stage cannot initialize promotion; retry then ambiguous write recovers without repeated writes', async (t) => {
  const f = fixture(t);
  await assert.rejects(stageReleaseTarballs({ ...f.request, registry: {
    ...f.registry, async upload(record) {
      if (record.name === names[1]) throw new Error('simulated outage before upload');
      await f.registry.upload(record);
    },
  } }), /Staging upload incomplete/);
  assert.deepEqual(f.uploads, [names[0]]);
  assert.deepEqual(f.tagValues('next'), Array(3).fill('1.1.0-rc.1'));
  const intended = f.release(f.packages);
  await assert.rejects(initializeTagPromotion(intended, f.registry, f.store()), /integrity mismatch/);
  await assert.rejects(runStoredTagPromotion(intended, f.registry, f.store()), /Missing original tag plan/);
  const staged = await stageReleaseTarballs({ ...f.request, registry: f.registry });
  assert.equal(staged.phase, 'staged');
  assert.deepEqual(f.uploads, names);
  const release = f.release(staged.entries);
  await initializeTagPromotion(release, f.registry, f.store());
  await assert.rejects(runStoredTagPromotion(release, {
    ...f.registry, async setTag(...args) {
      await f.registry.setTag(...args);
      if (args[0] === names[1]) throw new Error('simulated lost response after write');
    },
  }, f.store()), /incomplete/);
  assert.deepEqual(f.writes, names.slice(0, 2));
  assert.equal(f.readProgress().receipt.phase, 'incomplete');
  const receipt = await runStoredTagPromotion(release, f.registry, f.store());
  assert.equal(receipt.phase, 'complete');
  assert.deepEqual(f.writes, names);
  assert.deepEqual(f.tagValues('next'), Array(3).fill(version));
  assert.deepEqual(f.tagValues('latest'), Array(3).fill('1.1.0'));
});

test('tag phase independently rejects changed registry integrity after a completed stage', async (t) => {
  const f = fixture(t);
  const staged = await stageReleaseTarballs({ ...f.request, registry: f.registry });
  const release = f.release(staged.entries);
  await initializeTagPromotion(release, f.registry, f.store());
  f.installed.delete(names[2]);
  await assert.rejects(runStoredTagPromotion(release, f.registry, f.store()), (error) =>
    /integrity mismatch/.test(error.cause?.message));
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.tagValues('next'), Array(3).fill('1.1.0-rc.1'));
});
