import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read=file=>fs.readFileSync(new URL('../site/assets/'+file,import.meta.url),'utf8');
const copy=x=>JSON.parse(JSON.stringify(x));
const examId='physics2-advanced-r08',courseId='physics2-advanced';
const student=id=>({studentId:id,name:'학생'+id,school:'검증고',grade:'2',classNo:id+'반',portalToken:'portal-'+id,portalFingerprint:'fp-'+id});
const report=id=>({...student(id),examId,courseId,teacherMemo:'메모'+id,token:'token-'+id,
  resultInputs:['1','1','1','1','1','1','17'],partialModes:Array(7).fill(false),subScores:{'7':[5,5,5,2]}});
function deferred(){
  let resolve;
  const promise=new Promise(done=>{resolve=done});
  return {promise,resolve};
}
function page(grading=true){
  const controls=new Map(),toasts=[],copied=[],synced=[];
  function node(id){
    if(!controls.has(id)){
      const classes=new Set();
      controls.set(id,{get value(){return this._value??''},set value(x){this._value=String(x)},textContent:'',innerHTML:'',dataset:{},style:{setProperty(){}},addEventListener(){},
        focus(){},scrollIntoView(){},setAttribute(){},querySelectorAll(){return []},querySelector(k){return node(id+k)},
        classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k),toggle(k,on){if(on)classes.add(k);else classes.delete(k)}}});
    }
    return controls.get(id);
  }
  const students=[student('A'),student('B')];
  const api={demo:false,authenticated:true,isAuthenticated(){return this.authenticated},clearSession(){this.authenticated=false},
    getQuestions:async()=>({questions:[]}),listReports:async()=>({reports:[]}),
    listClasses:async()=>({classes:[],unassignedStudents:copy(students)})};
  const c={console,URL,URLSearchParams,location:{href:'https://example.test/index.html'},confirm:()=>true,setTimeout:()=>0,
    localStorage:{removeItem(){}},window:{YP_CATALOG:JSON.parse(read('data/catalog.json')),YP_CONFIG:{},addEventListener(){},
      YPLearningUI:{syncSelection:s=>synced.push(s.selectedStudentId),bindTeacher(){},closeTeacher(){}}},
    document:{getElementById:node,querySelectorAll:()=>[],addEventListener(){}},YP_API:api};
  vm.createContext(c);
  vm.runInContext(read('core.js'),c);
  c.YP=c.window.YP;c.YP.toast=t=>toasts.push(t);c.YP.copyText=async t=>{copied.push(t);return true};
  if(grading)vm.runInContext(read('learning-grading.js'),c);
  const hooks='state,bind,loadExam,makeRecord,saveCurrent,refreshReports,selectRosterStudent,startNewStudent,handleReportAction,logoutTeacher';
  vm.runInContext(read('app.js').replace('document.addEventListener("DOMContentLoaded",init);','window.h={'+hooks+'};'),c);
  const h=c.window.h,s=h.state;
  node('courseSelect').value=courseId;node('examSelect').value=examId;
  s.students=copy(students);s.unassignedStudents=copy(students);
  h.bind();
  const edit=id=>h.handleReportAction('edit','token-'+id,'',[report(id)]);
  return {h,s,api,node,edit,toasts,copied,synced};
}

test('자동 갱신 요청 중 고친 합계, 1점 부분점수와 소문항은 최신 값으로 남는다',async()=>{
  const {h,s,api,node,edit}=page();
  await edit('A');
  const pending=deferred();api.getQuestions=()=>pending.promise;
  const loading=h.loadExam({preserveInputs:true,quiet:true});
  node('ypMark6_3').value='1.5';node('ypMark6_3').oninput();
  s.partialModes[0]=true;
  pending.resolve({questions:[]});await loading;
  const r=h.makeRecord();
  assert.equal(r.resultInputs[6],'16.5');assert.equal(r.partialModes[0],true);
  assert.deepEqual(copy(r.subScores),{'7':[5,5,5,1.5]});
  assert.equal(r.teacherMemo,'메모A');assert.equal(r.token,'token-A');
});

test('먼저 연 학생의 문항 응답이 나중에 도착해도 두 번째 학생의 입력과 링크를 보호한다',async()=>{
  const {api,edit,h,node}=page(),first=deferred(),second=deferred();
  let calls=0;api.getQuestions=()=>++calls===1?first.promise:second.promise;
  const a=edit('A'),b=edit('B');
  second.resolve({questions:[]});await b;
  node('ypMark6_3').value='0.5';node('ypMark6_3').oninput();
  first.resolve({questions:[]});await a;
  const r=h.makeRecord();
  assert.equal(r.token,'token-B');assert.equal(r.studentId,'B');assert.equal(r.name,'학생B');
  assert.equal(r.teacherMemo,'메모B');assert.equal(r.resultInputs[6],'15.5');
  assert.deepEqual(copy(r.subScores),{'7':[5,5,5,0.5]});
});

test('학생 선택을 해제하면 학습 패널에 알리고 메모, 붙여넣기와 미완성 소문항도 비운다',async()=>{
  const {edit,node,h,s,synced}=page();await edit('A');
  node('pasteValues').value='1,2,3';
  node('ypMark6_3').value='';node('ypMark6_3').oninput();assert.equal(s.invalidParts.size,1);
  node('studentProfileSelect').onchange({target:{value:''}});
  assert.equal(s.selectedStudentId,null);assert.equal(synced.at(-1),null);
  assert.equal(h.makeRecord().teacherMemo,'');assert.equal(node('pasteValues').value,'');
  assert.equal(s.editToken,null);assert.equal(s.invalidParts.size,0);
  assert.deepEqual(copy(s.subScores),{});assert.ok(s.inputs.every(v=>v===''));
});

test('저장 중 학생을 바꾸고 같은 학생으로 돌아와도 예전 수정 토큰과 복사 창이 돌아오지 않는다',async()=>{
  const {api,h,edit,s,node,copied,toasts}=page(),pending=deferred();await edit('A');
  api.saveReport=()=>pending.promise;
  const saving=h.saveCurrent();
  h.selectRosterStudent('B');h.selectRosterStudent('A');
  node('teacherMemo').value='새 기록';s.inputs[0]='0';
  pending.resolve({record:report('A'),studentPortal:student('A')});await saving;
  assert.equal(s.selectedStudentId,'A');assert.equal(s.editToken,null);
  assert.equal(h.makeRecord().teacherMemo,'새 기록');assert.equal(s.inputs[0],'0');
  assert.equal(copied.length,0);assert.match(toasts.at(-1),/현재 입력/);
  assert.equal(node('saveReportBtn').disabled,false);
});

test('소문항 모듈이 누락되면 세부 점수 삭제 요청을 보내지 않는다',async()=>{
  const unavailable=page(false);await unavailable.edit('A');
  assert.equal('subScores' in unavailable.h.makeRecord(),false);
  const working=page();await working.edit('A');working.h.startNewStudent();
  assert.deepEqual(copy(working.h.makeRecord().subScores),{});
  assert.equal(working.node('teacherMemo').value,'');assert.equal(working.s.editToken,null);
});

test('중복 조회에서는 마지막 명단을 유지하고 로그아웃 뒤 늦은 응답은 폐기한다',async()=>{
  const {h,s,api,edit,node}=page();await edit('A');
  const pending=deferred();api.listReports=()=>pending.promise;
  const old=h.refreshReports();api.listReports=async()=>({reports:[report('B')]});
  await h.refreshReports();pending.resolve({reports:[report('A')]});await old;
  assert.equal(s.reports[0].studentId,'B');
  const after=deferred();api.listReports=()=>after.promise;
  const loading=h.refreshReports();h.logoutTeacher();after.resolve({reports:[report('A')]});await loading;
  assert.equal(s.reports.length,0);assert.equal(s.students.length,0);assert.equal(s.editToken,null);
  assert.equal(node('teacherMemo').value,'');assert.equal(node('studentName').value,'');
  assert.deepEqual(copy(s.subScores),{});
});

test('다른 시험으로 전환한 뒤 저장 응답이 와도 새 시험과 메모를 바꾸지 않는다',async()=>{
  const {api,h,edit,s,node,copied}=page(),pending=deferred();await edit('A');
  api.saveReport=()=>pending.promise;const saving=h.saveCurrent();
  node('examSelect').value='physics2-advanced-r07';await h.loadExam();
  assert.equal(node('teacherMemo').value,'');node('teacherMemo').value='7회 메모';
  pending.resolve({record:report('A'),studentPortal:student('A')});await saving;
  assert.equal(s.exam.examId,'physics2-advanced-r07');assert.equal(s.editToken,null);
  assert.equal(h.makeRecord().teacherMemo,'7회 메모');assert.deepEqual(copy(s.subScores),{});
  assert.equal(copied.length,0);
});

test('예시 입력은 기존 학생의 수정 토큰, 메모와 세부 채점 정보를 사용하지 않는다',async()=>{
  const {edit,h,node}=page();await edit('A');
  node('sampleBtn').onclick();
  const r=h.makeRecord();
  assert.equal(r.token,undefined);assert.equal(r.studentId,undefined);assert.equal(r.name,'김물리');
  assert.equal(r.teacherMemo,'');assert.deepEqual(copy(r.subScores),{});
});
