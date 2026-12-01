import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkReleaseTag } from '../check-release-tag.mjs';

test('release tag must resolve to the checkout, including an annotated tag', (t) => {
  const workDir = mkdtempSync(join(tmpdir(), 'proto-release-tag-'));
  t.after(() => rmSync(workDir, { recursive: true, force: true }));
  const checkout = join(workDir, 'source');
  const origin = join(workDir, 'origin');
  mkdirSync(checkout);
  const git = (...args) =>
    execFileSync('git', args, { cwd: checkout, encoding: 'utf8', stdio: 'pipe' }).trim();
  git('init', '-q');
  git('init', '-q', '--bare', origin);
  git('remote', 'add', 'origin', origin);
  git('config', 'user.name', 'Release Tag Fixture');
  git('config', 'user.email', 'fixture@example.test');
  git('config', 'commit.gpgsign', 'false');
  writeFileSync(join(checkout, 'VERSION'), '0.3.0-rc.1\n');
  git('add', 'VERSION');
  git('commit', '-qm', 'Version');
  const sha = git('rev-parse', 'HEAD');
  const ref = 'refs/tags/v0.3.0-rc.1';

  assert.equal(checkReleaseTag(checkout), 'missing');
  git('push', '-q', 'origin', `${sha}:${ref}`);
  assert.equal(checkReleaseTag(checkout), 'matches');
  git('push', '-q', 'origin', `:${ref}`);

  git('-c', 'tag.gpgSign=false', 'tag', '-a', '-m', 'Review', 'v0.3.0-rc.1');
  assert.notEqual(git('rev-parse', ref), sha);
  git('push', '-q', 'origin', ref);
  assert.equal(checkReleaseTag(checkout), 'matches');

  git('commit', '--allow-empty', '-qm', 'Different source');
  const wrongCheckout = git('rev-parse', 'HEAD');
  assert.throws(
    () => checkReleaseTag(checkout),
    new RegExp(
      `Release tag v0\\.3\\.0-rc\\.1 points to ${sha} on origin; expected checkout ${wrongCheckout}`
    )
  );
});
