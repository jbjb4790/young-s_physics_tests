import {beforeLearning} from './fixtures/learning-integrity.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import {release, beforeBasicR04, beforeAdvancedR08} from './fixtures/current-release.mjs';
import {png, pixelCrop} from './fixtures/png-assets.mjs';
import {bootstrapDataset} from './fixtures/roster-server-harness.mjs';

const bytes = file => fs.readFileSync(new URL('../' + file, import.meta.url));
const read = file => bytes(file).toString('utf8');
const json = file => JSON.parse(read(file));
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const clone = value => JSON.parse(JSON.stringify(value));
const catalog = json('site/assets/data/catalog.json');
const baseline = json('tests/fixtures/r04-basic-baseline-v3718.json');
const ID = 'physics2-basic-r04';
const R03 = 'physics2-basic-r03';
const archived = R03 + '-concept16-archive';
const R07 = 'physics2-advanced-r07';
const exam = catalog.exams.find(e => e.examId === ID);
const points = [20, 10, 10, 10, 20, 10, 10, 10];
const numbers = [1, 2, 3, 4, 5, 6, 7, 8];
const partial = ['P1', '1', '0', '4.5', '15', '1', '', '1'];
const full = Array(8).fill('1');
const browser = vm.createContext({
  window: {YP_CATALOG: clone(catalog), YP_CONFIG: {}},
  console, setTimeout, clearTimeout, URL, TextEncoder, TextDecoder, Blob
});
vm.runInContext(read('site/assets/core.js'), browser);
vm.runInContext(read('site/assets/csv-import.js'), browser);
const {YP} = browser.window;

test('물리2 일반 4회만 활성화하고 v3.7.18의 나머지 48개 정의와 기존 문항은행 34개를 보존한다', () => {
  assert.equal(baseline.placeholder.examId, ID);
  assert.equal(baseline.placeholder.status, 'coming-soon');
  assert.deepEqual(beforeBasicR04(exam), baseline.placeholder);
  const r04Catalog = beforeAdvancedR08(catalog);
  assert.deepEqual(r04Catalog.exams.map(e => e.examId), baseline.examIds);
  assert.deepEqual(catalog.courses, baseline.courses);
  assert.deepEqual(r04Catalog.operatingPolicy, baseline.operatingPolicy);
  assert.equal(Object.keys(baseline.examHashes).length, 48);
  for (const e of r04Catalog.exams.filter(e => e.examId !== ID)) {
    assert.equal(sha(JSON.stringify(e)), baseline.examHashes[e.examId], e.examId);
  }
  assert.equal(Object.keys(baseline.existingBankHashes).length, 34);
  for (const [file, expected] of Object.entries({...baseline.existingBankHashes, ...baseline.protectedFiles})) {
    assert.equal(sha(beforeLearning(file, bytes(file))), expected, file);
  }
});

test('교사·성적표·통합 포털은 같은 최신 카탈로그를 읽고 개별 JSON도 8문항과 일치한다', () => {
  const mirror = vm.createContext({window: {}});
  vm.runInContext(read('site/assets/data/catalog.js'), mirror);
  assert.deepEqual(clone(mirror.window.YP_CATALOG), catalog);
  assert.deepEqual(json('site/assets/data/questions/' + ID + '.json'), exam);
  assert.equal(json('package.json').version, release.version);
  assert.equal(catalog.featureVersion, release.featureVersion);
  for (const [file, expected] of Object.entries(baseline.htmlHashes)) {
    const html = read(file);
    assert.match(html, release.catalogPattern);
    assert.equal(sha(beforeLearning(file, html).replace(release.priorCatalogScript, 'catalog.js?v=3.7.18-r07')), expected, file);
  }
  assert.equal(catalog.exams.length, release.examCount);
  const ready = catalog.exams.filter(e => e.status === 'ready');
  assert.equal(ready.length, release.readyExams);
  assert.equal(ready.flatMap(e => e.questions).length, release.readyQuestions);
  assert.equal(YP.readyExams().filter(e => e.examId === ID).length, 1);
  assert.equal(YP.hasRecordVariants(exam), false);
  assert.equal(exam.assessmentType, 'weekly');
  assert.equal(exam.section, 'mechanics');
  assert.equal(exam.courseId, 'physics2-basic');
  assert.equal(exam.round, 4);
  assert.match(exam.title, /충돌/);
  assert.match(exam.configVersion, /3\.7\.19/);
});

test('원문 1~8번의 배점과 1·5·6번의 소문항 배점을 지켜 100점으로 채점한다', () => {
  assert.deepEqual(exam.questions.map(q => q.no), numbers);
  assert.deepEqual(exam.questions.map(q => q.maxPoints), points);
  assert.equal(exam.questions.reduce((sum, q) => sum + q.maxPoints, 0), 100);
  for (const q of exam.questions) {
    assert.equal(q.type, 'subjective');
    assert.equal(q.inputMode, 'achievement');
    assert.ok(q.rubric.every(r => r.criterion.trim() && r.points > 0));
    assert.equal(q.rubric.reduce((sum, r) => sum + r.points, 0), q.maxPoints);
    assert.ok(q.unit.trim() && q.topic.trim() && q.answer.trim());
    assert.ok(q.explanation.length >= 2 && q.formulas.length && q.commonMistakes.length);
    assert.ok(!['needs-review', 'ambiguous'].includes(q.reviewStatus));
  }
  for (const [n, weights] of [[1, [10, 10]], [5, [10, 10]], [6, [5, 5]]]) {
    assert.deepEqual(exam.questions[n - 1].rubric.map(r => r.points), weights);
  }
});

test('제출한 주간테스트 PDF 해시, 검수 해설 링크, 원본 2쪽과 8문항의 픽셀을 확인한다', () => {
  const assets = json('docs/validation/' + ID + '-original-assets.json');
  const original = bytes('site/' + exam.pdf);
  const solution = bytes('site/' + exam.solutionPdf);
  assert.equal(sha(original), 'feb3bd7e3a58c58650d5642cd8e0b8df4230df567c9a66b496b7df38da789231');
  assert.equal(assets.questionPdf.sha256, sha(original));
  assert.equal(assets.solutionHwp.sha256, '42f11e79ad05248c9decbb2be287b00363fdc6b57def4c1bbd038a510b864c86');
  assert.equal(solution.toString('ascii', 0, 5), '%PDF-');
  assert.ok(solution.subarray(-256).includes('%%EOF'));
  assert.equal(exam.solutionPdf, exam.reviewedSolutionPdf);
  assert.notEqual(sha(original), sha(solution));
  assert.equal(exam.assetProvenance.redrawn, false);
  assert.equal(exam.assetProvenance.retypedQuestionText, false);
  assert.equal(new Set(exam.pages).size, 5);
  assert.equal(exam.pages.length, 5);
  for (const [i, file] of exam.pages.entries()) {
    const meta = assets.pages[file];
    assert.equal(sha(bytes('site/' + file)), meta.sha256, file);
    const {width, height} = png(file);
    assert.deepEqual([width, height], [meta.width, meta.height], file);
    if (i < 2) assert.deepEqual([width, height], [1653, 2337]);
  }
  const hashes = new Set();
  for (const q of exam.questions) {
    const meta = assets.crops[q.no];
    assert.equal(meta.sourcePdfPage, q.no <= 4 ? 1 : 2);
    assert.deepEqual(q.image, {page: meta.page, crop: meta.crop});
    const crop = pixelCrop(png(exam.pages[q.image.page - 1]), q.image.crop);
    assert.equal(sha(crop), meta.pixel_sha256, 'Q' + q.no);
    assert.ok(crop.some(v => v < 128), 'Q' + q.no + ' 빈 이미지');
    hashes.add(sha(crop));
  }
  assert.equal(hashes.size, 8);
});

test('3·4·8번은 공통 지문과 해당 문제를 원본 크기로 복사하고 16픽셀 간격만 추가한다', () => {
  const assets = json('docs/validation/' + ID + '-original-assets.json');
  assert.equal(Object.keys(assets.composites).length, 3);
  for (const no of [3, 4, 8]) {
    const {page, crop} = exam.questions[no - 1].image;
    const file = exam.pages[page - 1];
    const {width, height, rgb} = png(file);
    assert.deepEqual(crop, [0, 0, width, height]);
    const {parts, gap} = assets.composites[file];
    assert.equal(gap, 16);
    assert.equal(parts.length, 2);
    const expected = Buffer.alloc(width * height * 3, 255);
    let bottom = 0;
    for (const [i, part] of parts.entries()) {
      assert.equal(part.sourcePage, no === 8 ? 2 : 1);
      const [x, y, w, h] = part.destination;
      assert.deepEqual(part.sourceCrop.slice(2), [w, h]);
      assert.ok(x >= 0 && x + w <= width && y >= 0 && y + h <= height);
      if (i) assert.equal(y - bottom, gap);
      const raw = pixelCrop(png(exam.pages[part.sourcePage - 1]), part.sourceCrop);
      for (let row = 0; row < h; row++) {
        raw.copy(expected, ((y + row) * width + x) * 3, row * w * 3, (row + 1) * w * 3);
      }
      bottom = y + h;
    }
    assert.equal(sha(rgb), sha(expected), file);
    assert.ok(parts[1].sourceCrop[1] > parts[0].sourceCrop[1] + parts[0].sourceCrop[3]);
  }
});

test('원문 재도전 8개와 동형 문제 8개는 학생 화면에서 각각 정답 한 개만 인정한다', () => {
  for (const q of exam.questions) {
    for (const kind of ['originalRetry', 'similarProblem']) {
      const item = q[kind];
      assert.equal(item.inputMode, 'choice');
      assert.equal(YP.normalizeChoiceChallenge(item).valid, true);
      assert.ok([4, 5].includes(item.choices.length));
      assert.equal(new Set(item.choices.map(c => c.replace(/\s+/g, ''))).size, item.choices.length);
      assert.equal(item.answer, item.choices[item.correctChoice - 1]);
      for (let i = 1; i <= item.choices.length; i++) {
        assert.equal(YP.checkChoiceAnswer(String(i), item), i === item.correctChoice, q.no + ' ' + kind);
      }
    }
    assert.ok(q.similarProblem.prompt.trim() && q.similarProblem.explanation.trim());
  }
});

test('교사용 성적 입력에서 1과 P1, 부분점수, 공란, 실제 배점 초과를 구분한다', () => {
  assert.equal(YP.calculateResult(exam, full).score, 100);
  assert.equal(YP.calculateResult(exam, Array(8).fill('0')).score, 0);
  const result = YP.calculateResult(exam, partial);
  assert.equal(result.valid, true);
  assert.equal(result.score, 50.5);
  assert.deepEqual(Array.from(result.scoring, s => s.score), [1, 10, 0, 4.5, 15, 10, null, 10]);
  assert.equal(result.counts.ungraded, 1);
  for (const q of exam.questions) {
    assert.equal(YP.parseQuestionInput('-1', q).valid, false);
    assert.equal(YP.parseQuestionInput(String(q.maxPoints + 0.5), q).valid, false);
  }
});

test('3회차 8문항과 보관 16문항을 구분하고 역학 총괄에는 일반반 현행 3·4회차만 합산한다', () => {
  const total = YP.getExam('physics2-basic-total-mechanics');
  assert.equal(total.historyExamIds.filter(id => id === ID).length, 1);
  const record = {examId: ID, courseId: exam.courseId, studentId: 'stu_a', school: '가고',
    name: '테스트학생', resultInputs: partial, token: 'r04-token', fingerprint: 'r04-fp'};
  const prior = {...record, examId: R03, resultInputs: full, token: 'r03-token'};
  const older = {...prior, resultInputs: Array(16).fill('1'), token: 'archived-token'};
  const advanced = {...record, examId: R07, courseId: 'physics2-advanced', resultInputs: Array(7).fill('1')};
  assert.equal(YP.getExamForRecord(prior).resolvedExamId, R03);
  assert.equal(YP.getExamForRecord(older).resolvedExamId, archived);
  assert.equal(YP.getExamForRecord(advanced).questions.length, 7);
  const history = YP.computeHistorySummary(total, record, [prior, older, advanced, record]);
  assert.deepEqual(Array.from(history.records, r => r.examId), [R03, ID]);
  assert.equal(history.score, 150.5);
  assert.equal(history.maxScore, 200);
  assert.equal(history.records[1].token, record.token);
  assert.equal(history.records[1].fingerprint, record.fingerprint);
});

function mockServer() {
  const d = bootstrapDataset();
  const Sheet = d.sheets.get('Students').constructor;
  Sheet.prototype.autoResizeColumns = function () { return this; };
  Sheet.prototype.clearContents = function () { this.cells = []; return this; };
  d.props.setProperty('STUDENT_PORTAL_MIGRATION_COMPLETE', '1');
  return d;
}

test('Apps Script 동기화를 반복해도 4회만 8행 늘고 3회 현행·보관과 심화 7회, 학생·성적은 유지된다', () => {
  const d = mockServer();
  const frozen = ['Students', 'Reports', 'ClassMembers'].map(name => [name, clone(d.rows(name))]);
  const r04Catalog = beforeAdvancedR08(catalog);
  const previous = clone(r04Catalog);
  previous.exams = previous.exams.map(beforeBasicR04);
  const prior = d.ctx.syncCatalog_(previous);
  assert.equal(prior.questions, 349);
  for (let i = 0; i < 2; i++) {
    const sync = d.ctx.syncCatalog_(clone(r04Catalog));
    assert.equal(sync.questions, prior.questions + 8);
    assert.equal(sync.recordVariantsSupported, true);
    const rows = clone(d.ctx.getQuestionRows_(ID));
    assert.deepEqual(rows.map(r => Number(r.QuestionNo)), numbers);
    assert.deepEqual(rows.map(r => Number(r.MaxPoints)), points);
    for (const [id, count] of [[R03, 8], [archived, 16], [R07, 7]]) {
      assert.equal(d.ctx.getQuestionRows_(id).length, count);
    }
    for (const [name, rows] of frozen) assert.deepEqual(clone(d.rows(name)), rows, name);
  }
});

test('가상 학생의 저장과 수정, 포털과 개별 성적표에서 8문항·점수·링크가 일치한다', () => {
  const d = mockServer();
  d.ctx.syncCatalog_(clone(catalog));
  const before = clone(d.rows('Reports'));
  const [[, tokenA, fpA], [, tokenB, fpB]] = d.rows('Students');
  const request = {examId: ID, studentId: 'stu_a', name: '홍길동', school: '가고',
    grade: '2', classNo: '1반 2번', resultInputs: full, partialModes: Array(8).fill(false)};
  const created = d.ctx.saveReport_(request);
  assert.ok(created.created);
  assert.equal(created.record.score, 100);
  const updated = d.ctx.saveReport_({...request, resultInputs: partial});
  assert.ok(updated.updated);
  assert.equal(updated.token, created.token);
  assert.equal(updated.fp, created.fp);
  assert.equal(updated.record.score, 50.5);
  assert.equal(updated.record.counts.ungraded, 1);
  assert.equal(d.rows('Reports').length, before.length + 1);
  assert.deepEqual(clone(d.rows('Reports').slice(0, before.length)), before);
  assert.throws(() => d.ctx.calculateScoring_(ID, Array(9).fill('1'), []), /문항 수/);
  assert.throws(() => d.ctx.calculateScoring_(ID, ['21', '11'], []), /1번.*2번/);
  const report = d.ctx.getReport_(created.token, created.fp);
  const detail = d.ctx.getStudentExamDetail_(tokenA, fpA, created.token);
  assert.equal(report.stats.perQuestion.length, 8);
  assert.equal(report.questions.length, 8);
  assert.equal(detail.record.score, 50.5);
  assert.equal(detail.questionSourceExamId, ID);
  const merged = YP.resolveRecordDetail(detail);
  assert.deepEqual(clone(merged.exam.questions.map(q => q.image)), exam.questions.map(q => q.image));
  assert.deepEqual(clone(merged.exam.questions.map(q => q.answer)), exam.questions.map(q => q.answer));
  const portal = d.ctx.getStudentPortal_(tokenA, fpA);
  assert.equal(portal.reports.find(r => r.examId === ID).reportToken, created.token);
  assert.throws(() => d.ctx.getStudentExamDetail_(tokenB, fpB, created.token),
    err => err.code === 'PORTAL_REPORT_MISMATCH');
});

test('제공 CSV의 Q1~Q8은 실제 가져오기와 서버 일괄 저장을 거쳐 100점으로 나온다', () => {
  const csv = read('sample-data/' + ID + '-example.csv');
  const {students} = (browser.YP_CSV || browser.window.YP_CSV).importText(csv, exam);
  assert.equal(students.length, 1);
  const student = students[0];
  assert.deepEqual(clone(student.errors), []);
  assert.equal(student.inputs.length, 8);
  assert.equal(YP.calculateResult(exam, student.inputs, student.partialModes).score, 100);
  const d = mockServer();
  d.ctx.syncCatalog_(clone(catalog));
  const record = {examId: ID, name: student.name, school: student.school, grade: student.grade,
    classNo: student.classNo, resultInputs: student.inputs, partialModes: student.partialModes, importMode: 'upsert'};
  const first = d.ctx.saveBatch_([record]);
  assert.equal(first.savedCount, 1);
  assert.equal(first.saved[0].score, 100);
  const second = d.ctx.saveBatch_([record]);
  assert.equal(second.updatedCount, 1);
  assert.equal(second.saved[0].token, first.saved[0].token);
});

const compact = text => text.replace(/\s+/g, '').replaceAll('−', '-');
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-10, x + ' ≠ ' + y);

test('2~4번은 수평 속력이 유지되는 조건에서 연직 반동의 극한까지 시간과 거리를 구한다', () => {
  const [time, horizontal, vertical] = exam.questions.slice(1, 4);
  for (const q of [time, horizontal, vertical]) {
    assert.match(q.correctionNote, /수평/);
    assert.match(q.correctionNote, /연직|수직/);
  }
  const ratio = '(1+e)/(1-e)';
  for (const key of ['answer', 'originalRetry']) {
    const text = q => compact(key === 'answer' ? q.answer : q.originalRetry.answer);
    assert.ok(text(time).includes('√(2h/g)·' + ratio));
    assert.ok(text(horizontal).includes('v₀√(2h/g)·' + ratio));
    assert.ok(text(vertical).includes('h(1+e²)/(1-e²)'));
  }
  // Independent numerical sums for the three practice problems.
  const flight = (height, e) => {
    const initial = Math.sqrt(2 * height / 10);
    let duration = initial, distance = height;
    for (let k = 1; k <= 64; k++) {
      duration += 2 * initial * e ** k;
      distance += 2 * height * e ** (2 * k);
    }
    return {duration, distance};
  };
  near(flight(5, 0.5).duration, parseFloat(time.similarProblem.answer));
  near(6 * flight(20, 1 / 3).duration, parseFloat(horizontal.similarProblem.answer));
  near(flight(12, 0.5).distance, parseFloat(vertical.similarProblem.answer));
});

test('5번 반동 높이와 6번 벽의 충격량은 높이 비와 접선 속도 보존에 맞는다', () => {
  const [drop, wall] = exam.questions.slice(4, 6);
  assert.match(drop.correctionNote, /g|중력/);
  assert.ok(compact(drop.answer).includes('1/2'));
  const e = Math.sqrt(0.8 / 5), duration = Math.sqrt(2 * 5 / 10) + Math.sqrt(2 * 0.8 / 10);
  const [practiceE, practiceDuration] = drop.similarProblem.answer.split(',').map(parseFloat);
  near(e, practiceE);
  near(duration, practiceDuration);
  const angleIn = Math.PI / 4, angleOut = Math.PI / 6;
  const incident = Math.sin(angleIn);
  const outgoing = Math.cos(angleIn) / Math.cos(angleOut) * Math.sin(angleOut);
  near(outgoing / incident, 1 / Math.sqrt(3));
  near(incident + outgoing, 1 / Math.sqrt(2) + 1 / Math.sqrt(6));
  assert.equal(wall.reviewStatus, 'corrected');
  for (const text of [wall.answer, wall.originalRetry.answer]) {
    assert.ok(compact(text).includes('1/√3'));
    assert.ok(compact(text).includes('1/√2+1/√6'));
  }
  assert.doesNotMatch(compact(wall.correctionNote), /1\/√3|1\/√6/);
  assert.equal(compact(wall.similarProblem.answer), '1/3,+4N·s');
});

test('7번 정지 탄소와 8번 접근 탄소를 구분하고 충돌 전후 운동량과 에너지를 검산한다', () => {
  const [rest, moving] = exam.questions.slice(6);
  assert.equal(moving.reviewStatus, 'corrected');
  assert.doesNotMatch(compact(moving.correctionNote), /9v\/13/);
  for (const [q, incoming, neutron, carbon, expected] of [
    [rest, 0, -11, 2, '-11v/13'], [moving, -13, -35, -9, '-9v/13']
  ]) {
    // Speeds in units of v/13; both checks use integers.
    assert.equal(13 + 12 * incoming, neutron + 12 * carbon);
    assert.equal(13 ** 2 + 12 * incoming ** 2, neutron ** 2 + 12 * carbon ** 2);
    assert.equal(13 - incoming, carbon - neutron);
    assert.ok(compact(q.answer).includes(expected));
    assert.ok(compact(q.originalRetry.answer).includes(expected));
  }
  assert.equal(compact(rest.similarProblem.answer), '-4m/s');
  assert.equal(compact(moving.similarProblem.answer), '+3m/s');
});
