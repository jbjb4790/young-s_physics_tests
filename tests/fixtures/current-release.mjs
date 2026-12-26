import assert from 'node:assert/strict';
import fs from 'node:fs';

// One set of independent expectations for every suite checking the deployed catalog.
export const release = Object.freeze({
  version: '3.7.20',
  featureVersion: '3.7.20-physics2-advanced-r08',
  catalogScript: 'catalog.js?v=3.7.20-p2a08',
  catalogPattern: /assets\/data\/catalog\.js\?v=3\.7\.20-p2a08(?=["'])/,
  examCount: 50,
  readyExams: 35,
  readyQuestions: 348,
  nonChoiceQuestions: 268,
  subjectiveQuestions: 266,
  advancedRounds: Object.freeze([2, 3, 4, 5, 6, 7, 8]),
  advancedHistory: Object.freeze([
    'physics2-advanced-r02', 'physics2-advanced-r03', 'physics2-advanced-r04',
    'physics2-advanced-r04-v2', 'physics2-advanced-r05', 'physics2-advanced-r06',
    'physics2-advanced-r07', 'physics2-advanced-r08'
  ])
});

// Validate the three additions before reconstructing the prior catalog for
// historical hash comparisons and upgrade simulations. Never alter the caller.
export function beforeAdvancedR08(catalog) {
  const previous = JSON.parse(JSON.stringify(catalog));
  const id = 'physics2-advanced-r08';
  assert.equal(previous.exams.filter(e => e.examId === id).length, 1);
  previous.exams = previous.exams.filter(e => e.examId !== id);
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
