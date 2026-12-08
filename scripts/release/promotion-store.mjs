import { randomUUID } from 'node:crypto';
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;

function validateKey(key) {
  if (typeof key !== 'string' || !key) {
    throw new Error('Promotion store key must be a non-empty string');
  }
  const segments = key.split('/');
  if (
    segments.some(
      (segment) => !segment || segment === '.' || segment === '..' || !SAFE_SEGMENT.test(segment)
    )
  ) {
    throw new Error(`Invalid promotion store key: ${key}`);
  }
  return segments.join('__');
}

function assertNotSymlink(filePath) {
  const stats = lstatSync(filePath);
  if (stats.isSymbolicLink() || !stats.isFile()) {
    throw new Error(`Promotion store entry must be a regular file: ${filePath}`);
  }
}

function assertConfined(rootReal, filePath) {
  const real = realpathSync(filePath);
  const rel = relative(rootReal, real);
  if (!rel || rel === '..' || rel.startsWith('../') || rel.startsWith('..\\') || isAbsolute(rel)) {
    throw new Error(`Promotion store path escapes state directory: ${filePath}`);
  }
}

function readJsonOrNull(rootReal, filePath) {
  try {
    assertNotSymlink(filePath);
    assertConfined(rootReal, filePath);
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') return null;
    throw error;
  }
}

function atomicWriteJson(rootDir, filePath, value) {
  mkdirSync(rootDir, { recursive: true });
  const rootReal = realpathSync(rootDir);
  const tmpPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx', encoding: 'utf8' });
  try {
    assertConfined(rootReal, tmpPath);
    renameSync(tmpPath, filePath);
  } catch (error) {
    rmSync(tmpPath, { force: true });
    throw error;
  }
}

/**
 * Durable filesystem store for two-phase release tag promotion.
 * Plans are created exclusively (`wx`) and remain immutable across retries;
 * progress receipts and summary receipts are replaced via atomic rename.
 */
export function createFilePromotionStore(stateDir) {
  if (typeof stateDir !== 'string' || !stateDir.trim()) {
    throw new Error('Promotion state directory is required');
  }
  const rootDir = resolve(stateDir);
  const planPath = (key) => join(rootDir, `${validateKey(key)}.plan.json`);
  const progressPath = (key) => join(rootDir, `${validateKey(key)}.progress.json`);
  const receiptPath = join(rootDir, 'release-receipt.json');

  return {
    rootDir,
    receiptPath,
    async createPlan(key, record) {
      mkdirSync(rootDir, { recursive: true });
      const rootReal = realpathSync(rootDir);
      const target = planPath(key);
      writeFileSync(target, `${JSON.stringify(record, null, 2)}\n`, {
        flag: 'wx',
        encoding: 'utf8',
      });
      assertConfined(rootReal, target);
    },
    async loadPlan(key) {
      let rootReal;
      try {
        rootReal = realpathSync(rootDir);
      } catch (error) {
        if (error && typeof error === 'object' && error.code === 'ENOENT') return null;
        throw error;
      }
      return readJsonOrNull(rootReal, planPath(key));
    },
    async saveProgress(key, record) {
      atomicWriteJson(rootDir, progressPath(key), record);
    },
    async loadProgress(key) {
      let rootReal;
      try {
        rootReal = realpathSync(rootDir);
      } catch (error) {
        if (error && typeof error === 'object' && error.code === 'ENOENT') return null;
        throw error;
      }
      return readJsonOrNull(rootReal, progressPath(key));
    },
    async writeReceipt(record) {
      atomicWriteJson(rootDir, receiptPath, record);
    },
    async readReceipt() {
      let rootReal;
      try {
        rootReal = realpathSync(rootDir);
      } catch (error) {
        if (error && typeof error === 'object' && error.code === 'ENOENT') return null;
        throw error;
      }
      return readJsonOrNull(rootReal, receiptPath);
    },
  };
}
