// Tests never regenerate this fixture. Each approved v3.8.0 change is verified
// first, then reversed in memory for the older suites' unchanged SHA-256 checks.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import {release} from './current-release.mjs';

export const frozen = JSON.parse(fs.readFileSync(new URL('./learning-v380.json', import.meta.url), 'utf8'));
export const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

// Only the data URLs on the HTML pages and the new concept group changed here.
// Every projected byte is checked against the original learning-v380 digest.
export function beforeMidterm(file, input) {
  if (file === 'site/assets/data/learning-tags.js') {
    const source = input.toString('utf8');
    const start = source.indexOf('    "physics2-basic-r05": {');
    const end = source.indexOf('    "physics2-basic-r11": {', start);
    assert.ok(start > 0 && end > start, '물리2 5회 개념 위치');
    const group = source.slice(start, end);
    assert.equal((group.match(/"physics[^"]+":/g) || []).length, 1);
    return Buffer.from(source.slice(0, start) + source.slice(end));
  }
  if (!['site/index.html', 'site/portal.html', 'site/report.html'].includes(file)) return input;
  const text = input.toString('utf8');
  assert.equal(text.split(release.catalogScript).length, 2, '3.8.0 이후 카탈로그 버전 ' + file);
  assert.equal(text.split(release.tagsScript).length, file === 'site/report.html' ? 1 : 2,
    '3.8.0 이후 개념 파일 버전 ' + file);
  return text.replace(release.catalogScript, release.priorCatalogScript)
    .replace(release.tagsScript, 'data/learning-tags.js?v=' + frozen.version);
}

export function beforeLearning(file, input) {
  if (!Object.hasOwn(frozen.changed, file)) return input;
  const expected = frozen.changed[file];
  const bytes = Buffer.from(beforeMidterm(file, input));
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
