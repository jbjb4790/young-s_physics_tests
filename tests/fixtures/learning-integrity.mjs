// Tests never regenerate this fixture. Each approved v3.8.0 change is verified
// first, then reversed in memory for the older suites' unchanged SHA-256 checks.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';

export const frozen = JSON.parse(fs.readFileSync(new URL('./learning-v380.json', import.meta.url), 'utf8'));
export const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

export function beforeLearning(file, input) {
  if (!Object.hasOwn(frozen.changed, file)) return input;
  const expected = frozen.changed[file];
  const bytes = Buffer.from(input);
  assert.equal(digest(bytes), expected.sha256, '3.8.0 ' + file);

  let offset = 0;
  const blocks = [];
  for (const [start, end, previous] of expected.reverse) {
    assert.ok(Number.isSafeInteger(start) && Number.isSafeInteger(end));
    assert.ok(offset <= start && start <= end && end <= bytes.length, file);
    blocks.push(bytes.subarray(offset, start), Buffer.from(previous));
    offset = end;
  }
  const old = Buffer.concat([...blocks, bytes.subarray(offset)]);
  assert.equal(digest(old), expected.baseSha256, '3.7.20 ' + file);
  return typeof input === 'string' ? old.toString('utf8') : old;
}
