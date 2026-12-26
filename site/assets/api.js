(function(){
 class YPAPIError extends Error{
  constructor(message,code,data){super(message||"서버 요청 실패");this.name="YPAPIError";this.code=code||"SERVER_ERROR";this.data=data||null}
 }
 function throwApiError_(code,message){throw new YPAPIError(message,code)}
// v3.8.0. 세부 점수는 채점 결과의 근거이며 별도로 총점에 더하지 않는다.
function checkedSubScores_(input,previous,questions,scoring) {
  const supplied=input.subScores!==undefined;
  const values=supplied?input.subScores:previous&&previous.examId===input.examId?previous.subScores:undefined;
  const out={};
  if(values===undefined)return out;
  if(!values||Object.prototype.toString.call(values)!=="[object Object]"){
    if(!supplied)return out;
    throwApiError_("SUB_SCORES_INVALID","세부 점수는 문항 번호별 배열로 입력하세요.");
  }
  const keys=Object.keys(values);
  if(supplied&&keys.length>questions.length)throwApiError_("SUB_SCORES_INVALID","세부 점수의 문항 수가 올바르지 않습니다.");
  for(const no of keys){
    const index=questions.findIndex(q=>String(q.QuestionNo)===no),entry=scoring[index],parts=values[no];
    const rubric=index>=0?YP.safeJSON(questions[index].RubricJSON,null):null;
    let valid=/^[1-9]\d*$/.test(no)&&entry&&Number.isFinite(entry.score)&&Array.isArray(rubric)&&rubric.length>0&&
      Array.isArray(parts)&&parts.length===rubric.length;
    let earned=0,possible=0;
    if(valid)for(let i=0;i<parts.length;i++){
      const limit=Number(rubric[i]&&rubric[i].points),value=parts[i];
      if(!Number.isFinite(limit)||limit<0||!Number.isFinite(value)||value<0||value>limit){valid=false;break;}
      earned+=value;possible+=limit;
    }
    if(valid&&Math.abs(possible-entry.maxPoints)<1e-8&&Math.abs(earned-entry.score)<1e-8)out[no]=parts.slice();
    else if(supplied)throwApiError_("SUB_SCORES_INVALID","세부 점수의 문항 번호, 채점 기준별 배점과 실제 점수 합계를 확인하세요.");
    // 구버전 화면에서 수정하면 여전히 유효한 문항별 세부 점수만 보존한다.
  }
  return out;
}

function validatePractice_(body) {
  if(typeof body.token!=="string"||!body.token||body.token.length>256||typeof body.fp!=="string"||!body.fp||body.fp.length>256||
     typeof body.reportToken!=="string"||!body.reportToken||body.reportToken.length>256||
     typeof body.attemptId!=="string"||!/^[A-Za-z0-9_.:-]{1,128}$/.test(body.attemptId)||
     !Number.isSafeInteger(body.questionNo)||body.questionNo<1||!["original","similar"].includes(body.kind)||
     !Number.isInteger(body.choice)||body.choice<1||body.choice>5)
    throwApiError_("PRACTICE_INVALID","학습 링크와 문항 번호, 제출 유형, 선택한 보기를 확인하세요.");
}

function existingPractice_(body,attempts) {
  const own=attempts.filter(a=>a.reportToken===body.reportToken);
  const prior=own.find(a=>a.attemptId===body.attemptId);
  if(prior){
    if(prior.questionNo!==body.questionNo||prior.kind!==body.kind||prior.choice!==body.choice)
      throwApiError_("ATTEMPT_ID_CONFLICT","같은 제출 번호에 다른 응답이 있습니다. 다시 제출하세요.");
    return prior;
  }
  const now=Date.now();
  if(own.filter(a=>now-Date.parse(a.at)<60000).length>=30||own.filter(a=>now-Date.parse(a.at)<86400000).length>=500)
    throwApiError_("PRACTICE_RATE_LIMIT","이 성적표의 제출 횟수가 많습니다. 잠시 후 다시 시도하세요.");
  return null;
}

function newPractice_(body,record,questions) {
  const matching=questions.filter(q=>Number(q.QuestionNo)===body.questionNo);
  if(record.recordVariantConflict||matching.length!==1||record.scoring&&record.scoring.length&&record.scoring.length!==questions.length)
    throwApiError_("PRACTICE_QUESTION_INVALID","이 성적표에서 해당 문항을 확인할 수 없습니다.");
  const item=matching[0],key=body.kind==="original"?"OriginalRetryJSON":"SimilarProblemJSON";
  const raw=YP.safeJSON(item[key],null),choices=raw&&raw.choices;
  const correctChoice=Number(raw&&(raw.correctChoice||raw.answerIndex));
  if(!Array.isArray(choices)||![4,5].includes(choices.length)||choices.some(x=>x==null||!String(x).trim())||
     new Set(choices.map(x=>String(x).trim().toLowerCase().replace(/\s+/g," "))).size!==choices.length||
     !Number.isInteger(correctChoice)||correctChoice<1||correctChoice>choices.length)
    throwApiError_("PRACTICE_UNAVAILABLE","검수된 객관식 보기를 확인할 수 없습니다.");
  if(body.choice>choices.length)throwApiError_("PRACTICE_INVALID","문항에 있는 보기만 선택하세요.");
  return {reportToken:body.reportToken,questionNo:body.questionNo,kind:body.kind,choice:body.choice,correct:body.choice===correctChoice,
    at:new Date().toISOString(),attemptId:body.attemptId};
}

function checkedMonth_(body,courseExists) {
  const courseId=body.courseId===undefined?"":body.courseId;
  if(typeof body.month!=="string"||!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(body.month)||
     typeof courseId!=="string"||courseId.length>100||(courseId&&courseId!=="all"&&!courseExists(courseId))||
     typeof body.comment!=="string"||body.comment.length>4000||typeof body.published!=="boolean")
    throwApiError_("MONTH_INVALID","월과 과목, 공개 여부, 코멘트 길이(최대 4,000자)를 확인하세요.");
  return {month:body.month,courseId:courseId,comment:body.comment,published:body.published,updatedAt:new Date().toISOString()};
}

// 현재 배정된 반의 합집합에서 같은 시험·같은 판본의 학생별 최신 기록만 집계한다.
function learningClassStats_(studentId,reports,all,activeIds,classIds,members) {
  const assigned=new Set(members.filter(m=>m.studentId===studentId&&classIds.has(m.classId)).map(m=>m.classId));
  if(!assigned.size)return {};
  const ids=new Set(members.filter(m=>assigned.has(m.classId)&&activeIds.has(m.studentId)).map(m=>m.studentId));
  if(ids.size<3)return {};
  const key=r=>JSON.stringify([r.examId,r.recordVariant||""]);
  const groups=new Map(reports.filter(r=>!r.recordVariantConflict).map(r=>[key(r),new Map()]));
  for(const r of all){
    const group=groups.get(key(r));
    if(!group||r.recordVariantConflict||!ids.has(r.studentId)||!Number.isFinite(r.score)||!(r.maxScore>0))continue;
    const pct=100*r.score/r.maxScore;
    if(!Number.isFinite(pct)||pct<0||pct>100+1e-8)continue;
    const date=String(r.updatedAt||r.createdAt||""),last=group.get(r.studentId);
    if(!last||date>=last.date)group.set(r.studentId,{date:date,pct:pct});
  }
  const result={};
  for(const r of reports){
    const group=groups.get(key(r));
    if(!r.recordVariantConflict&&group&&group.has(studentId)&&group.size>=3)
      result[r.token]={averagePercent:Array.from(group.values()).reduce((sum,x)=>sum+x.pct,0)/group.size,count:group.size};
  }
  return result;
}

function learningOverride_(row) {
  return {ExamId:row.ExamId,QuestionNo:Number(row.QuestionNo),AnswerJSON:row.AnswerJSON||"",
    OriginalRetryJSON:row.OriginalRetryJSON||"",SimilarProblemJSON:row.SimilarProblemJSON||""};
}

function learningReports_(reports,teacher) {
  return reports.map(report=>{
    const row=Object.assign({},report);
    if(!teacher){delete row.importSource;delete row.teacherMemo;}
    return row;
  }).sort((a,b)=>String(b.updatedAt||b.createdAt).localeCompare(String(a.updatedAt||a.createdAt)));
}


// 수업 자료 생성용 응답에는 교사용 메모, 원본 파일 정보, 학생 링크 지문을 담지 않는다.
function classLearningRows_(profiles,reports,attempts) {
  const buckets=new Map(),byToken=new Map();
  for(const p of profiles){
    if(!p.studentId||buckets.has(p.studentId))continue;
    const student={studentId:p.studentId,school:p.school,name:p.name};
    buckets.set(p.studentId,{student:student,reports:[],attempts:[]});
  }
  for(const r of learningReports_(reports,false)){
    const bucket=buckets.get(r.studentId);
    if(!bucket||!r.token)continue;
    delete r.fingerprint;
    bucket.reports.push(r);byToken.set(r.token,bucket);
  }
  for(const a of attempts){
    const bucket=byToken.get(a.reportToken);
    if(bucket)bucket.attempts.push(a);
  }
  return Array.from(buckets.values());
}

 class WeeklyAPI{
  constructor(){
   this.apiUrl="";this.demo=true;this.lastBootstrap=null;this.serverInstanceId="";
   this.hosted=!!window.YP_HOSTED_BRIDGE?.enabled;this.hostChannel=String(window.YP_HOSTED_BRIDGE?.channel||"");this.hostOrigin="";this.hostReady=false;this.hostReadyPromise=null;this.hostReadyResolve=null;this.hostSeq=0;this.hostPending=new Map();
   this.bridgeFrame=null;this.bridgeReadyPromise=null;this.bridgeReady=false;
   this.bridgeChannel="";this.bridgeSeq=0;this.bridgePending=new Map();
   this.bridgeMessageHandler=e=>this._handleBridgeMessage(e);
   window.addEventListener("message",this.bridgeMessageHandler);
   this.refreshConfig();
   if(this.hosted)setTimeout(()=>this._announceHost(),0);
  }
  refreshConfig(){
   const next=String(YP.config.apiUrl||"").trim();
   if(this.apiUrl&&this.apiUrl!==next)this._destroyBridge("API URL changed");
   this.apiUrl=next;this.demo=!this.apiUrl;
   YP.config.apiUrl=this.apiUrl;YP.config.demoMode=this.demo;
  }
  deviceLabel(){return [navigator.platform||"",navigator.userAgent||""].join(" | ").slice(0,120)}
  getSession(){
   if(this.demo)return {token:"demo-session",expiresAt:"2999-12-31T00:00:00.000Z",role:"teacher"};
   let meta={};try{meta=JSON.parse(localStorage.getItem(YP.config.sessionMetaStorage)||"{}")||{}}catch(e){}
   const token=localStorage.getItem(YP.config.sessionStorage)||"";
   return {token,expiresAt:meta.expiresAt||"",role:meta.role||""};
  }
  setSession(data){
   if(!data?.sessionToken)return;
   localStorage.setItem(YP.config.sessionStorage,String(data.sessionToken));
   localStorage.setItem(YP.config.sessionMetaStorage,JSON.stringify({expiresAt:data.expiresAt||"",role:data.role||"teacher",savedAt:new Date().toISOString()}));
  }
  clearSession(){localStorage.removeItem(YP.config.sessionStorage);localStorage.removeItem(YP.config.sessionMetaStorage)}
  isAuthenticated(){
   if(this.demo)return true;
   const s=this.getSession();if(!s.token)return false;
   if(s.expiresAt&&Date.parse(s.expiresAt)<=Date.now()){this.clearSession();return false}
   return true;
  }
  sessionExpiry(){return this.getSession().expiresAt||""}
  _announceHost(){
   if(!this.hosted||!this.hostChannel||window.parent===window)return;
   try{window.parent.postMessage({type:"YP_HOST_BRIDGE_HELLO",channel:this.hostChannel,apiVersion:String(YP.config?.buildVersion||"")},"*")}catch(e){}
  }
  _cleanupHostPending(pending){if(!pending)return;clearTimeout(pending.timer)}
  _ensureHostBridge(){
   if(!this.hosted)return Promise.reject(new YPAPIError("Apps Script 상위 통신 모드가 아닙니다.","HOST_BRIDGE_DISABLED"));
   if(!this.hostChannel)return Promise.reject(new YPAPIError("Apps Script 상위 통신 채널이 없습니다.","HOST_BRIDGE_CHANNEL_MISSING"));
   if(this.hostReady)return Promise.resolve({ready:true,origin:this.hostOrigin});
   if(this.hostReadyPromise)return this.hostReadyPromise;
   this.hostReadyPromise=new Promise((resolve,reject)=>{
    let count=0;const timer=setInterval(()=>{count++;this._announceHost();if(this.hostReady||count>80){clearInterval(timer);if(this.hostReady)resolve({ready:true,origin:this.hostOrigin});else reject(new YPAPIError("Apps Script 보안 연결 페이지가 응답하지 않습니다. GitHub Pages를 다시 열어 주세요.","HOST_BRIDGE_TIMEOUT"))}},250);
    this.hostReadyResolve=message=>{if(this.hostReady){clearInterval(timer);resolve(message)}};
   }).finally(()=>{this.hostReadyPromise=null;this.hostReadyResolve=null});
   this._announceHost();
   return this.hostReadyPromise;
  }
  async _hostRequest(action,body){
   await this._ensureHostBridge();
   const id=`yp-host-${Date.now()}-${++this.hostSeq}`,timeoutMs=action==="saveBatch"?330000:action==="syncCatalog"?120000:60000;
   return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{const pending=this.hostPending.get(id);this.hostPending.delete(id);this._cleanupHostPending(pending);reject(new YPAPIError("Apps Script 작업 응답 시간이 초과되었습니다. 저장 작업이었다면 Google Sheets를 먼저 확인하세요.","HOST_BRIDGE_RESPONSE_TIMEOUT",{action,id,timeoutMs}))},timeoutMs);
    this.hostPending.set(id,{resolve,reject,timer,action});
    try{window.parent.postMessage({type:"YP_HOST_BRIDGE_REQUEST",channel:this.hostChannel,id,body:body||{}},this.hostOrigin||"*")}catch(e){this.hostPending.delete(id);clearTimeout(timer);reject(new YPAPIError("Apps Script 보안 연결 요청을 전송하지 못했습니다.","HOST_BRIDGE_SEND_FAILED",{action,id,message:String(e&&e.message||e)}))}
   });
  }
  _newBridgeChannel(){
   const raw=crypto.randomUUID?crypto.randomUUID()+crypto.randomUUID():Date.now()+"-"+Math.random()+"-"+Math.random();
   return String(raw).replace(/[^A-Za-z0-9_-]/g,"").slice(0,96).padEnd(24,"0");
  }
  _destroyBridge(reason){
   if(this.bridgeFrame?.parentNode)this.bridgeFrame.parentNode.removeChild(this.bridgeFrame);
   this.bridgeFrame=null;this.bridgeReady=false;this.bridgeReadyPromise=null;this.bridgeChannel="";
   for(const [id,p] of this.bridgePending){this._cleanupPending(p);p.reject(new YPAPIError("Apps Script 통신 브리지가 초기화되었습니다.","BRIDGE_RESET",{id,reason}))}
   this.bridgePending.clear();
  }
  _bridgeParentOrigin(){
   const origin=String(location.origin||"").replace(/\/$/,"");
   if(!origin||origin==="null")throw new YPAPIError("GitHub Pages 주소에서 사이트를 열어야 Apps Script 자동 연결을 사용할 수 있습니다.","BRIDGE_ORIGIN_INVALID",{origin});
   return origin;
  }
  _trustedAppsScriptMessageOrigin(origin){
   const value=String(origin||"");
   let apiOrigin="";try{apiOrigin=new URL(this.apiUrl).origin}catch(e){}
   return value===apiOrigin||/^https:\/\/([a-z0-9-]+\.)*(googleusercontent\.com|google\.com)$/i.test(value);
  }
  _cleanupPending(pending){
   if(!pending)return;
   clearTimeout(pending.timer);
   try{pending.form?.remove()}catch(e){}
   try{pending.frame?.remove()}catch(e){}
  }
  _handleBridgeMessage(event){
   const message=event.data||{};
   if(this.hosted&&event.source===window.parent&&message.channel===this.hostChannel&&this._trustedAppsScriptMessageOrigin(event.origin)){
    if(message.type==="YP_HOST_BRIDGE_READY"){this.hostOrigin=event.origin;this.hostReady=true;if(this.hostReadyResolve)this.hostReadyResolve(message);return}
    if(message.type==="YP_HOST_BRIDGE_RESPONSE"&&message.id){const id=String(message.id),pending=this.hostPending.get(id);if(!pending)return;this.hostPending.delete(id);this._cleanupHostPending(pending);try{pending.resolve(this._validateApiData(message.result,pending.action))}catch(e){pending.reject(e)}return}
   }
   if(message.type==="YP_API_FORM_RESPONSE"&&message.id){
    const pending=this.bridgePending.get(String(message.id));
    if(!pending||message.channel!==pending.channel)return;
    if(!this._trustedAppsScriptMessageOrigin(event.origin))return;
    this.bridgePending.delete(String(message.id));this._cleanupPending(pending);
    try{pending.resolve(this._validateApiData(message.result,pending.action))}catch(e){pending.reject(e)}
    return;
   }
   // v3.2.3~3.2.4의 지속형 google.script.run 브리지도 기존 링크 호환용으로 수신한다.
   if(!this.bridgeFrame||event.source!==this.bridgeFrame.contentWindow)return;
   if(message.channel!==this.bridgeChannel)return;
   if(message.type==="YP_API_BRIDGE_READY"){
    this.bridgeReady=true;
    if(this._bridgeReadyResolve)this._bridgeReadyResolve(message);
    return;
   }
   if(message.type!=="YP_API_BRIDGE_RESPONSE"||!message.id)return;
   const pending=this.bridgePending.get(String(message.id));if(!pending)return;
   this.bridgePending.delete(String(message.id));this._cleanupPending(pending);
   try{pending.resolve(this._validateApiData(message.result,pending.action))}catch(e){pending.reject(e)}
  }
  _validateApiData(data,context){
   if(!data||typeof data!=="object")throw new YPAPIError("Apps Script 브리지 응답 형식이 올바르지 않습니다.","INVALID_RESPONSE",{context,data});
   if(data.serverInstanceId)this.serverInstanceId=String(data.serverInstanceId);
   if(!data.ok){
    const code=data.code||"SERVER_ERROR";
    if(["AUTH_REQUIRED","AUTH_INVALID","AUTH_EXPIRED","AUTH_REVOKED"].includes(code))this.clearSession();
    throw new YPAPIError(data.error||"서버 요청 실패",code,data.data||data)
   }
   return data;
  }
  async _fetchWithTimeout(url,init={},timeoutMs=15000){
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
   try{return await fetch(url,{...init,signal:controller.signal})}
   catch(e){if(e&&e.name==="AbortError")throw new YPAPIError("Apps Script 서버 응답 시간이 초과되었습니다.","FETCH_TIMEOUT",{url:String(url)});throw e}
   finally{clearTimeout(timer)}
  }
  _looksLikeLogin(res,text){
   const finalUrl=String(res?.url||"");
   return /accounts\.google\.com|ServiceLogin|signin/i.test(finalUrl)||/<title>\s*(Sign in|로그인)/i.test(String(text||""))||/accounts\.google\.com\/ServiceLogin/i.test(String(text||""));
  }
  async _probePublicGet(){
   try{
    const url=new URL(this.apiUrl);url.searchParams.set("action","ping");url.searchParams.set("_",String(Date.now()));
    const res=await this._fetchWithTimeout(url.toString(),{method:"GET",redirect:"follow",credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer"},12000);
    const text=await res.text(),loginRequired=this._looksLikeLogin(res,text);let json=null;try{json=JSON.parse(text)}catch(e){}
    return {reachable:true,status:res.status,url:res.url,loginRequired,json,text:text.slice(0,240)}
   }catch(e){return {reachable:false,error:String(e&&e.message||e),code:String(e&&e.code||"")}}
  }
  async _probeBridgeCheck(){
   try{
    const url=new URL(this.apiUrl);url.searchParams.set("action","bridgeCheck");url.searchParams.set("origin",this._bridgeParentOrigin());url.searchParams.set("_",String(Date.now()));
    const res=await this._fetchWithTimeout(url.toString(),{method:"GET",redirect:"follow",credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer"},12000);
    const text=await res.text();let json=null;try{json=JSON.parse(text)}catch(e){}
    return {reachable:true,status:res.status,url:res.url,json,text:text.slice(0,300)};
   }catch(e){return {reachable:false,error:String(e&&e.message||e),code:String(e&&e.code||"")}}
  }
  async _bridgeDiagnostic(action,cause){
   const probe=await this._probePublicGet();
   if(probe.loginRequired){
    throw new YPAPIError("PIN 확인 전에 Apps Script 웹 앱 접근이 차단되었습니다. 배포를 ‘실행 사용자: 나’, ‘액세스 권한: 로그인 없이 모든 사용자’로 새 버전 배포하세요.","DEPLOYMENT_ACCESS",{action,cause,probe,apiUrl:this.apiUrl});
   }
   if(probe.reachable&&probe.json?.ok){
    const bridgeCheck=await this._probeBridgeCheck();
    if(bridgeCheck.json&&bridgeCheck.json.ok===false&&bridgeCheck.json.code==="BRIDGE_ORIGIN_DENIED"){
     const allowed=bridgeCheck.json.data?.allowedOrigins||[];
     throw new YPAPIError("현재 GitHub Pages 주소가 Apps Script 허용 주소와 다릅니다. Apps Script에서 setSiteOrigins()를 실행해 저장소 경로를 제외한 현재 origin을 등록하거나, 입력란을 비워 제한을 해제하세요.","BRIDGE_ORIGIN_DENIED",{action,cause,probe,bridgeCheck,allowedOrigins:allowed,siteOrigin:location.origin,apiUrl:this.apiUrl});
    }
    if(bridgeCheck.json&&bridgeCheck.json.ok===false){
     throw new YPAPIError(bridgeCheck.json.error||"Apps Script 통신 브리지 설정을 확인하지 못했습니다.",bridgeCheck.json.code||"BRIDGE_CONFIG_ERROR",{action,cause,probe,bridgeCheck,apiUrl:this.apiUrl});
    }
    throw new YPAPIError("Apps Script GET은 정상이나 브라우저가 POST 응답 브리지를 받지 못했습니다. Code.gs와 GitHub 파일을 v3.2.5로 함께 교체하고 Apps Script를 새 버전 배포한 뒤 강력 새로고침하세요.","FORM_BRIDGE_TIMEOUT",{action,cause,probe,bridgeCheck,siteOrigin:location.origin,apiUrl:this.apiUrl});
   }
   throw new YPAPIError("Apps Script 서버에 연결하지 못했습니다. GitHub의 YP_API_URL이 최신 /exec 주소인지, 웹 앱이 익명 접근으로 배포되었는지 확인하세요.","FETCH_FAILED",{action,cause,probe,apiUrl:this.apiUrl});
  }
  async _ensureBridge(){
   this.refreshConfig();
   if(this.demo)return null;
   if(this.bridgeReady&&this.bridgeFrame)return {ready:true};
   if(this.bridgeReadyPromise)return this.bridgeReadyPromise;
   const parentOrigin=this._bridgeParentOrigin();
   this.bridgeChannel=this._newBridgeChannel();
   const src=new URL(this.apiUrl);src.searchParams.set("action","bridge");src.searchParams.set("origin",parentOrigin);src.searchParams.set("channel",this.bridgeChannel);src.searchParams.set("v",String(YP.config.buildVersion||Date.now()));
   const frame=document.createElement("iframe");
   frame.setAttribute("aria-hidden","true");frame.tabIndex=-1;frame.title="Young's Physics Apps Script bridge";
   frame.style.cssText="position:fixed!important;width:1px!important;height:1px!important;left:-10000px!important;top:-10000px!important;border:0!important;opacity:0!important;pointer-events:none!important";
   this.bridgeFrame=frame;
   this.bridgeReadyPromise=new Promise((resolve,reject)=>{
    let settled=false;
    const timer=setTimeout(()=>{
     if(settled)return;settled=true;this._bridgeReadyResolve=null;
     reject(new YPAPIError("Apps Script 통신 브리지 준비 시간이 초과되었습니다.","BRIDGE_LOAD_TIMEOUT",{src:src.toString()}));
    },20000);
    this._bridgeReadyResolve=message=>{if(settled)return;settled=true;clearTimeout(timer);this._bridgeReadyResolve=null;resolve(message)};
    frame.onerror=()=>{if(settled)return;settled=true;clearTimeout(timer);this._bridgeReadyResolve=null;reject(new YPAPIError("Apps Script 통신 브리지 페이지를 불러오지 못했습니다.","BRIDGE_LOAD_FAILED",{src:src.toString()}))};
   });
   frame.src=src.toString();document.body.appendChild(frame);
   try{return await this.bridgeReadyPromise}catch(e){this._destroyBridge("bridge-load-failed");throw e}
  }
  _hiddenInput(form,name,value){
   const input=document.createElement("input");input.type="hidden";input.name=name;input.value=String(value??"");form.appendChild(input);
  }
  _formPostRequest(action,body){
   const id=`yp-${Date.now()}-${++this.bridgeSeq}`,channel=this._newBridgeChannel();
   const timeoutMs=action==="saveBatch"?330000:action==="syncCatalog"?120000:60000;
   const frame=document.createElement("iframe"),frameName=`yp-form-bridge-${Date.now()}-${this.bridgeSeq}`;
   frame.name=frameName;frame.id=frameName;frame.setAttribute("aria-hidden","true");frame.tabIndex=-1;frame.title="Young's Physics Apps Script form bridge";
   frame.style.cssText="position:fixed!important;width:1px!important;height:1px!important;left:-10000px!important;top:-10000px!important;border:0!important;opacity:0!important;pointer-events:none!important";
   const form=document.createElement("form");form.method="POST";form.action=this.apiUrl;form.target=frameName;form.acceptCharset="UTF-8";form.enctype="application/x-www-form-urlencoded";form.style.display="none";
   this._hiddenInput(form,"__ypTransport","form-post");
   this._hiddenInput(form,"origin",this._bridgeParentOrigin());
   this._hiddenInput(form,"channel",channel);
   this._hiddenInput(form,"id",id);
   this._hiddenInput(form,"payload",JSON.stringify(body||{}));
   return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{
     const pending=this.bridgePending.get(id);this.bridgePending.delete(id);this._cleanupPending(pending||{frame,form,timer});
     reject(new YPAPIError("Apps Script 작업 응답이 지연되고 있습니다. 저장 작업이었다면 Google Sheets를 먼저 확인한 뒤 중복 실행하지 마세요.","FORM_BRIDGE_RESPONSE_TIMEOUT",{action,id,timeoutMs}));
    },timeoutMs);
    this.bridgePending.set(id,{resolve,reject,timer,action,channel,frame,form});
    frame.onerror=()=>{
     const pending=this.bridgePending.get(id);if(!pending)return;this.bridgePending.delete(id);this._cleanupPending(pending);
     reject(new YPAPIError("Apps Script POST 응답 브리지 페이지를 불러오지 못했습니다.","FORM_BRIDGE_LOAD_FAILED",{action,id}));
    };
    try{
     document.body.appendChild(frame);document.body.appendChild(form);form.submit();
     // 제출 후 form은 제거해도 대상 iframe의 네비게이션은 계속된다.
     setTimeout(()=>{try{form.remove()}catch(e){}},0);
    }catch(e){
     const pending=this.bridgePending.get(id);this.bridgePending.delete(id);this._cleanupPending(pending||{frame,form,timer});
     reject(new YPAPIError("Apps Script POST 브리지 요청을 전송하지 못했습니다.","FORM_BRIDGE_SEND_FAILED",{action,id,message:String(e&&e.message||e)}));
    }
   });
  }
  async _bridgeRequest(action,body){
   try{return await this._formPostRequest(action,body)}
   catch(e){
    if(["FORM_BRIDGE_RESPONSE_TIMEOUT","FORM_BRIDGE_LOAD_FAILED","FORM_BRIDGE_SEND_FAILED"].includes(String(e&&e.code||""))){
     return this._bridgeDiagnostic(action,{code:e.code||"",message:e.message||String(e)});
    }
    throw e;
   }
  }
  async request(action,payload={},options={}){
   this.refreshConfig();
   if(this.demo)return this.demoRequest(action,payload,options);
   const body={action,...payload};
   if(options.auth){const token=this.getSession().token;if(token)body.sessionToken=token}
   if(this.hosted)return this._hostRequest(action,body);
   return this._bridgeRequest(action,body);
  }
  async getReport(token,fp){return this.request("getReport",{token,fp})}
  getClassLearning(classId){return this.request("getClassLearning",{classId},{auth:true})}
  getLearningData(params={}){return this.request("getLearningData",params,{auth:params.token===undefined&&params.fp===undefined})}
  saveMonth(params){return this.request("saveMonth",params,{auth:true})}
  savePractice(params){return this.request("savePractice",params)}
  getStudentPortal(token,fp){return this.request("getStudentPortal",{token,fp})}
  getStudentExamDetail(token,fp,reportToken){return this.request("getStudentExamDetail",{token,fp,reportToken})}
  bootstrap(){return this.request("bootstrap").then(d=>(this.lastBootstrap=d,d))}
  ping(){return this.request("ping",{},this.isAuthenticated()?{auth:true}:{})}
  async login(pin){const d=await this.request("teacherLogin",{teacherPin:String(pin||""),deviceLabel:this.deviceLabel()});this.setSession(d);return d}
  async claimDevice(setupToken){const d=await this.request("claimDevice",{setupToken:String(setupToken||""),deviceLabel:this.deviceLabel()});this.setSession(d);return d}
  async sessionStatus(){const d=await this.request("sessionStatus",{sessionToken:this.getSession().token});return d}
  createDeviceSetupToken(){return this.request("createDeviceSetupToken",{},{auth:true})}
  listReports(filters={}){return this.request("listReports",filters,{auth:true})}
  listStudents(filters={}){return this.request("listStudents",filters,{auth:true})}
  previewStudentMerge(sourceStudentId,targetStudentId){return this.request("previewStudentMerge",{sourceStudentId,targetStudentId},{auth:true})}
  mergeStudentProfiles(options){return this.request("mergeStudentProfiles",options,{auth:true})}
  listClasses(){return this.request("listClasses",{},{auth:true})}
  saveClass(classInfo){return this.request("saveClass",{classInfo},{auth:true})}
  deleteClass(classId){return this.request("deleteClass",{classId},{auth:true})}
  saveStudentProfile(student){return this.request("saveStudentProfile",{student},{auth:true})}
  addStudentToClass(classId,studentId){return this.request("addStudentToClass",{classId,studentId},{auth:true})}
  removeStudentFromClass(classId,studentId){return this.request("removeStudentFromClass",{classId,studentId},{auth:true})}
  reissueStudentPortal(studentId){return this.request("reissueStudentPortal",{studentId},{auth:true})}
  migrateStudentPortals(batchSize=300){return this.request("migrateStudentPortals",{batchSize},{auth:true})}
  getQuestions(examId){return this.request("getQuestions",{examId:String(examId||"")},{auth:true})}
  async _ensureRecordVariantServer(examId){
    const ex=YP.getExam(examId),base=ex?.sourceExamId?YP.getExam(ex.sourceExamId):ex;if(!YP.hasRecordVariants(base))return;
    if(this.demo)return;
    const data=await this.request("getQuestions",{examId:base.examId},{auth:true});
    if(data.recordVariantsSupported!==true)throw new YPAPIError("물리2 3회차의 기존 기록을 보호하기 위해 저장을 중단했습니다. Apps Script를 v3.7.17로 업데이트하고 시험 설정을 동기화해 주세요.","RECORD_VARIANTS_SERVER_UPDATE_REQUIRED");
    if(!Array.isArray(data.questions)||data.questions.length!==base.questions.length)throw new YPAPIError("서버의 물리2 3회차 문항 수가 다릅니다. 시험 설정을 동기화한 뒤 다시 저장하세요.","RECORD_VARIANT_QUESTIONS_MISMATCH");
    YP.mergeExamQuestions(base,data.questions);
  }
  _validateVariantRecordWrite(record){
    const info=YP.getRecordVariantInfo(record);if(!info||!YP.hasRecordVariants(info.base))return;
    if(info.conflict||record.resultInputs?.length!==info.exam.questions.length)throw new YPAPIError(info.error||"이 기록의 문항 수와 입력값이 일치하지 않습니다. 기존 기록은 변경하지 않았습니다.","RECORD_VARIANT_CONFLICT");
    if((info.variant||info.exam.recordOnly)&&!record.token)throw new YPAPIError("보관된 개념정리는 기존 기록만 수정할 수 있습니다. 새 성적은 현재 8문항 시험에서 입력하세요.","RECORD_VARIANT_NEW_RECORD_FORBIDDEN");
  }
  async saveQuestionAnswers(examId,questions,revisionNote=""){
    if(YP.getExam(examId)?.recordOnly)throw new YPAPIError("보관된 기존 기록에서는 정답을 수정할 수 없습니다.","ARCHIVED_QUESTION_EDIT_FORBIDDEN");
    await this._ensureRecordVariantServer(examId);return this.request("saveQuestionAnswers",{examId:String(examId||""),questions:Array.isArray(questions)?questions:[],revisionNote:String(revisionNote||""),...(YP.hasRecordVariants(YP.getExam(examId))?{expectedQuestionCount:YP.getExam(examId).questions.length}:{})},{auth:true});
  }
  async clearQuestionAnswerOverrides(examId,questionNos=[]){
    if(YP.getExam(examId)?.recordOnly)throw new YPAPIError("보관된 기존 기록에서는 정답을 초기화할 수 없습니다.","ARCHIVED_QUESTION_EDIT_FORBIDDEN");
    await this._ensureRecordVariantServer(examId);return this.request("clearQuestionAnswerOverrides",{examId:String(examId||""),questionNos:Array.isArray(questionNos)?questionNos:[],...(YP.hasRecordVariants(YP.getExam(examId))?{expectedQuestionCount:YP.getExam(examId).questions.length}:{})},{auth:true});
  }
  async _ensureLearningServer(records){
    if(this.demo||!records.some(r=>r?.subScores!==undefined))return;
    const boot=await this.bootstrap();
    if(!boot.learningVersion)throw new YPAPIError("세부 점수를 보존하려면 Apps Script를 v3.8.0 이상으로 업데이트하세요. 성적은 변경하지 않았습니다.","LEARNING_SERVER_UPDATE_REQUIRED");
  }
  async saveReport(record){this._validateVariantRecordWrite(record);await this._ensureLearningServer([record]);await this._ensureRecordVariantServer(record.examId);return this.request("saveReport",{record},{auth:true})}
  async saveBatch(records){
    for(const record of records||[])this._validateVariantRecordWrite(record);
    await this._ensureLearningServer(records||[]);
    for(const examId of new Set((records||[]).map(r=>r.examId)))await this._ensureRecordVariantServer(examId);
    return this.request("saveBatch",{records},{auth:true});
  }
  deleteReport(token){return this.request("deleteReport",{token},{auth:true})}
  async syncCatalog(){
    if(!this.demo&&YP.catalog.exams.some(e=>e.inputProfile?.recordVariants?.length)){
      const boot=await this.bootstrap();if(boot.recordVariantsSupported!==true)throw new YPAPIError("기존 16문항 기록과 정답 수정본을 보존하려면 Apps Script v3.7.17 업데이트가 먼저 필요합니다. 시험 설정 동기화는 실행하지 않았습니다.","RECORD_VARIANTS_SERVER_UPDATE_REQUIRED");
    }
    return this.request("syncCatalog",{catalog:YP.catalog},{auth:true});
  }
  getExamStats(examId){return this.request("getExamStats",{examId})}
  checkIntegrity(){return this.request("checkIntegrity",{},{auth:true})}
  _demoKey(){return YP.config.cachePrefix+"demo_reports_v2"}
  _questionOverrideKey(){return YP.config.cachePrefix+"demo_question_overrides_v1"}
  _loadQuestionOverrides(){let data={};try{data=JSON.parse(localStorage.getItem(this._questionOverrideKey())||"{}")||{}}catch(e){}return data&&typeof data==="object"?data:{}}
  _saveQuestionOverrides(data){localStorage.setItem(this._questionOverrideKey(),JSON.stringify(data||{}))}
  _questionToRow(examId,q,overrideUpdatedAt=""){
    return {ExamId:examId,QuestionNo:q.no,Type:q.type,InputMode:q.inputMode||"achievement",MaxPoints:q.maxPoints,Unit:q.unit||"",Topic:q.topic||"",Difficulty:q.difficulty||"",AnswerJSON:JSON.stringify({display:q.answer,answerKey:q.answerKey,acceptableAnswers:q.acceptableAnswers||[]}),RubricJSON:JSON.stringify(q.rubric||[]),ExplanationJSON:JSON.stringify({steps:q.explanation||[],formulas:q.formulas||[],commonMistakes:q.commonMistakes||[]}),OriginalRetryJSON:JSON.stringify(q.originalRetry||{}),SimilarProblemJSON:JSON.stringify(q.similarProblem||{}),ReviewStatus:q.reviewStatus||"",CorrectionNote:q.correctionNote||"",ImageJSON:JSON.stringify(q.image||{}),OverrideUpdatedAt:overrideUpdatedAt||""}
  }
  _variantDemoOverrides(){
    const all=this._loadQuestionOverrides();let changed=false;
    for(const base of YP.catalog.exams){
      const archiveId=base.inputProfile?.recordVariants?.[0]?.archiveExamId;if(!archiveId||!all[base.examId])continue;
      const source=all[base.examId],archive=all[archiveId]||{};
      for(const no of Object.keys(source)){if(source[no]?.recordVariant!==undefined)continue;if(!archive[no])archive[no]=source[no];delete source[no];changed=true}
      if(Object.keys(archive).length)all[archiveId]=archive;
    }
    if(changed)this._saveQuestionOverrides(all);return all;
  }
  _demoQuestionRows(examId,record=null){
    const exam=record?YP.getExamForRecord(record):YP.getExam(examId);if(!exam)return [];
    const sourceId=exam.resolvedExamId||exam.examId,overrides=this._variantDemoOverrides()[sourceId]||{};
    return (exam.questions||[]).map(q=>{const o=overrides[String(q.no)]||null,merged=o?{...YP.clone(q),...o,originalRetry:YP.normalizeChoiceChallenge(o.originalRetry).valid?o.originalRetry:q.originalRetry,similarProblem:YP.normalizeChoiceChallenge(o.similarProblem).valid?o.similarProblem:q.similarProblem}:YP.clone(q);return this._questionToRow(sourceId,merged,o?.updatedAt||"")})
  }
  _loadDemo(){let rows;try{rows=JSON.parse(localStorage.getItem(this._demoKey())||"null")}catch(e){}if(!Array.isArray(rows)){rows=JSON.parse(JSON.stringify(window.YP_DEMO_DATA?.reports||[]));localStorage.setItem(this._demoKey(),JSON.stringify(rows))}return rows}
  _saveDemo(rows){localStorage.setItem(this._demoKey(),JSON.stringify(rows))}
  _demoClassesKey(){return YP.config.cachePrefix+"demo_classes_v1"}
  _demoClassMembersKey(){return YP.config.cachePrefix+"demo_class_members_v1"}
  _loadDemoClasses(){let rows=[];try{rows=JSON.parse(localStorage.getItem(this._demoClassesKey())||"[]")||[]}catch(e){}return Array.isArray(rows)?rows:[]}
  _saveDemoClasses(rows){localStorage.setItem(this._demoClassesKey(),JSON.stringify(rows||[]))}
  _loadDemoClassMembers(){let rows=[];try{rows=JSON.parse(localStorage.getItem(this._demoClassMembersKey())||"[]")||[]}catch(e){}return Array.isArray(rows)?rows:[]}
  _saveDemoClassMembers(rows){localStorage.setItem(this._demoClassMembersKey(),JSON.stringify(rows||[]))}
  _normalize(r){return YP.normalizeRecord(r)}
  async _fp(token,examId,school,name){const data=new TextEncoder().encode([token,examId,school,name,"youngs-demo-v2"].join("|"));if(crypto.subtle){const hash=await crypto.subtle.digest("SHA-256",data);return Array.from(new Uint8Array(hash)).slice(0,12).map(x=>x.toString(16).padStart(2,"0")).join("")}return btoa(String.fromCharCode(...data)).replace(/[^a-z0-9]/gi,"").slice(0,24)}
  _newToken(){return (crypto.randomUUID?crypto.randomUUID():"t-"+Date.now()+"-"+Math.random().toString(36).slice(2)).replace(/-/g,"")}
  _demoStudentKey(record){return [YP.normalizeIdentity(YP.normalizeSchool(record.school)),YP.normalizeIdentity(record.name)].join("|")}
  _demoStudentProfile(record){
    const hex=value=>Array.from(new TextEncoder().encode(value)).map(x=>x.toString(16).padStart(2,"0")).join("");
    const legacy=hex(this._demoStudentKey(record)).slice(0,32)||"student";
    const studentId=String(record.studentId||"demo-stu-"+legacy);
    const slug=studentId.startsWith("demo-stu-")?studentId.slice(9):"id-"+hex(studentId);
    return {studentId,portalToken:"demo-portal-"+slug,portalFingerprint:"demo-portal-fp-"+slug,school:YP.normalizeSchool(record.school),name:String(record.name||""),grade:String(record.grade||""),classNo:String(record.classNo||""),createdAt:record.createdAt||new Date().toISOString(),updatedAt:record.updatedAt||new Date().toISOString()};
  }
  _demoProfiles(rows){const map=new Map();(rows||[]).forEach(raw=>{const r=this._normalize(raw),p=this._demoStudentProfile(r),entry=map.get(p.studentId)||{...p,records:[]};entry.records.push({...r,studentId:p.studentId});if(String(r.updatedAt||"")>String(entry.updatedAt||""))entry.updatedAt=r.updatedAt;map.set(p.studentId,entry)});return [...map.values()]}
  _learningList(key){
    const raw=localStorage.getItem(YP.config.cachePrefix+"demo_learning_v1_"+key);
    if(!raw)return [];
    try{const value=JSON.parse(raw);if(Array.isArray(value))return value}catch(e){}
    throw new YPAPIError("데모 학습 데이터를 읽지 못했습니다. 저장된 내용은 변경하지 않았습니다.","LEARNING_DATA_INVALID");
  }
  _saveLearningList(key,values){localStorage.setItem(YP.config.cachePrefix+"demo_learning_v1_"+key,JSON.stringify(values))}
  _demoPortal(profiles,payload){
    const profile=profiles.find(p=>p.portalToken===payload.token);
    if(!profile||profile.portalFingerprint!==payload.fp)throw new YPAPIError("학생 통합 링크를 확인할 수 없습니다.","PORTAL_FINGERPRINT_MISMATCH");
    return profile;
  }
  _demoLearningOverrides(reports){
    const overrides=[];
    const changed=this._variantDemoOverrides(),seen=new Set();
    for(const report of reports){
      const source=report.resolvedExamId||report.examId;
      if(report.recordVariantConflict||seen.has(source)||!changed[source])continue;
      seen.add(source);
      for(const row of this._demoQuestionRows(report.examId,report)){
        if(changed[source][String(row.QuestionNo)])overrides.push(learningOverride_(row));
      }
    }
    return overrides;
  }
  _demoClassLearning(rows,classId){
    if(!classId||!this._loadDemoClasses().some(c=>c.classId===classId&&c.active!==false))
      throw new YPAPIError("활성 반을 선택하세요.","CLASS_NOT_FOUND");
    const ids=new Set(this._loadDemoClassMembers().filter(m=>m.classId===classId&&m.active!==false).map(m=>m.studentId));
    const profiles=this._demoProfiles(rows).filter(p=>ids.has(p.studentId));
    const reports=profiles.flatMap(p=>p.records),attempts=reports.flatMap(r=>this._learningList("attempts_"+r.token));
    return {ok:true,demo:true,students:classLearningRows_(profiles,reports,attempts),overrides:this._demoLearningOverrides(reports),
      recordVariantsSupported:true,serverInstanceId:"demo-local"};
  }
  _demoLearningData(rows,payload){
    const profiles=this._demoProfiles(rows),teacher=payload.token===undefined&&payload.fp===undefined;
    const profile=teacher?profiles.find(p=>p.studentId===payload.studentId):this._demoPortal(profiles,payload);
    if(!profile)throw new YPAPIError("학생 프로필을 찾을 수 없습니다.","STUDENT_NOT_FOUND");
    const reports=learningReports_(profile.records,teacher),id=profile.studentId,overrides=this._demoLearningOverrides(reports);
    const attempts=reports.flatMap(r=>this._learningList("attempts_"+r.token).filter(a=>a.reportToken===r.token));
    const months=this._learningList("months_"+id).filter(m=>teacher||m.published===true);
    const activeIds=new Set(profiles.map(p=>p.studentId)),classIds=new Set(this._loadDemoClasses().filter(c=>c.active!==false).map(c=>c.classId));
    const members=this._loadDemoClassMembers().filter(m=>m.active!==false);
    const classStats=learningClassStats_(id,reports,profiles.flatMap(p=>p.records),activeIds,classIds,members);
    return {ok:true,demo:true,reports,attempts,months,overrides,classStats,recordVariantsSupported:true,serverInstanceId:"demo-local"};
  }
  _demoSaveMonth(rows,payload){
    const profile=this._demoProfiles(rows).find(p=>p.studentId===payload.studentId);
    if(!profile)throw new YPAPIError("학생 프로필을 찾을 수 없습니다.","STUDENT_NOT_FOUND");
    const month=checkedMonth_(payload,course=>!!YP.getCourse(course)),key="months_"+profile.studentId,months=this._learningList(key);
    const index=months.findIndex(m=>m.month===month.month&&m.courseId===month.courseId);
    if(index<0)months.push(month);else months[index]=month;
    this._saveLearningList(key,months);
    return {ok:true,demo:true,month};
  }
  async _demoSavePractice(rows,payload){
    validatePractice_(payload);
    let report;
    if(payload.token===payload.reportToken){
      const row=rows.find(r=>r.token===payload.token);
      if(!row||row.fingerprint!==payload.fp||(!row.token.startsWith("demo-")&&await this._fp(row.token,row.examId,row.school||"미기입",row.name)!==row.fingerprint))
        throw new YPAPIError("학생 지문 검증에 실패했습니다.","FINGERPRINT_MISMATCH");
      report=this._normalize(row);
    }else{
      const profile=this._demoPortal(this._demoProfiles(rows),payload);
      report=profile.records.find(r=>r.token===payload.reportToken);
      if(!report)throw new YPAPIError("이 링크로 해당 성적표에 제출할 수 없습니다.","PORTAL_REPORT_MISMATCH");
    }
    const key="attempts_"+report.token,attempts=this._learningList(key);
    const prior=existingPractice_(payload,attempts);
    if(prior)return {ok:true,demo:true,attempt:prior};
    const attempt=newPractice_(payload,report,this._demoQuestionRows(report.examId,report));
    this._saveLearningList(key,[...attempts,attempt]);
    return {ok:true,demo:true,attempt};
  }
  async demoRequest(action,payload={}){
    let rows=this._loadDemo();
    if(action==="getClassLearning")return this._demoClassLearning(rows,payload.classId);
    if(action==="getLearningData")return this._demoLearningData(rows,payload);
    if(action==="saveMonth")return this._demoSaveMonth(rows,payload);
    if(action==="savePractice")return this._demoSavePractice(rows,payload);
    if(action==="bootstrap")return {ok:true,demo:true,learningVersion:"3.8.0",recordVariantsSupported:true,apiVersion:"demo",featureVersion:"3.6.0-class-roster-record-manager",serverInstanceId:"demo-local",authMode:"demo",teacherPinConfigured:true,sessionTtlDays:999};
    if(action==="teacherLogin"||action==="claimDevice")return {ok:true,demo:true,authenticated:true,sessionToken:"demo-session",expiresAt:"2999-12-31T00:00:00.000Z",role:"teacher"};
    if(action==="sessionStatus")return {ok:true,demo:true,authenticated:true,expiresAt:"2999-12-31T00:00:00.000Z",role:"teacher"};
    if(action==="createDeviceSetupToken")return {ok:true,demo:true,setupToken:"demo-setup-token",expiresAt:new Date(Date.now()+600000).toISOString(),oneTime:true};
    if(action==="ping")return {ok:true,demo:true,message:"데모 저장소 연결 정상",serverInstanceId:"demo-local"};
    if(action==="syncCatalog")return {ok:true,demo:true,courses:YP.catalog.courses.length,exams:YP.catalog.exams.length,questions:YP.readyExams().reduce((a,e)=>a+(e.questions?.length||0),0)};
    if(action==="getQuestions")return {ok:true,demo:true,recordVariantsSupported:true,questionSourceExamId:String(payload.examId||""),questions:this._demoQuestionRows(String(payload.examId||""))};
    if(action==="saveQuestionAnswers"){
      const examId=String(payload.examId||""),exam=YP.getExam(examId);if(!exam)throw new YPAPIError("시험 문항을 찾을 수 없습니다.","QUESTIONS_NOT_FOUND");
      if(exam.recordOnly)throw new YPAPIError("보관된 기존 기록에서는 정답을 수정할 수 없습니다.","ARCHIVED_QUESTION_EDIT_FORBIDDEN");
      const all=this._variantDemoOverrides(),bucket=all[examId]||{},now=new Date().toISOString();
      for(const item of payload.questions||[]){const no=Number(item.no),base=exam.questions.find(q=>Number(q.no)===no);if(!base)throw new YPAPIError(`${no}번 문항을 찾을 수 없습니다.`,"QUESTION_NO_INVALID");bucket[String(no)]={answer:String(item.answer??base.answer),answerKey:item.answerKey??base.answerKey,acceptableAnswers:item.acceptableAnswers||base.acceptableAnswers||[],originalRetry:YP.clone(item.originalRetry||base.originalRetry),similarProblem:YP.clone(item.similarProblem||base.similarProblem),revisionNote:String(item.revisionNote||payload.revisionNote||""),updatedAt:now,...(YP.hasRecordVariants(exam)?{recordVariant:""}:{})}}
      all[examId]=bucket;this._saveQuestionOverrides(all);return {ok:true,demo:true,examId,count:(payload.questions||[]).length,questions:this._demoQuestionRows(examId),updatedAt:now};
    }
    if(action==="clearQuestionAnswerOverrides"){
      if(YP.getExam(String(payload.examId||""))?.recordOnly)throw new YPAPIError("보관된 기존 기록에서는 정답을 초기화할 수 없습니다.","ARCHIVED_QUESTION_EDIT_FORBIDDEN");
      const examId=String(payload.examId||""),all=this._variantDemoOverrides(),bucket=all[examId]||{},selected=new Set((payload.questionNos||[]).map(Number));let deleted=0;
      Object.keys(bucket).forEach(k=>{if(!selected.size||selected.has(Number(k))){delete bucket[k];deleted++}});if(Object.keys(bucket).length)all[examId]=bucket;else delete all[examId];this._saveQuestionOverrides(all);return {ok:true,demo:true,examId,deleted,questions:this._demoQuestionRows(examId)};
    }
    if(action==="previewStudentMerge"||action==="mergeStudentProfiles")throw new YPAPIError("학생 병합은 실제 Apps Script 교사 연결에서만 가능합니다.","MERGE_REQUIRES_SERVER");
    if(action==="listClasses"){const students=this._demoProfiles(rows).map(p=>{const summary=YP.computeStudentPortalCumulative(p.records),latest=summary.reports[0]||null;return {...p,reportCount:p.records.length,averagePercent:summary.cumulative.averagePercent,latestReport:latest?{reportToken:latest.reportToken,examId:latest.examId,title:latest.title,score:latest.score,maxScore:latest.maxScore,percent:latest.percent,updatedAt:latest.updatedAt}:null,records:undefined}}),studentMap=new Map(students.map(x=>[String(x.studentId),x])),members=this._loadDemoClassMembers().filter(x=>x.active!==false),classes=this._loadDemoClasses().filter(x=>x.active!==false).sort((a,b)=>(Number(a.sortOrder||0)-Number(b.sortOrder||0))||String(a.className).localeCompare(String(b.className))),assigned=new Set();classes.forEach(c=>{c.students=members.filter(m=>m.classId===c.classId).map(m=>studentMap.get(String(m.studentId))).filter(Boolean);c.students.forEach(st=>assigned.add(String(st.studentId)));c.memberCount=c.students.length});return {ok:true,classes,unassignedStudents:students.filter(st=>!assigned.has(String(st.studentId))),serverInstanceId:"demo-local",featureVersion:"3.6.0-class-roster-record-manager"}}
    if(action==="saveClass"){const input=payload.classInfo||payload.class||{},name=String(input.className||input.name||"").trim();if(!name)throw new YPAPIError("반 이름을 입력하세요.","CLASS_NAME_REQUIRED");let classes=this._loadDemoClasses(),c=input.classId?classes.find(x=>x.classId===input.classId):null;if(c){c.className=name;c.updatedAt=new Date().toISOString();c.active=true}else{c={classId:"cls_demo_"+this._newToken(),className:name,sortOrder:Number(input.sortOrder||999),createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),active:true};classes.push(c)}this._saveDemoClasses(classes);return {ok:true,classInfo:c}}
    if(action==="deleteClass"){let classes=this._loadDemoClasses(),members=this._loadDemoClassMembers(),deleted=0,unassignedMembers=0;classes.forEach(c=>{if(c.classId===payload.classId&&c.active!==false){c.active=false;deleted=1}});members.forEach(m=>{if(m.classId===payload.classId&&m.active!==false){m.active=false;unassignedMembers++}});this._saveDemoClasses(classes);this._saveDemoClassMembers(members);return {ok:true,deleted,unassignedMembers}}
    if(action==="saveStudentProfile"){const input=payload.student||{},name=String(input.name||"").trim();if(!name)throw new YPAPIError("학생 이름이 필요합니다.","NAME_REQUIRED");const school=YP.normalizeSchool(input.school),p={studentId:input.studentId||"stu_demo_"+this._newToken(),portalToken:"sp_demo_"+this._newToken(),portalFingerprint:"demo-fp",school,name,grade:String(input.grade||""),classNo:String(input.classNo||""),externalId:String(input.externalStudentId||input.externalId||""),reportCount:0,averagePercent:0,latestReport:null,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};if(input.classId){let members=this._loadDemoClassMembers();members.push({classId:input.classId,studentId:p.studentId,active:true});this._saveDemoClassMembers(members)}return {ok:true,student:p,featureVersion:"3.6.0-class-roster-record-manager"}}
    if(action==="addStudentToClass"){let members=this._loadDemoClassMembers(),m=members.find(x=>x.classId===payload.classId&&x.studentId===payload.studentId);if(m)m.active=true;else members.push({classId:payload.classId,studentId:payload.studentId,active:true});this._saveDemoClassMembers(members);return {ok:true,classId:payload.classId,studentId:payload.studentId}}
    if(action==="removeStudentFromClass"){let members=this._loadDemoClassMembers(),removed=0;members.forEach(m=>{if(m.classId===payload.classId&&m.studentId===payload.studentId&&m.active!==false){m.active=false;removed=1}});this._saveDemoClassMembers(members);return {ok:true,removed}}
    if(action==="listReports"){const list=rows.map(r=>{const n=this._normalize(r),p=this._demoStudentProfile(n);return {...n,studentId:n.studentId||p.studentId}}).filter(r=>(!payload.examId||r.examId===payload.examId)&&(!payload.courseId||r.courseId===payload.courseId));return {ok:true,reports:list.sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt))),serverInstanceId:"demo-local"}}
    if(action==="listStudents"){const students=this._demoProfiles(rows).map(p=>{const summary=YP.computeStudentPortalCumulative(p.records);const latest=summary.reports[0]||null;return {...p,reportCount:p.records.length,averagePercent:summary.cumulative.averagePercent,latestReport:latest?{reportToken:latest.reportToken,examId:latest.examId,title:latest.title,score:latest.score,maxScore:latest.maxScore,percent:latest.percent,updatedAt:latest.updatedAt}:null,records:undefined}});return {ok:true,students,serverInstanceId:"demo-local",featureVersion:"3.6.0-class-roster-record-manager"}}
    if(action==="getStudentPortal"){const profiles=this._demoProfiles(rows),p=profiles.find(x=>x.portalToken===payload.token);if(!p)throw new YPAPIError("학생 통합 페이지 토큰을 찾을 수 없습니다.","STUDENT_PORTAL_NOT_FOUND");if(p.portalFingerprint!==payload.fp)throw new YPAPIError("학생 통합 링크의 지문이 일치하지 않습니다.","PORTAL_FINGERPRINT_MISMATCH");const summary=YP.computeStudentPortalCumulative(p.records);return {ok:true,student:{studentId:p.studentId,portalToken:p.portalToken,portalFingerprint:p.portalFingerprint,school:p.school,name:p.name,grade:p.grade,classNo:p.classNo,createdAt:p.createdAt,updatedAt:p.updatedAt},...summary,recordVariantsSupported:true,serverInstanceId:"demo-local",featureVersion:"3.6.0-class-roster-record-manager",integrity:{portalTokenMatch:true,portalFingerprintMatch:true,identityMatch:true},demo:true}}
    if(action==="getStudentExamDetail"){const profiles=this._demoProfiles(rows),p=profiles.find(x=>x.portalToken===payload.token);if(!p||p.portalFingerprint!==payload.fp)throw new YPAPIError("학생 통합 링크를 확인할 수 없습니다.","PORTAL_FINGERPRINT_MISMATCH");const report=p.records.find(r=>r.token===payload.reportToken);if(!report)throw new YPAPIError("선택한 시험 결과가 이 학생 통합 페이지에 없습니다.","PORTAL_REPORT_MISMATCH");const detail=await this.demoRequest("getReport",{token:report.token,fp:report.fingerprint});return {...detail,student:{studentId:p.studentId,portalToken:p.portalToken,portalFingerprint:p.portalFingerprint,school:p.school,name:p.name,grade:p.grade,classNo:p.classNo},featureVersion:"3.6.0-class-roster-record-manager"}}
    if(action==="reissueStudentPortal"){const p=this._demoProfiles(rows).find(x=>x.studentId===payload.studentId);if(!p)throw new YPAPIError("학생 통합 프로필을 찾을 수 없습니다.","STUDENT_NOT_FOUND");return {ok:true,student:{...p,records:undefined},serverInstanceId:"demo-local"}}
    if(action==="migrateStudentPortals")return {ok:true,done:true,processed:rows.length,linked:rows.length,students:this._demoProfiles(rows).length,remainingRows:0};
    if(action==="saveReport"){
      const input=payload.record||{};this._validateVariantRecordWrite(input);
      const exam=YP.getExamForRecord(input);let existing=input.token?rows.find(r=>r.token===input.token):null;
      if(!exam||(exam.status!=="ready"&&!(exam.recordOnly&&existing)))throw new YPAPIError("등록되지 않았거나 새 입력이 허용되지 않은 시험입니다.","EXAM_NOT_READY");
      if(existing&&YP.hasRecordVariants(exam)&&(existing.examId!==input.examId||YP.getRecordVariantInfo(existing)?.conflict||YP.recordVariantKey(existing)!==YP.recordVariantKey(input)))throw new YPAPIError("기존 기록과 문항 구성이 다릅니다. 기존 점수와 링크를 유지하기 위해 저장을 중단했습니다.","RECORD_VARIANT_CONFLICT");
      const calc=YP.calculateResult(exam,input.resultInputs||[],input.partialModes||[]);if(!calc.valid)throw new YPAPIError("점수 입력 오류가 있습니다.","INVALID_SCORE");
      let name=String(input.name||"").trim(),school=YP.normalizeSchool(input.school);if(!name)throw new YPAPIError("학생 이름을 입력하세요.","NAME_REQUIRED");
      if(!existing&&input.studentId&&input.importMode!=="create"){
        existing=rows.find(r=>this._demoStudentProfile(r).studentId===input.studentId&&!YP.getRecordVariantInfo(r)?.conflict&&YP.recordVariantKey(r)===YP.recordVariantKey(input))||null;
      }
      if(!existing&&!input.studentId&&input.importMode==="upsert"){const key=[YP.recordVariantKey(input),YP.normalizeIdentity(school),YP.normalizeIdentity(name)].join("|");existing=rows.find(r=>!YP.getRecordVariantInfo(r)?.conflict&&[YP.recordVariantKey(r),YP.normalizeIdentity(YP.normalizeSchool(r.school)),YP.normalizeIdentity(r.name)].join("|")===key)||null}
      const subScores=checkedSubScores_(input,existing,exam.questions.map(q=>({QuestionNo:q.no,RubricJSON:JSON.stringify(q.rubric||[])})),calc.scoring);
      const wasExisting=!!existing;
      if(!existing){const base=name;let n=1,names=new Set(rows.filter(r=>YP.recordVariantKey(r)===YP.recordVariantKey(input)&&YP.normalizeIdentity(YP.normalizeSchool(r.school))===YP.normalizeIdentity(school)).map(r=>r.name));while(names.has(name)){n++;name=base+n}}
      const token=existing?.token||this._newToken(),fp=existing?.fingerprint||await this._fp(token,input.examId,school,name),now=new Date().toISOString(),studentKey=YP.studentKey(exam.courseId,school,name),base={...existing,...input,subScores,token,fingerprint:fp,name,school,studentKey,courseId:exam.courseId,createdAt:existing?.createdAt||now,updatedAt:now,scoring:calc.scoring,score:calc.score,maxScore:calc.maxScore,percent:calc.percent,counts:calc.counts,...(YP.hasRecordVariants(exam)?{recordVariant:exam.recordVariant||"",resolvedExamId:exam.resolvedExamId||exam.examId,recordVariantConflict:false}:{})};
      const currentId=existing?.studentId||input.studentId;
      let portal=this._demoStudentProfile({...base,studentId:currentId});
      if(!currentId&&rows.some(other=>this._demoStudentProfile(other).studentId===portal.studentId&&this._demoStudentKey(other)!==this._demoStudentKey(base))){
        const known=rows.find(other=>this._demoStudentKey(other)===this._demoStudentKey(base));
        portal=this._demoStudentProfile({...base,studentId:known?.studentId||"demo-stu-"+this._newToken()});
      }
      const row={...base,studentId:portal.studentId};
      if(existing)rows=rows.map(r=>r.token===token?row:r);else rows.push(row);this._saveDemo(rows);const record=this._normalize(row),same=rows.map(r=>this._normalize(r)),stats=YP.computeStats(exam,same),historyRecords=YP.getLinkedHistory(exam,record,rows);return {ok:true,record,stats,historyRecords,studentPortal:portal,token,fp,displayName:name,created:!wasExisting,updated:wasExisting,serverInstanceId:"demo-local",featureVersion:"3.6.0-class-roster-record-manager"};
    }
    if(action==="saveBatch"){
      const saved=[],failed=[];let createdCount=0,updatedCount=0;
      for(const r of payload.records||[]){try{const d=await this.demoRequest("saveReport",{record:{...r,importMode:r.importMode||"upsert"}});saved.push(d.record);if(d.updated)updatedCount++;else createdCount++}catch(e){failed.push({name:r?.name||"",error:e.message})}}
      return {ok:true,saved,savedCount:saved.length,createdCount,updatedCount,failed,serverInstanceId:"demo-local"};
    }
    if(action==="deleteReport"){const before=rows.length;rows=rows.filter(r=>r.token!==payload.token);this._saveDemo(rows);return {ok:true,deleted:before-rows.length}}
    if(action==="getReport"){
      const row=rows.find(r=>r.token===payload.token);if(!row)throw new YPAPIError("성적표 토큰을 찾을 수 없습니다.","REPORT_NOT_FOUND");if(row.fingerprint!==payload.fp)throw new YPAPIError("요청한 학생과 서버에서 불러온 학생 정보가 일치하지 않습니다. 교사에게 새 결과 링크를 요청해 주세요.","FINGERPRINT_MISMATCH");const record=this._normalize(row),exam=YP.getExamForRecord(record),seeded=row.token.startsWith("demo-");if(!seeded){const recomputed=await this._fp(row.token,row.examId,row.school||"미기입",row.name);if(recomputed!==row.fingerprint)throw new YPAPIError("학생 지문 재검증에 실패했습니다.","FINGERPRINT_MISMATCH")}const same=rows.map(r=>this._normalize(r)).filter(r=>r.examId===record.examId),stats=YP.computeStats(exam,same),historyRecords=YP.getLinkedHistory(exam,record,rows);return {ok:true,record,stats,historyRecords,questions:this._demoQuestionRows(record.examId,record),recordVariantsSupported:true,recordVariant:record.recordVariant||"",questionSourceExamId:exam.resolvedExamId||exam.examId,serverInstanceId:"demo-local",integrity:{tokenMatch:true,fingerprintMatch:true,identityMatch:true},demo:true};
    }
    if(action==="getExamStats"){const exam=YP.getExamForRecord({examId:payload.examId,recordVariant:payload.recordVariant||""}),same=rows.map(r=>this._normalize(r));return {ok:true,stats:YP.computeStats(exam,same)}}
    if(action==="checkIntegrity")return {ok:true,checked:rows.length,issues:[]};
    throw new YPAPIError("지원하지 않는 데모 작업: "+action,"UNSUPPORTED_ACTION");
  }
 }
 window.YPAPIError=YPAPIError;
 window.YP_API=new WeeklyAPI();
})();
