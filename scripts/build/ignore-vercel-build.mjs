// Runs before package installation. Vercel interprets exit 0 as "skip" and 1
// as "build". Compare both trees, including either side of a rename, against
// the last successful deployment of this branch, even after a batch of pushes.
import { spawnSync } from 'node:child_process';

// Positive list of paths outside www's build. In particular, keep all of
// apps/www (Tailwind scans it), scripts/docs and the compiler's source tree
// (the WC plugin compiles linked entries at build time).
const excluded = [
  '.github/**',
  '.agents/**',
  'AGENTS.md',
  'CONTRIBUTING.md',
  'DCO.md',
  'README.md',
  'README.zh-CN.md',
  'RELEASE_CHECKLIST.md',
  'scripts/ci/**',
  'scripts/test/**',
  'scripts/analysis/**',
  'spec/contracts/**',
  'spec/decisions/**',
  'spec/knowledge/**',
  'spec/prototypes/**',
  'spec/tests/**',
  'internal/baselines/**',
  'internal/compiler/**',
  'internal/governance/**',
  'internal/records/**',
  'native/gpui/crates/*/tests/**',
  'packages/*/test/**',
  'packages/*/*/test/**',
];
const previous = process.env.VERCEL_GIT_PREVIOUS_SHA;
if (!/^[a-f0-9]{40}$/.test(previous ?? '')) {
  console.log('No prior deployment. Building www.');
  process.exitCode = 1;
} else {
  const diff = spawnSync('git', [
    'diff',
    '--quiet',
    '--no-renames',
    '--no-ext-diff',
    previous,
    'HEAD',
    '--',
    '.',
    ...excluded.map((path) => ':(top,exclude,glob)' + path),
  ]);
  const skip = diff.status === 0;
  console.log(skip ? 'No www inputs changed since the last deployment.' : 'Building www.');
  process.exitCode = skip ? 0 : 1;
}
