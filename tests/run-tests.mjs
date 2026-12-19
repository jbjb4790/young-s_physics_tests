import {release} from './fixtures/current-release.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import {fileURLToPath} from "node:url";

const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(here,"..");
const read=(p)=>fs.readFileSync(path.join(root,p),"utf8");
const catalog=JSON.parse(read("site/assets/data/catalog.json"));
const context={window:{YP_CATALOG:catalog,YP_CONFIG:{}},console,TextEncoder,TextDecoder,URL,Blob,crypto:globalThis.crypto,navigator:{},document:{},setTimeout,clearTimeout};
vm.createContext(context);
vm.runInContext(read("site/assets/core.js"),context);
const YP=context.window.YP;

const xlsxContext={console,TextEncoder,TextDecoder,URL,Blob,Response,DecompressionStream,globalThis:null};
xlsxContext.globalThis=xlsxContext;
vm.createContext(xlsxContext);
vm.runInContext(read("site/assets/xlsx-import.js"),xlsxContext);
const YP_XLSX=xlsxContext.YP_XLSX;
const csvContext={console,TextEncoder,TextDecoder,URL,Blob,globalThis:null};
csvContext.globalThis=csvContext;
vm.createContext(csvContext);
vm.runInContext(read("site/assets/csv-import.js"),csvContext);
const YP_CSV=csvContext.YP_CSV;
const mech=YP.getExam("physics1-basic-total-mechanics");
const em=YP.getExam("physics1-basic-total-electromagnetism");
const comprehensive=catalog.exams.filter(e=>e.assessmentType==="comprehensive");
const weekly=catalog.exams.filter(e=>e.assessmentType!=="comprehensive"&&!e.recordOnly);

function pngSize(rel){
  const b=fs.readFileSync(path.join(root,"site",rel));
  assert.equal(b.subarray(1,4).toString(),"PNG");
  return [b.readUInt32BE(16),b.readUInt32BE(20)];
}
function scoreRecord(exam,school,name,values){
  exam=YP.applyExamInputPolicy(exam);
  const inputs=exam.questions.map((q,i)=>String(values?.[i]??(q.inputMode==="points"?q.maxPoints:q.inputMode==="objective-choice"?(Number(q.answerKey)||1):1)));
  return YP.normalizeRecord({examId:exam.examId,courseId:exam.courseId,school,name,resultInputs:inputs,partialModes:Array(inputs.length).fill(false),inputEncoding:YP.usesObjectiveChoiceNumbers(exam)?"objective-choice-v1":""});
}

// Catalog and operating policy

test("카탈로그 스키마 2.0과 48개 평가 및 보관용 1개",()=>{assert.equal(catalog.schemaVersion,"2.0.0");assert.equal(catalog.exams.length,49)});
test("주간 42개(16회·심화4회 구형 포함)와 총괄 6개로 분리",()=>{assert.equal(weekly.length,42);assert.equal(comprehensive.length,6)});
test("물리1 주간 회차는 2~8, 10~16",()=>assert.deepEqual(weekly.filter(e=>e.courseId==="physics1-basic").map(e=>e.round),[2,3,4,5,6,7,8,10,11,12,13,14,15,16,16]));
test("물리1심화 주간 회차는 2~7",()=>assert.deepEqual(weekly.filter(e=>e.courseId==="physics1-advanced").map(e=>e.round),[2,3,4,5,6,7]));
test("물리2 주간 회차는 1~9, 11~15",()=>assert.deepEqual(weekly.filter(e=>e.courseId==="physics2-basic").map(e=>e.round),[1,2,3,4,5,6,7,8,9,11,12,13,14,15]));
test("물리2심화 과정과 총괄 준비 항목이 등록됨",()=>{assert.equal(YP.getCourse("physics2-advanced").courseName,"물리2심화");assert.equal(YP.getExam("physics2-advanced-total").status,"coming-soon")});
test("의도적 제외 회차는 물리1 1·9회, 물리2 10회",()=>{assert.deepEqual(catalog.operatingPolicy.excludedRounds["physics1-basic"],[1,9]);assert.deepEqual(catalog.operatingPolicy.excludedRounds["physics2-basic"],[10]);assert.equal(catalog.exams.some(e=>e.examId==="physics1-basic-r01"),false);assert.equal(catalog.exams.some(e=>e.examId==="physics1-basic-r09"),false);assert.equal(catalog.exams.some(e=>e.examId==="physics2-basic-r10"),false)});
test("총괄평가 연결 범위가 요구사항과 일치",()=>{
  const expected={
    "physics1-basic-total-mechanics":["physics1-basic-r02","physics1-basic-r03","physics1-basic-r04","physics1-basic-r05","physics1-basic-r06","physics1-basic-r07","physics1-basic-r08"],
    "physics1-basic-total-electromagnetism":["physics1-basic-r10","physics1-basic-r11","physics1-basic-r12","physics1-basic-r13","physics1-basic-r14","physics1-basic-r15","physics1-basic-r16","physics1-basic-r16-v2"],
    "physics2-basic-total-mechanics":["physics2-basic-r02","physics2-basic-r03","physics2-basic-r04","physics2-basic-r05","physics2-basic-r06","physics2-basic-r07","physics2-basic-r08","physics2-basic-r09"],
    "physics2-basic-total-electromagnetism":["physics2-basic-r11","physics2-basic-r12","physics2-basic-r13","physics2-basic-r14","physics2-basic-r15"],
    "physics1-advanced-total":["physics1-advanced-r02","physics1-advanced-r03","physics1-advanced-r04","physics1-advanced-r05","physics1-advanced-r06","physics1-advanced-r07"],
    "physics2-advanced-total":["physics2-advanced-r02","physics2-advanced-r03","physics2-advanced-r04","physics2-advanced-r04-v2","physics2-advanced-r05","physics2-advanced-r06","physics2-advanced-r07"]
  };
  for(const [id,ids] of Object.entries(expected))assert.deepEqual(YP.getExam(id).historyExamIds,ids,id);
});
test("현재 자료가 있는 물리1 역학·전자기와 물리2 역학·전자기 총괄이 준비 완료",()=>assert.deepEqual(comprehensive.filter(e=>e.status==="ready").map(e=>e.examId),["physics1-basic-total-mechanics","physics1-basic-total-electromagnetism","physics2-basic-total-mechanics","physics2-basic-total-electromagnetism"]));
test("물리2 일반 총괄 준비 항목은 1~20 선택번호 정책을 예약",()=>comprehensive.filter(e=>e.courseId==="physics2-basic").forEach(e=>{assert.equal(e.inputProfile.objectiveMode,"choice-number");assert.equal(e.inputProfile.objectiveRange,"1-20");assert.equal(e.inputProfile.subjectiveMode,"points")}));
test("물리1심화·물리2심화 총괄은 1~25 전체 선택번호 정책",()=>["physics1-advanced-total","physics2-advanced-total"].forEach(id=>{const e=YP.getExam(id);assert.equal(e.inputProfile.objectiveMode,"choice-number");assert.equal(e.inputProfile.objectiveRange,"1-25");assert.equal(e.inputProfile.subjectiveMode,"none")}));

// Physics 1 weekly rounds 10-16 content

test("물리1 10~16회가 준비 완료 100점 시험으로 등록",()=>{
  for(const round of [10,11,12,13,14,15,16]){const e=YP.getExam(`physics1-basic-r${String(round).padStart(2,"0")}`);assert.equal(e.status,"ready");assert.equal(e.maxScore,100);assert.equal(e.questions.reduce((a,q)=>a+q.maxPoints,0),100);assert.ok(e.pdf.endsWith(`r${round}.pdf`));}
});
test("물리1 10~16회 문항 수는 5·8·7·15·9·8·6",()=>assert.deepEqual([10,11,12,13,14,15,16].map(r=>YP.getExam(`physics1-basic-r${r}`).questionCount),[5,8,7,15,9,8,6]));
test("물리1 10~16회 구형 58문항 유지, 개정 7문항 포함 전체 준비 완료 341문항",()=>{const added=[10,11,12,13,14,15,16].flatMap(r=>YP.getExam(`physics1-basic-r${r}`).questions);assert.equal(added.length,58);assert.equal(catalog.exams.filter(e=>e.status==="ready").flatMap(e=>e.questions||[]).length,release.readyQuestions)});
test("13회 솔레노이드는 A쪽 반시계 전류 조건을 추가해 조건부 해설 공개",()=>{const q=YP.getExam("physics1-basic-r13").questions.find(q=>q.no===7);assert.equal(q.reviewStatus,"corrected");assert.match(q.correctionNote,/원문 미기재/);assert.match(q.answer,/A가 N극/)});
test("새 회차 핵심 정답 검산",()=>{assert.match(YP.getExam("physics1-basic-r10").questions[0].answer,/1\/8/);assert.equal(YP.getExam("physics1-basic-r11").questions[0].answer,"0 N/C");assert.match(YP.getExam("physics1-basic-r12").questions[6].answer,/180 W/);assert.equal(YP.getExam("physics1-basic-r13").questions[8].answer,"5B₀");assert.match(YP.getExam("physics1-basic-r14").questions[6].answer,/f=1\.25 Hz/);assert.match(YP.getExam("physics1-basic-r15").questions[0].answer,/√3:1/);assert.equal(YP.getExam("physics1-basic-r16").questions[1].answer,"② 축소된 똑바로 선 모습")});

test("15회 교정 문항과 굴절 핵심 관계가 반영됨",()=>{
  const e=YP.getExam("physics1-basic-r15");
  assert.equal(e.reviewStatus,"corrected");
  assert.equal(e.questions[3].answer,"자유단 ④, 고정단 ③");
  assert.equal(e.questions[6].answer,"O, X, O, O, O");
  assert.equal(e.questions[7].answer,"f₁=f₂, v₁>v₂");
  assert.match(e.questions[4].correctionNote,/투과파/);
});

test("16회 거울·렌즈 계산 결과와 배점 보완이 반영됨",()=>{
  const e=YP.getExam("physics1-basic-r16");
  assert.equal(e.questions.reduce((a,q)=>a+q.maxPoints,0),100);
  assert.equal(e.questions[1].maxPoints,10);
  assert.match(e.questions[2].answer,/거울 뒤 5 cm/);
  assert.match(e.questions[3].answer,/오른쪽 30 cm/);
  assert.match(e.questions[4].answer,/f=-10 cm/);
  assert.match(e.questions[5].answer,/④/);
});

// Comprehensive assessment scoring

test("각 물리1 총괄은 25문항·100점",()=>[mech,em].forEach(e=>{assert.equal(e.questionCount,25);assert.equal(e.maxScore,100);assert.equal(e.questions.reduce((a,q)=>a+q.maxPoints,0),100)}));
test("물리1 총괄 객관식 40문항은 학생 선택번호, 서술형 10문항은 points",()=>{const qs=[...mech.questions,...em.questions];assert.equal(qs.filter(q=>q.inputMode==="objective-choice").length,40);assert.equal(qs.filter(q=>q.inputMode==="points").length,10)});
test("총괄 객관식은 학생 선택번호를 공식 정답과 비교",()=>{const q=mech.questions[0];assert.equal(q.answerKey,5);const correct=YP.parseQuestionInput("5",q),wrong=YP.parseQuestionInput("1",q);assert.equal(correct.status,"full");assert.equal(correct.score,4);assert.equal(correct.selectedChoice,5);assert.equal(wrong.status,"wrong");assert.equal(wrong.score,0);assert.equal(wrong.selectedChoice,1)});
test("총괄 객관식은 1~5만 허용하고 구형 O/X·0은 호환",()=>{const q=mech.questions[0];assert.equal(YP.parseQuestionInput("6",q).valid,false);assert.equal(YP.parseQuestionInput("P1",q).valid,false);assert.equal(YP.parseQuestionInput("O",q).status,"full");assert.equal(YP.parseQuestionInput("X",q).status,"wrong");assert.equal(YP.parseQuestionInput("0",q).status,"wrong")});
test("총괄 서술형의 1은 만점이 아니라 실제 1점",()=>{const q=mech.questions[20],r=YP.parseQuestionInput("1",q);assert.equal(r.status,"partial");assert.equal(r.score,1)});
test("총괄 서술형 4점은 만점, 4.5점은 차단",()=>{const q=mech.questions[20];assert.equal(YP.parseQuestionInput("4",q).status,"full");assert.equal(YP.parseQuestionInput("4.5",q).valid,false)});
test("총괄 학생 선택번호·서술형 점수 계산",()=>{const correct=mech.questions.slice(0,15).map(q=>String(q.answerKey)),wrong=mech.questions.slice(15,20).map(q=>String(Number(q.answerKey)%5+1)),inputs=[...correct,...wrong,"4","3","2","1","0"],r=YP.calculateResult(mech,inputs,Array(25).fill(false));assert.equal(r.score,70);assert.equal(r.counts.full,16);assert.equal(r.counts.partial,3);assert.equal(r.counts.wrong,6)});
test("심화 총괄 모의 25문항은 21~25번도 점수가 아닌 학생 선택번호",()=>{
  const base=YP.getExam("physics1-advanced-total"),exam=YP.applyExamInputPolicy({...base,status:"ready",questionCount:25,maxScore:100,questions:Array.from({length:25},(_,i)=>({no:i+1,type:i<20?"objective":"subjective",inputMode:i<20?"binary":"points",answerKey:i%5+1,maxPoints:4,unit:"심화",topic:"문항"+(i+1)}))});
  assert.equal(exam.questions.filter(q=>q.inputMode==="objective-choice").length,25);
  assert.ok(exam.questions.every(q=>q.type==="objective"));
  const answers=exam.questions.map(q=>String(q.answerKey)),perfect=YP.calculateResult(exam,answers,Array(25).fill(false));
  assert.equal(perfect.score,100);assert.equal(perfect.counts.full,25);
  const q21=exam.questions[20],r=YP.parseQuestionInput("1",q21);assert.equal(r.selectedChoice,1);assert.equal(r.score,q21.answerKey===1?4:0);assert.notEqual(r.status,"partial");
});

test("물리2심화 총괄도 같은 1~25 선택번호 정책을 사용",()=>{
  const base=YP.getExam("physics2-advanced-total"),exam=YP.applyExamInputPolicy({...base,status:"ready",questionCount:25,maxScore:100,questions:Array.from({length:25},(_,i)=>({no:i+1,type:"objective",answerKey:(i+2)%5+1,maxPoints:4,unit:"물리2심화",topic:"문항"+(i+1)}))});
  assert.equal(YP.objectiveChoiceRange(exam).end,25);assert.ok(exam.questions.every(q=>q.inputMode==="objective-choice"));
});
test("기존 주간 입력의 1·P1 규칙은 유지",()=>{const q={maxPoints:7,inputMode:"achievement"};assert.equal(YP.parseQuestionInput("1",q).score,7);assert.equal(YP.parseQuestionInput("P1",q).score,1);assert.equal(YP.parseQuestionInput("1",q,true).score,1)});
test("탭 붙여넣기에서 빈 셀 위치 보존",()=>assert.deepEqual(Array.from(YP.parseDelimited("1\t\t0\t4")),["1","","0","4"]));

// Comprehensive top-percent standing

test("총괄 상위 비율은 공동 석차를 응시 인원으로 나누어 계산",()=>{
  const s=YP.computeTopStanding(90,[50,60,70,80,90,100,100,90]);
  assert.equal(s.rank,3);assert.equal(s.count,8);assert.equal(s.tied,2);assert.equal(s.topPercent,37.5);assert.equal(s.eligible,true);
});
test("상위 50% 경계는 표시하고 50% 초과는 숨김",()=>{
  const boundary=YP.computeTopStanding(80,[50,60,70,80,90,100]);
  assert.equal(boundary.topPercent,50);assert.equal(boundary.eligible,true);
  assert.equal(YP.computeTopStanding(70,[50,60,70,80,90,100]).eligible,false);
});
test("응시자 1명 또는 빈 점수 목록은 상위 비율을 표시하지 않음",()=>{
  assert.equal(YP.computeTopStanding(100,[100]).eligible,false);assert.equal(YP.computeTopStanding(100,[]),null);
});
test("총괄 첫 화면과 Word는 상위 50% 학생에게만 위치를 표시",()=>{
  const report=read("site/assets/report.js"),docx=read("site/assets/vendor/docx-export.bundle.js");
  assert.match(report,/showStanding=YP\.isComprehensive\(exam\)&&!!standing\?\.eligible/);assert.match(report,/동일 평가 내 위치/);assert.match(report,/공동 /);assert.doesNotMatch(report,/standing\.rank\}위/);
  assert.match(docx,/computeTopStanding/);assert.match(docx,/동일 평가 내 위치/);assert.doesNotMatch(docx,/standing\.rank\}위/);
});

// History linkage and analysis

test("총괄은 같은 과정·학교·이름의 지정 회차만 연결",()=>{
  const current=scoreRecord(mech,"영스고","김물리");
  const r2=scoreRecord(YP.getExam("physics1-basic-r02"),"영스고","김물리");
  const r3=scoreRecord(YP.getExam("physics1-basic-r03"),"영스고","김물리");
  const otherSchool=scoreRecord(YP.getExam("physics1-basic-r04"),"다른고","김물리");
  const otherName=scoreRecord(YP.getExam("physics1-basic-r05"),"영스고","이물리");
  const emRound=scoreRecord(em,"영스고","김물리");
  const linked=YP.getLinkedHistory(mech,current,[r2,r3,otherSchool,otherName,emRound,current]);
  assert.deepEqual(linked.map(r=>r.examId),["physics1-basic-r02","physics1-basic-r03"]);
});
test("학교·이름 정규화는 공백·대소문자·기호 차이를 흡수",()=>assert.equal(YP.studentKey("physics1-basic"," Young-S 고 ","김 물리"),YP.studentKey("physics1-basic","youngs고","김물리")));
test("복습 누적 성취율은 회차 만점으로 가중 계산",()=>{
  const current=scoreRecord(mech,"영스고","김물리");
  const e2=YP.getExam("physics1-basic-r02"),e3=YP.getExam("physics1-basic-r03");
  const r2=scoreRecord(e2,"영스고","김물리",e2.questions.map(()=>1));
  const vals=e3.questions.map((q,i)=>i===0?0:1),r3=scoreRecord(e3,"영스고","김물리",vals);
  const h=YP.computeHistorySummary(mech,current,[r2,r3]);
  assert.equal(h.count,2);assert.equal(h.maxScore,200);assert.equal(h.score,200-e3.questions[0].maxPoints);assert.equal(h.expectedCount,7);
});
test("통합 코멘트에 복습 연결 회차와 총괄-복습 비교가 포함",()=>{const record=scoreRecord(mech,"영스고","김물리"),stats=YP.computeStats(mech,[record]),history={count:3,percent:80};const c=YP.buildComment(mech,record,stats,history);assert.match(c,/연결된 복습 테스트 3회/);assert.match(c,/총괄평가/)});

// Question data and review quality

test("50개 총괄 문항에 답·풀이·공식·실수·루브릭·재도전·동형 문제가 있음",()=>[...mech.questions,...em.questions].forEach(q=>{assert.ok(q.answer);assert.ok(q.explanation.length);assert.ok(q.formulas.length);assert.ok(q.commonMistakes.length);assert.ok(q.rubric.length);assert.ok(q.originalRetry);assert.ok(q.similarProblem?.prompt);assert.ok(q.similarProblem?.answer);assert.ok(q.similarProblem?.explanation)}));
test("모든 총괄 문항 루브릭 합은 4점",()=>[...mech.questions,...em.questions].forEach(q=>assert.equal(q.rubric.reduce((a,r)=>a+Number(r.points),0),4,`Q${q.no} ${q.topic}`)));
test("객관식 정답키는 1~5 중 하나",()=>[...mech.questions.slice(0,20),...em.questions.slice(0,20)].forEach(q=>assert.ok([1,2,3,4,5].includes(q.answerKey),`${q.no}`)));
test("역학 1번은 시간기록계의 실제 이동 방향이 왼쪽이고 정답은 ⑤",()=>{const q=mech.questions[0];assert.equal(q.reviewStatus,"verified");assert.equal(q.answerKey,5);assert.equal(q.answer,"⑤");assert.equal(q.answerKeys,undefined);assert.match(q.explanation.join(" "),/실제 운동 방향.*왼쪽/);assert.match(q.explanation.join(" "),/2 m\/s²/)});
test("역학 19번 단열 팽창의 내부에너지 감소를 교정",()=>{const q=mech.questions[18];assert.equal(q.answerKey,2);assert.equal(q.reviewStatus,"corrected");assert.match(q.explanation.join(" "),/내부 에너지.*감소/)});
test("전자기 5번은 금속 격자 이온 열진동으로 교정",()=>{const q=em.questions[4];assert.equal(q.reviewStatus,"corrected");assert.match(q.correctionNote,/격자 이온/)});
test("전자기 9번 승압 송전은 공식 해설과 일치하여 verified",()=>{const q=em.questions[8];assert.equal(q.reviewStatus,"verified");assert.match(q.explanation.join(" "),/전류는 1\/2배/);assert.match(q.explanation.join(" "),/1\/4배/)});
test("전자기 15번은 진행파 입자속도와 a=-ω²y를 적용",()=>{const q=em.questions[14];assert.equal(q.answerKey,2);assert.match(q.formulas.join(" "),/a_y=-ω²y/)});
test("전자기 서술 21번은 렌즈2 중간상 방향 표현을 교정",()=>{const q=em.questions[20];assert.equal(q.reviewStatus,"corrected");assert.match(q.correctionNote,/m₂=\+2\/3/);assert.match(q.answer,/도립 실상/)});

// Image/document assets

test("총괄 문항 원문 crop은 실제 페이지 이미지 범위 안",()=>[mech,em].forEach(e=>e.questions.forEach(q=>{const rel=e.pages[q.image.page-1];assert.ok(rel,`${e.examId} Q${q.no}`);const [W,H]=pngSize(rel),[x,y,w,h]=q.image.crop;assert.ok(x>=0&&y>=0&&w>0&&h>0&&x+w<=W&&y+h<=H,`${e.examId} Q${q.no}: ${x},${y},${w},${h} / ${W},${H}`)})));
test("원문 시험지·해설지 PDF 4개가 프로젝트에 포함",()=>[mech.pdf,mech.solutionPdf,em.pdf,em.solutionPdf].forEach(rel=>assert.ok(fs.statSync(path.join(root,"site",rel)).size>10000,rel)));

// Physics recalculation spot checks

test("물리 재계산: 역학 7번 예시 가속도 2.5, 장력 22.5",()=>{const M=5,m=3,mu=.2,g=10,a=(m-mu*M)*g/(M+m),T=m*(g-a);assert.equal(a,2.5);assert.equal(T,22.5)});
test("물리 재계산: 역학 23번 v=1, e=5/16, Q=154",()=>{const v=(-4+8)/4,e=(v-(-4))/(10-(-6)),Q=(.5*2*10**2+.5*4*6**2)-(.5*2*4**2+.5*4*v**2);assert.equal(v,1);assert.equal(e,5/16);assert.equal(Q,154)});
test("물리 재계산: 전자기 21번 최종 위치 20/3 cm, 크기 4 cm",()=>{const v1=1/(1/10-1/15),u2=20-v1,v2=1/(1/20-1/u2),m1=-v1/15,m2=-v2/u2;assert.ok(Math.abs(v2-20/3)<1e-10);assert.ok(Math.abs(3*Math.abs(m1*m2)-4)<1e-10)});
test("물리 재계산: 전자기 24번 R=3Ω, 10Ω 전류 0.6A",()=>{const R=3,left=6*R/(6+R),topRight=15*10/(15+10),topI=10/(4+topRight),I10=topI*15/(10+15);assert.equal(left,2);assert.equal(topRight,6);assert.equal(I10,.6)});

// Frontend security and interaction semantics

test("학생 리포트는 원문 답 제출 전 정답·해설을 hidden 처리",()=>{const src=read("site/assets/report.js");assert.match(src,/solution-reveal hidden/);assert.match(src,/답 제출 후 해설 보기/);assert.match(src,/reveal\.classList\.remove\("hidden"\)/)});
test("학생 리포트 문항표에 총괄 객관식 학생 선택번호를 표시",()=>{const src=read("site/assets/report.js");assert.match(src,/function scoringInputLabel/);assert.match(src,/선택 \$\{YP\.choiceLabel\(selected\)\}/);assert.match(src,/record\.resultInputs\?\.\[i\]/)});
test("동형 문제는 원문 제출 전 locked, 동형 제출 후 정답·해설 공개",()=>{const src=read("site/assets/report.js");assert.match(src,/similar-card locked/);assert.match(src,/원문 답을 먼저 제출하면 활성화/);assert.match(src,/동형 답 제출/);assert.match(src,/<b>정답<\/b>/)});
test("확인 필요 문항은 정답 자동 공개를 차단",()=>assert.match(read("site/assets/report.js"),/\["ambiguous","needs-review"\]\.includes\(q\.reviewStatus\)/));
test("학교 미기입은 '미기입'으로 저장하고 한 버튼으로 링크 복사",()=>{const src=read("site/assets/app.js"),html=read("site/index.html"),core=read("site/assets/core.js");assert.doesNotMatch(src,/학교를 반드시 입력/);assert.match(src,/YP\.normalizeSchool\(\$\("school"\)\.value\)/);assert.match(core,/v==="미입력"\|\|v==="미기입"\?"미기입"/);assert.match(html,/미기입 시 자동으로 ‘미기입’/);assert.match(html,/저장·성적 분석·학생 링크 복사/);assert.match(src,/await YP\.copyText\(portal\?portalCopyPayload\(portal/)});
test("빈 학교와 구버전 '미입력' 기록은 '미기입'으로 정규화",()=>{for(const school of ["","미입력","미기입"]){const r=YP.normalizeRecord({examId:mech.examId,name:"학생",school,resultInputs:Array(25).fill("1"),partialModes:Array(25).fill(false)});assert.equal(r.school,"미기입");assert.equal(r.studentKey,YP.studentKey(mech.courseId,"미기입","학생"))}});
test("'미입력'과 '미기입'은 같은 학생 학교 식별값으로 처리",()=>{assert.equal(YP.studentKey(mech.courseId,"미입력","학생"),YP.studentKey(mech.courseId,"미기입","학생"));assert.equal(YP.studentKey(mech.courseId,"","학생"),YP.studentKey(mech.courseId,"미기입","학생"))});
test("교사용 화면은 CSV·Excel 자동 가져오기 모듈과 학생 선택번호 UI를 로드",()=>{const html=read("site/index.html"),app=read("site/assets/app.js");assert.match(html,/accept="[^"]*\.xlsx[^"]*\.csv/);assert.ok(html.indexOf("assets/csv-import.js")<html.indexOf("assets/xlsx-import.js"));assert.ok(html.indexOf("assets/xlsx-import.js")<html.indexOf("assets/app.js"));assert.match(app,/YP_CSV\.importAssessment/);assert.match(app,/YP_XLSX\.importAssessment/);assert.match(app,/객관식 학생 선택번호 1~5/);assert.match(app,/importMode:"upsert"/)});
test("CSV는 성명·학생명·학생 이름·학생 성명·Name을 이름 열로 자동 인식",()=>{
  const headers=["학교","성명","학년","반번호",...Array.from({length:25},(_,i)=>`Q${i+1}`)],row=["","CSV학생","2","1-01",...mech.questions.map(q=>q.inputMode==="points"?"4":String(q.answerKey))],csv=[headers,row].map(r=>r.join(",")).join("\n");
  const result=YP_CSV.importText(csv,mech,{fileName:"성명헤더.csv"});
  assert.equal(result.students.length,1);assert.equal(result.students[0].name,"CSV학생");assert.equal(result.students[0].school,"미기입");assert.equal(result.inputMode,"raw-choice");assert.deepEqual(Array.from(result.students[0].inputs.slice(0,20)),mech.questions.slice(0,20).map(q=>String(q.answerKey)));assert.equal(YP.calculateResult(mech,result.students[0].inputs,result.students[0].partialModes).score,100);
  for(const alias of ["학생명","학생 이름","학생 성명","응시자명","Name","StudentName"]){const aliasCsv=csv.replace("성명",alias),parsed=YP_CSV.importText(aliasCsv,mech);assert.equal(parsed.students[0].name,"CSV학생",alias)}
});

test("CSV는 헤더 앞 안내행·세미콜론·1번 형식 문항 열을 자동 인식",()=>{
  const headers=["학교","학생 이름","학년",...Array.from({length:25},(_,i)=>`${i+1}번`)],row=["","세미콜론학생","2",...mech.questions.map(q=>q.inputMode==="points"?"4":String(q.answerKey))],csv=["Young's Physics 총괄평가 입력","아래부터 학생 데이터",headers.join(";"),row.join(";")].join("\n"),result=YP_CSV.importText(csv,mech);
  assert.equal(result.delimiter,";");assert.equal(result.headerRow,3);assert.equal(result.students[0].name,"세미콜론학생");assert.equal(result.students[0].inputs[0],"5");
});

test("CP949 CSV의 성명 헤더와 한글 학생명을 자동 복원",async()=>{
  const rel="sample-data/물리1_역학총괄_CP949_CSV예시.csv",b=fs.readFileSync(path.join(root,rel)),file={name:"CP949.csv",arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)},result=await YP_CSV.importAssessment(file,mech);
  assert.equal(result.encoding,"CP949/EUC-KR");assert.equal(result.students[0].name,"테스트학생");assert.equal(result.students[0].inputs[0],"5");assert.equal(YP.calculateResult(mech,result.students[0].inputs,result.students[0].partialModes).score,100);
});

test("CSV에 이름 열이 정말 없을 때는 지원 헤더를 구체적으로 안내",()=>{
  const csv=["학교,"+Array.from({length:25},(_,i)=>`Q${i+1}`).join(","),"영스고,"+Array(25).fill("1").join(",")].join("\n");
  assert.throws(()=>YP_CSV.importText(csv,mech),/이름.*성명.*학생명.*학생 이름.*학생 성명.*Name/);
});

test("Excel 레거시 결과표는 공식행을 학생으로 중복 수집하지 않음",()=>{const cell=(value,formula="")=>({value,formula});const rows=[];rows[0]=[cell("이름"),cell("총점"),cell(1),cell(2),cell(3)];rows[1]=[cell("학생A"),cell(12),cell(1),cell(2),cell(3)];rows[2]=[cell("=A2"),cell(12),cell(1),cell(2),cell(3)];rows[2][0].formula="A2";for(let i=3;i<8;i++)rows[i]=[];const sheet={name:"1회",rows,maxRow:7,maxCol:4};const layout=YP_XLSX._test.findLegacyLayout(sheet,{questionCount:3,round:0,shortTitle:"역학 총괄평가"});assert.ok(layout);assert.deepEqual(Array.from(layout.studentRows),[1])});
test("심화 총괄 Excel 정답표 검증은 25번까지 확인",()=>{
  const base=YP.getExam("physics1-advanced-total"),exam=YP.applyExamInputPolicy({...base,questionCount:25,questions:Array.from({length:25},(_,i)=>({no:i+1,type:"objective",answerKey:i%5+1,maxPoints:4}))});
  const sheetKey=exam.questions.map(q=>q.answerKey);sheetKey[24]=sheetKey[24]===5?4:5;
  assert.deepEqual(Array.from(YP_XLSX._test.validateAnswerKey({sheetKey},exam)),[25]);
});
test("심화 총괄 CSV Q1~Q25는 모두 선택번호로 읽고 100점 채점",()=>{
  const base=YP.getExam("physics1-advanced-total"),exam=YP.applyExamInputPolicy({...base,status:"ready",questionCount:25,maxScore:100,questions:Array.from({length:25},(_,i)=>({no:i+1,type:"objective",answerKey:i%5+1,maxPoints:4,unit:"심화",topic:"문항"+(i+1)}))});
  const imported=YP_CSV.importText(read("sample-data/물리1심화_총괄_학생선택번호_입력예시.csv"),exam);
  assert.equal(imported.inputMode,"raw-choice");assert.equal(imported.students.length,1);assert.equal(imported.students[0].inputs.length,25);assert.equal(imported.students[0].inputs[20],"1");
  assert.equal(YP.calculateResult(exam,imported.students[0].inputs,imported.students[0].partialModes).score,100);
});
const uploadedMechanicsExcel="/mnt/data/역학진단고사 v3.xlsx";
(fs.existsSync(uploadedMechanicsExcel)?test:test.skip)("첨부 역학 Excel 179명 자동 해석·학교 미기입·총점 0건 불일치",async()=>{const b=fs.readFileSync(uploadedMechanicsExcel),file={name:"역학진단고사 v3.xlsx",arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)},result=await YP_XLSX.importAssessment(file,mech);assert.equal(result.sheetName,"1회");assert.equal(result.inputMode,"raw-choice");assert.equal(result.students.length,179);assert.equal(result.missingSchool,179);assert.deepEqual(Array.from(result.answerKeyMismatchQuestions),[]);assert.ok(result.students.every(s=>s.school==="미기입"));assert.ok(result.students.some(s=>s.inputs.slice(0,20).some(v=>["2","3","4","5"].includes(String(v)))));assert.ok(result.students.every(s=>s.inputs.slice(0,20).every(v=>v===""||["1","2","3","4","5"].includes(String(v)))));let mismatch=0;for(const student of result.students){const calc=YP.calculateResult(mech,student.inputs,student.partialModes);if(Number.isFinite(student.sourceTotal)&&Math.abs(calc.score-student.sourceTotal)>1e-9)mismatch++}assert.equal(mismatch,0);assert.equal(result.students.at(-1).sourceRow,201)});
test("실제 학생 Excel 원본은 공개 GitHub 프로젝트에 포함하지 않음",()=>{const all=[];function walk(dir){for(const ent of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,ent.name);if(ent.isDirectory())walk(p);else all.push(path.relative(root,p))}}walk(root);assert.equal(all.some(p=>/역학진단고사 v3\.xlsx$/i.test(p)),false)});
test("데모 데이터는 동일 학생의 7개 복습+역학 총괄을 포함",()=>{const data=JSON.parse(read("site/assets/data/demo-data.js").replace(/^window\.YP_DEMO_DATA\s*=\s*/,"").replace(/;\s*$/,"")).reports;assert.equal(data.filter(r=>r.school==="영스고"&&r.name==="김물리").length,8);assert.equal(new Set(data.map(r=>r.token)).size,data.length);assert.equal(new Set(data.map(r=>r.fingerprint)).size,data.length)});
test("데모 API도 historyRecords를 반환",()=>{const src=read("site/assets/api.js");assert.match(src,/historyRecords=YP\.getLinkedHistory/);assert.match(src,/studentKey=YP\.studentKey/)});
test("교사용 API는 form POST 브리지와 공개 GET 진단을 지원",()=>{const src=read("site/assets/api.js");assert.match(src,/YP_API_FORM_RESPONSE/);assert.match(src,/_formPostRequest/);assert.match(src,/_probePublicGet/);assert.match(src,/_probeBridgeCheck/);assert.match(src,/DEPLOYMENT_ACCESS/);assert.match(src,/FORM_BRIDGE_TIMEOUT/)});

// Apps Script schema/migration/security

test("Apps Script에 총괄 메타·InputMode·OriginalRetry·StudentKey 열이 있음",()=>{const src=read("apps-script/Code.gs");for(const term of ["AssessmentType","InputProfileJSON","HistoryExamIdsJSON","HistoryLabel","InputMode","OriginalRetryJSON","StudentKey"])assert.match(src,new RegExp(term))});
test("Apps Script는 기존 헤더 이름으로 행을 재배치해 스키마를 안전 마이그레이션",()=>{const src=read("apps-script/Code.gs");assert.match(src,/function ensureSheetSchema_/);assert.match(src,/currentIndex\[h\]/);assert.match(src,/const remapped = sourceRows\.map/);assert.match(src,/sh\.clearContents\(\)/)});
test("Apps Script 총괄 점수 파서는 InputProfile 범위에 따라 선택번호·binary·points를 구분",()=>{const src=read("apps-script/Code.gs");assert.match(src,/mode==="objective-choice"/);assert.match(src,/function parseQuestionRange_/);assert.match(src,/function objectiveChoiceRange_/);assert.match(src,/InputProfileJSON/);assert.match(src,/range&&Number\.isInteger\(no\)&&no>=range\.start&&no<=range\.end/);assert.match(src,/객관식 선택 번호는 1~5/);assert.match(src,/mode==="binary"/);assert.match(src,/mode==="points"/);assert.match(src,/서술형 점수는 0~/)});
test("Apps Script는 학생 선택번호 인코딩을 RecordJSON에 보존하고 구형 기록을 재계산",()=>{const src=read("apps-script/Code.gs");assert.match(src,/inputEncoding:effectiveEncoding/);assert.match(src,/encoding==="legacy-binary"/);assert.match(src,/existingRecord\.inputEncoding\|\|"legacy-binary"/);assert.match(src,/selectedChoice:n,answerKey:key/)});
test("Apps Script는 JSON POST·form POST·레거시 HtmlService 브리지에 공통 API 디스패처를 사용",()=>{const src=read("apps-script/Code.gs");assert.match(src,/function dispatchApiRequest_/);assert.match(src,/function apiBridge\(request\)/);assert.match(src,/function handleFormPostBridge_/);assert.match(src,/return jsonOutput_\(dispatchApiRequest_\(parseBody_\(e\)\)\)/);assert.match(src,/function apiErrorObject_/)});
test("Apps Script 일괄 저장은 단일 시트 쓰기와 동일 학생 upsert를 사용",()=>{const src=read("apps-script/Code.gs");assert.match(src,/API_VERSION = "3\.3\.0-hosted-parent-bridge"/);assert.match(src,/function calculateScoringFromQuestions_/);assert.match(src,/function reportIdentityKey_/);assert.match(src,/String\(input\.importMode\|\|"upsert"\)==="upsert"/);assert.match(src,/sh\.getRange\(2,1,data\.length,headers\.length\)\.setValues\(data\)/);assert.match(src,/savedCount:saved\.length/);assert.doesNotMatch(src,/saved\.push\(saveReport_\(r\)\.record\)/)});
test("Apps Script는 학교 빈칸·구버전 표기를 '미기입'으로 정규화",()=>{const src=read("apps-script/Code.gs");assert.match(src,/function normalizeSchool_/);assert.match(src,/school==="미입력"\|\|school==="미기입" \? "미기입"/);assert.match(src,/const school=normalizeSchool_\(input\.school\)/);assert.match(src,/const rawSchool=String\(row\.School\|\|""\)\.trim\(\),school=normalizeSchool_\(rawSchool\)/);assert.match(src,/function migrateSchoolLabels_/);assert.match(src,/학교 미기입 표기 정리/)});
test("Apps Script 학생 연결키는 과정·학교·이름 SHA-256",()=>{const src=read("apps-script/Code.gs");assert.match(src,/function makeStudentKey_/);assert.match(src,/DigestAlgorithm\.SHA_256/);assert.match(src,/normalizeIdentity_\(school/)});
test("Apps Script 결과 링크는 토큰·지문·학생 식별 다이제스트를 모두 검증",()=>{const src=read("apps-script/Code.gs");assert.match(src,/constantTimeEqual_\(String\(row\.Fingerprint\|\|""\),String\(fp\)\)/);assert.match(src,/makeFingerprint_/);assert.match(src,/makeIdentityDigest_/);assert.match(src,/학생 식별 정보 무결성 검증/)});
test("Apps Script 재계산 핵심 열 위치는 StudentId 추가 후에도 유지",()=>{const src=read("apps-script/Code.gs");assert.match(src,/getRange\(i\+2,14\).*calc\.scoring/);assert.match(src,/getRange\(i\+2,15\).*record/);assert.match(src,/getRange\(i\+2,17\).*new Date/)});

// Actual OOXML Word generation

test("Word 모듈은 통합 분석·내부 media·실제 OOXML DOCX를 생성",()=>{const src=read("site/assets/vendor/docx-export.bundle.js");assert.match(src,/application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document/);assert.match(src,/word\/media\//);assert.match(src,/기존 복습 테스트와 총괄평가 통합 분석/);assert.match(src,/historyTrendChart/);assert.match(src,/w:pgSz w:w="11906" w:h="16838"/);assert.doesNotMatch(src,/TargetMode="External"/);assert.doesNotMatch(src,/\.doc["']/)});
test("Word 모듈 실제 생성 smoke: ZIP·통합 표·내장 로고",async()=>{
  const source=read("site/assets/vendor/docx-export.bundle.js"),logo=fs.readFileSync(path.join(root,"site/assets/images/logo.png"));let captured=null;
  const exam={title:"물리1 역학 총괄평가",shortTitle:"역학 총괄평가",assessmentType:"comprehensive",historyLabel:"물리1 2~8회 복습 테스트",courseId:"physics1-basic",round:0,reviewStatus:"corrected",maxScore:100,
    coreNote:{summary:"역학 통합",concepts:["개념"],formulas:["ΣF=ma"],mistakes:["부호"],checklist:["단위"]},questions:[{no:1,maxPoints:100,type:"objective",unit:"힘과 운동",topic:"뉴턴 법칙",reviewStatus:"verified",rubric:[{criterion:"정답",points:100}],explanation:["알짜힘을 구한다."],formulas:["ΣF=ma"],commonMistakes:["방향"],answer:"③",similarProblem:{prompt:"동형 문제"},image:{page:1,crop:[0,0,1,1]}}],pages:["x.png"]};
  const record={name:"테스트학생",school:"테스트고",grade:"2",classNo:"1",score:100,maxScore:100,percent:100,scoring:[{status:"full",score:100}]};
  const stats={average:80,averagePercent:80,count:2,median:80,highest:100,perQuestion:[{average:80}],units:[{unit:"힘과 운동",averagePercent:80}],scoreList:[80,100]};
  const history={count:2,expectedCount:7,score:170,maxScore:200,percent:85,trend:[{label:"2회",score:80,maxScore:100,percent:80},{label:"3회",score:90,maxScore:100,percent:90}],units:[{unit:"힘과 운동",score:85,maxPoints:100,percent:85,level:"강점"}]};
  const YP2={loadImage:async()=>({naturalWidth:256,naturalHeight:160}),dataURLToUint8:()=>new Uint8Array(),roundLabel:()=>"물리1 · 역학 총괄평가",formatNumber:n=>String(n),isComprehensive:e=>e.assessmentType==="comprehensive",computeTopStanding:()=>({eligible:true,label:"상위 50%",rank:1,count:2,total:2,tied:1}),buildComment:()=>"통합 분석 코멘트",computeStudentUnits:()=>[{unit:"힘과 운동",percent:100,score:100,maxPoints:100,averagePercent:80,level:"강점"}],statusLabel:s=>s==="full"?"만점":s,reviewLabel:()=>"교정 적용",cropDataURL:async()=>"data:image/png;base64,",downloadBlob:(blob,name)=>{captured={blob,name}}};
  const ctx={console,TextEncoder,TextDecoder,Blob,Uint8Array,Date,Math,window:{},YP:YP2,document:{getElementById:()=>null},fetch:async()=>({ok:true,arrayBuffer:async()=>logo.buffer.slice(logo.byteOffset,logo.byteOffset+logo.byteLength)})};ctx.window=ctx;vm.createContext(ctx);vm.runInContext(source,ctx);
  await ctx.YoungsDocx.exportReport({exam,record,stats,history});assert.ok(captured);const buf=Buffer.from(await captured.blob.arrayBuffer()),txt=buf.toString("utf8");assert.equal(buf.subarray(0,4).toString("hex"),"504b0304");assert.match(txt,/word\/media\/image1\.png/);assert.match(txt,/복습·총괄 통합 성적 리포트/);assert.match(txt,/물리1 2~8회 복습 테스트/);assert.match(txt,/상위 50%/);assert.match(txt,/테스트학생/);assert.doesNotMatch(txt,/TargetMode="External"/);
});

// Secure automatic cross-device connection and deployment

test("GitHub Pages workflow uses current official Pages actions",()=>{
  const src=read(".github/workflows/pages.yml");
  assert.match(src,/actions\/checkout@v6/);
  assert.match(src,/actions\/configure-pages@v6/);
  assert.match(src,/actions\/upload-pages-artifact@v5/);
  assert.match(src,/actions\/deploy-pages@v5/);
});

test("GitHub Pages workflow injects YP_API_URL and accepts legacy variable",()=>{
  const src=read(".github/workflows/pages.yml");
  assert.match(src,/vars\.YP_API_URL/);
  assert.match(src,/vars\.APPS_SCRIPT_URL/);
  assert.match(src,/runtime-config\.js/);
  assert.match(src,/script\.google\.com\/macros\/s\//);
  assert.match(src,/PIN·세션·WRITE_KEY는 포함하지 않습니다/);
});

test("GitHub Pages workflow는 학생 통합 portal.html까지 배포 파일로 검증",()=>{
  const src=read(".github/workflows/pages.yml");
  assert.match(src,/test -f site\/portal\.html/);
  assert.match(src,/3\.6\.0-class-roster-record-manager/);
  assert.match(src,/3\.3\.0-hosted-parent-bridge/);
});

test("GitHub Pages workflow는 외부 Apps Script curl 검사로 정적 배포를 차단하지 않음",()=>{
  const src=read(".github/workflows/pages.yml");
  assert.doesNotMatch(src,/curl -sS/);
  assert.doesNotMatch(src,/__ypTransport=form-post/);
  assert.doesNotMatch(src,/PAGES_ADMIN_TOKEN/);
  assert.match(src,/Settings → Pages → Build and deployment → Source/);
});

test("index와 report가 runtime config를 config보다 먼저 로드",()=>{
  for(const rel of ["site/index.html","site/report.html"]){
    const src=read(rel),runtime=src.indexOf('assets/runtime-config.js'),config=src.indexOf('assets/config.js');
    assert.ok(runtime>=0&&config>runtime,rel);
  }
});

test("공개 runtime config에는 URL 자리만 있고 인증 비밀값은 없음",()=>{
  const src=read("site/assets/runtime-config.js");
  assert.match(src,/apiUrl:\s*""/);
  assert.doesNotMatch(src,/teacherPin\s*:/i);
  assert.doesNotMatch(src,/sessionToken\s*:/i);
  assert.doesNotMatch(src,/writeKey\s*:/i);
});

test("교사용 프론트엔드는 PIN 로그인·90일 세션·1회용 새 컴퓨터 링크를 사용",()=>{
  const api=read("site/assets/api.js"),app=read("site/assets/app.js"),html=read("site/index.html");
  assert.match(api,/teacherLogin/);
  assert.match(api,/claimDevice/);
  assert.match(api,/sessionStatus/);
  assert.match(api,/createDeviceSetupToken/);
  assert.match(app,/teacher-setup=/);
  assert.match(app,/새 컴퓨터 연결 링크/);
  assert.match(html,/교사 PIN/);
  assert.match(html,/10분 동안 한 번만/);
  assert.doesNotMatch(html,/id="writeKeyInput"/);
});

test("교사용 API는 CORS fetch 대신 hidden form POST 응답 브리지를 사용",()=>{
  const api=read("site/assets/api.js"),server=read("apps-script/Code.gs");
  assert.match(api,/__ypTransport/);
  assert.match(api,/_formPostRequest/);
  assert.match(api,/YP_API_FORM_RESPONSE/);
  assert.match(api,/form\.submit\(\)/);
  assert.match(server,/function handleFormPostBridge_/);
  assert.match(server,/function formPostBridgeHtml_/);
  assert.match(server,/window\.top/);
  assert.match(server,/setXFrameOptionsMode\(HtmlService\.XFrameOptionsMode\.ALLOWALL\)/);
  assert.match(server,/function apiBridge\(request\)/); // 구버전 호환
});

test("hidden form POST 브리지 런타임 smoke: 응답 postMessage를 받아 bootstrap 완료",async()=>{
  const listeners={};
  const store=new Map();
  const localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
  const body={appendChild() {}};
  const document={body,createElement(tag){
    const el={tagName:String(tag).toUpperCase(),children:[],style:{},setAttribute(){},appendChild(child){this.children.push(child)},remove(){this.removed=true}};
    if(tag==="form")el.submit=function(){
      const fields=Object.fromEntries(this.children.map(x=>[x.name,x.value]));
      setTimeout(()=>listeners.message({
        origin:new URL(this.action).origin,
        data:{type:"YP_API_FORM_RESPONSE",channel:fields.channel,id:fields.id,result:{ok:true,apiVersion:"mock",teacherPinConfigured:true}}
      }),0);
    };
    return el;
  }};
  const YP0={config:{apiUrl:"http://127.0.0.1:9876/exec",demoMode:false,sessionStorage:"s",sessionMetaStorage:"m",cachePrefix:"t_",buildVersion:"test"}};
  const window0={YP:YP0,addEventListener:(name,fn)=>{listeners[name]=fn}};
  const ctx={window:window0,YP:YP0,document,localStorage,navigator:{platform:"test",userAgent:"test"},location:{origin:"http://127.0.0.1:8080"},URL,crypto:globalThis.crypto,setTimeout,clearTimeout,TextEncoder,Blob,console};
  vm.createContext(ctx);vm.runInContext(read("site/assets/api.js"),ctx);
  const result=await ctx.window.YP_API.bootstrap();
  assert.equal(result.ok,true);assert.equal(result.teacherPinConfigured,true);
});




test("form POST 브리지는 origin·채널·요청 ID를 검증하고 허용 origin 오류를 상세 반환",()=>{
  const api=read("site/assets/api.js"),server=read("apps-script/Code.gs");
  assert.match(server,/function normalizeBridgeOriginInput_/);
  assert.match(server,/function validateBridgeRequestId_/);
  assert.match(server,/BRIDGE_ORIGIN_DENIED/);
  assert.match(server,/allowedOrigins/);
  assert.match(api,/bridgeCheck/);
  assert.match(api,/setSiteOrigins\(\)/);
  assert.match(api,/_trustedAppsScriptMessageOrigin/);
});


test("직접 연 GitHub Pages는 Apps Script 상위 보안 페이지로 자동 전환",()=>{
  const launch=read("site/assets/launch.js"),index=read("site/index.html"),report=read("site/report.html");
  assert.match(launch,/view","host"/);
  assert.match(launch,/site\.toString\(\)/);
  assert.match(launch,/ypEmbedded/);
  assert.match(index,/assets\/launch\.js/);
  assert.match(report,/assets\/launch\.js/);
});

test("Apps Script 상위 보안 페이지가 GitHub 자식 앱 요청을 google.script.run으로 중계",()=>{
  const api=read("site/assets/api.js"),server=read("apps-script/Code.gs");
  assert.match(api,/YP_HOST_BRIDGE_HELLO/);
  assert.match(api,/YP_HOST_BRIDGE_REQUEST/);
  assert.match(api,/YP_HOST_BRIDGE_RESPONSE/);
  assert.match(api,/_hostRequest/);
  assert.match(server,/function hostedBridgeShell_/);
  assert.match(server,/view === "host"/);
  assert.match(server,/google\.script\.run/);
  assert.match(server,/YP_HOST_BRIDGE_READY/);
});


test("Apps Script 상위 보안 브리지 런타임 smoke: bootstrap 응답",async()=>{
  const listeners={};
  const store=new Map();
  const localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
  let parent;
  const window0={
    YP_HOSTED_BRIDGE:{enabled:true,channel:"hostchannel1234567890"},
    addEventListener:(name,fn)=>{listeners[name]=fn}
  };
  parent={postMessage(message){
    if(message.type==="YP_HOST_BRIDGE_HELLO")setTimeout(()=>listeners.message({origin:"https://script.googleusercontent.com",source:parent,data:{type:"YP_HOST_BRIDGE_READY",channel:message.channel,apiVersion:"3.3.0-hosted-parent-bridge"}}),0);
    if(message.type==="YP_HOST_BRIDGE_REQUEST")setTimeout(()=>listeners.message({origin:"https://script.googleusercontent.com",source:parent,data:{type:"YP_HOST_BRIDGE_RESPONSE",channel:message.channel,id:message.id,result:{ok:true,apiVersion:"3.3.0-hosted-parent-bridge",teacherPinConfigured:true}}}),0);
  }};
  window0.parent=parent;
  const YP0={config:{apiUrl:"https://script.google.com/macros/s/testDeployment123/exec",demoMode:false,sessionStorage:"s",sessionMetaStorage:"m",cachePrefix:"t_",buildVersion:"3.3.0-hosted-parent-bridge"}};
  window0.YP=YP0;
  const ctx={window:window0,YP:YP0,document:{},localStorage,navigator:{platform:"test",userAgent:"test"},location:{origin:"https://teacher.github.io",protocol:"https:",hostname:"teacher.github.io",search:"?ypEmbedded=1&ypBridgeChannel=hostchannel1234567890"},URL,crypto:globalThis.crypto,setTimeout,clearTimeout,setInterval,clearInterval,TextEncoder,Blob,console};
  vm.createContext(ctx);vm.runInContext(read("site/assets/api.js"),ctx);
  const result=await ctx.window.YP_API.bootstrap();
  assert.equal(result.ok,true);assert.equal(result.teacherPinConfigured,true);
});

test("Apps Script는 설치·PIN·서명 세션·1회용 토큰 API를 제공",()=>{
  const src=read("apps-script/Code.gs");
  for(const term of ["installYoungsPhysics","teacherLogin","claimDevice","sessionStatus","createDeviceSetupToken","TEACHER_PIN_HASH","SESSION_SECRET","AUTH_EPOCH"])assert.match(src,new RegExp(term));
  assert.match(src,/DEFAULT_SESSION_TTL_DAYS = 90/);
  assert.match(src,/DEFAULT_SETUP_TOKEN_TTL_MINUTES = 10/);
  assert.match(src,/clearDeviceSetupToken_\(\);\s*return createSessionResponse_/);
});

test("Apps Script Spreadsheet 메뉴에서 설치·PIN·세션 관리 가능",()=>{
  const src=read("apps-script/Code.gs");
  assert.match(src,/function onOpen\(\)/);
  assert.match(src,/설치·시트 초기화/);
  assert.match(src,/무작위 교사 PIN 재발급/);
  assert.match(src,/모든 교사 기기 세션 해제/);
});

test("Apps Script manifest는 Sheets와 container UI 최소 권한을 선언",()=>{
  const manifest=JSON.parse(read("apps-script/appsscript.json"));
  assert.deepEqual(manifest.oauthScopes,[
    "https://www.googleapis.com/auth/spreadsheets",
    "https://www.googleapis.com/auth/script.container.ui"
  ]);
});

test("설치 문서는 Pages 404 해결과 YP_API_URL 자동 연결 절차를 포함",()=>{
  const src=read("INSTALL_KO.md");
  assert.match(src,/Get Pages site failed: Not Found/);
  assert.match(src,/Source[\s\S]*GitHub Actions/);
  assert.match(src,/YP_API_URL/);
  assert.match(src,/installYoungsPhysics/);
  assert.match(src,/새 컴퓨터 연결 링크/);
  assert.doesNotMatch(src,/Apps Script `\/exec` URL과 WRITE_KEY를 입력/);
});


test("교사용 화면은 탭·창 복귀와 네트워크 재연결 시 학생 기록을 자동 갱신",()=>{
  const app=read("site/assets/app.js");
  assert.match(app,/function refreshWhenActive/);
  assert.match(app,/addEventListener\(\"focus\"/);
  assert.match(app,/addEventListener\(\"pageshow\"/);
  assert.match(app,/addEventListener\(\"online\"/);
  assert.match(app,/visibilitychange/);
  assert.match(app,/refreshReports\(\)/);
});


test("성적표 링크는 토큰·지문과 함께 생성 당시 Apps Script /exec 주소·서버 식별자를 고정",()=>{
  const app=read("site/assets/app.js");
  assert.match(app,/params\.set\("api",api\)/);
  assert.match(app,/params\.set\("sid",String\(serverInstanceId\)\)/);
  assert.match(app,/serverInstanceId=state\.serverInstanceId/);
});

test("성적표 페이지는 링크의 /exec 주소를 배포 runtime 주소보다 우선 사용",()=>{
  const config=read("site/assets/config.js");
  assert.match(config,/const apiUrl=linkUrl\|\|runtimeUrl/);
  assert.match(config,/isPublicStudentPage/);
  assert.match(config,/student-link/);
  assert.match(config,/\(\?:report\|portal\)/);
  assert.match(config,/script\\\.google\\\.com/);
});

test("Apps Script는 토큰 열·A열·RecordJSON을 조회하고 저장소 진단·복구 함수를 제공",()=>{
  const src=read("apps-script/Code.gs");
  assert.match(src,/function findReportRowByToken_/);
  assert.match(src,/mode:"column-a"/);
  assert.match(src,/mode:"record-json"/);
  assert.match(src,/function diagnoseReportStorage/);
  assert.match(src,/function repairReportStorage/);
  assert.match(src,/serverInstanceId:getServerInstanceId_\(\)/);
});

test("form POST 응답은 Apps Script의 중첩 IFRAME source와 무관하게 채널·origin으로 안전하게 완료",async()=>{
  const listeners={};
  const store=new Map();
  const localStorageMock={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
  const ypConfig={apiUrl:"https://script.google.com/macros/s/testDeployment123/exec",demoMode:false,sessionStorage:"s",sessionMetaStorage:"m",cachePrefix:"t_"};
  const apiCtx={
    console,URL,TextEncoder,crypto:globalThis.crypto,setTimeout,clearTimeout,
    navigator:{platform:"test",userAgent:"test"},location:{origin:"https://teacher.github.io",protocol:"https:",hostname:"teacher.github.io"},
    localStorage:localStorageMock,
    window:{YP:{config:ypConfig},addEventListener:(type,fn)=>{listeners[type]=fn}},
    YP:{config:ypConfig},
    document:{}
  };
  apiCtx.window.window=apiCtx.window;
  vm.createContext(apiCtx);
  vm.runInContext(read("site/assets/api.js"),apiCtx);
  const api=apiCtx.window.YP_API;
  let cleaned=0;
  const resultPromise=new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error("timeout")),1000);
    api.bridgePending.set("req1",{resolve,reject,timer,action:"ping",channel:"channel1234567890",frame:{remove(){cleaned++}},form:{remove(){cleaned++}}});
  });
  listeners.message({
    origin:"https://script.googleusercontent.com",
    source:{nested:true},
    data:{type:"YP_API_FORM_RESPONSE",id:"req1",channel:"channel1234567890",result:{ok:true,apiVersion:"3.3.0-hosted-parent-bridge"}}
  });
  const result=await resultPromise;
  assert.equal(result.ok,true);
  assert.equal(result.apiVersion,"3.3.0-hosted-parent-bridge");
  assert.equal(cleaned,2);
  assert.equal(api.bridgePending.size,0);
});

test("Apps Script form POST handler는 정의되지 않은 origin helper를 참조하지 않음",()=>{
  const src=read("apps-script/Code.gs");
  assert.doesNotMatch(src,/normalizeBridgeOrigin_\(/);
  assert.match(src,/normalizeBridgeOriginInput_\(rawOrigin\)/);
});

// v3.6.0 class roster quick entry, record management, hidden weighted cumulative percent

test("v3.6.2는 반별 학생 기능과 물리1 15·16회를 유지하며 물리2 역학 총괄을 추가",()=>{
  assert.equal(catalog.featureVersion,release.featureVersion);
  assert.equal(JSON.parse(read("package.json")).version,release.version);
});

test("학생 통합 포털 페이지와 네 개의 학부모 탭이 존재",()=>{
  const html=read("site/portal.html"),js=read("site/assets/portal.js");
  assert.match(html,/학생 통합 학습 페이지/);
  for(const tab of ["overview","weekly","comprehensive","wrong"])assert.match(html,new RegExp(`data-portal-tab="${tab}"`));
  assert.match(js,/portalDetail/);
  assert.match(js,/renderOverview/);
  assert.match(js,/renderAssessmentList/);
  assert.match(js,/renderWrongLearning/);
});

test("학생 통합 포털은 영구 토큰으로 누적 목록을 받고 선택 시험 상세를 같은 페이지에 표시",()=>{
  const js=read("site/assets/portal.js"),api=read("site/assets/api.js");
  assert.match(js,/YP_API\.getStudentPortal\(state\.token,state\.fp\)/);
  assert.match(js,/YP_API\.getStudentExamDetail/);
  assert.match(js,/portalDetail/);
  assert.match(read("apps-script/Code.gs"),/PORTAL_REPORT_MISMATCH|이 학생 통합 페이지에 속하지/);
  assert.match(api,/getStudentPortal/);
  assert.match(api,/getStudentExamDetail/);
});

test("교사용 홈페이지는 기존 학생 선택과 학생별 영구 링크 복사 UI를 제공",()=>{
  const html=read("site/index.html"),app=read("site/assets/app.js");
  assert.match(html,/studentProfileSelect/);
  assert.match(html,/newStudentBtn/);
  assert.match(html,/studentPortalsBody/);
  assert.match(app,/function portalURL/);
  assert.match(app,/studentPortal/);
  assert.match(app,/직접 링크 복사/);
  assert.match(app,/forceNewStudent/);
});

test("Apps Script는 Students 원장과 Reports StudentId를 사용해 한 학생의 모든 시험을 연결",()=>{
  const src=read("apps-script/Code.gs");
  assert.match(src,/STUDENTS:\s*"Students"/);
  assert.match(src,/Students:\s*\["StudentId","PortalToken","PortalFingerprint"/);
  assert.match(src,/Reports:\s*\[[^\]]*"StudentId"/);
  assert.match(src,/function resolveStudentProfileInStore_/);
  assert.match(src,/function listStudentReportRecords_/);
  assert.match(src,/function buildStudentPortalData_/);
  assert.match(src,/function getStudentPortal_/);
  assert.match(src,/function getStudentExamDetail_/);
});

test("학생 포털 토큰·지문·학생 식별정보를 서버에서 함께 검증",()=>{
  const src=read("apps-script/Code.gs");
  const start=src.indexOf("function findStudentProfileByPortal_"),end=src.indexOf("function buildStudentPortalData_",start),block=src.slice(start,end);
  assert.match(block,/PortalFingerprint/);
  assert.match(block,/constantTimeEqual_/);
  assert.match(block,/makeStudentPortalFingerprint_/);
  assert.match(block,/makeStudentProfileDigest_/);
  assert.match(block,/PORTAL_IDENTITY_INTEGRITY/);
  assert.match(src,/PORTAL_REPORT_MISMATCH/);
});

test("기존 시험별 성적표 링크를 유지하면서 저장 응답에 학생 영구 포털을 추가",()=>{
  const src=read("apps-script/Code.gs"),app=read("site/assets/app.js");
  assert.match(src,/return \{ok:true,record:record,stats:stats,historyRecords:[^;]*studentPortal:/);
  assert.match(src,/portalToken:profile\.PortalToken/);
  assert.match(app,/portal\?portalURL\(portal/);
  assert.match(app,/reportURL\(data\.record\.token/);
  assert.match(app,/개별 성적표/);
});

test("기존 Reports를 학생 통합 프로필로 분할 마이그레이션하고 진단할 수 있음",()=>{
  const src=read("apps-script/Code.gs");
  assert.match(src,/function migrateStudentPortals_/);
  assert.match(src,/STUDENT_PORTAL_MIGRATION_NEXT_ROW/);
  assert.match(src,/STUDENT_PORTAL_MIGRATION_COMPLETE/);
  assert.match(src,/function diagnoseStudentPortals/);
  assert.match(src,/reportsWithoutStudentId/);
});

test("학생 누적 분석은 주간·총괄을 분리하되 가중 누적 성취율 수치를 공개하지 않음",()=>{
  const weeklyExam=YP.getExam("physics1-basic-r02"),a=scoreRecord(weeklyExam,"영스고","누적학생"),b=scoreRecord(mech,"영스고","누적학생");
  a.token="r_week";a.updatedAt="2026-08-01T00:00:00.000Z";b.token="r_total";b.updatedAt="2026-08-02T00:00:00.000Z";
  const summary=YP.computeStudentPortalCumulative([a,b]);
  assert.equal(summary.cumulative.testCount,2);
  assert.equal(summary.cumulative.weeklyCount,1);
  assert.equal(summary.cumulative.comprehensiveCount,1);
  assert.equal(Object.prototype.hasOwnProperty.call(summary.cumulative,"weightedPercent"),false);
  assert.equal(Object.prototype.hasOwnProperty.call(summary.cumulative,"totalScore"),false);
  assert.equal(Object.prototype.hasOwnProperty.call(summary.cumulative,"totalMaxScore"),false);
  assert.equal(summary.reports[0].reportToken,"r_total");
});

test("설정과 상위 브리지는 report.html과 portal.html을 모두 공개 학생 페이지로 인식",()=>{
  const config=read("site/assets/config.js"),launch=read("site/assets/launch.js");
  assert.match(config,/\(\?:report\|portal\)\\\.html/);
  assert.match(config,/portalPage:\s*"portal.html"/);
  assert.match(launch,/report\|portal/);
});

test("준비 완료 341문항의 원문 재도전은 모두 보기 선택 방식",()=>{
  const readyQuestions=catalog.exams.filter(e=>e.status==="ready").flatMap(e=>e.questions||[]);
  assert.equal(readyQuestions.length,release.readyQuestions);
  readyQuestions.forEach(q=>{
    const r=q.originalRetry||{};
    assert.equal(r.inputMode,"choice",`원문 ${q.no}`);
    assert.ok(Array.isArray(r.choices)&&[4,5].includes(r.choices.length),`원문 ${q.no}`);
    assert.ok(Number.isInteger(Number(r.correctChoice))&&Number(r.correctChoice)>=1&&Number(r.correctChoice)<=r.choices.length,`원문 ${q.no}`);
    assert.equal(new Set(r.choices.map(x=>String(x).trim().toLowerCase())).size,r.choices.length,`원문 보기 중복 ${q.no}`);
  });
});

test("준비 완료 341문항의 동형 문제도 모두 보기 선택 방식",()=>{
  const readyQuestions=catalog.exams.filter(e=>e.status==="ready").flatMap(e=>e.questions||[]);
  readyQuestions.forEach(q=>{
    const r=q.similarProblem||{};
    assert.equal(r.inputMode,"choice",`동형 ${q.no}`);
    assert.ok(Array.isArray(r.choices)&&[4,5].includes(r.choices.length),`동형 ${q.no}`);
    assert.ok(Number.isInteger(Number(r.correctChoice))&&Number(r.correctChoice)>=1&&Number(r.correctChoice)<=r.choices.length,`동형 ${q.no}`);
    assert.equal(new Set(r.choices.map(x=>String(x).trim().toLowerCase())).size,r.choices.length,`동형 보기 중복 ${q.no}`);
  });
});

test("문자열 입력 대상 261문항도 자유 입력 없이 정답 보기 선택",()=>{
  const qs=catalog.exams.filter(e=>e.status==="ready").flatMap(e=>e.questions||[]).filter(q=>q.type!=="objective"||q.answerKey==null);
  assert.equal(qs.length,release.nonChoiceQuestions);
  qs.forEach(q=>{assert.equal(q.originalRetry.inputMode,"choice");assert.ok([4,5].includes(q.originalRetry.choices.length));assert.equal(q.similarProblem.inputMode,"choice")});
});

test("학생 리포트는 원문·동형을 ①~⑤ 라디오 카드로만 제출",()=>{
  const src=read("site/assets/report.js");
  assert.match(src,/retry-choice-grid/);
  assert.match(src,/type=\"radio\"/);
  assert.match(src,/원문 문제를 객관식으로 다시 풀기/);
  assert.match(src,/동형 문제도 객관식으로 풀기/);
  assert.match(src,/YP\.checkChoiceAnswer\(value,config\)/);
  assert.doesNotMatch(src,/<select id=\"originalInput/);
  assert.doesNotMatch(src,/<select id=\"similarInput/);
  assert.doesNotMatch(src,/답 또는 풀이 결과 입력/);
});


test("단답형·서술형 259문항의 원문과 동형 문제도 모두 4지·5지 객관식",()=>{
  const qs=catalog.exams.filter(e=>e.status==="ready").flatMap(e=>e.questions||[]).filter(q=>q.type==="subjective");
  assert.equal(qs.length,release.subjectiveQuestions);
  for(const q of qs)for(const key of ["originalRetry","similarProblem"]){
    const c=q[key];assert.equal(c.inputMode,"choice");assert.ok([4,5].includes(c.choices.length));assert.ok(c.correctChoice>=1&&c.correctChoice<=c.choices.length);
  }
});

test("정답 관리 화면은 재도전 보기를 4개 또는 5개로 제한",()=>{
  const src=read("site/assets/app.js");
  assert.match(src,/\!\[4,5\]\.includes\(choices\.length\)/);
  assert.match(src,/보기는 4개 또는 5개여야 합니다/);
  assert.match(src,/4지·5지 객관식 보기/);
});

test("객관식 재도전 CSS는 선택·정답·오답 상태와 모바일 1열을 제공",()=>{
  const css=read("site/assets/styles.css");
  assert.match(css,/\.retry-choice-option\.is-correct/);
  assert.match(css,/\.retry-choice-option\.is-wrong/);
  assert.match(css,/@media\(max-width:720px\)/);
  assert.match(css,/\.retry-choice-grid\{grid-template-columns:1fr\}/);
});

test("교사용 홈페이지에 시험 정답·보기 관리 UI와 저장 동작이 있음",()=>{
  const html=read("site/index.html"),app=read("site/assets/app.js"),api=read("site/assets/api.js");
  assert.match(html,/id="answerManager"/);
  assert.match(html,/id="answerEditorGrid"/);
  assert.match(html,/id="saveAnswerEditorBtn"/);
  assert.match(app,/function renderAnswerEditor/);
  assert.match(app,/function saveAnswerEditor/);
  assert.match(app,/collectAnswerEditorQuestions/);
  assert.match(api,/saveQuestionAnswers\(examId,questions/);
  assert.match(api,/clearQuestionAnswerOverrides/);
});

test("Apps Script는 QuestionOverrides 시트에 홈페이지 수정 정답을 보존하고 카탈로그와 병합",()=>{
  const src=read("apps-script/Code.gs");
  assert.match(src,/QUESTION_OVERRIDES:\s*"QuestionOverrides"/);
  assert.match(src,/QuestionOverrides:\s*\["ExamId","QuestionNo","AnswerJSON"/);
  assert.match(src,/function saveQuestionAnswers_/);
  assert.match(src,/function clearQuestionAnswerOverrides_/);
  assert.match(src,/function getQuestionOverrideRows_/);
  assert.match(src,/merged\.OverrideUpdatedAt/);
  assert.match(src,/questions:getQuestionRows_\(context\.questionSourceExamId\)/);
});

test("정답 수정은 syncCatalog의 Questions 교체와 분리되어 유지",()=>{
  const src=read("apps-script/Code.gs"),start=src.indexOf("function syncCatalog_"),end=src.indexOf("function replaceData_",start),block=src.slice(start,end);
  assert.match(block,/replaceData_\(SHEETS\.QUESTIONS/);
  assert.doesNotMatch(block,/replaceData_\(SHEETS\.QUESTION_OVERRIDES/);
});

test("자료 대기 중 심화 총괄은 카탈로그 동기화 시 기존 Questions 행을 보존",()=>{
  const src=read("apps-script/Code.gs"),start=src.indexOf("function syncCatalog_"),end=src.indexOf("function replaceData_",start),block=src.slice(start,end);
  assert.match(block,/existingQuestionRowsByExam/);
  assert.match(block,/staticQuestions\.length/);
  assert.match(block,/HEADERS\.Questions\.map/);
});

test("서버 정답 행을 현재 시험에 병합하면 객관식 answerKey와 재도전 보기가 갱신",()=>{
  const base=YP.clone(mech),rows=[{QuestionNo:1,AnswerJSON:JSON.stringify({display:"④",answerKey:4,acceptableAnswers:["4","④"]}),OriginalRetryJSON:JSON.stringify({inputMode:"choice",choices:["①","②","③","④","⑤"],correctChoice:4,answer:"4"}),SimilarProblemJSON:JSON.stringify(base.questions[0].similarProblem),OverrideUpdatedAt:"2026-08-24T00:00:00.000Z"}];
  const merged=YP.mergeExamQuestions(base,rows);
  assert.equal(merged.questions[0].answerKey,4);
  assert.equal(merged.questions[0].answer,"④");
  assert.equal(merged.questions[0].originalRetry.correctChoice,4);
  assert.ok(merged.questions[0].answerOverrideUpdatedAt);
});


test("답안번호가 없는 선택형·복합 문항은 표준 1~5 객관식으로 오인하지 않음",()=>{
  const src=read("site/assets/app.js");
  assert.match(src,/function hasStandardObjectiveKey\(q\)/);
  assert.match(src,/raw!==null&&raw!==undefined/);
  const affected=catalog.exams.filter(e=>e.status==="ready").flatMap(e=>e.questions||[]).filter(q=>q.type==="objective"&&(q.answerKey==null||String(q.answerKey).trim()===""));
  assert.equal(affected.length,2);
  affected.forEach(q=>{assert.ok(String(q.answer||"").length>1);assert.equal(q.originalRetry.inputMode,"choice")});
});

test("홈페이지에서 정답 보기를 바꾸면 공개되는 정답 문구도 선택 보기와 함께 갱신",()=>{
  const appJs=read("site/assets/app.js"),codeGs=read("apps-script/Code.gs");
  assert.match(appJs,/answer:choices\[correctChoice-1\]/);
  assert.match(codeGs,/answer:choices\[correctChoice-1\]/);
  assert.match(codeGs,/acceptableAnswers:\[String\(correctChoice\),choices\[correctChoice-1\]\]/);
});


test("모든 선택형 재도전의 공개 정답 문구는 실제 정답 보기와 일치",()=>{
  const ready=catalog.exams.filter(e=>e.status==="ready");
  for(const e of ready)for(const q of e.questions)for(const key of ["originalRetry","similarProblem"]){
    const c=q[key];
    assert.equal(c.answer,c.choices[c.correctChoice-1],`${e.examId} ${q.no} ${key}`);
  }
});

test("구버전 자유입력 서버 수정본은 정적 객관식 재도전 보기를 덮어쓰지 않음",()=>{
  const base=YP.clone(mech),original=YP.clone(base.questions[20].originalRetry),similar=YP.clone(base.questions[20].similarProblem);
  const rows=[{
    QuestionNo:21,
    OriginalRetryJSON:JSON.stringify({inputMode:"text",answer:"7h/3"}),
    SimilarProblemJSON:JSON.stringify({inputMode:"text",answer:"13h/4"}),
    OverrideUpdatedAt:"2026-08-24T00:00:00.000Z"
  }];
  const merged=YP.mergeExamQuestions(base,rows),q=merged.questions.find(x=>x.no===21);
  assert.deepEqual(q.originalRetry.choices,original.choices);
  assert.equal(q.originalRetry.correctChoice,original.correctChoice);
  assert.deepEqual(q.similarProblem.choices,similar.choices);
  assert.equal(q.similarProblem.correctChoice,similar.correctChoice);
  assert.equal(q.retryChoiceReady,true);
});

test("Apps Script도 잘못된 구버전 자유입력 override를 원본 객관식 보기로 자동 복귀",()=>{
  const src=read("apps-script/Code.gs"),start=src.indexOf("function getQuestionRows_"),end=src.indexOf("function upsertQuestionOverride_",start),block=src.slice(start,end);
  assert.match(block,/normalizeChoiceConfigSafe_/);
  assert.match(block,/if\(normalized\)merged\[key\]=JSON\.stringify\(normalized\)/);
  assert.match(block,/구버전 자유입력·불완전 보기 수정본은 원본 객관식 보기로 자동 복귀/);
  assert.match(block,/choices\.length!==4&&choices\.length!==5/);
});

test("학생 포털은 미연결 구버전 기록을 동명이인 여러 프로필에 중복 노출하지 않음",()=>{const src=read("apps-script/Code.gs");assert.match(src,/candidates\.length!==1/);assert.match(src,/reportBelongsToStudent_\(r,profile,store\)/);assert.match(src,/PORTAL_REPORT_MISMATCH/)});

test("학생 누적 포털은 Questions 시트를 한 번만 읽어 시험별로 묶음",()=>{const src=read("apps-script/Code.gs");assert.match(src,/listRows_\(SHEETS\.QUESTIONS\)\.forEach/);const block=src.slice(src.indexOf("function buildStudentPortalData_"),src.indexOf("function getStudentPortal_"));assert.doesNotMatch(block,/getQuestionRows_\(/)});



test("학생 통합 페이지는 누적 가중 성취율 숫자를 화면과 공개 누적 객체에서 숨김",()=>{
  const portal=read("site/assets/portal.js"),core=read("site/assets/core.js"),server=read("apps-script/Code.gs");
  assert.doesNotMatch(portal,/누적 가중 성취율/);
  assert.doesNotMatch(portal,/weightedPercent/);
  const buildStart=server.indexOf("function buildStudentPortalData_"),buildEnd=server.indexOf("function getStudentPortal_",buildStart),block=server.slice(buildStart,buildEnd);
  assert.doesNotMatch(block,/weightedPercent:/);
  assert.doesNotMatch(block,/totalScore:/);
  assert.doesNotMatch(block,/totalMaxScore:/);
  assert.doesNotMatch(core,/weightedPercent:/);
});

test("교사용 홈페이지는 반 추가·학생 추가·기존 학생 배정·이름 클릭 빠른 입력 UI를 제공",()=>{
  const html=read("site/index.html"),app=read("site/assets/app.js");
  for(const id of ["classRoster","addClassBtn","classTabs","classStudentGrid","addStudentToClassBtn","assignExistingStudentBtn","selectedStudentQuickPanel"])assert.match(html,new RegExp(`id="${id}"`));
  assert.match(app,/function renderClassRoster/);
  assert.match(app,/function selectRosterStudent/);
  assert.match(app,/scrollIntoView\(\{behavior:"smooth",block:"start"\}\)/);
  assert.match(app,/saveStudentProfile/);
  assert.match(app,/addStudentToClass/);
});

test("Apps Script는 Classes·ClassMembers 시트와 반 CRUD·학생 배정 API를 제공",()=>{
  const src=read("apps-script/Code.gs");
  assert.match(src,/CLASSES:\s*"Classes"/);
  assert.match(src,/CLASS_MEMBERS:\s*"ClassMembers"/);
  assert.match(src,/Classes:\s*\["ClassId","ClassName"/);
  assert.match(src,/ClassMembers:\s*\["ClassId","StudentId"/);
  for(const fn of ["listClasses_","saveClass_","deleteClass_","saveStudentProfile_","addStudentToClass_","removeStudentFromClass_"])assert.match(src,new RegExp(`function ${fn.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}`));
  for(const action of ["listClasses","saveClass","deleteClass","saveStudentProfile","addStudentToClass","removeStudentFromClass"])assert.match(src,new RegExp(`case "${action}"`));
});

test("반 삭제는 학생·성적을 삭제하지 않고 멤버십만 비활성화",()=>{
  const src=read("apps-script/Code.gs"),start=src.indexOf("function deleteClass_"),end=src.indexOf("function saveStudentProfile_",start),block=src.slice(start,end);
  assert.match(block,/Active/);
  assert.match(block,/unassignedMembers/);
  assert.doesNotMatch(block,/deleteReport_/);
  assert.doesNotMatch(block,/SHEETS\.REPORTS/);
  assert.doesNotMatch(block,/SHEETS\.STUDENTS/);
});

test("선택 학생의 기존 시험 결과는 교사용 화면에서 즉시 수정·삭제 가능",()=>{
  const html=read("site/index.html"),app=read("site/assets/app.js"),api=read("site/assets/api.js");
  assert.match(html,/selectedStudentReportsBody/);
  assert.match(app,/data-selected-report-action="edit"/);
  assert.match(app,/data-selected-report-action="delete"/);
  assert.match(app,/handleReportAction/);
  assert.match(api,/deleteReport\(token\)/);
  assert.match(app,/수정 모드: 저장해도 학생 영구 링크와 개별 시험 링크가 유지됩니다/);
});

test("학생 전환 시 이전 학생의 문항 입력값이 다른 학생에게 넘어가지 않도록 초기화",()=>{
  const app=read("site/assets/app.js");
  assert.match(app,/function resetScoreEntryForStudentSwitch/);
  assert.match(app,/현재 저장하지 않은 문항 입력값이 있습니다/);
  assert.match(app,/state\.inputs=Array\(state\.exam\.questionCount\|\|0\)\.fill\(""\)/);
});


test("반에서 선택한 학생의 동일 시험 재저장은 신규 중복행 대신 기존 기록을 자동 수정",()=>{
  const src=read("apps-script/Code.gs"),start=src.indexOf("function saveReport_"),end=src.indexOf("function saveBatch_",start),block=src.slice(start,end);
  assert.match(block,/else if\(String\(input\.studentId\|\|""\)\.trim\(\)\)/);
  assert.match(block,/String\(r\.ExamId\)!==String\(input\.examId\)/);
  assert.match(block,/String\(r\.StudentId\|\|embedded\.studentId\|\|""\)===selectedStudentId/);
  assert.match(block,/중복 성적/);
});


test("v3.6.2 물리2 역학 총괄평가 25문항이 준비 완료",()=>{
  assert.equal(catalog.featureVersion,release.featureVersion);
  assert.equal(JSON.parse(read("package.json")).version,release.version);
  const e=catalog.exams.find(x=>x.examId==="physics2-basic-total-mechanics");
  assert.ok(e);assert.equal(e.status,"ready");assert.equal(e.questionCount,25);assert.equal(e.maxScore,100);
  assert.equal(e.questions.length,25);
  assert.deepEqual(e.questions.slice(0,20).map(q=>q.answerKey),[3,5,4,4,3,1,4,4,4,4,1,4,5,1,2,4,2,5,4,4]);
  assert.equal(e.inputProfile.objectiveMode,"choice-number");
  assert.equal(e.inputProfile.objectiveRange,"1-20");
  assert.equal(e.inputProfile.subjectiveRange,"21-25");
  assert.equal(e.inputProfile.subjectiveMode,"points");
  assert.deepEqual(e.historyExamIds,["physics2-basic-r02","physics2-basic-r03","physics2-basic-r04","physics2-basic-r05","physics2-basic-r06","physics2-basic-r07","physics2-basic-r08","physics2-basic-r09"]);
});

test("물리2 역학 총괄 모든 문항은 4점이며 재도전·동형 문제가 객관식",()=>{
  const e=catalog.exams.find(x=>x.examId==="physics2-basic-total-mechanics");
  assert.equal(e.questions.reduce((s,q)=>s+Number(q.maxPoints||0),0),100);
  for(const q of e.questions){
    assert.equal(q.maxPoints,4);
    assert.equal(q.retryMode,"multiple-choice");
    assert.ok([4,5].includes(q.originalRetry.choices.length));
    assert.ok(q.originalRetry.correctChoice>=1&&q.originalRetry.correctChoice<=q.originalRetry.choices.length);
    assert.ok([4,5].includes(q.similarProblem.choices.length));
    assert.ok(q.similarProblem.correctChoice>=1&&q.similarProblem.correctChoice<=q.similarProblem.choices.length);
  }
});

test("물리2 역학 총괄 교정 사항 Q19·Q20 및 서술형 핵심답",()=>{
  const e=catalog.exams.find(x=>x.examId==="physics2-basic-total-mechanics");
  const q19=e.questions.find(q=>q.no===19),q20=e.questions.find(q=>q.no===20),q23=e.questions.find(q=>q.no===23),q25=e.questions.find(q=>q.no===25);
  assert.equal(q19.reviewStatus,"corrected");
  assert.match(q19.correctionNote,/물의 비열/);
  assert.equal(q20.reviewStatus,"corrected");
  assert.match(q20.correctionNote,/B와 C/);
  assert.match(q23.answer,/7R\/2/);
  assert.equal(q25.answer,"e=2/11");
});


test("v3.6.3 총괄평가 코멘트는 연결 복습 흐름과 반복 강약점을 함께 반영",()=>{
  const core=read("site/assets/core.js");
  assert.match(core,/buildPortalCumulativeComment/);
  assert.match(core,/최근 복습 흐름/);
  assert.match(core,/반복적으로 보완 필요 신호/);
  assert.match(core,/연결된 복습 테스트/);
  assert.doesNotMatch(core,/누적 가중 성취율/);
});

test("총괄평가 탭과 상세 화면에 누적 데이터 기반 코멘트가 노출",()=>{
  const portal=read("site/assets/portal.js");
  assert.match(portal,/CUMULATIVE LEARNING COMMENT/);
  assert.match(portal,/누적 데이터 기반 학습 코멘트/);
  assert.match(portal,/누적 데이터 기반 학생 코멘트/);
  assert.match(portal,/buildPortalCumulativeComment/);
  assert.match(portal,/YP\.buildComment\(exam,record,stats,history\)/);
});

test("개별 총괄 성적표와 Word에도 누적 코멘트가 포함",()=>{
  const report=read("site/assets/report.js"),docx=read("site/assets/vendor/docx-export.bundle.js");
  assert.match(report,/누적 데이터 기반 총괄평가 코멘트/);
  assert.match(report,/학부모·학생 학습 코멘트/);
  assert.match(docx,/누적 데이터 기반 총괄평가 코멘트/);
  assert.match(docx,/분석 근거/);
});

test("누적 코멘트 변경은 Apps Script 스키마를 요구하지 않음",()=>{
  const pkg=JSON.parse(read("package.json"));
  assert.equal(pkg.version,release.version);
  const code=read("apps-script/Code.gs");
  assert.match(code,/FEATURE_VERSION = "3\.6\.6-portal-share-safe-navigation"/);
});

test("누적 총괄 코멘트 실제 생성값은 상승/강점/보완/오답 행동을 문장으로 반환",()=>{
  const exam=YP.getExam("physics1-basic-total-mechanics"),record=scoreRecord(exam,"미기입","테스트학생");
  record.resultInputs[1]="1";const normalized=YP.normalizeRecord(record),stats=YP.computeStats(exam,[normalized,scoreRecord(exam,"미기입","비교학생",Array(25).fill(1))]);
  const history={count:4,expectedCount:7,percent:72,trend:[{percent:60},{percent:65},{percent:75},{percent:82}],units:[{unit:exam.questions[0].unit,percent:78}],records:[],score:0,maxScore:0};
  const comment=YP.buildComment(exam,normalized,stats,history);
  assert.equal(typeof comment,"string");assert.ok(comment.length>100);assert.match(comment,/복습 테스트 4회/);assert.match(comment,/최근 복습 흐름/);assert.doesNotMatch(comment,/NaN|undefined/);
});

// Personalized student portal share preview v3.6.4
test("학생 통합 링크 복사는 OG Worker 설정 또는 이름+직접 링크로 분기",()=>{const src=read("site/assets/app.js"),share=read("site/assets/share-link.js");assert.match(src,/YP_SHARE\.shareURL\(student,direct\)/);assert.match(src,/function portalCopyPayload/);assert.match(src,/portalCopyPayload\(student\)/);assert.match(share,/url\.hash = fragment\.toString/)});
test("학생 통합 페이지 내부 복사도 OG Worker와 직접 링크를 분리",()=>{const src=read("site/assets/portal.js");assert.match(src,/function portalShareURL/);assert.match(src,/function portalCopyPayload/);assert.match(src,/YP_SHARE\.copyText/);assert.match(src,/updatePageMetadata/)});
test("정적 portal 페이지는 OG fallback 메타를 포함",()=>{const html=read("site/portal.html");assert.match(html,/property="og:title"/);assert.match(html,/property="og:image"/);assert.match(html,/twitter:title/)});
test("Apps Script는 검증된 학생 이름으로 개인화 Open Graph 공유 페이지를 렌더링",()=>{const src=read("apps-script/Code.gs");assert.match(src,/view === "portalShare"/);assert.match(src,/function studentPortalShareHtml_/);assert.match(src,/Young's Physics " \+ String\(profile\.Name/);assert.match(src,/property="og:title"/);assert.match(src,/findStudentProfileByPortal_/);assert.match(src,/target=\"_blank\"/);assert.doesNotMatch(src,/window\.location\.replace\(' \+ safeJsonForHtml_\(hostedUrl\)/)});


test("학생 두 명 병합 기능 UI와 교사 전용 통신 메서드 등록",()=>{
  const html=read("site/index.html"),app=read("site/assets/app.js"),api=read("site/assets/api.js"),script=read("apps-script/Code.gs");
  for(const el of ["mergeStudentsOpenBtn","studentMergeModal","mergeSourceStudent","mergeTargetStudent","mergePreviewBtn","mergePreviewContent","mergeConfirmBtn","mergeTargetConfirmName","mergeUnderstood"])assert.match(html,new RegExp(`id="${el}"`));
  assert.match(app,/function renderStudentMergePreview/);assert.match(app,/async function confirmStudentMerge/);
  assert.match(api,/previewStudentMerge\(sourceStudentId,targetStudentId\)/);assert.match(api,/mergeStudentProfiles\(options\)/);
  assert.match(script,/case "previewStudentMerge"/);assert.match(script,/case "mergeStudentProfiles"/);
  assert.match(script,/assertTeacherAuth_\(body\); return mergeStudentProfiles_/);
});
