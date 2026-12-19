import assert from 'node:assert/strict';
import fs from 'node:fs';

// One set of independent expectations for every suite checking the deployed catalog.
export const release = Object.freeze({
  version: '3.7.19',
  featureVersion: '3.7.19-physics2-basic-r04',
  catalogScript: 'catalog.js?v=3.7.19-p2r04',
  catalogPattern: /assets\/data\/catalog\.js\?v=3\.7\.19-p2r04(?=["'])/,
  readyExams: 34,
  readyQuestions: 341,
  nonChoiceQuestions: 261,
  subjectiveQuestions: 259
});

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
