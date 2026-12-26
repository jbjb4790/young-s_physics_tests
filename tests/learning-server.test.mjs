import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {bootstrapDataset,REPORT_HEADERS} from './fixtures/roster-server-harness.mjs';

const read=file=>fs.readFileSync(new URL('../site/assets/'+file,import.meta.url),'utf8');
const clone=value=>JSON.parse(JSON.stringify(value));
const catalog=JSON.parse(read('data/catalog.json'));
const examId='physics2-advanced-r08',exam=catalog.exams.find(e=>e.examId===examId);
const subScores={'1':[4.5,3],'7':[5,5,5,2]};
const request=(id='stu_a',extra={})=>({
  examId,studentId:id,name:id==='stu_c'?'김학생':'홍길동',school:'가고',grade:'2',classNo:id==='stu_a'?'1반 2번':'1반 3번',
  resultInputs:['7.5','1','1','1','1','1','17'],partialModes:Array(7).fill(false),teacherMemo:'교사 비공개 메모',...extra
});
const month={studentId:'stu_a',month:'2026-07',courseId:exam.courseId,comment:'=SUM(1,2)\n오답 정리',published:false};
const hasCode=code=>e=>e.code===code;
function gas(){
  const d=bootstrapDataset(),Sheet=d.sheets.get('Students').constructor;
  Sheet.prototype.autoResizeColumns=function(){return this};
  Sheet.prototype.clearContents=function(){this.cells=[];return this};
  d.sheets.get('Reports').cells=[REPORT_HEADERS.slice()];
  d.sheets.get('Exams').cells=[[]];
  d.sheets.get('Students').cells.push(d.createStudent('stu_c','김학생','가고','2','1반 3번'));
  d.props.setProperty('WRITE_KEY','teacher-test');
  d.ctx.syncCatalog_({courses:catalog.courses,exams:[exam,...catalog.exams.filter(e=>e.examId.startsWith('physics2-basic-r03'))]});
  return d;
}
function client(d=null){
  const storage=new Map(),config={apiUrl:d?'https://example.test/exec':'',cachePrefix:'test-',sessionStorage:'session',sessionMetaStorage:'meta'};
  const c={window:{YP_CATALOG:clone(catalog),YP_CONFIG:config,addEventListener(){}},TextEncoder,crypto:webcrypto,console,
    localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}};
  vm.createContext(c);vm.runInContext(read('core.js'),c);c.YP=c.window.YP;
  vm.runInContext(read('api.js'),c);
  const api=c.window.YP_API;
  if(d){
    // 실제 디스패처와 교사 인증 분기를 유지하고 전송 계층만 메모리로 대체한다.
    storage.set('session','fixture-session');
    api._bridgeRequest=async(action,body)=>{
      if(action==='bootstrap')return {ok:true,learningVersion:'3.8.0'};
      const wire=clone(body);
      if(wire.sessionToken==='fixture-session'){delete wire.sessionToken;wire.writeKey='teacher-test'}
      return clone(d.ctx.dispatchApiRequest_(wire));
    };
  }
  return api;
}
function setup(mode){
  const d=mode==='GAS'?gas():null,api=client(d);
  const snapshot=()=>clone(d?d.rows('Reports'):api._loadDemo());
  return {d,api,snapshot};
}
const portal=saved=>({token:saved.studentPortal.portalToken,fp:saved.studentPortal.portalFingerprint});
const direct=saved=>({token:saved.token,fp:saved.fp});
const challenge=(saved,extra={})=>({...portal(saved),reportToken:saved.token,questionNo:7,kind:'original',choice:1,attemptId:'attempt-1',...extra});

for(const mode of ['GAS','demo']){
  test(mode+' 세부 점수의 소수·문항별 배점·실제 합계 검사와 구버전 재저장',async()=>{
    const {api,snapshot}=setup(mode);
    const saved=await api.saveReport(request('stu_a',{subScores}));
    assert.equal(saved.record.score,94.5);
    const readers=[saved,await api.getReport(saved.token,saved.fp),await api.getStudentExamDetail(portal(saved).token,portal(saved).fp,saved.token)];
    for(const result of readers)assert.deepEqual(clone(result.record.subScores),subScores);
    for(const result of [await api.listReports(),await api.getLearningData(portal(saved)),await api.getLearningData({studentId:'stu_a'})])
      assert.deepEqual(clone(result.reports[0].subScores),subScores);
    const before=snapshot();
    const update=extra=>request('stu_a',{token:saved.token,...extra});
    for(const bad of [null,[],{'7':[5,5,5]}, {'07':[5,5,5,2]},{'7':[5,5,5,1]}, {'7':[5,5,5,'2']},
      {'7':[6,4,5,2]},{'8':[1]}, {'1':[-1,8.5]}, {'1':[null,7.5]}, {'1':[]}, {'1':'7.5'}])
      await assert.rejects(api.saveReport(update({subScores:bad})),hasCode('SUB_SCORES_INVALID'));
    assert.deepEqual(snapshot(),before);
    const resaved=await api.saveReport(update({}));
    assert.equal(resaved.token,saved.token);assert.equal(resaved.fp,saved.fp);
    assert.deepEqual(clone(resaved.record.subScores),subScores);
    const batch=await api.saveBatch([update({resultInputs:['7.5','1','1','1','1','1','16']}),update({subScores:{'7':[3]}})]);
    assert.equal(batch.failed.length,1);assert.equal(batch.savedCount,1);
    assert.deepEqual(clone(batch.saved[0].subScores),{'1':[4.5,3]});
    const reset=await api.saveBatch([update({subScores})]);
    assert.deepEqual(clone(reset.saved[0].subScores),subScores);
    const cleared=await api.saveReport(update({subScores:{}}));
    assert.deepEqual(clone(cleared.record.subScores),{});
    assert.equal(snapshot().length,1);
  });
  test(mode+' 월별 코멘트는 학생·월·과정별로 교체하고 공개 전후 권한을 분리한다',async()=>{
    const {d,api,snapshot}=setup(mode);
    const a=await api.saveReport(request()),b=await api.saveReport(request('stu_b'));
    const before=snapshot();
    const forA=()=>api.getLearningData(portal(a)),teacher=()=>api.getLearningData({studentId:'stu_a'});
    assert.deepEqual(clone((await forA()).months),[]);
    if(d){assert.ok(!d.sheets.has('MonthlyComments'));assert.ok(!d.sheets.has('PracticeAttempts'))}
    const draft=await api.saveMonth(month);
    assert.equal(draft.month.comment,month.comment);
    assert.equal((await teacher()).months.length,1);
    assert.equal((await forA()).months.length,0);
    assert.equal((await forA()).reports[0].teacherMemo,undefined);
    assert.equal((await forA()).reports.length,1);
    assert.deepEqual(clone((await forA()).classStats),{});
    assert.equal((await api.getLearningData({...portal(a),studentId:'stu_b'})).reports[0].token,a.token);
    await api.saveMonth({...month,published:true});
    await api.saveMonth({...month,courseId:'',published:false});
    assert.equal((await teacher()).months.length,2);
    const published=(await forA()).months;
    assert.equal(published.length,1);assert.equal(published[0].comment,month.comment);
    assert.equal((await api.getLearningData(portal(b))).months.length,0);
    if(d)assert.ok(!d.rows('MonthlyComments').flat().some(x=>String(x).startsWith('=')));
    await api.saveMonth({...month,published:false});
    assert.equal((await forA()).months.length,0);
    for(const bad of [{month:'2026-13'},{courseId:'missing'},{comment:'a'.repeat(4001)},{published:'false'}])
      await assert.rejects(api.saveMonth({...month,...bad}),hasCode('MONTH_INVALID'));
    await assert.rejects(api.getLearningData(direct(a)));
    await assert.rejects(api.getLearningData({...portal(a),fp:'wrong'}));
    assert.deepEqual(snapshot(),before);
  });
  test(mode+' 제출마다 서버 정답으로 채점하고 링크 범위·중복 제출·정답 수정본을 검증한다',async()=>{
    const {d,api,snapshot}=setup(mode);
    const a=await api.saveReport(request()),b=await api.saveReport(request('stu_b'));
    const before=snapshot(),submit=extra=>api.savePractice(challenge(a,extra));
    const original=await submit({correct:false,at:'1900-01-01',answerKey:5});
    assert.equal(original.attempt.correct,true);
    assert.ok(Date.now()-Date.parse(original.attempt.at)<60000);
    assert.deepEqual(clone(await submit(direct(a))),clone(original));
    await assert.rejects(submit({choice:2}),hasCode('ATTEMPT_ID_CONFLICT'));
    await assert.rejects(submit({reportToken:b.token}),hasCode('PORTAL_REPORT_MISMATCH'));
    await assert.rejects(submit({...direct(a),reportToken:b.token}));
    await assert.rejects(submit({...direct(a),fp:'wrong'}));
    await assert.rejects(submit({...portal(a),fp:'wrong'}));
    for(const bad of [{questionNo:9},{kind:'other'},{choice:5},{choice:0},{choice:2.5},{choice:'1'},{attemptId:''},{attemptId:'='.repeat(129)}])
      await assert.rejects(submit({attemptId:'another-id',...bad}));
    const similar=await submit({...direct(a),attemptId:'similar-1',kind:'similar',choice:3,correct:true});
    assert.equal(similar.attempt.correct,false);
    const q=exam.questions[6];
    await api.saveQuestionAnswers(examId,[{...q,originalRetry:{...q.originalRetry,correctChoice:3}}],'수정자 메모');
    const after=await submit({attemptId:'new',choice:3});
    assert.equal(after.attempt.correct,true);
    assert.equal((await submit({})).attempt.correct,true);
    const mine=await api.getLearningData(portal(a));
    assert.equal(mine.attempts.length,3);
    assert.equal(mine.overrides.length,1);assert.equal(mine.overrides[0].QuestionNo,7);
    assert.equal(JSON.parse(mine.overrides[0].OriginalRetryJSON).correctChoice,3);
    assert.ok(!JSON.stringify(mine.overrides).includes('수정자 메모'));
    assert.equal((await api.getLearningData(portal(b))).attempts.length,0);
    if(d)assert.equal(d.rows('PracticeAttempts').length,3);
    assert.deepEqual(snapshot(),before);
  });
  test(mode+' 공동 수강생 3명부터 시험별 평균을 공유하며 중복 반은 한 번만 반영한다',async()=>{
    const {api}=setup(mode),students=['stu_a','stu_b','stu_c'];
    const a=await api.saveReport(request());
    await api.saveReport(request('stu_b'));
    await api.saveReport(request('stu_c',{resultInputs:Array(7).fill('0')}));
    const cls=await api.saveClass({className:'검증 1반'}),id=cls.classInfo.classId;
    for(const s of students)await api.addStudentToClass(id,s);
    const other=await api.saveClass({className:'검증 2반'});
    for(const s of students.slice(0,2))await api.addStudentToClass(other.classInfo.classId,s);
    const data=await api.getLearningData(portal(a));
    assert.deepEqual(clone(data.classStats),{[a.token]:{averagePercent:63,count:3}});
    assert.equal(data.reports.length,1);
    await api.removeStudentFromClass(id,'stu_c');
    assert.deepEqual(clone((await api.getLearningData(portal(a))).classStats),{});
  });
}

test('GAS 인증 없이 교사용 조회나 월별 저장을 할 수 없고 비활성 링크는 거절한다',()=>{
  const d=gas(),dispatch=body=>d.ctx.dispatchApiRequest_(body);
  for(const body of [{action:'getLearningData',studentId:'stu_a'},{action:'saveMonth',...month}])
    assert.throws(()=>dispatch(body),hasCode('AUTH_REQUIRED'));
  const [,token,fp]=d.rows('Students')[0];
  d.sheets.get('Students').cells[1][13]=false;
  assert.throws(()=>dispatch({action:'getLearningData',token,fp}),hasCode('STUDENT_PORTAL_DISABLED'));
  assert.ok(!d.sheets.has('MonthlyComments'));
});

test('세부 점수를 지원하지 않는 구버전 서버에는 저장 요청을 보내지 않는다',async()=>{
  const api=client(gas()),calls=[];
  api._bridgeRequest=async action=>{calls.push(action);return {ok:true}};
  const record=request('stu_a',{subScores});
  await assert.rejects(api.saveReport(record),hasCode('LEARNING_SERVER_UPDATE_REQUIRED'));
  await assert.rejects(api.saveBatch([record]),hasCode('LEARNING_SERVER_UPDATE_REQUIRED'));
  assert.deepEqual(calls,['bootstrap','bootstrap']);
});

test('보관된 16문항의 재도전은 현행 8문항과 분리하고 모순된 기록은 변경하지 않는다',async()=>{
  const d=gas(),api=client(d),source='physics2-basic-r03',archive=source+'-concept16-archive';
  const old=d.makeRecord('archived-16','stu_a','홍길동','가고',source,0);
  const record=JSON.parse(old[14]);
  record.courseId='physics2-basic';old[6]=record.courseId;
  old[3]=d.ctx.makeIdentityDigest_(source,record.courseId,record.school,record.name);
  const scoring=d.ctx.calculateScoring_(archive,Array(16).fill('0'),[]);
  record.resultInputs=Array(16).fill('0');
  Object.assign(record,scoring);
  old[11]=JSON.stringify(record.resultInputs);old[13]=JSON.stringify(record.scoring);old[14]=JSON.stringify(record);
  d.sheets.get('Reports').cells.push(old);
  const [,token,fp]=d.rows('Students')[0];
  const before=clone(d.rows('Reports'));
  const payload={token,fp,reportToken:record.token,questionNo:16,kind:'original',choice:2,attemptId:'archive-1'};
  assert.equal((await api.savePractice(payload)).attempt.correct,true);
  assert.deepEqual(clone(d.rows('Reports')),before);
  old[11]=JSON.stringify(Array(8).fill('0'));
  await assert.rejects(api.savePractice({...payload,attemptId:'archive-2'}),hasCode('PRACTICE_QUESTION_INVALID'));
  assert.equal(d.rows('PracticeAttempts').length,1);
});

test('제출 제한을 넘겨도 같은 요청은 중복 저장 없이 원래 응답을 반환한다',async()=>{
  const {api}=setup('demo'),a=await api.saveReport(request());
  const first=await api.savePractice(challenge(a));
  for(let i=2;i<=30;i++)await api.savePractice(challenge(a,{attemptId:'attempt-'+i}));
  await assert.rejects(api.savePractice(challenge(a,{attemptId:'attempt-31'})),hasCode('PRACTICE_RATE_LIMIT'));
  assert.deepEqual(clone(await api.savePractice(challenge(a))),clone(first));
  assert.equal((await api.getLearningData(portal(a))).attempts.length,30);
});

test('같은 학생의 다른 개별 성적표와 비활성 포털로는 재도전 기록을 남기지 못한다',async()=>{
  const {api,d}=setup('GAS'),a=await api.saveReport(request());
  const other=await api.saveReport(request('stu_a',{examId:'physics2-basic-r03',resultInputs:Array(8).fill('0')}));
  await assert.rejects(api.savePractice(challenge(a,{...direct(other)})));
  d.sheets.get('Students').cells[1][13]=false;
  await assert.rejects(api.savePractice(challenge(a)),hasCode('STUDENT_PORTAL_DISABLED'));
  assert.ok(!d.sheets.has('PracticeAttempts'));
});

for(const mode of ['GAS','demo']){
  test(mode+' 반 일괄 조회는 해당 반의 활성 학생과 학생별 제출 내역만 반환한다',async()=>{
    const {api,d}=setup(mode);
    const a=await api.saveReport(request()),b=await api.saveReport(request('stu_b'));
    await api.saveReport(request('stu_c'));
    await api.savePractice(challenge(a));await api.savePractice(challenge(b));
    await api.saveMonth(month);
    const {classInfo}=await api.saveClass({className:'학습자료반'}),id=classInfo.classId;
    assert.equal((await api.getClassLearning(id)).students.length,0);
    await api.addStudentToClass(id,'stu_a');await api.addStudentToClass(id,'stu_b');
    await api.addStudentToClass(id,'stu_c');await api.removeStudentFromClass(id,'stu_c');
    const q=exam.questions[6];
    await api.saveQuestionAnswers(examId,[{...q,originalRetry:{...q.originalRetry,correctChoice:3}}],'교사 메모');
    const data=await api.getClassLearning(id);
    assert.equal(data.students.length,2);assert.equal(data.overrides.length,1);
    assert.deepEqual(data.students.map(s=>s.student.studentId).sort().join(','),'stu_a,stu_b');
    for(const item of data.students){
      const expected=item.student.studentId==='stu_a'?a:b;
      assert.equal(item.reports.length,1);assert.equal(item.reports[0].token,expected.token);
      assert.equal(item.attempts.length,1);assert.equal(item.attempts[0].reportToken,expected.token);
      assert.equal(item.reports[0].fingerprint,undefined);assert.equal(item.months,undefined);
    }
    assert.ok(!JSON.stringify(data).includes('메모'));
    if(d)assert.throws(()=>d.ctx.dispatchApiRequest_({action:'getClassLearning',classId:id,...portal(a)}),hasCode('AUTH_REQUIRED'));
    await api.deleteClass(id);
    await assert.rejects(api.getClassLearning(id),hasCode('CLASS_NOT_FOUND'));
  });
}

test('저장 행과 JSON의 학생 ID가 다르거나 토큰이 중복되면 조회 및 제출에서 제외한다',async()=>{
  const {api,d}=setup('GAS'),a=await api.saveReport(request());
  const cells=d.sheets.get('Reports').cells;
  cells[1][17]='stu_b';
  assert.equal((await api.getLearningData({studentId:'stu_b'})).reports.length,0);
  await assert.rejects(api.savePractice(challenge(a)),hasCode('PORTAL_REPORT_MISMATCH'));
  cells[1][17]='stu_a';cells.push(cells[1].slice());
  assert.equal((await api.getLearningData(portal(a))).reports.length,0);
  await assert.rejects(api.savePractice(challenge(a)),hasCode('PORTAL_REPORT_MISMATCH'));
});

for(const mode of ['GAS','demo']){
  test(mode+' 일괄 입력에서 명시한 학생 ID로 동명이인의 세부 점수와 토큰을 구별한다',async()=>{
    const {api}=setup(mode);
    const a=request('stu_a',{subScores}),b=request('stu_b',{subScores:{'1':[3,4.5]}});
    const first=await api.saveBatch([a,b]);
    assert.equal(first.createdCount,2);
    assert.notEqual(first.saved[0].token,first.saved[1].token);
    const again=await api.saveBatch([b,a]);
    assert.equal(again.updatedCount,2);
    assert.equal(again.saved[0].token,first.saved[1].token);
    assert.equal(again.saved[1].token,first.saved[0].token);
    for(const req of [a,b]){
      const {reports}=await api.getLearningData({studentId:req.studentId});
      assert.equal(reports.length,1);
      assert.deepEqual(clone(reports[0].subScores),req.subScores);
    }
  });
}
