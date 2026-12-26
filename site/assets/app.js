(function(){
 const state={exam:null,inputs:[],partialModes:[],editToken:null,editRecord:null,batchRows:[],batchMeta:null,reports:[],students:[],classes:[],unassignedStudents:[],selectedClassId:"",selectedStudentId:null,forceNewStudent:false,serverInstanceId:"",examLoadSeq:0,entrySeq:0,rosterSeq:0,answerEditorDirty:false,inputEncoding:"",mergePreview:null,mergeRequestSeq:0,assignTargetClassId:"",assignStudentId:"",assignBusy:false,rosterTargetClassId:"",rosterBusy:false,schoolEditStudentId:"",schoolEditBusy:false};
 const $=id=>document.getElementById(id);
 const AUTH_ERROR_CODES=new Set(["AUTH_REQUIRED","AUTH_INVALID","AUTH_EXPIRED","AUTH_REVOKED"]);
 function defaultInputEncoding(exam){return YP.usesObjectiveChoiceNumbers(exam)?"objective-choice-v1":""}
 function objectiveChoicePolicy(exam){
   const range=YP.objectiveChoiceRange(exam);if(!range)return null;
   const allChoice=String(exam?.inputProfile?.subjectiveMode||"")==="none"||(Number(exam?.questionCount)>0&&range.end>=Number(exam.questionCount));
   return {range,allChoice};
 }
 function inputPolicyText(exam){
   const policy=objectiveChoicePolicy(exam);if(!policy)return "";
   const {range,allChoice}=policy;
   if(allChoice)return `${range.start}~${range.end}번 모두 학생이 고른 객관식 번호(1~5)`;
   const last=Number(exam?.questionCount||25),subjectiveStart=range.end+1;
   return `${range.start}~${range.end}번 학생이 고른 객관식 번호(1~5) · ${subjectiveStart}~${last}번 실제 서술형 점수`;
 }
 function batchInputModeLabel(exam,inputMode){
   const policy=objectiveChoicePolicy(exam),choiceText=policy?.allChoice?`객관식 1~${policy.range.end}번 학생 선택번호 1~5`:`객관식 학생 선택번호 1~5 · 서술형 실제 점수`;
   if(inputMode==="raw-choice")return choiceText;
   if(inputMode==="legacy-binary")return policy?.allChoice?`구형 0/1·O/X 정오표 호환 · 객관식 1~${policy.range.end}번`:`구형 0/1·O/X 정오표 호환 · 서술형 실제 점수`;
   return "문항별 성취값·실제 점수";
 }
 function showDemo(){$("demoBanner").classList.toggle("hidden",!YP_API.demo)}
 function isAuthError(e){return AUTH_ERROR_CODES.has(String(e&&e.code||""))}
 function catalogVersion(){return [YP.catalog.schemaVersion||"",YP.catalog.featureVersion||"",YP.catalog.generatedAt||"",YP.catalog.exams.map(e=>e.configVersion||"").join(","),YP.catalog.exams.length,YP.readyExams().reduce((a,e)=>a+(e.questions?.length||0),0)].join("|")}
 function formatExpiry(iso){if(!iso)return "";const d=new Date(iso);return isNaN(d)?"":d.toLocaleString("ko-KR",{year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"})}
 function updateConnectionUI(){
   const btn=$("settingsBtn"),txt=$("settingsBtnText");if(!btn||!txt)return;
   btn.classList.remove("connection-online","connection-offline","connection-demo");
   if(YP_API.demo){txt.textContent="서버 자동 연결 미설정";btn.classList.add("connection-demo")}
   else if(YP_API.isAuthenticated()){txt.textContent="교사 연결됨";btn.classList.add("connection-online")}
   else{txt.textContent="교사 인증";btn.classList.add("connection-offline")}
 }
 function setAuthModalState(message){
   const authenticated=!YP_API.demo&&YP_API.isAuthenticated();
   $("loginPanel").classList.toggle("hidden",authenticated||YP_API.demo);
   $("authenticatedPanel").classList.toggle("hidden",!authenticated);
   const icon=$("connectionStateIcon"),title=$("connectionStateTitle"),desc=$("connectionStateDescription");
   if(YP_API.demo){icon.textContent="!";title.textContent="Apps Script 자동 연결 주소가 없습니다.";desc.textContent="GitHub 저장소 변수 YP_API_URL에 /exec 주소를 등록한 뒤 Pages를 다시 배포하세요."}
   else if(authenticated){icon.textContent="✓";title.textContent="Google Sheets 교사 연결 완료";desc.textContent="이 컴퓨터에서 바로 학생 성적을 저장하고 다른 컴퓨터와 동기화할 수 있습니다.";const exp=formatExpiry(YP_API.sessionExpiry());$("sessionExpiryText").textContent=exp?`교사 세션 만료 예정: ${exp}`:"이 브라우저에서 학생 점수 입력과 Google Sheets 저장을 사용할 수 있습니다."}
   else{icon.textContent="🔐";title.textContent="Apps Script 서버는 자동 연결되었습니다.";desc.textContent="교사 PIN을 한 번 입력하면 이 컴퓨터에서 바로 학생 성적을 입력할 수 있습니다."}
   if(message)$("settingsStatus").textContent=message;
   updateConnectionUI();
 }
 function getSetupTokenFromHash(){try{return new URLSearchParams(location.hash.replace(/^#/,"")).get("teacher-setup")||""}catch(e){return ""}}
 function clearSetupTokenHash(){if(getSetupTokenFromHash())history.replaceState(null,"",location.pathname+location.search)}
 async function autoSyncCatalog(force=false){
   if(YP_API.demo||!YP_API.isAuthenticated())return null;
   const v=catalogVersion();if(!force&&localStorage.getItem(YP.config.catalogSyncStorage)===v)return null;
   const d=await YP_API.syncCatalog();localStorage.setItem(YP.config.catalogSyncStorage,v);return d;
 }
 async function initializeServerConnection(){
   showDemo();updateConnectionUI();
   if(YP_API.demo){setAuthModalState();await refreshReports();return}
   try{
     const boot=await YP_API.bootstrap();
     const setupToken=getSetupTokenFromHash();
     if(setupToken){
       $("settingsStatus").textContent="새 컴퓨터 자동 연결 중...";
       await YP_API.claimDevice(setupToken);clearSetupTokenHash();YP.toast("이 컴퓨터가 교사용으로 자동 연결되었습니다.",5000);
     }
     if(YP_API.isAuthenticated()){try{await YP_API.sessionStatus()}catch(e){if(!isAuthError(e))throw e}}
     updateConnectionUI();setAuthModalState();
     if(YP_API.isAuthenticated()){await autoSyncCatalog(false);await loadExam({preserveInputs:true,resetBatch:false,quiet:true});await refreshReports()}
     else{await refreshReports();setTimeout(openSettings,350)}
     if(!boot.teacherPinConfigured){openSettings();$("settingsStatus").textContent="Apps Script에서 installYoungsPhysics()를 실행해 교사 PIN을 먼저 생성하세요."}
   }catch(e){
     updateConnectionUI();setAuthModalState(e.message);$("reportsBody").innerHTML=`<tr><td colspan="6">Apps Script 자동 연결 실패: ${YP.escapeHTML(e.message)}</td></tr>`;setTimeout(openSettings,350)
   }
 }
 function handleAuthFailure(e){if(isAuthError(e)){state.entrySeq++;state.rosterSeq++;window.YPLearningUI?.closeTeacher(true);YP_API.clearSession();updateConnectionUI();setAuthModalState(e.message);openSettings();return true}return false}
 function initCourses(){
   $("courseSelect").innerHTML=YP.catalog.courses.filter(c=>c.active).map(c=>`<option value="${c.courseId}">${YP.escapeHTML(c.courseName)}</option>`).join("");
   $("courseSelect").value="physics1-basic";renderExamOptions();
 }
 function renderExamOptions(options={}){
   const cid=$("courseSelect").value,requested=String(options.selectExamId||"");
   const list=YP.catalog.exams.filter(e=>e.courseId===cid&&!e.recordOnly&&e.status!=="archived"),superseded=new Set(list.filter(e=>e.status==="ready"&&e.replacesExamId).map(e=>e.replacesExamId));
   const visible=list.filter(e=>!superseded.has(e.examId)||e.examId===requested);
   const weekly=visible.filter(e=>!YP.isComprehensive(e)).sort((a,b)=>a.round-b.round||Number(!!a.replacesExamId)-Number(!!b.replacesExamId)),totals=visible.filter(YP.isComprehensive).sort((a,b)=>(a.displayOrder||0)-(b.displayOrder||0));
   const opts=(title,arr)=>arr.length?`<optgroup label="${title}">${arr.map(e=>`<option value="${e.examId}" ${e.status!=="ready"?"disabled":""}>${YP.escapeHTML(YP.isComprehensive(e)?e.shortTitle:`${e.round}회 복습 테스트${superseded.has(e.examId)?" · 기존 성적 수정 전용":e.replacesExamId?" (개정)":""}`)}${e.status==="ready"?"":" · 준비 중"}</option>`).join("")}</optgroup>`:"";
   $("examSelect").innerHTML=opts("주간 복습 테스트",weekly)+opts("파트 종료 총괄평가",totals);
   const preferred=totals.find(e=>e.status==="ready")||weekly.find(e=>e.status==="ready");
   if(requested&&visible.some(e=>e.examId===requested))$("examSelect").value=requested;
   else if(preferred)$("examSelect").value=preferred.examId;
   if(options.load!==false)void loadExam();
 }
 function switchLegacyExamToCurrent(){
   if(state.editToken||!state.exam?.examId)return;
   if(state.exam.recordOnly){const current=state.exam.sourceExamId||state.exam.examId;state.editRecord=null;renderExamOptions({selectExamId:current,load:false});void loadExam();return}
   const newer=YP.catalog.exams.find(e=>e.replacesExamId===state.exam.examId&&e.status==="ready");
   if(!newer)return;
   renderExamOptions({selectExamId:newer.examId,load:false});void loadExam();
 }

 function resetBatchPreview(clearFile=true){
   state.batchRows=[];state.batchMeta=null;
   const preview=$("csvPreview"),summary=$("batchImportSummary"),button=$("saveBatchBtn"),file=$("csvFile");
   if(preview){preview.classList.add("hidden");preview.innerHTML=""}
   if(summary){summary.classList.add("hidden");summary.innerHTML=""}
   if(button){button.classList.add("hidden");button.disabled=false;button.textContent="검증된 학생 기록 일괄 저장"}
   if(clearFile&&file)file.value="";
 }
 async function loadExam(options={}){
   const examId=$("examSelect").value,seq=++state.examLoadSeq,record=options.record||(options.preserveInputs&&state.editToken&&state.editRecord?.examId===examId?state.editRecord:null),base=YP.applyExamInputPolicy(YP.clone(record?YP.getExamForRecord(record):YP.getExam(examId)));if(!base)return;
   if(base.recordVariantConflict)return YP.toast(base.recordVariantError,7000);
   const preserve=!!options.preserveInputs&&state.exam?.examId===examId,oldInputs=preserve?[...state.inputs]:[],oldModes=preserve?[...state.partialModes]:[];
   if(!preserve){
     state.entrySeq++;
     window.YPGrading?.reset(state,record?.subScores);
     $("teacherMemo").value=record?.teacherMemo||"";
     $("pasteValues").value="";$("pasteMessage").textContent="";
   }
   state.editRecord=record;
   state.exam=base;state.inputs=Array(base.questionCount||0).fill("").map((_,i)=>oldInputs[i]??"");state.partialModes=Array(base.questionCount||0).fill(false).map((_,i)=>!!oldModes[i]);
   if(!preserve){state.editToken=null;state.inputEncoding=defaultInputEncoding(base);$("cancelEditBtn").classList.add("hidden")}
   // 학생 정보, 수정 토큰, 점수는 같은 시점에 전환한다. 서버 응답으로 이전 학생을 다시 선택하지 않는다.
   if(options.record){
     $("studentName").value=record.name;$("school").value=YP.normalizeSchool(record.school)==="미기입"?"":record.school;
     $("grade").value=record.grade||"";$("classNo").value=record.classNo||"";
     state.inputs=editableInputsForRecord(record,base);state.partialModes=[...(record.partialModes||[])];
     state.editToken=record.token;state.selectedStudentId=record.studentId||null;state.forceNewStudent=false;
     state.inputEncoding=record.inputEncoding||(YP.usesObjectiveChoiceNumbers(base)?"legacy-binary":"");
     renderStudentSelector();renderSelectedStudentQuickPanel();$("cancelEditBtn").classList.remove("hidden");
   }
   state.answerEditorDirty=false;if(options.resetBatch!==false)resetBatchPreview();renderExamNotice();renderQuestions();renderAnswerEditor();updateScore();
   if(!(YP_API.demo||YP_API.isAuthenticated())){setAnswerEditorStatus("교사 PIN 인증 후 Google Sheets에 저장된 정답 수정본을 불러오고 편집할 수 있습니다.","auth");return}
   try{
     const data=base.recordOnly&&record?await YP_API.getReport(record.token,record.fingerprint):await YP_API.getQuestions(examId);if(seq!==state.examLoadSeq||$("examSelect").value!==examId)return;
     if(YP.hasRecordVariants(base)&&data.recordVariantsSupported!==true)throw new Error("기존 기록을 보호하려면 Apps Script v3.7.17 업데이트와 시험 설정 동기화가 필요합니다.");
     if(data.record?.recordVariantConflict)throw new Error("저장된 기록의 문항 수를 확인해야 합니다. 기존 점수는 변경하지 않았습니다.");
     state.exam=YP.mergeExamQuestions(base,data.questions||[]);state.inputs=Array(state.exam.questionCount||0).fill("").map((_,i)=>state.inputs[i]??"");state.partialModes=Array(state.exam.questionCount||0).fill(false).map((_,i)=>state.partialModes[i]??false);
     renderExamNotice();renderQuestions();updateScore();
     if(state.answerEditorDirty)return;
     renderAnswerEditor();
     if(!options.quiet)setAnswerEditorStatus("Google Sheets의 최신 정답·보기를 불러왔습니다.","ok");
   }catch(e){if(seq!==state.examLoadSeq)return;handleAuthFailure(e);setAnswerEditorStatus("서버 정답을 불러오지 못해 배포본 정답을 표시합니다: "+e.message,"error")}
 }
 function renderExamNotice(){
   const e=state.exam;if(!e)return;
   const badge=`<span class="badge ${e.reviewStatus}">${YP.reviewLabel(e.reviewStatus)}</span>`;
   let note=`${badge} <b>${YP.escapeHTML(e.title)}</b> · ${e.questionCount}문항 · ${e.maxScore}점`;
   if(e.pdf)note+=` · <a href="${e.pdf}" target="_blank">원문 시험지</a>`;
   if(e.solutionPdf)note+=` · <a href="${e.solutionPdf}" target="_blank">검수 기준 해설지</a>`;
   if(YP.usesObjectiveChoiceNumbers(e))note+=`<br><b>입력:</b> ${YP.escapeHTML(inputPolicyText(e))}<br><b>통합 분석:</b> ${YP.escapeHTML(e.historyLabel||"연결 범위 미설정")}와 같은 학교·이름의 학생 기록을 자동 연결합니다.`;
   else if(YP.isComprehensive(e))note+=`<br><b>입력:</b> 시험 설정에 등록된 문항별 성취값·실제 점수<br><b>통합 분석:</b> ${YP.escapeHTML(e.historyLabel)}와 같은 학교·이름의 학생 기록을 자동 연결합니다.`;
   else note+=`<br>0=오답, 1=문항 만점, 그 밖의 숫자=부분점수, P1=정확히 1점`;
   if(e.sourceNote)note+=`<br>${YP.escapeHTML(e.sourceNote)}`;
   if(e.recordOnly)note+=`<br><b>기존 16문항 기록 수정 중:</b> 저장된 문항 구성과 학생 링크를 유지합니다. 새 성적·CSV 입력은 수정 취소 후 현재 8문항 시험에서 진행하세요.`;
   const issues=(e.questions||[]).filter(q=>["needs-review","ambiguous"].includes(q.reviewStatus)).map(q=>q.no);if(issues.length)note+=`<br><b>자동 공개 보류:</b> ${issues.join(", ")}번`;
   $("examNotice").innerHTML=note;
   if($("stickyExamName"))$("stickyExamName").textContent=YP.roundLabel(e);
   const choicePolicy=objectiveChoicePolicy(e);
   $("pasteValues").placeholder=choicePolicy?(choicePolicy.allChoice?`예: 2\t4\t1\t... (객관식 ${choicePolicy.range.end}개)`:`예: 5\t2\t3\t... (객관식 ${choicePolicy.range.end}개) \t4\t3\t2\t4\t1`):YP.isComprehensive(e)?"시험 설정 순서대로 입력":"예: 1\t1\t0\t2.5\tP1\t1";
 }
 function qInputHTML(q,i){
   if((q.inputMode||"achievement")==="objective-choice")return `<div class="objective-choice-control"><div class="objective-choice-buttons">${[1,2,3,4,5].map(n=>`<button type="button" class="objective-choice-btn" data-choice-i="${i}" data-v="${n}" aria-label="${n}번 선택">${YP.choiceLabel(n)}</button>`).join("")}</div><input class="score-input compact" id="qInput${i}" data-i="${i}" inputmode="numeric" autocomplete="off" placeholder="1~5" maxlength="1"></div><div class="score-result ungraded objective-choice-result" id="qResult${i}">미입력</div>`;
   if((q.inputMode||"achievement")==="binary")return `<div class="binary-control"><button type="button" class="binary-btn correct" data-i="${i}" data-v="1">O · 맞음</button><button type="button" class="binary-btn wrong" data-i="${i}" data-v="0">X · 틀림</button><input class="score-input compact" id="qInput${i}" data-i="${i}" inputmode="numeric" autocomplete="off" placeholder="0 / 1" maxlength="1"></div>`;
   if(q.inputMode==="points")return `<div class="score-row"><input class="score-input" id="qInput${i}" data-i="${i}" type="number" min="0" max="${q.maxPoints}" step="0.5" inputmode="decimal" autocomplete="off" placeholder="0~${q.maxPoints}점"><div class="score-result ungraded" id="qResult${i}">미입력</div></div><div class="quick-points">${[0,1,2,3,4].filter(v=>v<=q.maxPoints).map(v=>`<button type="button" data-point-i="${i}" data-v="${v}">${v}점</button>`).join("")}</div>`;
   return `<div class="score-row"><input class="score-input" id="qInput${i}" data-i="${i}" inputmode="decimal" autocomplete="off" placeholder="0 / 1 / 부분점수"><div class="score-result ungraded" id="qResult${i}">미입력</div></div>${q.maxPoints>1?`<label class="partial-toggle"><input type="checkbox" id="partial${i}" data-i="${i}"> '1'을 만점이 아닌 1점 부분점수로 처리</label>`:""}`;
 }
 function renderQuestions(){
   const e=state.exam;if(!e){$("questionGrid").innerHTML="";return}
   $("questionGrid").classList.toggle("total-grid",YP.isComprehensive(e));
   $("questionGrid").innerHTML=e.questions.map((q,i)=>{const modeLabel=q.inputMode==="objective-choice"?"객관식 선택 번호":q.inputMode==="binary"?"객관식 정오":q.inputMode==="points"?"서술형 점수":"문항 성취값";return `<div class="question-input-card ungraded ${q.inputMode||"achievement"}" id="qCard${i}"><div class="q-head"><div><div class="q-title">${q.no}번</div><div class="q-meta">${modeLabel} · ${q.maxPoints}점 · ${YP.escapeHTML(q.unit)}</div></div><span class="badge ${q.reviewStatus}">${YP.reviewLabel(q.reviewStatus)}</span></div>${qInputHTML(q,i)}${q.inputMode==="binary"?`<div class="score-result ungraded binary-result" id="qResult${i}">미입력</div>`:""}${window.YPGrading?.block(q,i)||""}</div>`}).join("");
   e.questions.forEach((q,i)=>{
     const inp=$(`qInput${i}`);inp.value=state.inputs[i]??"";inp.addEventListener("input",()=>{window.YPGrading?.clear(state,i);state.inputs[i]=inp.value;updateQuestion(i);updateScore()});
     inp.addEventListener("keydown",ev=>{if(ev.key==="Enter"||ev.key==="ArrowDown"){ev.preventDefault();$(`qInput${Math.min(i+1,e.questions.length-1)}`)?.focus()}if(ev.key==="ArrowUp"){ev.preventDefault();$(`qInput${Math.max(i-1,0)}`)?.focus()}if(ev.key==="Backspace"&&!inp.value&&i>0){ev.preventDefault();$(`qInput${i-1}`)?.focus()}});
     const cb=$(`partial${i}`);if(cb){cb.checked=!!state.partialModes[i];cb.addEventListener("change",()=>{window.YPGrading?.clear(state,i);state.partialModes[i]=cb.checked;updateQuestion(i);updateScore()})}
     updateQuestion(i);
   });
   window.YPGrading?.bind(state,updateQuestion,updateScore);
   document.querySelectorAll(".binary-btn").forEach(b=>b.onclick=()=>setValue(Number(b.dataset.i),b.dataset.v));
   document.querySelectorAll(".objective-choice-btn").forEach(b=>b.onclick=()=>setValue(Number(b.dataset.choiceI),b.dataset.v));
   document.querySelectorAll("button[data-point-i]").forEach(b=>b.onclick=()=>setValue(Number(b.dataset.pointI),b.dataset.v));
 }

 function setAnswerEditorStatus(message,type=""){
   const el=$("answerEditorStatus");if(!el)return;el.textContent=message||"";el.className=`answer-editor-status ${type}`.trim();
 }
 function hasStandardObjectiveKey(q){
   const raw=q?.answerKey;return raw!==null&&raw!==undefined&&String(raw).trim()!==""&&Number.isInteger(Number(raw))&&Number(raw)>=1&&Number(raw)<=5;
 }
 function answerChoiceEditorHTML(prefix,index,config,title){
   const choices=(config?.choices||[]).length?(config.choices||[]):['보기 1','보기 2','보기 3','보기 4'],correct=Number(config?.correctChoice||1);
   return `<div class="answer-choice-editor" id="${prefix}Group${index}" data-choice-count="${choices.length}"><div class="answer-choice-title"><b>${title}</b><span>학생은 정답을 직접 입력하지 않고 4지·5지 객관식 보기에서 선택합니다.</span></div><div class="answer-choice-list">${choices.map((choice,j)=>`<label class="answer-choice-row"><span>${j+1}</span><input id="${prefix}Choice${index}_${j}" value="${YP.escapeHTML(choice)}" data-answer-editor-input></label>`).join("")}</div><div class="field answer-correct-select"><label for="${prefix}Correct${index}">정답 보기</label><select id="${prefix}Correct${index}" data-answer-editor-input>${choices.map((_,j)=>`<option value="${j+1}" ${correct===j+1?"selected":""}>${j+1}번</option>`).join("")}</select></div></div>`;
 }
 function renderAnswerEditor(){
   const root=$("answerEditorGrid"),e=state.exam;if(!root)return;if(!e){root.innerHTML="";return}
   for(const id of ["saveAnswerEditorBtn","resetAnswerOverridesBtn"])if($(id))$(id).disabled=!!e.recordOnly;
   if(e.recordOnly){root.innerHTML='<div class="notice">기존 개념정리의 문항·정답은 보관된 정의를 사용합니다. 이 화면에서는 기존 학생 점수만 수정할 수 있습니다.</div>';state.answerEditorDirty=false;setAnswerEditorStatus("기존 기록의 정답 편집은 비활성화되어 있습니다.","ready");return}
   const overrides=e.questions.filter(q=>q.answerOverrideUpdatedAt).length;
   root.innerHTML=e.questions.map((q,i)=>{
     const objective=hasStandardObjectiveKey(q),answerKey=objective?Number(q.answerKey):null;
     const keyField=objective?`<div class="field"><label for="aeAnswerKey${i}">객관식 공식 정답 번호</label><select id="aeAnswerKey${i}" data-answer-editor-input>${[1,2,3,4,5].map(n=>`<option value="${n}" ${answerKey===n?"selected":""}>${n}번</option>`).join("")}</select></div>`:"";
     return `<details class="answer-editor-card" ${i===0?"open":""}><summary><div><b>${q.no}번</b><span>${YP.escapeHTML(q.unit||"")} · ${YP.escapeHTML(q.topic||"")}</span></div><div class="answer-editor-summary-answer"><small>현재 공식 정답</small><strong>${YP.escapeHTML(q.answer||"-")}</strong>${q.answerOverrideUpdatedAt?'<em>서버 수정본</em>':''}</div></summary><div class="answer-editor-body"><div class="answer-editor-fields"><div class="field"><label for="aeAnswer${i}">공식 정답·모범답안</label><textarea id="aeAnswer${i}" rows="3" data-answer-editor-input>${YP.escapeHTML(q.answer||"")}</textarea></div>${keyField}</div>${answerChoiceEditorHTML("aeOriginal",i,q.originalRetry,"원문 문제 다시 풀기 보기")}${q.similarProblem?.prompt?`<div class="similar-prompt-preview"><b>동형 문제</b><p>${YP.escapeHTML(q.similarProblem.prompt)}</p></div>`:""}${answerChoiceEditorHTML("aeSimilar",i,q.similarProblem,"동형 문제 보기")}</div></details>`;
   }).join("");
   root.querySelectorAll("[data-answer-editor-input]").forEach(el=>{el.addEventListener("input",markAnswerEditorDirty);el.addEventListener("change",markAnswerEditorDirty)});
   state.answerEditorDirty=false;setAnswerEditorStatus(`${e.questionCount}개 문항 표시 · ${overrides?`서버 수정본 ${overrides}개 적용`:'배포된 검수 원본 사용'}`,overrides?"override":"ready");
 }
 function markAnswerEditorDirty(){state.answerEditorDirty=true;setAnswerEditorStatus("수정 내용이 아직 Google Sheets에 저장되지 않았습니다.","dirty")}
 function collectChoiceConfig(prefix,index,base,label){
   const group=$(`${prefix}Group${index}`),count=Number(group?.dataset.choiceCount||0),choices=[];for(let j=0;j<count;j++)choices.push(String($(`${prefix}Choice${index}_${j}`)?.value||"").trim());
   if(![4,5].includes(choices.length))throw new Error(`${label}: 보기는 4개 또는 5개여야 합니다.`);if(choices.some(x=>!x))throw new Error(`${label}: 빈 보기가 있습니다.`);if(new Set(choices.map(x=>x.toLowerCase().replace(/\s+/g," "))).size!==choices.length)throw new Error(`${label}: 중복 보기를 수정하세요.`);
   const correctChoice=Number($(`${prefix}Correct${index}`)?.value||0);if(!Number.isInteger(correctChoice)||correctChoice<1||correctChoice>choices.length)throw new Error(`${label}: 정답 보기를 선택하세요.`);
   return {...YP.clone(base||{}),inputMode:"choice",choices,correctChoice,answer:choices[correctChoice-1],acceptableAnswers:[String(correctChoice),choices[correctChoice-1]]};
 }
 function collectAnswerEditorQuestions(){
   if(!state.exam)throw new Error("시험을 먼저 선택하세요.");
   if(state.exam.recordOnly)throw new Error("보관된 기존 기록의 정답은 수정할 수 없습니다.");
   return state.exam.questions.map((q,i)=>{
     let answer=String($(`aeAnswer${i}`)?.value||"").trim();if(!answer)throw new Error(`${q.no}번 공식 정답을 입력하세요.`);
     const objective=hasStandardObjectiveKey(q),answerKey=objective?Number($(`aeAnswerKey${i}`)?.value||0):null;if(objective&&(!Number.isInteger(answerKey)||answerKey<1||answerKey>5))throw new Error(`${q.no}번 객관식 정답 번호를 확인하세요.`);
     if(objective)answer="①②③④⑤"[answerKey-1];
     const originalRetry=collectChoiceConfig("aeOriginal",i,q.originalRetry,`${q.no}번 원문 재도전`);if(objective){originalRetry.correctChoice=answerKey;originalRetry.answer=originalRetry.choices[answerKey-1];originalRetry.acceptableAnswers=[String(answerKey),originalRetry.answer,answer]}
     const similarProblem=collectChoiceConfig("aeSimilar",i,q.similarProblem,`${q.no}번 동형 문제`);
     return {no:q.no,answer,answerKey:objective?answerKey:null,acceptableAnswers:objective?[String(answerKey),answer]:(q.acceptableAnswers||[]),originalRetry,similarProblem,revisionNote:String($("answerRevisionNote")?.value||"").trim()};
   });
 }
 async function saveAnswerEditor(){
   if(!state.exam)return YP.toast("시험을 먼저 선택하세요.");if(!YP_API.demo&&!YP_API.isAuthenticated()){openSettings();return YP.toast("교사 PIN으로 연결한 뒤 정답을 저장하세요.",5000)};
   let questions;try{questions=collectAnswerEditorQuestions()}catch(e){setAnswerEditorStatus(e.message,"error");return YP.toast(e.message,6000)}
   const btn=$("saveAnswerEditorBtn");btn.disabled=true;btn.textContent="Google Sheets에 저장 중...";
   try{const examId=state.exam.examId,seq=state.examLoadSeq,data=await YP_API.saveQuestionAnswers(examId,questions,$("answerRevisionNote")?.value||"");if(seq!==state.examLoadSeq)return;state.exam=YP.mergeExamQuestions(YP.clone(YP.getExam(examId)),data.questions||[]);state.answerEditorDirty=false;resetBatchPreview();renderExamNotice();renderQuestions();renderAnswerEditor();updateScore();setAnswerEditorStatus(`${data.count||questions.length}개 문항의 정답·보기를 저장했습니다. 다른 컴퓨터와 학생 성적표에도 적용됩니다.`,"ok");YP.toast("정답과 오답 학습 보기를 저장했습니다.",5000)}catch(e){handleAuthFailure(e);setAnswerEditorStatus(e.message,"error");YP.toast(e.message,7000)}finally{btn.disabled=false;btn.textContent="정답·보기 저장"}
 }
 async function resetAnswerOverrides(){
   if(state.exam?.recordOnly)return YP.toast("보관된 기존 기록의 정답은 초기화할 수 없습니다.",5000);
   if(!state.exam)return;if(!YP_API.demo&&!YP_API.isAuthenticated()){openSettings();return YP.toast("교사 PIN으로 연결하세요.",5000)};if(!confirm(`${YP.roundLabel(state.exam)}의 홈페이지 정답 수정본을 모두 삭제하고 배포된 검수 원본으로 되돌릴까요?`))return;
   const btn=$("resetAnswerOverridesBtn");btn.disabled=true;
   try{const seq=state.examLoadSeq,data=await YP_API.clearQuestionAnswerOverrides(state.exam.examId,[]);if(seq!==state.examLoadSeq)return;state.exam=YP.mergeExamQuestions(YP.clone(YP.getExam(state.exam.examId)),data.questions||[]);resetBatchPreview();renderExamNotice();renderQuestions();renderAnswerEditor();updateScore();setAnswerEditorStatus(`수정본 ${data.deleted||0}개를 삭제하고 검수 원본으로 되돌렸습니다.`,"ok");YP.toast("시험 정답을 검수 원본으로 되돌렸습니다.",5000)}catch(e){handleAuthFailure(e);setAnswerEditorStatus(e.message,"error");YP.toast(e.message,7000)}finally{btn.disabled=false}
 }
 function setValue(i,v){window.YPGrading?.clear(state,i);state.inputs[i]=String(v);$(`qInput${i}`).value=String(v);updateQuestion(i);updateScore();$(`qInput${Math.min(i+1,state.exam.questions.length-1)}`)?.focus()}
 function updateQuestion(i){
   if(!state.subScores?.[state.exam.questions[i].no])window.YPGrading?.refresh(state,i);
   const q=state.exam.questions[i],p=YP.parseQuestionInput(state.inputs[i],q,state.partialModes[i]),card=$(`qCard${i}`),res=$(`qResult${i}`);
   card.className=`question-input-card ${q.inputMode||"achievement"} ${p.status}`;res.className=`score-result ${q.inputMode==="binary"?"binary-result ":q.inputMode==="objective-choice"?"objective-choice-result ":""}${p.status}`;
   if(q.inputMode==="objective-choice"&&p.valid&&p.status!=="ungraded")res.textContent=p.legacyMarker?`${p.legacyMarker} · ${p.status==="full"?`${p.score}/${q.maxPoints}`:"0점"}`:`${YP.choiceLabel(p.selectedChoice)} · ${p.status==="full"?`${p.score}/${q.maxPoints}`:"0점"}`;
   else res.textContent=p.valid?(p.status==="full"?`${p.score}/${q.maxPoints}`:p.status==="partial"?`${YP.formatNumber(p.score)}/${q.maxPoints}`:YP.statusLabel(p.status)):"입력 오류";res.title=p.message;
   card.querySelectorAll(".binary-btn").forEach(b=>b.classList.toggle("selected",String(b.dataset.v)===String(state.inputs[i]).trim()));
   card.querySelectorAll(".objective-choice-btn").forEach(b=>b.classList.toggle("selected",String(b.dataset.v)===String(state.inputs[i]).trim()));
 }
 function updateScore(){
   if(!state.exam)return;const r=YP.calculateResult(state.exam,state.inputs,state.partialModes);$("scoreValue").textContent=`${YP.formatNumber(r.score)} / ${state.exam.maxScore}`;$("scorePercent").textContent=`${r.percent.toFixed(1)}%`;$("scoreProgress").style.width=`${Math.min(100,r.percent)}%`;if($("scoreRing"))$("scoreRing").style.setProperty("--score-angle",`${Math.min(100,Math.max(0,r.percent))*3.6}deg`);["full","partial","wrong","ungraded"].forEach(k=>$(`${k}Count`).textContent=r.counts[k]||0);$("completionText").textContent=`${state.exam.questionCount-r.counts.ungraded} / ${state.exam.questionCount} 문항 입력${r.counts.invalid?` · 오류 ${r.counts.invalid}`:""}`;return r;
 }
 function applyPaste(){const vals=YP.parseDelimited($("pasteValues").value),n=state.exam.questionCount;if(YP.hasRecordVariants(state.exam)&&vals.length>n)return YP.toast(`현재 시험은 ${n}문항입니다. 초과 입력값을 자동으로 잘라 넣지 않았습니다.`,6000);for(let i=0;i<n;i++){window.YPGrading?.clear(state,i);state.partialModes[i]=false;if($("partial"+i))$("partial"+i).checked=false;state.inputs[i]=vals[i]??"";$(`qInput${i}`).value=state.inputs[i];updateQuestion(i)}updateScore();$("pasteMessage").textContent=vals.length===n?`${n}개 값을 적용했습니다.`:`${vals.length}개 값을 읽었습니다. ${vals.length<n?"뒤쪽은 미입력으로 유지":"초과 값은 적용하지 않음"}했습니다.`}
 function fillSample(){
   if(state.editToken||state.selectedStudentId||state.forceNewStudent){
     resetScoreEntryForStudentSwitch();switchLegacyExamToCurrent();
     state.selectedStudentId=null;state.forceNewStudent=false;$("classNo").value="";
     renderStudentSelector();renderSelectedStudentQuickPanel();
   }
   state.entrySeq++;
   state.exam.questions.forEach((q,i)=>{let v;if(q.inputMode==="objective-choice"){const key=Number(q.answerKey)||1;v=i%6===2?String(key%5+1):String(key)}else if(q.inputMode==="binary")v=i%6===2||i%9===5?"0":"1";else if(q.inputMode==="points")v=[4,3,2,4,1][i-20]??"3";else v=i%5===2?"0":i%4===1?(q.maxPoints>2?String(Math.max(2,Math.round(q.maxPoints*.6))):"P1"):"1";window.YPGrading?.clear(state,i);state.partialModes[i]=false;if($("partial"+i))$("partial"+i).checked=false;state.inputs[i]=v;$(`qInput${i}`).value=v;updateQuestion(i)});updateScore();$("studentName").value="김물리";$("school").value="영스고";$("grade").value="2";YP.toast("예시 입력을 채웠습니다.")}
 function clearAll(){if(!confirm("현재 입력을 모두 지울까요?"))return;resetScoreEntryForStudentSwitch();switchLegacyExamToCurrent()}
 function confirmCurrentProfileSchool(record){
   if(!state.editToken)return true;const st=studentById(record.studentId);if(!st||YP.normalizeSchool(st.school)===YP.normalizeSchool(record.school))return true;
   if(!confirm(`현재 학생 프로필의 학교는 ‘${YP.normalizeSchool(st.school)}’, 수정 중인 성적표의 학교는 ‘${YP.normalizeSchool(record.school)}’입니다.\n학교가 과거 값으로 되돌아가지 않도록 현재 학교로 이 성적표를 저장할까요?\n확인하면 이 성적표의 학교 표시도 현재 학교로 바뀝니다. 취소하면 저장하지 않습니다.`))return false;
   record.school=YP.normalizeSchool(st.school);record.studentKey=YP.studentKey(record.courseId,record.school,record.name);$("school").value=record.school==="미기입"?"":record.school;return true;
 }
 function makeRecord(extra={}){const school=YP.normalizeSchool($("school").value),name=$("studentName").value.trim();return {token:state.editToken||undefined,studentId:state.selectedStudentId||undefined,forceNewStudent:!!state.forceNewStudent,examId:state.exam.examId,courseId:state.exam.courseId,school,name,studentKey:YP.studentKey(state.exam.courseId,school,name),grade:$("grade").value,classNo:$("classNo").value.trim(),teacherMemo:$("teacherMemo").value.trim(),...(window.YPGrading?{subScores:YP.clone(state.subScores||{})}:{}),resultInputs:[...state.inputs],partialModes:[...state.partialModes],inputEncoding:state.inputEncoding||defaultInputEncoding(state.exam),...(YP.hasRecordVariants(state.exam)?{recordVariant:state.exam.recordVariant||"",recordVariantConflict:!!state.exam.recordVariantConflict}:{}),...extra}}
 function reportURL(token,fp,serverInstanceId=state.serverInstanceId){
   const u=new URL(YP.config.reportPage,location.href),params=new URLSearchParams();
   params.set("id",String(token||""));params.set("fp",String(fp||""));
   const api=String(YP_API.apiUrl||YP.config.apiUrl||"").trim();
   if(/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(api))params.set("api",api);
   if(serverInstanceId)params.set("sid",String(serverInstanceId));
   u.hash=params.toString();return u.toString();
 }
 function portalDirectURL(student,serverInstanceId=state.serverInstanceId){
   const u=new URL(YP.config.portalPage||"portal.html",location.href),params=new URLSearchParams();
   u.search="";u.hash="";
   params.set("id",String(student?.portalToken||""));params.set("fp",String(student?.portalFingerprint||""));
   const api=String(YP_API.apiUrl||YP.config.apiUrl||"").trim();
   if(/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(api))params.set("api",api);
   if(serverInstanceId)params.set("sid",String(serverInstanceId));
   u.hash=params.toString();return u.toString();
 }
 function portalURL(student,serverInstanceId=state.serverInstanceId){
   const direct=portalDirectURL(student,serverInstanceId);
   return window.YP_SHARE?YP_SHARE.shareURL(student,direct):direct;
 }
 function portalCopyPayload(student,serverInstanceId=state.serverInstanceId){
   const direct=portalDirectURL(student,serverInstanceId);
   return window.YP_SHARE?YP_SHARE.copyText(student,direct):`${student?.name||"학생"} 학생 학습페이지\n${direct}`;
 }
 function portalCopyLabel(){return window.YP_SHARE&&YP_SHARE.isConfigured()?"학생 이름이 표시되는 미리보기 주소":"미리보기 서버 미설정 · 학생 이름과 직접 링크"}
 function studentById(studentId){return state.students.find(s=>String(s.studentId)===String(studentId))||null}
 function profileLabel(s){return `${YP.normalizeSchool(s.school)} · ${s.name}${s.grade?` · ${s.grade}학년`:""}${s.classNo?` · ${s.classNo}`:""}`}
 function classById(classId){return state.classes.find(c=>String(c.classId)===String(classId))||null}
 function selectedClass(){return classById(state.selectedClassId)}
 function classStudents(){const c=selectedClass();return c?c.students||[]:state.unassignedStudents||[]}
 function mergeRosterStudents(roster){const map=new Map();(roster?.classes||[]).forEach(c=>(c.students||[]).forEach(st=>map.set(String(st.studentId),st)));(roster?.unassignedStudents||[]).forEach(st=>map.set(String(st.studentId),st));return [...map.values()].sort((a,b)=>[a.name,a.school,a.classNo].join("|").localeCompare([b.name,b.school,b.classNo].join("|"),"ko"))}
 // Search only the roster already returned by the authenticated API. Never merge by name.
 function normalizeRosterSearch(value){return String(value??"").normalize("NFKC").toLocaleLowerCase("ko-KR").replace(/\s+/g,"")}
 function rosterStudentMatches(student,query){
   const terms=String(query||"").trim().split(/\s+/u).filter(Boolean).map(normalizeRosterSearch);
   const text=normalizeRosterSearch([student.name,student.school,student.grade,student.classNo,String(student.studentId||"").slice(-6)].join(" "));
   return terms.every(term=>text.includes(term));
 }
 function rosterStudentDescription(st){return `${YP.normalizeSchool(st.school)}${st.grade?` · ${st.grade}학년`:""}${st.classNo?` · ${st.classNo}`:""} · 식별 ${String(st.studentId||"").slice(-6)}`}
 function rosterCandidateButtons(students,attribute,assigned=new Set(),selected=""){
   return students.map(st=>{const id=String(st.studentId),inClass=assigned.has(id);return `<button type="button" class="student-search-result ${id===String(selected)?"selected":""}" ${attribute}="${YP.escapeHTML(id)}" aria-pressed="${id===String(selected)}" ${inClass?"disabled":""}><span><b>${YP.escapeHTML(st.name)}</b><small>${YP.escapeHTML(rosterStudentDescription(st))}</small></span><span class="student-search-result-state">${inClass?"이미 등록됨":id===String(selected)?"선택됨":"선택"}</span></button>`}).join("");
 }
 function renderClassRoster(){
   const tabs=$("classTabs"),grid=$("classStudentGrid"),name=$("selectedClassName");if(!tabs||!grid||!name)return;
   const classes=state.classes||[],unassigned=state.unassignedStudents||[];
   if(state.selectedClassId&&state.selectedClassId!=="__unassigned__"&&!classes.some(c=>String(c.classId)===String(state.selectedClassId)))state.selectedClassId="";
   if(!state.selectedClassId)state.selectedClassId=classes[0]?.classId||"__unassigned__";
   window.YPLearningUI?.syncSelection(state);
   tabs.innerHTML=classes.map(c=>`<button type="button" class="class-tab ${String(c.classId)===String(state.selectedClassId)?"active":""}" data-class-id="${YP.escapeHTML(c.classId)}"><span>${YP.escapeHTML(c.className)}</span><b>${Number(c.memberCount??c.students?.length??0)}</b></button>`).join("")+`<button type="button" class="class-tab ${state.selectedClassId==="__unassigned__"?"active":""}" data-class-id="__unassigned__"><span>미분류</span><b>${unassigned.length}</b></button>`;
   tabs.querySelectorAll("[data-class-id]").forEach(b=>b.onclick=()=>{state.selectedClassId=b.dataset.classId;if($("classStudentSearch"))$("classStudentSearch").value="";if($("classStudentSearchScope"))$("classStudentSearchScope").value="class";renderClassRoster();renderSelectedStudentQuickPanel()});
   const c=selectedClass(),all=$("classStudentSearchScope")?.value==="all",source=all?state.students:classStudents(),query=$("classStudentSearch")?.value||"",students=source.filter(st=>rosterStudentMatches(st,query));name.textContent=c?c.className:"미분류 학생";
   $("renameClassBtn").disabled=!c;$("deleteClassBtn").disabled=!c;$("addStudentToClassBtn").disabled=!c;$("assignExistingStudentBtn").disabled=!c;
   if($("classStudentSearchCount"))$("classStudentSearchCount").textContent=`${all?"전체 학생":"현재 반"} ${source.length}명 중 ${students.length}명 표시`;
   grid.innerHTML=students.length?students.map(st=>{const latest=st.latestReport;return `<button type="button" class="class-student-card ${String(st.studentId)===String(state.selectedStudentId)?"selected":""}" data-roster-student-id="${YP.escapeHTML(st.studentId)}"><span class="student-avatar">${YP.escapeHTML(String(st.name||"?").slice(0,1))}</span><span class="student-card-main"><b>${YP.escapeHTML(st.name)}</b><small>${YP.escapeHTML(rosterStudentDescription(st))}</small></span><span class="student-card-stats"><b>${Number(st.reportCount||0)}회</b><small>${latest?`${YP.escapeHTML(latest.title||latest.examId)} ${YP.formatNumber(latest.percent)}%`:"성적 입력 대기"}</small></span></button>`}).join(""):`<div class="portal-empty"><b>${query.trim()?"검색 결과가 없습니다.":all?"등록된 학생이 없습니다.":c?"이 반에 등록된 학생이 없습니다.":"미분류 학생이 없습니다."}</b><p>${query.trim()?"이름의 일부 또는 학교명을 입력하거나 검색을 지워 주세요.":c?"‘학생 검색·추가’ 또는 ‘기존 학생 배정’을 사용하세요.":"반을 만들고 학생을 배정하면 빠르게 성적을 입력할 수 있습니다."}</p></div>`;
   grid.querySelectorAll("[data-roster-student-id]").forEach(b=>b.onclick=()=>selectRosterStudent(b.dataset.rosterStudentId));
 }

 function mergeSelectStudentOptions(){
   const options='<option value="">학생 선택</option>'+state.students.map(st=>`<option value="${YP.escapeHTML(st.studentId)}">${YP.escapeHTML(profileLabel(st))} · 식별 ${YP.escapeHTML(String(st.studentId).slice(-6))}</option>`).join("");
   const source=$("mergeSourceStudent"),target=$("mergeTargetStudent");
   const oldS=source.value,oldT=target.value;source.innerHTML=options;target.innerHTML=options;
   if(state.students.some(st=>st.studentId===oldS))source.value=oldS;
   if(state.students.some(st=>st.studentId===oldT))target.value=oldT;
 }
 function resetStudentMergePreview(){
   state.mergeRequestSeq++;state.mergePreview=null;$("mergePreviewContent").classList.add("hidden");$("mergePreviewContent").innerHTML="";$("mergeConfirmation").classList.add("hidden");
   $("mergeTargetConfirmName").value="";$("mergeUnderstood").checked=false;$("mergeConfirmBtn").disabled=true;$("mergeModalStatus").textContent="";
 }
 function openStudentMergeModal(){
   if(YP_API.demo){YP.toast("학생 병합은 실제 Apps Script 서버에 연결한 후 사용할 수 있습니다.",5500);return}
   if(!YP_API.isAuthenticated()){openSettings();return}
   $("studentMergeModal").classList.remove("hidden");mergeSelectStudentOptions();resetStudentMergePreview();
   if(state.selectedStudentId)$("mergeSourceStudent").value=state.selectedStudentId;
 }
 function closeStudentMergeModal(){$("studentMergeModal").classList.add("hidden");resetStudentMergePreview()}
 function validateMergeConfirmation(){
   const p=state.mergePreview;if(!p){$("mergeConfirmBtn").disabled=true;return}
   const selected=[...$("mergePreviewContent").querySelectorAll("select[data-merge-exam]")];
   const allSelected=selected.every(el=>!!el.value),nameOk=$("mergeTargetConfirmName").value.trim()===p.target.name;
   $("mergeConfirmBtn").disabled=!(allSelected&&nameOk&&$("mergeUnderstood").checked);
 }
 function renderStudentMergePreview(preview){
   const el=$("mergePreviewContent"),notice=(preview.warnings||[]).map(w=>`<div class="notice warn small">${YP.escapeHTML(w)}</div>`).join("");
   const conflictHtml=(preview.conflicts||[]).length?`<div class="merge-conflict-section"><h3>중복된 시험 ${(preview.conflicts||[]).length}건 — 남길 성적 선택 필수</h3><p class="small muted">각 시험마다 하나의 성적만 남깁니다. 선택하지 않은 기록은 병합 백업 시트에 보관됩니다.</p>${preview.conflicts.map(item=>`<div class="merge-conflict-row"><label for="mergeExam_${YP.escapeHTML(item.examId)}">${YP.escapeHTML(item.examTitle)}</label><select id="mergeExam_${YP.escapeHTML(item.examId)}" data-merge-exam="${YP.escapeHTML(item.examId)}"><option value="">남길 성적을 선택하세요</option>${item.choices.map(choice=>`<option value="${YP.escapeHTML(choice.token)}">${choice.owner==="target"?"유지할 학생":"흡수할 학생"} · ${YP.formatNumber(choice.score)}/${YP.formatNumber(choice.maxScore)}점 · ${YP.escapeHTML(String(choice.updatedAt||"").slice(0,16).replace("T"," "))}</option>`).join("")}</select></div>`).join("")}</div>`:`<div class="notice success small">동일 시험 중복이 없습니다. 모든 시험 결과를 유지할 학생에게 이동합니다.</div>`;
   el.innerHTML=`<div class="merge-summary-grid"><div><small>흡수할 학생</small><b>${YP.escapeHTML(preview.source.name)}</b><span>${Number(preview.sourceCount||0)}건 기록</span></div><div><small>유지할 학생</small><b>${YP.escapeHTML(preview.target.name)}</b><span>${Number(preview.targetCount||0)}건 기록 · 현재 학부모 링크 유지</span></div></div>${notice}${conflictHtml}<p class="small muted">새로 추가될 고유 시험 ${Number(preview.nonConflictingTransferCount||0)}건 · 흡수 학생이 속한 반 ${Number(preview.sourceClassCount||0)}개 확인 · 변경 전 서버 백업 생성</p>`;
   el.classList.remove("hidden");$("mergeConfirmation").classList.remove("hidden");
   el.querySelectorAll("select[data-merge-exam]").forEach(sel=>sel.onchange=validateMergeConfirmation);
   validateMergeConfirmation();
 }
 async function previewStudentMerge(){
   const source=$("mergeSourceStudent").value,target=$("mergeTargetStudent").value,status=$("mergeModalStatus"),btn=$("mergePreviewBtn");
   resetStudentMergePreview();
   if(!source||!target||source===target){status.textContent="서로 다른 학생 두 명을 선택하세요.";return}
   const seq=state.mergeRequestSeq;btn.disabled=true;status.textContent="현재 Google Sheets 기록을 확인하는 중...";
   try{const p=await YP_API.previewStudentMerge(source,target);if(seq!==state.mergeRequestSeq||source!==$("mergeSourceStudent").value||target!==$("mergeTargetStudent").value)return;state.mergePreview=p;renderStudentMergePreview(p);status.textContent="미리보기 완료 — 중복 시험을 확인하고 병합을 승인해 주세요."}
   catch(e){handleAuthFailure(e);status.textContent=e.message;YP.toast(e.message,7000)}finally{btn.disabled=false}
 }
 async function confirmStudentMerge(){
   const preview=state.mergePreview;if(!preview)return;
   validateMergeConfirmation();if($( "mergeConfirmBtn").disabled)return;
   const decisions=[...$("mergePreviewContent").querySelectorAll("select[data-merge-exam]")].map(sel=>({examId:sel.dataset.mergeExam,keepToken:sel.value}));
   const message=`${preview.source.name} 학생의 성적과 반 편성을 ${preview.target.name} 학생에게 합칩니다.\n흡수 학생의 기존 학부모·개별 시험 링크는 더 이상 열리지 않습니다.\n계속하시겠습니까?`;
   if(!confirm(message))return;
   const btn=$("mergeConfirmBtn"),status=$("mergeModalStatus");btn.disabled=true;$("mergeCloseBtn").disabled=true;$("mergeSourceStudent").disabled=true;$("mergeTargetStudent").disabled=true;$("mergePreviewBtn").disabled=true;status.textContent="백업 생성 및 학생 데이터 병합 중... 창을 닫지 마세요.";
   try{
     const result=await YP_API.mergeStudentProfiles({sourceStudentId:preview.source.studentId,targetStudentId:preview.target.studentId,previewRevision:preview.revision,confirmTargetName:$("mergeTargetConfirmName").value.trim(),confirmed:$("mergeUnderstood").checked,resolutions:decisions});
     closeStudentMergeModal();resetScoreEntryForStudentSwitch();switchLegacyExamToCurrent();state.selectedStudentId=result.targetStudentId;state.forceNewStudent=false;window.YPLearningUI?.closeTeacher();
     await refreshReports();const preserved=studentById(result.targetStudentId);if(preserved)applyStudentProfile(preserved.studentId,{keepExam:true});
     if(preserved)await YP.copyText(portalCopyPayload(preserved));
     YP.toast(`병합 완료: 시험 ${result.transferredReports}건 합침 · 중복 ${result.removedDuplicateReports}건 백업 · 유지된 학부모 링크 복사`,7500);
   }catch(e){handleAuthFailure(e);status.textContent=e.message;YP.toast(e.message,8500)}finally{$("mergeCloseBtn").disabled=false;$("mergeSourceStudent").disabled=false;$("mergeTargetStudent").disabled=false;$("mergePreviewBtn").disabled=false;validateMergeConfirmation()}
 }
 function selectedStudentReports(){return state.selectedStudentId?state.reports.filter(r=>String(r.studentId||"")===String(state.selectedStudentId)).sort((a,b)=>String(b.updatedAt||"").localeCompare(String(a.updatedAt||""))):[]}
 function renderSelectedStudentQuickPanel(){
   window.YPLearningUI?.syncSelection(state);
   const panel=$("selectedStudentQuickPanel"),reportPanel=$("selectedStudentReportsPanel");if(!panel||!reportPanel)return;const st=studentById(state.selectedStudentId);
   if(!st){panel.classList.add("hidden");reportPanel.classList.add("hidden");return}
   panel.classList.remove("hidden");$("selectedStudentQuickName").textContent=st.name;$("selectedStudentQuickMeta").textContent=`${YP.normalizeSchool(st.school)}${st.grade?` · ${st.grade}학년`:""}${st.classNo?` · ${st.classNo}`:""} · 기존 결과 ${selectedStudentReports().length}건`;
   const c=selectedClass(),remove=$("removeStudentFromClassBtn");const isMember=!!c&&(c.students||[]).some(s=>String(s.studentId)===String(st.studentId));remove.classList.toggle("hidden",!isMember);remove.disabled=!isMember;
   renderSelectedStudentReports();
 }
 function renderSelectedStudentReports(){
   const body=$("selectedStudentReportsBody");if(!body)return;const rows=selectedStudentReports();body.innerHTML=rows.length?rows.map(r=>{const ex=YP.getExamForRecord(r);return `<tr><td>${YP.escapeHTML(ex?YP.roundLabel(ex):r.examId)}</td><td><b>${YP.formatNumber(r.score)} / ${YP.formatNumber(r.maxScore)}</b><div class="small muted">${YP.formatNumber(r.percent)}%</div></td><td>${YP.escapeHTML(String(r.updatedAt||"").replace("T"," ").slice(0,16))}</td><td><div class="report-list-actions"><button class="btn btn-light" data-selected-report-action="edit" data-token="${YP.escapeHTML(r.token)}">수정</button><button class="btn btn-danger" data-selected-report-action="delete" data-token="${YP.escapeHTML(r.token)}">삭제</button></div></td></tr>`}).join(""):`<tr><td colspan="4" class="muted">아직 저장된 시험 결과가 없습니다.</td></tr>`;body.querySelectorAll("[data-selected-report-action]").forEach(b=>b.onclick=()=>handleReportAction(b.dataset.selectedReportAction,b.dataset.token,"",state.reports,state.selectedStudentId));
 }
 function resetScoreEntryForStudentSwitch(){
   state.entrySeq++;state.editToken=null;state.editRecord=null;
   $("teacherMemo").value="";$("pasteValues").value="";$("pasteMessage").textContent="";
   window.YPGrading?.reset(state);
   if(!state.exam)return;
   state.inputs=Array(state.exam.questionCount||0).fill("");state.partialModes=Array(state.exam.questionCount||0).fill(false);
   state.inputEncoding=defaultInputEncoding(state.exam);state.exam.questions.forEach((q,i)=>{const input=$(`qInput${i}`),partial=$(`partial${i}`);if(input)input.value="";if(partial)partial.checked=false;updateQuestion(i)});updateScore();$("cancelEditBtn").classList.add("hidden")}
 function selectRosterStudent(studentId){const st=studentById(studentId);if(!st)return;const changing=String(state.selectedStudentId||"")!==String(studentId),unsaved=changing&&!state.editToken&&(state.inputs.some(v=>String(v??"").trim()!=="")||state.invalidParts?.size||$("teacherMemo").value.trim());if(unsaved&&!confirm("현재 저장하지 않은 문항 입력값이 있습니다. 학생을 바꾸고 입력값을 초기화할까요?"))return;if(changing||state.editToken)resetScoreEntryForStudentSwitch();switchLegacyExamToCurrent();applyStudentProfile(studentId,{keepExam:true});renderClassRoster();renderSelectedStudentQuickPanel();$("studentForm")?.scrollIntoView({behavior:"smooth",block:"start"});YP.toast(`${st.name} 학생을 선택했습니다. 시험을 고르고 바로 성적을 입력하세요.`,4500)}
 async function addClass(){if(!YP_API.demo&&!YP_API.isAuthenticated()){openSettings();return}const name=prompt("추가할 반 이름을 입력하세요.\n예: 물리1 월 7시반");if(!String(name||"").trim())return;try{const d=await YP_API.saveClass({className:String(name).trim(),sortOrder:(state.classes?.length||0)+1});state.selectedClassId=d.classInfo?.classId||"";await refreshReports();YP.toast("반을 추가했습니다.",3500)}catch(e){handleAuthFailure(e);YP.toast(e.message,5000)}}
 async function renameClass(){const c=selectedClass();if(!c)return;const name=prompt("새 반 이름을 입력하세요.",c.className);if(!String(name||"").trim()||String(name).trim()===c.className)return;try{await YP_API.saveClass({classId:c.classId,className:String(name).trim(),sortOrder:c.sortOrder});await refreshReports();YP.toast("반 이름을 수정했습니다.",3500)}catch(e){handleAuthFailure(e);YP.toast(e.message,5000)}}
 async function deleteClass(){const c=selectedClass();if(!c)return;if(!confirm(`‘${c.className}’ 반을 삭제할까요?\n학생과 시험 결과는 삭제되지 않고 미분류로 남습니다.`))return;try{await YP_API.deleteClass(c.classId);state.selectedClassId="__unassigned__";await refreshReports();YP.toast("반만 삭제했습니다. 학생·성적·학부모 링크는 유지됩니다.",5000)}catch(e){handleAuthFailure(e);YP.toast(e.message,5000)}}
 function renderRosterStudentSuggestions(){
   const root=$("rosterStudentMatches"),query=$("rosterStudentName").value.trim(),c=classById(state.rosterTargetClassId);if(!root)return;
   if(!query){root.innerHTML='<p class="small muted">이름을 입력하면 전체 학생 중 일치하는 학생을 찾습니다. 기존 학생을 선택하면 성적과 링크를 그대로 사용합니다.</p>';return}
   const candidates=state.students.filter(st=>rosterStudentMatches(st,query)),assigned=new Set((c?.students||[]).map(st=>String(st.studentId)));
   root.innerHTML=`<p class="small muted">기존 학생 ${candidates.length}명${candidates.length>60?" · 처음 60명 표시, 이름을 더 입력해 주세요.":""}</p>`+(candidates.length?rosterCandidateButtons(candidates.slice(0,60),"data-roster-existing-id",assigned):'<p class="small muted">일치하는 학생이 없습니다. 아래 정보를 입력해 새 학생으로 추가할 수 있습니다.</p>');
   root.querySelectorAll("[data-roster-existing-id]").forEach(b=>b.onclick=()=>{if(b.disabled||state.rosterBusy)return;const target=state.rosterTargetClassId;closeRosterStudentModal();openAssignStudentModal(b.dataset.rosterExistingId,target)});
 }
 function openRosterStudentModal(){const c=selectedClass();if(!c)return YP.toast("먼저 반을 추가하거나 선택하세요.",4000);state.rosterTargetClassId=String(c.classId);$("rosterStudentName").value="";$("rosterStudentSchool").value="";$("rosterStudentGrade").value="";$("rosterStudentClassNo").value="";$("rosterStudentModalStatus").textContent=`${c.className}: 기존 학생은 검색 결과에서 선택하고, 처음 등록하는 학생만 아래에서 새로 만드세요.`;renderRosterStudentSuggestions();$("studentRosterModal").classList.remove("hidden");setTimeout(()=>$("rosterStudentName").focus(),60)}
 function closeRosterStudentModal(force=false){if(state.rosterBusy&&!force)return;$("studentRosterModal").classList.add("hidden")}
 async function saveRosterStudent(){
   if(state.rosterBusy)return;const c=classById(state.rosterTargetClassId),name=$("rosterStudentName").value.trim();if(!c)return;
   if(!name){$("rosterStudentModalStatus").textContent="학생 이름을 입력하세요.";return}
   const same=state.students.filter(st=>normalizeRosterSearch(st.name)===normalizeRosterSearch(name));
   if(same.length&&!confirm(`‘${name}’ 이름의 기존 학생이 ${same.length}명 있습니다.\n같은 학생이면 취소 후 검색 결과에서 선택하세요.\n동명이인인 별도 학생으로 새로 등록하시겠습니까?`))return;
   const btn=$("saveRosterStudentBtn");state.rosterBusy=true;btn.disabled=true;$("closeRosterStudentModalBtn").disabled=true;
   try{const d=await YP_API.saveStudentProfile({classId:c.classId,name,school:$("rosterStudentSchool").value,grade:$("rosterStudentGrade").value,classNo:$("rosterStudentClassNo").value,forceNewStudent:true});closeRosterStudentModal(true);state.selectedClassId=c.classId;await refreshReports();if(d.student?.studentId)selectRosterStudent(d.student.studentId);YP.toast(`${name} 학생을 ${c.className}에 새로 추가했습니다.`,4500)}catch(e){handleAuthFailure(e);$("rosterStudentModalStatus").textContent=e.message}finally{state.rosterBusy=false;btn.disabled=false;$("closeRosterStudentModalBtn").disabled=false}
 }
 function renderAssignStudentResults(){
   const c=classById(state.assignTargetClassId),root=$("assignStudentResults");if(!c||!root)return;
   const assigned=new Set((c.students||[]).map(st=>String(st.studentId))),query=$("assignStudentSearch").value,found=state.students.filter(st=>rosterStudentMatches(st,query));
   $("assignStudentTarget").textContent=`추가할 반: ${c.className}`;$("assignStudentResultCount").textContent=`검색 결과 ${found.length}명${found.length>60?" · 처음 60명 표시, 이름을 더 입력해 주세요.":""}`;
   root.innerHTML=found.length?rosterCandidateButtons(found.slice(0,60),"data-assign-student-id",assigned,state.assignStudentId):'<p class="portal-empty">일치하는 학생이 없습니다.</p>';
   const selected=studentById(state.assignStudentId),valid=selected&&!assigned.has(String(selected.studentId));
   $("assignStudentSelected").textContent=valid?`선택: ${selected.name} · ${rosterStudentDescription(selected)}`:"검색 결과에서 추가할 학생을 직접 선택해 주세요.";
   $("assignStudentSelect").innerHTML=valid?`<option value="${YP.escapeHTML(selected.studentId)}">${YP.escapeHTML(profileLabel(selected))}</option>`:'<option value=""></option>';
   $("assignStudentConfirmBtn").disabled=state.assignBusy||!valid;
   root.querySelectorAll("[data-assign-student-id]").forEach(b=>b.onclick=()=>{if(b.disabled||state.assignBusy)return;state.assignStudentId=b.dataset.assignStudentId;renderAssignStudentResults();$("assignStudentConfirmBtn").focus()});
 }
 function openAssignStudentModal(preselectedId="",targetClassId=""){
   const c=classById(targetClassId)||selectedClass();if(!c)return YP.toast("먼저 반을 선택하세요.");if(state.assignBusy)return;
   // onclick supplies an Event, not a student ID; only explicit string IDs are accepted.
   const id=typeof preselectedId==="string"?preselectedId:"",st=studentById(id);
   state.assignTargetClassId=String(c.classId);state.assignStudentId=st&&!(c.students||[]).some(x=>String(x.studentId)===id)?id:"";
   $("assignStudentSearch").value=st?.name||"";$("assignStudentModalStatus").textContent="";renderAssignStudentResults();$("assignStudentModal").classList.remove("hidden");setTimeout(()=>$("assignStudentSearch").focus(),60);
 }
 function closeAssignStudentModal(force=false){if(state.assignBusy&&force!==true)return;$("assignStudentModal").classList.add("hidden");state.assignStudentId=""}
 async function assignExistingStudent(){
   if(state.assignBusy)return;const c=classById(state.assignTargetClassId),st=studentById(state.assignStudentId);if(!c||!st)return;
   if((c.students||[]).some(x=>String(x.studentId)===String(st.studentId))){$("assignStudentModalStatus").textContent="이미 이 반에 등록된 학생입니다.";state.assignStudentId="";renderAssignStudentResults();return}
   const btn=$("assignStudentConfirmBtn");state.assignBusy=true;btn.disabled=true;$("closeAssignStudentModalBtn").disabled=true;$("assignStudentSearch").disabled=true;
   try{await YP_API.addStudentToClass(c.classId,st.studentId);closeAssignStudentModal(true);state.selectedClassId=c.classId;await refreshReports();selectRosterStudent(st.studentId);YP.toast(`${st.name} 학생을 ${c.className}에 추가했습니다. 기존 성적과 링크는 유지됩니다.`,5000)}catch(e){handleAuthFailure(e);$("assignStudentModalStatus").textContent=e.message}finally{state.assignBusy=false;$("closeAssignStudentModalBtn").disabled=false;$("assignStudentSearch").disabled=false;renderAssignStudentResults()}
 }
 function openStudentSchoolModal(studentId){
   if(YP_API.demo){YP.toast("학교명 수정은 교사 서버에 연결한 후 사용할 수 있습니다.",5000);return}
   if(!YP_API.isAuthenticated()){openSettings();return}
   if(state.schoolEditBusy)return;const st=studentById(typeof studentId==="string"?studentId:state.selectedStudentId);if(!st)return;
   state.schoolEditStudentId=String(st.studentId);$("studentSchoolTarget").textContent=`${st.name} · ${rosterStudentDescription(st)}`;$("studentSchoolValue").value=YP.normalizeSchool(st.school)==="미기입"?"":st.school||"";$("studentSchoolStatus").textContent="";$("studentSchoolModal").classList.remove("hidden");setTimeout(()=>$("studentSchoolValue").focus(),60);
 }
 function closeStudentSchoolModal(force=false){if(state.schoolEditBusy&&force!==true)return;$("studentSchoolModal").classList.add("hidden");state.schoolEditStudentId=""}
 async function saveStudentSchool(){
   if(state.schoolEditBusy)return;if(YP_API.demo)return YP.toast("학교명 수정은 교사 서버에 연결한 후 사용할 수 있습니다.",5000);
   if(!YP_API.isAuthenticated()){openSettings();return}const st=studentById(state.schoolEditStudentId);if(!st)return;
   const id=String(st.studentId),school=YP.normalizeSchool($("studentSchoolValue").value);
   if(school===YP.normalizeSchool(st.school)){closeStudentSchoolModal();return}
   if(!confirm(`${st.name} 학생의 학교를 ‘${YP.normalizeSchool(st.school)}’에서 ‘${school}’로 변경할까요?\n학생 프로필과 이후 입력에 반영하며, 기존 성적표·점수·학생 링크는 변경하지 않습니다.`))return;
   state.schoolEditBusy=true;$("saveStudentSchoolBtn").disabled=true;$("closeStudentSchoolBtn").disabled=true;$("studentSchoolValue").disabled=true;
   try{
     // Explicit permanent ID plus a single changed field: never resolve an identity by the new school/name.
     const d=await YP_API.saveStudentProfile({studentId:id,school});
     if(!d.student||String(d.student.studentId)!==id||d.student.portalToken!==st.portalToken||d.student.portalFingerprint!==st.portalFingerprint)throw new Error("서버의 학생 ID/링크 응답이 일치하지 않습니다. 재저장하지 말고 학생 목록을 새로고침해 확인하세요.");
     const update=s=>String(s.studentId)===id?{...s,...d.student}:s;
     state.students=state.students.map(update);state.classes=state.classes.map(c=>({...c,students:(c.students||[]).map(update)}));state.unassignedStudents=state.unassignedStudents.map(update);
     // Only the current entry form is updated. Historical Reports are not rewritten.
     if(String(state.selectedStudentId)===id)$("school").value=school==="미기입"?"":school;
     renderStudentSelector();renderClassRoster();renderSelectedStudentQuickPanel();renderStudentPortals();closeStudentSchoolModal(true);YP.toast(`${st.name} 학생의 학교명을 변경했습니다. 기존 성적과 링크는 유지됩니다.`,5000);
   }catch(e){handleAuthFailure(e);$("studentSchoolStatus").textContent=e.message}finally{state.schoolEditBusy=false;$("saveStudentSchoolBtn").disabled=false;$("closeStudentSchoolBtn").disabled=false;$("studentSchoolValue").disabled=false}
 }
 async function removeSelectedStudentFromClass(){const c=selectedClass(),st=studentById(state.selectedStudentId);if(!c||!st)return;if(!confirm(`${st.name} 학생을 ‘${c.className}’ 반 명단에서 제외할까요?\n학생 프로필과 성적은 삭제되지 않습니다.`))return;try{await YP_API.removeStudentFromClass(c.classId,st.studentId);await refreshReports();YP.toast("반 명단에서만 제외했습니다.",4000)}catch(e){handleAuthFailure(e);YP.toast(e.message,5000)}}
 function renderStudentSelector(){
   const select=$("studentProfileSelect");if(!select)return;
   const current=String(state.selectedStudentId||"");
   select.innerHTML=`<option value="">자동 연결 또는 새 학생</option>`+state.students.map(s=>`<option value="${YP.escapeHTML(s.studentId)}">${YP.escapeHTML(profileLabel(s))} · ${Number(s.reportCount||0)}회</option>`).join("");
   if(current&&state.students.some(s=>String(s.studentId)===current))select.value=current;else if(current){state.selectedStudentId=null;select.value=""}
   const hint=$("studentProfileHint");if(hint){const p=studentById(state.selectedStudentId);hint.textContent=p?`기존 학생 통합 링크에 연결됩니다. 현재 ${Number(p.reportCount||0)}개 시험 결과가 누적되어 있습니다.`:state.forceNewStudent?"동명이인 신규 학생으로 새 통합 링크를 발급합니다.":"학교·이름·학년·반번호를 기준으로 기존 학생을 자동 연결합니다."}
 }
 function applyStudentProfile(studentId,{keepExam=true}={}){
   const p=studentById(studentId),changing=String(state.selectedStudentId||"")!==String(p?.studentId||"");
   if(changing){
     // 아직 학생을 지정하지 않고 먼저 입력한 점수는 최초 연결 때만 유지한다.
     if(state.selectedStudentId||state.editToken||state.forceNewStudent||Object.keys(state.subScores||{}).length||$("teacherMemo").value.trim()){resetScoreEntryForStudentSwitch();switchLegacyExamToCurrent()}
     else state.entrySeq++;
   }
   state.selectedStudentId=p?.studentId||null;state.forceNewStudent=false;
   if(p){$("studentName").value=p.name||"";$("school").value=YP.normalizeSchool(p.school)==="미기입"?"":p.school||"";$("grade").value=p.grade||"";$("classNo").value=p.classNo||""}
   renderStudentSelector();renderSelectedStudentQuickPanel();if(!keepExam)$("studentForm")?.scrollIntoView({behavior:"smooth",block:"start"});
 }
 function startNewStudent(){resetScoreEntryForStudentSwitch();switchLegacyExamToCurrent();state.selectedStudentId=null;state.forceNewStudent=true;$("studentProfileSelect").value="";$("studentName").value="";$("school").value="";$("grade").value="";$("classNo").value="";$("teacherMemo").value="";$("cancelEditBtn").classList.add("hidden");renderStudentSelector();renderSelectedStudentQuickPanel();$("studentName").focus();YP.toast("동명이인 신규 학생 모드입니다. 저장하면 새 통합 링크가 발급됩니다.",5000)}
 function showLinkModal(data,url){const portal=data.studentPortal||studentById(data.record?.studentId)||null,directUrl=portal?portalDirectURL(portal,state.serverInstanceId):url,back=document.createElement("div");back.className="modal-backdrop";back.innerHTML=`<div class="modal"><div class="modal-success">✓</div><h2>저장·학생 통합 페이지 업데이트 완료</h2><p><b>${YP.escapeHTML(data.record.name)}</b> · ${YP.escapeHTML(YP.roundLabel(YP.getExamForRecord(data.record)))} · ${YP.formatNumber(data.record.score)} / ${data.record.maxScore}점</p><div class="field"><label>학부모 전달용 학생 영구 링크</label><input id="generatedLink" readonly value="${YP.escapeHTML(url)}"></div><div class="notice success"><b>이 링크는 학생 한 명에게 한 번만 발급됩니다.</b><br>이후 주간 복습·총괄평가를 저장하면 같은 페이지에 자동으로 추가되며, 학부모는 누적 결과·시험별 분석·오답 학습을 탭으로 계속 확인할 수 있습니다.</div><div class="small muted">${portal?`이번 시험까지 같은 링크에 누적됨 · 학생 ID ${YP.escapeHTML(String(portal.studentId||"").slice(-10))}`:"학생 통합 링크 생성 완료"}</div><div class="modal-actions"><button class="btn btn-light" id="closeGenerated">닫기</button><a class="btn btn-primary" target="_blank" rel="noopener" href="${YP.escapeHTML(directUrl)}">학생 통합 페이지 열기</a></div></div>`;document.body.appendChild(back);back.querySelector("#closeGenerated").onclick=()=>back.remove()}

 async function saveCurrent(){
   if(state.invalidParts?.size)return YP.toast("소문항 점수를 모두 입력하거나 ‘합계만 유지’를 선택하세요.");
   if(state.exam?.recordVariantConflict)return YP.toast(state.exam.recordVariantError,7000);
   if(state.exam?.recordOnly&&!state.editToken){switchLegacyExamToCurrent();return YP.toast("새 성적은 현재 8문항 시험에서 입력해 주세요.",5500)}
   if(!state.editToken&&state.exam?.examId&&YP.catalog.exams.some(e=>e.replacesExamId===state.exam.examId&&e.status==="ready")){switchLegacyExamToCurrent();return YP.toast("새 성적은 개정 시험에서 입력해 주세요. 개정판으로 전환했습니다.",5500)}
   const result=updateScore();if(!state.exam||!$("studentName").value.trim())return YP.toast("학생 이름을 입력하세요.");if(!result.valid)return YP.toast("입력 오류 문항을 먼저 수정하세요.");if(result.counts.ungraded&&!confirm(`${result.counts.ungraded}개 문항이 미입력입니다. 미채점 상태로 저장할까요?`))return;if(!YP_API.demo&&!YP_API.isAuthenticated()){openSettings();return YP.toast("교사 PIN으로 이 컴퓨터를 먼저 연결하세요.",5000)}
   const record=makeRecord();if(!confirmCurrentProfileSchool(record))return;
   const seq=state.entrySeq,studentId=state.selectedStudentId,token=state.editToken;
   const sameEntry=()=>seq===state.entrySeq&&state.exam?.examId===record.examId&&
     $("studentName").value.trim()===record.name&&YP.normalizeSchool($("school").value)===record.school&&
     $("grade").value===record.grade&&$("classNo").value.trim()===record.classNo;
   const btn=$("saveReportBtn");btn.disabled=true;btn.textContent="저장·학생 통합 페이지 업데이트 중...";
   try{
     const data=await YP_API.saveReport(record);
     if(!YP_API.demo&&!YP_API.isAuthenticated())return;
     if(!sameEntry()||state.selectedStudentId!==studentId||state.editToken!==token){
       YP.toast("이전에 요청한 성적을 저장했습니다. 현재 입력은 유지했습니다. 저장한 학생의 링크는 서버 기록에서 복사하세요.",6000);
       await refreshReports();return;
     }
     state.rosterSeq++;
     window.YPLearningUI?.closeTeacher();state.editToken=data.record.token;state.editRecord=data.record;state.selectedStudentId=data.studentPortal?.studentId||data.record.studentId||state.selectedStudentId;state.forceNewStudent=false;state.serverInstanceId=String(data.serverInstanceId||state.serverInstanceId||"");
     const portal=data.studentPortal||studentById(state.selectedStudentId),url=portal?portalURL(portal,state.serverInstanceId):reportURL(data.record.token,data.record.fingerprint,state.serverInstanceId);$("cancelEditBtn").classList.remove("hidden");
     await YP.copyText(portal?portalCopyPayload(portal,state.serverInstanceId):url);
     if(sameEntry()&&state.editToken===data.record.token)showLinkModal(data,url);
     await refreshReports();
   }catch(e){handleAuthFailure(e);YP.toast(e.message,6000)}finally{btn.disabled=false;btn.textContent="저장·성적 분석·학생 링크 복사"}
 }

 async function refreshReports(){
   const seq=++state.rosterSeq;
   const tbody=$("reportsBody"),studentsBody=$("studentPortalsBody");
   if(!YP_API.demo&&!YP_API.isAuthenticated()){
     window.YPLearningUI?.closeTeacher();state.reports=[];state.students=[];state.classes=[];state.unassignedStudents=[];tbody.innerHTML=`<tr><td colspan="6" class="muted">교사 PIN으로 연결하면 다른 컴퓨터에서 저장한 학생 기록도 자동으로 표시됩니다.</td></tr>`;if(studentsBody)studentsBody.innerHTML=`<tr><td colspan="7" class="muted">교사 PIN 인증 후 학생별 영구 링크를 관리할 수 있습니다.</td></tr>`;renderStudentSelector();renderClassRoster();renderSelectedStudentQuickPanel();return;
   }
   try{
     const reportData=await YP_API.listReports({});if(seq!==state.rosterSeq)return;let rosterData;
     try{rosterData=await YP_API.listClasses()}catch(rosterError){if(String(rosterError?.code||"")==="UNSUPPORTED_ACTION"){const studentData=await YP_API.listStudents({});rosterData={classes:[],unassignedStudents:studentData.students||[],serverInstanceId:studentData.serverInstanceId}}else throw rosterError}
     if(seq!==state.rosterSeq||(!YP_API.demo&&!YP_API.isAuthenticated()))return;
     state.reports=reportData.reports||[];state.classes=rosterData.classes||[];state.unassignedStudents=rosterData.unassignedStudents||[];state.students=mergeRosterStudents(rosterData);state.serverInstanceId=String(rosterData.serverInstanceId||reportData.serverInstanceId||state.serverInstanceId||"");renderStudentSelector();renderClassRoster();renderSelectedStudentQuickPanel();
     const studentMap=new Map(state.students.map(x=>[String(x.studentId),x]));
     tbody.innerHTML=state.reports.length?state.reports.map(r=>{const ex=YP.getExamForRecord(r),school=YP.normalizeSchool(r.school),student=studentMap.get(String(r.studentId||"")),portal=student?portalURL(student):"";return `<tr><td>${YP.escapeHTML(ex?YP.roundLabel(ex):r.examId)}</td><td>${YP.escapeHTML(school)}</td><td>${YP.escapeHTML(r.name)}</td><td>${YP.formatNumber(r.score)} / ${r.maxScore}</td><td>${YP.escapeHTML(String(r.updatedAt||"").replace("T"," ").slice(0,16))}</td><td><div class="report-list-actions"><button class="btn btn-light" data-action="edit" data-token="${r.token}">수정</button>${student?`<button class="btn btn-primary" data-action="copy-portal" data-student-id="${student.studentId}">누적 링크 복사</button><a class="btn btn-light" target="_blank" rel="noopener" href="${student?portalDirectURL(student):portal}">누적 페이지</a>`:`<span class="small muted">통합 링크 연결 중</span>`}<a class="btn btn-light" target="_blank" href="${reportURL(r.token,r.fingerprint)}">개별 성적표</a><button class="btn btn-danger" data-action="delete" data-token="${r.token}">삭제</button></div></td></tr>`}).join(""):`<tr><td colspan="6" class="muted">저장된 기록이 없습니다.</td></tr>`;
     tbody.querySelectorAll("button[data-action]").forEach(b=>b.onclick=()=>handleReportAction(b.dataset.action,b.dataset.token,b.dataset.fp,state.reports,b.dataset.studentId));
     renderStudentPortals();
   }catch(e){if(seq!==state.rosterSeq)return;handleAuthFailure(e);state.reports=[];state.students=[];state.classes=[];state.unassignedStudents=[];tbody.innerHTML=`<tr><td colspan="6">${YP.escapeHTML(e.message)}</td></tr>`;if(studentsBody)studentsBody.innerHTML=`<tr><td colspan="7">${YP.escapeHTML(e.message)}</td></tr>`;renderStudentSelector();renderClassRoster();renderSelectedStudentQuickPanel()}
 }
 function renderStudentPortals(){
   const body=$("studentPortalsBody");if(!body)return;
   body.innerHTML=state.students.length?state.students.map(s=>{const latest=s.latestReport,link=portalURL(s);return `<tr><td>${YP.escapeHTML(YP.normalizeSchool(s.school))}</td><td><b>${YP.escapeHTML(s.name)}</b><div class="small muted">${s.grade?`${YP.escapeHTML(s.grade)}학년`:""}${s.classNo?` · ${YP.escapeHTML(s.classNo)}`:""}</div></td><td>${Number(s.reportCount||0)}회</td><td>${Number.isFinite(Number(s.averagePercent))?`${YP.formatNumber(s.averagePercent)}%`:"—"}</td><td>${latest?`${YP.escapeHTML(latest.title||latest.examId)}<br><b>${YP.formatNumber(latest.percent)}%</b>`:"—"}</td><td>${YP.escapeHTML(String(s.updatedAt||"").replace("T"," ").slice(0,16))}</td><td><div class="report-list-actions"><button class="btn btn-light" data-student-action="school" data-student-id="${YP.escapeHTML(s.studentId)}">학교명 수정</button><button class="btn btn-light" data-student-action="select" data-student-id="${s.studentId}">성적 입력</button><button class="btn btn-primary" data-student-action="copy" data-student-id="${s.studentId}">${window.YP_SHARE&&YP_SHARE.isConfigured()?"이름 미리보기 링크":"이름+직접 링크"}</button><button class="btn btn-light" data-student-action="copy-direct" data-student-id="${s.studentId}">직접 링크 복사</button><a class="btn btn-light" target="_blank" rel="noopener" href="${portalDirectURL(s)}">열기</a></div></td></tr>`}).join(""):`<tr><td colspan="7" class="muted">학생 통합 프로필이 없습니다. 기존 기록은 서버 새로고침 시 자동으로 연결됩니다.</td></tr>`;
   body.querySelectorAll("button[data-student-action]").forEach(b=>b.onclick=()=>handleStudentPortalAction(b.dataset.studentAction,b.dataset.studentId));
 }
 async function handleStudentPortalAction(action,studentId){const student=studentById(studentId);if(!student)return YP.toast("학생 통합 프로필을 찾지 못했습니다.",5000);if(action==="school"){openStudentSchoolModal(studentId);return}if(action==="copy"){await YP.copyText(portalCopyPayload(student));return YP.toast(`${student.name} 학생의 ${portalCopyLabel()}를 복사했습니다.`,5000)}if(action==="select"){if(state.editToken)resetScoreEntryForStudentSwitch();switchLegacyExamToCurrent();applyStudentProfile(studentId,{keepExam:false});return YP.toast(`${student.name} 학생을 선택했습니다. 다음 시험 결과도 같은 링크에 누적됩니다.`,5000)}}

 function editableInputsForRecord(record,exam){
   const scoring=record.scoring||[],values=record.resultInputs?.length?[...record.resultInputs]:YP.hasRecordVariants(exam)?scoring.map(s=>s.status==="full"?"1":s.status==="wrong"?"0":s.status==="partial"?(Number(s.score)===1?"P1":String(s.score)):""):[];
   if(!YP.usesObjectiveChoiceNumbers(exam))return values;
   exam.questions.forEach((q,i)=>{if(q.inputMode!=="objective-choice")return;const raw=String(values[i]??"").trim(),score=scoring[i];if(record.inputEncoding==="legacy-binary"||(q.inputMode==="objective-choice"&&["0","1"].includes(raw)&&score&&["full","wrong"].includes(score.status)))values[i]=score.status==="full"?"O":"X"});
   return values;
 }
 async function handleReportAction(action,token,fp,reports,studentId){
   if(action==="copy-portal"){const student=studentById(studentId);if(!student)return YP.toast("학생 통합 링크를 찾지 못했습니다.");await YP.copyText(portalCopyPayload(student));return YP.toast(portalCopyLabel()+"를 복사했습니다.")}
   if(action==="copy"){await YP.copyText(reportURL(token,fp));return YP.toast("개별 시험 성적표 링크를 복사했습니다.")}
   if(action==="delete"){if(!confirm("이 시험 기록을 삭제할까요? 학생 통합 링크는 유지됩니다."))return;try{await YP_API.deleteReport(token);await refreshReports();YP.toast("시험 기록을 삭제했습니다.")}catch(e){YP.toast(e.message,5000)}return}
   if(action==="edit"){
     const r=reports.find(x=>x.token===token);if(!r)return;const recordExam=YP.getExamForRecord(r);if(!recordExam)return YP.toast("시험 정의를 찾을 수 없습니다.",5000);if(recordExam.recordVariantConflict)return YP.toast(recordExam.recordVariantError,7000);$("courseSelect").value=r.courseId||recordExam.courseId;renderExamOptions({selectExamId:recordExam.sourceExamId||r.examId,load:false});await loadExam({record:r});
     if(state.editRecord!==r||state.editToken!==r.token)return;
     $("studentForm")?.scrollIntoView({behavior:"smooth",block:"start"});YP.toast("수정 모드: 저장해도 학생 영구 링크와 개별 시험 링크가 유지됩니다.")
   }
 }

 function cancelEdit(){state.entrySeq++;state.editToken=null;state.editRecord=null;state.inputEncoding=defaultInputEncoding(state.exam);$("cancelEditBtn").classList.add("hidden");switchLegacyExamToCurrent();YP.toast("시험 기록 수정 모드를 종료했습니다. 선택한 학생 통합 프로필은 유지됩니다.")}
 function downloadTemplate(){
   if(!state.exam)return YP.toast("시험을 먼저 선택하세요.");
   if(state.exam.recordOnly)return YP.toast("기존 기록 수정을 취소하면 현재 8문항용 CSV 양식을 받을 수 있습니다.",6000);
   const headers=["과정","시험","학교","이름","학년","반번호",...state.exam.questions.map(q=>"Q"+q.no)],example=[YP.getCourse(state.exam.courseId).courseName,state.exam.shortTitle||state.exam.round+"회","","홍길동","2","",...state.exam.questions.map(q=>q.inputMode==="points"?q.maxPoints:q.inputMode==="objective-choice"?(Number(q.answerKey)||1):"1")],csv="\ufeff"+[headers,example].map(r=>r.map(YP.csvEscape).join(",")).join("\n");
   YP.downloadBlob(new Blob([csv],{type:"text/csv;charset=utf-8"}),`${state.exam.examId}_입력템플릿.csv`);
 }
 function batchIdentityKey(record){return [YP.recordVariantKey(record),YP.normalizeIdentity(YP.normalizeSchool(record.school)),YP.normalizeIdentity(record.name),YP.normalizeIdentity(record.classNo||"")].join("|")}
 function findExistingBatchRecord(record){
   const base=state.reports.filter(r=>!YP.getRecordVariantInfo(r)?.conflict&&YP.recordVariantKey(r)===YP.recordVariantKey(record)&&YP.normalizeIdentity(YP.normalizeSchool(r.school))===YP.normalizeIdentity(YP.normalizeSchool(record.school))&&YP.normalizeIdentity(r.name)===YP.normalizeIdentity(record.name));
   if(base.length===1)return base[0];const cls=YP.normalizeIdentity(record.classNo||"");if(cls){const matches=base.filter(r=>YP.normalizeIdentity(r.classNo||"")===cls);if(matches.length===1)return matches[0]}return null;
 }
 function findStudentForRecord(record){
   const base=state.students.filter(s=>YP.normalizeIdentity(YP.normalizeSchool(s.school))===YP.normalizeIdentity(YP.normalizeSchool(record.school))&&YP.normalizeIdentity(s.name)===YP.normalizeIdentity(record.name));if(base.length===1)return {student:base[0],ambiguous:false};const cls=YP.normalizeIdentity(record.classNo||"");if(cls){const matches=base.filter(s=>YP.normalizeIdentity(s.classNo||"")===cls);if(matches.length===1)return {student:matches[0],ambiguous:false}}return {student:null,ambiguous:base.length>1};
 }

 function renderBatchPreview(meta,rows){
   state.batchMeta=meta;state.batchRows=rows;
   const validRows=rows.filter(x=>x.saveable),missingSchool=rows.filter(x=>YP.normalizeSchool(x.record.school)==="미기입").length,updates=validRows.filter(x=>x.existing).length,errors=rows.length-validRows.length;
   const summary=$("batchImportSummary");summary.classList.remove("hidden");
   summary.innerHTML=`
    <div class="batch-summary-card"><span>첨부 파일·시트</span><b>${YP.escapeHTML(meta.fileName||"-")}<br>${YP.escapeHTML(meta.sheetName||"CSV")}${meta.encoding?` · ${YP.escapeHTML(meta.encoding)}`:""}</b></div>
    <div class="batch-summary-card ok"><span>읽은 학생</span><b>${rows.length}명</b></div>
    <div class="batch-summary-card ${missingSchool?"warn":""}"><span>학교 미기입</span><b>${missingSchool}명 → 미기입</b></div>
    <div class="batch-summary-card"><span>입력 해석</span><b>${YP.escapeHTML(meta.inputModeLabel||"학생 선택번호·부분점수")}</b></div>
    <div class="batch-summary-card ${errors?"warn":"ok"}"><span>저장 예상</span><b>신규 ${Math.max(0,validRows.length-updates)} · 수정 ${updates}${errors?` · 오류 ${errors}`:""}</b></div>`;
   const preview=$("csvPreview");preview.classList.remove("hidden");
   preview.innerHTML=`<table><thead><tr><th>원본 행</th><th>학교</th><th>학생</th><th>재계산 점수</th><th>원본 총점</th><th>처리 상태</th></tr></thead><tbody>${rows.map(x=>{
     const source=x.sourceTotal===null||x.sourceTotal===undefined||x.sourceTotal===""?"—":YP.formatNumber(x.sourceTotal),match=x.sourceTotal===null||x.sourceTotal===undefined||x.sourceTotal===""||!Number.isFinite(Number(x.sourceTotal))||Math.abs(Number(x.sourceTotal)-Number(x.calc.score))<1e-9;
     const status=!x.saveable?`<span class="batch-status error">${YP.escapeHTML(x.errorMessage||"오류")}</span>`:x.existing?`<span class="batch-status update">기존 기록 수정</span>`:`<span class="batch-status ready">신규 저장</span>`;
     return `<tr><td>${x.rowNo}</td><td>${YP.escapeHTML(YP.normalizeSchool(x.record.school))}</td><td class="batch-preview-name">${YP.escapeHTML(x.record.name||"(이름 없음)")}</td><td>${YP.formatNumber(x.calc.score)} / ${state.exam.maxScore}</td><td class="${match?"batch-score-match":"batch-score-mismatch"}">${source}${match?"":" · 불일치"}</td><td>${status}</td></tr>`
   }).join("")}</tbody></table>`;
   const button=$("saveBatchBtn");button.classList.toggle("hidden",!validRows.length);button.textContent=`검증된 학생 ${validRows.length}명 일괄 저장`;
 }
 function batchRecordFromImportedStudent(imported,s){
   return {examId:state.exam.examId,courseId:state.exam.courseId,school:YP.normalizeSchool(s.school),name:s.name,grade:s.grade||"",classNo:s.classNo||"",resultInputs:s.inputs,partialModes:s.partialModes||Array(state.exam.questionCount).fill(false),inputEncoding:imported.inputMode==="legacy-binary"?"legacy-binary":defaultInputEncoding(state.exam),importMode:"upsert",importSource:{fileName:imported.fileName,sheetName:imported.sheetName||"CSV",sourceRow:s.sourceRow,format:imported.format,inputMode:imported.inputMode,encoding:imported.encoding||"",delimiter:imported.delimiter||""}};
 }
 async function rejectArchivedBatchShape(file,importer){
   for(const variant of state.exam?.inputProfile?.recordVariants||[]){
     const archive=YP.getExam(variant.archiveExamId);if(!archive)continue;let parsed=null;
     try{parsed=await importer.importAssessment(file,archive)}catch(e){}
     if(parsed?.students?.length)throw new Error(`이 파일은 기존 ${variant.questionCount}문항 개념정리 형식입니다. 현재 8문항 시험의 입력 양식을 사용해 주세요.`);
   }
 }
 async function previewCsv(file){
   if(typeof YP_CSV==="undefined")throw new Error("CSV 가져오기 모듈을 불러오지 못했습니다. Pages 배포 파일을 확인하세요.");
   await rejectArchivedBatchShape(file,YP_CSV);const imported=await YP_CSV.importAssessment(file,state.exam);
   const parsed=imported.students.map(s=>{const record=batchRecordFromImportedStudent(imported,s),calc=YP.calculateResult(state.exam,record.resultInputs,record.partialModes),errors=[...(s.errors||[])];if(!record.name)errors.push("이름 없음");if(!calc.valid)errors.push("점수 입력 오류");const existing=findExistingBatchRecord(record),profileMatch=findStudentForRecord(record);if(profileMatch.ambiguous)errors.push("동명이인 학생 선택 필요");if(profileMatch.student)record.studentId=profileMatch.student.studentId;else if(existing?.studentId)record.studentId=existing.studentId;return {rowNo:s.sourceRow,record,calc,sourceTotal:s.sourceTotal,errors,saveable:!!record.name&&calc.valid&&!errors.length,existing,errorMessage:errors.join(" · ")}});
   const modeLabel=batchInputModeLabel(state.exam,imported.inputMode);
   renderBatchPreview({...imported,inputModeLabel:modeLabel},parsed);
 }
 async function previewExcel(file){
   if(typeof YP_XLSX==="undefined")throw new Error("Excel 가져오기 모듈을 불러오지 못했습니다. Pages 배포 파일을 확인하세요.");
   await rejectArchivedBatchShape(file,YP_XLSX);const imported=await YP_XLSX.importAssessment(file,state.exam);
   const parsed=imported.students.map(s=>{
     const record=batchRecordFromImportedStudent(imported,s);
     const calc=YP.calculateResult(state.exam,record.resultInputs,record.partialModes),errors=[...(s.errors||[])];if(!record.name)errors.push("이름 없음");if(!calc.valid)errors.push("점수 입력 오류");
     const existing=findExistingBatchRecord(record),profileMatch=findStudentForRecord(record);if(profileMatch.ambiguous)errors.push("동명이인 학생 선택 필요");if(profileMatch.student)record.studentId=profileMatch.student.studentId;else if(existing?.studentId)record.studentId=existing.studentId;return {rowNo:s.sourceRow,record,calc,sourceTotal:s.sourceTotal,errors,saveable:!!record.name&&calc.valid&&!errors.length,existing,errorMessage:errors.join(" · ")};
   });
   const modeLabel=batchInputModeLabel(state.exam,imported.inputMode);
   renderBatchPreview({...imported,inputModeLabel:modeLabel},parsed);
   if(imported.answerKeyMismatchQuestions?.length)YP.toast(`Excel 정답표와 검수 정답표가 다른 문항: ${imported.answerKeyMismatchQuestions.join(", ")}번. 사이트 검수 정답으로 재채점했습니다.`,7000);
 }
 async function handleBatchFile(file){
   if(!file)return;
   if(state.exam?.recordOnly)return YP.toast("기존 기록 수정을 취소한 뒤 현재 8문항 시험에서 파일을 선택하세요.",6000);
   const newer=YP.catalog.exams.find(e=>e.replacesExamId===state.exam?.examId&&e.status==="ready");
   if(newer){state.editToken=null;renderExamOptions({selectExamId:newer.examId,load:false});await loadExam();return YP.toast("일괄 입력용 개정 시험으로 전환했습니다. 개정 시험의 결과 파일을 다시 선택해 주세요.",6500)}
   resetBatchPreview(false);const summary=$("batchImportSummary");summary.classList.remove("hidden");summary.innerHTML='<div class="batch-summary-card"><span>파일 분석</span><b>학생 행과 문항 열을 확인하는 중...</b></div>';
   try{if(/\.xlsx$/i.test(file.name))await previewExcel(file);else if(/\.csv$/i.test(file.name))await previewCsv(file);else throw new Error(".xlsx 또는 .csv 파일만 첨부할 수 있습니다.")}
   catch(err){state.batchRows=[];summary.classList.remove("hidden");summary.innerHTML=`<div class="batch-summary-card warn"><span>가져오기 실패</span><b>${YP.escapeHTML(err.message)}</b></div>`;$("csvPreview").classList.add("hidden");$("saveBatchBtn").classList.add("hidden");YP.toast(err.message,7000)}
 }
 async function saveBatch(){
   if(state.exam?.recordOnly)return YP.toast("보관된 개념정리에는 신규 성적을 일괄 입력할 수 없습니다.",6000);
   if(state.exam?.examId&&YP.catalog.exams.some(e=>e.replacesExamId===state.exam.examId&&e.status==="ready"))return YP.toast("구형 시험으로 일괄 입력할 수 없습니다. 개정 시험을 선택하세요. 기존 기록은 개별 수정으로만 변경할 수 있습니다.",6000);
   const rows=state.batchRows.filter(x=>x.saveable),records=rows.map(x=>x.record);if(!records.length)return YP.toast("저장 가능한 학생 기록이 없습니다.");
   if(!YP_API.demo&&!YP_API.isAuthenticated()){openSettings();return YP.toast("교사 PIN으로 이 컴퓨터를 먼저 연결하세요.",5000)}
   const button=$("saveBatchBtn");button.disabled=true;button.textContent=`${records.length}명 Google Sheets 저장 중...`;
   try{
     const data=await YP_API.saveBatch(records);state.serverInstanceId=String(data.serverInstanceId||state.serverInstanceId||"");const savedCount=Number(data.savedCount??data.saved?.length??0),created=Number(data.createdCount??savedCount),updated=Number(data.updatedCount??0),failed=Array.isArray(data.failed)?data.failed.length:0;
     YP.toast(`${savedCount}명 저장 완료 · 신규 ${created} · 수정 ${updated}${failed?` · 실패 ${failed}`:""}`,7000);await refreshReports();
     const summary=$("batchImportSummary");summary.insertAdjacentHTML("beforeend",`<div class="batch-summary-card ok"><span>Google Sheets 반영</span><b>${savedCount}명 완료${failed?` · 실패 ${failed}`:""}</b></div>`);
   }catch(e){handleAuthFailure(e);YP.toast(e.message,7000)}finally{button.disabled=false;button.textContent=`검증된 학생 ${records.length}명 일괄 저장`}
 }
 function openSettings(){setAuthModalState();$("teacherPinInput").value="";$("settingsModal").classList.remove("hidden");if(!YP_API.demo&&!YP_API.isAuthenticated())setTimeout(()=>$("teacherPinInput").focus(),80)}
 function closeSettings(){$("settingsModal").classList.add("hidden")}
 async function teacherLogin(){const pin=$("teacherPinInput").value.trim();if(!pin)return $("settingsStatus").textContent="교사 PIN을 입력하세요.";const btn=$("teacherLoginBtn");btn.disabled=true;btn.textContent="연결 중...";try{const d=await YP_API.login(pin);$("settingsStatus").textContent="교사 연결이 완료되었습니다. 시험 설정을 자동 동기화합니다.";setAuthModalState();await autoSyncCatalog(false);await loadExam({preserveInputs:true,resetBatch:false});await refreshReports();YP.toast("이 컴퓨터에서 바로 학생 성적을 입력할 수 있습니다.",5000)}catch(e){$("settingsStatus").textContent=e.message}finally{btn.disabled=false;btn.textContent="이 컴퓨터를 교사용으로 연결"}}
 async function ping(){try{const d=YP_API.isAuthenticated()?await YP_API.sessionStatus():await YP_API.bootstrap();$("settingsStatus").textContent=YP_API.isAuthenticated()?`교사 연결 정상 · 만료 ${formatExpiry(d.expiresAt)}`:`Apps Script 서버 연결 정상 · 교사 인증 필요`;setAuthModalState($("settingsStatus").textContent)}catch(e){handleAuthFailure(e);$("settingsStatus").textContent=e.message}}
 async function syncCatalog(){try{const d=await autoSyncCatalog(true);await loadExam({preserveInputs:true,resetBatch:false});$("settingsStatus").textContent=`동기화 완료: 과정 ${d.courses}, 시험 ${d.exams}, 문항 ${d.questions}`}catch(e){handleAuthFailure(e);$("settingsStatus").textContent=e.message}}
 async function createNewDeviceLink(){try{const d=await YP_API.createDeviceSetupToken(),u=new URL(location.href);u.search="";u.hash=`teacher-setup=${encodeURIComponent(d.setupToken)}`;await YP.copyText(u.toString());$("settingsStatus").textContent=`새 컴퓨터 연결 링크를 복사했습니다. ${formatExpiry(d.expiresAt)}까지 한 번만 사용할 수 있습니다.`;YP.toast("새 컴퓨터 연결 링크를 복사했습니다.",5000)}catch(e){handleAuthFailure(e);$("settingsStatus").textContent=e.message}}
 function logoutTeacher(){
   window.YPLearningUI?.closeTeacher(true);
   resetScoreEntryForStudentSwitch();state.selectedStudentId=null;state.forceNewStudent=false;state.examLoadSeq++;
   for(const id of ["studentName","school","grade","classNo"])$(id).value="";
   YP_API.clearSession();localStorage.removeItem(YP.config.catalogSyncStorage);updateConnectionUI();setAuthModalState("이 컴퓨터의 교사 연결을 해제했습니다.");refreshReports()}
 const autoRefreshState={lastAt:0,promise:null};
 async function refreshWhenActive(reason){
   if(YP_API.demo||!YP_API.isAuthenticated()||document.hidden)return null;
   const now=Date.now();
   if(autoRefreshState.promise)return autoRefreshState.promise;
   if(now-autoRefreshState.lastAt<1500)return null;
   autoRefreshState.lastAt=now;
   autoRefreshState.promise=(async()=>{
     try{if(!state.answerEditorDirty)await loadExam({preserveInputs:true,resetBatch:false,quiet:true});await refreshReports()}
     catch(e){handleAuthFailure(e)}
     finally{autoRefreshState.promise=null}
   })();
   return autoRefreshState.promise;
 }
 function bind(){
   window.YPLearningUI?.bindTeacher({state,studentById,selectedClass,classStudents,portalLink:student=>portalURL(student,state.serverInstanceId),openSettings});
   $("courseSelect").onchange=renderExamOptions;$("examSelect").onchange=()=>loadExam();$("studentProfileSelect").onchange=e=>{const id=e.target.value;if(id){if(state.editToken)resetScoreEntryForStudentSwitch();switchLegacyExamToCurrent();applyStudentProfile(id)}else{resetScoreEntryForStudentSwitch();switchLegacyExamToCurrent();state.selectedStudentId=null;state.forceNewStudent=false;renderStudentSelector();renderSelectedStudentQuickPanel()}};$("newStudentBtn").onclick=startNewStudent;$("applyPasteBtn").onclick=applyPaste;$("sampleBtn").onclick=fillSample;$("clearBtn").onclick=clearAll;$("saveReportBtn").onclick=saveCurrent;$("cancelEditBtn").onclick=cancelEdit;$("refreshReportsBtn").onclick=refreshReports;$("refreshStudentPortalsBtn").onclick=refreshReports;$("downloadCsvTemplateBtn").onclick=downloadTemplate;
   $("mergeStudentsOpenBtn").onclick=openStudentMergeModal;$("mergeCloseBtn").onclick=closeStudentMergeModal;$("mergePreviewBtn").onclick=previewStudentMerge;$("mergeConfirmBtn").onclick=confirmStudentMerge;$("mergeSourceStudent").onchange=resetStudentMergePreview;$("mergeTargetStudent").onchange=resetStudentMergePreview;$("mergeUnderstood").onchange=validateMergeConfirmation;$("mergeTargetConfirmName").oninput=validateMergeConfirmation;$("studentMergeModal").addEventListener("click",e=>{if(e.target===$("studentMergeModal"))closeStudentMergeModal()});
   $("classStudentSearch").addEventListener("input",renderClassRoster);
   $("classStudentSearchScope").addEventListener("change",renderClassRoster);
   $("clearClassStudentSearchBtn").onclick=()=>{$("classStudentSearch").value="";renderClassRoster();$("classStudentSearch").focus()};
   $("rosterStudentName").addEventListener("input",renderRosterStudentSuggestions);
   $("assignStudentSearch").addEventListener("input",()=>{state.assignStudentId="";renderAssignStudentResults()});
   $("editStudentSchoolBtn").onclick=()=>openStudentSchoolModal(state.selectedStudentId);
   $("saveStudentSchoolBtn").onclick=saveStudentSchool;$("closeStudentSchoolBtn").onclick=()=>closeStudentSchoolModal();
   $("studentSchoolModal").addEventListener("click",e=>{if(e.target===$("studentSchoolModal"))closeStudentSchoolModal()});
   $("studentSchoolValue").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();saveStudentSchool()}});
   document.addEventListener("keydown",e=>{if(e.key==="Escape"){closeStudentSchoolModal();closeAssignStudentModal();closeRosterStudentModal()}});
   $("addClassBtn").onclick=addClass;$("renameClassBtn").onclick=renameClass;$("deleteClassBtn").onclick=deleteClass;$("refreshRosterBtn").onclick=refreshReports;$("addStudentToClassBtn").onclick=openRosterStudentModal;$("assignExistingStudentBtn").onclick=openAssignStudentModal;$("selectedStudentPortalCopyBtn").textContent=window.YP_SHARE&&YP_SHARE.isConfigured()?"이름 미리보기 링크 복사":"이름+직접 링크 복사";$("selectedStudentPortalCopyBtn").onclick=async()=>{const st=studentById(state.selectedStudentId);if(!st)return;await YP.copyText(portalCopyPayload(st));YP.toast(portalCopyLabel()+"를 복사했습니다.",4000)};$("selectedStudentPortalDirectCopyBtn").onclick=async()=>{const st=studentById(state.selectedStudentId);if(!st)return;await YP.copyText(portalDirectURL(st));YP.toast("Google 공유 단계를 거치지 않는 직접 링크를 복사했습니다.",4000)};$("toggleSelectedStudentReportsBtn").onclick=()=>{$("selectedStudentReportsPanel").classList.toggle("hidden")};$("removeStudentFromClassBtn").onclick=removeSelectedStudentFromClass;$("closeRosterStudentModalBtn").onclick=()=>closeRosterStudentModal();$("saveRosterStudentBtn").onclick=saveRosterStudent;$("closeAssignStudentModalBtn").onclick=()=>closeAssignStudentModal();$("assignStudentConfirmBtn").onclick=assignExistingStudent;$("studentRosterModal").addEventListener("click",e=>{if(e.target===$("studentRosterModal"))closeRosterStudentModal()});$("assignStudentModal").addEventListener("click",e=>{if(e.target===$("assignStudentModal"))closeAssignStudentModal()});
   $("csvFile").onchange=e=>handleBatchFile(e.target.files?.[0]);$("saveBatchBtn").onclick=saveBatch;$("reloadAnswerEditorBtn").onclick=()=>loadExam({preserveInputs:true,resetBatch:false});$("saveAnswerEditorBtn").onclick=saveAnswerEditor;$("resetAnswerOverridesBtn").onclick=resetAnswerOverrides;$("answerRevisionNote").addEventListener("input",markAnswerEditorDirty);
   const drop=$("batchDropZone");if(drop){["dragenter","dragover"].forEach(type=>drop.addEventListener(type,e=>{e.preventDefault();drop.classList.add("dragover")}));["dragleave","drop"].forEach(type=>drop.addEventListener(type,e=>{e.preventDefault();drop.classList.remove("dragover")}));drop.addEventListener("drop",e=>handleBatchFile(e.dataTransfer?.files?.[0]))}
   $("settingsBtn").onclick=openSettings;$("closeSettingsBtn").onclick=closeSettings;$("teacherLoginBtn").onclick=teacherLogin;$("teacherPinInput").addEventListener("keydown",e=>{if(e.key==="Enter")teacherLogin()});$("pingBtn").onclick=ping;$("syncCatalogBtn").onclick=syncCatalog;$("newDeviceLinkBtn").onclick=createNewDeviceLink;$("logoutBtn").onclick=logoutTeacher;$("settingsModal").addEventListener("click",e=>{if(e.target===$("settingsModal"))closeSettings()});window.addEventListener("focus",()=>refreshWhenActive("focus"));window.addEventListener("pageshow",()=>refreshWhenActive("pageshow"));window.addEventListener("online",()=>refreshWhenActive("online"));document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshWhenActive("visibility")});window.addEventListener("beforeunload",e=>{if(state.answerEditorDirty||window.YPLearningUI?.hasDraft()){e.preventDefault();e.returnValue=""}});
 }
 async function init(){showDemo();initCourses();bind();await initializeServerConnection()}
 document.addEventListener("DOMContentLoaded",init);
})();
