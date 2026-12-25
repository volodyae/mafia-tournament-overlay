#!/usr/bin/env node
const pool = require('../config/database');
const { getMigrationStatus, runPendingMigrations } = require('../config/migrations');

async function main() {
  const statusOnly = process.argv.includes('--status');
  try {
    if (statusOnly) {
      const list = await getMigrationStatus(pool);
      for (const item of list) {
        const mark = item.applied ? '[APPLIED]' : '[PENDING]';
        console.log(`${mark} ${item.version} — ${item.name}`);
      }
    } else {
      const res = await runPendingMigrations(pool);
      console.log(`Migrations complete: ${res.appliedNow} applied now (${res.total} total tracked).`);
    }
    await pool.end();
    process.exit(0);
  } catch (err) {
    console.error('Migration error:', err.message);
    try { await pool.end(); } catch (_) {}
    process.exit(1);
  }
}

main();
