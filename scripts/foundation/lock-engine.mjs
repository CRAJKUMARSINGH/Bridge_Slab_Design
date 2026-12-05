#!/usr/bin/env node
/**
 * F1b — Pins every calculation module with LF line endings.
 * Any change to engine math MUST be accompanied by `npm run lock:engine`.
 * This is what makes "silently patched a formula" impossible.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { hashEngineSource } from './hash-engine-source.mjs';

const manifest = JSON.parse(readFileSync('foundation/manifest.json', 'utf8'));
const lock = {};
for (const rel of manifest.engineModules) {
  lock[rel] = hashEngineSource(rel);
}
writeFileSync('foundation/engine.lock.json', JSON.stringify(lock, null, 2) + '\n');
console.log(`engine.lock.json written — ${Object.keys(lock).length} modules pinned`);
