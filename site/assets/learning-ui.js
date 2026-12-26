/* Young's Physics 3.8 · teacher view and a student's own portal. */
(function(){
 "use strict";
 const L=window.YPLearning,$=id=>document.getElementById(id);
 const esc=s=>YP.escapeHTML(String(s??"")),fmt=n=>YP.formatNumber(n),pct=n=>n==null?"—":fmt(n)+"%";
 const name=id=>YP.getCourse(id)?.courseName||"전체 과정";
 const button=(id,text,main=false)=>`<button type="button" class="btn ${main?"btn-primary":"btn-light"}" id="${id}">${esc(text)}</button>`;
 const fail=e=>`<p class="yp-alert" role="alert">${esc(e?.message||"연결을 확인해 주세요.")} · 새 기능은 Apps Script v3.8.0 이상에서 사용할 수 있습니다.</p>`;
 const metric=(title,value,hint)=>`<div><span>${esc(title)}</span><strong>${esc(value)}</strong><small>${esc(hint)}</small></div>`;
 const bar=n=>`<span class="yp-track"><i style="width:${Math.min(100,Math.max(0,n))}%"></i></span>`;
 const empty=text=>`<p class="yp-empty">${esc(text)}</p>`;
 const tabs={today:"오늘의 복습",concepts:"세부 개념",sheets:"맞춤 복습지",month:"월간 리포트"};
 let teacherCtx=null, teacherPage=null, studentPage=null;
 const drafts=new Map();
 const key=(id,course,month)=>JSON.stringify([id,course,month]);
 const isCurrent=v=>v?.teacher?teacherPage===v:studentPage===v;
 const active=v=>isCurrent(v)&&(!v.teacher||YP_API.demo||YP_API.isAuthenticated());
 const writeIf=(v,html)=>{if(active(v))v.root.innerHTML=html};
 const courseOptions=(all,course)=>["",...new Set(all.flatMap(d=>[...d.reports,...d.months].map(r=>r.courseId).filter(Boolean)))].map(id=>`<option value="${esc(id)}" ${id===course?"selected":""}>${esc(name(id))}</option>`).join("");
 const title=(e,q)=>`${name(e.courseId)} · ${e.shortTitle||e.title} · ${q.no}번`;
 function show(v){
  if(!active(v))return;
  const d=L.filter(v.students[0],v.course);
  const collection=v.batch?v.students:[d];
  v.root.innerHTML=`<section class="yp-hub">
   <div class="yp-tools"><nav aria-label="학습 관리">${Object.entries(tabs).filter(([k])=>!v.batch||k==="sheets").map(([k,t])=>`<button type="button" data-study="${k}" aria-pressed="${v.tab===k}">${t}</button>`).join("")}</nav>
   <label>과정 <select id="ypFilter">${courseOptions(v.students,v.course)}</select></label></div>
   ${v.students.some(x=>x.skipped)?'<p class="yp-alert">문항 구성이 맞지 않는 기록은 집계에서 제외했습니다. 기존 성적을 확인해 주세요.</p>':""}
   <div id="ypContent"></div></section>`;
  v.root.querySelectorAll("[data-study]").forEach(b=>b.onclick=()=>{v.tab=b.dataset.study;show(v)});
  $("ypFilter").onchange=e=>{v.course=e.target.value;v.month="";show(v)};
  const host=$("ypContent");
  if(!v.batch&&!d.reports.length&&v.tab!=="month"){host.innerHTML=empty("성적이 등록되면 이곳에서 학습 내역을 볼 수 있습니다.");return}
  if(v.tab==="today")todayView(v,d,host);
  else if(v.tab==="concepts")conceptView(v,d,host);
  else if(v.tab==="month")monthView(v,d,host);
  else YPSheets.mount(host,{students:collection,teacher:v.teacher,courseId:v.course,onPractice:practice(v)});
 }
 function practice(v){
  if(v.teacher)return undefined;
  return async(data,entry,kind,choice,attemptId)=>{
   if(!active(v))throw Error("학습 페이지를 다시 열어 주세요.");
   const a=await L.send(v.auth,entry,kind,choice,attemptId);
   const list=v.students[0].attempts;
   if(!list.some(x=>x.attemptId===a.attemptId))list.push(a);
   list.sort((a,b)=>new Date(a.at)-new Date(b.at));
   if(active(v)&&v.tab==="today"&&$("ypDueNote")){
    const current=L.filter(v.students[0],v.course),n=L.calendar(current).filter(x=>x.state==="due").length;
    $("ypDueNote").textContent=`제출 기록을 저장했습니다. 오늘 남은 복습은 ${n}문항입니다.`;
   }
   return a;
  };
 }
 function todayView(v,d,host){
  const all=L.calendar(d),due=all.filter(x=>x.state==="due"),later=all.filter(x=>x.state==="later"),done=all.filter(x=>x.state==="complete");
  const p=L.track(d.reports,d.attempts),total=all.length;
  const kind=x=>x.kind==="original"?"원문":"동형";
  const row=x=>`<div class="yp-line"><div><b>${esc(title(x.exam,x.q))}</b><small>${esc(x.q.topic)} · ${x.tries}회 제출</small></div><div>${esc(x.caption)}${x.state==="due"||x.state==="later"?" · "+kind(x):""}<small>${x.level}/5단계 완료 ${x.again?"· 다시 확인":""}</small></div><strong>${x.state==="hold"?"보류":x.state==="complete"?"완료":x.state==="due"?"오늘":x.due}</strong></div>`;
  host.innerHTML=`<div class="yp-metrics">${metric("오늘 풀 문제",due.length+"개",later.length+"개 예약") }${metric("원문 재풀이",pct(p.rate),p.done+" / "+p.total+"문항 제출")}${metric("동형 첫 시도 정답률",pct(p.similarRate),p.success+" / "+p.tried+"문항 정답")}${metric("장기 복습 완료",done.length+"개","전체 복습 대상 "+total+"개")}</div>
   <div class="yp-subhead"><h3>오늘의 복습</h3><span>${L.day()} · 한국 시간</span></div>
   <p class="yp-help">오답과 부분점수 문항을 원문부터 시작해 3일, 7일, 14일, 30일 뒤에 다시 풉니다. 맞힌 날부터 다음 간격을 계산합니다. 틀리면 한 단계 돌아가 내일 다시 확인합니다. 같은 날의 반복 정답은 단계를 올리지 않습니다.</p>
   ${due.length?due.slice(0,3).map(row).join(""):empty(total?"오늘 예정된 복습을 모두 마쳤습니다.":"아직 복습할 오답이나 부분점수 문항이 없습니다.")}
   ${due.length?`<div class="yp-actions">${button("ypDoToday",v.teacher?"오늘의 복습지 보기":`오늘의 ${Math.min(3,due.length)}문제 풀기`,true)}${button("ypNext","일정 다시 보기")}<span id="ypDueNote" role="status">${due.length>3?"세 문제씩 순서대로 진행합니다.":""}</span></div>`:""}
   <div id="ypTodaySheet"></div>
   ${total?`<details class="yp-roll"><summary>전체 복습 일정 · ${total}문항</summary>${all.map(row).join("")}</details>`:""}
   <p class="yp-help">시험 점수는 그대로 유지됩니다. 원문 재풀이 비율은 원문을 한 번이라도 제출한 비율입니다. 동형 정답률은 문항별 첫 제출로 계산합니다. 기존 동형 문제와 원문이 반복될 수 있습니다.</p>`;
  if(!due.length)return;
  $("ypNext").onclick=()=>show(v);
  $("ypDoToday").onclick=()=>{
   const box=$("ypTodaySheet");
   YPSheets.mount(box,{students:[d],teacher:v.teacher,courseId:v.course,onPractice:practice(v),entries:due.slice(0,3)});
   box.scrollIntoView?.({behavior:"smooth",block:"start"});
  };
 }
 function conceptView(v,d,host){
  const groups=YPConcepts.analyze(d.reports);
  if(!groups.length){host.innerHTML=empty("채점한 문항이 있어야 개념별 분석을 할 수 있습니다.");return}
  const refs=new Map(d.reports.map(r=>[r.token,r]));
  const counts=groups.filter(g=>g.count>=3),target=counts.filter(g=>g.percent<80);
  host.innerHTML=`<div class="yp-subhead"><h3>세부 개념별 누적 득점률</h3><span>평가 ${d.reports.length}회 · ${groups.length}개 개념</span></div>
   <p class="yp-help">${target.length?"먼저 복습할 개념은 "+esc(target.slice(0,3).map(x=>x.tag).join(", "))+"입니다.":"3문항 이상 출제된 개념 중 득점률이 80% 미만인 개념을 우선 추천합니다."} 같은 문제가 여러 개념에 포함될 수 있습니다. 소문항 기록이 없으면 관련 대문항의 득점률을 보여 줍니다. 문항을 펼쳐 근거를 확인하세요.</p>
   <div class="yp-actions"><input id="ypTagSearch" type="search" aria-label="개념 찾기" placeholder="개념 찾기" autocomplete="off"><label><input type="checkbox" id="ypTagWeak"> 80% 미만만</label><label><input type="checkbox" id="ypTagRepeated"> 3문항 이상만</label></div><div id="ypTags"></div>`;
  function list(){
   const query=$("ypTagSearch").value.trim().replace(/\s/g,"").toLowerCase();
   const filtered=groups.filter(c=>!($("ypTagWeak").checked&&c.percent>=80)&&!($("ypTagRepeated").checked&&c.count<3)&&c.tag.replace(/\s/g,"").toLowerCase().includes(query));
   $("ypTags").innerHTML=filtered.map(c=>`<details class="yp-roll">
    <summary><span class="yp-concept"><span>${esc(c.tag)}<small>${c.count}문항 · ${c.sparse?"표본 적음":c.percent<80?"복습 권장":"양호"} · ${c.detailed?"세부 채점 "+c.detailed+"건":"대문항 기준"}</small></span>${bar(c.percent)}<b>${pct(c.percent)}</b></span></summary>
    ${c.items.map(i=>{
     const e=L.forReport(d,refs.get(i.reportToken)),q=e.questions.find(x=>x.no===i.no);
     return `<div class="yp-line"><div>${esc(title(e,q))}<small>${i.partIndex==null?"대문항 합계":esc(q.rubric?.[i.partIndex]?.criterion)}</small></div><b>${fmt(i.score)} / ${fmt(i.max)}점</b></div>`;
    }).join("")}</details>`).join("")||empty("검색 조건에 맞는 개념이 없습니다.");
  }
  $("ypTagWeak").onchange=$("ypTagRepeated").onchange=$("ypTagSearch").oninput=list;list();
 }
 function renderMonth(d,m,course,comment){
  const p=m.progress,delta=m.change,comp=m.peer==null?"비교 자료 없음":`해당 시험 내 평균 ${pct(m.peerSelf)}`;
  const exams=m.now.map(r=>{
   const ex=L.forReport(d,r),cls=d.classStats[r.token],avg=cls?.count>=3?cls.averagePercent:null;
   return `<div class="yp-line"><div><b>${esc(name(ex.courseId))} · ${esc(ex.shortTitle||ex.title)}</b><small>${L.dateOf(r)} · ${fmt(r.score)} / ${fmt(r.maxScore)}점${r.scoring.some(s=>s.status==="ungraded")?" · 미채점 포함":""}</small></div><div>${bar(r.score/r.maxScore*100)}<small>반 평균 ${pct(avg)}${avg!=null?" · "+cls.count+"명":""}</small></div><strong>${pct(100*r.score/r.maxScore)}</strong></div>`;
  }).join("");
  const gain=m.gains.slice(0,4).map(g=>`${esc(g.tag)} (+${fmt(g.delta)}%p)`).join(" · ");
  return `<article class="yp-month"><header><div class="section-kicker">YOUNG’S PHYSICS   /   MONTHLY REPORT</div><h2>${esc(d.student.name)} 학생의 ${esc(m.month.replace("-","년 "))}월 학습 리포트</h2><span>${esc(name(course))} · ${m.now.length}회 평가</span></header>
   <div class="yp-metrics">${metric("평균 성취율",pct(m.avg),delta==null?"지난달 비교 자료 없음":`지난달 대비 ${delta>0?"+":""}${fmt(delta)}%p`)}
    ${metric("반 평균",pct(m.peer),comp)}
    ${metric("오답 원문 복습률",pct(p.rate),p.done+" / "+p.total+"문항 제출")}
    ${metric("동형 첫 시도 정답률",pct(p.similarRate),p.success+" / "+p.tried+"문항 정답")}</div>
   <h3>주간 복습과 총괄평가</h3>${exams||empty("해당 월에는 채점된 시험이 없습니다.")}
   <p class="yp-help">시험일이 없으면 최초 저장일을 사용합니다. 미채점 문항은 기존 성적표와 같이 총배점에 포함됩니다. 반 평균은 현재 소속 반에서 같은 시험·판본에 응시한 학생이 본인 포함 3명 이상일 때 계산합니다. 여러 반은 중복 학생을 한 번만 셉니다. 비교 가능한 시험은 ${m.peerCount}회입니다. 복습은 해당 월에 등록한 시험의 월말까지 제출 기록을 집계합니다.</p>
   <div class="yp-split"><section><h3>지난달보다 개선된 개념</h3><p>${gain||"두 달 모두 관련 문항이 2개 이상일 때 개선된 개념을 표시합니다."}</p></section>
   <section><h3>다음 달 복습 추천</h3><p>${m.weak.slice(0,4).map(x=>`${esc(x.tag)} ${pct(x.percent)} (${x.count}문항)`).join(" · ")||"득점률 80% 미만으로 집계된 개념이 없습니다."}</p></section></div>
   <div class="yp-letter" id="ypLetter" ${!comment?"hidden":""}><h3>선생님 코멘트</h3><p>${esc(comment||"")}</p></div>
   </article>`;
 }
 function printMonth(host){
  const copy=host.querySelector(".yp-month").cloneNode(true);
  const removable=copy.querySelector("#ypLetter");if(removable)removable.removeAttribute("id");
  copy.classList.add("yp-print-page");document.body.appendChild(copy);
  const done=()=>{copy.remove();document.body.classList.remove("yp-print-month");window.removeEventListener("afterprint",done)};
  window.addEventListener("afterprint",done);document.body.classList.add("yp-print-month");
  try{window.print()}finally{if(!window.matchMedia?.("print")?.matches)done()}
 }
 function monthView(v,d,host){
  const now=L.day().slice(0,7),course=v.course;
  const available=[...new Set([...d.reports.map(r=>L.dateOf(r).slice(0,7)),...d.months.filter(x=>x.courseId===course).map(x=>x.month)].filter(Boolean))].sort().reverse();
  const month=v.month||available[0]||now;v.month=month;
  const m=L.monthData(d,month),doc=d.months.find(x=>x.month===month&&x.courseId===course);
  const k=key(d.student.studentId,course,month);
  const pub=doc?.published?doc.comment:"";
  const editable=v.teacher;
  host.innerHTML=`<div class="yp-actions"><label>조회 월 <input type="month" id="ypMonth" min="2000-01" max="2100-12" value="${esc(month)}"></label>${button("ypMonthPrint","인쇄 / PDF 저장")}</div>
   ${!editable&&d.months.some(x=>x.published)?`<div class="yp-actions"><b>공개된 코멘트</b><select id="ypCommentPicker" aria-label="공개된 코멘트 바로 보기"><option value="">월과 과정 선택</option>${d.months.map((x,i)=>x.published?`<option value="${i}">${esc(x.month)} · ${esc(name(x.courseId))}</option>`:"").join("")}</select></div>`:""}
   ${renderMonth(d,m,course,pub)}
   ${editable?`<section class="yp-editor"><div class="yp-subhead"><h3>학부모 코멘트</h3><strong id="ypStatus" role="status">${pub?"공개 중":doc?"비공개":"작성 전"}</strong></div>
    <p class="yp-help">공개하면 학생과 학부모가 같은 학생 링크에서 볼 수 있습니다. 초안은 직접 검토해 주세요. ‘비공개 저장’을 누르면 공개 중인 코멘트도 숨겨집니다. 인쇄물에는 공개된 문구만 표시됩니다.</p>
    <textarea id="ypComment" maxlength="4000" rows="5" aria-label="선생님 코멘트" placeholder="코멘트를 입력하거나 분석 결과로 초안을 만들어 보세요."></textarea>
    <div class="yp-actions">${button("ypDraft","분석 초안 만들기")}${button("ypPrivate","비공개 저장")}${button("ypPublish","학부모에게 공개",true)}${button("ypMessage","안내 문자 복사")}</div>
    </section>`:""}`;
  $("ypMonth").onchange=e=>{
   if(!/^(20\d\d|2100)-(0[1-9]|1[0-2])$/.test(e.target.value)){e.target.value=month;return}
   v.month=e.target.value;show(v);
  };
  $("ypMonthPrint").onclick=()=>printMonth(host);
  if(!editable){
   if($("ypCommentPicker"))$("ypCommentPicker").onchange=e=>{
    if(e.target.value==="")return;
    const item=d.months[Number(e.target.value)];
    if(item?.published){v.month=item.month;v.course=item.courseId;show(v)}
   };
   return;
  }
  const input=$("ypComment"),status=$("ypStatus");
  input.value=drafts.get(k)??doc?.comment??"";
  if(drafts.has(k))status.textContent="저장 전 수정 중";
  input.oninput=()=>{drafts.set(k,input.value);status.textContent=pub?"수정 중 · 이전 문구 공개 중":"저장 전 수정 중"};
  $("ypDraft").onclick=()=>{
   if(!m.now.length)return YP.toast("이 달에 채점된 성적이 없습니다.");
   if(input.value.trim()&&!confirm("현재 입력란을 새 분석 초안으로 바꿀까요?"))return;
   input.value=L.draft(m);input.oninput();input.focus();
  };
  const save=async published=>{
   const text=input.value.trim();
   if(published&&!text)return YP.toast("공개할 코멘트를 입력하세요.");
   if(published&&!confirm(`${d.student.name} 학생의 ${month} ${name(course)} 리포트에 이 코멘트를 공개할까요? 학생도 같은 링크에서 볼 수 있습니다.`))return;
   const controls=[...host.querySelectorAll(".yp-editor button, .yp-editor textarea")];
   controls.forEach(b=>b.disabled=true);status.textContent="저장 중";
   try{
    const response=await YP_API.saveMonth({studentId:d.student.studentId,courseId:course,month,comment:text,published});
    const entry=response.month;
    if(!entry||entry.month!==month||entry.courseId!==course)throw Error("저장 결과를 다시 확인해 주세요.");
    const list=d.months;
    const index=list.findIndex(x=>x.month===month&&x.courseId===course);if(index<0)list.push(entry);else list[index]=entry;
    if((drafts.get(k)??text).trim()===text)drafts.delete(k);
    if(active(v)&&v.tab==="month"&&course===v.course&&month===v.month)show(v);
    YP.toast(published?"코멘트를 공개했습니다.":"비공개로 저장했습니다.");
   }catch(e){status.textContent="저장 실패 · "+e.message}finally{controls.forEach(b=>b.disabled=false)}
  };
  $("ypPrivate").onclick=()=>save(false);$("ypPublish").onclick=()=>save(true);
  $("ypMessage").onclick=async()=>{
   const link=teacherCtx.portalLink(d.student);
   if(!d.student.portalToken||!d.student.portalFingerprint||!link)return YP.toast("학생 링크를 먼저 확인하세요.");
   const text=`안녕하세요, ${d.student.name} 학생 학부모님. Young’s Physics입니다.\n${month.replace("-","년 ")}월 ${name(course)} 학습 리포트를 안내드립니다. 아래 개인 링크의 ‘맞춤 학습 → 월간 리포트’에서 과정과 월을 선택해 주세요.\n${link}`;
   const ok=await YP.copyText(text);YP.toast(ok?"안내 문자를 복사했습니다. 전송 전 수신자를 확인하세요.":"복사하지 못했습니다.");
  };
 }

 function closeTeacher(clear=false){
  teacherPage=null;
  if(clear||(!YP_API.demo&&!YP_API.isAuthenticated()))drafts.clear();
  if($("ypTeacherHub"))$("ypTeacherHub").hidden=true;
  if($("ypTeacherContent"))$("ypTeacherContent").innerHTML="";
  if($("ypHubTitle"))$("ypHubTitle").textContent="학생별 학습 관리";
 }
 function syncSelection(state){
  if(!teacherPage)return;
  const id=teacherPage.batch?state.selectedClassId:state.selectedStudentId;
  if(String(id)!==String(teacherPage.id)||!active(teacherPage))closeTeacher();
 }
 async function openTeacher(batch){
  const ctx=teacherCtx;
  if(!YP_API.demo&&!YP_API.isAuthenticated()){closeTeacher(true);ctx.openSettings();return}
  const target=batch?ctx.selectedClass():ctx.studentById(ctx.state.selectedStudentId);
  if(!target)return YP.toast(batch?"학생이 등록된 반을 먼저 선택하세요.":"명단에서 학생을 먼저 선택하세요.");
  const hub=$("ypTeacherHub"),root=$("ypTeacherContent"),id=batch?target.classId:target.studentId;
  const v={root,teacher:true,id,batch,tab:batch?"sheets":"concepts",course:"",students:[]};
  teacherPage=v;hub.hidden=false;
  $("ypHubTitle").textContent=batch?target.className+" · 반 전체 맞춤 복습지":target.name+" 학생 · 학습 관리";
  writeIf(v,empty("학습 기록을 불러오고 있습니다."));
  hub.scrollIntoView?.({behavior:"smooth",block:"start"});
  try{
   if(batch){
    const data=await YP_API.getClassLearning(id);
    v.students=data.students.map(s=>L.prepare(s.student,{...s,overrides:data.overrides||[]}));
   }else{
    const data=await YP_API.getLearningData({studentId:id});
    v.students=[L.prepare(target,data)];
   }
   if(!active(v))return;
   if(!v.students.length)return writeIf(v,empty("반에 등록된 학생이 없습니다."));
   show(v);
  }catch(e){
   if(isCurrent(v)&&!active(v))closeTeacher(true);
   else writeIf(v,fail(e));
  }
 }
 function bindTeacher(context){
  teacherCtx=context;
  if($("ypStudyOpen"))$("ypStudyOpen").onclick=()=>openTeacher(false);
  if($("ypClassPrint"))$("ypClassPrint").onclick=()=>openTeacher(true);
  if($("ypHubClose"))$("ypHubClose").onclick=()=>closeTeacher();
 }
 async function portal(root,state){
  const v={teacher:false,root,tab:"today",auth:{token:state.token,fp:state.fp},course:"",batch:false,students:[]};
  studentPage=v;
  writeIf(v,empty("맞춤 학습 기록을 불러오고 있습니다."));
  try{
   if(!v.auth.token||!v.auth.fp||!state.data?.student)throw Error("학생 링크를 확인해 주세요.");
   const raw=await YP_API.getLearningData(v.auth);
   if(!isCurrent(v))return;
   if(state.serverInstanceId&&raw.serverInstanceId&&state.serverInstanceId!==raw.serverInstanceId)throw Error("학습 서버를 확인하세요.");
   v.students=[L.prepare(state.data.student,raw)];
   show(v);
  }catch(e){writeIf(v,fail(e))}
 }
 function leavePortal(){studentPage=null}
 function refreshPortal(){
  const v=studentPage;
  if(!v?.students.length)return;
  YP_API.getLearningData(v.auth).then(raw=>{
   if(!active(v))return;
   const d=v.students[0],list=d.attempts;
   for(const a of L.prepare(d.student,raw).attempts)if(!list.some(x=>x.attemptId===a.attemptId))list.push(a);
   list.sort((a,b)=>new Date(a.at)-new Date(b.at));
   if(v.tab==="today"&&!$("ypTodaySheet")?.children.length)show(v);
  }).catch(()=>{});
 }
 window.YPLearningUI={bindTeacher,closeTeacher,syncSelection,portal,leavePortal,refreshPortal,hasDraft:()=>drafts.size>0};
})();

