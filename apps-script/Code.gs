
/**
 * Young's Physics 주간 복습·총괄평가 통합 성적 분석 시스템
 * Google Sheets + Apps Script Web App API
 *
 * Script Properties:
 *   SPREADSHEET_ID       (필수, connectThisSpreadsheet() 실행 시 자동 설정 가능)
 *   WRITE_KEY            (선택, 구버전 호환·긴급 관리자 인증)
 *   FINGERPRINT_SECRET   (선택, 학생 링크 서명용. 설치 함수가 자동 생성)
 *   SESSION_SECRET       (선택, 교사 세션 서명용. 설치 함수가 자동 생성)
 *   TEACHER_PIN_HASH     (교사 PIN 해시. installYoungsPhysics()가 자동 생성)
 *   TEACHER_PIN_SALT     (교사 PIN 솔트)
 *   AUTH_EPOCH           (세션 일괄 무효화 버전)
 *
 * 브라우저에는 WRITE_KEY를 저장하지 않는다. GitHub Pages는 공개된 /exec URL만
 * 자동으로 알고, 교사 PIN 또는 10분짜리 1회용 새 컴퓨터 연결 링크로 교사 세션을 발급받는다.
 */

const SHEETS = {
  COURSES: "Courses",
  EXAMS: "Exams",
  QUESTIONS: "Questions",
  QUESTION_OVERRIDES: "QuestionOverrides",
  STUDENTS: "Students",
  CLASSES: "Classes",
  CLASS_MEMBERS: "ClassMembers",
  STUDENT_MERGES: "StudentMerges",
  STUDENT_MERGE_ARCHIVES: "StudentMergeArchives",
  PRACTICE: "PracticeAttempts",
  MONTHS: "MonthlyComments",
  REPORTS: "Reports"
};

const HEADERS = {
  Courses: ["CourseId","CourseName","Active"],
  Exams: ["ExamId","CourseId","Round","Title","ShortTitle","AssessmentType","Section","ExamDate","QuestionCount","MaxScore","ExamPDF","SolutionPDF","ReviewStatus","ConfigVersion","Status","PagesJSON","CoreNoteJSON","InputProfileJSON","HistoryExamIdsJSON","HistoryLabel","SourceTitle","SourceNote","DisplayOrder"],
  Questions: ["ExamId","QuestionNo","Type","InputMode","MaxPoints","Unit","Topic","Difficulty","AnswerJSON","RubricJSON","ExplanationJSON","OriginalRetryJSON","SimilarProblemJSON","ReviewStatus","CorrectionNote","ImageJSON"],
  QuestionOverrides: ["ExamId","QuestionNo","AnswerJSON","OriginalRetryJSON","SimilarProblemJSON","RevisionNote","UpdatedAt"],
  Students: ["StudentId","PortalToken","PortalFingerprint","IdentitySeed","IdentityDigest","IdentityKey","School","Name","Grade","ClassNo","ExternalId","CreatedAt","UpdatedAt","Active"],
  Classes: ["ClassId","ClassName","SortOrder","CreatedAt","UpdatedAt","Active"],
  ClassMembers: ["ClassId","StudentId","AddedAt","SortOrder","Active"],
  StudentMerges: ["MergeId","SourceStudentId","TargetStudentId","Status","ResolutionJSON","PreviewRevision","StartedAt","CompletedAt","AffectedReports","RemovedDuplicates","Note"],
  StudentMergeArchives: ["MergeId","ItemType","ItemId","SnapshotJSON","CreatedAt"],
  PracticeAttempts: ["ReportToken","AttemptIdJSON","QuestionNo","Kind","Choice","Correct","At"],
  MonthlyComments: ["MonthKey","StudentId","MonthJSON","CourseId","CommentJSON","Published","UpdatedAt"],
  Reports: ["Token","Fingerprint","IdentitySeed","IdentityDigest","StudentKey","ExamId","CourseId","School","Name","Grade","ClassNo","ResultInputsJSON","PartialModesJSON","ScoringJSON","RecordJSON","CreatedAt","UpdatedAt","StudentId"]
};

const API_VERSION = "3.3.0-hosted-parent-bridge";
const FEATURE_VERSION = "3.6.6-portal-share-safe-navigation";
const STUDENT_PORTAL_SCHEMA_VERSION = "1";
const CLASS_ROSTER_SCHEMA_VERSION = "1";
const DEFAULT_SESSION_TTL_DAYS = 90;
const DEFAULT_SETUP_TOKEN_TTL_MINUTES = 10;

/**
 * 스프레드시트를 열 때 표시되는 운영 메뉴.
 * 새 컴퓨터 연결에는 브라우저에 비밀키를 저장하지 않고 교사 PIN 또는 1회용 링크를 사용한다.
 */
function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu("Young's Physics")
      .addItem("① 설치·시트 초기화", "installYoungsPhysics")
      .addItem("학교 미기입 표기 정리(분할 실행)", "migrateSchoolLabels")
      .addSeparator()
      .addItem("교사 PIN 직접 변경", "setTeacherPin")
      .addItem("무작위 교사 PIN 재발급", "resetTeacherPin")
      .addItem("GitHub Pages 허용 주소 설정", "setSiteOrigins")
      .addItem("허용 주소 제한 즉시 해제", "clearSiteOrigins")
      .addItem("모든 교사 기기 세션 해제", "invalidateTeacherSessions")
      .addSeparator()
      .addItem("성적표 토큰 저장소 진단", "diagnoseReportStorage")
      .addItem("성적표 토큰 저장소 복구", "repairReportStorage")
      .addSeparator()
      .addItem("학생 통합 링크 마이그레이션", "migrateStudentPortals")
      .addItem("학생 통합 링크 진단", "diagnoseStudentPortals")
      .addSeparator()
      .addItem("웹 앱 배포 진단", "checkWebAppDeployment")
      .addItem("연결 상태 확인", "showYoungsPhysicsStatus")
      .addToUi();
  } catch (err) {}
}

/** 현재 설치 상태를 스프레드시트 알림창에 표시한다. */
function showYoungsPhysicsStatus() {
  const props = PropertiesService.getScriptProperties();
  const status = bootstrap_();
  const ss = getSpreadsheet_();
  const lines = [
    "API 버전: " + status.apiVersion,
    "기능 버전: " + (status.featureVersion || FEATURE_VERSION),
    "스프레드시트: " + ss.getName(),
    "교사 PIN: " + (status.teacherPinConfigured ? "설정됨" : "미설정"),
    "교사 세션 유효기간: " + status.sessionTtlDays + "일",
    "새 컴퓨터 링크 유효기간: " + status.setupTokenTtlMinutes + "분",
    "허용 사이트: " + (String(props.getProperty("SITE_ORIGINS") || props.getProperty("SITE_ORIGIN") || "").trim() || "미설정(모든 HTTPS origin 허용)"),
    "SPREADSHEET_ID: " + (props.getProperty("SPREADSHEET_ID") ? "설정됨" : "미설정")
  ];
  try {
    SpreadsheetApp.getUi().alert("Young's Physics 연결 상태", lines.join("\n"), SpreadsheetApp.getUi().ButtonSet.OK);
  } catch (uiErr) {}
  return {ok:true, status:status, spreadsheetId:ss.getId(), spreadsheetUrl:ss.getUrl()};
}

function doGet(e) {
  try {
    const parameters = (e && e.parameter) || {};
    const view = String(parameters.view || "");
    if (view === "portalShare") {
      return studentPortalShareHtml_(
        String(parameters.token || ""),
        String(parameters.fp || ""),
        String(parameters.site || ""),
        String(parameters.sid || "")
      );
    }
    if (view === "host") {
      return hostedBridgeShell_(String(parameters.site || ""));
    }
    const action = String(parameters.action || "ping");
    if (action === "bridge") {
      return bridgeHtml_(
        String(e.parameter.origin || ""),
        String(e.parameter.channel || "")
      );
    }
    if (action === "bridgeCheck") {
      const origin = validateBridgeOrigin_(String(e.parameter.origin || ""));
      return jsonOutput_({
        ok:true,
        apiVersion:API_VERSION,
        featureVersion:FEATURE_VERSION,
        recordVariantsSupported:true,
        serverInstanceId:getServerInstanceId_(),
        origin:origin,
        formPostBridge:true,
        legacyHtmlBridge:true
      });
    }
    if (action === "getReport") {
      return jsonOutput_(getReport_(String(e.parameter.token || ""), String(e.parameter.fp || "")));
    }
    if (action === "getExamStats") {
      return jsonOutput_({ok:true, stats:getExamStats_(String(e.parameter.examId || ""))});
    }
    if (action === "bootstrap") {
      return jsonOutput_(bootstrap_());
    }
    if (action === "ping") {
      return jsonOutput_({
        ok:true,
        message:"Young's Physics Apps Script API 정상",
        apiVersion:API_VERSION,
        featureVersion:FEATURE_VERSION,
        serverInstanceId:getServerInstanceId_(),
        transport:"content-service",
        time:new Date().toISOString()
      });
    }
    return jsonOutput_({ok:false, code:"UNSUPPORTED_ACTION", error:"지원하지 않는 GET action입니다: " + action});
  } catch (err) {
    return jsonOutput_(apiErrorObject_(err));
  }
}


/**
 * 카카오톡·문자·메신저에서 학생 영구 링크를 붙여넣었을 때 학생 이름이 포함된
 * Open Graph 미리보기를 제공한다. GitHub Pages의 정적 HTML은 URL hash의 학생
 * 토큰을 서버에서 볼 수 없으므로, 공유용 URL만 Apps Script가 렌더링한다.
 *
 * 공유 미리보기에는 학생 이름만 사용하고 점수·학교·시험 기록은 넣지 않는다.
 * 실제 브라우저는 즉시 기존 hosted parent bridge로 이동하므로 학부모 UX는 동일하다.
 */
function studentPortalShareHtml_(token, fp, requestedSiteUrl, expectedServerId) {
  const profile = findStudentProfileByPortal_(String(token || ""), String(fp || ""));
  const rawSite = String(requestedSiteUrl || "").trim();
  const origin = validateBridgeOrigin_(rawSite);
  if (rawSite.indexOf(origin) !== 0) {
    throwApiError_("PORTAL_SHARE_SITE_INVALID", "학생 통합 페이지 주소가 올바르지 않습니다.");
  }
  const suffix = rawSite.slice(origin.length, origin.length + 1);
  if (suffix && suffix !== "/" && suffix !== "?" && suffix !== "#") {
    throwApiError_("PORTAL_SHARE_SITE_INVALID", "학생 통합 페이지 주소와 origin이 일치하지 않습니다.");
  }

  const currentServerId = getServerInstanceId_();
  const expected = String(expectedServerId || "").trim();
  if (expected && !constantTimeEqual_(expected, currentServerId)) {
    throwApiError_("PORTAL_SHARE_SERVER_MISMATCH", "학생 통합 링크를 만든 서버와 현재 Apps Script 서버가 다릅니다.");
  }

  const siteBase = rawSite.split("#")[0].split("?")[0];
  if (!/\/portal\.html$/i.test(siteBase)) {
    throwApiError_("PORTAL_SHARE_PAGE_INVALID", "학생 통합 페이지는 portal.html이어야 합니다.");
  }

  const serviceUrl = String(ScriptApp.getService().getUrl() || "").trim();
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(serviceUrl)) {
    throwApiError_("WEB_APP_URL_UNAVAILABLE", "현재 Apps Script 웹 앱 /exec 주소를 확인할 수 없습니다.");
  }

  const directPortalUrl = siteBase +
    "#id=" + encodeURIComponent(profile.PortalToken) +
    "&fp=" + encodeURIComponent(profile.PortalFingerprint) +
    "&api=" + encodeURIComponent(serviceUrl) +
    "&sid=" + encodeURIComponent(currentServerId);
  const shareUrl = serviceUrl +
    "?view=portalShare&token=" + encodeURIComponent(profile.PortalToken) +
    "&fp=" + encodeURIComponent(profile.PortalFingerprint) +
    "&site=" + encodeURIComponent(siteBase) +
    "&sid=" + encodeURIComponent(currentServerId);
  const imageUrl = siteBase.replace(/portal\.html$/i, "assets/images/logo.png");
  const title = "Young's Physics " + String(profile.Name || "학생") + " 학생 학습페이지";
  const description = "주간 복습·총괄평가 결과, 누적 학습 분석과 오답 학습을 한 페이지에서 확인합니다.";

  const html = [
    '<!doctype html>',
    '<html lang="ko"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="robots" content="noindex,nofollow">',
    '<title>' + escapeHtmlForMeta_(title) + '</title>',
    '<meta name="description" content="' + escapeHtmlForMeta_(description) + '">',
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="Young\'s Physics">',
    '<meta property="og:title" content="' + escapeHtmlForMeta_(title) + '">',
    '<meta property="og:description" content="' + escapeHtmlForMeta_(description) + '">',
    '<meta property="og:url" content="' + escapeHtmlForMeta_(shareUrl) + '">',
    '<meta property="og:image" content="' + escapeHtmlForMeta_(imageUrl) + '">',
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="twitter:title" content="' + escapeHtmlForMeta_(title) + '">',
    '<meta name="twitter:description" content="' + escapeHtmlForMeta_(description) + '">',
    '<meta name="twitter:image" content="' + escapeHtmlForMeta_(imageUrl) + '">',
    '<style>body{margin:0;font-family:Arial,"Noto Sans KR",sans-serif;background:#f4f8ff;color:#0b2c63;display:grid;place-items:center;min-height:100vh}.box{max-width:520px;margin:24px;padding:28px;border:1px solid #d5e3f8;border-radius:20px;background:#fff;box-shadow:0 18px 60px rgba(0,45,110,.12);text-align:center}.box img{max-width:260px;width:70%;height:auto}.box h1{font-size:21px;margin:18px 0 8px}.box p{color:#60748f;line-height:1.6}.box a{display:inline-block;margin-top:12px;padding:11px 16px;border-radius:10px;background:#0866e5;color:#fff;text-decoration:none;font-weight:700}</style>',
    '</head><body><div class="box"><img src="' + escapeHtmlForMeta_(imageUrl) + '" alt="Young\'s Physics">',
    '<h1>' + escapeHtmlForMeta_(title) + '</h1><p>학생 통합 학습 페이지로 이동합니다.</p>',
    '<p>학부모님께서는 아래 버튼을 눌러 학습 페이지를 열어 주세요.</p>',
    '<a href="' + escapeHtmlForMeta_(directPortalUrl) + '" target="_blank" rel="noopener noreferrer">학생 학습 페이지 열기 ↗</a>',
    '<p style="font-size:12px;margin-top:18px">버튼을 눌러도 열리지 않는다면 링크를 길게 누른 후 브라우저에서 여세요.</p></div>',
    '</body></html>'
  ].join("");
  return HtmlService.createHtmlOutput(html)
    .setTitle(title)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function escapeHtmlForMeta_(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * GitHub Pages 앱을 Apps Script HTML Service 안의 자식 iframe으로 실행한다.
 * google.script.run은 Apps Script가 직접 제공한 상위 페이지에서만 호출하고,
 * GitHub 앱은 postMessage로 요청·응답만 교환한다. 이 구조는 브라우저의
 * cross-origin fetch, third-party Apps Script iframe, ContentService CORS에 의존하지 않는다.
 */
function hostedBridgeShell_(requestedSiteUrl) {
  const rawSite = String(requestedSiteUrl || "").trim();
  const origin = validateBridgeOrigin_(rawSite);
  if (rawSite.indexOf(origin) !== 0) {
    throwApiError_("HOST_SITE_INVALID", "GitHub Pages 사이트 주소가 올바르지 않습니다.");
  }
  const suffix = rawSite.slice(origin.length, origin.length + 1);
  if (suffix && suffix !== "/" && suffix !== "?" && suffix !== "#") {
    throwApiError_("HOST_SITE_INVALID", "GitHub Pages 사이트 주소와 origin이 일치하지 않습니다.");
  }

  const channel = String(Utilities.getUuid() + Utilities.getUuid()).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 96);
  const siteJson = safeJsonForHtml_(rawSite);
  const originJson = safeJsonForHtml_(origin);
  const channelJson = safeJsonForHtml_(channel);
  const versionJson = safeJsonForHtml_(API_VERSION);
  const html = [
    '<!doctype html>',
    '<html lang="ko"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="robots" content="noindex,nofollow">',
    '<title>Young\'s Physics Secure Connection</title>',
    '<style>',
    'html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#f4f8ff;font-family:Arial,"Noto Sans KR",sans-serif}',
    '#ypHostFrame{display:block;width:100%;height:100%;border:0;background:white}',
    '#ypHostStatus{position:fixed;z-index:20;left:50%;top:50%;transform:translate(-50%,-50%);min-width:280px;max-width:calc(100% - 40px);padding:22px 24px;border:1px solid #cfe0f8;border-radius:18px;background:white;box-shadow:0 18px 60px rgba(0,45,110,.18);color:#0b2c63;text-align:center}',
    '#ypHostStatus b{display:block;font-size:18px;margin-bottom:8px}#ypHostStatus span{font-size:13px;color:#5d6f89}',
    '</style></head><body>',
    '<div id="ypHostStatus"><b>Young\'s Physics 보안 연결 중</b><span>Google Sheets 통신 채널을 준비하고 있습니다.</span></div>',
    '<iframe id="ypHostFrame" title="Young\'s Physics 성적 분석" allow="clipboard-read; clipboard-write; fullscreen" referrerpolicy="no-referrer-when-downgrade"></iframe>',
    '<script>',
    '(function(){"use strict";',
    'var SITE=' + siteJson + ';',
    'var SITE_ORIGIN=' + originJson + ';',
    'var CHANNEL=' + channelJson + ';',
    'var VERSION=' + versionJson + ';',
    'var frame=document.getElementById("ypHostFrame");',
    'var status=document.getElementById("ypHostStatus");',
    'var ready=false;',
    'function send(message){try{if(frame&&frame.contentWindow)frame.contentWindow.postMessage(message,SITE_ORIGIN);}catch(e){}}',
    'function errorText(error){return error&&error.message?String(error.message):String(error||"Apps Script error");}',
    'function readyMessage(){send({type:"YP_HOST_BRIDGE_READY",channel:CHANNEL,apiVersion:VERSION});}',
    'window.addEventListener("message",function(event){',
    '  if(!frame||event.source!==frame.contentWindow||event.origin!==SITE_ORIGIN)return;',
    '  var message=event.data||{};',
    '  if(message.channel!==CHANNEL)return;',
    '  if(message.type==="YP_HOST_BRIDGE_HELLO"){ready=true;status.style.display="none";readyMessage();return;}',
    '  if(message.type!=="YP_HOST_BRIDGE_REQUEST"||!message.id)return;',
    '  var id=String(message.id);',
    '  google.script.run',
    '    .withSuccessHandler(function(result){send({type:"YP_HOST_BRIDGE_RESPONSE",channel:CHANNEL,id:id,result:result});})',
    '    .withFailureHandler(function(error){send({type:"YP_HOST_BRIDGE_RESPONSE",channel:CHANNEL,id:id,result:{ok:false,code:"HOST_SERVER_ERROR",error:errorText(error)}});})',
    '    .apiBridge(message.body||{});',
    '});',
    'function start(){',
    '  try{var u=new URL(SITE);u.searchParams.set("ypEmbedded","1");u.searchParams.set("ypBridgeChannel",CHANNEL);frame.src=u.toString();}',
    '  catch(e){status.innerHTML="<b>사이트 주소 오류</b><span>GitHub Pages 주소를 다시 확인하세요.</span>";return;}',
    '  var count=0;var timer=setInterval(function(){count++;readyMessage();if(ready||count>120)clearInterval(timer);},250);',
    '}',
    'start();',
    '})();',
    '<\/script></body></html>'
  ].join("");
  return HtmlService.createHtmlOutput(html)
    .setTitle("Young's Physics Secure Connection")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * GitHub Pages에서 Apps Script ContentService로 직접 fetch할 때 브라우저·조직 정책에 따라
 * 리디렉션/CORS 단계가 차단될 수 있다. 이 HTML 브리지는 Apps Script의 google.script.run을
 * 사용해 서버 함수를 호출하고, 결과만 postMessage로 GitHub Pages에 돌려준다.
 */
function bridgeHtml_(requestedOrigin, requestedChannel) {
  let origin;
  let channel;
  try {
    origin = validateBridgeOrigin_(requestedOrigin);
    channel = validateBridgeChannel_(requestedChannel);
  } catch (err) {
    return bridgeErrorHtml_(requestedOrigin, requestedChannel, err);
  }

  const originJson = JSON.stringify(origin).replace(/</g, "\\u003c");
  const channelJson = JSON.stringify(channel).replace(/</g, "\\u003c");
  const versionJson = JSON.stringify(API_VERSION);
  const html = [
    '<!doctype html>',
    '<html><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow">',
    '<title>Young\'s Physics API Bridge</title></head>',
    '<body style="margin:0;background:transparent">',
    '<script>',
    '(function(){',
    '"use strict";',
    'var ORIGIN=' + originJson + ';',
    'var CHANNEL=' + channelJson + ';',
    'var VERSION=' + versionJson + ';',
    'var TOP_WINDOW=window.top;',
    'function send(payload){try{TOP_WINDOW.postMessage(payload,ORIGIN);}catch(e){}}',
    'function errorText(error){return error&&error.message?String(error.message):String(error||"Apps Script bridge error");}',
    'window.addEventListener("message",function(event){',
    '  if(event.source!==TOP_WINDOW||event.origin!==ORIGIN)return;',
    '  var message=event.data||{};',
    '  if(message.type!=="YP_API_BRIDGE_REQUEST"||message.channel!==CHANNEL||!message.id)return;',
    '  google.script.run',
    '    .withSuccessHandler(function(result){send({type:"YP_API_BRIDGE_RESPONSE",channel:CHANNEL,id:String(message.id),result:result});})',
    '    .withFailureHandler(function(error){send({type:"YP_API_BRIDGE_RESPONSE",channel:CHANNEL,id:String(message.id),result:{ok:false,code:"BRIDGE_SERVER_ERROR",error:errorText(error)}});})',
    '    .apiBridge(message.body||{});',
    '});',
    'var waitCount=0;',
    'function ready(){',
    '  if(!(window.google&&google.script&&google.script.run)){',
    '    waitCount++;',
    '    if(waitCount>400){send({type:"YP_API_BRIDGE_ERROR",channel:CHANNEL,apiVersion:VERSION,code:"GOOGLE_SCRIPT_RUN_UNAVAILABLE",error:"Apps Script 브리지 런타임을 불러오지 못했습니다."});return;}',
    '    setTimeout(ready,50);return;',
    '  }',
    '  send({type:"YP_API_BRIDGE_READY",channel:CHANNEL,apiVersion:VERSION,bridgeMode:"nested-top-window"});',
    '}',
    'ready();',
    '})();',
    '<\/script></body></html>'
  ].join('');
  return HtmlService.createHtmlOutput(html)
    .setTitle("Young's Physics API Bridge")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * HtmlService는 자체 IFRAME 샌드박스 안에서 실행될 수 있다. 브리지 검증 오류도
 * 최상위 GitHub Pages 창에 postMessage하여 타임아웃 대신 원인을 즉시 표시한다.
 */
function bridgeErrorHtml_(requestedOrigin, requestedChannel, err) {
  const origin = normalizeBridgeOriginInput_(requestedOrigin);
  const channel = String(requestedChannel || "").trim();
  if (!origin || !/^[A-Za-z0-9_-]{16,120}$/.test(channel)) {
    return jsonOutput_(apiErrorObject_(err));
  }
  const payload = apiErrorObject_(err);
  payload.type = "YP_API_BRIDGE_ERROR";
  payload.channel = channel;
  payload.apiVersion = API_VERSION;
  const originJson = JSON.stringify(origin).replace(/</g, "\\u003c");
  const payloadJson = JSON.stringify(payload).replace(/</g, "\\u003c");
  const html = [
    '<!doctype html><html><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"></head>',
    '<body><script>',
    '(function(){"use strict";var ORIGIN=' + originJson + ';var PAYLOAD=' + payloadJson + ';',
    'try{window.top.postMessage(PAYLOAD,ORIGIN);}catch(e){}',
    '})();',
    '<\/script></body></html>'
  ].join('');
  return HtmlService.createHtmlOutput(html)
    .setTitle("Young's Physics API Bridge Error")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** 전체 Pages URL이 들어와도 scheme + host origin으로 정규화한다. */
function normalizeBridgeOriginInput_(origin) {
  const raw = String(origin || "").trim();
  const match = raw.match(/^(https?):\/\/([^\/?#]+)/i);
  if (!match) return "";
  const scheme = String(match[1] || "").toLowerCase();
  const authority = String(match[2] || "").toLowerCase();
  const secure = scheme === "https" && /^[a-z0-9.-]+(?::\d+)?$/.test(authority);
  const local = scheme === "http" && /^(localhost|127\.0\.0\.1)(?::\d+)?$/.test(authority);
  return secure || local ? scheme + "://" + authority : "";
}

function validateBridgeOrigin_(origin) {
  const value = normalizeBridgeOriginInput_(origin);
  if (!value) {
    throwApiError_("BRIDGE_ORIGIN_INVALID", "통신 브리지의 사이트 origin이 올바르지 않습니다.");
  }
  const props = PropertiesService.getScriptProperties();
  const configured = String(props.getProperty("SITE_ORIGINS") || props.getProperty("SITE_ORIGIN") || "").trim();
  if (configured) {
    const allowed = configured.split(/[\n,;]/).map(normalizeBridgeOriginInput_).filter(String);
    if (allowed.indexOf(value) < 0) {
      throwApiError_("BRIDGE_ORIGIN_DENIED", "현재 사이트 주소 " + value + "가 Apps Script SITE_ORIGINS 허용 목록에 없습니다. setSiteOrigins()를 다시 실행하거나 제한을 비우세요.", {requestedOrigin:value, allowedOrigins:allowed});
    }
  }
  return value;
}

function validateBridgeChannel_(channel) {
  const value = String(channel || "").trim();
  if (!/^[A-Za-z0-9_-]{16,120}$/.test(value)) {
    throwApiError_("BRIDGE_CHANNEL_INVALID", "통신 브리지 채널 값이 올바르지 않습니다.");
  }
  return value;
}

function doPost(e) {
  // GitHub Pages의 cross-origin fetch/iframe 초기화가 브라우저 정책에 막히는 경우를 피하기 위해,
  // hidden form POST → HtmlService postMessage 응답 방식도 지원한다.
  if (isFormPostBridgeRequest_(e)) {
    return handleFormPostBridge_(e);
  }
  try {
    return jsonOutput_(dispatchApiRequest_(parseBody_(e)));
  } catch (err) {
    return jsonOutput_(apiErrorObject_(err));
  }
}

function isFormPostBridgeRequest_(e) {
  return !!(e && e.parameter && String(e.parameter.__ypTransport || "") === "form-post");
}

/**
 * 브라우저가 Apps Script를 hidden iframe 안에서 직접 로드한 뒤 google.script.run을 여는 방식은
 * 일부 환경에서 제3자 iframe/샌드박스 정책에 의해 준비 메시지가 도착하지 않을 수 있다.
 * 이 전송은 요청 자체를 HTML form POST로 보내고, 처리 결과가 담긴 매우 작은 HtmlService 문서가
 * window.top.postMessage()로 GitHub Pages에 결과를 돌려준다.
 */
function handleFormPostBridge_(e) {
  const rawOrigin = String(e && e.parameter && e.parameter.origin || "");
  const rawChannel = String(e && e.parameter && e.parameter.channel || "");
  const rawId = String(e && e.parameter && e.parameter.id || "");

  let origin = "";
  let channel = "";
  let requestId = "";
  let result;
  try {
    // 문법상 안전한 origin을 먼저 확보해 오류도 요청한 사이트에만 돌려준다.
    origin = normalizeBridgeOriginInput_(rawOrigin);
    channel = validateBridgeChannel_(rawChannel);
    requestId = validateBridgeRequestId_(rawId);
    validateBridgeOrigin_(origin);
    result = dispatchApiRequest_(parseBody_(e));
  } catch (err) {
    result = apiErrorObject_(err);
    try { if (!origin) origin = normalizeBridgeOriginInput_(rawOrigin); } catch (ignored) {}
    try { if (!channel) channel = validateBridgeChannel_(rawChannel); } catch (ignored) {}
    try { if (!requestId) requestId = validateBridgeRequestId_(rawId); } catch (ignored) {}
  }

  // origin/channel/id 자체가 유효하지 않으면 어떤 외부 창에도 메시지를 보내지 않는다.
  if (!origin || !channel || !requestId) {
    return HtmlService.createHtmlOutput('<!doctype html><meta charset="utf-8"><title>Invalid bridge request</title>')
      .setTitle("Young's Physics invalid bridge request")
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  return formPostBridgeHtml_(origin, channel, requestId, result);
}

function validateBridgeRequestId_(requestId) {
  const value = String(requestId || "").trim();
  if (!/^[A-Za-z0-9_-]{8,180}$/.test(value)) {
    throwApiError_("BRIDGE_REQUEST_ID_INVALID", "통신 브리지 요청 ID가 올바르지 않습니다.");
  }
  return value;
}

function formPostBridgeHtml_(origin, channel, requestId, result) {
  const originJson = safeJsonForHtml_(origin);
  const payloadJson = safeJsonForHtml_({
    type:"YP_API_FORM_RESPONSE",
    channel:channel,
    id:requestId,
    apiVersion:API_VERSION,
    result:result
  });
  const html = [
    '<!doctype html>',
    '<html><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow">',
    '<title>Young\'s Physics Form Bridge</title></head>',
    '<body style="margin:0;background:transparent">',
    '<script>',
    '(function(){"use strict";',
    'var TARGET=' + originJson + ';',
    'var MESSAGE=' + payloadJson + ';',
    'function send(win){try{if(win&&win.postMessage)win.postMessage(MESSAGE,TARGET);}catch(e){}}',
    // Apps Script HTML Service는 IFRAME sandbox를 사용하므로 parent가 Google 래퍼일 수 있다.
    // top에도 보내야 실제 GitHub Pages가 반드시 수신한다.
    'setTimeout(function(){send(window.parent);if(window.top!==window.parent)send(window.top);},0);',
    '})();',
    '<\/script></body></html>'
  ].join('');
  return HtmlService.createHtmlOutput(html)
    .setTitle("Young's Physics Form Bridge")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function safeJsonForHtml_(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/** HtmlService 브리지에서 호출하는 공개 서버 함수. */
function apiBridge(request) {
  try {
    return dispatchApiRequest_(request || {});
  } catch (err) {
    return apiErrorObject_(err);
  }
}

function dispatchApiRequest_(body) {
  body = body || {};
  const action = String(body.action || "");
  const writeKey = body.writeKey;
  switch (action) {
    case "bootstrap":
      return bootstrap_();
    case "teacherLogin":
      return teacherLogin_(String(body.teacherPin || ""), String(body.deviceLabel || ""));
    case "claimDevice":
      return claimDevice_(String(body.setupToken || ""), String(body.deviceLabel || ""));
    case "sessionStatus":
      return sessionStatus_(String(body.sessionToken || ""));
    case "createDeviceSetupToken":
      assertTeacherAuth_(body); return createDeviceSetupToken_();
    case "ping":
      if (body.sessionToken) verifyTeacherSession_(String(body.sessionToken));
      else if (writeKey !== undefined && writeKey !== "") assertWriteKey_(writeKey);
      return {
        ok:true,
        message:"Google Sheets 연결 정상",
        apiVersion:API_VERSION,
        featureVersion:FEATURE_VERSION,
        serverInstanceId:getServerInstanceId_(),
        transport:"form-post-bridge",
        spreadsheetId:getSpreadsheet_().getId(),
        time:new Date().toISOString()
      };
    case "listCourses":
      return {ok:true, courses:listRows_(SHEETS.COURSES)};
    case "listExams":
      return {ok:true, exams:listRows_(SHEETS.EXAMS)};
    case "getExam":
      return {ok:true, exam:getRowBy_(SHEETS.EXAMS,"ExamId",String(body.examId || ""))};
    case "getQuestions":
      assertTeacherAuth_(body); return {ok:true, questions:getQuestionRows_(String(body.examId || "")), recordVariantsSupported:true, questionSourceExamId:String(body.examId || "")};
    case "saveExam":
      assertTeacherAuth_(body); return {ok:true, exam:saveExam_(body.exam || {})};
    case "saveQuestions":
      assertTeacherAuth_(body); return {ok:true, count:saveQuestions_(String(body.examId || ""), body.questions || [])};
    case "saveQuestionAnswers":
      assertTeacherAuth_(body); return saveQuestionAnswers_(String(body.examId || ""), body.questions || [], String(body.revisionNote || ""), body.expectedQuestionCount);
    case "clearQuestionAnswerOverrides":
      assertTeacherAuth_(body); return clearQuestionAnswerOverrides_(String(body.examId || ""), body.questionNos || [], body.expectedQuestionCount);
    case "syncCatalog":
      assertTeacherAuth_(body); return syncCatalog_(body.catalog || {});
    case "saveReport":
      assertTeacherAuth_(body); return saveReport_(body.record || {});
    case "saveBatch":
      assertTeacherAuth_(body); return saveBatch_(body.records || []);
    case "getReport":
      return getReport_(String(body.token || ""), String(body.fp || ""));
    case "getStudentPortal":
      return getStudentPortal_(String(body.token || ""), String(body.fp || ""));
    case "getClassLearning":
      assertTeacherAuth_(body);return getClassLearning_(body.classId);
    case "getLearningData":
      return getLearningData_(body);
    case "saveMonth":
      assertTeacherAuth_(body);
      return withStudentMergeLock_(function(){return saveMonth_(body);});
    case "savePractice":
      validatePractice_(body);
      return withStudentMergeLock_(function(){return savePractice_(body);});
    case "getStudentExamDetail":
      return getStudentExamDetail_(String(body.token || ""), String(body.fp || ""), String(body.reportToken || ""));
    case "listReports":
      assertTeacherAuth_(body); return {ok:true, reports:listReports_(body), serverInstanceId:getServerInstanceId_()};
    case "listStudents":
      assertTeacherAuth_(body); return {ok:true, students:listStudents_(body), serverInstanceId:getServerInstanceId_(), featureVersion:FEATURE_VERSION};
    case "listClasses":
      assertTeacherAuth_(body); return listClasses_();
    case "saveClass":
      assertTeacherAuth_(body); return withStudentMergeLock_(function(){return saveClass_(body.classInfo || body.class || {});});
    case "deleteClass":
      assertTeacherAuth_(body); return withStudentMergeLock_(function(){return deleteClass_(String(body.classId || ""));});
    case "saveStudentProfile":
      assertTeacherAuth_(body); return saveStudentProfile_(body.student || {});
    case "addStudentToClass":
      assertTeacherAuth_(body); return withStudentMergeLock_(function(){return addStudentToClass_(String(body.classId || ""), String(body.studentId || ""));});
    case "removeStudentFromClass":
      assertTeacherAuth_(body); return withStudentMergeLock_(function(){return removeStudentFromClass_(String(body.classId || ""), String(body.studentId || ""));});
    case "previewStudentMerge":
      assertTeacherAuth_(body); return previewStudentMerge_(String(body.sourceStudentId || ""),String(body.targetStudentId || ""));
    case "mergeStudentProfiles":
      assertTeacherAuth_(body); return mergeStudentProfiles_(body);
    case "reissueStudentPortal":
      assertTeacherAuth_(body); return withStudentMergeLock_(function(){return reissueStudentPortal_(String(body.studentId || ""));});
    case "migrateStudentPortals":
      assertTeacherAuth_(body); return migrateStudentPortals_(Number(body.batchSize || 300));
    case "deleteReport":
      assertTeacherAuth_(body); return withStudentMergeLock_(function(){return {ok:true, deleted:deleteReport_(String(body.token || ""))};});
    case "getExamStats":
      return {ok:true, stats:getExamStats_(String(body.examId || ""))};
    case "checkIntegrity":
      assertTeacherAuth_(body); return checkIntegrity_();
    case "repairIntegrity":
      assertTeacherAuth_(body); return repairIntegrity_();
    case "recalculateExam":
      assertTeacherAuth_(body); return recalculateExam_(String(body.examId || ""));
    case "exportExamData":
      assertTeacherAuth_(body); return {ok:true, data:exportExamData_(String(body.examId || ""))};
    case "backupReports":
      assertTeacherAuth_(body); return backupReports_();
    case "checkStorageLocation":
      assertTeacherAuth_(body); return {ok:true, spreadsheetId:getSpreadsheet_().getId(), spreadsheetUrl:getSpreadsheet_().getUrl()};
    default:
      return {ok:false, code:"UNSUPPORTED_ACTION", error:"지원하지 않는 POST action입니다: " + action};
  }
}

function apiErrorObject_(err) {
  return {
    ok:false,
    code:String(err && err.code || "SERVER_ERROR"),
    error:String(err && err.message || err),
    data:err && err.data ? err.data : null,
    stack:String(err && err.stack || "")
  };
}

function connectThisSpreadsheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("스프레드시트에 연결된 Apps Script에서 실행하세요.");
  PropertiesService.getScriptProperties().setProperty("SPREADSHEET_ID", ss.getId());
  initializeSheets_();
  // 학교 표기 변환은 설치와 분리한다. 기존 기록이 많아도 설치 함수가 시간 초과되지 않는다.
  return {
    spreadsheetId:ss.getId(),
    url:ss.getUrl(),
    schoolLabelsMigrated:0,
    schoolMigrationDeferred:true
  };
}

/**
 * 최초 설치용 함수.
 * 중요: Apps Script 편집기에서 실행할 때 UI alert()는 서버 실행을 일시 정지시키므로 사용하지 않는다.
 * 설치 결과와 최초 PIN은 실행 로그와 Spreadsheet toast에 비차단 방식으로 표시한다.
 * 기존 Reports의 학교 표기 변환은 migrateSchoolLabels()를 여러 번 실행하는 분할 방식으로 처리한다.
 */
function installYoungsPhysics() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    throw new Error("다른 설치 또는 저장 작업이 진행 중입니다. 20초 후 다시 실행하세요.");
  }
  try {
    const connected = connectThisSpreadsheet();
    ensureAuthSecrets_();
    const props = PropertiesService.getScriptProperties();
    let pin = "";
    if (!props.getProperty("TEACHER_PIN_HASH")) {
      pin = generateTeacherPin_();
      setTeacherPinValue_(pin, false);
    }

    const ss = getSpreadsheet_();
    const reports = ss.getSheetByName(SHEETS.REPORTS);
    const pendingSchoolRows = reports ? Math.max(0, reports.getLastRow() - 1) : 0;
    const result = {
      ok:true,
      apiVersion:API_VERSION,
      spreadsheetId:connected.spreadsheetId,
      spreadsheetUrl:connected.url,
      schoolLabelsMigrated:0,
      schoolMigrationDeferred:pendingSchoolRows > 0,
      pendingSchoolRows:pendingSchoolRows,
      teacherPin:pin || "이미 설정됨",
      message:pin
        ? "설치 완료. 최초 교사 PIN이 생성되었습니다. 실행 로그에서 PIN을 복사하세요."
        : "설치 완료. 기존 교사 PIN을 유지했습니다."
    };

    const toastMessage = pin
      ? "설치 완료 · 교사 PIN: " + pin + " · 실행 로그에도 기록되었습니다."
      : "설치 완료 · 기존 교사 PIN을 유지했습니다.";
    try { ss.toast(toastMessage, "Young's Physics", 20); } catch (toastErr) {}
    console.log("YOUNGS_PHYSICS_INSTALL_RESULT=" + JSON.stringify(result));
    if (pin) console.log("YOUNGS_PHYSICS_TEACHER_PIN=" + pin);
    return result;
  } finally {
    lock.releaseLock();
  }
}

/** 교사 PIN을 사용자가 직접 입력해 변경한다. 기존 교사 세션은 모두 무효화된다. */
function setTeacherPin() {
  const ui = SpreadsheetApp.getUi();
  const response = ui.prompt("교사 PIN 설정", "8자 이상의 영문·숫자 PIN을 입력하세요.", ui.ButtonSet.OK_CANCEL);
  if (response.getSelectedButton() !== ui.Button.OK) return {ok:false, cancelled:true};
  const pin = String(response.getResponseText() || "").trim();
  setTeacherPinValue_(pin, true);
  // alert()는 서버 실행을 일시 정지시킬 수 있으므로 비차단 toast와 로그만 사용한다.
  try { getSpreadsheet_().toast("교사 PIN이 변경되었습니다. 기존 교사 세션은 모두 해제되었습니다.", "Young's Physics", 12); } catch (toastErr) {}
  console.log("YOUNGS_PHYSICS_TEACHER_PIN_CHANGED=true");
  return {ok:true, apiVersion:API_VERSION, pinLength:pin.length};
}

/** Apps Script 편집기에서 현재 웹 앱 배포 상태와 URL을 확인한다. */
function checkWebAppDeployment() {
  const service = ScriptApp.getService();
  const props = PropertiesService.getScriptProperties();
  const result = {
    ok:true,
    apiVersion:API_VERSION,
    serviceEnabled:service.isEnabled(),
    serviceUrl:String(service.getUrl() || ""),
    spreadsheetConnected:!!props.getProperty("SPREADSHEET_ID"),
    teacherPinConfigured:!!props.getProperty("TEACHER_PIN_HASH"),
    siteOrigins:String(props.getProperty("SITE_ORIGINS") || props.getProperty("SITE_ORIGIN") || ""),
    note:"serviceEnabled가 true여도 배포 액세스 권한은 Apps Script의 배포 관리 화면에서 로그인 없이 모든 사용자로 설정해야 합니다."
  };
  console.log("YOUNGS_PHYSICS_WEBAPP_DIAGNOSTIC=" + JSON.stringify(result));
  try {
    getSpreadsheet_().toast(
      result.serviceEnabled ? "웹 앱 배포 감지됨 · 실행 로그에서 /exec URL을 확인하세요." : "웹 앱 배포가 감지되지 않습니다. 새 웹 앱 배포가 필요합니다.",
      "Young's Physics",
      15
    );
  } catch (toastErr) {}
  return result;
}

/**
 * HTML 브리지를 삽입할 수 있는 사이트 origin을 제한한다.
 * 예: https://username.github.io (저장소 경로는 제외)
 */
function setSiteOrigins() {
  const props = PropertiesService.getScriptProperties();
  const current = String(props.getProperty("SITE_ORIGINS") || props.getProperty("SITE_ORIGIN") || "").trim();
  const currentJson = JSON.stringify(current).replace(/</g, "\\u003c");
  const html = [
    '<!doctype html><html><head><meta charset="utf-8">',
    '<style>',
    'body{font-family:Arial,"Noto Sans KR",sans-serif;margin:0;padding:22px;color:#0c2b50;background:#f7faff}',
    'h2{margin:0 0 8px;font-size:20px}',
    'p{margin:0 0 14px;line-height:1.55;color:#42566f;font-size:13px}',
    'textarea{box-sizing:border-box;width:100%;height:96px;border:1px solid #b8c9df;border-radius:10px;padding:12px;font:14px/1.5 monospace;background:#fff;resize:vertical}',
    '.hint{margin-top:8px;font-size:12px;color:#687b92}',
    '.buttons{display:flex;gap:8px;justify-content:flex-end;margin-top:18px}',
    'button{border:0;border-radius:9px;padding:10px 15px;font-weight:700;cursor:pointer}',
    '.secondary{background:#e9f1fb;color:#0c2b50}',
    '.danger{background:#fff0f0;color:#b42318}',
    '.primary{background:#1267e8;color:#fff}',
    '#status{min-height:18px;margin-top:10px;font-size:12px;color:#1267e8}',
    '</style></head><body>',
    '<h2>GitHub Pages 허용 주소 설정</h2>',
    '<p>허용할 사이트 주소를 입력하세요. 여러 주소는 쉼표 또는 줄바꿈으로 구분합니다. 저장 시 경로는 제거되고 <b>https://도메인</b>만 남습니다.</p>',
    '<textarea id="origins" placeholder="https://username.github.io"></textarea>',
    '<div class="hint">예: https://username.github.io 또는 https://example.com</div>',
    '<div id="status"></div>',
    '<div class="buttons">',
    '<button class="danger" onclick="clearOrigins()">제한 해제</button>',
    '<button class="secondary" onclick="google.script.host.close()">취소</button>',
    '<button class="primary" onclick="saveOrigins()">저장</button>',
    '</div>',
    '<script>',
    'document.getElementById("origins").value=' + currentJson + ';',
    'function busy(message){document.getElementById("status").textContent=message;Array.prototype.forEach.call(document.querySelectorAll("button"),function(b){b.disabled=true;});}',
    'function done(result){document.getElementById("status").textContent=result&&result.siteOrigins&&result.siteOrigins.length?"저장 완료: "+result.siteOrigins.join(", "):"허용 주소 제한을 해제했습니다.";setTimeout(function(){google.script.host.close();},650);}',
    'function failed(err){document.getElementById("status").textContent="오류: "+(err&&err.message?err.message:String(err));Array.prototype.forEach.call(document.querySelectorAll("button"),function(b){b.disabled=false;});}',
    'function saveOrigins(){busy("저장 중...");google.script.run.withSuccessHandler(done).withFailureHandler(failed).saveSiteOriginsFromDialog(document.getElementById("origins").value);}',
    'function clearOrigins(){busy("제한 해제 중...");google.script.run.withSuccessHandler(done).withFailureHandler(failed).clearSiteOrigins();}',
    '<\/script></body></html>'
  ].join("");
  const output = HtmlService.createHtmlOutput(html).setWidth(560).setHeight(365);
  SpreadsheetApp.getUi().showModalDialog(output, "Young's Physics · 허용 주소");
  console.log("YOUNGS_PHYSICS_SITE_ORIGINS_DIALOG_OPENED=true");
  return {ok:true, dialogOpened:true, current:current};
}

/** 비차단 HTML 대화상자에서 전달된 값을 실제 Script Properties에 저장한다. */
function saveSiteOriginsFromDialog(raw) {
  return saveSiteOriginsValue_(raw);
}

/** 허용 origin 값을 저장한다. 빈 문자열이면 제한을 해제한다. */
function saveSiteOriginsValue_(raw) {
  const props = PropertiesService.getScriptProperties();
  const text = String(raw || "").trim();
  if (!text) {
    props.deleteProperty("SITE_ORIGINS");
    props.deleteProperty("SITE_ORIGIN");
    try { getSpreadsheet_().toast("허용 주소 제한을 해제했습니다.", "Young's Physics", 10); } catch (toastErr) {}
    console.log("YOUNGS_PHYSICS_SITE_ORIGINS=[]");
    return {ok:true, siteOrigins:[]};
  }
  const values = text.split(/[\n,;]/).map(normalizeBridgeOriginInput_).filter(String);
  if (!values.length) {
    throw new Error("허용 주소 형식이 올바르지 않습니다. https://도메인 형식으로 입력하세요.");
  }
  const unique = [];
  values.forEach(function(value) {
    if (unique.indexOf(value) < 0) unique.push(value);
  });
  props.setProperty("SITE_ORIGINS", unique.join(","));
  props.deleteProperty("SITE_ORIGIN");
  try { getSpreadsheet_().toast("허용 사이트 " + unique.length + "개를 저장했습니다.", "Young's Physics", 12); } catch (toastErr) {}
  console.log("YOUNGS_PHYSICS_SITE_ORIGINS=" + JSON.stringify(unique));
  return {ok:true, siteOrigins:unique};
}

/** UI 입력 없이 즉시 제한을 해제한다. Apps Script 편집기에서 직접 실행해도 대기하지 않는다. */
function clearSiteOrigins() {
  return saveSiteOriginsValue_("");
}

/** 무작위 교사 PIN을 새로 만들고 기존 세션을 모두 무효화한다. */
function resetTeacherPin() {
  ensureAuthSecrets_();
  const pin = generateTeacherPin_();
  setTeacherPinValue_(pin, true);
  try { getSpreadsheet_().toast("새 교사 PIN: " + pin, "Young's Physics", 20); } catch (toastErr) {}
  console.log("YOUNGS_PHYSICS_TEACHER_PIN=" + pin);
  return {ok:true, teacherPin:pin};
}

/** 모든 교사 브라우저 세션만 무효화하고 PIN은 유지한다. */
function invalidateTeacherSessions() {
  PropertiesService.getScriptProperties().setProperty("AUTH_EPOCH", randomSecret_());
  clearDeviceSetupToken_();
  return {ok:true};
}


/** Apps Script 편집기에서 직접 실행하는 초기화 편의 함수 */
function setupSheets() {
  initializeSheets_();
  return {ok:true, spreadsheetId:getSpreadsheet_().getId(), sheets:Object.keys(HEADERS)};
}

/**
 * Apps Script 편집기에서 catalog.json 전체 문자열(또는 객체)을 직접 동기화하는 편의 함수.
 * 예: syncCatalogFromJson('{"courses":[...],"exams":[...]}', '교사용 WRITE_KEY')
 */
function syncCatalogFromJson(catalogJson, writeKey) {
  assertWriteKey_(writeKey);
  const parsed = (typeof catalogJson === "string") ? JSON.parse(catalogJson) : catalogJson;
  return syncCatalog_(parsed || {});
}

function initializeSheets_() {
  const ss = getSpreadsheet_();
  Object.keys(HEADERS).forEach(function(name) {
    if(name===SHEETS.PRACTICE||name===SHEETS.MONTHS)return;
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    ensureSheetSchema_(sh, HEADERS[name]);
    sh.setFrozenRows(1);
    sh.getRange(1,1,1,HEADERS[name].length).setFontWeight("bold").setBackground("#0c2b50").setFontColor("#ffffff");
  });
}

/**
 * 기존 주간 복습 시스템 시트에 새 총괄평가 열을 추가할 때 데이터를 보존한다.
 * 단순히 새 헤더를 기존 열 위에 덮어쓰면 열 위치가 바뀐 Reports/Questions 데이터가
 * 손상되므로, 현재 헤더 이름을 기준으로 전체 행을 새 스키마 순서로 재배치한다.
 */
function ensureSheetSchema_(sh, targetHeaders) {
  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (lastRow === 0 || lastCol === 0) {
    sh.getRange(1,1,1,targetHeaders.length).setValues([targetHeaders]);
    return;
  }

  const currentHeaders = sh.getRange(1,1,1,lastCol).getValues()[0].map(function(v){ return String(v || "").trim(); });
  const exact = currentHeaders.length >= targetHeaders.length && targetHeaders.every(function(h,i){ return currentHeaders[i] === h; });
  if (exact) return;

  const currentIndex = {};
  currentHeaders.forEach(function(h,i){ if (h && currentIndex[h] === undefined) currentIndex[h] = i; });
  const recognized = targetHeaders.some(function(h){ return currentIndex[h] !== undefined; });
  if (!recognized) {
    throw new Error(sh.getName() + " 시트의 1행이 예상 헤더가 아닙니다. 백업 후 설치 안내서의 스키마 마이그레이션 절차를 확인하세요.");
  }

  const sourceRows = lastRow > 1 ? sh.getRange(2,1,lastRow-1,lastCol).getValues() : [];
  const remapped = sourceRows.map(function(row){
    return targetHeaders.map(function(h){
      const idx = currentIndex[h];
      return idx === undefined ? "" : row[idx];
    });
  });

  sh.clearContents();
  sh.getRange(1,1,1,targetHeaders.length).setValues([targetHeaders]);
  if (remapped.length) sh.getRange(2,1,remapped.length,targetHeaders.length).setValues(remapped);
}

function getSpreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");
  if (id) return SpreadsheetApp.openById(id);
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  throw new Error("SPREADSHEET_ID가 설정되지 않았습니다. connectThisSpreadsheet()를 먼저 실행하세요.");
}

/**
 * 공개 링크가 어느 운영 Spreadsheet에서 생성되었는지 구분하기 위한 비밀이 아닌 짧은 식별자.
 * Spreadsheet ID 원문은 노출하지 않고 SHA-256 요약값의 앞부분만 사용한다.
 */
function getServerInstanceId_() {
  const id = String(getSpreadsheet_().getId() || "");
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    "youngs-physics|" + id,
    Utilities.Charset.UTF_8
  );
  return webSafeBase64_(digest).slice(0, 16);
}

function getSheet_(name) {
  const ss = getSpreadsheet_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    if (!HEADERS[name]) throw new Error(name + " 시트를 찾을 수 없습니다.");
    sh = ss.insertSheet(name);
    ensureSheetSchema_(sh, HEADERS[name]);
    sh.setFrozenRows(1);
    sh.getRange(1,1,1,HEADERS[name].length)
      .setFontWeight("bold")
      .setBackground("#0c2b50")
      .setFontColor("#ffffff");
  }
  return sh;
}

function parseBody_(e) {
  // 기본 전송은 text/plain JSON이고, 일부 브라우저·보안 환경에서는
  // application/x-www-form-urlencoded의 payload 필드로 한 번 더 시도한다.
  // 두 형식을 모두 지원해 GitHub Pages → Apps Script 전송 호환성을 높인다.
  if (!e) return {};
  const parameterPayload = e.parameter && e.parameter.payload;
  if (parameterPayload !== undefined && parameterPayload !== "") {
    try { return JSON.parse(String(parameterPayload)); }
    catch (err) { throw new Error("요청 payload JSON을 해석할 수 없습니다."); }
  }
  if (e.postData && e.postData.contents) {
    try { return JSON.parse(e.postData.contents); }
    catch (err) { throw new Error("요청 JSON을 해석할 수 없습니다."); }
  }
  // 단순 form 필드 전송도 최소 호환용으로 허용한다.
  return Object.assign({}, e.parameter || {});
}

function jsonOutput_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function assertWriteKey_(key) {
  const saved = PropertiesService.getScriptProperties().getProperty("WRITE_KEY");
  if (!saved) throwApiError_("AUTH_REQUIRED", "구버전 WRITE_KEY가 설정되지 않았습니다. 교사 PIN으로 인증하세요.");
  if (!constantTimeEqual_(String(key || ""), String(saved))) throwApiError_("AUTH_INVALID", "WRITE_KEY가 올바르지 않습니다.");
}

function bootstrap_() {
  ensureAuthSecrets_();
  const props = PropertiesService.getScriptProperties();
  const service = ScriptApp.getService();
  return {
    ok:true,
    apiVersion:API_VERSION,
    featureVersion:FEATURE_VERSION,
    learningVersion:"3.8.0",
    recordVariantsSupported:true,
    serverInstanceId:getServerInstanceId_(),
    appName:"Young's Physics 성적 분석",
    authMode:"teacher-session",
    teacherPinConfigured:!!props.getProperty("TEACHER_PIN_HASH"),
    sessionTtlDays:getSessionTtlDays_(),
    setupTokenTtlMinutes:getSetupTokenTtlMinutes_(),
    serviceEnabled:service.isEnabled(),
    serviceUrl:String(service.getUrl() || ""),
    spreadsheetConnected:!!props.getProperty("SPREADSHEET_ID"),
    serverTime:new Date().toISOString()
  };
}

function teacherLogin_(pin, deviceLabel) {
  ensureAuthSecrets_();
  if (!verifyTeacherPin_(pin)) throwApiError_("AUTH_INVALID", "교사 PIN이 올바르지 않습니다.");
  return createSessionResponse_(deviceLabel || "teacher-device");
}

function sessionStatus_(sessionToken) {
  const payload = verifyTeacherSession_(sessionToken);
  return {ok:true, authenticated:true, role:payload.role, expiresAt:new Date(Number(payload.exp)).toISOString(), sessionId:String(payload.sid || "")};
}

function createDeviceSetupToken_() {
  ensureAuthSecrets_();
  const raw = randomSecret_() + randomSecret_();
  const expiresAt = Date.now() + getSetupTokenTtlMinutes_() * 60 * 1000;
  PropertiesService.getScriptProperties().setProperties({
    DEVICE_SETUP_TOKEN_HASH:hashText_(raw),
    DEVICE_SETUP_TOKEN_EXPIRES_AT:String(expiresAt)
  });
  return {ok:true, setupToken:raw, expiresAt:new Date(expiresAt).toISOString(), oneTime:true};
}

function claimDevice_(setupToken, deviceLabel) {
  ensureAuthSecrets_();
  const props = PropertiesService.getScriptProperties();
  const savedHash = String(props.getProperty("DEVICE_SETUP_TOKEN_HASH") || "");
  const expiresAt = Number(props.getProperty("DEVICE_SETUP_TOKEN_EXPIRES_AT") || 0);
  if (!savedHash || !expiresAt) throwApiError_("SETUP_TOKEN_INVALID", "새 컴퓨터 연결 토큰이 없거나 이미 사용되었습니다.");
  if (Date.now() > expiresAt) { clearDeviceSetupToken_(); throwApiError_("SETUP_TOKEN_EXPIRED", "새 컴퓨터 연결 링크가 만료되었습니다. 기존 교사 컴퓨터에서 새 링크를 생성하세요."); }
  if (!constantTimeEqual_(hashText_(String(setupToken || "")), savedHash)) throwApiError_("SETUP_TOKEN_INVALID", "새 컴퓨터 연결 토큰이 올바르지 않습니다.");
  clearDeviceSetupToken_();
  return createSessionResponse_(deviceLabel || "claimed-device");
}

function clearDeviceSetupToken_() {
  const props = PropertiesService.getScriptProperties();
  props.deleteProperty("DEVICE_SETUP_TOKEN_HASH");
  props.deleteProperty("DEVICE_SETUP_TOKEN_EXPIRES_AT");
}

function assertTeacherAuth_(body) {
  const token = String(body && body.sessionToken || "");
  if (token) return verifyTeacherSession_(token);
  // 기존 설치본과 긴급 복구를 위해 WRITE_KEY를 계속 허용하되 새 브라우저는 사용하지 않는다.
  if (body && body.writeKey !== undefined && body.writeKey !== "") {
    assertWriteKey_(body.writeKey);
    return {role:"legacy-admin", exp:Date.now()+60000};
  }
  throwApiError_("AUTH_REQUIRED", "교사 인증이 필요합니다. 교사 PIN 또는 새 컴퓨터 연결 링크로 인증하세요.");
}

function createSessionResponse_(deviceLabel) {
  const issuedAt = Date.now();
  const expiresAt = issuedAt + getSessionTtlDays_() * 24 * 60 * 60 * 1000;
  const payload = {
    v:1, role:"teacher", iat:issuedAt, exp:expiresAt,
    epoch:getAuthEpoch_(), sid:newToken_().slice(0,32),
    device:String(deviceLabel || "").slice(0,120)
  };
  const encoded = base64UrlText_(JSON.stringify(payload));
  const signature = webSafeBase64_(Utilities.computeHmacSha256Signature(encoded, getSessionSecret_()));
  return {ok:true, authenticated:true, sessionToken:encoded + "." + signature, expiresAt:new Date(expiresAt).toISOString(), role:"teacher"};
}

function verifyTeacherSession_(token) {
  ensureAuthSecrets_();
  const parts = String(token || "").split(".");
  if (parts.length !== 2) throwApiError_("AUTH_REQUIRED", "교사 세션이 없거나 형식이 올바르지 않습니다.");
  const expected = webSafeBase64_(Utilities.computeHmacSha256Signature(parts[0], getSessionSecret_()));
  if (!constantTimeEqual_(expected, parts[1])) throwApiError_("AUTH_INVALID", "교사 세션 서명이 올바르지 않습니다.");
  let payload;
  try { payload = JSON.parse(base64UrlDecodeText_(parts[0])); }
  catch (err) { throwApiError_("AUTH_INVALID", "교사 세션 정보를 읽을 수 없습니다."); }
  if (String(payload.role) !== "teacher") throwApiError_("AUTH_INVALID", "교사 권한이 없는 세션입니다.");
  if (Number(payload.exp || 0) <= Date.now()) throwApiError_("AUTH_EXPIRED", "교사 인증이 만료되었습니다. PIN으로 다시 인증하세요.");
  if (!constantTimeEqual_(String(payload.epoch || ""), getAuthEpoch_())) throwApiError_("AUTH_REVOKED", "교사 세션이 무효화되었습니다. PIN으로 다시 인증하세요.");
  return payload;
}

function ensureAuthSecrets_() {
  const props = PropertiesService.getScriptProperties();
  const updates = {};
  if (!props.getProperty("SESSION_SECRET")) updates.SESSION_SECRET = randomSecret_() + randomSecret_();
  if (!props.getProperty("FINGERPRINT_SECRET")) updates.FINGERPRINT_SECRET = randomSecret_() + randomSecret_();
  if (!props.getProperty("AUTH_EPOCH")) updates.AUTH_EPOCH = randomSecret_();
  if (Object.keys(updates).length) props.setProperties(updates);
}

function getSessionSecret_() {
  ensureAuthSecrets_();
  return String(PropertiesService.getScriptProperties().getProperty("SESSION_SECRET"));
}

function getAuthEpoch_() {
  ensureAuthSecrets_();
  return String(PropertiesService.getScriptProperties().getProperty("AUTH_EPOCH"));
}

function getSessionTtlDays_() {
  const n = Number(PropertiesService.getScriptProperties().getProperty("SESSION_TTL_DAYS") || DEFAULT_SESSION_TTL_DAYS);
  return isFinite(n) && n >= 1 && n <= 365 ? Math.floor(n) : DEFAULT_SESSION_TTL_DAYS;
}

function getSetupTokenTtlMinutes_() {
  const n = Number(PropertiesService.getScriptProperties().getProperty("SETUP_TOKEN_TTL_MINUTES") || DEFAULT_SETUP_TOKEN_TTL_MINUTES);
  return isFinite(n) && n >= 2 && n <= 60 ? Math.floor(n) : DEFAULT_SETUP_TOKEN_TTL_MINUTES;
}

function setTeacherPinValue_(pin, invalidateSessions) {
  const value = String(pin || "").trim();
  if (value.length < 8) throw new Error("교사 PIN은 8자 이상이어야 합니다.");
  ensureAuthSecrets_();
  const props = PropertiesService.getScriptProperties();
  const salt = randomSecret_();
  props.setProperties({TEACHER_PIN_SALT:salt, TEACHER_PIN_HASH:hashText_(salt + "|" + value)});
  if (invalidateSessions) invalidateTeacherSessions();
}

function verifyTeacherPin_(pin) {
  const props = PropertiesService.getScriptProperties();
  const hash = String(props.getProperty("TEACHER_PIN_HASH") || "");
  const salt = String(props.getProperty("TEACHER_PIN_SALT") || "");
  if (!hash || !salt) throwApiError_("PIN_NOT_CONFIGURED", "교사 PIN이 설정되지 않았습니다. Apps Script에서 installYoungsPhysics()를 실행하세요.");
  return constantTimeEqual_(hashText_(salt + "|" + String(pin || "").trim()), hash);
}

function generateTeacherPin_() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const source = (randomSecret_() + randomSecret_()).replace(/[^A-Za-z0-9]/g, "");
  let out = "";
  for (let i=0;i<10;i++) out += chars.charAt(source.charCodeAt(i % source.length) % chars.length);
  return out;
}

function randomSecret_() {
  return Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "");
}

function hashText_(text) {
  return webSafeBase64_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text || ""), Utilities.Charset.UTF_8));
}

function base64UrlText_(text) {
  return webSafeBase64_(Utilities.newBlob(String(text || ""), "text/plain").getBytes());
}

function base64UrlDecodeText_(text) {
  return Utilities.newBlob(Utilities.base64DecodeWebSafe(String(text || ""))).getDataAsString("UTF-8");
}

function throwApiError_(code, message, data) {
  const err = new Error(message);
  err.code = code;
  if (data !== undefined) err.data = data;
  throw err;
}

function constantTimeEqual_(a,b) {
  if (a.length !== b.length) return false;
  let out = 0; for (let i=0;i<a.length;i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

function listRows_(sheetName) {
  const sh = getSheet_(sheetName);
  if (sh.getLastRow() < 2) return [];
  const values = sh.getRange(1,1,sh.getLastRow(),sh.getLastColumn()).getValues();
  const headers = values.shift();
  return values.filter(r=>r.some(v=>v!=="")).map(r=>rowToObject_(headers,r));
}

function rowToObject_(headers,row) {
  const out={}; headers.forEach(function(h,i){ out[h]=serializeCell_(row[i]); }); return out;
}

function serializeCell_(v) {
  if (v instanceof Date) return v.toISOString();
  return v;
}

function getRowBy_(sheetName,key,value) {
  const rows=listRows_(sheetName); return rows.find(function(r){return String(r[key])===String(value);}) || null;
}

function upsertObject_(sheetName,keyName,obj) {
  const sh=getSheet_(sheetName),headers=HEADERS[sheetName],keyIndex=headers.indexOf(keyName);
  if (keyIndex<0) throw new Error("키 열이 없습니다: "+keyName);
  let rowNo=-1;
  if (sh.getLastRow()>=2) {
    const keys=sh.getRange(2,keyIndex+1,sh.getLastRow()-1,1).getValues().flat().map(String);
    const i=keys.indexOf(String(obj[keyName])); if(i>=0) rowNo=i+2;
  }
  const row=headers.map(h=>obj[h]===undefined?"":obj[h]);
  if(rowNo>0) sh.getRange(rowNo,1,1,headers.length).setValues([row]); else {rowNo=sh.getLastRow()+1;sh.getRange(rowNo,1,1,headers.length).setValues([row]);}
  return rowNo;
}

/**
 * v3.7.17: R03에 한해 과거 개념정리 16문항을 저장 당시 형식으로 읽는다.
 * Reports의 ExamId/Token/Fingerprint는 바꾸지 않는다. recordVariant는 읽기 메타데이터다.
 * 개별 점수 배열이 있으면 그 길이가 권위 있는 값이며 서로 다른 입력 길이는 저장하지 않는다.
 */
function r03RecordVariantInfo_(value) {
  const record=value||{},examId=String(record.ExamId||record.examId||"");
  if(examId!=="physics2-basic-r03")return {recordVariant:"",resolvedExamId:examId,recordVariantConflict:false};
  const scoring=record.ScoringJSON!==undefined?safeJson_(record.ScoringJSON,[]):record.scoring;
  const inputs=record.ResultInputsJSON!==undefined?safeJson_(record.ResultInputsJSON,[]):record.resultInputs;
  const scoringCount=Array.isArray(scoring)?scoring.length:0,inputCount=Array.isArray(inputs)?inputs.length:0;
  const count=scoringCount||inputCount,variant=count===16?"concept16":"";
  const conflict=(scoringCount>0&&inputCount>0&&scoringCount!==inputCount)||(count>0&&count!==8&&count!==16);
  return {recordVariant:variant,resolvedExamId:variant?"physics2-basic-r03-concept16-archive":examId,recordVariantConflict:conflict,questionCount:count||8};
}

function annotateR03Record_(record) {
  if(String(record&&record.examId||"")!=="physics2-basic-r03")return record;
  const info=r03RecordVariantInfo_(record);
  return Object.assign(record,{recordVariant:info.recordVariant,resolvedExamId:info.resolvedExamId,recordVariantConflict:info.recordVariantConflict});
}

function r03VariantConfig_(sourceExam) {
  const profile=safeJson_(sourceExam&&sourceExam.InputProfileJSON,{});
  return (Array.isArray(profile.recordVariants)?profile.recordVariants:[]).find(function(v){return v&&v.key==="concept16"&&Number(v.questionCount)===16&&v.archiveExamId==="physics2-basic-r03-concept16-archive";})||null;
}

function recordExamContext_(record,examMap) {
  const examId=String(record.ExamId||record.examId||""),info=r03RecordVariantInfo_(record);
  const source=examMap?examMap[examId]:getRowBy_(SHEETS.EXAMS,"ExamId",examId);
  if(!source)throwApiError_("EXAM_NOT_FOUND","연결된 시험 설정을 찾을 수 없습니다.");
  let exam=source,questionSourceExamId=examId;
  if(examId==="physics2-basic-r03"&&info.recordVariant){
    const config=r03VariantConfig_(source),archiveId=config&&config.archiveExamId;
    const archive=archiveId?(examMap?examMap[archiveId]:getRowBy_(SHEETS.EXAMS,"ExamId",archiveId)):null;
    if(archive&&String(archive.Status)==="archived"&&Number(archive.QuestionCount)===16){exam=archive;questionSourceExamId=archiveId;}
    // 서버 코드 교체와 카탈로그 동기화 사이에도 기존 16문항 조회는 보존한다.
    else if(!config&&Number(source.QuestionCount)===16){exam=source;questionSourceExamId=examId;}
    else throwApiError_("R03_ARCHIVE_NOT_SYNCED","기존 16문항 기록의 보관용 시험 설정을 먼저 동기화해 주세요.");
  }
  return {exam:exam,sourceExam:source,questionSourceExamId:questionSourceExamId,recordVariant:info.recordVariant,recordVariantConflict:info.recordVariantConflict,questionCount:info.questionCount};
}

function r03ReportMatchesVariant_(row,variant) {
  if(String(row.ExamId||row.examId||"")!=="physics2-basic-r03")return true;
  const info=r03RecordVariantInfo_(row);return !info.recordVariantConflict&&info.recordVariant===String(variant||"");
}

function reportVariantIdentityKey_(examId,school,name,record) {
  const key=reportIdentityKey_(examId,school,name);
  if(String(examId)!=="physics2-basic-r03")return key;
  const info=r03RecordVariantInfo_(record);
  return key+"|r03:"+(info.recordVariantConflict?"conflict:"+String(record.Token||record.token||""):info.recordVariant);
}

function reportVariantNameGroup_(examId,school,record) {
  const key=[String(examId),normalizeIdentity_(normalizeSchool_(school))].join("|");
  if(String(examId)!=="physics2-basic-r03")return key;
  const info=r03RecordVariantInfo_(record);
  return key+"|r03:"+(info.recordVariantConflict?"conflict":info.recordVariant);
}

/** 병합 선택 화면의 그룹키일 뿐이며 실제 Reports.ExamId에는 쓰지 않는다. */
function studentMergeRecordGroupKey_(row) {
  const examId=String(row.ExamId||row.examId||"").trim();
  if(examId!=="physics2-basic-r03")return examId;
  const info=r03RecordVariantInfo_(row);
  if(info.recordVariantConflict)return examId+"|recordConflict:"+String(row.Token||row.token||"");
  return info.recordVariant?examId+"|recordVariant:"+info.recordVariant:examId;
}

function assertR03WriteVariant_(input,old) {
  if(String(input.examId||"")!=="physics2-basic-r03"){
    if(old&&String(old.ExamId||old.examId)==="physics2-basic-r03")throwApiError_("R03_RECORD_VARIANT_MISMATCH","기존 3회차 성적의 시험 ID를 변경할 수 없습니다.");
    return null;
  }
  const inputs=input.resultInputs,info=r03RecordVariantInfo_({examId:input.examId,resultInputs:inputs});
  if(!Array.isArray(inputs)||(inputs.length!==8&&inputs.length!==16)||info.recordVariantConflict)
    throwApiError_("R03_INPUT_SHAPE","3회차는 정상 8문항 입력 또는 기존 16문항 기록 수정만 허용됩니다.");
  if(info.recordVariant&&!input.token)throwApiError_("R03_ARCHIVE_READ_ONLY","기존 16문항 형식으로 새 성적을 만들 수 없습니다. 정상 8문항 시험을 선택해 주세요.");
  if(old){
    const prior=r03RecordVariantInfo_(old);
    if(String(old.ExamId||old.examId)!==String(input.examId)||prior.recordVariantConflict||prior.recordVariant!==info.recordVariant)
      throwApiError_("R03_RECORD_VARIANT_MISMATCH","저장된 성적의 문항 형식과 입력이 다릅니다. 기존 기록을 다시 열어 확인해 주세요.");
  }
  if(input.recordVariant!==undefined&&String(input.recordVariant)!==info.recordVariant)
    throwApiError_("R03_RECORD_VARIANT_MISMATCH","요청한 성적의 문항 형식이 입력과 일치하지 않습니다.");
  const context=recordExamContext_({examId:input.examId,resultInputs:inputs});
  const questions=getQuestionRows_(context.questionSourceExamId);
  if(questions.length!==inputs.length||Number(context.exam.QuestionCount)!==inputs.length)
    throwApiError_("R03_CATALOG_NOT_SYNCED","3회차 문항 설정이 일치하지 않습니다. 새 서버 코드 적용 후 시험 설정을 동기화해 주세요.");
  return {context:context,questions:questions,info:info};
}

/** 이전 16문항 Questions를 확인한 경우에만 정답 수정본을 보관용 ID로 이동한다. */
function archiveR03QuestionOverrides_(catalog,existingQuestions) {
  const source=catalog.exams.find(function(e){return e.examId==="physics2-basic-r03";});
  const archive=catalog.exams.find(function(e){return e.examId==="physics2-basic-r03-concept16-archive";});
  const previous=existingQuestions["physics2-basic-r03"]||[];
  if(!source||Number(source.questionCount)!==8||!archive||archive.status!=="archived"||Number(archive.questionCount)!==16||previous.length!==16)return 0;
  const profile=source.inputProfile||{},variants=Array.isArray(profile.recordVariants)?profile.recordVariants:[];
  if(!variants.some(function(v){return v.key==="concept16"&&v.archiveExamId===archive.examId&&Number(v.questionCount)===16;}))return 0;
  if(new Set(previous.map(function(q){return Number(q.QuestionNo);})).size!==16||previous.some(function(q){return Number(q.QuestionNo)<1||Number(q.QuestionNo)>16;}))
    throwApiError_("R03_OVERRIDE_ARCHIVE_CONFLICT","기존 3회차 문항 구성이 확인되지 않아 정답 수정본 보관을 중단했습니다.");
  const all=listRows_(SHEETS.QUESTION_OVERRIDES),moving=all.filter(function(r){return String(r.ExamId)===source.examId;});
  if(!moving.length)return 0;
  const archived={};all.filter(function(r){return String(r.ExamId)===archive.examId;}).forEach(function(r){archived[String(Number(r.QuestionNo))]=r;});
  moving.forEach(function(r){const previousOverride=archived[String(Number(r.QuestionNo))];if(previousOverride&&HEADERS.QuestionOverrides.some(function(h){return h!=="ExamId"&&String(previousOverride[h]===undefined?"":previousOverride[h])!==String(r[h]===undefined?"":r[h]);}))
    throwApiError_("R03_OVERRIDE_ARCHIVE_CONFLICT","기존 보관용 정답 수정본과 내용이 달라 동기화를 중단했습니다. 두 수정본은 변경하지 않았습니다.");});
  // 먼저 복사해 두고, 복사가 모두 성공한 뒤에만 원 ID에서 분리한다. 재실행도 안전하다.
  moving.forEach(function(r){upsertQuestionOverride_(Object.assign({},r,{ExamId:archive.examId}));});
  const kept=listRows_(SHEETS.QUESTION_OVERRIDES).filter(function(r){return String(r.ExamId)!==source.examId;});
  replaceData_(SHEETS.QUESTION_OVERRIDES,kept.map(function(r){return HEADERS.QuestionOverrides.map(function(h){return r[h]===undefined?"":r[h];});}));
  return moving.length;
}

/** 이전 탭의 자동 동기화가 보관 정의를 없애거나 16문항으로 되돌리지 못하게 한다. */
function assertR03CatalogCompatible_(catalog) {
  const current=getRowBy_(SHEETS.EXAMS,"ExamId","physics2-basic-r03");
  const source=catalog.exams.find(function(e){return e.examId==="physics2-basic-r03";});
  const archive=catalog.exams.find(function(e){return e.examId==="physics2-basic-r03-concept16-archive";});
  const variants=source&&source.inputProfile&&source.inputProfile.recordVariants;
  const mapping=Array.isArray(variants)&&variants.some(function(v){return v&&v.key==="concept16"&&Number(v.questionCount)===16&&v.archiveExamId==="physics2-basic-r03-concept16-archive";});
  const valid=source&&source.status==="ready"&&Number(source.questionCount)===8&&Array.isArray(source.questions)&&source.questions.length===8&&mapping&&archive&&archive.status==="archived"&&archive.recordOnly===true&&Number(archive.questionCount)===16&&Array.isArray(archive.questions)&&archive.questions.length===16;
  const transitionFrom16=current&&Number(current.QuestionCount)===16&&source&&Number(source.questionCount)===8;
  if((r03VariantConfig_(current)||transitionFrom16||mapping)&&!valid)
    throwApiError_("R03_CATALOG_VARIANTS_REQUIRED","3회차 기존 성적을 보존하려면 정상 8문항과 16문항 보관 정의를 함께 동기화해야 합니다. 최신 사이트를 새로고침해 주세요.");
}

function syncCatalog_(catalog) {
  if (!catalog || !Array.isArray(catalog.courses) || !Array.isArray(catalog.exams)) throw new Error("catalog 형식이 올바르지 않습니다.");
  assertR03CatalogCompatible_(catalog);
  initializeSheets_();
  // 자료가 아직 정적 카탈로그에 포함되지 않은 준비 중 시험은 기존 Questions 행을 보존한다.
  // 이를 통해 물리1심화·물리2심화 총괄 문항을 먼저 Sheets에 등록한 운영본도
  // 입력 정책만 갱신할 때 문항 데이터가 사라지지 않는다.
  const existingQuestionRowsByExam={};
  listRows_(SHEETS.QUESTIONS).forEach(function(row){
    const id=String(row.ExamId||"");if(!id)return;
    if(!existingQuestionRowsByExam[id])existingQuestionRowsByExam[id]=[];
    existingQuestionRowsByExam[id].push(row);
  });
  const archivedR03Overrides=archiveR03QuestionOverrides_(catalog,existingQuestionRowsByExam);
  const courseRows=catalog.courses.map(c=>[c.courseId,c.courseName,c.active!==false]);
  replaceData_(SHEETS.COURSES,courseRows);
  const examRows=[],questionRows=[];
  catalog.exams.forEach(function(ex){
    examRows.push([ex.examId,ex.courseId,ex.round,ex.title,ex.shortTitle||"",ex.assessmentType||"weekly",ex.section||"",ex.examDate||"",ex.questionCount||0,ex.maxScore||0,ex.pdf||"",ex.solutionPdf||"",ex.reviewStatus||"",ex.configVersion||"",ex.status||"",JSON.stringify(ex.pages||[]),JSON.stringify(ex.coreNote||{}),JSON.stringify(ex.inputProfile||{}),JSON.stringify(ex.historyExamIds||[]),ex.historyLabel||"",ex.sourceTitle||"",ex.sourceNote||"",ex.displayOrder||""]);
    const staticQuestions=Array.isArray(ex.questions)?ex.questions:[];
    if(staticQuestions.length){
      staticQuestions.forEach(function(q){
        questionRows.push([ex.examId,q.no,q.type,q.inputMode||"achievement",q.maxPoints,q.unit,q.topic,q.difficulty,JSON.stringify({display:q.answer,answerKey:q.answerKey,acceptableAnswers:q.acceptableAnswers||[]}),JSON.stringify(q.rubric||[]),JSON.stringify({steps:q.explanation||[],formulas:q.formulas||[],commonMistakes:q.commonMistakes||[]}),JSON.stringify(q.originalRetry||{}),JSON.stringify(q.similarProblem||{}),q.reviewStatus||"",q.correctionNote||"",JSON.stringify(q.image||{})]);
      });
    } else {
      (existingQuestionRowsByExam[String(ex.examId)]||[]).forEach(function(row){
        questionRows.push(HEADERS.Questions.map(function(h){return row[h]===undefined?"":row[h];}));
      });
    }
  });
  replaceData_(SHEETS.EXAMS,examRows);
  replaceData_(SHEETS.QUESTIONS,questionRows);
  return {ok:true,courses:courseRows.length,exams:examRows.length,questions:questionRows.length,recordVariantsSupported:true,archivedR03Overrides:archivedR03Overrides};
}

function replaceData_(sheetName,rows) {
  const sh=getSheet_(sheetName),headers=HEADERS[sheetName];
  if(sh.getLastRow()>1) sh.getRange(2,1,sh.getLastRow()-1,Math.max(sh.getLastColumn(),headers.length)).clearContent();
  if(rows.length) sh.getRange(2,1,rows.length,headers.length).setValues(rows);
  sh.autoResizeColumns(1,Math.min(headers.length,8));
}

function saveExam_(ex) {
  if(!ex.examId||!ex.courseId) throw new Error("examId와 courseId가 필요합니다.");
  const obj={ExamId:ex.examId,CourseId:ex.courseId,Round:ex.round||"",Title:ex.title||"",ShortTitle:ex.shortTitle||"",AssessmentType:ex.assessmentType||"weekly",Section:ex.section||"",ExamDate:ex.examDate||"",QuestionCount:ex.questionCount||0,MaxScore:ex.maxScore||0,ExamPDF:ex.pdf||"",SolutionPDF:ex.solutionPdf||"",ReviewStatus:ex.reviewStatus||"",ConfigVersion:ex.configVersion||"",Status:ex.status||"ready",PagesJSON:JSON.stringify(ex.pages||[]),CoreNoteJSON:JSON.stringify(ex.coreNote||{}),InputProfileJSON:JSON.stringify(ex.inputProfile||{}),HistoryExamIdsJSON:JSON.stringify(ex.historyExamIds||[]),HistoryLabel:ex.historyLabel||"",SourceTitle:ex.sourceTitle||"",SourceNote:ex.sourceNote||"",DisplayOrder:ex.displayOrder||""};
  upsertObject_(SHEETS.EXAMS,"ExamId",obj); return obj;
}

function saveQuestions_(examId,questions) {
  if(!examId) throw new Error("examId가 필요합니다.");
  const sh=getSheet_(SHEETS.QUESTIONS),headers=HEADERS.Questions;
  if(sh.getLastRow()>1){
    const ids=sh.getRange(2,1,sh.getLastRow()-1,1).getValues().flat();
    for(let i=ids.length-1;i>=0;i--) if(String(ids[i])===examId) sh.deleteRow(i+2);
  }
  const rows=(questions||[]).map(q=>[examId,q.no,q.type,q.inputMode||"achievement",q.maxPoints,q.unit,q.topic,q.difficulty,JSON.stringify({display:q.answer,answerKey:q.answerKey,acceptableAnswers:q.acceptableAnswers||[]}),JSON.stringify(q.rubric||[]),JSON.stringify({steps:q.explanation||[],formulas:q.formulas||[],commonMistakes:q.commonMistakes||[]}),JSON.stringify(q.originalRetry||{}),JSON.stringify(q.similarProblem||{}),q.reviewStatus||"",q.correctionNote||"",JSON.stringify(q.image||{})]);
  if(rows.length) sh.getRange(sh.getLastRow()+1,1,rows.length,headers.length).setValues(rows);
  return rows.length;
}

function getBaseQuestionRows_(examId) {
  return listRows_(SHEETS.QUESTIONS)
    .filter(function(r){return String(r.ExamId)===String(examId);})
    .sort(function(a,b){return Number(a.QuestionNo)-Number(b.QuestionNo);});
}

function getQuestionOverrideRows_(examId) {
  return listRows_(SHEETS.QUESTION_OVERRIDES)
    .filter(function(r){return String(r.ExamId)===String(examId);})
    .sort(function(a,b){return Number(a.QuestionNo)-Number(b.QuestionNo);});
}

/**
 * Questions 시트는 배포 카탈로그의 검수 원본이고 QuestionOverrides 시트는
 * 홈페이지에서 교사가 수정한 정답·보기만 보존한다. 카탈로그를 다시 동기화해도
 * 운영 중 수정값이 사라지지 않도록 조회 시 두 시트를 합친다.
 */
function getQuestionRows_(examId) {
  const base=getBaseQuestionRows_(examId);
  if(!base.length)return [];
  const overrideMap={};
  getQuestionOverrideRows_(examId).forEach(function(row){overrideMap[String(Number(row.QuestionNo))]=row;});
  return base.map(function(row){
    const override=overrideMap[String(Number(row.QuestionNo))];
    if(!override)return row;
    const merged=Object.assign({},row);
    if(String(override.AnswerJSON||"").trim()!=="")merged.AnswerJSON=override.AnswerJSON;
    ["OriginalRetryJSON","SimilarProblemJSON"].forEach(function(key){
      const raw=String(override[key]||"").trim();
      if(!raw)return;
      const normalized=normalizeChoiceConfigSafe_(safeJson_(raw,{}));
      // 구버전 자유입력·불완전 보기 수정본은 원본 객관식 보기로 자동 복귀한다.
      if(normalized)merged[key]=JSON.stringify(normalized);
    });
    merged.OverrideUpdatedAt=override.UpdatedAt||"";
    merged.OverrideRevisionNote=override.RevisionNote||"";
    return merged;
  });
}

function normalizeChoiceConfigSafe_(config) {
  try{return validateChoiceConfig_(config,"객관식 재도전");}catch(error){return null;}
}

function validateChoiceConfig_(config,label) {
  const value=config&&typeof config==="object"?config:{};
  const choices=(value.choices||[]).map(function(x){return String(x==null?"":x).trim();}).filter(function(x){return x!=="";});
  if(choices.length!==4&&choices.length!==5)throwApiError_("ANSWER_CHOICES_INVALID",label+" 보기는 4개 또는 5개여야 합니다.");
  const normalized=choices.map(function(x){return x.replace(/\s+/g," ").toLowerCase();});
  if(new Set(normalized).size!==normalized.length)throwApiError_("ANSWER_CHOICES_DUPLICATE",label+" 보기에는 같은 내용이 중복될 수 없습니다.");
  const correctChoice=Number(value.correctChoice||value.answer||0);
  if(!Number.isInteger(correctChoice)||correctChoice<1||correctChoice>choices.length)throwApiError_("ANSWER_CORRECT_CHOICE_INVALID",label+" 정답 보기 번호가 유효하지 않습니다.");
  return Object.assign({},value,{inputMode:"choice",choices:choices,correctChoice:correctChoice,answer:choices[correctChoice-1],acceptableAnswers:[String(correctChoice),choices[correctChoice-1]]});
}

function upsertQuestionOverride_(obj) {
  const sh=getSheet_(SHEETS.QUESTION_OVERRIDES),headers=HEADERS.QuestionOverrides;
  const examId=String(obj.ExamId||""),questionNo=Number(obj.QuestionNo);
  let rowNumber=0;
  if(sh.getLastRow()>=2){
    const rows=sh.getRange(2,1,sh.getLastRow()-1,2).getValues();
    for(let i=0;i<rows.length;i++){
      if(String(rows[i][0])===examId&&Number(rows[i][1])===questionNo){rowNumber=i+2;break;}
    }
  }
  const row=headers.map(function(h){return obj[h]===undefined?"":obj[h];});
  if(rowNumber)sh.getRange(rowNumber,1,1,headers.length).setValues([row]);
  else{rowNumber=sh.getLastRow()+1;sh.getRange(rowNumber,1,1,headers.length).setValues([row]);}
  return rowNumber;
}

/** 홈페이지 정답 관리 화면에서 수정한 정답·재도전 보기·동형 문제 보기를 저장한다. */
function saveQuestionAnswers_(examId,questions,revisionNote,expectedQuestionCount) {
  examId=String(examId||"").trim();
  if(!examId)throwApiError_("EXAM_ID_REQUIRED","examId가 필요합니다.");
  if(!Array.isArray(questions)||!questions.length)throwApiError_("QUESTION_ANSWERS_REQUIRED","저장할 문항 정답이 없습니다.");
  const baseRows=getBaseQuestionRows_(examId);
  if(examId==="physics2-basic-r03"&&(Number(expectedQuestionCount)!==8||baseRows.length!==8))
    throwApiError_("R03_QUESTION_VERSION_REQUIRED","3회차 정답 수정은 최신 사이트의 정상 8문항 화면에서 실행해 주세요.");
  if(!baseRows.length)throwApiError_("QUESTIONS_NOT_FOUND","시험 문항을 찾을 수 없습니다. 시험 설정 서버 동기화를 먼저 실행하세요.");
  const baseMap={};baseRows.forEach(function(row){baseMap[String(Number(row.QuestionNo))]=row;});
  const now=new Date();
  const saved=[];
  questions.forEach(function(item){
    const no=Number(item&&item.no);
    if(!Number.isInteger(no)||no<1||!baseMap[String(no)])throwApiError_("QUESTION_NO_INVALID","등록되지 않은 문항 번호가 포함되어 있습니다: "+String(item&&item.no));
    const display=String(item.answer==null?"":item.answer).trim();
    if(!display)throwApiError_("ANSWER_REQUIRED",no+"번 공식 정답을 입력하세요.");
    const baseAnswer=safeJson_(baseMap[String(no)].AnswerJSON,{});
    const rawAnswerKey=item.answerKey===undefined||item.answerKey===null||item.answerKey===""?baseAnswer.answerKey:Number(item.answerKey);
    if(rawAnswerKey!==undefined&&rawAnswerKey!==null&&rawAnswerKey!==""&&(!Number.isInteger(Number(rawAnswerKey))||Number(rawAnswerKey)<1||Number(rawAnswerKey)>5)){
      throwApiError_("ANSWER_KEY_INVALID",no+"번 객관식 정답 번호는 1~5여야 합니다.");
    }
    const originalRetry=validateChoiceConfig_(item.originalRetry,no+"번 원문 재도전");
    const similarProblem=validateChoiceConfig_(item.similarProblem,no+"번 동형 문제");
    const acceptable=Array.isArray(item.acceptableAnswers)?item.acceptableAnswers:baseAnswer.acceptableAnswers||[];
    const answerJson={display:display,answerKey:rawAnswerKey===""?null:rawAnswerKey,acceptableAnswers:acceptable};
    const obj={
      ExamId:examId,
      QuestionNo:no,
      AnswerJSON:JSON.stringify(answerJson),
      OriginalRetryJSON:JSON.stringify(originalRetry),
      SimilarProblemJSON:JSON.stringify(similarProblem),
      RevisionNote:String(item.revisionNote||revisionNote||"").trim(),
      UpdatedAt:now
    };
    upsertQuestionOverride_(obj);saved.push(no);
  });
  return {ok:true,examId:examId,count:saved.length,questionNos:saved,questions:getQuestionRows_(examId),updatedAt:now.toISOString()};
}

function clearQuestionAnswerOverrides_(examId,questionNos,expectedQuestionCount) {
  examId=String(examId||"").trim();
  if(!examId)throwApiError_("EXAM_ID_REQUIRED","examId가 필요합니다.");
  if(examId==="physics2-basic-r03"&&(Number(expectedQuestionCount)!==8||getBaseQuestionRows_(examId).length!==8))
    throwApiError_("R03_QUESTION_VERSION_REQUIRED","3회차 정답 초기화는 최신 사이트의 정상 8문항 화면에서 실행해 주세요.");
  const selected=new Set((Array.isArray(questionNos)?questionNos:[]).map(Number).filter(function(n){return Number.isInteger(n)&&n>0;}));
  const sh=getSheet_(SHEETS.QUESTION_OVERRIDES);let deleted=0;
  if(sh.getLastRow()>=2){
    const rows=sh.getRange(2,1,sh.getLastRow()-1,2).getValues();
    for(let i=rows.length-1;i>=0;i--){
      if(String(rows[i][0])===examId&&(!selected.size||selected.has(Number(rows[i][1])))){sh.deleteRow(i+2);deleted++;}
    }
  }
  return {ok:true,examId:examId,deleted:deleted,questions:getQuestionRows_(examId)};
}

function parseQuestionRange_(value) {
  const m=String(value||"").trim().match(/^(\d+)\s*(?:-|~|–|—)\s*(\d+)$/);
  if(!m)return null;
  const start=Number(m[1]),end=Number(m[2]);
  return Number.isInteger(start)&&Number.isInteger(end)&&start>0&&end>=start?{start:start,end:end}:null;
}

function objectiveChoiceRange_(exam) {
  if(!exam||String(exam.AssessmentType||"")!=="comprehensive")return null;
  const profile=safeJson_(exam.InputProfileJSON,{});
  if(String(profile.objectiveMode||"")!=="choice-number")return null;
  return parseQuestionRange_(profile.objectiveRange);
}

function isComprehensiveChoiceExam_(exam) {
  return !!objectiveChoiceRange_(exam);
}

function effectiveInputMode_(exam,question) {
  const mode=String(question&&question.InputMode||"achievement");
  const no=Number(question&&question.QuestionNo),range=objectiveChoiceRange_(exam);
  if(range&&Number.isInteger(no)&&no>=range.start&&no<=range.end)return "objective-choice";
  return mode;
}

function parseScore_(raw,maxPoints,partialMode,inputMode,answerKey,inputEncoding) {
  const text=raw===null||raw===undefined?"":String(raw).trim(),mode=String(inputMode||"achievement"),encoding=String(inputEncoding||"");
  if(text==="") return {raw:String(raw||""),status:"ungraded",score:null,valid:true};
  const marker=text.toLowerCase().replace(/\s+/g,"");
  const correctMarkers=["o","○","⭕","맞음","정답","correct","true"];
  const wrongMarkers=["x","×","✕","틀림","오답","wrong","false"];
  const n=Number(text.replace(/,/g,""));
  if(mode==="objective-choice") {
    const key=Number(answerKey);
    if(!Number.isInteger(key)||key<1||key>5)return {raw:text,status:"invalid",score:null,valid:false,error:"공식 정답 번호를 찾지 못했습니다."};
    if(correctMarkers.indexOf(marker)>=0)return {raw:text,status:"full",score:Number(maxPoints),valid:true,answerKey:key,legacyMarker:"O"};
    if(wrongMarkers.indexOf(marker)>=0||text==="0")return {raw:text,status:"wrong",score:0,valid:true,answerKey:key,legacyMarker:"X"};
    if(encoding==="legacy-binary"){
      if(n===1)return {raw:text,status:"full",score:Number(maxPoints),valid:true,answerKey:key,legacyMarker:"O"};
      if(n===0)return {raw:text,status:"wrong",score:0,valid:true,answerKey:key,legacyMarker:"X"};
      return {raw:text,status:"invalid",score:null,valid:false,error:"구형 정오표는 0/1 또는 O/X여야 합니다."};
    }
    if(!Number.isInteger(n)||n<1||n>5)return {raw:text,status:"invalid",score:null,valid:false,error:"객관식 선택 번호는 1~5 중 하나여야 합니다."};
    const correct=n===key;
    return {raw:text,status:correct?"full":"wrong",score:correct?Number(maxPoints):0,valid:true,selectedChoice:n,answerKey:key};
  }
  if(mode==="binary") {
    if(correctMarkers.indexOf(marker)>=0)return {raw:text,status:"full",score:Number(maxPoints),valid:true,legacyMarker:"O"};
    if(wrongMarkers.indexOf(marker)>=0)return {raw:text,status:"wrong",score:0,valid:true,legacyMarker:"X"};
    if(!isFinite(n)||(n!==0&&n!==1)) return {raw:text,status:"invalid",score:null,valid:false,error:"객관식은 0 또는 1만 입력합니다."};
    return n===1?{raw:text,status:"full",score:Number(maxPoints),valid:true}:{raw:text,status:"wrong",score:0,valid:true};
  }
  if(mode==="points") {
    if(!isFinite(n)||n<0||n>Number(maxPoints)) return {raw:text,status:"invalid",score:null,valid:false,error:"서술형 점수는 0~"+maxPoints+"점이어야 합니다."};
    if(n===0) return {raw:text,status:"wrong",score:0,valid:true};
    if(Math.abs(n-Number(maxPoints))<1e-9) return {raw:text,status:"full",score:Number(maxPoints),valid:true};
    return {raw:text,status:"partial",score:n,valid:true};
  }
  if(/^p\s*1$/i.test(text)||text==="1점") return {raw:text,status:Number(maxPoints)===1?"full":"partial",score:1,valid:true};
  if(!isFinite(n)) return {raw:text,status:"invalid",score:null,valid:false,error:"숫자가 아닙니다."};
  if(n<0||n>Number(maxPoints)) return {raw:text,status:"invalid",score:null,valid:false,error:"배점 범위를 벗어났습니다."};
  if(n===0) return {raw:text,status:"wrong",score:0,valid:true};
  if(n===1&&!partialMode) return {raw:text,status:"full",score:Number(maxPoints),valid:true};
  if(Math.abs(n-Number(maxPoints))<1e-9) return {raw:text,status:"full",score:Number(maxPoints),valid:true};
  return {raw:text,status:"partial",score:n,valid:true};
}

function calculateScoringFromQuestions_(questions,inputs,partialModes,exam,inputEncoding) {
  if(!questions||!questions.length) throw new Error("Questions 시트에 시험 문항이 없습니다. 먼저 시험 설정을 동기화하세요.");
  if((inputs||[]).length>questions.length) throw new Error("입력값이 시험 문항 수보다 많습니다.");
  const scoring=questions.map(function(q,i){
    const answer=safeJson_(q.AnswerJSON,{}),mode=effectiveInputMode_(exam,q);
    const p=parseScore_((inputs||[])[i],Number(q.MaxPoints),(partialModes||[])[i]===true,mode,answer.answerKey,inputEncoding);
    p.questionNo=Number(q.QuestionNo);p.maxPoints=Number(q.MaxPoints);p.unit=q.Unit;p.topic=q.Topic;p.inputMode=mode;
    return p;
  });
  const invalid=scoring.filter(function(x){return !x.valid;});
  if(invalid.length) throw new Error("점수 입력 오류: "+invalid.map(function(x){return x.questionNo+"번";}).join(", "));
  const score=scoring.reduce(function(a,x){return a+(x.score===null?0:Number(x.score));},0);
  const maxScore=questions.reduce(function(a,q){return a+Number(q.MaxPoints);},0);
  const counts={full:0,partial:0,wrong:0,ungraded:0};scoring.forEach(function(x){counts[x.status]=(counts[x.status]||0)+1;});
  return {scoring:scoring,score:score,maxScore:maxScore,percent:maxScore?score/maxScore*100:0,counts:counts};
}

function calculateScoring_(examId,inputs,partialModes,inputEncoding) {
  const exam=getRowBy_(SHEETS.EXAMS,"ExamId",String(examId||""));
  return calculateScoringFromQuestions_(getQuestionRows_(examId),inputs,partialModes,exam,inputEncoding);
}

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
    const rubric=index>=0?safeJson_(questions[index].RubricJSON,null):null;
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
  const raw=safeJson_(item[key],null),choices=raw&&raw.choices;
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

function saveReport_(input) {
  ensureStudentPortalSchema_();
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try {
    const exam=getRowBy_(SHEETS.EXAMS,"ExamId",String(input.examId||""));
    if(!exam) throw new Error("등록되지 않은 시험입니다.");
    if(String(exam.Status)!=="ready") throw new Error("아직 준비 중인 시험입니다.");
    let name=String(input.name||"").trim();if(!name) throw new Error("학생 이름이 필요합니다.");
    const school=normalizeSchool_(input.school);
    const sh=getSheet_(SHEETS.REPORTS),headers=HEADERS.Reports;
    const data=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,headers.length).getValues():[];
    const objects=data.map(function(row){return rowToObject_(headers,row);});
    const requestedVariant=r03RecordVariantInfo_({examId:input.examId,resultInputs:input.resultInputs}).recordVariant;
    let rowIndex=-1,old=null;
    if(input.token){
      rowIndex=objects.findIndex(function(r){return String(r.Token)===String(input.token);});
      if(rowIndex<0) throw new Error("수정할 서버 토큰을 찾지 못했습니다.");
      old=objects[rowIndex];
    } else if(String(input.studentId||"").trim()) {
      // 반별 학생 카드에서 학생을 선택해 같은 시험을 다시 저장하면 기존 기록을 자동 수정한다.
      // 이름 기반 신규 행을 만들지 않아 중복 성적·홍길동2 같은 의도치 않은 학생명이 생기지 않는다.
      const selectedStudentId=String(input.studentId||"").trim();
      rowIndex=objects.findIndex(function(r){
        if(String(r.ExamId)!==String(input.examId))return false;
        if(!r03ReportMatchesVariant_(r,requestedVariant))return false;
        const embedded=safeJson_(r.RecordJSON,{});
        return String(r.StudentId||embedded.studentId||"")===selectedStudentId;
      });
      if(rowIndex>=0) old=objects[rowIndex];
    } else if(String(input.importMode||"")==="upsert") {
      const key=reportVariantIdentityKey_(input.examId,school,name,{examId:input.examId,resultInputs:input.resultInputs});
      rowIndex=objects.findIndex(function(r){return r03ReportMatchesVariant_(r,requestedVariant)&&reportVariantIdentityKey_(r.ExamId,r.School,r.Name,r)===key;});
      if(rowIndex>=0) old=objects[rowIndex];
    }
    if(!old){
      const used=new Set(objects.filter(function(r){return String(r.ExamId)===String(input.examId)&&r03ReportMatchesVariant_(r,requestedVariant)&&normalizeIdentity_(normalizeSchool_(r.School))===normalizeIdentity_(school);}).map(function(r){return String(r.Name);}));
      const base=name;let n=1;while(used.has(name)){n++;name=base+n;}
    }
    const previousRecord=old?safeJson_(old.RecordJSON,{}):{},r03Write=assertR03WriteVariant_(input,old);
    const effectiveEncoding=String(input.inputEncoding||previousRecord.inputEncoding||(old?"legacy-binary":isComprehensiveChoiceExam_(exam)?"objective-choice-v1":""));
    const questions=r03Write?r03Write.questions:getQuestionRows_(String(input.examId));
    const calc=calculateScoringFromQuestions_(questions,input.resultInputs||[],input.partialModes||[],r03Write?r03Write.context.exam:exam,effectiveEncoding);
    const subScores=checkedSubScores_(input,previousRecord,questions,calc.scoring);
    const store=loadStudentStore_();
    const profile=resolveStudentProfileInStore_(store,{studentId:String(input.studentId||old&&old.StudentId||previousRecord.studentId||""),school:school,name:name,grade:String(input.grade||""),classNo:String(input.classNo||""),externalStudentId:String(input.externalStudentId||""),forceNewStudent:input.forceNewStudent===true},String(input.studentId||old&&old.StudentId||previousRecord.studentId||""));
    persistStudentStore_(store);
    const now=new Date(),token=old?String(old.Token):newToken_(),seed=old?String(old.IdentitySeed):newToken_();
    const fingerprint=old?String(old.Fingerprint):makeFingerprint_(token,seed),courseId=String(exam.CourseId),identityDigest=makeIdentityDigest_(input.examId,courseId,school,name),studentKey=makeStudentKey_(courseId,school,name);
    const record={
      token:token,fingerprint:fingerprint,studentId:profile.StudentId,studentKey:studentKey,examId:String(input.examId),courseId:courseId,school:school,name:name,
      grade:String(input.grade||""),classNo:String(input.classNo||""),teacherMemo:String(input.teacherMemo||""),
      subScores:subScores,
      resultInputs:input.resultInputs||[],partialModes:input.partialModes||[],scoring:calc.scoring,score:calc.score,maxScore:calc.maxScore,
      percent:calc.percent,counts:calc.counts,inputEncoding:effectiveEncoding,createdAt:old?serializeCell_(old.CreatedAt):now.toISOString(),updatedAt:now.toISOString()
    };
    if(input.importSource) record.importSource=input.importSource;
    else if(previousRecord.importSource) record.importSource=previousRecord.importSource;
    const row=[token,fingerprint,seed,identityDigest,studentKey,record.examId,courseId,school,name,record.grade,record.classNo,JSON.stringify(record.resultInputs),JSON.stringify(record.partialModes),JSON.stringify(calc.scoring),JSON.stringify(record),old?old.CreatedAt:now,now,profile.StudentId];
    if(rowIndex>=0) sh.getRange(rowIndex+2,1,1,headers.length).setValues([row]); else sh.getRange(sh.getLastRow()+1,1,1,headers.length).setValues([row]);
    annotateR03Record_(record);
    const stats=getExamStats_(record.examId,requestedVariant);
    return {ok:true,record:record,stats:stats,historyRecords:getLinkedHistoryRecords_(record),studentPortal:studentPortalSummary_(profile),token:token,fp:fingerprint,displayName:name,created:!old,updated:!!old,serverInstanceId:getServerInstanceId_(),featureVersion:FEATURE_VERSION,recordVariantsSupported:true};
  } finally { lock.releaseLock(); }
}

function saveBatch_(records) {
  ensureStudentPortalSchema_();
  if(!Array.isArray(records)||!records.length) return {ok:true,saved:[],savedCount:0,createdCount:0,updatedCount:0,failed:[],statsByExam:{},students:[]};
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  const touched={},saved=[],failed=[];let createdCount=0,updatedCount=0;
  try {
    const sh=getSheet_(SHEETS.REPORTS),headers=HEADERS.Reports;
    const data=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,headers.length).getValues():[];
    const examCache={},questionCache={},tokenIndex={},identityIndex={},namesByGroup={},studentStore=loadStudentStore_(),portalsByStudent={};
    // 학생 ID가 지정된 일괄 입력에서는 동명이인의 성적과 세부 점수를 덮어쓰지 않는다.
    const studentIndex=new Map();
    const studentExamKey=(id,examId,record)=>JSON.stringify([String(id),examId,r03RecordVariantInfo_(record).recordVariant]);
    data.forEach(function(row,i){
      const o=rowToObject_(headers,row),school=normalizeSchool_(o.School),group=reportVariantNameGroup_(o.ExamId,school,o);
      const studentId=o.StudentId||safeJson_(o.RecordJSON,{}).studentId;
      if(studentId)studentIndex.set(studentExamKey(studentId,o.ExamId,o),i);
      tokenIndex[String(o.Token)]=i;identityIndex[reportVariantIdentityKey_(o.ExamId,school,o.Name,o)]=i;
      if(!namesByGroup[group]) namesByGroup[group]=new Set();namesByGroup[group].add(String(o.Name));
    });
    records.forEach(function(raw,batchIndex){
      const input=raw||{};
      try {
        const examId=String(input.examId||"");
        if(!examCache[examId]) examCache[examId]=getRowBy_(SHEETS.EXAMS,"ExamId",examId);
        const exam=examCache[examId];if(!exam) throw new Error("등록되지 않은 시험입니다.");if(String(exam.Status)!=="ready") throw new Error("아직 준비 중인 시험입니다.");
        if(!questionCache[examId]) questionCache[examId]=getQuestionRows_(examId);
        let name=String(input.name||"").trim();if(!name) throw new Error("학생 이름이 필요합니다.");
        const school=normalizeSchool_(input.school);
        let rowIndex=-1,old=null;
        if(input.token){rowIndex=Object.prototype.hasOwnProperty.call(tokenIndex,String(input.token))?tokenIndex[String(input.token)]:-1;if(rowIndex<0)throw new Error("수정할 서버 토큰을 찾지 못했습니다.");old=rowToObject_(headers,data[rowIndex]);}
        else if(input.studentId&&String(input.importMode||"upsert")==="upsert"){
          const key=studentExamKey(input.studentId,examId,{examId:examId,resultInputs:input.resultInputs});
          if(studentIndex.has(key)){rowIndex=studentIndex.get(key);old=rowToObject_(headers,data[rowIndex]);}
        }
        else if(String(input.importMode||"upsert")==="upsert") {const key=reportVariantIdentityKey_(examId,school,name,{examId:examId,resultInputs:input.resultInputs});if(Object.prototype.hasOwnProperty.call(identityIndex,key)){rowIndex=identityIndex[key];old=rowToObject_(headers,data[rowIndex]);}}
        const group=reportVariantNameGroup_(examId,school,{examId:examId,resultInputs:input.resultInputs});if(!namesByGroup[group])namesByGroup[group]=new Set();
        if(!old&&String(input.importMode||"upsert")!=="upsert"){const base=name;let n=1;while(namesByGroup[group].has(name)){n++;name=base+n;}}
        const previousRecord=old?safeJson_(old.RecordJSON,{}):{},r03Write=assertR03WriteVariant_(input,old);
        const effectiveEncoding=String(input.inputEncoding||previousRecord.inputEncoding||(old?"legacy-binary":isComprehensiveChoiceExam_(exam)?"objective-choice-v1":""));
        const questions=r03Write?r03Write.questions:questionCache[examId];
        const calc=calculateScoringFromQuestions_(questions,input.resultInputs||[],input.partialModes||[],r03Write?r03Write.context.exam:exam,effectiveEncoding);
        const subScores=checkedSubScores_(input,previousRecord,questions,calc.scoring);
        const preferred=String(input.studentId||old&&old.StudentId||previousRecord.studentId||"");
        const profile=resolveStudentProfileInStore_(studentStore,{studentId:preferred,school:school,name:name,grade:String(input.grade||""),classNo:String(input.classNo||""),externalStudentId:String(input.externalStudentId||""),forceNewStudent:input.forceNewStudent===true},preferred);portalsByStudent[profile.StudentId]=studentPortalSummary_(profile);
        const now=new Date(),token=old?String(old.Token):newToken_(),seed=old?String(old.IdentitySeed):newToken_(),fingerprint=old?String(old.Fingerprint):makeFingerprint_(token,seed),courseId=String(exam.CourseId),identityDigest=makeIdentityDigest_(examId,courseId,school,name),studentKey=makeStudentKey_(courseId,school,name);
        const record={token:token,fingerprint:fingerprint,studentId:profile.StudentId,studentKey:studentKey,examId:examId,courseId:courseId,school:school,name:name,grade:String(input.grade||""),classNo:String(input.classNo||""),teacherMemo:String(input.teacherMemo||""),resultInputs:input.resultInputs||[],partialModes:input.partialModes||[],scoring:calc.scoring,score:calc.score,maxScore:calc.maxScore,percent:calc.percent,counts:calc.counts,inputEncoding:effectiveEncoding,createdAt:old?serializeCell_(old.CreatedAt):now.toISOString(),updatedAt:now.toISOString()};
        record.subScores=subScores;
        if(input.importSource)record.importSource=input.importSource;else if(previousRecord.importSource)record.importSource=previousRecord.importSource;
        const row=[token,fingerprint,seed,identityDigest,studentKey,examId,courseId,school,name,record.grade,record.classNo,JSON.stringify(record.resultInputs),JSON.stringify(record.partialModes),JSON.stringify(calc.scoring),JSON.stringify(record),old?old.CreatedAt:now,now,profile.StudentId];
        if(rowIndex>=0){data[rowIndex]=row;updatedCount++;}else{rowIndex=data.length;data.push(row);createdCount++;}
        studentIndex.set(studentExamKey(profile.StudentId,examId,record),rowIndex);
        tokenIndex[token]=rowIndex;identityIndex[reportVariantIdentityKey_(examId,school,name,record)]=rowIndex;namesByGroup[group].add(name);touched[examId]=true;
        const summary={token:token,fingerprint:fingerprint,studentId:profile.StudentId,portalToken:profile.PortalToken,portalFingerprint:profile.PortalFingerprint,examId:examId,courseId:courseId,school:school,name:name,score:calc.score,maxScore:calc.maxScore,updatedAt:record.updatedAt};
        summary.subScores=subScores;
        if(examId==="physics2-basic-r03")Object.assign(summary,r03RecordVariantInfo_(record));
        saved.push(summary);
      } catch(err) {
        failed.push({index:batchIndex+1,name:String(input.name||""),sourceRow:input.importSource&&input.importSource.sourceRow||"",error:String(err&&err.message||err)});
      }
    });
    if(saved.length){
      const needed=data.length+1;if(sh.getMaxRows()<needed)sh.insertRowsAfter(sh.getMaxRows(),needed-sh.getMaxRows());
      sh.getRange(2,1,data.length,headers.length).setValues(data);
      persistStudentStore_(studentStore);
    }
  } finally { lock.releaseLock(); }
  const statsByExam={};Object.keys(touched).forEach(function(examId){statsByExam[examId]=getExamStats_(examId);});
  const studentMap={};saved.forEach(function(r){if(!studentMap[r.studentId])studentMap[r.studentId]={studentId:r.studentId,portalToken:r.portalToken,portalFingerprint:r.portalFingerprint,school:r.school,name:r.name};});
  return {ok:true,saved:saved,savedCount:saved.length,createdCount:createdCount,updatedCount:updatedCount,failed:failed,statsByExam:statsByExam,students:Object.keys(studentMap).map(function(k){return studentMap[k];}),serverInstanceId:getServerInstanceId_(),featureVersion:FEATURE_VERSION,recordVariantsSupported:true};
}


function newToken_() {
  return Utilities.getUuid().replace(/-/g,"") + Utilities.getUuid().replace(/-/g,"").slice(0,8);
}

function secret_() {
  ensureAuthSecrets_();
  const p=PropertiesService.getScriptProperties();
  return p.getProperty("FINGERPRINT_SECRET") || p.getProperty("WRITE_KEY") || getSessionSecret_();
}

function makeFingerprint_(token,seed) {
  const sig=Utilities.computeHmacSha256Signature(String(token)+"|"+String(seed),secret_());
  return webSafeBase64_(sig);
}

function normalizeIdentity_(value) {
  return String(value||"").trim().toLowerCase().replace(/\s+/g,"").replace(/[()\[\]{}\-_.]/g,"");
}

/** 학교가 비어 있거나 구버전 표기인 경우 최신 표기인 '미기입'으로 통일한다. */
function normalizeSchool_(value) {
  const school=String(value||"").trim();
  return !school||school==="미입력"||school==="미기입" ? "미기입" : school;
}

function schoolIdentityVariants_(value) {
  const raw=String(value||"").trim(),canonical=normalizeSchool_(raw),values=[raw,canonical];
  if(canonical==="미기입") values.push("","미입력","미기입");
  return values.filter(function(v,i,a){return a.indexOf(v)===i;});
}

function reportIdentityKey_(examId,school,name) {
  return [String(examId||""),normalizeIdentity_(normalizeSchool_(school)),normalizeIdentity_(name)].join("|");
}

function makeStudentKeyRaw_(courseId,school,name) {
  return webSafeBase64_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,[courseId,normalizeIdentity_(school),normalizeIdentity_(name)].join("|"),Utilities.Charset.UTF_8));
}

function makeStudentKey_(courseId,school,name) {
  return makeStudentKeyRaw_(courseId,normalizeSchool_(school),name);
}

function makeIdentityDigest_(examId,courseId,school,name) {
  return webSafeBase64_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,[examId,courseId,school,name].join("|"),Utilities.Charset.UTF_8));
}

function webSafeBase64_(bytes) {
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/,"");
}

/** URL 복사·메신저 전달 과정에서 섞일 수 있는 공백·제로폭 문자를 제거한다. */

/**
 * 학생 한 명에게 하나의 영구 학부모 포털 링크를 부여한다.
 * 기존 Reports 행은 유지하고 마지막 StudentId 열로 Students 시트와 연결한다.
 */
function ensureStudentPortalSchema_() {
  const props=PropertiesService.getScriptProperties();
  if(String(props.getProperty("STUDENT_PORTAL_SCHEMA_VERSION")||"")===STUDENT_PORTAL_SCHEMA_VERSION)return;
  const ss=getSpreadsheet_();
  [SHEETS.STUDENTS,SHEETS.REPORTS].forEach(function(name){
    let sh=ss.getSheetByName(name);if(!sh)sh=ss.insertSheet(name);
    ensureSheetSchema_(sh,HEADERS[name]);
    sh.setFrozenRows(1);
    sh.getRange(1,1,1,HEADERS[name].length).setFontWeight("bold").setBackground("#0c2b50").setFontColor("#ffffff");
  });
  props.setProperty("STUDENT_PORTAL_SCHEMA_VERSION",STUDENT_PORTAL_SCHEMA_VERSION);
}

function makeStudentBaseIdentityKey_(school,name) {
  return [normalizeIdentity_(normalizeSchool_(school)),normalizeIdentity_(name)].join("|");
}

function makeStudentProfileIdentityKey_(school,name,grade,classNo,externalId) {
  const ext=normalizeIdentity_(externalId);
  if(ext)return "external|"+ext;
  return [makeStudentBaseIdentityKey_(school,name),normalizeIdentity_(grade),normalizeIdentity_(classNo)].join("|");
}

function makeStudentProfileDigest_(studentId,school,name,grade,classNo,externalId) {
  return webSafeBase64_(Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    [studentId,normalizeSchool_(school),String(name||"").trim(),String(grade||"").trim(),String(classNo||"").trim(),String(externalId||"").trim()].join("|"),
    Utilities.Charset.UTF_8
  ));
}

function makeStudentPortalFingerprint_(token,seed) {
  const sig=Utilities.computeHmacSha256Signature(String(token)+"|"+String(seed)+"|student-portal",secret_());
  return webSafeBase64_(sig);
}

function normalizeStudentProfile_(row) {
  const school=normalizeSchool_(row.School),name=String(row.Name||"").trim(),grade=String(row.Grade||"").trim(),classNo=String(row.ClassNo||"").trim(),externalId=String(row.ExternalId||"").trim();
  return {
    StudentId:String(row.StudentId||"").trim(),PortalToken:normalizeReportToken_(row.PortalToken),PortalFingerprint:String(row.PortalFingerprint||"").trim(),IdentitySeed:String(row.IdentitySeed||"").trim(),
    IdentityDigest:String(row.IdentityDigest||"").trim(),IdentityKey:String(row.IdentityKey||makeStudentProfileIdentityKey_(school,name,grade,classNo,externalId)),School:school,Name:name,Grade:grade,ClassNo:classNo,ExternalId:externalId,
    CreatedAt:row.CreatedAt||new Date(),UpdatedAt:row.UpdatedAt||new Date(),Active:String(row.Active).toLowerCase()!=="false"
  };
}

function studentProfileToRow_(p) {
  return [p.StudentId,p.PortalToken,p.PortalFingerprint,p.IdentitySeed,p.IdentityDigest,p.IdentityKey,p.School,p.Name,p.Grade,p.ClassNo,p.ExternalId,p.CreatedAt,p.UpdatedAt,p.Active!==false];
}

function rebuildStudentStoreIndexes_(store) {
  store.byId={};store.byToken={};store.byIdentity={};store.byBase={};store.byExternal={};
  store.rows.forEach(function(p){
    if(p.StudentId)store.byId[p.StudentId]=p;
    if(p.PortalToken)store.byToken[p.PortalToken]=p;
    // 병합으로 비활성화한 프로필은 이름/학교 자동 연결의 후보로 삼지 않는다.
    if(p.Active===false)return;
    if(p.IdentityKey)store.byIdentity[p.IdentityKey]=p;
    const base=makeStudentBaseIdentityKey_(p.School,p.Name);if(!store.byBase[base])store.byBase[base]=[];store.byBase[base].push(p);
    const ext=normalizeIdentity_(p.ExternalId);if(ext)store.byExternal[ext]=p;
  });
}

function loadStudentStore_() {
  ensureStudentPortalSchema_();
  const sh=getSheet_(SHEETS.STUDENTS),headers=HEADERS.Students,values=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,headers.length).getValues():[];
  const store={sh:sh,rows:values.map(function(row){return normalizeStudentProfile_(rowToObject_(headers,row));}),dirty:false};
  rebuildStudentStoreIndexes_(store);return store;
}

function persistStudentStore_(store) {
  if(!store||!store.dirty)return;
  const sh=store.sh,headers=HEADERS.Students,rows=store.rows.map(studentProfileToRow_),last=Math.max(0,sh.getLastRow()-1);
  if(rows.length){if(sh.getMaxRows()<rows.length+1)sh.insertRowsAfter(sh.getMaxRows(),rows.length+1-sh.getMaxRows());sh.getRange(2,1,rows.length,headers.length).setValues(rows);}
  if(last>rows.length)sh.getRange(rows.length+2,1,last-rows.length,headers.length).clearContent();
  store.dirty=false;rebuildStudentStoreIndexes_(store);
}

function createStudentProfileInStore_(store,input) {
  const now=new Date(),school=normalizeSchool_(input.school),name=String(input.name||"").trim();if(!name)throw new Error("학생 이름이 필요합니다.");
  const grade=String(input.grade||"").trim(),classNo=String(input.classNo||"").trim(),externalId=String(input.externalStudentId||input.externalId||"").trim();
  const studentId="stu_"+newToken_(),portalToken="sp_"+newToken_(),seed=newToken_();
  const profile={StudentId:studentId,PortalToken:portalToken,PortalFingerprint:makeStudentPortalFingerprint_(portalToken,seed),IdentitySeed:seed,IdentityDigest:"",IdentityKey:makeStudentProfileIdentityKey_(school,name,grade,classNo,externalId),School:school,Name:name,Grade:grade,ClassNo:classNo,ExternalId:externalId,CreatedAt:now,UpdatedAt:now,Active:true};
  profile.IdentityDigest=makeStudentProfileDigest_(studentId,school,name,grade,classNo,externalId);
  store.rows.push(profile);store.dirty=true;rebuildStudentStoreIndexes_(store);return profile;
}

function updateStudentProfileInStore_(store,profile,input) {
  const school=normalizeSchool_(input.school!==undefined?input.school:profile.School),name=String(input.name!==undefined?input.name:profile.Name||"").trim()||profile.Name,grade=String(input.grade!==undefined?input.grade:profile.Grade||"").trim(),classNo=String(input.classNo!==undefined?input.classNo:profile.ClassNo||"").trim(),externalId=String(input.externalStudentId||input.externalId||profile.ExternalId||"").trim();
  if(profile.Active===false)throwApiError_("STUDENT_PROFILE_INACTIVE","이 학생은 병합·비활성화된 프로필입니다. 유지된 학생을 선택해 주세요.");
  const changed=profile.School!==school||profile.Name!==name||profile.Grade!==grade||profile.ClassNo!==classNo||profile.ExternalId!==externalId;
  if(changed){profile.School=school;profile.Name=name;profile.Grade=grade;profile.ClassNo=classNo;profile.ExternalId=externalId;profile.IdentityKey=makeStudentProfileIdentityKey_(school,name,grade,classNo,externalId);profile.IdentityDigest=makeStudentProfileDigest_(profile.StudentId,school,name,grade,classNo,externalId);profile.UpdatedAt=new Date();profile.Active=true;store.dirty=true;rebuildStudentStoreIndexes_(store);}
  return profile;
}

function resolveStudentProfileInStore_(store,input,preferredStudentId) {
  const school=normalizeSchool_(input.school),name=String(input.name||"").trim(),grade=String(input.grade||"").trim(),classNo=String(input.classNo||"").trim(),externalId=String(input.externalStudentId||input.externalId||"").trim();
  if(!name)throw new Error("학생 이름이 필요합니다.");
  const preferred=String(preferredStudentId||input.studentId||"").trim();
  if(preferred&&store.byId[preferred]){if(!studentMergeActive_(store.byId[preferred]))throwApiError_("STUDENT_PROFILE_INACTIVE","병합·비활성화된 학생은 다시 저장할 수 없습니다. 유지된 학생을 선택하세요.");return updateStudentProfileInStore_(store,store.byId[preferred],{school:school,name:name,grade:grade,classNo:classNo,externalStudentId:externalId});}
  if(input.forceNewStudent===true)return createStudentProfileInStore_(store,{school:school,name:name,grade:grade,classNo:classNo,externalStudentId:externalId});
  const ext=normalizeIdentity_(externalId);if(ext&&store.byExternal[ext])return updateStudentProfileInStore_(store,store.byExternal[ext],{school:school,name:name,grade:grade,classNo:classNo,externalStudentId:externalId});
  const exactKey=makeStudentProfileIdentityKey_(school,name,grade,classNo,externalId);if(store.byIdentity[exactKey])return updateStudentProfileInStore_(store,store.byIdentity[exactKey],{school:school,name:name,grade:grade,classNo:classNo,externalStudentId:externalId});
  const base=makeStudentBaseIdentityKey_(school,name),candidates=(store.byBase[base]||[]).filter(function(p){return p.Active!==false;});
  if(candidates.length===1){
    const c=candidates[0],incomingClass=normalizeIdentity_(classNo),savedClass=normalizeIdentity_(c.ClassNo);
    if(incomingClass&&savedClass&&incomingClass!==savedClass)return createStudentProfileInStore_(store,{school:school,name:name,grade:grade,classNo:classNo,externalStudentId:externalId});
    return updateStudentProfileInStore_(store,c,{school:school,name:name,grade:grade||c.Grade,classNo:classNo||c.ClassNo,externalStudentId:externalId||c.ExternalId});
  }
  if(candidates.length>1){
    const incomingClass=normalizeIdentity_(classNo),classMatches=incomingClass?candidates.filter(function(p){return normalizeIdentity_(p.ClassNo)===incomingClass;}):[];
    if(classMatches.length===1)return updateStudentProfileInStore_(store,classMatches[0],{school:school,name:name,grade:grade,classNo:classNo,externalStudentId:externalId});
    throwApiError_("STUDENT_PROFILE_AMBIGUOUS","같은 학교와 이름의 학생 통합 페이지가 여러 개입니다. 교사용 화면에서 기존 학생을 선택하거나 반·번호를 구분해 주세요.",{school:school,name:name,candidateCount:candidates.length});
  }
  return createStudentProfileInStore_(store,{school:school,name:name,grade:grade,classNo:classNo,externalStudentId:externalId});
}

function studentPortalSummary_(profile) {
  return {studentId:profile.StudentId,portalToken:profile.PortalToken,portalFingerprint:profile.PortalFingerprint,school:profile.School,name:profile.Name,grade:profile.Grade,classNo:profile.ClassNo,externalId:profile.ExternalId,createdAt:serializeCell_(profile.CreatedAt),updatedAt:serializeCell_(profile.UpdatedAt)};
}

function hydrateReportObject_(row) {
  const record=safeJson_(row.RecordJSON,{}),school=normalizeSchool_(row.School),scoring=safeJson_(row.ScoringJSON,[]);
  const hydrated=Object.assign(record,{token:String(row.Token),fingerprint:String(row.Fingerprint),studentId:String(row.StudentId||record.studentId||""),studentKey:makeStudentKey_(String(row.CourseId),school,String(row.Name)),examId:String(row.ExamId),courseId:String(row.CourseId),school:school,name:String(row.Name),grade:String(row.Grade||""),classNo:String(row.ClassNo||""),resultInputs:safeJson_(row.ResultInputsJSON,[]),partialModes:safeJson_(row.PartialModesJSON,[]),scoring:scoring,createdAt:serializeCell_(row.CreatedAt),updatedAt:serializeCell_(row.UpdatedAt)});
  if(hydrated.score===undefined)hydrated.score=scoring.reduce(function(a,x){return a+Number(x.score||0);},0);
  return annotateR03Record_(hydrated);
}

function reportBelongsToStudent_(report,profile,studentStore) {
  const linkedId=String(report.studentId||"").trim();
  if(linkedId)return linkedId===String(profile.StudentId);
  const base=makeStudentBaseIdentityKey_(report.school,report.name);
  if(base!==makeStudentBaseIdentityKey_(profile.School,profile.Name))return false;
  // 아직 StudentId가 없는 구버전 행은 같은 학교·이름의 활성 프로필이 정확히 하나일 때만
  // 임시로 연결한다. 동명이인 후보가 둘 이상이면 다른 학생 결과가 섞이지 않도록 제외한다.
  const store=studentStore||loadStudentStore_(),candidates=(store.byBase[base]||[]).filter(function(p){return p.Active!==false;});
  if(candidates.length!==1||String(candidates[0].StudentId)!==String(profile.StudentId))return false;
  const reportGrade=normalizeIdentity_(report.grade),profileGrade=normalizeIdentity_(profile.Grade);
  const reportClass=normalizeIdentity_(report.classNo),profileClass=normalizeIdentity_(profile.ClassNo);
  if(reportGrade&&profileGrade&&reportGrade!==profileGrade)return false;
  if(reportClass&&profileClass&&reportClass!==profileClass)return false;
  return true;
}

function listStudentReportRecords_(profile) {
  const store=loadStudentStore_();
  return listRows_(SHEETS.REPORTS).map(hydrateReportObject_).filter(function(r){return reportBelongsToStudent_(r,profile,store);}).sort(function(a,b){return String(b.updatedAt||b.createdAt).localeCompare(String(a.updatedAt||a.createdAt));});
}

function findStudentProfileByPortal_(token,fp) {
  ensureStudentPortalSchema_();token=normalizeReportToken_(token);fp=String(fp||"").trim();if(!token||!fp)throwApiError_("PORTAL_LINK_INCOMPLETE","학생 통합 링크에 토큰 또는 지문이 없습니다.");
  const store=loadStudentStore_(),profile=store.byToken[token];if(!profile)throwApiError_("STUDENT_PORTAL_NOT_FOUND","학생 통합 페이지 토큰을 찾을 수 없습니다. 교사에게 최신 학생 통합 링크를 요청해 주세요.",{serverInstanceId:getServerInstanceId_()});
  if(!profile.Active)throwApiError_("STUDENT_PORTAL_DISABLED","이 학생 통합 페이지는 다른 학생 프로필로 병합되어 비활성화되었습니다. 담당 교사에게 유지된 학생의 새 링크를 요청해 주세요.");
  if(!constantTimeEqual_(profile.PortalFingerprint,fp))throwApiError_("PORTAL_FINGERPRINT_MISMATCH","학생 통합 링크의 지문이 일치하지 않습니다. 교사에게 링크를 다시 요청해 주세요.");
  const recomputed=makeStudentPortalFingerprint_(profile.PortalToken,profile.IdentitySeed);if(!constantTimeEqual_(recomputed,profile.PortalFingerprint))throwApiError_("PORTAL_FINGERPRINT_INTEGRITY","학생 통합 링크 무결성 검증에 실패했습니다.");
  const digest=makeStudentProfileDigest_(profile.StudentId,profile.School,profile.Name,profile.Grade,profile.ClassNo,profile.ExternalId);if(!constantTimeEqual_(digest,profile.IdentityDigest))throwApiError_("PORTAL_IDENTITY_INTEGRITY","학생 통합 정보 무결성 검증에 실패했습니다.");
  return profile;
}

function buildStudentPortalData_(profile) {
  const reports=listStudentReportRecords_(profile),examRows=listRows_(SHEETS.EXAMS),examMap={};examRows.forEach(function(e){examMap[String(e.ExamId)]=e;});
  // 누적 요약에는 단원·배점·문항 번호만 필요하므로 Questions 시트를 한 번만 읽어 시험별로 묶는다.
  // 시험마다 문항 시트를 반복 조회하면 Apps Script 실행 시간이 급격히 늘어나므로 피한다.
  const questionCache={};listRows_(SHEETS.QUESTIONS).forEach(function(q){const id=String(q.ExamId||"");if(!questionCache[id])questionCache[id]=[];questionCache[id].push(q);});
  Object.keys(questionCache).forEach(function(id){questionCache[id].sort(function(a,b){return Number(a.QuestionNo)-Number(b.QuestionNo);});});
  const unitMap={},courseMap={},weakItems=[];let totalScore=0,totalMax=0,percentSum=0,full=0,partial=0,wrong=0,ungraded=0;
  const summaries=reports.map(function(r){
    const variantContext=r.examId==="physics2-basic-r03"?recordExamContext_(r,examMap):null;
    const exam=variantContext?variantContext.exam:examMap[r.examId]||{};
    const questions=variantContext&&variantContext.recordVariantConflict?(r.scoring||[]).map(function(s,i){return {QuestionNo:Number(s.questionNo||i+1),MaxPoints:Number(s.maxPoints||0),Unit:String(s.unit||"미분류"),Topic:String(s.topic||"")};}):questionCache[variantContext?variantContext.questionSourceExamId:r.examId]||[];
    const includeInCumulative=!(variantContext&&variantContext.recordVariantConflict);
    const counts=r.counts||{full:0,partial:0,wrong:0,ungraded:0};if(includeInCumulative){full+=Number(counts.full||0);partial+=Number(counts.partial||0);wrong+=Number(counts.wrong||0);ungraded+=Number(counts.ungraded||0);totalScore+=Number(r.score||0);totalMax+=Number(r.maxScore||exam.MaxScore||0);percentSum+=Number(r.percent||0);}
    const unitSnapshot={};questions.forEach(function(q,i){const s=r.scoring[i]||{},unit=String(q.Unit||"미분류"),key=[r.courseId,unit].join("|");if(includeInCumulative){if(!unitMap[key])unitMap[key]={courseId:r.courseId,unit:unit,score:0,maxPoints:0,questionCount:0,wrongCount:0,partialCount:0};const u=unitMap[key];u.score+=Number(s.score||0);u.maxPoints+=Number(q.MaxPoints||0);u.questionCount++;if(s.status==="wrong")u.wrongCount++;if(s.status==="partial")u.partialCount++;}if(!unitSnapshot[unit])unitSnapshot[unit]={unit:unit,score:0,maxPoints:0};unitSnapshot[unit].score+=Number(s.score||0);unitSnapshot[unit].maxPoints+=Number(q.MaxPoints||0);if(includeInCumulative&&(s.status==="wrong"||s.status==="partial"))weakItems.push({reportToken:r.token,examId:r.examId,courseId:r.courseId,questionNo:Number(q.QuestionNo),unit:unit,topic:String(q.Topic||""),status:String(s.status),score:s.score,maxPoints:Number(q.MaxPoints||0)});});
    if(includeInCumulative){const ckey=r.courseId;if(!courseMap[ckey])courseMap[ckey]={courseId:ckey,score:0,maxPoints:0,count:0};courseMap[ckey].score+=Number(r.score||0);courseMap[ckey].maxPoints+=Number(r.maxScore||exam.MaxScore||0);courseMap[ckey].count++;}
    const summary={reportToken:r.token,examId:r.examId,courseId:r.courseId,title:String(exam.Title||r.examId),shortTitle:String(exam.ShortTitle||exam.Title||r.examId),assessmentType:String(exam.AssessmentType||"weekly"),section:String(exam.Section||""),round:Number(exam.Round||0),examDate:serializeCell_(exam.ExamDate),score:Number(r.score||0),maxScore:Number(r.maxScore||exam.MaxScore||0),percent:Number(r.percent||0),counts:counts,unitSnapshot:Object.keys(unitSnapshot).map(function(k){const u=unitSnapshot[k];return {unit:u.unit,score:u.score,maxPoints:u.maxPoints,percent:u.maxPoints?u.score/u.maxPoints*100:0};}),createdAt:r.createdAt,updatedAt:r.updatedAt};
    if(variantContext)Object.assign(summary,{recordVariant:variantContext.recordVariant,resolvedExamId:r.resolvedExamId,recordVariantConflict:variantContext.recordVariantConflict});
    return summary;
  });
  const units=Object.keys(unitMap).map(function(k){const u=unitMap[k];return Object.assign(u,{percent:u.maxPoints?u.score/u.maxPoints*100:0});}).sort(function(a,b){return b.percent-a.percent;});
  const courses=Object.keys(courseMap).map(function(k){const c=courseMap[k];return Object.assign(c,{percent:c.maxPoints?c.score/c.maxPoints*100:0});}).sort(function(a,b){return b.percent-a.percent;});
  const eligibleSummaries=summaries.filter(function(r){return !r.recordVariantConflict;});
  const chronological=eligibleSummaries.slice().sort(function(a,b){return String(a.updatedAt||a.createdAt).localeCompare(String(b.updatedAt||b.createdAt));});
  return {student:studentPortalSummary_(profile),reports:summaries,cumulative:{testCount:eligibleSummaries.length,weeklyCount:eligibleSummaries.filter(function(x){return x.assessmentType!=="comprehensive";}).length,comprehensiveCount:eligibleSummaries.filter(function(x){return x.assessmentType==="comprehensive";}).length,averagePercent:eligibleSummaries.length?percentSum/eligibleSummaries.length:0,latestPercent:chronological.length?chronological[chronological.length-1].percent:0,counts:{full:full,partial:partial,wrong:wrong,ungraded:ungraded},units:units,courses:courses,trend:chronological.map(function(x){return {reportToken:x.reportToken,examId:x.examId,label:x.shortTitle,percent:x.percent,assessmentType:x.assessmentType,updatedAt:x.updatedAt};}),strongUnits:units.slice(0,3),weakUnits:units.slice().sort(function(a,b){return a.percent-b.percent;}).slice(0,3),weakItems:weakItems.sort(function(a,b){const sa=a.status==="wrong"?0:1,sb=b.status==="wrong"?0:1;return sa-sb;})},serverInstanceId:getServerInstanceId_(),featureVersion:FEATURE_VERSION,recordVariantsSupported:true,integrity:{portalTokenMatch:true,portalFingerprintMatch:true,identityMatch:true}};
}

function getStudentPortal_(token,fp) {
  const profile=findStudentProfileByPortal_(token,fp);return Object.assign({ok:true},buildStudentPortalData_(profile));
}

function getStudentExamDetail_(token,fp,reportToken) {
  const profile=findStudentProfileByPortal_(token,fp),found=findReportRowByToken_(reportToken);if(!found)throwApiError_("REPORT_NOT_FOUND","선택한 시험 성적 기록을 찾을 수 없습니다.");
  const report=hydrateReportObject_(found.row),store=loadStudentStore_();if(!reportBelongsToStudent_(report,profile,store))throwApiError_("PORTAL_REPORT_MISMATCH","선택한 시험 결과가 이 학생 통합 페이지에 속하지 않습니다.");
  const detail=getReport_(report.token,String(found.row.Fingerprint||report.fingerprint||""));detail.student=studentPortalSummary_(profile);detail.featureVersion=FEATURE_VERSION;return detail;
}


// 학습 기록은 Reports와 따로 관리한다. 새 시트는 첫 저장 때만 만든다.
function learningSheet_(name,create) {
  let sheet=getSpreadsheet_().getSheetByName(name);
  if(!sheet)return create?getSheet_(name):null;
  const headers=HEADERS[name];
  const found=sheet.getRange(1,1,1,headers.length).getValues()[0];
  if(headers.some((h,i)=>found[i]!==h))throwApiError_("LEARNING_SCHEMA_INVALID",name+" 시트의 열 제목을 확인하세요.");
  return sheet;
}

function learningAttempts_(tokens) {
  const sheet=learningSheet_(SHEETS.PRACTICE,false);
  if(!sheet||sheet.getLastRow()<2||!tokens.size)return [];
  return sheet.getRange(2,1,sheet.getLastRow()-1,HEADERS.PracticeAttempts.length).getValues()
    .filter(row=>tokens.has(String(row[0])))
    .map(row=>({reportToken:String(row[0]),attemptId:safeJson_(row[1],""),questionNo:Number(row[2]),kind:String(row[3]),
      choice:Number(row[4]),correct:row[5]===true,at:serializeCell_(row[6])}));
}

function learningMonths_(studentId,teacher) {
  const sheet=learningSheet_(SHEETS.MONTHS,false);
  if(!sheet||sheet.getLastRow()<2)return [];
  return sheet.getRange(2,1,sheet.getLastRow()-1,HEADERS.MonthlyComments.length).getValues()
    .filter(row=>String(row[1])===studentId&&(teacher||row[5]===true))
    .map(row=>({month:safeJson_(row[2],""),courseId:String(row[3]),comment:safeJson_(row[4],""),published:row[5]===true,updatedAt:serializeCell_(row[6])}));
}

function learningStudent_(store,id) {
  const student=store.rows.find(p=>p.Active&&p.StudentId===id&&id);
  if(!student)throwApiError_("STUDENT_NOT_FOUND","활성 학생 프로필을 찾을 수 없습니다.");
  return student;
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

function learningOverrides_(reports) {
  const exams=new Set(reports.filter(r=>!r.recordVariantConflict).map(r=>r.resolvedExamId||r.examId));
  return listRows_(SHEETS.QUESTION_OVERRIDES).filter(r=>exams.has(String(r.ExamId))).map(r=>{
    const row=learningOverride_(r);
    for(const key of ["OriginalRetryJSON","SimilarProblemJSON"]){
      const config=normalizeChoiceConfigSafe_(safeJson_(row[key],null));
      row[key]=config?JSON.stringify(config):"";
    }
    return row;
  });
}

// 원본의 학생 ID와 JSON이 충돌하거나 토큰이 중복된 행은 다른 학생의 학습 기록과 연결하지 않는다.
function learningIdentityMatches_(row) {
  const saved=safeJson_(row.RecordJSON,{});
  return !!row.Token&&!!saved&&(!saved.token||String(saved.token)===String(row.Token))&&
    (!row.StudentId||!saved.studentId||String(row.StudentId)===String(saved.studentId))&&
    (!row.Fingerprint||!saved.fingerprint||String(row.Fingerprint)===String(saved.fingerprint));
}

function learningReportRows_(allowed) {
  const rows=listRows_(SHEETS.REPORTS),count=new Map();
  for(const row of rows)count.set(String(row.Token),(count.get(String(row.Token))||0)+1);
  return rows.filter(row=>(!allowed||!row.StudentId||allowed.has(String(row.StudentId)))&&
    count.get(String(row.Token))===1&&learningIdentityMatches_(row));
}

function practiceReportRow_(token) {
  const sh=getSheet_(SHEETS.REPORTS),last=sh.getLastRow();
  if(last<2)return null;
  const headers=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0],column=headers.indexOf("Token");
  if(column<0)return findReportRowByToken_(token);
  const keys=sh.getRange(2,column+1,last-1,1).getValues().map(r=>String(r[0]));
  const index=keys.indexOf(token);
  if(index<0||index!==keys.lastIndexOf(token))return null;
  return {rowNumber:index+2,row:rowToObject_(headers,sh.getRange(index+2,1,1,headers.length).getValues()[0])};
}

function getClassLearning_(classId) {
  const active=row=>String(row.Active).toLowerCase()!=="false";
  if(!classId||!listRows_(SHEETS.CLASSES).some(c=>String(c.ClassId)===classId&&active(c)))
    throwApiError_("CLASS_NOT_FOUND","활성 반을 선택하세요.");
  const store=loadStudentStore_();
  const ids=new Set(listRows_(SHEETS.CLASS_MEMBERS).filter(m=>String(m.ClassId)===classId&&active(m)).map(m=>String(m.StudentId)));
  const profiles=store.rows.filter(p=>p.Active&&ids.has(p.StudentId));
  const allowed=new Set(profiles.map(p=>p.StudentId)),reports=[];
  for(const raw of learningReportRows_(allowed)){
    const record=hydrateReportObject_(raw);
    if(!record.studentId){
      const p=profiles.find(p=>reportBelongsToStudent_(record,p,store));
      if(p)record.studentId=p.StudentId;
    }
    if(allowed.has(record.studentId))reports.push(record);
  }
  const attempts=learningAttempts_(new Set(reports.map(r=>r.token)));
  const students=classLearningRows_(profiles.map(p=>({studentId:p.StudentId,school:p.School,name:p.Name})),reports,attempts);
  return {ok:true,students:students,overrides:learningOverrides_(reports),recordVariantsSupported:true,serverInstanceId:getServerInstanceId_()};
}

function getLearningData_(body) {
  const teacher=body.token===undefined&&body.fp===undefined;
  if(teacher)assertTeacherAuth_(body);
  const portal=teacher?null:findStudentProfileByPortal_(body.token,body.fp);
  const store=loadStudentStore_(),profile=portal||learningStudent_(store,body.studentId),id=profile.StudentId;
  const all=learningReportRows_().map(hydrateReportObject_);
  const reports=learningReports_(all.filter(r=>reportBelongsToStudent_(r,profile,store)),teacher);
  const tokens=new Set(reports.map(r=>r.token));
  const overrides=learningOverrides_(reports);
  const active=row=>String(row.Active).toLowerCase()!=="false";
  const activeIds=new Set(store.rows.filter(p=>p.Active).map(p=>p.StudentId));
  const classIds=new Set(listRows_(SHEETS.CLASSES).filter(active).map(c=>String(c.ClassId)));
  const members=listRows_(SHEETS.CLASS_MEMBERS).filter(active).map(m=>({classId:String(m.ClassId),studentId:String(m.StudentId)}));
  return {ok:true,reports:reports,attempts:learningAttempts_(tokens),months:learningMonths_(id,teacher),overrides:overrides,
    classStats:learningClassStats_(id,reports,all,activeIds,classIds,members),recordVariantsSupported:true,serverInstanceId:getServerInstanceId_()};
}

function saveMonth_(body) {
  const id=learningStudent_(loadStudentStore_(),body.studentId).StudentId;
  const month=checkedMonth_(body,course=>!!getRowBy_(SHEETS.COURSES,"CourseId",course));
  const sheet=learningSheet_(SHEETS.MONTHS,true);
  if(sheet.getMaxRows()<=sheet.getLastRow())sheet.insertRowsAfter(sheet.getMaxRows(),100);
  // JSON 문자열로 저장해 월의 자동 날짜 변환과 코멘트의 수식 실행을 방지한다.
  upsertObject_(SHEETS.MONTHS,"MonthKey",{MonthKey:JSON.stringify([id,month.month,month.courseId]),StudentId:id,MonthJSON:JSON.stringify(month.month),
    CourseId:month.courseId,CommentJSON:JSON.stringify(month.comment),Published:month.published,UpdatedAt:month.updatedAt});
  if(SpreadsheetApp.flush)SpreadsheetApp.flush();
  return {ok:true,month:month};
}

function savePractice_(body) {
  const direct=body.token===body.reportToken;
  const profile=direct?null:findStudentProfileByPortal_(body.token,body.fp);
  const found=practiceReportRow_(body.reportToken);
  if(!found||String(found.row.Token)!==body.reportToken||!learningIdentityMatches_(found.row))throwApiError_("PORTAL_REPORT_MISMATCH","이 링크로 해당 성적표에 제출할 수 없습니다.");
  const report=hydrateReportObject_(found.row);
  if(!direct&&!reportBelongsToStudent_(report,profile))throwApiError_("PORTAL_REPORT_MISMATCH","이 링크로 해당 성적표에 제출할 수 없습니다.");
  verifyReportRow_(found,direct?body.fp:report.fingerprint);
  const prior=existingPractice_(body,learningAttempts_(new Set([report.token])));
  if(prior)return {ok:true,attempt:prior};
  const context=recordExamContext_(report);
  const attempt=newPractice_(body,report,getQuestionRows_(context.questionSourceExamId));
  const sheet=learningSheet_(SHEETS.PRACTICE,true),next=sheet.getLastRow()+1;
  if(next>sheet.getMaxRows())sheet.insertRowsAfter(sheet.getMaxRows(),500);
  sheet.getRange(next,1,1,HEADERS.PracticeAttempts.length).setValues([[attempt.reportToken,JSON.stringify(attempt.attemptId),
    attempt.questionNo,attempt.kind,attempt.choice,attempt.correct,attempt.at]]);
  if(SpreadsheetApp.flush)SpreadsheetApp.flush();
  return {ok:true,attempt:attempt};
}

/** 교사용 반별 학생 명단. 학생/성적 데이터와 분리해 여러 반에 같은 학생을 배정할 수 있다. */
function ensureClassRosterSchema_() {
  const props=PropertiesService.getScriptProperties();
  [SHEETS.CLASSES,SHEETS.CLASS_MEMBERS].forEach(function(name){
    const sh=getSheet_(name);ensureSheetSchema_(sh,HEADERS[name]);sh.setFrozenRows(1);
    sh.getRange(1,1,1,HEADERS[name].length).setFontWeight("bold").setBackground("#0c2b50").setFontColor("#ffffff");
  });
  props.setProperty("CLASS_ROSTER_SCHEMA_VERSION",CLASS_ROSTER_SCHEMA_VERSION);
}

function classRowToSummary_(row){
  return {classId:String(row.ClassId||""),className:String(row.ClassName||""),sortOrder:Number(row.SortOrder||0),createdAt:serializeCell_(row.CreatedAt),updatedAt:serializeCell_(row.UpdatedAt),active:String(row.Active).toLowerCase()!=="false"};
}

function listClasses_() {
  ensureClassRosterSchema_();
  const classes=listRows_(SHEETS.CLASSES).map(classRowToSummary_).filter(function(c){return c.active;}).sort(function(a,b){return (a.sortOrder-b.sortOrder)||a.className.localeCompare(b.className,"ko");});
  const memberships=listRows_(SHEETS.CLASS_MEMBERS).filter(function(m){return String(m.Active).toLowerCase()!=="false";});
  const students=listStudents_({}),studentMap={};students.forEach(function(s){studentMap[String(s.studentId)]=s;});
  const memberStudentIds=new Set();
  classes.forEach(function(c){
    const members=memberships.filter(function(m){return String(m.ClassId)===c.classId;}).sort(function(a,b){return Number(a.SortOrder||0)-Number(b.SortOrder||0);});
    c.students=members.map(function(m){const st=studentMap[String(m.StudentId)];if(st)memberStudentIds.add(String(st.studentId));return st;}).filter(Boolean);
    c.memberCount=c.students.length;
  });
  const unassigned=students.filter(function(s){return !memberStudentIds.has(String(s.studentId));});
  return {ok:true,classes:classes,unassignedStudents:unassigned,serverInstanceId:getServerInstanceId_(),featureVersion:FEATURE_VERSION};
}

function saveClass_(input) {
  ensureClassRosterSchema_();
  const name=String(input.className||input.name||"").trim();if(!name)throwApiError_("CLASS_NAME_REQUIRED","반 이름을 입력하세요.");
  const sh=getSheet_(SHEETS.CLASSES),headers=HEADERS.Classes,now=new Date();let classId=String(input.classId||"").trim(),rowNo=0,createdAt=now;
  if(sh.getLastRow()>=2){const rows=sh.getRange(2,1,sh.getLastRow()-1,headers.length).getValues();for(let i=0;i<rows.length;i++){const o=rowToObject_(headers,rows[i]);if(classId&&String(o.ClassId)===classId){rowNo=i+2;createdAt=o.CreatedAt||now;break;}if(!classId&&String(o.Active).toLowerCase()!=="false"&&normalizeIdentity_(o.ClassName)===normalizeIdentity_(name))throwApiError_("CLASS_NAME_DUPLICATE","같은 이름의 반이 이미 있습니다.");}}
  if(!classId)classId="cls_"+newToken_();
  const obj={ClassId:classId,ClassName:name,SortOrder:Number.isFinite(Number(input.sortOrder))?Number(input.sortOrder):999,CreatedAt:createdAt,UpdatedAt:now,Active:true};
  const row=headers.map(function(h){return obj[h]===undefined?"":obj[h];});if(rowNo)sh.getRange(rowNo,1,1,headers.length).setValues([row]);else sh.getRange(sh.getLastRow()+1,1,1,headers.length).setValues([row]);
  return {ok:true,classInfo:classRowToSummary_(obj),classes:listClasses_().classes};
}

function deleteClass_(classId) {
  ensureClassRosterSchema_();classId=String(classId||"").trim();if(!classId)throwApiError_("CLASS_ID_REQUIRED","삭제할 반을 선택하세요.");
  const sh=getSheet_(SHEETS.CLASSES),headers=HEADERS.Classes;let deleted=0;if(sh.getLastRow()>=2){const rows=sh.getRange(2,1,sh.getLastRow()-1,headers.length).getValues();for(let i=0;i<rows.length;i++){if(String(rows[i][0])===classId){rows[i][headers.indexOf("Active")]=false;rows[i][headers.indexOf("UpdatedAt")]=new Date();deleted=1;break;}}if(deleted)sh.getRange(2,1,rows.length,headers.length).setValues(rows);}
  const mh=getSheet_(SHEETS.CLASS_MEMBERS),mhdr=HEADERS.ClassMembers;let unassigned=0;if(mh.getLastRow()>=2){const rows=mh.getRange(2,1,mh.getLastRow()-1,mhdr.length).getValues();rows.forEach(function(row){if(String(row[0])===classId&&String(row[mhdr.indexOf("Active")]).toLowerCase()!=="false"){row[mhdr.indexOf("Active")]=false;unassigned++;}});mh.getRange(2,1,rows.length,mhdr.length).setValues(rows);}
  return {ok:true,deleted:deleted,unassignedMembers:unassigned};
}

function saveStudentProfile_(input) {
  ensureStudentPortalSchema_();const lock=LockService.getScriptLock();lock.waitLock(20000);
  try{const store=loadStudentStore_(),preferred=String(input.studentId||"").trim();let profile;if(preferred){profile=store.byId[preferred];if(!profile)throwApiError_("STUDENT_NOT_FOUND","수정할 학생을 찾을 수 없습니다.");if(!studentMergeActive_(profile))throwApiError_("STUDENT_PROFILE_INACTIVE","병합된 학생의 프로필은 수정할 수 없습니다.");profile=updateStudentProfileInStore_(store,profile,{school:input.school,name:input.name,grade:input.grade,classNo:input.classNo,externalStudentId:input.externalStudentId||input.externalId});}else{profile=resolveStudentProfileInStore_(store,{school:input.school,name:input.name,grade:input.grade,classNo:input.classNo,externalStudentId:input.externalStudentId||input.externalId,forceNewStudent:input.forceNewStudent===true},"");}persistStudentStore_(store);if(input.classId)addStudentToClass_(String(input.classId),profile.StudentId);return {ok:true,student:studentPortalSummary_(profile),featureVersion:FEATURE_VERSION};}finally{lock.releaseLock();}
}

function findClassMembershipRow_(classId,studentId) {
  const sh=getSheet_(SHEETS.CLASS_MEMBERS),headers=HEADERS.ClassMembers;if(sh.getLastRow()<2)return {sh:sh,headers:headers,rowNumber:0};const rows=sh.getRange(2,1,sh.getLastRow()-1,headers.length).getValues();for(let i=0;i<rows.length;i++){if(String(rows[i][0])===String(classId)&&String(rows[i][1])===String(studentId))return {sh:sh,headers:headers,rowNumber:i+2,row:rows[i]};}return {sh:sh,headers:headers,rowNumber:0};
}

function addStudentToClass_(classId,studentId) {
  ensureClassRosterSchema_();classId=String(classId||"").trim();studentId=String(studentId||"").trim();if(!classId||!studentId)throwApiError_("CLASS_MEMBER_REQUIRED","반과 학생을 선택하세요.");
  const cls=listRows_(SHEETS.CLASSES).find(function(c){return String(c.ClassId)===classId&&String(c.Active).toLowerCase()!=="false";});if(!cls)throwApiError_("CLASS_NOT_FOUND","반을 찾을 수 없습니다.");const store=loadStudentStore_();if(!store.byId[studentId])throwApiError_("STUDENT_NOT_FOUND","학생 통합 프로필을 찾을 수 없습니다.");if(!studentMergeActive_(store.byId[studentId]))throwApiError_("STUDENT_PROFILE_INACTIVE","병합·비활성화된 학생은 반에 배정할 수 없습니다.");
  const found=findClassMembershipRow_(classId,studentId),now=new Date(),row=[classId,studentId,found.row?found.row[2]||now:now,found.row?Number(found.row[3]||999):999,true];if(found.rowNumber)found.sh.getRange(found.rowNumber,1,1,found.headers.length).setValues([row]);else found.sh.getRange(found.sh.getLastRow()+1,1,1,found.headers.length).setValues([row]);return {ok:true,classId:classId,studentId:studentId};
}

function removeStudentFromClass_(classId,studentId) {
  ensureClassRosterSchema_();const found=findClassMembershipRow_(String(classId||""),String(studentId||""));if(!found.rowNumber)return {ok:true,removed:0};found.row[found.headers.indexOf("Active")]=false;found.sh.getRange(found.rowNumber,1,1,found.headers.length).setValues([found.row]);return {ok:true,removed:1,classId:String(classId),studentId:String(studentId)};
}

function listStudents_(filter) {
  const migrationProps=PropertiesService.getScriptProperties();
  if(String(migrationProps.getProperty("STUDENT_PORTAL_MIGRATION_COMPLETE")||"")!==STUDENT_PORTAL_SCHEMA_VERSION){try{migrateStudentPortals_(500);}catch(migrationError){console.log("YOUNGS_PHYSICS_STUDENT_PORTAL_AUTO_MIGRATION_ERROR="+String(migrationError&&migrationError.message||migrationError));}}
  const store=loadStudentStore_(),allReports=listRows_(SHEETS.REPORTS).map(hydrateReportObject_),examMap={};listRows_(SHEETS.EXAMS).forEach(function(e){examMap[String(e.ExamId)]=e;});
  return store.rows.filter(function(p){return p.Active!==false;}).map(function(p){const reports=allReports.filter(function(r){return reportBelongsToStudent_(r,p,store);}),latest=reports.slice().sort(function(a,b){return String(b.updatedAt).localeCompare(String(a.updatedAt));})[0]||null,eligibleReports=reports.filter(function(r){return !r.recordVariantConflict;}),average=eligibleReports.length?eligibleReports.reduce(function(sum,r){return sum+Number(r.percent||0);},0)/eligibleReports.length:0,latestExam=latest?examMap[latest.resolvedExamId||latest.examId]||{}:{};return Object.assign(studentPortalSummary_(p),{reportCount:reports.length,averagePercent:average,latestReport:latest?{reportToken:latest.token,examId:latest.examId,title:String(latestExam.Title||latest.examId),score:latest.score,maxScore:latest.maxScore,percent:latest.percent,updatedAt:latest.updatedAt}:null});}).filter(function(p){return (!filter||!filter.name||normalizeIdentity_(p.name).indexOf(normalizeIdentity_(filter.name))>=0)&&(!filter||!filter.school||normalizeIdentity_(p.school)===normalizeIdentity_(normalizeSchool_(filter.school)));}).sort(function(a,b){return [a.school,a.name,a.classNo].join("|").localeCompare([b.school,b.name,b.classNo].join("|"));});
}

function reissueStudentPortal_(studentId) {
  ensureStudentPortalSchema_();const store=loadStudentStore_(),p=store.byId[String(studentId||"")];if(!p)throwApiError_("STUDENT_NOT_FOUND","학생 통합 프로필을 찾을 수 없습니다.");if(!studentMergeActive_(p))throwApiError_("STUDENT_PROFILE_INACTIVE","병합된 학생의 포털 링크는 재발급할 수 없습니다.");const token="sp_"+newToken_(),seed=newToken_();p.PortalToken=token;p.IdentitySeed=seed;p.PortalFingerprint=makeStudentPortalFingerprint_(token,seed);p.UpdatedAt=new Date();store.dirty=true;persistStudentStore_(store);return {ok:true,student:studentPortalSummary_(p),serverInstanceId:getServerInstanceId_()};
}

function migrateStudentPortals_(batchSize) {
  ensureStudentPortalSchema_();const lock=LockService.getScriptLock();if(!lock.tryLock(20000))throw new Error("다른 학생 링크 마이그레이션 또는 저장 작업이 진행 중입니다.");
  try{
    const sh=getSheet_(SHEETS.REPORTS),headers=HEADERS.Reports,lastRow=sh.getLastRow(),props=PropertiesService.getScriptProperties(),size=Math.max(10,Math.min(1000,Number(batchSize||300)));let startRow=Math.max(2,Number(props.getProperty("STUDENT_PORTAL_MIGRATION_NEXT_ROW")||2));
    if(lastRow<2||startRow>lastRow){props.deleteProperty("STUDENT_PORTAL_MIGRATION_NEXT_ROW");props.setProperty("STUDENT_PORTAL_MIGRATION_COMPLETE",STUDENT_PORTAL_SCHEMA_VERSION);return {ok:true,done:true,processed:0,linked:0,students:listRows_(SHEETS.STUDENTS).length,remainingRows:0};}
    const count=Math.min(size,lastRow-startRow+1),rows=sh.getRange(startRow,1,count,headers.length).getValues(),store=loadStudentStore_();let linked=0;
    rows.forEach(function(row){const o=rowToObject_(headers,row),record=safeJson_(o.RecordJSON,{}),preferred=String(o.StudentId||record.studentId||"");if(preferred&&store.byId[preferred]&&!studentMergeActive_(store.byId[preferred]))throwApiError_("STUDENT_MIGRATION_INACTIVE","비활성화된 학생 프로필에 미이관된 기록이 있습니다. StudentMerges 백업을 확인하세요.");const profile=resolveStudentProfileInStore_(store,{school:o.School,name:o.Name,grade:o.Grade,classNo:o.ClassNo,studentId:preferred},preferred);if(String(o.StudentId||"")!==profile.StudentId||String(record.studentId||"")!==profile.StudentId){row[headers.indexOf("StudentId")]=profile.StudentId;record.studentId=profile.StudentId;row[headers.indexOf("RecordJSON")]=JSON.stringify(record);linked++;}});
    if(linked)sh.getRange(startRow,1,count,headers.length).setValues(rows);persistStudentStore_(store);const next=startRow+count,done=next>lastRow;if(done){props.deleteProperty("STUDENT_PORTAL_MIGRATION_NEXT_ROW");props.setProperty("STUDENT_PORTAL_MIGRATION_COMPLETE",STUDENT_PORTAL_SCHEMA_VERSION);}else{props.deleteProperty("STUDENT_PORTAL_MIGRATION_COMPLETE");props.setProperty("STUDENT_PORTAL_MIGRATION_NEXT_ROW",String(next));}return {ok:true,done:done,processed:count,linked:linked,students:store.rows.length,nextRow:done?null:next,remainingRows:done?0:lastRow-next+1};
  } finally {lock.releaseLock();}
}

function migrateStudentPortals() {
  const result=migrateStudentPortals_(300);try{getSpreadsheet_().toast(result.done?"학생 통합 링크 연결 완료 · "+result.students+"명":"학생 통합 링크 연결 중 · 남은 기록 "+result.remainingRows,"Young's Physics",15);}catch(e){}console.log("YOUNGS_PHYSICS_STUDENT_PORTAL_MIGRATION="+JSON.stringify(result));return result;
}

function diagnoseStudentPortals() {
  ensureStudentPortalSchema_();const students=listRows_(SHEETS.STUDENTS),reports=listRows_(SHEETS.REPORTS),missing=reports.filter(function(r){return !String(r.StudentId||"").trim();}).length,invalid=[];if(missing)PropertiesService.getScriptProperties().deleteProperty("STUDENT_PORTAL_MIGRATION_COMPLETE");students.forEach(function(s){const p=normalizeStudentProfile_(s);if(makeStudentPortalFingerprint_(p.PortalToken,p.IdentitySeed)!==p.PortalFingerprint)invalid.push({studentId:p.StudentId,type:"fingerprint"});if(makeStudentProfileDigest_(p.StudentId,p.School,p.Name,p.Grade,p.ClassNo,p.ExternalId)!==p.IdentityDigest)invalid.push({studentId:p.StudentId,type:"identity"});});const result={ok:true,featureVersion:FEATURE_VERSION,students:students.length,reports:reports.length,reportsWithoutStudentId:missing,issues:invalid};console.log("YOUNGS_PHYSICS_STUDENT_PORTAL_DIAGNOSTIC="+JSON.stringify(result));return result;
}

function normalizeReportToken_(value) {
  let token=String(value===undefined||value===null?"":value)
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g,"")
    .trim();
  if (/%[0-9A-Fa-f]{2}/.test(token)) {
    try { token=decodeURIComponent(token); } catch (decodeErr) {}
  }
  return token.replace(/[\u200B-\u200D\u2060\uFEFF]/g,"").trim();
}

/**
 * Reports의 실제 헤더가 구버전이거나 설치가 중간에 끝났어도 Token 열·A열·RecordJSON을
 * 순서대로 확인한다. 읽기 요청이므로 시트 구조를 자동으로 파괴적으로 바꾸지 않는다.
 */
function findReportRowByToken_(token) {
  const target=normalizeReportToken_(token);
  if(!target) return null;
  const sh=getSheet_(SHEETS.REPORTS),lastRow=sh.getLastRow();
  if(lastRow<2) return null;
  const width=Math.max(sh.getLastColumn(),HEADERS.Reports.length);
  const headers=sh.getRange(1,1,1,width).getValues()[0].map(function(v){return String(v||"").trim();});
  const rows=sh.getRange(2,1,lastRow-1,width).getValues();
  const tokenCol=headers.indexOf("Token"),recordCol=headers.indexOf("RecordJSON");
  const canonicalRecordCol=HEADERS.Reports.indexOf("RecordJSON");

  for(let i=0;i<rows.length;i++) {
    const raw=rows[i],candidates=[];
    if(tokenCol>=0)candidates.push({value:raw[tokenCol],mode:"header"});
    candidates.push({value:raw[0],mode:"column-a"});
    const jsonIndex=recordCol>=0?recordCol:canonicalRecordCol;
    const embedded=safeJson_(raw[jsonIndex],{});
    if(embedded&&embedded.token)candidates.push({value:embedded.token,mode:"record-json"});
    const match=candidates.find(function(c){return normalizeReportToken_(c.value)===target;});
    if(!match)continue;

    let object;
    if(tokenCol>=0)object=rowToObject_(headers,raw);
    else object=rowToObject_(HEADERS.Reports,raw.slice(0,HEADERS.Reports.length));
    object=Object.assign({},embedded||{},object||{});
    object.Token=normalizeReportToken_(object.Token||match.value||embedded.token);
    if(!object.Fingerprint&&embedded.fingerprint)object.Fingerprint=embedded.fingerprint;
    if(!object.ExamId&&embedded.examId)object.ExamId=embedded.examId;
    if(!object.CourseId&&embedded.courseId)object.CourseId=embedded.courseId;
    if(!object.School&&embedded.school)object.School=embedded.school;
    if(!object.Name&&embedded.name)object.Name=embedded.name;
    return {row:object,rowNumber:i+2,lookupMode:match.mode};
  }
  return null;
}

function verifyReportRow_(found,fp) {
  const row=found.row;
  if(!constantTimeEqual_(String(row.Fingerprint||""),String(fp))) throwApiError_("FINGERPRINT_MISMATCH","요청한 학생과 서버에서 불러온 학생 정보가 일치하지 않습니다. 교사에게 새 결과 링크를 요청해 주세요.",{serverInstanceId:getServerInstanceId_()});
  const recomputed=makeFingerprint_(String(row.Token),String(row.IdentitySeed||""));
  if(!constantTimeEqual_(recomputed,String(row.Fingerprint||""))) throwApiError_("FINGERPRINT_INTEGRITY","서버 토큰·지문 무결성 검증에 실패했습니다. 교사용 화면에서 해당 학생 링크를 다시 발급해 주세요.",{serverInstanceId:getServerInstanceId_(),rowNumber:found.rowNumber});
  const rawSchool=String(row.School||"").trim(),school=normalizeSchool_(rawSchool);
  const identityMatches=schoolIdentityVariants_(rawSchool).some(function(candidate){return constantTimeEqual_(makeIdentityDigest_(String(row.ExamId),String(row.CourseId),candidate,String(row.Name)),String(row.IdentityDigest));});
  if(!identityMatches) throwApiError_("IDENTITY_INTEGRITY","학생 식별 정보 무결성 검증에 실패했습니다.",{serverInstanceId:getServerInstanceId_(),rowNumber:found.rowNumber});
  return school;
}

function getReport_(token,fp) {
  token=normalizeReportToken_(token);fp=String(fp||"").trim();
  if(!token||!fp) throwApiError_("REPORT_LINK_INCOMPLETE","학생 토큰 또는 지문이 없습니다.");
  const found=findReportRowByToken_(token);
  if(!found) {
    const sh=getSheet_(SHEETS.REPORTS);
    throwApiError_("REPORT_NOT_FOUND","성적표 토큰을 찾을 수 없습니다. 이 링크를 만든 Apps Script 서버와 현재 사이트에 연결된 서버가 다른지 확인한 뒤 교사용 화면의 ‘서버 기록’에서 링크를 다시 복사해 주세요.",{
      serverInstanceId:getServerInstanceId_(),
      reportCount:Math.max(0,sh.getLastRow()-1),
      tokenPreview:token.slice(0,8)+"…"+token.slice(-6)
    });
  }
  const row=found.row,school=verifyReportRow_(found,fp);
  let record=safeJson_(row.RecordJSON,{});
  const scoring=safeJson_(row.ScoringJSON,[]);
  record=Object.assign(record,{token:String(row.Token),fingerprint:String(row.Fingerprint),studentId:String(row.StudentId||record.studentId||""),studentKey:makeStudentKey_(String(row.CourseId),school,String(row.Name)),examId:String(row.ExamId),courseId:String(row.CourseId),school:school,name:String(row.Name),grade:String(row.Grade||""),classNo:String(row.ClassNo||""),resultInputs:safeJson_(row.ResultInputsJSON,[]),partialModes:safeJson_(row.PartialModesJSON,[]),scoring:scoring});
  if(record.score===undefined) record.score=scoring.reduce((a,x)=>a+Number(x.score||0),0);
  annotateR03Record_(record);
  const context=recordExamContext_(record),exam=context.exam;
  record.maxScore=Number(record.maxScore||exam.MaxScore||0);record.percent=record.maxScore?record.score/record.maxScore*100:0;
  record.counts={full:0,partial:0,wrong:0,ungraded:0};scoring.forEach(x=>record.counts[x.status]=(record.counts[x.status]||0)+1);
  return {ok:true,record:record,stats:getExamStats_(record.examId,context.recordVariant),historyRecords:getLinkedHistoryRecords_(record),questions:getQuestionRows_(context.questionSourceExamId),recordVariant:context.recordVariant,questionSourceExamId:context.questionSourceExamId,recordVariantsSupported:true,serverInstanceId:getServerInstanceId_(),featureVersion:FEATURE_VERSION,lookupMode:found.lookupMode,integrity:{tokenMatch:true,fingerprintMatch:true,identityMatch:true}};
}

function listReports_(filter) {
  ensureStudentPortalSchema_();
  return listRows_(SHEETS.REPORTS).map(hydrateReportObject_).filter(function(r){return (!filter.examId||r.examId===filter.examId)&&(!filter.courseId||r.courseId===filter.courseId)&&(!filter.studentId||r.studentId===filter.studentId);}).sort(function(a,b){return String(b.updatedAt).localeCompare(String(a.updatedAt));});
}

/**
 * Apps Script 편집기에서 직접 실행하는 성적표 저장소 진단 함수.
 * 학생 개인정보는 로그에 출력하지 않고 헤더·행 수·토큰 상태만 요약한다.
 */
function diagnoseReportStorage() {
  const sh=getSheet_(SHEETS.REPORTS),lastRow=sh.getLastRow(),lastCol=sh.getLastColumn();
  const headers=lastCol?sh.getRange(1,1,1,lastCol).getDisplayValues()[0].map(function(v){return String(v||"").trim();}):[];
  const tokenCol=headers.indexOf("Token"),recordCol=headers.indexOf("RecordJSON");
  let tokenCount=0,embeddedTokenCount=0,blankTokenRows=0;
  if(lastRow>1){
    const width=Math.max(lastCol,HEADERS.Reports.length),rows=sh.getRange(2,1,lastRow-1,width).getValues();
    rows.forEach(function(row){
      const token=normalizeReportToken_(tokenCol>=0?row[tokenCol]:row[0]);
      if(token)tokenCount++;else blankTokenRows++;
      const idx=recordCol>=0?recordCol:HEADERS.Reports.indexOf("RecordJSON"),record=safeJson_(row[idx],{});
      if(normalizeReportToken_(record&&record.token))embeddedTokenCount++;
    });
  }
  const result={
    ok:true,
    apiVersion:API_VERSION,
    serverInstanceId:getServerInstanceId_(),
    spreadsheetId:getSpreadsheet_().getId(),
    sheetName:sh.getName(),
    reportRows:Math.max(0,lastRow-1),
    tokenHeaderFound:tokenCol>=0,
    tokenColumn:tokenCol>=0?tokenCol+1:null,
    recordJsonHeaderFound:recordCol>=0,
    tokenCount:tokenCount,
    embeddedTokenCount:embeddedTokenCount,
    blankTokenRows:blankTokenRows,
    schemaExact:HEADERS.Reports.every(function(h,i){return headers[i]===h;})
  };
  console.log("YOUNGS_PHYSICS_REPORT_DIAGNOSTIC="+JSON.stringify(result));
  try{getSpreadsheet_().toast("성적표 저장소 진단 완료 · 행 "+result.reportRows+" · 토큰 "+result.tokenCount,"Young's Physics",15);}catch(toastErr){}
  return result;
}

/**
 * Reports 헤더를 정식 18열 스키마로 재배치하고 누락·불일치한 토큰 관련 필드를 복구한다.
 * 지문을 다시 만든 행은 기존 링크가 바뀌므로 교사용 화면에서 링크를 다시 복사해야 한다.
 */
function repairReportStorage() {
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(20000))throw new Error("다른 저장 작업이 진행 중입니다. 잠시 후 다시 실행하세요.");
  try{
    const sh=getSheet_(SHEETS.REPORTS);
    ensureSheetSchema_(sh,HEADERS.Reports);
    if(sh.getLastRow()<2)return {ok:true,apiVersion:API_VERSION,serverInstanceId:getServerInstanceId_(),rows:0,repaired:0,reissuedLinks:0};
    const rows=sh.getRange(2,1,sh.getLastRow()-1,HEADERS.Reports.length).getValues();
    let repaired=0,reissuedLinks=0;
    rows.forEach(function(row){
      const obj=rowToObject_(HEADERS.Reports,row),record=safeJson_(obj.RecordJSON,{});
      let changed=false;
      let token=normalizeReportToken_(obj.Token||record.token);
      if(!token){token=newToken_();changed=true;}
      let seed=normalizeReportToken_(obj.IdentitySeed);
      if(!seed){seed=newToken_();changed=true;}
      const expected=makeFingerprint_(token,seed);
      let fingerprint=String(obj.Fingerprint||record.fingerprint||"").trim();
      if(!fingerprint||!constantTimeEqual_(fingerprint,expected)){fingerprint=expected;changed=true;reissuedLinks++;}
      const school=normalizeSchool_(obj.School||record.school),name=String(obj.Name||record.name||"").trim();
      const examId=String(obj.ExamId||record.examId||""),courseId=String(obj.CourseId||record.courseId||"");
      const studentKey=makeStudentKey_(courseId,school,name),identityDigest=makeIdentityDigest_(examId,courseId,school,name);
      if(String(obj.Token||"")!==token||String(obj.IdentitySeed||"")!==seed||String(obj.Fingerprint||"")!==fingerprint||String(obj.School||"")!==school||String(obj.StudentKey||"")!==studentKey||String(obj.IdentityDigest||"")!==identityDigest)changed=true;
      const hydrated=Object.assign({},record,{token:token,fingerprint:fingerprint,studentKey:studentKey,examId:examId,courseId:courseId,school:school,name:name});
      row[0]=token;row[1]=fingerprint;row[2]=seed;row[3]=identityDigest;row[4]=studentKey;row[5]=examId;row[6]=courseId;row[7]=school;row[8]=name;row[14]=JSON.stringify(hydrated);
      if(changed)repaired++;
    });
    sh.getRange(2,1,rows.length,HEADERS.Reports.length).setValues(rows);
    const result={ok:true,apiVersion:API_VERSION,serverInstanceId:getServerInstanceId_(),rows:rows.length,repaired:repaired,reissuedLinks:reissuedLinks};
    console.log("YOUNGS_PHYSICS_REPORT_REPAIR="+JSON.stringify(result));
    try{getSpreadsheet_().toast("성적표 저장소 복구 완료 · "+repaired+"행 정리 · 링크 재발급 "+reissuedLinks+"건","Young's Physics",20);}catch(toastErr){}
    return result;
  } finally {lock.releaseLock();}
}

function getLinkedHistoryRecords_(record) {
  const exam=getRowBy_(SHEETS.EXAMS,"ExamId",String(record.examId||""));
  if(!exam) return [];
  const ids=safeJson_(exam.HistoryExamIdsJSON,[]);if(!ids.length)return [];
  const key=String(record.studentKey||makeStudentKey_(record.courseId,record.school,record.name)),studentId=String(record.studentId||"");
  return listReports_({courseId:String(record.courseId)}).filter(function(r){const info=r03RecordVariantInfo_(r);return !info.recordVariantConflict&&ids.indexOf(String(info.resolvedExamId))>=0&&(studentId?String(r.studentId||"")===studentId:String(r.studentKey||makeStudentKey_(r.courseId,r.school,r.name))===key);});
}

function deleteReport_(token) {
  const sh=getSheet_(SHEETS.REPORTS);if(sh.getLastRow()<2)return 0;
  const values=sh.getRange(2,1,sh.getLastRow()-1,1).getValues().flat().map(String);const i=values.indexOf(String(token));
  if(i<0)return 0;sh.deleteRow(i+2);return 1;
}

function getExamStats_(examId,recordVariant) {
  const source=getRowBy_(SHEETS.EXAMS,"ExamId",examId);if(!source) throw new Error("시험 설정을 찾을 수 없습니다.");
  const variant=examId==="physics2-basic-r03"&&recordVariant==="concept16"?"concept16":"";
  const context=examId==="physics2-basic-r03"?recordExamContext_({examId:examId,resultInputs:Array(variant?16:8).fill("")}):null;
  const exam=context?context.exam:source,questions=getQuestionRows_(context?context.questionSourceExamId:examId),reports=listRows_(SHEETS.REPORTS).filter(r=>String(r.ExamId)===examId&&String(r.CourseId)===String(source.CourseId)&&r03ReportMatchesVariant_(r,variant));
  const normalized=reports.map(function(r){const scoring=safeJson_(r.ScoringJSON,[]);return {score:scoring.reduce((a,x)=>a+Number(x.score||0),0),scoring:scoring};});
  const scores=normalized.map(r=>r.score).sort((a,b)=>a-b),n=scores.length,maxScore=questions.reduce((a,q)=>a+Number(q.MaxPoints),0);
  const average=n?scores.reduce((a,b)=>a+b,0)/n:0,median=n?(n%2?scores[(n-1)/2]:(scores[n/2-1]+scores[n/2])/2):0;
  const perQuestion=questions.map(function(q,i){
    const vals=normalized.map(r=>Number((r.scoring[i]||{}).score||0)),states=normalized.map(r=>(r.scoring[i]||{}).status);
    return {questionNo:Number(q.QuestionNo),average:n?vals.reduce((a,b)=>a+b,0)/n:0,maxPoints:Number(q.MaxPoints),fullRate:n?states.filter(s=>s==="full").length/n*100:0,wrongRate:n?states.filter(s=>s==="wrong").length/n*100:0,partialRate:n?states.filter(s=>s==="partial").length/n*100:0};
  });
  const unitNames=[];questions.forEach(q=>{if(unitNames.indexOf(String(q.Unit))<0)unitNames.push(String(q.Unit));});
  const units=unitNames.map(function(unit){
    const idx=questions.map((q,i)=>String(q.Unit)===unit?i:-1).filter(i=>i>=0),max=idx.reduce((a,i)=>a+Number(questions[i].MaxPoints),0);
    const avg=n?normalized.reduce((sum,r)=>sum+idx.reduce((a,i)=>a+Number((r.scoring[i]||{}).score||0),0),0)/n:0;
    return {unit:unit,maxPoints:max,averageScore:avg,averagePercent:max?avg/max*100:0};
  });
  const result={count:n,average:average,averagePercent:maxScore?average/maxScore*100:0,median:median,highest:n?Math.max.apply(null,scores):0,lowest:n?Math.min.apply(null,scores):0,scoreList:scores,perQuestion:perQuestion,units:units};
  if(examId==="physics2-basic-r03")result.recordVariant=variant;
  return result;
}

function checkIntegrity_() {
  const rows=listRows_(SHEETS.REPORTS),issues=[],seen={};
  rows.forEach(function(r){
    const token=String(r.Token);if(seen[token])issues.push({token:token,type:"duplicate-token"});seen[token]=true;
    if(makeFingerprint_(token,String(r.IdentitySeed))!==String(r.Fingerprint))issues.push({token:token,type:"fingerprint"});
    const schools=schoolIdentityVariants_(r.School);
    const identityOk=schools.some(function(school){return makeIdentityDigest_(String(r.ExamId),String(r.CourseId),school,String(r.Name))===String(r.IdentityDigest);});
    const studentKeyOk=schools.some(function(school){return makeStudentKeyRaw_(String(r.CourseId),school,String(r.Name))===String(r.StudentKey);});
    if(!identityOk)issues.push({token:token,type:"identity"});
    if(!studentKeyOk)issues.push({token:token,type:"student-key"});
  });
  return {ok:true,checked:rows.length,issues:issues};
}

function repairIntegrity_() {
  const sh=getSheet_(SHEETS.REPORTS),headers=HEADERS.Reports;if(sh.getLastRow()<2)return {ok:true,repaired:0,schoolLabelsMigrated:0};
  const values=sh.getRange(2,1,sh.getLastRow()-1,headers.length).getValues();let repaired=0,schoolLabelsMigrated=0;
  values.forEach(function(row){
    const o=rowToObject_(headers,row),school=normalizeSchool_(o.School),fp=makeFingerprint_(String(o.Token),String(o.IdentitySeed)),identityDigest=makeIdentityDigest_(String(o.ExamId),String(o.CourseId),school,String(o.Name)),studentKey=makeStudentKey_(String(o.CourseId),school,String(o.Name));
    const record=safeJson_(o.RecordJSON,{}),recordChanged=record.school!==school||record.studentKey!==studentKey;
    const schoolChanged=String(o.School)!==school;
    if(String(o.Fingerprint)!==fp||schoolChanged||String(o.IdentityDigest)!==identityDigest||String(o.StudentKey)!==studentKey||recordChanged){
      record.school=school;record.studentKey=studentKey;
      row[1]=fp;row[3]=identityDigest;row[4]=studentKey;row[7]=school;row[14]=JSON.stringify(record);repaired++;if(schoolChanged)schoolLabelsMigrated++;
    }
  });
  if(repaired)sh.getRange(2,1,values.length,headers.length).setValues(values);
  return {ok:true,repaired:repaired,schoolLabelsMigrated:schoolLabelsMigrated};
}

/**
 * 빈 학교와 구버전 '미입력' 표기를 '미기입'으로 바꾸고 무결성 필드를 함께 갱신한다.
 * 한 번에 전체 행을 처리하지 않고 기본 100행씩 처리하여 Apps Script 실행 시간 제한을 피한다.
 */
function migrateSchoolLabels_(batchSize) {
  const sh = getSheet_(SHEETS.REPORTS);
  const headers = HEADERS.Reports;
  const props = PropertiesService.getScriptProperties();
  const lastRow = sh.getLastRow();
  const size = Math.max(10, Math.min(500, Number(batchSize || 100)));
  let startRow = Math.max(2, Number(props.getProperty("SCHOOL_MIGRATION_NEXT_ROW") || 2));

  if (lastRow < 2 || startRow > lastRow) {
    props.deleteProperty("SCHOOL_MIGRATION_NEXT_ROW");
    return {ok:true, done:true, processed:0, migrated:0, nextRow:null, totalRows:Math.max(0,lastRow-1)};
  }

  const count = Math.min(size, lastRow - startRow + 1);
  const values = sh.getRange(startRow,1,count,headers.length).getValues();
  let migrated = 0;
  values.forEach(function(row){
    const o = rowToObject_(headers,row);
    const school = normalizeSchool_(o.School);
    const identityDigest = makeIdentityDigest_(String(o.ExamId),String(o.CourseId),school,String(o.Name));
    const studentKey = makeStudentKey_(String(o.CourseId),school,String(o.Name));
    const record = safeJson_(o.RecordJSON,{});
    const recordChanged = record.school !== school || record.studentKey !== studentKey;
    if (String(o.School)!==school || String(o.IdentityDigest)!==identityDigest || String(o.StudentKey)!==studentKey || recordChanged) {
      record.school = school;
      record.studentKey = studentKey;
      row[3] = identityDigest;
      row[4] = studentKey;
      row[7] = school;
      row[14] = JSON.stringify(record);
      migrated++;
    }
  });

  if (migrated) sh.getRange(startRow,1,count,headers.length).setValues(values);
  const nextRow = startRow + count;
  const done = nextRow > lastRow;
  if (done) props.deleteProperty("SCHOOL_MIGRATION_NEXT_ROW");
  else props.setProperty("SCHOOL_MIGRATION_NEXT_ROW", String(nextRow));

  return {
    ok:true,
    done:done,
    processed:count,
    migrated:migrated,
    nextRow:done ? null : nextRow,
    totalRows:lastRow-1,
    remainingRows:done ? 0 : lastRow-nextRow+1
  };
}

/** Spreadsheet 메뉴 또는 Apps Script 편집기에서 반복 실행한다. 기본 100행씩 진행한다. */
function migrateSchoolLabels() {
  const result = migrateSchoolLabels_(100);
  const message = result.done
    ? "학교 표기 정리 완료 · 이번 실행 " + result.migrated + "개 변경"
    : "학교 표기 정리 진행 중 · " + result.processed + "행 처리 · 남은 행 " + result.remainingRows;
  try { getSpreadsheet_().toast(message, "Young's Physics", 15); } catch (toastErr) {}
  console.log("YOUNGS_PHYSICS_SCHOOL_MIGRATION=" + JSON.stringify(result));
  return result;
}

/** 학교 표기 분할 변환을 처음 행부터 다시 시작한다. */
function resetSchoolMigrationCursor() {
  PropertiesService.getScriptProperties().deleteProperty("SCHOOL_MIGRATION_NEXT_ROW");
  return {ok:true, nextRow:2};
}

function recalculateExam_(examId) {
  const sh=getSheet_(SHEETS.REPORTS),headers=HEADERS.Reports;if(sh.getLastRow()<2)return {ok:true,updated:0};
  const rows=sh.getRange(2,1,sh.getLastRow()-1,headers.length).getValues();let updated=0,skippedPreservedRecords=0;
  rows.forEach(function(row,i){const o=rowToObject_(headers,row);if(String(o.ExamId)!==examId)return;if(!r03ReportMatchesVariant_(o,"")){skippedPreservedRecords++;return;}const existingRecord=safeJson_(o.RecordJSON,{}),encoding=String(existingRecord.inputEncoding||"legacy-binary");const calc=calculateScoring_(examId,safeJson_(o.ResultInputsJSON,[]),safeJson_(o.PartialModesJSON,[]),encoding);const record=Object.assign(existingRecord,{scoring:calc.scoring,score:calc.score,maxScore:calc.maxScore,percent:calc.percent,counts:calc.counts,inputEncoding:encoding,updatedAt:new Date().toISOString()});sh.getRange(i+2,14).setValue(JSON.stringify(calc.scoring));sh.getRange(i+2,15).setValue(JSON.stringify(record));sh.getRange(i+2,17).setValue(new Date());updated++;});
  return {ok:true,updated:updated,skippedPreservedRecords:skippedPreservedRecords,stats:getExamStats_(examId)};
}

function exportExamData_(examId) {
  return {exam:getRowBy_(SHEETS.EXAMS,"ExamId",examId),questions:getQuestionRows_(examId),reports:listReports_({examId:examId})};
}

function backupReports_() {
  const ss=getSpreadsheet_(),src=getSheet_(SHEETS.REPORTS),name="Reports_Backup_"+Utilities.formatDate(new Date(),Session.getScriptTimeZone()||"Asia/Seoul","yyyyMMdd_HHmmss");
  const copy=src.copyTo(ss).setName(name);return {ok:true,sheetName:copy.getName(),rows:Math.max(0,copy.getLastRow()-1)};
}

function safeJson_(text,fallback) {
  try { return text===""||text===null||text===undefined?fallback:JSON.parse(String(text)); } catch(e) { return fallback; }
}

/**
 * 학생 통합 프로필 병합. 운영 성적은 StudentId에 귀속시키며, 같은 시험의 중복
 * 성적은 교사가 건별로 보존할 Token을 명시해야 한다. 모든 변경 전 원본은
 * StudentMergeArchives에 기록한다. 토큰/지문은 절대 재발급하지 않는다.
 */
function ensureStudentMergeSchema_() {
  [SHEETS.STUDENT_MERGES, SHEETS.STUDENT_MERGE_ARCHIVES].forEach(function(name) {
    const sh=getSheet_(name);
    ensureSheetSchema_(sh,HEADERS[name]);
    sh.setFrozenRows(1);
    sh.getRange(1,1,1,HEADERS[name].length).setFontWeight("bold").setBackground("#0c2b50").setFontColor("#ffffff");
  });
}

function studentMergeActive_(p) {
  return !!p && p.Active!==false;
}

function studentMergeSnapshotValue_(value) {
  if(value instanceof Date)return value.toISOString();
  return value===undefined?"":value;
}

function studentMergeReportOwner_(row) {
  const id=HEADERS.Reports.indexOf("StudentId"),raw=String(row[id]||"").trim();
  if(raw)return raw;
  const record=safeJson_(row[HEADERS.Reports.indexOf("RecordJSON")],{});
  return String(record.studentId||"").trim();
}

function buildStudentMergePlan_(sourceStudentId,targetStudentId,store,reportRows,memberRows) {
  const source=store.byId[String(sourceStudentId||"")],target=store.byId[String(targetStudentId||"")];
  if(!source||!target)throwApiError_("STUDENT_NOT_FOUND","병합할 학생 프로필을 찾을 수 없습니다.");
  if(source.StudentId===target.StudentId)throwApiError_("STUDENT_MERGE_SAME","서로 다른 학생 두 명을 선택하세요.");
  if(!studentMergeActive_(source)||!studentMergeActive_(target))throwApiError_("STUDENT_MERGE_INACTIVE","이미 병합되었거나 비활성화된 학생은 다시 병합할 수 없습니다.");
  const sourceReports=[],targetReports=[],legacy=[];
  reportRows.forEach(function(row,index){
    const owner=studentMergeReportOwner_(row),o=rowToObject_(HEADERS.Reports,row);
    if(owner===source.StudentId)sourceReports.push({row:row,index:index,record:o,owner:"source"});
    else if(owner===target.StudentId)targetReports.push({row:row,index:index,record:o,owner:"target"});
    else if(!owner && (
      makeStudentBaseIdentityKey_(o.School,o.Name)===makeStudentBaseIdentityKey_(source.School,source.Name) ||
      makeStudentBaseIdentityKey_(o.School,o.Name)===makeStudentBaseIdentityKey_(target.School,target.Name)
    ))legacy.push(index+2);
  });
  if(legacy.length)throwApiError_("STUDENT_MERGE_UNLINKED","학생 ID가 없는 기존 시험 기록이 있습니다. 먼저 학생 통합 링크 마이그레이션을 완료하세요.",{unlinkedRows:legacy.length});
  const grouped={};
  sourceReports.concat(targetReports).forEach(function(item){
    const examId=studentMergeRecordGroupKey_(item.record);
    if(!examId)throwApiError_("STUDENT_MERGE_BAD_REPORT","시험 ID가 없는 성적이 있어 병합을 중단했습니다.");
    if(!grouped[examId])grouped[examId]=[];
    grouped[examId].push(item);
  });
  const conflicts=Object.keys(grouped).filter(function(examId){return grouped[examId].length>1;}).sort();
  const relatedMembers=memberRows.filter(function(row){return [source.StudentId,target.StudentId].indexOf(String(row[1]||""))>=0;});
  const revisionPayload={
    source:studentProfileToRow_(source).map(studentMergeSnapshotValue_),
    target:studentProfileToRow_(target).map(studentMergeSnapshotValue_),
    reports:sourceReports.concat(targetReports).map(function(item){return item.row.map(studentMergeSnapshotValue_);}).sort(function(a,b){return String(a[0]).localeCompare(String(b[0]));}),
    memberships:relatedMembers.map(function(row){return row.map(studentMergeSnapshotValue_);}).sort(function(a,b){return [a[0],a[1]].join("|").localeCompare([b[0],b[1]].join("|"));})
  };
  return {
    source:source,target:target,sourceReports:sourceReports,targetReports:targetReports,
    grouped:grouped,conflicts:conflicts,relatedMembers:relatedMembers,
    revision:hashText_(JSON.stringify(revisionPayload)),
    sourceCount:sourceReports.length,targetCount:targetReports.length,
    classIds:[...new Set(relatedMembers.filter(function(row){return String(row[1])===source.StudentId&&String(row[4]).toLowerCase()!=="false";}).map(function(row){return String(row[0]);}))]
  };
}

function loadStudentMergePlan_(sourceId,targetId) {
  ensureStudentPortalSchema_();ensureClassRosterSchema_();
  const store=loadStudentStore_(),rs=getSheet_(SHEETS.REPORTS),ms=getSheet_(SHEETS.CLASS_MEMBERS);
  const reportRows=rs.getLastRow()>1?rs.getRange(2,1,rs.getLastRow()-1,HEADERS.Reports.length).getValues():[];
  const memberRows=ms.getLastRow()>1?ms.getRange(2,1,ms.getLastRow()-1,HEADERS.ClassMembers.length).getValues():[];
  const plan=buildStudentMergePlan_(sourceId,targetId,store,reportRows,memberRows);
  return {plan:plan,store:store,reportsSheet:rs,membersSheet:ms,reportRows:reportRows,memberRows:memberRows};
}

function previewStudentMerge_(sourceId,targetId) {
  const data=loadStudentMergePlan_(sourceId,targetId),p=data.plan;
  const examNames={};listRows_(SHEETS.EXAMS).forEach(function(ex){examNames[String(ex.ExamId)]=String(ex.Title||ex.ExamId);});
  const conflicts=p.conflicts.map(function(examId){return {
    examId:examId,examTitle:examNames[r03RecordVariantInfo_(p.grouped[examId][0].record).resolvedExamId]||examNames[examId]||examId,
    choices:p.grouped[examId].map(function(x){const rec=safeJson_(x.record.RecordJSON,{});return {token:String(x.record.Token),owner:x.owner,score:Number(rec.score||0),maxScore:Number(rec.maxScore||0),updatedAt:serializeCell_(x.record.UpdatedAt)};})
  };});
  return {ok:true,revision:p.revision,source:studentPortalSummary_(p.source),target:studentPortalSummary_(p.target),sourceCount:p.sourceCount,targetCount:p.targetCount,nonConflictingTransferCount:p.sourceReports.filter(function(x){return p.grouped[studentMergeRecordGroupKey_(x.record)].length===1;}).length,conflicts:conflicts,sourceClassCount:p.classIds.length,sourcePortalWillBeDisabled:true,targetPortalWillBePreserved:true,backupWillBeCreated:true,warnings:[
    ...(normalizeIdentity_(p.source.Name)!==normalizeIdentity_(p.target.Name)?["두 학생의 이름이 다릅니다. 동일인인지 반드시 확인하세요."]:[]),
    ...(normalizeIdentity_(normalizeSchool_(p.source.School))!==normalizeIdentity_(normalizeSchool_(p.target.School))?["두 학생의 학교가 다릅니다. 동일인인지 반드시 확인하세요."]:[]),
    ...(p.source.ExternalId&&p.target.ExternalId&&p.source.ExternalId!==p.target.ExternalId?["두 학생의 고유 학생 ID가 다릅니다. 병합 후에는 유지할 학생의 ID를 사용합니다."]:[])
  ]};
}

/** 한 번의 setValues로 원본을 재작성하고, 줄어든 마지막 행을 비운다. */
function replaceStudentMergeTable_(sh,headers,rows,oldCount) {
  if(rows.length){
    if(sh.getMaxRows()<rows.length+1)sh.insertRowsAfter(sh.getMaxRows(),rows.length+1-sh.getMaxRows());
    sh.getRange(2,1,rows.length,headers.length).setValues(rows);
  }
  if(oldCount>rows.length)sh.getRange(rows.length+2,1,oldCount-rows.length,headers.length).clearContent();
}

function mergeStudentProfiles_(request) {
  const sourceId=String(request&&request.sourceStudentId||""),targetId=String(request&&request.targetStudentId||"");
  const expectedRevision=String(request&&request.previewRevision||"");
  if(!expectedRevision)throwApiError_("STUDENT_MERGE_PREVIEW_REQUIRED","먼저 병합 미리보기를 실행하세요.");
  const lock=LockService.getScriptLock();if(!lock.tryLock(25000))throwApiError_("STUDENT_MERGE_BUSY","다른 학생 저장·병합 작업이 진행 중입니다. 잠시 후 다시 시도하세요.");
  let logSheet=null,logRowNo=0,mergeId="",originalReports=null,originalMembers=null,originalStudents=null,rs=null,ms=null,store=null;
  let changesStarted=false;
  try {
    const data=loadStudentMergePlan_(sourceId,targetId),p=data.plan;
    rs=data.reportsSheet;ms=data.membersSheet;store=data.store;
    if(expectedRevision!==p.revision)throwApiError_("STUDENT_MERGE_PREVIEW_STALE","미리보기 후 학생 정보나 성적이 변경되었습니다. 다시 미리보기 하세요.");
    if(String(request.confirmTargetName||"").trim()!==p.target.Name||request.confirmed!==true)throwApiError_("STUDENT_MERGE_CONFIRM_REQUIRED","유지할 학생 이름을 정확히 입력하고 병합 주의사항에 동의하세요.");
    const selections=Array.isArray(request.resolutions)?request.resolutions:[],choiceByExam={};
    selections.forEach(function(item){
      const id=String(item&&item.examId||""),token=String(item&&item.keepToken||"");
      if(!p.conflicts.includes(id)||Object.prototype.hasOwnProperty.call(choiceByExam,id))throwApiError_("STUDENT_MERGE_BAD_RESOLUTION","시험 중복 처리 선택값이 중복되거나 올바르지 않습니다.");
      if(!p.grouped[id].some(function(x){return String(x.record.Token)===token;}))throwApiError_("STUDENT_MERGE_BAD_RESOLUTION","해당 시험의 기존 기록 중에서 보존할 성적을 고르세요.");
      choiceByExam[id]=token;
    });
    if(p.conflicts.some(function(id){return !choiceByExam[id];}))throwApiError_("STUDENT_MERGE_RESOLUTION_REQUIRED","중복 시험마다 남길 성적 기록을 직접 선택해야 합니다.");
    affectedMergeTokens_(p.sourceReports.concat(p.targetReports));
    const keptTokens=new Set(),removedTokens=new Set();
    Object.keys(p.grouped).forEach(function(examId){
      const group=p.grouped[examId],winner=group.length===1?String(group[0].record.Token):choiceByExam[examId];
      group.forEach(function(item){(String(item.record.Token)===winner?keptTokens:removedTokens).add(String(item.record.Token));});
    });
    const now=new Date();mergeId="mrg_"+newToken_();
    const affectedRecords=p.sourceReports.concat(p.targetReports);
    const archiveItems=[
      {kind:"student",key:p.source.StudentId,data:studentProfileToRow_(p.source)},
      {kind:"student",key:p.target.StudentId,data:studentProfileToRow_(p.target)},
      ...affectedRecords.map(function(x){return {kind:"report",key:String(x.record.Token),data:x.row};}),
      ...p.relatedMembers.map(function(row){return {kind:"class-member",key:String(row[0])+"|"+String(row[1]),data:row};})
    ];
    const archiveRows=archiveItems.map(function(item){
      const raw=JSON.stringify(item.data.map(studentMergeSnapshotValue_));
      if(raw.length>44000)throwApiError_("STUDENT_MERGE_ARCHIVE_TOO_LARGE","성적 데이터가 시트 백업 제한을 초과했습니다. 관리자에게 문의하세요.");
      return [mergeId,item.kind,item.key,raw,now];
    });
    ensureStudentMergeSchema_();
    logSheet=getSheet_(SHEETS.STUDENT_MERGES);
    const logRow=[mergeId,sourceId,targetId,"PREPARED",JSON.stringify(choiceByExam),p.revision,now,"",affectedRecords.length,removedTokens.size,"병합 전 기록은 StudentMergeArchives에 백업됨"];
    logRowNo=logSheet.getLastRow()+1;
    logSheet.getRange(logRowNo,1,1,HEADERS.StudentMerges.length).setValues([logRow]);
    if(archiveRows.length){const ah=getSheet_(SHEETS.STUDENT_MERGE_ARCHIVES);ah.getRange(ah.getLastRow()+1,1,archiveRows.length,HEADERS.StudentMergeArchives.length).setValues(archiveRows);}
    // 아래부터 운영 데이터 변경. 실패 시 메모리에 둔 스냅샷으로 가능한 범위에서 복구.
    originalReports=data.reportRows.map(function(r){return r.slice();});originalMembers=data.memberRows.map(function(r){return r.slice();});
    originalStudents=store.rows.map(function(r){return Object.assign({},r);});
    const updates=new Map();affectedRecords.forEach(function(item){
      const row=item.row.slice(),token=String(item.record.Token);
      if(removedTokens.has(token))return;
      if(item.owner==="source"){
        const id=HEADERS.Reports.indexOf("StudentId"),school=normalizeSchool_(p.target.School),name=p.target.Name,courseId=String(item.record.CourseId),examId=String(item.record.ExamId);
        // 출처 학생의 과거 개별 시험 링크로 대상 학생 정보를 열지 못하도록
        // 이관하는 성적의 토큰/지문도 새로 발급한다. 새 값은 운영 시트에만 기록한다.
        const newReportToken=newToken_(),newSeed=newToken_();
        row[HEADERS.Reports.indexOf("Token")]=newReportToken;
        row[HEADERS.Reports.indexOf("IdentitySeed")]=newSeed;
        row[HEADERS.Reports.indexOf("Fingerprint")]=makeFingerprint_(newReportToken,newSeed);
        row[id]=targetId;row[HEADERS.Reports.indexOf("School")]=school;row[HEADERS.Reports.indexOf("Name")]=name;
        row[HEADERS.Reports.indexOf("Grade")]=p.target.Grade;row[HEADERS.Reports.indexOf("ClassNo")]=p.target.ClassNo;
        row[HEADERS.Reports.indexOf("IdentityDigest")]=makeIdentityDigest_(examId,courseId,school,name);
        row[HEADERS.Reports.indexOf("StudentKey")]=makeStudentKey_(courseId,school,name);
        const record=safeJson_(row[HEADERS.Reports.indexOf("RecordJSON")],{});
        Object.assign(record,{token:newReportToken,fingerprint:row[HEADERS.Reports.indexOf("Fingerprint")],studentId:targetId,school:school,name:name,grade:p.target.Grade,classNo:p.target.ClassNo,studentKey:row[HEADERS.Reports.indexOf("StudentKey")]});
        row[HEADERS.Reports.indexOf("RecordJSON")]=JSON.stringify(record);
      }
      updates.set(item.index,row);
    });
    // 원래 행의 토큰을 기준으로 제외할 인덱스를 계산한다. 이관 중 토큰을 재발급하므로
    // 변환 후 토큰 문자열을 대상으로 필터링하면 안 된다.
    const removedRowIndexes=new Set(affectedRecords.filter(function(item){return removedTokens.has(String(item.record.Token));}).map(function(item){return item.index;}));
    const rewrittenReports=data.reportRows.map(function(row,i){return updates.get(i)||row;}).filter(function(row,i){return !removedRowIndexes.has(i);});
    changesStarted=true;
    replaceStudentMergeTable_(rs,HEADERS.Reports,rewrittenReports,originalReports.length);
    // 원본 반 편성을 대상 학생에게 합치고, 출처 학생의 배정만 비활성화한다.
    const memberChanges=data.memberRows.map(function(row){return row.slice();});const targetClasses=new Set(memberChanges.filter(function(row){return String(row[1])===targetId&&String(row[4]).toLowerCase()!=="false";}).map(function(row){return String(row[0]);}));
    const appended=[];let classesTransferred=0;
    memberChanges.forEach(function(row){
      if(String(row[1])!==sourceId||String(row[4]).toLowerCase()==="false")return;
      const classId=String(row[0]);row[4]=false;
      if(!targetClasses.has(classId)){
        let reuse=memberChanges.find(function(m){return String(m[0])===classId&&String(m[1])===targetId;});
        if(reuse)reuse[4]=true;
        else appended.push([classId,targetId,now,Number(row[3]||999),true]);
        targetClasses.add(classId);classesTransferred++;
      }
    });
    replaceStudentMergeTable_(ms,HEADERS.ClassMembers,memberChanges.concat(appended),originalMembers.length);
    p.source.Active=false;p.source.UpdatedAt=now;store.dirty=true;
    p.target.UpdatedAt=now;store.dirty=true;
    persistStudentStore_(store);
    logSheet.getRange(logRowNo,4).setValue("COMPLETED");logSheet.getRange(logRowNo,8).setValue(new Date());
    return {ok:true,mergeId:mergeId,sourceStudentId:sourceId,targetStudentId:targetId,transferredReports:p.sourceReports.filter(function(item){return keptTokens.has(String(item.record.Token));}).length,removedDuplicateReports:removedTokens.size,rotatedSourceReportLinks:p.sourceReports.filter(function(item){return keptTokens.has(String(item.record.Token));}).length,classesTransferred:classesTransferred,targetStudent:studentPortalSummary_(p.target),sourcePortalDisabled:true,targetPortalPreserved:true,backupRows:archiveRows.length};
  } catch(error) {
    if(changesStarted&&originalReports&&originalMembers&&originalStudents){
      let rollbackErrors=[];
      try{replaceStudentMergeTable_(rs,HEADERS.Reports,originalReports,Math.max(originalReports.length,rs.getLastRow()-1));}catch(e){rollbackErrors.push("Reports:"+String(e.message||e));}
      try{replaceStudentMergeTable_(ms,HEADERS.ClassMembers,originalMembers,Math.max(originalMembers.length,ms.getLastRow()-1));}catch(e){rollbackErrors.push("ClassMembers:"+String(e.message||e));}
      try{store.rows=originalStudents;store.dirty=true;persistStudentStore_(store);}catch(e){rollbackErrors.push("Students:"+String(e.message||e));}
      if(logSheet&&logRowNo){try{logSheet.getRange(logRowNo,4).setValue(rollbackErrors.length?"RECOVERY_REQUIRED":"ROLLED_BACK");logSheet.getRange(logRowNo,11).setValue(rollbackErrors.join(" | ")||"운영 데이터 복구 완료");}catch(e){}}
      if(rollbackErrors.length)throwApiError_("STUDENT_MERGE_RECOVERY_REQUIRED","병합 중 오류가 발생해 일부 복구에 실패했습니다. StudentMerges의 "+mergeId+" 기록과 백업 시트를 확인하고 관리자에게 문의하세요.");
    } else if(logSheet&&logRowNo) {try{logSheet.getRange(logRowNo,4).setValue("NOT_APPLIED");}catch(e){}}
    throw error;
  } finally {lock.releaseLock();}
}

/** 실수로 중복 토큰이 저장된 시트는 먼저 정리하도록 요구한다. */
function affectedMergeTokens_(items) {
  const seen=new Set();
  (items||[]).forEach(function(item){const token=String(item.record.Token||"").trim();
    if(!token||seen.has(token))throwApiError_("STUDENT_MERGE_DUPLICATE_TOKEN","원본 성적 토큰이 비어 있거나 중복됩니다. 병합 전에 서버 기록 무결성을 점검하세요.");
    seen.add(token);
  });
  return seen;
}

/** 학생 병합 도중 다른 교사의 반 관리·성적 삭제가 섞이지 않도록 같은 스크립트 락을 사용한다. */
function withStudentMergeLock_(work) {
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(20000))throwApiError_("STUDENT_MERGE_BUSY","다른 학생 저장·병합 작업이 진행 중입니다. 잠시 후 다시 시도하세요.");
  try{return work();}finally{lock.releaseLock();}
}
