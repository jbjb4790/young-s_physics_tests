// 문항과 채점 기준에 기록된 실점수만으로 관련 개념의 득점률을 계산한다.
(function () {
  "use strict";
  const tolerance = 1e-8;

  function tags(exam, q, partIndex = null) {
    if (!exam || exam.recordVariantConflict || !q) return [];
    const id = exam.resolvedExamId || exam.examId;
    const entry = window.YP_LEARNING_TAGS?.[id]?.[q.no];
    if (!entry) return [];
    if (partIndex === null) return entry.tags.slice();
    if (!Number.isInteger(partIndex) || partIndex < 0) return [];
    return entry.parts[partIndex]?.slice() || [];
  }

  // 합이 맞지 않거나 미완성인 소점수 배열은 사용하지 않는다.
  function validParts(q, score, parts) {
    if (!Array.isArray(parts) || !q.rubric?.length || parts.length !== q.rubric.length) return false;
    let total = 0, max = 0;
    for (let i = 0; i < parts.length; i++) {
      const limit = Number(q.rubric[i].points);
      if (!(limit > 0) || !Number.isFinite(parts[i]) || parts[i] < 0 || parts[i] > limit) return false;
      total += parts[i];
      max += limit;
    }
    return Math.abs(max - q.maxPoints) < tolerance && Math.abs(total - score) < tolerance;
  }

  function analyze(reports) {
    const groups = new Map(), seen = new Set();
    const YP = window.YP;
    for (const report of reports || []) {
      if (!report || report.recordVariantConflict || (report.token && seen.has(report.token))) continue;
      const exam = YP.getExamForRecord(report);
      if (!exam?.questions?.length || exam.recordVariantConflict) continue;
      const resolvedExamId = exam.resolvedExamId || exam.examId;
      if (report.resolvedExamId && report.resolvedExamId !== resolvedExamId) continue;
      // 이미 채점된 선택형 문항은 저장된 채점 결과를 우선한다.
      const scoring = report.scoring?.length ? report.scoring : YP.normalizeRecord(report).scoring;
      if (!Array.isArray(scoring) || scoring.length !== exam.questions.length) continue;
      if (report.token) seen.add(report.token);

      exam.questions.forEach((q, i) => {
        const s = scoring[i];
        if (!s || s.valid === false || !["wrong", "partial", "full"].includes(s.status)) return;
        if (s.questionNo != null && Number(s.questionNo) !== q.no) return;
        if (s.maxPoints != null && Number(s.maxPoints) !== q.maxPoints) return;
        if (!Number.isFinite(s.score) || s.score < 0 || s.score > q.maxPoints || !(q.maxPoints > 0)) return;

        const add = (partIndex, score, max) => {
          for (const tag of tags(exam, q, partIndex)) {
            if (!groups.has(tag)) groups.set(tag, {
              tag, score: 0, max: 0, detailed: 0, questions: new Set(), items: []
            });
            const group = groups.get(tag);
            group.questions.add(resolvedExamId + "/" + q.no);
            group.score += score;
            group.max += max;
            if (partIndex !== null) group.detailed++;
            group.items.push({
              reportToken: report.token, examId: report.examId, resolvedExamId,
              no: q.no, partIndex, score, max
            });
          }
        };

        const parts = report.subScores?.[q.no];
        if (validParts(q, s.score, parts)) {
          parts.forEach((score, j) => add(j, score, Number(q.rubric[j].points)));
        } else {
          // 총점만 있으면 개념별로 대문항을 한 번만 집계하고 소문항 점수를 추정하지 않는다.
          add(null, s.score, q.maxPoints);
        }
      });
    }
    return [...groups.values()].map(({questions, ...group}) => ({
      ...group,
      percent: Math.min(100, 100 * group.score / group.max),
      count: questions.size,
      sparse: questions.size < 3
    })).sort((a, b) => a.percent - b.percent || b.count - a.count || a.tag.localeCompare(b.tag, "ko"));
  }

  window.YPConcepts = Object.freeze({tags, analyze, validParts});
})();
