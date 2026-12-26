/* Optional rubric-based marking. Only an explicit teacher action assigns points. */
(function(){
 "use strict";
 const $=id=>document.getElementById(id), E=s=>YP.escapeHTML(String(s??""));
 const sum=values=>Math.round(values.reduce((t,n)=>t+n,0)*1e10)/1e10;
 function eligible(q){
  const r=q?.rubric;
  return ["achievement","points"].includes(q.inputMode||"achievement")&&Array.isArray(r)&&r.length>1&&r.every(v=>Number(v.points)>0)&&Math.abs(sum(r.map(v=>+v.points))-Number(q.maxPoints))<1e-7;
 }
 function valid(q,values){
  return eligible(q)&&Array.isArray(values)&&values.length===q.rubric.length&&values.every((v,j)=>Number.isFinite(v)&&Math.round(v*1e6)/1e6===v&&v>=0&&v<=Number(q.rubric[j].points));
 }
 function encode(q,a){
  if(!valid(q,a))throw Error("소문항별 배점 범위를 확인하세요.");
  const n=sum(a);
  return q.inputMode!=="points"&&q.maxPoints>1&&n===1?"P1":String(n);
 }
 function receipt(exam,record){
  const rows=exam.questions.map((q,i)=>{
   const a=record.subScores?.[q.no];
   if(!valid(q,a)||!["wrong","partial","full"].includes(record.scoring?.[i]?.status)||Math.abs(sum(a)-record.scoring[i].score)>1e-6)return "";
   return `<details class="yp-parts"><summary>${q.no}번 · ${sum(a)} / ${q.maxPoints}점</summary>${q.rubric.map((r,j)=>`<div class="yp-part-read"><span>${E(r.criterion)}</span><b>${a[j]} / ${r.points}</b></div>`).join("")}</details>`;
  }).join("");
  return rows?`<section class="yp-mark-detail"><h3>소문항별 채점 결과</h3>${rows}</section>`:"";
 }
 function reset(state,values={}){
  state.subScores=JSON.parse(JSON.stringify(values||{}));
  state.invalidParts=new Set();
 }
 function block(q,i){
  if(!eligible(q))return "";
  return `<details class="yp-parts" id="ypParts${i}"><summary id="ypPartInfo${i}">소문항 채점 · ${q.rubric.length}개</summary>
  <div class="yp-grade-tools"><button type="button" data-init="max">모두 만점</button><button type="button" data-init="zero">모두 0점</button><button type="button" data-init="direct">합계만 유지</button></div>
  ${q.rubric.map((r,j)=>`<div class="yp-mark-row"><button type="button" data-part="${j}" title="클릭하면 0점 또는 만점으로 바뀝니다">${E(r.criterion||String(j+1)+"번")}</button><label><input type="number" inputmode="decimal" step="0.000001" min="0" max="${r.points}" id="ypMark${i}_${j}" aria-label="${q.no}번 채점 항목 ${j+1} 획득 점수"> / ${r.points}</label></div>`).join("")}
  <small role="status" id="ypMarkStatus${i}"></small></details>`;
 }
 function refresh(state,i,keepFocus=false){
  const q=state.exam.questions[i],box=$("ypParts"+i);
  if(!eligible(q)||!box)return;
  const a=state.subScores?.[q.no],ok=valid(q,a);
  $("ypPartInfo"+i).textContent=ok?`소문항 ${a.length}개 · ${sum(a)}점 입력`:`소문항 채점 · ${q.rubric.length}개`;
  q.rubric.forEach((r,j)=>{
   const input=$("ypMark"+i+"_"+j);if(!input)return;
   if(!keepFocus)input.value=a?.[j]??"";
   const b=box.querySelector(`[data-part="${j}"]`);
   if(b)b.dataset.mark=a?.[j]==null?"empty":a[j]===0?"wrong":a[j]===+r.points?"full":"partial";
   input.setAttribute("aria-invalid",a&&!ok&&(a[j]===null||Math.round(a[j]*1e6)/1e6!==a[j]||a[j]<0||a[j]>+r.points)?"true":"false");
  });
  $("ypMarkStatus"+i).textContent=ok?"항목을 누르면 만점과 0점이 전환됩니다. 숫자로 부분점수를 입력하세요.":a?"모든 칸을 배점 범위 안에서 소수점 6자리 이내로 입력해 주세요.":"만점 또는 0점에서 시작하거나 각 점수를 직접 입력하세요.";
 }
 function clear(state,i){
  const q=state.exam.questions[i];if(!q)return;
  if(state.subScores)delete state.subScores[q.no];
  state.invalidParts?.delete(i);
  refresh(state,i);
 }
 function bind(state,updateQuestion,updateScore){
  const e=state.exam,host=$("ypGradeTools");if(!host)return;
  if(!state.subScores)reset(state);
  const usable=e.questions.filter(eligible);
  host.hidden=!usable.length;
  host.innerHTML=usable.length?`<div><b>소문항 간편 채점</b><small>${usable.length}문항에서 사용할 수 있습니다. 틀린 항목을 누르면 0점, 숫자를 입력하면 부분점수가 적용됩니다. 대문항 점수를 직접 바꾸면 그 문항의 세부 기록만 지워집니다.</small></div><button type="button" class="btn btn-light" id="ypToggleParts">모두 펼치기</button><button type="button" class="btn btn-primary" id="ypAllFull">미입력 항목 만점으로 시작</button>`:"";
  const commit=(q,i,a,typing=false)=>{
   state.subScores[q.no]=a;
   const ok=valid(q,a);
   if(ok)state.invalidParts.delete(i);else state.invalidParts.add(i);
   state.inputs[i]=ok?encode(q,a):"";
   state.partialModes[i]=false;
   $("qInput"+i).value=state.inputs[i]; if($("partial"+i))$("partial"+i).checked=false;
   refresh(state,i,typing);updateQuestion(i);
  };
  if(!usable.length)return;
  $("ypToggleParts").onclick=()=>{
   const boxes=e.questions.map((q,i)=>eligible(q)&&$("ypParts"+i)).filter(Boolean);
   const open=boxes.some(b=>!b.open);boxes.forEach(b=>b.open=open);
   $("ypToggleParts").textContent=open?"모두 접기":"모두 펼치기";
  };
  $("ypAllFull").onclick=()=>{
   let changed=0;
   e.questions.forEach((q,i)=>{
    if(!eligible(q)||String(state.inputs[i]??"").trim()||state.subScores[q.no])return;
    commit(q,i,q.rubric.map(r=>+r.points));$("ypParts"+i).open=true;changed++;
   });
   updateScore();$("ypToggleParts").textContent="모두 접기";YP.toast(changed?`미입력 ${changed}문항을 만점으로 채웠습니다. 감점할 항목을 확인하세요.`:"채울 수 있는 빈 문항이 없습니다.");
  };
  e.questions.forEach((q,i)=>{
   const box=$("ypParts"+i);if(!eligible(q)||!box)return;
   refresh(state,i);
   const read=()=>q.rubric.map((r,j)=>{const raw=$("ypMark"+i+"_"+j).value.trim();return raw===""?null:Number(raw)});
   box.querySelectorAll("[data-init]").forEach(btn=>btn.onclick=()=>{
    if(btn.dataset.init==="direct")clear(state,i);
    else commit(q,i,q.rubric.map(r=>btn.dataset.init==="max"?+r.points:0));
    updateScore();
   });
   q.rubric.forEach((r,j)=>{
    $("ypMark"+i+"_"+j).oninput=()=>{commit(q,i,read(),true);updateScore()};
    box.querySelector(`[data-part="${j}"]`).onclick=()=>{
     const a=state.subScores[q.no]?read():q.rubric.map(x=>+x.points);
     a[j]=a[j]===0?+r.points:0;commit(q,i,a);updateScore();
    };
   });
  });
 }
 window.YPGrading={eligible,valid,encode,receipt,reset,block,refresh,clear,bind};
})();
