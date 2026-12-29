import assert from 'node:assert/strict';
import fs from 'node:fs';

// One set of independent expectations for every suite checking the deployed catalog.
export const release = Object.freeze({
  version: '3.8.1',
  learningVersion: '3.8.0',
  priorCatalogScript: 'catalog.js?v=3.7.20-p2a08',
  tagsScript: 'data/learning-tags.js?v=3.8.1-p2r05',
  featureVersion: '3.8.1-physics2-basic-r05',
  catalogScript: 'catalog.js?v=3.8.1-p2r05',
  catalogPattern: /assets\/data\/catalog\.js\?v=3\.8\.1-p2r05(?=["'])/,
  examCount: 50,
  readyExams: 36,
  readyQuestions: 358,
  nonChoiceQuestions: 277,
  subjectiveQuestions: 275,
  advancedRounds: Object.freeze([2, 3, 4, 5, 6, 7, 8]),
  advancedHistory: Object.freeze([
    'physics2-advanced-r02', 'physics2-advanced-r03', 'physics2-advanced-r04',
    'physics2-advanced-r04-v2', 'physics2-advanced-r05', 'physics2-advanced-r06',
    'physics2-advanced-r07', 'physics2-advanced-r08'
  ])
});

// Restore the exact v3.8.0 placeholder only after checking its new identity.
// This keeps all older fixture comparisons independent of the current question bank.
const midtermSlot = Object.freeze({
  "examId": "physics2-basic-r05",
  "courseId": "physics2-basic",
  "round": 5,
  "title": "물리2 5회차 복습 테스트",
  "status": "coming-soon",
  "questionCount": 0,
  "maxScore": 0,
  "reviewStatus": "not-uploaded",
  "configVersion": "2026.08.10-1"
});
export function beforeBasicR05(exam) {
  if (exam.examId !== midtermSlot.examId) return exam;
  assert.equal(exam.courseId, midtermSlot.courseId);
  assert.equal(exam.round, midtermSlot.round);
  assert.match(exam.title, /중간평가/);
  assert.equal(exam.status, 'ready');
  assert.equal(exam.questionCount, 10);
  assert.equal(exam.questions.length, 10);
  assert.equal(exam.maxScore, 100);
  return midtermSlot;
}

// Validate the three additions before reconstructing the prior catalog for
// historical hash comparisons and upgrade simulations. Never alter the caller.
export function beforeAdvancedR08(catalog) {
  const previous = JSON.parse(JSON.stringify(catalog));
  const id = 'physics2-advanced-r08';
  assert.equal(previous.exams.filter(e => e.examId === id).length, 1);
  previous.exams = previous.exams.filter(e => e.examId !== id).map(beforeBasicR05);
  const history = previous.exams.find(e => e.examId === 'physics2-advanced-total').historyExamIds;
  const weekly = previous.operatingPolicy.weeklyRounds['physics2-advanced'];
  assert.deepEqual(history, release.advancedHistory);
  assert.deepEqual(weekly, release.advancedRounds);
  history.pop();
  weekly.pop();
  return previous;
}
const {placeholder} = JSON.parse(fs.readFileSync(new URL('./r04-basic-baseline-v3718.json', import.meta.url), 'utf8'));

// Historical snapshots contain an empty slot. Check the activation before projecting
// only this ID back to its old shape. Every other definition is hashed unchanged.
export function beforeBasicR04(exam) {
  if (exam.examId === midtermSlot.examId) {
    // Some callers already projected away the midterm as part of beforeAdvancedR08.
    if (exam.status !== 'coming-soon') return beforeBasicR05(exam);
    assert.deepEqual(exam, midtermSlot);
    return exam;
  }
  if (exam.examId !== placeholder.examId) return exam;
  assert.equal(exam.courseId, placeholder.courseId);
  assert.equal(exam.round, placeholder.round);
  assert.ok(exam.title.startsWith(placeholder.title));
  assert.equal(exam.status, 'ready');
  assert.equal(exam.questionCount, 8);
  assert.equal(exam.questions.length, 8);
  assert.equal(exam.maxScore, 100);
  return placeholder;
}
