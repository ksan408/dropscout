import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { DEFAULT_APP_SETTINGS } from '../../shared/types.js';
import { loadConfig } from '../config.js';
import { SqliteDealRepository, type DealRepository } from './repository.js';
import { buildSeedDeals, buildSeedTrials, STARTER_FEEDS, STARTER_WATCH_RULES } from './seedData.js';

export interface SeedResult {
  dealsSeeded: number;
  feedsSeeded: number;
  trialsSeeded: number;
  rulesSeeded: number;
}

export async function seedDatabase(
  repo: DealRepository,
  options: { reset?: boolean } = {},
): Promise<SeedResult> {
  if (options.reset) {
    await repo.clearAllData();
  }

  for (const feed of STARTER_FEEDS) {
    await repo.upsertFeed(feed);
  }
  for (const rule of STARTER_WATCH_RULES) {
    await repo.upsertWatchRule(rule);
  }

  const now = Date.now();
  const deals = buildSeedDeals(now);
  for (const deal of deals) {
    await repo.upsertDeal(deal);
  }

  const trials = buildSeedTrials(now);
  for (const trial of trials) {
    await repo.upsertTrial(trial);
  }

  const currentSettings = await repo.getSettings();
  await repo.updateSettings({
    ...DEFAULT_APP_SETTINGS,
    ...currentSettings,
    hideTraps: { ...DEFAULT_APP_SETTINGS.hideTraps, ...currentSettings.hideTraps },
  });
  await repo.setMetaValue('last_synced_at', new Date(now).toISOString());

  return {
    dealsSeeded: deals.length,
    feedsSeeded: STARTER_FEEDS.length,
    trialsSeeded: trials.length,
    rulesSeeded: STARTER_WATCH_RULES.length,
  };
}

export async function runCliSeed(options: { reset?: boolean } = {}): Promise<SeedResult> {
  const config = loadConfig();
  const repo = new SqliteDealRepository(config.dbPath);
  try {
    const result = await seedDatabase(repo, options);
    const counts = await repo.getCountsByLane(true);
    console.log(
      `DropScout seed complete (${config.dbPath}): ` +
        `${result.dealsSeeded} deals (ALL=${counts.ALL}, FREEBIE=${counts.FREEBIE}, BOGO=${counts.BOGO}, COUPON=${counts.COUPON}, TRIAL=${counts.TRIAL}), ` +
        `${result.feedsSeeded} feeds, ${result.trialsSeeded} trials, ${result.rulesSeeded} watch rules.`,
    );
    return result;
  } finally {
    await repo.close();
  }
}

const isDirectEntry =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  const reset = process.argv.includes('--reset');
  runCliSeed({ reset }).catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
}
