import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read=file=>fs.readFileSync(new URL("../site/assets/"+file,import.meta.url),"utf8");
const catalog=JSON.parse(read("data/catalog.json"));
const env=vm.createContext({YP_CATALOG:catalog,YP_CONFIG:{},console,confirm:()=>true});
env.window=env;
for(const file of ["core.js","learning-grading.js","learning.js","data/learning-tags.js","learning-concepts.js","learning-sheets.js","learning-ui.js"]){
 vm.runInContext(read(file),env,{filename:file});
}
const {YP,YPGrading:G,YPLearning:L,YPLearningUI:UI,YPSheets:S}=env;
const exam=YP.getExam("physics2-advanced-r08"),q=exam.questions[6];
const student={name:"가상 학생",studentId:"s",portalToken:"fake",portalFingerprint:"fixture"};
function report(token="doc",createdAt="2026-12-01",answers=["1","1","1","1","1","1","17"]){
 return {examId:exam.examId,token,createdAt,studentId:"s",...YP.calculateResult(exam,answers)};
}
const row=()=>({...report(),subScores:{7:[5,5,5,2]}});
const attempt=(day,kind,correct=true)=>({at:day,reportToken:"doc",questionNo:7,kind,correct,attemptId:day+kind});
const calendar=(attempts,day="2026-12-31")=>L.calendar(L.prepare(student,{reports:[row()],attempts}),day)[0];

test("심화 8회 7번 5·5·5·2 입력은 17점으로 전달하고 실제 1점과 만점 입력을 구별한다",()=>{
 assert.equal(row().score,97);
 assert.equal(G.encode(q,[5,5,5,2]),"17");
 assert.equal(G.encode(q,[1,0,0,0]),"P1");
 assert.equal(G.encode({...q,inputMode:"points"},[1,0,0,0]),"1");
 assert.equal(YP.parseQuestionInput(G.encode(q,[1,0,0,0]),q).score,1);
 assert.equal(YP.parseQuestionInput("1",q).score,20);
 for(const a of [[1],[1,null,1,1],[6,4,4,3],[-1,0,0,0],[0.0000001,0,0,0]])assert.throws(()=>G.encode(q,a));
 assert.match(G.receipt(exam,row()),/7번 · 17 \/ 20점/);
 assert.equal(G.receipt(exam,report()),"");
 assert.equal(G.receipt(exam,{...row(),subScores:{7:[5,5,5,5]}}),"");
});
test("활성 소문항 입력 253문항을 만점, 실제 1점, 0점으로 각 대문항까지 왕복한다",()=>{
 let usable=0;
 for(const ex of YP.readyExams())for(const q of ex.questions){
  if(!G.eligible(q))continue;
  usable++;
  const max=q.rubric.map(r=>r.points);
  for(const a of [max,max.map(()=>0),max.map((v,i)=>i?0:Math.min(1,v))]){
   assert.equal(YP.parseQuestionInput(G.encode(q,a),q).score,a.reduce((s,n)=>s+n,0),ex.examId+" "+q.no);
  }
 }
 assert.equal(usable,253);
});
test("전체 만점 버튼은 직접 입력한 문항을 유지하고 수동 감점·오류·초기화를 지원한다",()=>{
 const nodes=new Map(),get=id=>{
  if(!nodes.has(id))nodes.set(id,{value:"",dataset:{},setAttribute(){},querySelectorAll(){return []},querySelector(sel){return get(id+sel)}});
  return nodes.get(id);
 };
 env.document={getElementById:get};YP.toast=()=>{};
 const state={exam,inputs:["P1","","","","","",""],partialModes:[]};
 G.reset(state);G.bind(state,()=>{},()=>{});
 get("ypAllFull").onclick();assert.equal(state.inputs[0],"P1");assert.equal(state.inputs[6],"20");
 const box=get("ypParts6"),last=box.querySelector('[data-part="3"]');
 for(const i of [0,1,2,3])get("ypMark6_"+i).value="5";
 last.onclick();assert.equal(state.inputs[6],"15");
 for(const i of [0,1,2])get("ypMark6_"+i).value="5";
 const input=get("ypMark6_3");input.value="";input.oninput();assert.ok(state.invalidParts.has(6));
 input.value="2";input.oninput();assert.equal(state.inputs[6],"17");assert.equal(state.invalidParts.size,0);
 G.clear(state,6);assert.equal(state.subScores[7],undefined);assert.equal(state.inputs[6],"17");
 G.reset(state);assert.equal(Object.keys(state.subScores).length,0);
});
test("한국 시간의 월 경계와 0·3·7·14·30일 누적 복습을 계산하고 조기 제출을 무시한다",()=>{
 assert.equal(L.day("2026-11-30T14:59:59Z"),"2026-11-30");
 assert.equal(L.day("2026-11-30T15:00:00Z"),"2026-12-01");
 const attempts=[];
 for(const [i,date] of ["01","04","08","15","31"].entries()){
  const d="2026-12-"+date,entry=calendar(attempts,d),kind=i%2?"similar":"original";
  assert.equal(entry.level,i);assert.equal(entry.state,"due");assert.equal(entry.due,d);assert.equal(entry.kind,kind);
  attempts.push(attempt(d,kind),attempt(d,i%2?"original":"similar"));
  assert.equal(calendar(attempts,d).level,i+1);
 }
 assert.equal(calendar(attempts).state,"complete");
});
test("오답은 이전 단계로 돌리고 다음 날부터 재시도하며 첫 동형 정답률은 바뀌지 않는다",()=>{
 const attempts=[attempt("2026-12-01","original"),attempt("2026-12-04","similar",false),attempt("2026-12-04","similar")];
 const e=calendar(attempts,"2026-12-04");assert.equal(e.due,"2026-12-05");assert.equal(e.state,"later");assert.ok(e.again);assert.equal(e.level,0);
 const p=L.track([row()],attempts);assert.equal(p.rate,100);assert.equal(p.similarRate,0);assert.equal(p.tried,1);
 assert.equal(calendar(attempts.concat(attempt("2026-12-06","original"))).due,"2026-12-09");
});
test("월간 비교는 채점 기록과 해당 월까지의 제출만 사용하고 소규모 반 평균을 숨긴다",()=>{
 const r=row(),prior=report("old","2026-11-30T14:00:00Z",Array(7).fill("0"));
 const d=L.prepare(student,{reports:[r,prior,report("blank","2026-12-01",Array(7).fill(""))],
  attempts:[attempt("2027-01-01","original")],classStats:{doc:{count:2,averagePercent:82}}});
 let m=L.monthData(d,"2026-12");assert.equal(m.now.length,1);assert.equal(m.avg,97);assert.equal(m.change,97);assert.equal(m.progress.rate,0);assert.equal(m.peer,null);
 assert.match(L.draft(m),/평균 97%/);assert.equal(L.draft(L.monthData(d,"2026-10")),"");
 d.classStats.doc.count=3;m=L.monthData(d,"2026-12");assert.equal(m.peer,82);assert.equal(m.peerSelf,97);
 assert.equal(L.filter(d,"physics1-basic").reports.length,0);
});
test("서로 다른 학생과 판본의 기록은 거르고 검토가 필요한 문항은 일정에서 보류한다",()=>{
 const d=L.prepare(student,{reports:[row(),{...report("x"),studentId:"other"},{...report("z"),resolvedExamId:"bad"},
  {...report("invalid"),scoring:[]},row()],overrides:[{ExamId:exam.examId,QuestionNo:7,ReviewStatus:"needs-review"}]});
 assert.equal(d.skipped,4);assert.equal(d.reports.length,1);assert.equal(L.calendar(d)[0].state,"hold");
 assert.equal(YP.getExam(exam.examId).questions[6].reviewStatus,q.reviewStatus);
});
test("전체 374문항에 원문과 동형 일정이 각각 존재하며 실제 학습지에 연결된다",()=>{
 let count=0;
 for(const e of catalog.exams.filter(e=>e.questions?.length)){
  const r={examId:e.examId,token:"x",createdAt:"2026-12-01",...YP.calculateResult(e,e.questions.map(()=>"0"))};
  const d=L.prepare(student,{reports:[r]});assert.equal(d.reports.length,1,e.examId);
  for(const k of ["original","similar"]){
   const items=L.calendar(d,"2026-12-04");
   assert.equal(items.length,e.questions.length);
   for(const item of items){
    assert.equal(item.state,"due",e.examId);assert.equal(item.kind,k);
    const [result]=S.select(d,{entries:[item]});assert.equal(result.questionNo,item.questionNo);
    assert.equal(result.kind,k);count++;
   }
   d.attempts=items.map(i=>({...attempt("2026-12-01","original"),questionNo:i.questionNo,reportToken:"x"}));
  }
 }
 assert.equal(count,748);
});


// Exercise real UI transitions with synthetic records and scoped doubles for browser-only elements.
function uiFixture(){
 const nodes=new Map(),tabs=["concepts","month","sheets","today"].map(study=>({dataset:{study}}));
 const get=id=>{
  if(!nodes.has(id))nodes.set(id,{innerHTML:"",value:"",textContent:"",children:[],focus(){},contains(){return true},
   querySelectorAll(sel){return sel==="[data-study]"?tabs:[]}
  });
  return nodes.get(id);
 };
 const data=()=>({reports:[row()],months:[],classStats:{}});
 const api={demo:false,isAuthenticated:()=>true,getLearningData:async()=>data(),saveMonth:async value=>({month:value})};
 const state={selectedStudentId:"s",selectedClassId:"c"};
 env.document={getElementById:get};env.YP_API=api;YP.toast=()=>{};
 UI.bindTeacher({state,studentById:()=>student,selectedClass:()=>({classId:"c",className:"반"}),portalLink:()=>"https://example.invalid/link"});
 return {get,api,state,tab:name=>tabs.find(t=>t.dataset.study===name).onclick(),data};
}
test("교사 초안은 명시적으로 공개해야 보이며 비공개 저장 시 인쇄 본문에서도 사라진다",async()=>{
 const {get,tab}=uiFixture();
 await get("ypStudyOpen").onclick();
 assert.match(get("ypContent").innerHTML,/누적 득점률/);assert.match(get("ypTags").innerHTML,/세부 채점/);
 tab("month");get("ypDraft").onclick();assert.ok(UI.hasDraft());assert.match(get("ypComment").value,/97%/);
 get("ypComment").value="학습 <가상> 문구";get("ypComment").oninput();tab("concepts");tab("month");
 assert.equal(get("ypComment").value,"학습 <가상> 문구");
 await get("ypPrivate").onclick();assert.equal(UI.hasDraft(),false);assert.doesNotMatch(get("ypContent").innerHTML,/학습 &lt;가상/);
 assert.equal(get("ypComment").value,"학습 <가상> 문구");
 await get("ypPublish").onclick();assert.match(get("ypContent").innerHTML,/학습 &lt;가상&gt; 문구/);
 await get("ypPrivate").onclick();assert.doesNotMatch(get("ypContent").innerHTML,/학습 &lt;가상/);
 let message;YP.copyText=async text=>{message=text;return true};await get("ypMessage").onclick();
 assert.equal(message.split("\n").length,3);assert.ok(message.endsWith("/link"));assert.ok(!message.includes("문구"));
 UI.closeTeacher(true);
});
test("학생 탭은 교사 조작을 노출하지 않고 복습을 제출하고도 원 성적은 유지한다",async()=>{
 const {get,tab,api}=uiFixture();
 let saved,hook;
 const portal={token:"student-link",fp:"student-fp",data:{student}};
 api.getLearningData=async auth=>{
  assert.equal(auth.token,portal.token);assert.equal(auth.fp,portal.fp);
  return {reports:[row()],months:[{courseId:"",month:"2026-12",published:true,comment:"학습 피드백"},{courseId:exam.courseId,month:"2026-11",published:true,comment:"지난달 공개 코멘트"}]};
 };
 api.savePractice=async body=>{saved=body;return {attempt:{...body,correct:true,at:"2026-12-01"}}};
 env.YPSheets={getChallenge:S.getChallenge,mount:(root,options)=>{hook=options}};
 await UI.portal(get("studentRoot"),portal);
 assert.match(get("ypContent").innerHTML,/오늘의 복습/);get("ypDoToday").onclick();
 const e=hook.entries[0];await hook.onPractice({},e,e.kind,1,"reused-attempt-id");
 assert.equal(saved.attemptId,"reused-attempt-id");assert.equal(saved.questionNo,7);assert.equal(saved.token,portal.token);
 tab("month");assert.match(get("ypContent").innerHTML,/학습 피드백/);assert.match(get("ypContent").innerHTML,/97%/);
 assert.doesNotMatch(get("ypContent").innerHTML,/ypPublish|ypMessage|ypPrivate|ypEditor/);
 get("ypCommentPicker").onchange({target:{value:"1"}});
 assert.match(get("ypContent").innerHTML,/지난달 공개 코멘트/);
 assert.doesNotMatch(get("ypContent").innerHTML,/학습 피드백/);
 UI.leavePortal();env.YPSheets=S;
});
test("반 전체 복습지와 학생별 페이지가 섞이지 않고 늦게 도착한 응답은 폐기한다",async()=>{
 const {get,api,state,data}=uiFixture();let finish,hook;
 api.getLearningData=()=>new Promise(ok=>finish=ok);
 const pending=get("ypStudyOpen").onclick();state.selectedStudentId="changed";UI.syncSelection(state);
 finish(data());await pending;assert.ok(get("ypTeacherHub").hidden);assert.equal(get("ypTeacherContent").innerHTML,"");
 env.YPSheets={mount:(root,options)=>{hook=options}};
 api.getClassLearning=async id=>{assert.equal(id,"c");return {students:[{student,...data()},{student:{studentId:"s2",name:"다른 학생"},reports:[]}]}};
 await get("ypClassPrint").onclick();assert.equal(hook.students.length,2);assert.equal(hook.students[1].reports.length,0);assert.equal(hook.teacher,true);assert.equal(hook.onPractice,undefined);
 state.selectedClassId="new";UI.syncSelection(state);assert.ok(get("ypTeacherHub").hidden);
 const root=get("portalRoot"),p=UI.portal(root,{token:"t",fp:"f",data:{student}});UI.leavePortal();
 root.innerHTML="다른 화면";finish(data());await p;assert.equal(root.innerHTML,"다른 화면");env.YPSheets=S;
});

