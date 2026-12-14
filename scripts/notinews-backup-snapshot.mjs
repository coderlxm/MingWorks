#!/usr/bin/env node
import { existsSync } from 'node:fs';
import Database from 'better-sqlite3';

const [sourcePath, destinationPath] = process.argv.slice(2);

if (!sourcePath || !destinationPath) {
  console.error('usage: notinews-backup-snapshot.mjs <source-database> <destination-database>');
  process.exit(64);
}

const source = new Database(sourcePath, { fileMustExist: true });
try {
  await source.backup(destinationPath);
} finally {
  source.close();
}

const snapshot = new Database(destinationPath, { fileMustExist: true });
try {
  const journalMode = snapshot.pragma('journal_mode = DELETE', { simple: true });
  if (journalMode !== 'delete') {
    throw new Error(`snapshot journal_mode must be delete, got ${String(journalMode)}`);
  }
  const integrityResult = snapshot.pragma('integrity_check', { simple: true });
  if (integrityResult !== 'ok') {
    throw new Error(`snapshot integrity_check failed: ${String(integrityResult)}`);
  }
} finally {
  snapshot.close();
}

for (const suffix of ['-wal', '-shm', '-journal']) {
  if (existsSync(`${destinationPath}${suffix}`)) {
    throw new Error(`snapshot left a SQLite companion file: ${destinationPath}${suffix}`);
  }
}
