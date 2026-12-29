import {beforeLearning} from './fixtures/learning-integrity.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import {release, beforeAdvancedR08, beforeBasicR05} from './fixtures/current-release.mjs';
import {png, pixelCrop} from './fixtures/png-assets.mjs';
import {bootstrapDataset} from './fixtures/roster-server-harness.mjs';

const bytes = file => fs.readFileSync(new URL('../' + file, import.meta.url));
const read = file => bytes(file).toString('utf8');
const json = file => JSON.parse(read(file));
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const clone = value => JSON.parse(JSON.stringify(value));
const catalog = json('site/assets/data/catalog.json');
const baseline = json('tests/fixtures/r08-baseline-v3719.json');
const ID = 'physics2-advanced-r08';
const course = 'physics2-advanced';
const totalId = 'physics2-advanced-total';
const exam = catalog.exams.find(e => e.examId === ID);
const points = [10, 15, 15, 15, 10, 15, 20];
const units = ['열역학', '열역학', '열역학', '열역학', '전기장', '열역학', '전기장'];
const numbers = [1, 2, 3, 4, 5, 6, 7];
const partial = ['P1', '1', '0', '4.5', '8', '1', ''];
const full = Array(7).fill('1');
const browser = vm.createContext({
  window: {YP_CATALOG: clone(catalog), YP_CONFIG: {}},
  console, setTimeout, clearTimeout, URL, TextEncoder, TextDecoder, Blob
});
vm.runInContext(read('site/assets/core.js'), browser);
vm.runInContext(read('site/assets/csv-import.js'), browser);
const {YP} = browser.window;

function previousCatalog() {
  const previous = beforeAdvancedR08(catalog);
  previous.featureVersion = baseline.featureVersion;
  previous.generatedAt = baseline.generatedAt;
  return previous;
}

test('심화 8회와 두 연결 목록을 원복하면 3.7.19의 시험 49개 및 카탈로그 전체와 일치한다', () => {
  const previous = previousCatalog();
  assert.equal(previous.exams.length, 49);
  for (const e of previous.exams) {
    assert.equal(sha(JSON.stringify(e)), baseline.examHashes[e.examId], e.examId);
  }
  assert.equal(sha(JSON.stringify(previous)), baseline.catalogSha);
  assert.equal(Object.keys(baseline.bankHashes).length, 35);
  for (const [file, expected] of Object.entries({...baseline.bankHashes, ...baseline.protectedFiles})) {
    assert.equal(sha(beforeLearning(file, bytes(file))), expected, file);
  }
});

test('교사·성적표·포털이 같은 심화 8회 카탈로그와 독립 문항 JSON을 사용한다', () => {
  const mirror = vm.createContext({window: {}});
  vm.runInContext(read('site/assets/data/catalog.js'), mirror);
  assert.deepEqual(clone(mirror.window.YP_CATALOG), catalog);
  assert.deepEqual(json('site/assets/data/questions/' + ID + '.json'), exam);
  assert.equal(json('package.json').version, release.version);
  assert.equal(catalog.featureVersion, release.featureVersion);
  assert.equal(exam.configVersion, '2026.12.20-r08-v3.7.20');
  for (const [file, expected] of Object.entries(baseline.htmlHashes)) {
    const html = read(file);
    assert.match(html, release.catalogPattern);
    assert.equal(sha(beforeLearning(file, html).replace(release.priorCatalogScript, 'catalog.js?v=3.7.19-p2r04')), expected, file);
  }
  assert.equal(catalog.exams.length, 50);
  assert.equal(new Set(catalog.exams.map(e => e.examId)).size, 50);
  assert.equal(YP.readyExams().length, release.readyExams);
  assert.equal(YP.readyExams().flatMap(e => e.questions).length, release.readyQuestions);
  assert.deepEqual(Array.from(YP.readyExams().filter(e => e.courseId === course && e.round === 8), e => e.examId), [ID]);
  assert.equal(exam.assessmentType, 'weekly');
  assert.equal(exam.section, 'integrated');
  assert.equal(exam.round, 8);
  assert.equal(exam.courseId, course);
  assert.equal(YP.hasRecordVariants(exam), false);
  assert.equal(catalog.exams[catalog.exams.indexOf(exam) + 1].examId, totalId);
  assert.deepEqual(catalog.operatingPolicy.weeklyRounds[course], [2, 3, 4, 5, 6, 7, 8]);
  assert.equal(YP.getExam(totalId).status, 'coming-soon');
});

test('심화 8회는 대문항 7개와 5점 소문항 20개이며 열역학 70점, 전기장 30점이다', () => {
  assert.equal(exam.questionCount, 7);
  assert.equal(exam.maxScore, 100);
  assert.deepEqual(exam.questions.map(q => q.no), numbers);
  assert.deepEqual(exam.questions.map(q => q.maxPoints), points);
  assert.deepEqual(exam.questions.map(q => q.unit), units);
  assert.deepEqual(exam.questions.map(q => q.rubric.length), [2, 3, 3, 3, 2, 3, 4]);
  assert.equal(exam.questions.flatMap(q => q.rubric).length, 20);
  for (const q of exam.questions) {
    assert.equal(q.type, 'subjective');
    assert.equal(q.inputMode, 'achievement');
    assert.ok(q.rubric.every(r => r.criterion.trim() && r.points === 5));
    assert.equal(q.rubric.reduce((s, r) => s + r.points, 0), q.maxPoints);
    assert.ok(q.topic.trim() && q.answer.trim() && q.explanation.length > 1);
    assert.ok(q.formulas.length && q.commonMistakes.length);
    assert.ok(['verified', 'corrected'].includes(q.reviewStatus));
  }
  for (const [no, part] of [[3, 3], [4, 3], [6, 2], [6, 3], [7, 4]]) {
    const criterion = exam.questions[no - 1].rubric[part - 1].criterion;
    assert.deepEqual(criterion.match(/\d+점/g), ['2점', '2점', '1점']);
  }
  const result = YP.calculateResult(exam, full);
  assert.equal(result.score, 100);
  assert.deepEqual(clone(YP.computeStudentUnits(exam, result).map(u => [u.unit, u.score, u.maxPoints, u.questionCount])),
    [['열역학', 70, 70, 5], ['전기장', 30, 30, 2]]);
});

test('2번 기본문제 학생용과 교사용 원본 PDF의 바이트 길이와 SHA-256을 검증한다', () => {
  for (const [key, filename, len, digest] of [
    ['pdf', 'r08-original.pdf', 1563350, '3cd8805c4238cc2e25dd26ad578a277d68bc5a3edc5945edcffb77bc3fc45ebf'],
    ['solutionPdf', 'r08-original-solution.pdf', 2453413, 'e5d7e635dd6dfc87793a310153510f89df8edb93cad83754aba131030ab04575']
  ]) {
    assert.equal(exam[key], 'assets/documents/physics2-advanced/' + filename);
    const pdf = bytes('site/' + exam[key]);
    assert.equal(pdf.length, len);
    assert.equal(sha(pdf), digest);
  }
  assert.equal(exam.reviewedSolutionPdf, exam.solutionPdf);
  assert.equal(exam.assetProvenance.kind, 'original-pdf-embedded-image-crop');
  assert.equal(exam.assetProvenance.redrawn, false);
  assert.equal(exam.assetProvenance.retypedQuestionText, false);
});

test('4쪽 원본 이미지와 7개 문항 영역이 학생용 PDF의 원본 300 dpi RGB 픽셀과 일치한다', () => {
  // Independent hashes of the four embedded RGB images extracted from the student PDF.
  const embedded = [
    '36a16f05ddaef460e272a6e1f4b2cd8861c8bfdcfb4113ad5f914243acef2ea3',
    '05c6b018fa95a95708ea596ed9b9a436f614916c3225dec991b2fcb1d5325de2',
    '12d538ae1d92e7969da3a399bac599a032d636075b3aabe07c29efa1cd165c11',
    'ac58e87dc2e4f7b26b82258e0125c732931a102280655b42db860f7dd8111f08'
  ];
  const assets = json('docs/validation/' + ID + '-original-assets.json');
  assert.equal(exam.pages.length, 6);
  assert.equal(new Set(exam.pages).size, 6);
  for (const [i, file] of exam.pages.entries()) {
    const data = png(file);
    const meta = assets.pages[file];
    assert.deepEqual([data.width, data.height], [meta.width, meta.height]);
    assert.equal(sha(bytes('site/' + file)), meta.sha256);
    if (i < 4) {
      assert.deepEqual([data.width, data.height], [2480, 3508]);
      assert.equal(sha(data.rgb), embedded[i], file);
    }
  }
  const hashes = new Set();
  for (const q of exam.questions) {
    const meta = assets.crops[q.no];
    assert.equal(meta.sourcePdfPage, [1, 1, 2, 2, 3, 3, 4][q.no - 1]);
    assert.deepEqual(q.image, {page: meta.page, crop: meta.crop});
    if (q.no <= 5) assert.equal(q.image.page, meta.sourcePdfPage);
    const crop = pixelCrop(png(exam.pages[q.image.page - 1]), q.image.crop);
    assert.equal(sha(crop), meta.pixel_sha256, 'Q' + q.no);
    assert.ok(crop.some(v => v < 128));
    hashes.add(sha(crop));
  }
  assert.equal(hashes.size, 7);
});

test('6번과 7번은 좌우 단을 한 문항으로 표시하며 원래 크기와 각 부분의 순서를 보존한다', () => {
  const assets = json('docs/validation/' + ID + '-original-assets.json');
  assert.equal(Object.keys(assets.composites).length, 2);
  for (const no of [6, 7]) {
    const {page, crop} = exam.questions[no - 1].image;
    const file = exam.pages[page - 1];
    const {width, height, rgb} = png(file);
    assert.deepEqual(crop, [0, 0, width, height]);
    const {parts, gap} = assets.composites[file];
    assert.equal(gap, 16);
    assert.ok(parts.length >= 2);
    const expected = Buffer.alloc(width * height * 3, 255);
    let bottom = 0;
    const columns = new Set();
    for (const [i, part] of parts.entries()) {
      assert.equal(part.sourcePage, no === 6 ? 3 : 4);
      const [x, y, w, h] = part.destination;
      const [sx, sy, sw, sh] = part.sourceCrop;
      assert.deepEqual([sw, sh], [w, h]);
      assert.deepEqual([x, y, w], [0, bottom + (i ? gap : 0), width]);
      assert.ok(y + h <= height);
      const column = sx < 1240 ? 0 : 1;
      if (column === 0) assert.ok(!columns.has(1));
      columns.add(column);
      if (i && sx === parts[i - 1].sourceCrop[0]) {
        const [, priorY, , priorH] = parts[i - 1].sourceCrop;
        assert.ok(sy >= priorY + priorH);
      }
      const raw = pixelCrop(png(exam.pages[part.sourcePage - 1]), part.sourceCrop);
      raw.copy(expected, y * width * 3);
      bottom = y + h;
    }
    assert.equal(columns.size, 2);
    assert.equal(bottom, height);
    assert.equal(sha(rgb), sha(expected));
  }
});

test('재풀이와 동형 문제 14개에서 보기 56개의 정오 판정과 표시 정답이 일치한다', () => {
  for (const q of exam.questions) {
    for (const kind of ['originalRetry', 'similarProblem']) {
      const item = q[kind];
      assert.equal(item.inputMode, 'choice');
      assert.equal(YP.normalizeChoiceChallenge(item).valid, true);
      assert.equal(item.choices.length, 4);
      assert.equal(new Set(item.choices.map(c => c.replace(/\s+/g, ''))).size, item.choices.length);
      assert.equal(item.answer, item.choices[item.correctChoice - 1]);
      for (let i = 1; i <= 4; i++) {
        assert.equal(YP.checkChoiceAnswer(String(i), item), i === item.correctChoice, q.no + ' ' + kind);
      }
    }
    assert.ok(q.similarProblem.prompt.trim() && q.similarProblem.explanation.trim());
  }
});

test('심화 8회에서 만점과 영점, 1과 P1, 부분점수, 공란, 배점 초과를 구분한다', () => {
  assert.equal(YP.calculateResult(exam, full).score, 100);
  assert.equal(YP.calculateResult(exam, Array(7).fill('0')).score, 0);
  const result = YP.calculateResult(exam, partial);
  assert.equal(result.valid, true);
  assert.equal(result.score, 43.5);
  assert.deepEqual(Array.from(result.scoring, s => s.score), [1, 15, 0, 4.5, 8, 15, null]);
  assert.equal(result.counts.ungraded, 1);
  assert.deepEqual(clone(YP.computeStudentUnits(exam, result).map(u => [u.unit, u.score])),
    [['열역학', 35.5], ['전기장', 8]]);
  for (const q of exam.questions) {
    assert.equal(YP.parseQuestionInput('-1', q).valid, false);
    assert.equal(YP.parseQuestionInput(String(q.maxPoints + 0.5), q).valid, false);
  }
});

test('심화 누적 기록은 심화 7회와 8회 최신 점수를 사용하고 일반 4회와 타인의 기록은 제외한다', () => {
  const total = YP.getExam(totalId);
  const current = {examId: ID, courseId: course, studentId: 'stu_a', school: '가고', name: '테스트학생',
    resultInputs: partial, token: 'r08-token', fingerprint: 'r08-fp', updatedAt: '2026-12-20T12:00:00Z'};
  const prior = {...current, examId: 'physics2-advanced-r07', resultInputs: full, token: 'r07-token'};
  const older = {...current, resultInputs: full, updatedAt: '2026-12-20T10:00:00Z', token: 'older-token'};
  const other = {...current, resultInputs: full, school: '나고', studentId: 'stu_b', token: 'other-token'};
  const basic = {...current, examId: 'physics2-basic-r04', courseId: 'physics2-basic',
    resultInputs: Array(8).fill('1'), token: 'basic-token'};
  const history = YP.computeHistorySummary(total, current, [older, basic, other, current, prior]);
  assert.deepEqual(Array.from(history.records, r => r.examId), [prior.examId, ID]);
  assert.equal(history.expectedCount, 7);
  assert.equal(history.score, 143.5);
  assert.equal(history.maxScore, 200);
  assert.equal(history.records[1].token, current.token);
  assert.equal(history.records[1].fingerprint, current.fingerprint);
  const {cumulative} = YP.computeStudentPortalCumulative([current]);
  assert.deepEqual(Array.from(cumulative.weakItems, i => i.questionNo), [1, 3, 4, 5]);
  assert.deepEqual(clone(cumulative.counts), {full: 2, partial: 3, wrong: 1, ungraded: 1});
});

function mockServer() {
  const d = bootstrapDataset();
  const Sheet = d.sheets.get('Students').constructor;
  Sheet.prototype.autoResizeColumns = function () { return this; };
  Sheet.prototype.clearContents = function () { this.cells = []; return this; };
  d.props.setProperty('STUDENT_PORTAL_MIGRATION_COMPLETE', '1');
  return d;
}

test('Apps Script 동기화를 반복해도 심화 8회만 7행 늘고 일반 3·4회와 심화 7회, 학생·성적은 유지된다', () => {
  const d = mockServer();
  const frozen = ['Students', 'Reports', 'ClassMembers'].map(name => [name, clone(d.rows(name))]);
  const prior = d.ctx.syncCatalog_(previousCatalog());
  assert.equal(prior.questions, 357);
  const protectedIds = ['physics2-basic-r03', 'physics2-basic-r03-concept16-archive',
    'physics2-basic-r04', 'physics2-advanced-r07'];
  const protectedRows = protectedIds.map(id => clone(d.ctx.getQuestionRows_(id)));
  assert.deepEqual(protectedRows.map(r => r.length), [8, 16, 8, 7]);
  const r08Catalog = clone(catalog);
  r08Catalog.exams = r08Catalog.exams.map(beforeBasicR05);
  for (let i = 0; i < 2; i++) {
    const sync = d.ctx.syncCatalog_(clone(r08Catalog));
    assert.equal(sync.questions, prior.questions + 7);
    assert.equal(sync.recordVariantsSupported, true);
    const rows = clone(d.ctx.getQuestionRows_(ID));
    assert.deepEqual(rows.map(r => Number(r.QuestionNo)), numbers);
    assert.deepEqual(rows.map(r => Number(r.MaxPoints)), points);
    protectedIds.forEach((id, index) => {
      assert.deepEqual(clone(d.ctx.getQuestionRows_(id)), protectedRows[index], id);
    });
    for (const [name, rows] of frozen) assert.deepEqual(clone(d.rows(name)), rows, name);
  }
});

test('가상 학생의 저장과 수정, 포털과 개별 성적표에서 7문항·점수·링크가 일치한다', () => {
  const d = mockServer();
  d.ctx.syncCatalog_(clone(catalog));
  const before = clone(d.rows('Reports'));
  const [[, tokenA, fpA], [, tokenB, fpB]] = d.rows('Students');
  const request = {examId: ID, studentId: 'stu_a', name: '홍길동', school: '가고',
    grade: '2', classNo: '1반 2번', resultInputs: full, partialModes: Array(7).fill(false)};
  const created = d.ctx.saveReport_(request);
  assert.ok(created.created);
  assert.equal(created.record.score, 100);
  const updated = d.ctx.saveReport_({...request, resultInputs: partial});
  assert.ok(updated.updated);
  assert.equal(updated.token, created.token);
  assert.equal(updated.fp, created.fp);
  assert.equal(updated.record.score, 43.5);
  assert.equal(updated.record.counts.ungraded, 1);
  assert.equal(d.rows('Reports').length, before.length + 1);
  assert.deepEqual(clone(d.rows('Reports').slice(0, before.length)), before);
  assert.throws(() => d.ctx.calculateScoring_(ID, Array(8).fill('1'), []), /문항 수/);
  assert.throws(() => d.ctx.calculateScoring_(ID, ['11', '16'], []), /1번.*2번/);
  const report = d.ctx.getReport_(created.token, created.fp);
  const detail = d.ctx.getStudentExamDetail_(tokenA, fpA, created.token);
  assert.equal(report.stats.perQuestion.length, 7);
  assert.equal(report.questions.length, 7);
  assert.equal(detail.record.score, 43.5);
  assert.equal(detail.questionSourceExamId, ID);
  const merged = YP.resolveRecordDetail(detail);
  assert.deepEqual(clone(merged.exam.questions.map(q => q.image)), exam.questions.map(q => q.image));
  assert.deepEqual(clone(merged.exam.questions.map(q => q.answer)), exam.questions.map(q => q.answer));
  const portal = d.ctx.getStudentPortal_(tokenA, fpA);
  assert.equal(portal.reports.find(r => r.examId === ID).reportToken, created.token);
  assert.throws(() => d.ctx.getStudentExamDetail_(tokenB, fpB, created.token),
    err => err.code === 'PORTAL_REPORT_MISMATCH');
});

test('제공 CSV의 Q1~Q7은 실제 가져오기와 서버 일괄 저장을 거쳐 100점으로 나온다', () => {
  const csv = read('sample-data/' + ID + '-example.csv');
  const {students} = (browser.YP_CSV || browser.window.YP_CSV).importText(csv, exam);
  assert.equal(students.length, 1);
  const student = students[0];
  assert.deepEqual(clone(student.errors), []);
  assert.equal(student.inputs.length, 7);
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

const compact = s => s.replace(/\s+/g, '').replaceAll('−', '-');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, a + ' ≠ ' + b);

// Use the initial states from the printed diagrams, independently of the answer index.
test('1·2번의 원문과 동형에서 등적·등압 과정과 열역학 제1법칙으로 부호와 수치를 검증한다', () => {
  const [one, two] = exam.questions;
  const quantities = text => [...compact(text).matchAll(/([+\-]?\d+)(?:J|K)/g)].map(m => +m[1]);
  for (const [kind, initialPV, p] of [['originalRetry', 120, 2], ['similarProblem', 100, 3]]) {
    const heatAB = 1.5 * (p - 1) * initialPV;
    const workBC = p * (1.5 - 1) * initialPV;
    assert.deepEqual(quantities(one[kind].answer), [heatAB, workBC, 2.5 * workBC]);
  }
  for (const [kind, temp, p, from, to, heat] of [
    ['originalRetry', 300, 1e5, 2, 3, 250], ['similarProblem', 360, 2e5, 3, 2, -500]
  ]) {
    const work = p * (to - from) * 1e-3;
    assert.deepEqual(quantities(two[kind].answer), [temp * to / from, work, heat - work]);
  }
  assert.deepEqual(quantities(one.answer), [180, 120, 300]);
  assert.deepEqual(quantities(two.answer), [450, 100, 150]);
  assert.match(compact(two.answer), /\+100J.*\+150J/);
  assert.match(compact(two.originalRetry.answer), /\+150J/);
});

test('3·4번의 순환 과정에서 순일과 양의 유입열만 사용해 원문 및 동형 열효율을 재계산한다', () => {
  const [three, four] = exam.questions.slice(2, 4);
  function cycle(states) {
    const work = [], heat = [];
    for (const [i, [v, p]] of states.entries()) {
      const [v2, p2] = states[(i + 1) % states.length];
      work.push((v2 - v) * (p2 + p) / 2);
      heat.push(1.5 * (p2 * v2 - p * v) + work[i]);
    }
    const net = work.reduce((a, b) => a + b, 0);
    const absorbed = heat.reduce((a, b) => a + Math.max(0, b), 0);
    return {work, heat, efficiency: net / absorbed};
  }
  const original = cycle([[1, 1], [2, 3], [4, 3], [4, 1]]);
  assert.deepEqual(original.work, [2, 6, 0, -3]);
  assert.deepEqual(original.heat, [9.5, 15, -12, -7.5]);
  near(original.efficiency, 10 / 49);
  assert.match(compact(three.originalRetry.answer), /6T₀.*12T₀.*2P₀V₀.*6P₀V₀.*0.*10\/49/);
  assert.match(compact(three.answer), /6T₀.*12T₀.*2P₀V₀.*6P₀V₀.*0.*10\/49/);
  assert.match(compact(four.answer), /4T₀.*\(4ln4-3\)RT₀.*\(4ln4-3\)\/\(9\/2\+4ln4\)/);
  const similar = cycle([[1, 1], [2, 2], [3, 2], [3, 1]]);
  near(similar.efficiency, 3 / 22);
  assert.equal(compact(three.similarProblem.answer), '3/22');
  for (const [kind, factor, fraction, percent] of [
    ['originalRetry', 4, '(4ln4-3)/(9/2+4ln4)', '25.3'],
    ['similarProblem', 2, '(2ln2-1)/(3/2+2ln2)', '13.4']
  ]) {
    const isothermal = factor * Math.log(factor);
    const net = isothermal - (factor - 1);
    const absorbed = 1.5 * (factor - 1) + isothermal;
    assert.equal((100 * net / absorbed).toFixed(1), percent);
    assert.ok(compact(four[kind].answer).includes(fraction));
  }
});

test('5번의 전하 부호·힘의 방향과 6번의 온도·그래프 기울기를 대조한다', () => {
  const [five, six] = exam.questions.slice(4, 6);
  // x in units of d, charges in units of Q, field in units of E0.
  const field = (x, b) => Math.sign(x + 1) / (x + 1) ** 2 + b * Math.sign(x - 1) / (x - 1) ** 2;
  near(field(0, -2), 3);
  near(-field(2, -2), 17 / 9);
  near(field(0, 3), -2);
  near(field(-2, 3), -4 / 3);
  assert.match(compact(five.answer), /-2Q.*오른쪽.*17qE₀\/9/);
  assert.ok(compact(six.answer).includes('A(1,1)→B(3,3)→C(9,3)→D(3,1)→A'));
  assert.ok(compact(six.answer).includes('A(1,1)→B(3,1)→C(9,3)→D(3,3)→A'));
  assert.match(compact(five.originalRetry.answer), /-2Q.*오른쪽.*17qE₀\/9/);
  assert.match(compact(five.similarProblem.answer), /\+3Q.*왼쪽.*4qE₀\/3/);
  for (const [kind, v, p] of [['originalRetry', 3, 3], ['similarProblem', 4, 2]]) {
    const temperatures = [[1, 1], [1, p], [v, p], [v, 1]].map(([V, P]) => V * P);
    const [a, b, c, d] = temperatures;
    assert.ok((p - 1) / (b - a) > (p - 1) / (c - d));
    assert.ok((v - 1) / (d - a) > (v - 1) / (c - b));
    const answer = compact(six[kind].answer);
    assert.ok(answer.includes(b + 'T₀') && answer.includes(c + 'T₀'));
    assert.match(answer, /P–T.*AB.*V–T.*DA/);
  }
});

test('7번에서 왼쪽 판의 위 끝과 오른쪽 판의 접점은 모두 충돌로 판정한다', () => {
  const seven = exam.questions[6];
  // Y=y/d, X=x/d, s=v²/(ad). The two candidates are return to X=0 and first hit at X=1.
  function firstHit(s, height) {
    const right = s >= 4 ? 2 / (1 + Math.sqrt(1 - 4 / s)) : Infinity;
    const left = s;
    if (Math.min(left, right) > height) return null;
    return right <= left ? ['right', right] : ['left', left];
  }
  assert.deepEqual(firstHit(2, 3), ['left', 2]);
  for (const h of [3, 2.5]) {
    assert.deepEqual(firstHit(h, h), ['left', h]);
    assert.equal(firstHit(h + 1e-6, h), null);
    assert.equal(firstHit(4 - 1e-6, h), null);
    assert.deepEqual(firstHit(4, h), ['right', 2]);
    assert.ok(firstHit(4 + 1e-6, h)[1] < 2);
  }
  assert.match(compact(seven.answer), /x=y-ay²\/v².*2√\(ad\).*2d.*왼쪽.*2d.*√\(3ad\)<v<2√\(ad\)/);
  assert.match(compact(seven.originalRetry.answer), /x=y-ay²\/v².*2√\(ad\),2d.*왼쪽.*2d.*√\(3ad\)<v<2√\(ad\)/);
  assert.equal(compact(seven.similarProblem.answer), '(5/2)ad<v²<4ad');
});
