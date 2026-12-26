/* Individual review sheets. Keep all report identifiers in memory, never in the DOM or print job. */
(function () {
  "use strict";
  const YP = window.YP, esc = YP.escapeHTML;
  const kinds = ["original", "similar"];
  const lines = value => (Array.isArray(value) ? value : [value]).filter(Boolean);
  const stamp = at => typeof at === "number" ? at : Date.parse(at) || 0;
  const normalize = text => String(text || "").trim().replace(/\s+/g, " ");
  const identity = (token, no, kind) => JSON.stringify([String(token), Number(no), kind]);
  const source = item => item.exam.pages[item.q.image.page - 1];
  let instance = 0;

  function records(data, courseId) {
    const result = [];
    for (const report of data.reports || []) {
      if (report.studentId && data.student?.studentId && report.studentId !== data.student.studentId) continue;
      const token = report.token || report.reportToken;
      const base = YP.getExamForRecord(report);
      if (!token || !base || report.recordVariantConflict || base.recordVariantConflict ||
          (courseId && base.courseId !== courseId)) continue;
      const resolved = base.resolvedExamId || base.examId;
      if (report.resolvedExamId && report.resolvedExamId !== resolved) continue;
      const merged = data.questionsByExam?.[resolved];
      const exam = merged || base;
      if (!exam.questions?.length || exam.questions.length !== base.questions.length ||
          (exam.resolvedExamId || exam.examId) !== resolved) continue;
      const record = report.scoring?.length ? report : YP.normalizeRecord(report);
      if (!Array.isArray(record.scoring) || record.scoring.length !== exam.questions.length) continue;
      result.push({record, exam, token, resolved, taken:stamp(record.examDate) || stamp(record.createdAt)});
    }
    return result.sort((a,b) => Number(YP.isComprehensive(a.exam)) - Number(YP.isComprehensive(b.exam)) ||
      b.taken - a.taken ||
      Number(b.exam.round) - Number(a.exam.round) ||
      stamp(b.record.updatedAt || b.record.createdAt) - stamp(a.record.updatedAt || a.record.createdAt));
  }

  function getChallenge(exam, q, kind) {
    if (!q || !kinds.includes(kind) || ["ambiguous", "needs-review", "not-uploaded"].includes(q.reviewStatus)) return null;
    const cfg = YP.normalizeChoiceChallenge(kind === "original" ? q.originalRetry : q.similarProblem);
    if (!cfg.valid || normalize(cfg.answer) !== normalize(cfg.choices[cfg.correctChoice - 1])) return null;
    if (kind === "similar") return normalize(cfg.prompt) && lines(cfg.explanation).length ? cfg : null;
    const crop = q.image?.crop;
    if (!exam.pages?.[q.image?.page - 1] || !Array.isArray(crop) || crop.length !== 4 ||
        !crop.every(Number.isFinite) || crop[0] < 0 || crop[1] < 0 || crop[2] <= 0 || crop[3] <= 0 ||
        !lines(q.explanation).length) return null;
    if (q.answerKey && cfg.choices.every((c,i) => c === YP.choiceLabel(i+1)) &&
        Number(q.answerKey) !== cfg.correctChoice) return null;
    return cfg;
  }

  function select(data, options = {}) {
    const explicit = Array.isArray(options.entries);
    const count = Math.max(1, Math.min(20, Math.floor(Number(options.count) || 6)));
    const rows = records(data, options.courseId);
    const attempts = new Map(), byCourse = new Map(), seen = new Set();
    for (const a of data.attempts || []) {
      const key = identity(a.reportToken, a.questionNo, a.kind);
      if (typeof a.correct === "boolean" && (!attempts.has(key) || stamp(attempts.get(key).at) <= stamp(a.at))) {
        attempts.set(key, a);
      }
    }
    const pool = [];
    for (const row of rows) {
      const {record, exam, token, resolved} = row;
      if (!explicit && seen.has(resolved)) continue;
      seen.add(resolved);
      const recent = byCourse.get(exam.courseId) || new Set();
      if (!YP.isComprehensive(exam) && recent.size < 4) recent.add(exam.round);
      byCourse.set(exam.courseId, recent);
      const prior = YP.isComprehensive(exam) || !recent.has(exam.round);
      for (const [index, q] of exam.questions.entries()) {
        const score = record.scoring.find(s => Number(s?.questionNo) === Number(q.no)) ||
          (!record.scoring[index]?.questionNo ? record.scoring[index] : null);
        if (!score || score.valid === false || ["ungraded","invalid"].includes(score.status) ||
            (score.maxPoints != null && +score.maxPoints !== q.maxPoints) ||
            score.score == null || score.score === "" || !Number.isFinite(+score.score) ||
            +score.score < 0 || +score.score > q.maxPoints || !(q.maxPoints > 0)) continue;
        const concepts = window.YPConcepts?.tags(exam,q);
        const tags = concepts?.length ? concepts : [q.topic || q.unit];
        for (const kind of kinds) {
          if (!explicit && kinds.includes(options.type) && options.type !== kind) continue;
          const challenge = getChallenge(exam, q, kind);
          if (!challenge) continue;
          const key = identity(token, q.no, kind);
          const item = {reportToken:token, questionNo:q.no, kind, exam, q, tags, challenge, prior,
            score:+score.score, key, attempt:attempts.get(key), sourceKey:identity(resolved, q.no, "")};
          item.contentKey = kind === "original" ? JSON.stringify([source(item), q.image.crop]) :
            normalize(challenge.prompt);
          pool.push(item);
        }
      }
    }

    if (explicit) {
      const byKey = new Map(pool.map(item => [item.key, item]));
      const used = new Set();
      return options.entries.map(e => byKey.get(identity(e.reportToken,e.questionNo,e.kind))).filter(item => {
        if (!item || used.has(item.contentKey)) return false;
        used.add(item.contentKey);
        return true;
      });
    }

    // Rank recent evidence per course. Include a prior round (or comprehensive review) per six slots.
    const weak = new Map();
    for (const [course,rounds] of byCourse) {
      const recent = rows.filter(r => r.exam.courseId === course && !YP.isComprehensive(r.exam));
      const history = recent.filter(r => rounds.has(r.exam.round)).map(r => r.record);
      for (const concept of window.YPConcepts?.analyze(history) || []) {
        if (concept.max > 0) weak.set(course + "|" + concept.tag, 1 - concept.score / concept.max);
      }
    }
    for (const item of pool) {
      const {exam,q,score,tags,kind,attempt} = item;
      const severity = 1 - score / q.maxPoints;
      const gap = Math.max(0, ...tags.map(tag => weak.get(exam.courseId+"|"+tag) || 0));
      const preferred = kind === (score === 0 ? "original" : "similar");
      item.rank = (severity > 0 ? 100 : 0) + severity*24 + gap*32 + (preferred ? 12 : 0) +
        (attempt ? (attempt.correct ? -95 : 45) : 0);
    }
    const result = [], used = new Set(), usedContent = new Set(), frequency = new Map();
    const reserve = count >= 3 ? Math.round(count / 6) : 0;
    const goal = kinds.includes(options.type) ? 0 : Math.floor(count / 2);
    for (let n=0; n<count; n++) {
      const wantPrior = n >= count - reserve;
      const remaining = pool.filter(x => !usedContent.has(x.contentKey));
      if (!remaining.length) break;
      const similarCount = result.filter(x => x.kind === "similar").length;
      const needSimilar = goal && similarCount < goal && similarCount < n / 2;
      let best = null, bestScore = -Infinity;
      for (const x of remaining) {
        const repeat = Math.max(0,...x.tags.map(tag => frequency.get(tag) || 0));
        const value = x.rank + (x.prior === wantPrior ? (wantPrior ? 240 : 75) : 0) - (used.has(x.sourceKey) ? 480 : 0)
          - Math.min(40,repeat*9) + (goal && (x.kind === "similar") === !!needSimilar ? 20 : 0);
        if (value > bestScore) { bestScore = value; best = x; }
      }
      result.push(best);
      used.add(best.sourceKey);
      usedContent.add(best.contentKey);
      best.tags.forEach(tag => frequency.set(tag, (frequency.get(tag)||0)+1));
    }
    return result;
  }

  // Older questions omit a retry prompt. These conditions exclude solutions in the review notes.
  const conditions = {
    "physics1-basic-r03": {2:"B, D, F, H의 크기를 구하세요.",7:"위치 그래프의 접선 기울기는 양수에서 0을 거쳐 음수까지 계속 감소한다고 가정하세요."},
    "physics1-basic-r04": {1:"g = 10 m/s²로 두고 공기 저항은 무시하세요.",8:"경사면의 마찰을 무시하세요.",9:"수평면의 마찰을 무시하세요."},
    "physics1-basic-r05": {6:"수평면의 마찰은 없으며 (2)의 12 N은 왼쪽으로 작용합니다.",7:"줄의 질량과 도르래의 마찰은 무시하세요.",8:"줄의 질량과 도르래의 마찰은 무시하세요."},
    "physics1-basic-r06": {6:"A, B 각각의 평균 충격력을 구하세요. g = 10 m/s²이고 충돌 중 중력의 충격량은 무시합니다."},
    "physics1-basic-r07": {2:"s = 0에서 정지한 채 출발하며 마찰은 없습니다."},
    "physics1-basic-r11": {5:"(2)에서 q > 0으로 두세요."},
    "physics1-basic-r13": {1:"P₀는 공급 전력입니다.",5:"μ₀ = 4π × 10⁻⁷ T·m/A로 두세요.",6:"μ₀ = 4π × 10⁻⁷ T·m/A로 두세요.",7:"오른쪽 끝 A를 마주 보면 전류가 반시계 방향으로 흐릅니다."},
    "physics1-basic-r14": {4:"한 회를 지나는 자속이 매초 4.0 × 10⁻³ Wb만큼 변합니다."},
    "physics1-basic-r15": {5:"투과파는 두 매질의 경계면을 기준으로 판단하세요.",7:"옳으면 O, 틀리면 X를 표시하세요."},
    "physics2-basic-r11": {8:"q > 0이고 30° 빗면에 마찰이 없습니다. 전기장은 (1) 연직 위쪽, (2) 수평 오른쪽입니다."},
    "physics2-basic-r12": {5:"두 금속구는 충분히 멀리 떨어져 있어 상호 정전 유도를 무시합니다."}
  };
  function prompt(item) {
    return item.challenge.prompt || conditions[item.exam.examId]?.[item.questionNo] ||
      "원문을 풀고 풀이 결과와 일치하는 보기를 고르세요.";
  }
  function title(item,index) {
    return `<div class="ys-title"><b>${String(index+1).padStart(2,"0")} · ${item.kind === "similar" ? "동형" : "원문"}</b>
      <span>${esc(YP.roundLabel(item.exam))} · ${item.questionNo}번${item.prior ? " · 누적 복습" : ""}</span></div>`;
  }
  function choiceText(choice, index) {
    const num = YP.choiceLabel(index+1);
    return choice === num ? num : num + " " + choice;
  }
  function question(item,index,group) {
    const original = item.kind === "original";
    const {challenge:c, q} = item;
    const artwork = original ? `<canvas role="img" aria-label="${esc(q.sourceText || q.topic || q.unit)} · 원문 ${q.no}번"></canvas>` : "";
    const choices = c.choices.map((choice,i) => {
      const text = esc(choiceText(choice,i));
      return group ? `<label><input type="radio" name="${group}" value="${i+1}"><span>${text}</span></label>` : `<div>${text}</div>`;
    }).join("");
    return `${title(item,index)}<div class="ys-layout${original ? " ys-original" : ""}">${artwork}
      <div><p>${esc(prompt(item))}</p>${group ?
        `<fieldset class="ys-choices"><legend>${index+1}번 답 선택</legend>${choices}</fieldset>` :
        `<div class="ys-choices">${choices}</div><div class="ys-write">풀이 및 답</div>`}
      </div></div>`;
  }
  function explanation(item) {
    const {q, challenge:c} = item;
    const correct = c.correctChoice - 1;
    const paragraphs = (heading, value) => lines(value).map((v,i) =>
      `<p>${i === 0 && heading ? "<b>"+heading+"</b>　" : ""}${esc(v)}</p>`).join("");
    let html = paragraphs("정답",choiceText(c.choices[correct],correct));
    if (item.kind === "similar") return html + paragraphs("해설",c.explanation);
    if (q.answer && normalize(q.answer) !== normalize(c.answer)) html += paragraphs("원문 답",q.answer);
    return html + paragraphs("보기 해설",c.explanation) + paragraphs("원문 풀이",q.explanation) +
      paragraphs("공식",lines(q.formulas).join(" · ")) + paragraphs("주의할 점",q.commonMistakes) +
      paragraphs("검수 메모",q.correctionNote);
  }

  // Print a fresh, script-free document. No portal URL, selected options, identifiers or screen UI.
  async function printSheets(panel, sheets, answerKey) {
    const frame = document.createElement("iframe");
    frame.className = "ys-print-frame";
    frame.setAttribute("aria-hidden","true");
    frame.setAttribute("title","학습지 인쇄");
    frame.tabIndex = -1;
    frame.referrerPolicy = "no-referrer";
    panel.append(frame);
    const doc = frame.contentDocument, win = frame.contentWindow;
    const cleanup = () => frame.remove();
    try {
      doc.documentElement.lang = "ko";
      doc.title = answerKey ? "Young’s Physics 교사용 정답과 해설" : "Young’s Physics 맞춤 학습지";
      doc.body.className = "ys-paper";
      await new Promise((resolve,reject) => {
        const link = doc.createElement("link");
        link.rel = "stylesheet";
        link.onload = resolve;
        link.onerror = reject;
        link.href = document.querySelector('link[href*="learning-sheets.css"]')?.href ||
          new URL("assets/learning-sheets.css",document.baseURI).href;
        doc.head.append(link);
      });
      await doc.fonts?.ready;
      const imageCache = new Map();
      for (const {data, items, ordinal} of sheets) {
        const pages = [];
        const makePage = () => {
          const page = doc.createElement("section");
          page.className = "ys-page";
          page.innerHTML = `<header><div><strong>Young’s Physics</strong>　${answerKey ? "교사용 정답과 해설" : "맞춤 학습지"}</div>
              <b>${esc(data.student?.name || "학생")}${ordinal ? " · "+ordinal : ""}</b></header>
            <main></main><footer><span>${items.length}문항 · ${answerKey ? "교사용" : "이름과 답을 확인하세요."}</span><span></span></footer>`;
          doc.body.append(page);
          pages.push(page);
          return page.querySelector("main");
        };
        let main = makePage();
        const overflows = () => main.scrollHeight > main.clientHeight || main.scrollWidth > main.clientWidth;
        for (const [index,item] of items.entries()) {
          if (!panel.isConnected) { cleanup(); return; }
          const block = doc.createElement("article");
          block.innerHTML = answerKey ? title(item,index) + explanation(item) : question(item,index);
          const canvas = block.querySelector("canvas");
          if (canvas) {
            const [, , width, height] = item.q.image.crop;
            if (!imageCache.has(item.contentKey)) {
              // Keep native pixels and reuse each exact crop across a whole class.
              await YP.drawQuestionCrop(canvas, item.exam, item.q, width);
              try { imageCache.set(item.contentKey,canvas.toDataURL("image/png")); }
              catch { /* A local file can be printed directly on its canvas. */ }
            }
            if (imageCache.has(item.contentKey)) {
              const img = doc.createElement("img");
              img.alt = canvas.getAttribute("aria-label");
              img.width = width;
              img.height = height;
              img.src = imageCache.get(item.contentKey);
              canvas.replaceWith(img);
              await img.decode();
            }
          }
          const hasContent = !!main.children.length;
          main.append(block);
          if (overflows() && hasContent) {
            main = makePage();
            main.append(block);
          }
          if (overflows() && answerKey) {
            const paragraphs = [...block.querySelectorAll("p")];
            paragraphs.forEach(p => p.remove());
            let current = block;
            for (const p of paragraphs) {
              current.append(p);
              if (overflows()) {
                main = makePage();
                current = doc.createElement("article");
                current.innerHTML = title(item,index);
                main.append(current);
                current.append(p);
                if (overflows()) throw new Error("layout");
              }
            }
          }
          if (overflows()) throw new Error("layout");
        }
        pages.forEach((page,i) => {
          page.querySelector("footer span:last-child").textContent = (i+1)+" / "+pages.length;
        });
      }
      if (!panel.isConnected || !panel.getClientRects().length) { cleanup(); return; }
      win.addEventListener("afterprint",cleanup,{once:true});
      setTimeout(cleanup,180000);
      win.print();
    } catch (error) {
      cleanup();
      throw error;
    }
  }

  function bindQuestion(card, item, data, onPractice) {
    const fields = card.querySelector("fieldset");
    const button = card.querySelector("button");
    const feedback = card.querySelector('[role="status"]');
    const canvas = card.querySelector("canvas");
    let graded = false, pending;
    async function load() {
      button.disabled = true;
      fields.disabled = true;
      feedback.textContent = "원문을 불러오는 중입니다.";
      try {
        await YP.drawQuestionCrop(canvas,item.exam,item.q,item.q.image.crop[2]);
        fields.disabled = false;
        feedback.textContent = "";
        button.textContent = "답 제출 후 해설 보기";
        button.onclick = submit;
      } catch {
        feedback.textContent = "원문을 불러오지 못했습니다.";
        button.textContent = "원문 다시 불러오기";
        button.onclick = load;
      }
      button.disabled = false;
    }
    async function submit() {
      if (button.disabled) return;
      if (graded) {
        graded = false;
        fields.disabled = false;
        fields.querySelectorAll("input").forEach(input => { input.checked=false; });
        feedback.replaceChildren();
        button.textContent = "답 제출 후 해설 보기";
        fields.querySelector("input").focus();
        return;
      }
      const choice = Number(fields.querySelector("input:checked")?.value);
      if (!choice) {
        feedback.textContent = "보기에서 답을 하나 골라 주세요.";
        fields.querySelector("input").focus();
        return;
      }
      button.disabled = true;
      fields.disabled = true;
      feedback.textContent = "채점 중입니다.";
      try {
        const local = YP.checkChoiceAnswer(choice,item.challenge);
        const entry = {reportToken:item.reportToken,questionNo:item.questionNo};
        // A lost response does not imply a failed write. Retry the same answer idempotently.
        if (pending?.choice !== choice) {
          const id = window.crypto?.randomUUID?.() || Date.now().toString(36)+"-"+Math.random().toString(36).slice(2);
          pending = {choice,id};
        }
        const outcome = onPractice ? await onPractice(data,entry,item.kind,choice,pending.id) : {correct:local};
        if (!card.isConnected) return;
        if (outcome?.correct !== local) {
          feedback.textContent = "최신 채점 기준을 확인해야 합니다. 페이지를 새로 열어 주세요.";
          return;
        }
        feedback.innerHTML = `<strong class="${local ? "ys-ok" : "ys-wrong"}">${local ? "정답입니다." : "선택한 답과 정답이 다릅니다."}</strong>` + explanation(item);
        button.textContent = "다시 풀기";
        pending = null;
        graded = true;
      } catch {
        feedback.textContent = "제출을 확인하지 못했습니다. 연결을 확인하고 다시 제출해 주세요.";
        fields.disabled = false;
      } finally {
        button.disabled = false;
      }
    }
    button.onclick = submit;
    if (canvas) load();
  }

  function mount(root, options = {}) {
    const {courseId, entries, onPractice} = options;
    const teacher = options.teacher === true;
    const students = (options.students || []).slice(0, teacher ? undefined : 1);
    const fixed = Array.isArray(entries);
    const id = ++instance;
    const panel = document.createElement("section");
    panel.className = "ys-panel";
    root.replaceChildren(panel);
    if (!students.length) {
      panel.textContent = "학습지를 만들 학생이 없습니다.";
      return;
    }
    const label = data => [data.student?.name || "학생", data.student?.school].filter(Boolean).join(" · ");
    const button = (action,text,primary = false) => `<button type="button" class="btn ${primary ? "btn-primary" : "btn-light"}" data-ys="${action}">${text}</button>`;
    panel.innerHTML = `<div class="ys-controls">
      ${teacher && students.length>1 ? `<label>학생<select data-ys="student">${students.map((s,i) => `<option value="${i}">${i+1}. ${esc(label(s))}</option>`).join("")}</select></label>` : ""}
      ${fixed ? "" : `<label>문항 수<select data-ys="count">${[1,2,3,4,5,6,7,8,9,10,12,15,20].map(n => `<option ${n===6?"selected":""} value="${n}">${n}문항</option>`).join("")}</select></label>
      <label>유형<select data-ys="type"><option value="mixed">원문 + 동형</option><option value="original">원문만</option><option value="similar">동형만</option></select></label>`}
      ${button("print","문제지 인쇄 / PDF",true)}${teacher ? button("key","정답·해설 인쇄 / PDF") : ""}
      ${teacher && !fixed && students.length>1 ? button("all","반 전체 문제지") + button("keys","반 전체 정답·해설") : ""}
    </div><p class="ys-summary"></p>
    <p class="ys-tip">인쇄 창에서 A4 용지와 ‘PDF로 저장’을 선택할 수 있습니다.${teacher || onPractice ? "" : " 연습 결과는 이 화면에서만 확인할 수 있습니다."}</p>
    <div role="status" class="ys-status"></div><div class="ys-list"></div>`;
    const get = name => panel.querySelector('[data-ys="'+name+'"]');
    const list = panel.querySelector(".ys-list"), status = panel.querySelector(".ys-status");
    const selection = data => select(data,{courseId,entries,count:get("count")?.value,type:get("type")?.value});
    let data, items, serial=0;
    function render() {
      serial++;
      data = students[Number(get("student")?.value || 0)];
      items = selection(data);
      const recent = items.filter(i => !i.prior).length;
      const similar = items.filter(i => i.kind === "similar").length;
      const count = fixed ? entries.length : Number(get("count").value);
      const mastered = !fixed && items.filter(x => x.score === x.q.maxPoints).length;
      const notes = [
        teacher ? label(data) : "",
        fixed ? "" : "과정별 최근 4회 복습 "+recent+"문항 · 이전 회차와 총괄 "+(items.length-recent)+"문항",
        "원문 "+(items.length-similar)+"문항 · 동형 "+similar+"문항"
      ];
      panel.querySelector(".ys-summary").textContent = notes.filter(Boolean).join("　");
      status.textContent = !items.length ? "채점된 기록 중 출제할 수 있는 문항이 없습니다." :
        items.length < count ? "중복이나 미채점 문항 등을 제외하고 "+items.length+"문항을 구성했습니다." : "";
      if (mastered) status.textContent += " 이전에 만점을 받은 문항 "+mastered+"개도 복습용으로 넣었습니다.";
      get("print").disabled = !items.length;
      if (teacher) get("key").disabled = !items.length;
      list.innerHTML = items.map((item,i) =>
        `<article class="ys-card">${question(item,i, teacher ? "" : "ys-"+id+"-"+serial+"-"+i)}
        ${teacher ? `<div class="ys-basis">이전 점수 ${item.score} / ${item.q.maxPoints}점 · ${esc(item.tags.join(" · "))}${item.attempt ? (item.attempt.correct ? " · 최근 풀이 정답" : " · 최근 풀이 오답") : ""}</div><details><summary>교사용 정답과 해설</summary>${explanation(item)}</details>` :
          `<button type="button" class="btn btn-primary">답 제출 후 해설 보기</button><div role="status" class="ys-result"></div>`}
        </article>`).join("");
      [...list.children].forEach((card,i) => {
        if (!teacher) bindQuestion(card,items[i],data,onPractice);
        else {
          const canvas = card.querySelector("canvas");
          if (canvas) YP.drawQuestionCrop(canvas,items[i].exam,items[i].q,items[i].q.image.crop[2]).catch(() => {
            canvas.replaceWith("원문 미리보기를 불러오지 못했습니다.");
          });
        }
      });
    }
    async function print(all, key) {
      if ((!teacher && (all || key)) || (fixed && all)) return;
      const targets = all ? students.map((d,i) => ({data:d, items:selection(d), ordinal:i+1})) :
        [{data,items,ordinal:teacher && students.length>1 ? students.indexOf(data)+1 : 0}];
      const included = targets.filter(s => s.items.length);
      if (!included.length) { status.textContent="출력 가능한 문항이 없습니다."; return; }
      const controls = panel.querySelectorAll(".ys-controls button,.ys-controls select");
      const disabled = [...controls].map(el => el.disabled);
      controls.forEach(el => { el.disabled=true; });
      status.textContent = "인쇄할 문항을 준비하고 있습니다.";
      try {
        await printSheets(panel,included,key);
        status.textContent = `${included.length}명분을 준비했습니다.` + (included.length < targets.length ?
          ` 출제할 문항이 없는 ${targets.length-included.length}명은 제외했습니다.` : "");
      } catch {
        status.textContent = "인쇄 준비를 완료하지 못했습니다. 원문 이미지와 연결 상태를 확인하고 다시 시도해 주세요.";
      } finally {
        controls.forEach((el,i) => { el.disabled=disabled[i]; });
      }
    }
    panel.querySelectorAll(".ys-controls select").forEach(el => { el.onchange=render; });
    get("print").onclick = () => print(false,false);
    if (teacher) get("key").onclick = () => print(false,true);
    if (get("all")) {
      get("all").onclick = () => print(true,false);
      get("keys").onclick = () => print(true,true);
    }
    render();
  }
  window.YPSheets = Object.freeze({select,mount,getChallenge});
})();
