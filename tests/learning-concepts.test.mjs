import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = file => fs.readFileSync(new URL('../site/assets/' + file, import.meta.url), 'utf8');
const catalog = JSON.parse(read('data/catalog.json'));
const context = vm.createContext({window: {YP_CATALOG: catalog, YP_CONFIG: {}}});
for (const file of ['core.js', 'data/learning-tags.js', 'learning-concepts.js']) {
  vm.runInContext(read(file), context, {filename: file});
}
const {YP, YP_LEARNING_TAGS: index, YPConcepts: {tags, analyze}} = context.window;
const eight = YP.getExam('physics2-advanced-r08');
const record = (exam, inputs, subScores = {}, token = exam.examId) => ({
  examId: exam.examId, token, ...YP.calculateResult(exam, inputs), subScores
});
const find = (rows, tag) => rows.find(x => x.tag === tag);

test('활성 358문항과 보관 16문항의 모든 채점 기준에 중복 없는 개념이 있다', () => {
  const exams = catalog.exams.filter(e => e.questions?.length);
  assert.deepEqual(Object.keys(index).sort(), exams.map(e => e.examId).sort());
  assert.equal(YP.readyExams().flatMap(e => e.questions).length, 358);
  assert.equal(exams.flatMap(e => e.questions).length, 374);
  const active = new Map();
  for (const exam of exams) {
    assert.equal(Object.keys(index[exam.examId]).length, exam.questions.length);
    for (const q of exam.questions) {
      const entry = index[exam.examId][q.no];
      const id = exam.examId + '/' + q.no;
      assert.equal(entry.parts.length, q.rubric.length, id);
      const all = new Set();
      q.rubric.forEach((_, i) => {
        const part = tags(exam, q, i);
        assert.ok(part.length > 0 && part.length === new Set(part).size, id);
        for (const tag of part) {
          assert.ok(tag.trim() && tag === tag.trim() && /[가-힣]/.test(tag), id);
          assert.doesNotMatch(tag, /계산 과정|정답|서술형|객관식|확인 필요|부분점수|정답 번호/);
          all.add(tag);
          if (exam.status === 'ready') {
            if (!active.has(tag)) active.set(tag, new Set());
            active.get(tag).add(exam.examId);
          }
        }
      });
      assert.deepEqual([...tags(exam, q)], [...all], id);
      assert.equal(tags(exam, q, q.rubric.length).length, 0);
    }
  }
  assert.ok(active.size >= 300);
  assert.ok([...active.values()].filter(x => x.size > 1).length > 150);
});

test('심화 8회 열역학과 전기장 문항에서 각 소문항의 물리적 의미를 구분한다', () => {
  const expected = [
    ['정적 과정', '정압 과정'],
    ['이상 기체 상태 방정식', '기체가 한 일', '내부 에너지 변화'],
    ['절대 온도', 'P–V 그래프의 넓이', '열기관의 열효율'],
    ['등온 과정', '등온 팽창의 일', '열기관의 열효율'],
    ['점전하의 전기장', '음전하가 받는 힘'],
    ['절대 온도', 'P–T 그래프', 'V–T 그래프'],
    ['포물선 궤적', '극판 접촉 조건', '최초 충돌 조건', '극판 사이 탈출 조건']
  ];
  expected.forEach((parts, q) => parts.forEach((tag, j) => {
    assert.ok(tags(eight, eight.questions[q], j).includes(tag), tag);
  }));
  assert.equal(tags(eight, eight.questions[6], 0).includes('극판 사이 탈출 조건'), false);
  assert.equal(tags(eight, eight.questions[6], -1).length, 0);
  assert.ok(tags(eight, eight.questions[6]).includes('극판 사이 탈출 조건'));
});

test('소점수를 사용하면 공통 개념의 여러 배점은 합산하고 대문항 수는 한 번만 센다', () => {
  const r = record(eight, ['', '', '', '', '', '', 17], {7: [5, 5, 5, 2]});
  const rows = analyze([r, r]);
  const contact = find(rows, '극판 접촉 조건');
  assert.equal(rows[0].tag, '극판 사이 탈출 조건');
  assert.equal(rows[0].percent, 40);
  assert.deepEqual([contact.score, contact.max, contact.count, contact.detailed], [12, 15, 1, 3]);
  assert.deepEqual(Array.from(contact.items, i => i.partIndex), [1, 2, 3]);
  assert.equal(contact.items[0].no, 7);
  assert.equal(contact.items[0].reportToken, r.token);
  assert.equal(find(rows, '포물선 궤적').percent, 100);
  assert.equal(find(rows, '포물선 궤적').sparse, true);
  assert.equal(find(rows, '열기관의 열효율'), undefined);
});

test('대문항 합계만 있거나 소점수 검증에 실패한 경우 소문항 점수를 추정하지 않는다', () => {
  for (const subScores of [{}, {7:[5,5,5]}, {7:[5,5,5,1]}, {7:[5,5,6,1]}, {7:[5,5,null,7]}]) {
    const r = record(eight, ['', '', '', '', '', '', 17], subScores);
    for (const row of analyze([r])) {
      assert.deepEqual([row.score, row.max, row.percent, row.detailed], [17,20,85,0]);
      assert.equal(row.items.length, 1);
      assert.equal(row.items[0].partIndex, null);
    }
  }
});

test('0점은 포함하고 공란과 잘못된 입력은 제외하며 여러 회차의 득점률은 배점으로 가중한다', () => {
  const first = record(eight, ['0', '', '16', '', '', '', ''], {1:[0,0]});
  const second = record(YP.getExam('physics2-advanced-r05'), ['1']);
  const zero = analyze([first]);
  assert.ok(zero.length && zero.every(row => row.percent === 0 && row.max === 5));
  assert.equal(find(zero, '열기관의 열효율'), undefined);
  const a = record(YP.getExam('physics2-advanced-r04'), ['', '', '', '', '', '', '0']);
  const b = record(YP.getExam('physics2-basic-r04'), ['1']);
  const rows = analyze([a, b, second]);
  const elastic = find(rows, '탄성 충돌');
  const score = b.scoring[0].maxPoints + second.scoring[0].maxPoints;
  const max = score + a.scoring[6].maxPoints;
  assert.deepEqual([elastic.count, elastic.sparse, elastic.score, elastic.max], [3, false, score, max]);
  assert.equal(elastic.percent, 100 * score / max);
  assert.ok(rows.every((x, i) => !i || x.percent >= rows[i - 1].percent));
  assert.equal(analyze([{examId:eight.examId, resultInputs:['P1']}])[0].score, 1);
});

test('구형 물리2 3회는 보관한 문항을 사용하고 구분이 충돌한 기록은 제외한다', () => {
  const id = 'physics2-basic-r03', archived = id + '-concept16-archive';
  const old = {...record(YP.getExam(archived), Array(16).fill('1')), examId: id};
  const rows = analyze([old]);
  assert.equal(find(rows, '최대 사거리').items[0].no, 16);
  assert.equal(find(rows, '최대 사거리').items[0].resolvedExamId, archived);
  assert.equal(find(rows, '최대 사거리').items[0].examId, id);
  assert.equal(analyze([{...old, recordVariantConflict:true}]).length, 0);
  assert.equal(analyze([{...old, resolvedExamId:id}]).length, 0);
  assert.equal(analyze([{...old, resultInputs:Array(8).fill('1')}]).length, 0);
  assert.equal(analyze([{...old, recordVariant:'other'}]).length, 0);
  const current = record(YP.getExam(id), Array(8).fill('1'));
  assert.ok(find(analyze([current]), '공기 저항과 사거리'));
});

test('같은 회차 개정 전후에 문항 번호와 채점 순서가 다른 경우에도 각 버전을 따른다', () => {
  const old = YP.getExam('physics1-basic-r16');
  const revised = YP.getExam(old.examId + '-v2');
  assert.ok(tags(old, old.questions[3]).includes('볼록 렌즈'));
  assert.ok(tags(revised, revised.questions[3]).includes('평면거울의 시야'));
  const fourth = YP.getExam('physics2-advanced-r04');
  const next = YP.getExam(fourth.examId + '-v2');
  assert.ok(tags(fourth, fourth.questions[3], 0).includes('빗면 좌표계'));
  assert.ok(tags(next, next.questions[3], 0).includes('포물선 운동의 사거리'));
  assert.ok(tags(next, next.questions[3], 1).includes('포물선 운동의 비행시간'));
});

test('모든 활성 시험 만점에서 844개 채점 기준이 누락 없이 집계되고 개념 득점률은 각각 100%이다', () => {
  const reports = YP.readyExams().map(exam => {
    const qs = YP.applyExamInputPolicy(exam).questions;
    const inputs = qs.map(q => String(q.inputMode === 'objective-choice' ? q.answerKey : q.inputMode === 'binary' ? 1 : q.maxPoints));
    const parts = Object.fromEntries(qs.map(q => [q.no, q.rubric.map(p => p.points)]));
    return record(exam, inputs, parts);
  });
  const rows = analyze(reports);
  const all = new Set();
  for (const row of rows) {
    assert.equal(row.percent, 100);
    assert.equal(row.detailed, row.items.length);
    assert.ok(row.items.every(i => i.partIndex !== null));
    for (const i of row.items) all.add([i.examId, i.no, i.partIndex].join('/'));
  }
  assert.equal(all.size, 844);
  const aggregate = analyze(reports.map(report => ({...report, subScores:{}})));
  assert.equal(aggregate.length, rows.length);
  const questions = new Set(aggregate.flatMap(row => row.items.map(i => [i.examId, i.no].join('/'))));
  assert.equal(questions.size, 358);
  assert.ok(aggregate.every(row => row.detailed === 0 && row.count === row.items.length));
});
