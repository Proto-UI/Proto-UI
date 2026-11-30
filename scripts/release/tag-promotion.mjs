import { Buffer } from 'node:buffer';

function checkChannel(channel) {
  if (channel !== 'latest' && channel !== 'next') throw new Error('Invalid consumer channel');
}

function checkBom(entries) {
  if (!Array.isArray(entries) || entries.length === 0) throw new Error('Empty release BOM');
  const names = new Set();
  return entries.map((entry) => {
    const { name, version, integrity } = entry ?? {};
    const digest = typeof integrity === 'string' && integrity.match(/^sha512-([A-Za-z0-9+/]{86}==)$/);
    if (typeof name !== 'string' || !name || names.has(name) ||
        typeof version !== 'string' || !version || !digest ||
        Buffer.from(digest[1], 'base64').toString('base64') !== digest[1]) {
      throw new Error('Invalid or duplicate release BOM entry');
    }
    names.add(name);
    return { name, version, integrity };
  });
}

function tagValue(value) {
  if (value !== null && (typeof value !== 'string' || !value)) {
    throw new Error('Expected an exact registry tag value or null');
  }
  return value;
}

export async function verifyReleaseIntegrity(entries, registry) {
  for (const { name, version, integrity } of checkBom(entries)) {
    if ((await registry.readIntegrity(name, version)) !== integrity) {
      throw new Error(`Registry integrity mismatch or missing version: ${name}@${version}`);
    }
  }
}

/**
 * Construct the immutable pre-write plan. Missing tags are null. The caller
 * owns persistence and serialization across all publishers to this channel.
 */
export async function prepareTagPromotion(entries, channel, registry) {
  checkChannel(channel);
  const bom = checkBom(entries);
  await verifyReleaseIntegrity(bom, registry);
  const packages = [];
  for (const entry of bom) {
    packages.push({ ...entry, before: tagValue(await registry.readTag(entry.name, channel)) });
  }
  return { schema: 1, channel, packages };
}

/**
 * Run or resume the original plan. Recording a complete receipt is the
 * caller's gate for creating a release. The registry does not offer CAS, so
 * the caller still needs a single writer and must not assume atomic promotion.
 * No npm command or GitHub Release call is made here.
 */
export async function promoteReleaseTags(plan, registry, persist) {
  if (plan?.schema !== 1) throw new Error('Unsupported tag plan schema');
  if (typeof persist !== 'function') throw new Error('A durable receipt writer is required');
  const { channel } = plan;
  checkChannel(channel);
  const entries = checkBom(plan.packages).map((entry, i) => ({
    ...entry, before: tagValue(plan.packages[i].before),
  }));
  const receipt = {
    plan: { schema: 1, channel, packages: entries },
    phase: 'planned',
    results: entries.map(({ name, before }) => ({ name, observed: before, state: 'pending' })),
  };
  const save = () => persist(structuredClone(receipt));
  let attempted = null;
  try {
    // Revalidate the full immutable BOM, including on resume, before writing.
    await verifyReleaseIntegrity(entries, registry);
    await save();
    // Reject an already drifted later package before touching any tag.
    for (const entry of entries) {
      const current = tagValue(await registry.readTag(entry.name, channel));
      if (current !== entry.before && current !== entry.version) {
        throw new Error(`Tag drift on ${entry.name}: ${current}`);
      }
    }
    for (const [i, { name, before, version }] of entries.entries()) {
      const row = receipt.results[i];
      const current = tagValue(await registry.readTag(name, channel));
      row.observed = current;
      if (current !== before && current !== version) throw new Error(`Tag drift on ${name}: ${current}`);
      if (current === version) {
        row.state = 'already-target';
      } else {
        row.state = 'attempted';
        // Record intent before the externally observable write.
        await save();
        // The persistence call can take time; narrow the race again.
        const immediate = tagValue(await registry.readTag(name, channel));
        row.observed = immediate;
        if (immediate === version) {
          row.state = 'already-target';
        } else {
          if (immediate !== before) throw new Error(`Tag drift on ${name}: ${immediate}`);
          attempted = row;
          await registry.setTag(name, version, channel);
          row.observed = tagValue(await registry.readTag(name, channel));
          attempted = null;
          if (row.observed !== version) {
            row.state = 'unconfirmed';
            throw new Error(`Tag readback mismatch for ${name}`);
          }
          row.state = 'promoted';
        }
      }
      await save();
    }
    for (const [i, { name, version }] of entries.entries()) {
      const row = receipt.results[i];
      row.observed = tagValue(await registry.readTag(name, channel));
      if (row.observed !== version) {
        row.state = 'drifted';
        throw new Error(`Final tag mismatch for ${name}`);
      }
    }
    receipt.phase = 'complete';
    await save();
    return receipt;
  } catch (cause) {
    if (attempted) {
      attempted.state = 'unconfirmed';
      try {
        attempted.observed = tagValue(await registry.readTag(attempted.name, channel));
      } catch {
        attempted.state = 'unknown';
        attempted.observed = null;
      }
    }
    receipt.phase = 'incomplete';
    let persistenceFailure;
    try { await save(); } catch (error) { persistenceFailure = error; }
    const failure = new Error('Tag promotion incomplete; do not create a release', { cause });
    failure.receipt = receipt;
    if (persistenceFailure) failure.persistenceFailure = persistenceFailure;
    throw failure;
  }
}
