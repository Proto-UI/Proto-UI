import { checkInstalledNpmCli } from './npm-cli-preflight.mjs';
import { createFilePromotionStore } from './promotion-store.mjs';
import { loadReviewedReleaseStage, stageReleaseTarballs } from './stage-release-tarballs.mjs';
import { initializeTagPromotion, runStoredTagPromotion } from './stored-tag-promotion.mjs';

/**
 * Orchestrate a two-phase globally exact workspace release:
 * 1. Verify npm CLI version (`>= 11.21.0` v11 / `>= 12.2.0` v12) & auth env before upload.
 * 2. Upload packed tarballs strictly under `proto-stage-<version>` and verify SHA-512 readback.
 * 3. Probe per-package dist-tag write authorization on `proto-promote-<version>`.
 * 4. Persist an immutable pre-write promotion plan (fresh runs only) and promote consumer tags.
 * 5. Record a durable `release-receipt.json` gating Git tag and GitHub Release creation.
 */
export async function runTwoPhaseRelease({
  rootDir,
  stageDir,
  promotionStateDir,
  version,
  sourceSha,
  resumePublished = false,
  resumePromotion = false,
  registry,
  store = createFilePromotionStore(promotionStateDir),
  checkCli = checkInstalledNpmCli,
}) {
  if (!registry) throw new Error('A registry adapter is required for two-phase publication');
  const cli = checkCli();

  const { expected, manifest, readTarball } = loadReviewedReleaseStage({
    rootDir,
    stageDir,
    version,
  });

  const staged = await stageReleaseTarballs({
    manifest,
    expected,
    readTarball,
    registry,
    allowExistingExact: resumePublished || resumePromotion,
  });

  const authProbe = await registry.verifyDistTagAuthorization({
    entries: staged.entries,
    version: expected.version,
  });

  const release = {
    sourceSha,
    version: expected.version,
    channel: expected.channel,
    entries: staged.entries,
  };

  if (!resumePromotion) {
    await initializeTagPromotion(release, registry, store);
  }

  try {
    const receipt = await runStoredTagPromotion(release, registry, store);
    const summary = {
      schemaVersion: 1,
      phase: receipt.phase,
      npmVersion: cli.npmVersion,
      version: expected.version,
      channel: expected.channel,
      stageTag: staged.stageTag,
      probeTag: authProbe.probeTag,
      sourceSha,
      receipt,
    };
    await store.writeReceipt(summary);
    return summary;
  } catch (error) {
    const summary = {
      schemaVersion: 1,
      phase: 'incomplete',
      npmVersion: cli.npmVersion,
      version: expected.version,
      channel: expected.channel,
      stageTag: staged.stageTag,
      probeTag: authProbe.probeTag,
      sourceSha,
      error: error instanceof Error ? error.message : String(error),
      cause: error?.cause instanceof Error ? error.cause.message : undefined,
      receipt: error?.receipt ?? null,
    };
    try {
      await store.writeReceipt(summary);
    } catch {
      // Preserve the original promotion error if writing the summary also fails.
    }
    throw error;
  }
}
