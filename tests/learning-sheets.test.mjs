import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = file => fs.readFileSync(new URL('../site/assets/' + file, import.meta.url), 'utf8');
const context = vm.createContext({window:{YP_CATALOG:JSON.parse(read('data/catalog.json')),YP_CONFIG:{}}});
for (const file of ['core.js','data/learning-tags.js','learning-concepts.js']) vm.runInContext(read(file),context);
// Exercise the actual HTML builders and event handlers without a production debug API.
vm.runInContext(read('learning-sheets.js').replace('window.YPSheets =',
  'window.testViews = {question,explanation,bindQuestion,printSheets}; window.YPSheets ='),context);
const {YP,YPSheets:S,testViews:V} = context.window;
const report = (examId, inputs, extra={}) => {
  const exam=YP.getExam(examId);
  return {token:'private-token-'+examId,examId, ...YP.calculateResult(exam,inputs || exam.questions.map(()=>'0')), ...extra};
};
const one = 'physics2-advanced-r08', two = 'physics1-basic-r02';
const mixedReports = ['02','03','04','05','06','07','08'].map((round,i) =>
  report('physics2-advanced-r'+round,undefined,{createdAt:'2026-11-0'+(i+1)}));

test('주간 출제는 수업별 최근 응시 4회, 누적 복습, 두 유형을 반영하고 중복 기록에 흔들리지 않는다',()=>{
  const reports = [...mixedReports, report(two)];
  reports[0] = {...reports[0],examDate:'2026-11-10'};
  const options = {courseId:'physics2-advanced'};
  const items = S.select({reports},options);
  assert.equal(items.length,6);
  assert.equal(new Set(items.map(x=>x.sourceKey)).size,6);
  assert.equal(items.filter(x=>x.prior).length,1);
  assert.equal(items.filter(x=>x.kind==='original').length,3);
  assert.ok(items.every(x=>x.tags.length && x.exam.courseId===options.courseId));
  assert.ok(items.every(x=>x.prior !== [2,6,7,8].includes(x.exam.round)));
  assert.deepEqual(items.map(x=>x.key),S.select({reports:reports.concat(reports)},options).map(x=>x.key));
  const all=S.select({reports},{courseId:'',count:20});
  assert.ok(all.some(x=>x.exam.courseId==='physics1-basic'));
});

test('오답과 부분점수를 우선하며 정답 처리한 재시도는 후순위로 둔다',()=>{
  const r=report(one,['0','1','1','1','1','1','1']);
  const opts={count:1};
  assert.equal(S.select({reports:[r]},opts)[0].kind,'original');
  const first=S.select({reports:[r]},opts)[0];
  assert.equal(first.questionNo,1);
  const attempts=[{reportToken:r.token,questionNo:1,kind:'original',correct:true,at:'2026-12-20'},
    {reportToken:r.token,questionNo:1,kind:'original',correct:false,at:'2026-12-19'}];
  assert.equal(S.select({reports:[r],attempts},opts)[0].kind,'similar');
  const partial=report(one,['1','1','1','1','1','1','P1']);
  const picked=S.select({reports:[partial]},opts)[0];
  assert.equal(picked.questionNo,7);
  assert.equal(picked.kind,'similar');
  assert.equal(picked.score,1);
});

test('수량 부족 시 서로 다른 원문과 동형까지만 사용하고 미채점·타인·보류·무효 문항은 제외한다',()=>{
  const r=report(one,['0']);
  const reports=[r,{...report(two),studentId:'another'}];
  const data={student:{studentId:'self'},reports};
  assert.equal(S.select(data,{count:20}).length,2);
  for (const type of ['original','similar']) {
    const items=S.select(data,{type});
    assert.equal(items.length,1);
    assert.equal(items[0].kind,type);
  }
  const exam=structuredClone(YP.getExam(one));
  data.questionsByExam={[one]:exam};
  const q=exam.questions[0];
  q.similarProblem.correctChoice=0;
  q.originalRetry.choices[0]=q.originalRetry.choices[1];
  assert.equal(S.select(data).length,0);
  q.originalRetry=YP.getExam(one).questions[0].originalRetry;
  q.reviewStatus='needs-review';
  assert.equal(S.select(data).length,0);
  assert.equal(S.select({reports:[{...r,resolvedExamId:two}]}).length,0);
  assert.equal(S.select({reports:[{...r,recordVariantConflict:true}]}).length,0);
  assert.equal(S.select({reports:[{...r,scoring:r.scoring.slice(1)}]}).length,0);
});

test('예약 복습은 지정 순서, 총괄·과거 16문항 판본, 서버 문항 수정값을 보존한다',()=>{
  const a=report('physics2-basic-r03-concept16-archive');
  a.examId='physics2-basic-r03';
  const b=report('physics1-basic-total-mechanics');
  const exam=structuredClone(YP.getExam(b.examId));
  exam.questions[1].similarProblem.prompt='수정된 동형 문제';
  const entries=[{reportToken:b.token,questionNo:2,kind:'similar'},
    {reportToken:a.token,questionNo:16,kind:'original'}];
  const data={reports:[a,b],questionsByExam:{[b.examId]:exam}};
  const items=S.select(data,{entries:[...entries,...entries,{...entries[0],reportToken:'other'}]});
  assert.equal(items.length,2);
  assert.equal(items[0].challenge.prompt,'수정된 동형 문제');
  assert.equal(items[1].exam.resolvedExamId,'physics2-basic-r03-concept16-archive');
  assert.equal(items[1].questionNo,16);
  assert.equal(S.select(data,{entries:[]}).length,0);
  assert.equal(S.select(data,{entries,courseId:'physics2-basic'}).length,1);
});

test('전 카탈로그의 재풀이·동형 보기를 검증하고 학생용 HTML에는 식별자나 해설을 넣지 않는다',()=>{
  let n=0;
  for (const exam of YP.catalog.exams.filter(e=>e.questions?.length)) {
    for (const q of exam.questions) {
      for (const kind of ['original','similar']) {
        const challenge=S.getChallenge(exam,q,kind);
        assert.ok(challenge,exam.examId+' '+q.no+' '+kind);
        assert.equal(challenge.answer,challenge.choices[challenge.correctChoice-1]);
        const item={reportToken:'DO_NOT_EMBED',exam,q,kind,challenge,questionNo:q.no};
        const problem=V.question(item,0);
        const online=V.question(item,0,'practice-1');
        const answer=V.explanation(item);
        assert.doesNotMatch(problem+online+answer,/DO_NOT_EMBED|data-correct|<script>/);
        assert.doesNotMatch(problem+online,/검수 메모|<b>원문 풀이|<b>정답<\/b>/);
        assert.doesNotMatch(problem,/<input|checked/);
        assert.equal((online.match(/type="radio"/g)||[]).length,challenge.choices.length);
        assert.equal(problem.includes('<canvas'),kind==='original');
        assert.ok(answer.includes('<b>정답</b>'));
        if (kind==='original') {
          for (const line of q.explanation) assert.ok(answer.includes(YP.escapeHTML(line)));
        } else assert.ok(answer.includes(YP.escapeHTML(challenge.explanation)));
        n++;
      }
    }
  }
  assert.equal(n,748);
});

test('제출 전에는 해설을 숨기고 실패한 저장은 재시도하며 한 번에 한 건만 제출한다',async()=>{
  const data={reports:[report(one)]};
  const item=S.select(data,{type:'similar',count:1})[0];
  const checked={value:item.challenge.correctChoice,focus(){}};
  const fields={querySelector:()=>checked,querySelectorAll:()=>[checked]};
  const button={},feedback={replaceChildren(){this.innerHTML="";}};
  const card={isConnected:true,querySelector:q=>({fieldset:fields,button,'[role="status"]':feedback}[q])};
  let calls=0;
  const ids=[];
  V.bindQuestion(card,item,data,async (d,e,k,c,id)=>{
    ids.push(id);
    calls++;
    assert.equal(d,data);
    assert.deepEqual({...e},{reportToken:data.reports[0].token,questionNo:item.questionNo});
    assert.equal(k,'similar');
    assert.equal(c,checked.value);
    if (calls===1) throw new Error('private error');
    return {correct:true};
  });
  assert.equal(feedback.innerHTML,undefined);
  await button.onclick();
  assert.equal(fields.disabled,false);
  assert.doesNotMatch(feedback.textContent,/private error/);
  assert.equal(feedback.innerHTML,undefined);
  await Promise.all([button.onclick(),button.onclick()]);
  assert.equal(calls,2);
  assert.match(feedback.innerHTML,/정답입니다/);
  assert.equal(fields.disabled,true);
  assert.ok(ids[0]);
  assert.equal(ids[0],ids[1]);
  await button.onclick(); // start a genuine new attempt
  await button.onclick();
  assert.notEqual(ids[1],ids[2]);
});

test('심화 8회 긴 원문은 원본 비율로 A4 본문과 별도 머리말·꼬리말 안에 들어간다',()=>{
  const css=read('learning-sheets.css');
  assert.match(css,/@page ysWorksheet.*size:A4 portrait/);
  const max=Number(css.match(/max-height:(\d+)mm/)[1]);
  const height=Number(css.match(/\.ys-paper main .*?height:(\d+)mm/)[1]);
  const width=Number(css.match(/grid-template-columns:(\d+)mm/)[1]);
  for (const q of YP.getExam(one).questions.slice(5)) {
    const [x,y,w,h]=q.image.crop;
    assert.equal(x+y,0);
    const scale=Math.min(width/w,max/h);
    assert.ok(w*scale > 65 && h*scale+20 < height);
  }
});

test('반별 문제지와 교사용 해설 인쇄 문서는 학생별로 쪽과 번호를 분리하고 자격 정보를 제외한다',async()=>{
  const pages=[];
  const page=()=>{
    const main={children:[],clientHeight:100,clientWidth:100,scrollWidth:100,
      get scrollHeight(){return 48*this.children.length;},
      append(node){
        if(node.parent)node.parent.children=node.parent.children.filter(x=>x!==node);
        this.children.push(node);
        node.parent=this;
      }};
    const footer={};
    return {main,footer,querySelector:sel=>sel==='main'?main:footer};
  };
  const doc={documentElement:{},head:{append:link=>link.onload()},body:{append:p=>pages.push(p)},
    createElement:tag=>tag==='section'?page():{querySelector:()=>null}};
  let prints=0,removals=0;
  const frame={contentDocument:doc,setAttribute(){},remove(){removals++},
    contentWindow:{addEventListener(k,f){this[k]=f;},print(){prints++;this.afterprint();}}};
  context.document={createElement:()=>frame,querySelector:()=>({href:'assets/learning-sheets.css'})};
  context.setTimeout=()=>{};
  const panel={append(){},isConnected:true,getClientRects:()=>[{}]};
  const targets=['첫학생','둘학생'].map((name,i)=>{
    const data={student:{name,studentId:'private-id-'+i},reports:[report(i?two:one)]};
    return {data,items:S.select(data,{count:3,type:'similar'}),ordinal:i+1};
  });
  for(const answer of [false,true]){
    pages.length=0;
    await V.printSheets(panel,targets,answer);
    assert.equal(pages.length,4);
    for(const [i,p] of pages.entries()){
      const html=p.innerHTML+p.main.children.map(x=>x.innerHTML).join('');
      assert.equal(html.includes('첫학생'),i<2);
      assert.equal(html.includes('둘학생'),i>=2);
      assert.doesNotMatch(html,/private-|<input|script>/);
      assert.equal(html.includes('<b>정답</b>'),answer);
      assert.equal(p.footer.textContent,(i%2+1)+' / 2');
    }
  }
  assert.equal(prints,2);
  assert.equal(removals,2);
});
