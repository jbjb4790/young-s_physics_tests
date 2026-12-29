import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {release} from './fixtures/current-release.mjs';
import {beforeLearning, beforeMidterm, digest, frozen} from './fixtures/learning-integrity.mjs';

const bytes = file => fs.readFileSync(new URL('../' + file, import.meta.url));
const read = file => bytes(file).toString('utf8');
const base = JSON.parse(read('tests/fixtures/r08-baseline-v3719.json'));
const pages = ['site/index.html', 'site/portal.html', 'site/report.html'];
const changed = [
  'apps-script/Code.gs', 'site/assets/api.js', 'site/assets/app.js',
  'site/assets/portal.js', 'site/assets/report.js', ...pages
];
const shared = ['learning-grading.js', 'learning.js'];
const analysis = ['data/learning-tags.js', 'learning-concepts.js', 'learning-sheets.js', 'learning-ui.js'];
const added = [...shared, ...analysis, 'learning.css', 'learning-sheets.css'].map(file => 'site/assets/' + file);

test('3.8.0 변경 경로와 신규 모듈을 각각 고정하고 기존 보호 파일과 역패치 결과를 검증한다', () => {
  assert.equal(frozen.version, release.learningVersion);
  assert.equal(frozen.base, '3.7.20');
  assert.deepEqual(Object.keys(frozen.changed).sort(), [...changed].sort());
  assert.deepEqual(Object.keys(frozen.added).sort(), [...added].sort());
  for (const file of added) assert.equal(digest(beforeMidterm(file, bytes(file))), frozen.added[file], file);
  for (const [file, hash] of Object.entries(base.protectedFiles)) {
    assert.equal(digest(beforeLearning(file, bytes(file))), hash, file);
  }
  for (const file of pages) {
    const previous = beforeLearning(file, read(file));
    assert.ok(previous.includes(release.priorCatalogScript));
    assert.equal(digest(previous.replace(release.priorCatalogScript, 'catalog.js?v=3.7.19-p2r04')), base.htmlHashes[file], file);
  }
});

test('수정 허용 경로도 고정한 버전과 한 바이트라도 다르면 이전 버전 복원을 중단한다', () => {
  for (const file of changed) {
    const altered = bytes(file);
    altered[0] ^= 1;
    assert.throws(() => beforeLearning(file, altered), /3\.8\.0/);
  }
});

test('세 화면에서 공통 모듈, 화면별 기능과 진입 스크립트가 올바른 순서와 캐시 버전으로 한 번씩 로드된다', () => {
  const boot = [
    'runtime-config.js?v=3.3.0', 'launch.js?v=3.3.0', 'config.js?v=3.3.0',
    'data/' + release.catalogScript, 'data/demo-data.js?v=3.6.3',
    'core.js?v=3.7.17-r03-fix', 'api.js?v=' + release.learningVersion
  ];
  const share = ['share-config.js?v=3.6.7', 'share-link.js?v=3.6.7'];
  const details = [
    ['app', '3.7.13', ['csv-import.js?v=3.6.3', 'xlsx-import.js?v=3.6.3', ...share]],
    ['portal', '3.7.8', share],
    ['report', '3.6.3', ['vendor/docx-export.bundle.js?v=3.6.9']]
  ];
  const versioned = paths => paths.map(file => file === 'data/learning-tags.js'
    ? release.tagsScript : file + '?v=' + release.learningVersion);
  pages.forEach((page, i) => {
    const [role, theme, legacy] = details[i];
    const html = read(page);
    const scripts = [...html.matchAll(/<script src="assets\/([^"]+)"><\/script>/g)].map(m => m[1]);
    const styles = [...html.matchAll(/<link rel="stylesheet" href="assets\/([^"]+)">/g)].map(m => m[1]);
    const extra = role === 'report' ? [] : analysis;
    const css = role === 'report' ? ['learning.css'] : ['learning.css', 'learning-sheets.css'];
    assert.equal((html.match(/<script\b/g) || []).length, scripts.length);
    assert.deepEqual(scripts, [...boot, ...legacy, ...versioned([...shared, ...extra, role + '.js'])], page);
    assert.deepEqual(styles, ['styles.css?v=' + theme, ...versioned(css)], page);
    for (const url of [...scripts, ...styles]) {
      const path = 'site/assets/' + url.split('?')[0];
      assert.ok(bytes(path).length > 0, path);
    }
    assert.ok(html.includes('<body class="' + role + '-page">'));
  });
});

test('교사용 학습 관리 버튼, 학생용 맞춤 학습 탭과 성적표의 표시 영역이 분리되어 있다', () => {
  const [teacher, portal, report] = pages.map(read);
  const teacherButtons = ['ypClassPrint', 'ypStudyOpen', 'ypHubClose'];
  for (const id of teacherButtons) {
    const element = new RegExp('<button [^>]*id="' + id + '"[^>]*>([^<]+)</button>').exec(teacher);
    assert.ok(element?.[1].trim(), id);
    assert.match(element[0], /type="button"/);
  }
  assert.match(teacher, /<section id="ypTeacherHub"[^>]* hidden>/);
  assert.match(teacher, /id="ypGradeTools" hidden/);
  for (const studentPage of [portal, report]) {
    assert.doesNotMatch(studentPage, /id="(?:ypClassPrint|ypStudyOpen|ypTeacherHub|ypGradeTools)"/);
  }
  assert.match(portal, /<meta name="robots" content="noindex,nofollow">/);
  assert.match(portal, /<button type="button"[^>]* data-portal-tab="study">맞춤 학습<\/button>/);
  assert.match(report, /<main id="reportRoot"/);
  assert.doesNotMatch(report, /data-portal-tab=/);
});
