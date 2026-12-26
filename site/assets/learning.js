/* Shared, deterministic calculations. Calendar boundaries always use Korea time. */
(function(){
 "use strict";
 const DAY=86400000, gap=[3,4,7,16], labels=["원문 다시 풀기","동형 문제","개념 확인","누적 복습","장기 기억 확인"];
 function day(t=Date.now()){
  if(!t&&t!==0)return "";
  if(typeof t==="string"&&/^\d{4}-\d\d-\d\d$/.test(t))return t;
  const n=+new Date(t);return Number.isFinite(n)?new Date(n+9*3600000).toISOString().slice(0,10):"";
 }
 const add=(d,n)=>new Date(Date.parse(d+"T00:00:00Z")+n*DAY).toISOString().slice(0,10);
 const dateOf=r=>day(r.examDate||r.createdAt||r.updatedAt||"");
 const key=(token,no)=>JSON.stringify([String(token),Number(no)]);
 function prepare(student,raw){
  const reports=[],questionsByExam=Object.create(null),validTokens=new Set();
  let skipped=0;
  for(const r of raw.reports||[]){
   const ex=YP.getExamForRecord(r);
   if(!ex||ex.recordVariantConflict||r.recordVariantConflict||!r.token||!Array.isArray(r.scoring)||r.scoring.length!==ex.questions.length||validTokens.has(r.token)){skipped++;continue}
   const id=ex.resolvedExamId||ex.examId;
   if((r.studentId&&student.studentId&&String(r.studentId)!==String(student.studentId))||
      (r.resolvedExamId&&r.resolvedExamId!==id)||!ex.questions.length||
      r.scoring.some((s,i)=>{
       const q=ex.questions[i];
       return !s||s.valid===false||(s.questionNo!=null&&+s.questionNo!==+q.no)||
        (s.maxPoints!=null&&+s.maxPoints!==+q.maxPoints)||
        (s.status!=="ungraded"&&(!["partial","wrong","full"].includes(s.status)||
         s.score==null||s.score===""||!Number.isFinite(+s.score)||+s.score<0||+s.score>q.maxPoints));
      })){skipped++;continue}
   if(!questionsByExam[id]){
    const overrides=(raw.overrides||[]).filter(x=>x.ExamId===id);
    questionsByExam[id]=overrides.length?YP.mergeExamQuestions(ex,ex.questions.map(q=>overrides.find(x=>Number(x.QuestionNo)===q.no)||{ExamId:id,QuestionNo:q.no})):ex;
   }
   validTokens.add(r.token); reports.push({...r,maxScore:+r.maxScore||+ex.maxScore,resolvedExamId:id,courseId:ex.courseId,examDate:r.examDate||ex.examDate||""});
  }
  const attempts=(raw.attempts||[]).filter(a=>validTokens.has(a.reportToken)&&day(a.at||"")&&["original","similar"].includes(a.kind)&&typeof a.correct==="boolean").sort((a,b)=>new Date(a.at)-new Date(b.at));
  return {student,reports,questionsByExam,attempts,months:raw.months||[],classStats:raw.classStats||{},skipped};
 }
 function filter(data,courseId){
  if(!courseId)return data;
  const reports=data.reports.filter(r=>r.courseId===courseId),ids=new Set(reports.map(r=>r.token));
  return {...data,reports,attempts:data.attempts.filter(a=>ids.has(a.reportToken))};
 }
 function forReport(data,r){return data.questionsByExam?.[r.resolvedExamId||r.examId]||YP.getExamForRecord(r)}
 function percent(n,d){return d?100*n/d:null}
 function track(reports,attempts){
  const weak=new Set(),done=new Set(),similar=new Map();
  for(const r of reports)for(const [i,s] of r.scoring.entries())if(["partial","wrong"].includes(s.status))weak.add(key(r.token,s.questionNo??(i+1)));
  for(const a of attempts){
   const k=key(a.reportToken,a.questionNo);
   if(!weak.has(k))continue;
   if(a.kind==="original")done.add(k);
   if(a.kind==="similar"&&!similar.has(k))similar.set(k,a.correct);
  }
  const success=[...similar.values()].filter(Boolean).length;
  return {total:weak.size,done:done.size,rate:percent(done.size,weak.size),tried:similar.size,success,similarRate:percent(success,similar.size)};
 }
 function calendar(data,today=day()){
  const groups=new Map(),items=[];
  for(const a of data.attempts){
   const k=key(a.reportToken,a.questionNo);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(a);
  }
  for(const r of data.reports){
   const exam=forReport(data,r);
   r.scoring.forEach((s,i)=>{
    if(!["wrong","partial"].includes(s.status))return;
    const q=exam.questions[i];if(!q)return;
    const choices=["original","similar"].filter(k=>window.YPSheets?.getChallenge?!!window.YPSheets.getChallenge(exam,q,k):YP.normalizeChoiceChallenge(k==="original"?q.originalRetry:q.similarProblem).valid);
    const blocked=["ambiguous","needs-review"].includes(q.reviewStatus)||!choices.length;
    const sequence=["original","similar","original","similar","original"].map(k=>choices.includes(k)?k:choices[0]);
    const list=groups.get(key(r.token,q.no))||[];
    let due=dateOf(r)||today,level=0,again=false,last="";
    // One successful stage per calendar day. An incorrect answer is revisited tomorrow.
    for(const a of list){
     const when=day(a.at);
     if(when>today||when<due||level===5||a.kind!==sequence[level])continue;
     last=when;
     if(!a.correct){level=Math.max(0,level-1);due=add(when,1);again=true}
     else{again=false;due=level===4?"":add(when,gap[level]);level++}
    }
    const state=blocked?"hold":level===5?"complete":due<=today?"due":"later";
    items.push({reportToken:r.token,questionNo:q.no,kind:sequence[level],exam,q,level,due,state,again,last,caption:blocked?"교사 확인 필요":level===5?"복습 완료":labels[level],loss:1-s.score/q.maxPoints,tries:list.length});
   });
  }
  return items.sort((a,b)=>(a.due||"9999").localeCompare(b.due||"9999")||Number(b.again)-Number(a.again)||b.loss-a.loss||a.questionNo-b.questionNo);
 }
 function monthData(data,month){
  const previous=add(month+"-01",-1).slice(0,7);
  const rows=m=>data.reports.filter(r=>dateOf(r).slice(0,7)===m&&r.scoring.some(s=>["full","wrong","partial"].includes(s.status))).sort((a,b)=>dateOf(a).localeCompare(dateOf(b)));
  const now=rows(month),prev=rows(previous);
  const rate=r=>r.maxScore?100*r.score/r.maxScore:r.percent;
  const mean=rs=>rs.length?rs.reduce((t,r)=>t+rate(r),0)/rs.length:null;
  const avg=mean(now),before=mean(prev),change=avg==null||before==null?null:avg-before;
  const concepts=YPConcepts.analyze(now),old=YPConcepts.analyze(prev);
  const gains=concepts.map(c=>{
   const last=old.find(x=>x.tag===c.tag);
   return {...c,delta:last&&last.count>=2&&c.count>=2?c.percent-last.percent:null};
  }).filter(c=>c.delta>0.05).sort((a,b)=>b.delta-a.delta);
  const weak=concepts.filter(x=>x.percent<80).sort((a,b)=>Number(a.count<2)-Number(b.count<2)||a.percent-b.percent);
  const progress=track(now,data.attempts.filter(a=>day(a.at).slice(0,7)<=month));
  const compared=now.filter(r=>data.classStats[r.token]?.count>=3);
  const peer=compared.length?compared.reduce((t,r)=>t+Number(data.classStats[r.token].averagePercent),0)/compared.length:null;
  return {month,now,prev,avg,before,change,concepts,weak,gains,progress,peer,peerSelf:mean(compared),peerCount:compared.length};
 }
 function draft(m){
  if(!m.now.length)return "";
  const p=m.progress,delta=m.change;
  return [
   `이번 달에는 평가 ${m.now.length}회에서 평균 ${YP.formatNumber(m.avg)}%를 기록했습니다.`,
   delta==null?"":Math.abs(delta)<0.05?"지난달과 평균 성취율이 같습니다.":`지난달과 비교해 ${YP.formatNumber(Math.abs(delta))}%p ${delta>0?"올랐습니다":"내렸습니다"}.`,
   p.total?`오답과 부분점수 ${p.total}문항 중 ${p.done}문항의 원문을 다시 풀었습니다.`:"",
   p.tried?`동형 문제는 첫 시도에서 ${p.tried}문항 중 ${p.success}문항을 맞혔습니다.`:"",
   m.gains.length?`‘${m.gains[0].tag}’ 관련 문항의 득점률이 지난달보다 ${YP.formatNumber(m.gains[0].delta)}%p 올랐습니다.`:"",
   m.weak.length?`다음 달에는 ‘${m.weak[0].tag}’ 관련 문항의 풀이를 먼저 확인하고, 조건을 바꾼 문제로 다시 연습해 보세요.`:"다음 달에는 학습한 개념을 여러 단원이 결합된 문제에 적용해 보세요."
  ].filter(Boolean).join(" ");
 }
 function attemptId(){
  if(window.crypto?.randomUUID)return window.crypto.randomUUID();
  return Date.now().toString(36)+"-"+Math.random().toString(36).slice(2);
 }
 async function send(auth,entry,kind,choice,id=attemptId()){
  const result=await YP_API.savePractice({...auth,reportToken:entry.reportToken,questionNo:entry.questionNo,kind,choice:+choice,attemptId:id});
  if(!result?.attempt||typeof result.attempt.correct!=="boolean")throw Error("복습 기록을 확인할 수 없습니다.");
  return result.attempt;
 }
 // Failure to save practice must never block an existing question or change its original grade.
 function recordPractice(auth,token,questionNo,kind,choice,result,local){
  if(!auth?.token||!token||!YP_API.savePractice)return;
  const id=attemptId(),status=document.createElement("div");
  status.className="yp-practice-status";status.setAttribute("role","status");
  result.appendChild(status);
  const save=async()=>{
   status.textContent="복습 기록을 저장하고 있습니다.";
   try{
    const saved=await send(auth,{reportToken:token,questionNo},kind,choice,id);
    status.textContent=typeof local==="boolean"&&local!==saved.correct?"현재 정답이 화면과 다릅니다. 서버의 채점 결과는 "+(saved.correct?"정답":"오답")+"입니다. 새로고침 후 확인해 주세요.":"복습 기록을 저장했습니다. 시험 점수는 유지됩니다.";
    if(window.YPLearningUI)window.YPLearningUI.refreshPortal();
   }catch(e){
    status.textContent="복습 기록을 저장하지 못했습니다. ";
    const b=document.createElement("button");b.type="button";b.className="btn btn-light";b.textContent="다시 저장";b.onclick=save;status.appendChild(b);
   }
  };
  void save();
 }
 window.YPLearning={day,add,dateOf,prepare,filter,forReport,track,calendar,monthData,draft,send,recordPractice,labels};
})();
