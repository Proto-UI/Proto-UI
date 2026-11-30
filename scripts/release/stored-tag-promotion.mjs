import { createHash } from 'node:crypto';
import { prepareTagPromotion, promoteReleaseTags } from './tag-promotion.mjs';

const bomDigest = (entries) => createHash('sha256').update(JSON.stringify(
  entries.map(({ name, version, integrity }) => [name, version, integrity]),
)).digest('hex');

function identify({ sourceSha, version, channel, entries }) {
  const parsedVersion = typeof version === 'string' && /^(\d+)\.(\d+)\.(\d+)(?:-([.a-zA-Z0-9-]+))?$/.exec(version);
  if (typeof sourceSha !== 'string' || !/^[a-f0-9]{40}$/.test(sourceSha) ||
      !parsedVersion ||
      !['latest', 'next'].includes(channel) || !Array.isArray(entries) || entries.length === 0 ||
      entries.some((row) => row?.version !== version || typeof row.name !== 'string' ||
        typeof row.integrity !== 'string')) throw new Error('Invalid release identity');
  const expectedChannel = parsedVersion[4] === undefined ? 'latest' : 'next';
  if (channel !== expectedChannel) {
    throw new Error(`VERSION ${version} requires consumer channel ${expectedChannel}`);
  }
  const bom = [...entries].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  return {
    key: ['tag-promotion', 'v1', channel, version].join('/'),
    identity: { sourceSha, version, channel, bomDigest: bomDigest(bom) },
    bom,
  };
}

/**
 * Fresh releases only. createPlan must durably and atomically create an
 * immutable record or reject. Store progress separately. A public upload tag
 * preserves latest/next, but exact versions and eligible ranges can resolve.
 */
export async function initializeTagPromotion(release, registry, store) {
  const { key, identity, bom } = identify(release);
  const plan = await prepareTagPromotion(bom, identity.channel, registry);
  await store.createPlan(key, { identity, plan });
}

/**
 * Both initial and resumed workers use the persisted plan. Never initialize
 * as a recovery fallback. Caller serializes publishers to the same channel
 * and gates release creation on a durable complete result.
 */
export async function runStoredTagPromotion(release, registry, store) {
  const { key, identity } = identify(release);
  const record = await store.loadPlan(key);
  if (!record) throw new Error('Missing original tag plan; do not initialize on retry');
  if (Object.keys(identity).some((field) => record.identity?.[field] !== identity[field]) ||
      record.plan?.channel !== identity.channel || !Array.isArray(record.plan.packages) ||
      bomDigest(record.plan.packages) !== identity.bomDigest) {
    throw new Error('Stored tag plan does not match release identity');
  }
  return promoteReleaseTags(record.plan, registry, (receipt) =>
    store.saveProgress(key, { identity, receipt }));
}
