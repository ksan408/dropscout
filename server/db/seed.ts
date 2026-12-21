import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadConfig } from '../config.js';
import { SqliteDealRepository } from './repository.js';
import { seedDatabase, type SeedResult } from './seedCore.js';

export { seedDatabase, type SeedResult };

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
