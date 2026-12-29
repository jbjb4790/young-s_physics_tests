import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import {png, pixelCrop} from './fixtures/png-assets.mjs';
import {beforeBasicR05} from './fixtures/current-release.mjs';
import {bootstrapDataset} from './fixtures/roster-server-harness.mjs';

const bytes = p => fs.readFileSync(new URL('../'+p,import.meta.url));
const read = p => bytes(p).toString('utf8');
const json = p => JSON.parse(read(p));
const clone = value => JSON.parse(JSON.stringify(value));
const sha = b => createHash('sha256').update(b).digest('hex');
const ID = 'physics2-basic-r05';
const catalog = json('site/assets/data/catalog.json');
const exam = catalog.exams.find(e=>e.examId===ID);
const env = vm.createContext({YP_CATALOG:clone(catalog),YP_CONFIG:{},console,TextEncoder,TextDecoder,Blob,URL});
env.window = env;
for(const name of ['core','csv-import','learning-grading','learning','data/learning-tags','learning-concepts','learning-sheets']){
  vm.runInContext(read('site/assets/'+name+'.js'), env, {filename:name+'.js'});
}
const {YP,YPGrading:G,YPLearning:L,YPSheets:S} = env;
const nums = Array.from({length:10},(_,i)=>i+1);
const full = Array(10).fill('1');
const mixed = ['5','1','5','0','7','1','5','8','8','5'];
const subs = {1:[5,0],2:[5,5],3:[5,0],5:[3,4,0],6:[5,5],7:[0,5],8:[5,3,0],9:[5,3,0],10:[5,0]};
const weights = [[5,5],[5,5],[5,5],[10],[3,4,3],[5,5],[5,5],[5,3,2],[5,3,2],[5,5]];
function gas(){
  const d=bootstrapDataset(), Sheet=d.sheets.get('Students').constructor;
  Sheet.prototype.autoResizeColumns=function(){return this};
  Sheet.prototype.clearContents=function(){this.cells=[];return this};
  d.props.setProperty('STUDENT_PORTAL_MIGRATION_COMPLETE','1');
  d.props.setProperty('WRITE_KEY','teacher-test');
  return d;
}
test('물리2 일반 주간 5회만 중간평가로 활성화하고 두 영역을 각각 50점으로 둔다',()=>{
  assert.equal(catalog.exams.filter(e=>e.examId===ID).length,1);
  assert.deepEqual(json('site/assets/data/questions/'+ID+'.json'),exam);
  assert.deepEqual([exam.courseId,exam.round,exam.status,exam.assessmentType,exam.maxScore],['physics2-basic',5,'ready','weekly',100]);
  assert.match(exam.shortTitle,/중간평가/);
  assert.deepEqual(exam.questions.map(q=>q.no),nums);
  assert.deepEqual(exam.questions.map(q=>q.rubric.map(r=>r.points)),weights);
  for(const [i,q] of exam.questions.entries()){
    assert.equal(q.maxPoints,10);
    assert.equal(q.unit,i<5?'유체역학':'역학 종합');
    const tag=env.YP_LEARNING_TAGS[ID][q.no];
    assert.equal(tag.parts.length,weights[i].length);
    assert.ok(tag.parts.every(t=>t.length>0));
  }
  const r={courseId:exam.courseId,studentId:'s',examId:ID,resultInputs:mixed,token:'m'};
  const earlier={...r,examId:'physics2-basic-r04',resultInputs:full.slice(0,8)};
  const advanced={...r,courseId:'physics2-advanced',examId:'physics2-advanced-r05'};
  const history=YP.computeHistorySummary(YP.getExam('physics2-basic-total-mechanics'),r,[advanced,earlier,r]);
  assert.deepEqual(Array.from(history.records,x=>x.examId),[earlier.examId,ID]);
  assert.equal(history.score,163);
  assert.equal(history.maxScore,200);
});
test('원본 문제·해설 PDF의 지문과 288dpi 원본 10개 영역을 실제 RGB 픽셀별로 검증한다',()=>{
  const m=json('docs/validation/'+ID+'-assets.json');
  assert.equal(sha(bytes('site/'+exam.pdf)),'e46b0e609977daec368ac4f0ea25234908097c8659bc961f322e7dafe7be021d');
  assert.equal(sha(bytes('site/'+exam.solutionPdf)),'f2aa29d57ac2742466e2031172ee2fad902aac33396fea77245ae1b511d7855b');
  assert.equal(exam.pages.length,2);
  const hashes=new Set();
  for(const [i,file] of exam.pages.entries()){
    assert.equal(sha(bytes('site/'+file)),m.pages[i].sha256);
    const {width,height}=png(file);
    assert.deepEqual([width,height],[2380,3364]);
  }
  for(const [i,q] of exam.questions.entries()){
    const meta=m.questions[i], {crop,page}=q.image;
    assert.equal(page,i<5?1:2);
    assert.deepEqual([page,crop,q.no],[meta.page,meta.crop,meta.no]);
    const pixels=pixelCrop(png(exam.pages[page-1]),crop);
    assert.equal(sha(pixels),meta.sha256RGB);
    assert.ok(pixels.some(n=>n<90));
    assert.ok(Math.min(...meta.blank)>=10);
    hashes.add(sha(pixels));
  }
  assert.equal(hashes.size,10);
});
test('재도전과 동형 문제 20개에서 각각 올바른 선택지 한 개만 정답으로 처리한다',()=>{
  const answers=['20%','3배','10 m/s, 42,000 Pa','ㄱ, ㄴ, ㄷ','50 N','(4, −3) m/s, 7 m/s','6√3 m/s, 6 m/s','2 s, 25 m/s','1/2, 30 N·s','4 m/s, 40 m/s'];
  for(const [i,q] of exam.questions.entries()){
    assert.equal(q.originalRetry.answer,answers[i]);
    for(const item of [q.originalRetry,q.similarProblem]){
      assert.ok(YP.normalizeChoiceChallenge(item).valid);
      assert.equal(item.choices.length,5);
      assert.equal(new Set(item.choices.map(v=>v.replace(/\s+/g,''))).size,5);
      assert.equal(item.answer,item.choices[item.correctChoice-1]);
      assert.ok(item.explanation.trim());
      for(let n=1;n<=5;n++)assert.equal(YP.checkChoiceAnswer(String(n),item),n===item.correctChoice);
    }
  }
});
test('일반 5회 4번은 정오 기준이며 다른 9문항은 소점수와 실제 1점 입력을 지원한다',()=>{
  const q4=exam.questions[3];
  assert.equal(q4.answerKey,5);
  assert.equal(YP.parseQuestionInput('5',q4).valid,false);
  assert.equal(YP.parseQuestionInput('1',q4).score,10);
  assert.equal(YP.parseQuestionInput('0',q4).score,0);
  assert.equal(YP.calculateResult(exam,full).score,100);
  assert.equal(YP.calculateResult(exam,Array(10).fill('0')).score,0);
  assert.equal(YP.calculateResult(exam,mixed).score,63);
  assert.equal(YP.calculateResult(exam,Array(10).fill('')).counts.ungraded,10);
  for(const [i,q] of exam.questions.entries()){
    assert.equal(G.eligible(q),q.no!==4);
    if(q.no===4)continue;
    assert.equal(YP.parseQuestionInput(G.encode(q,subs[q.no]),q).score,YP.parseQuestionInput(mixed[i],q).score);
    assert.equal(G.encode(q,weights[i].map((_,j)=>j?0:1)),'P1');
    assert.throws(()=>G.encode(q,weights[i].map(v=>v+1)));
  }
});

test('서버에 5회를 두 번 동기화해도 10문항만 늘고 학생·성적·반 소속이 보존된다',()=>{
  const d=gas(), names=['Students','Reports','ClassMembers'];
  const snapshot=()=>names.map(k=>clone(d.rows(k)));
  const previous=snapshot(), older=clone(catalog);
  older.exams=older.exams.map(beforeBasicR05);
  const initial=d.ctx.syncCatalog_(older);
  for(let i=0;i<2;i++){
    const next=d.ctx.syncCatalog_(clone(catalog));
    assert.equal(next.questions,initial.questions+10);
    const rows=clone(d.ctx.getQuestionRows_(ID));
    assert.deepEqual(rows.map(r=>Number(r.QuestionNo)),nums);
    assert.ok(rows.every(r=>Number(r.MaxPoints)===10));
    assert.deepEqual(snapshot(),previous);
  }
});
test('성적 저장·수정 시 링크를 유지하고 개인 보고서와 학생 포털에서 소점수와 원본을 일치시킨다',()=>{
  const d=gas();
  d.ctx.syncCatalog_(clone(catalog));
  const [[,token,fp],[,other,fp2]]=d.rows('Students');
  const request={examId:ID,studentId:'stu_a',name:'홍길동',school:'가고',grade:'2',classNo:'1반 2번',resultInputs:full,partialModes:Array(10).fill(false)};
  const first=d.ctx.saveReport_(request);
  assert.equal(first.record.score,100);
  const updated=d.ctx.saveReport_({...request,resultInputs:mixed,subScores:subs});
  assert.equal(updated.updated,true);
  assert.equal(updated.token,first.token);
  assert.equal(updated.fp,first.fp);
  assert.equal(updated.record.score,63);
  const report=d.ctx.getReport_(first.token,first.fp);
  const detail=d.ctx.getStudentExamDetail_(token,fp,first.token);
  for(const item of [detail,report]){
    assert.equal(item.record.score,63);
    assert.deepEqual(clone(item.record.subScores),subs);
    assert.equal(item.questions.length,10);
  }
  const merged=YP.resolveRecordDetail(detail).exam;
  assert.deepEqual(clone(merged.questions.map(q=>[q.no,q.image,q.answer])),exam.questions.map(q=>[q.no,q.image,q.answer]));
  assert.equal(d.ctx.getStudentPortal_(token,fp).reports.filter(r=>r.examId===ID).length,1);
  assert.throws(()=>d.ctx.getStudentExamDetail_(other,fp2,first.token),e=>e.code==='PORTAL_REPORT_MISMATCH');
  assert.throws(()=>d.ctx.calculateScoring_(ID,full.concat('1'),[]),/문항 수/);
  assert.throws(()=>d.ctx.calculateScoring_(ID,['1','1','1','5'],[]),/4번/);
});
test('예시 CSV를 가져와 일괄 저장하면 100점과 63점이 나오며 다시 저장해도 중복되지 않는다',()=>{
  const d=gas();
  d.ctx.syncCatalog_(clone(catalog));
  const {students}=env.YP_CSV.importText(read('sample-data/'+ID+'-example.csv'),exam);
  assert.equal(students.length,2);
  const batch=Array.from(students,s=>{
    assert.deepEqual(clone(s.errors),[]);
    return {examId:ID,name:s.name,school:s.school,grade:s.grade,classNo:s.classNo,
      resultInputs:s.inputs,partialModes:s.partialModes,importMode:'upsert'};
  });
  const result=d.ctx.saveBatch_(batch);
  assert.deepEqual(Array.from(result.saved,x=>x.score),[100,63]);
  const second=d.ctx.saveBatch_(batch);
  assert.equal(second.updatedCount,2);
  assert.deepEqual(Array.from(second.saved,x=>x.token),Array.from(result.saved,x=>x.token));
});
test('각 소점수는 개념별로 반영되고 부분점수·오답 8개만 복습 일정과 학습지로 이어진다',()=>{
  const student={name:'가상 학생',studentId:'s'};
  const r={examId:ID,token:'mid',studentId:'s',createdAt:'2026-12-22',...YP.calculateResult(exam,mixed),subScores:subs};
  const d=L.prepare(student,{reports:[r]});
  assert.equal(L.monthData(d,'2026-12').avg,63);
  const concepts=env.YPConcepts.analyze([r]);
  assert.equal(concepts.find(x=>x.tag==='연속 방정식').percent,100);
  assert.equal(concepts.find(x=>x.tag==='베르누이 방정식').percent,0);
  for(const kind of ['original','similar']){
    const tasks=L.calendar(d,'2026-12-28');
    assert.deepEqual(Array.from(tasks,t=>t.questionNo).sort((a,b)=>a-b),[1,3,4,5,7,8,9,10]);
    for(const task of tasks){
      assert.equal(task.kind,kind);
      const [row]=S.select(d,{entries:[task]});
      assert.equal(row.questionNo,task.questionNo);
      assert.equal(row.kind,kind);
    }
    d.attempts=tasks.map(t=>({at:'2026-12-23',reportToken:'mid',questionNo:t.questionNo,kind,correct:true,attemptId:'ok'+t.questionNo}));
  }
});

test('교사 화면에서 일반 5회를 선택하면 원본 링크 두 개, 입력 카드 10개와 소문항 채점 9개가 표시된다',async()=>{
  const nodes=new Map();
  function node(id){
    if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',innerHTML:'',dataset:{},style:{setProperty(){}},focus(){},addEventListener(){},setAttribute(){},querySelectorAll(){return []},querySelector(s){return node(id+s)},classList:{toggle(){},add(){},remove(){},contains(){return false}}});
    return nodes.get(id);
  }
  const buttons=['1','0'].map(v=>({dataset:{i:'3',v}}));
  const ctx=vm.createContext({console,URL,setTimeout:()=>0,window:{YP_CATALOG:clone(catalog),YP_CONFIG:{}},
    document:{getElementById:node,addEventListener(){},querySelectorAll:s=>s==='.binary-btn'?buttons:[]},
    YP_API:{demo:false,isAuthenticated:()=>true,getQuestions:async()=>({questions:[]})}});
  vm.runInContext(read('site/assets/core.js'),ctx);
  ctx.YP=ctx.window.YP;
  ctx.YP.toast=()=>{};
  vm.runInContext(read('site/assets/learning-grading.js'),ctx);
  vm.runInContext(read('site/assets/app.js').replace('document.addEventListener("DOMContentLoaded",init);','window.h={renderExamOptions,loadExam};'),ctx);
  node('courseSelect').value='physics2-basic';
  ctx.window.h.renderExamOptions({selectExamId:ID,load:false});
  const option=node('examSelect').innerHTML.match(/<option value="physics2-basic-r05"[^>]*>[^<]*<\/option>/)[0];
  assert.ok(!option.includes('disabled')&&option.includes('5회 복습 테스트'));
  await ctx.window.h.loadExam();
  const note=node('examNotice').innerHTML;
  for(const label of ['중간평가',exam.pdf,exam.solutionPdf,'100점','10문항'])assert.ok(note.includes(label));
  assert.equal((node('questionGrid').innerHTML.match(/class="q-title"/g)||[]).length,10);
  assert.match(node('ypGradeTools').innerHTML,/9문항/);
  node('ypAllFull').onclick();
  assert.equal(node('scoreValue').textContent,'90 / 100');
  assert.equal(node('qInput3').value,'');
  buttons[0].onclick();
  assert.equal(node('scoreValue').textContent,'100 / 100');
  buttons[1].onclick();
  assert.equal(node('scoreValue').textContent,'90 / 100');
});
test('학생용 캔버스가 1~10번 모두 알맞은 원본 페이지와 좌표를 호출한다',async()=>{
  const ctx=vm.createContext({window:{YP_CATALOG:clone(catalog),YP_CONFIG:{}}});
  vm.runInContext(read('site/assets/core.js'),ctx);
  const api=ctx.window.YP;
  api.loadImage=async src=>png(src);
  for(const q of exam.questions){
    const calls=[],canvas={getContext:()=>({drawImage:(...args)=>calls.push(args)})};
    await api.drawQuestionCrop(canvas,exam,q,1000);
    assert.equal(calls.length,1);
    const [source,...dims]=calls[0];
    assert.equal(source,png(exam.pages[q.no<=5?0:1]));
    assert.deepEqual(dims,[...q.image.crop,0,0,canvas.width,canvas.height]);
    assert.ok(canvas.width<=1000 && canvas.width>0 && canvas.height>0);
  }
});
