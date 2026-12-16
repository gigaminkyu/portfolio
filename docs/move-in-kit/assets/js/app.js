/* =========================================================
   입주 전 확인서 — app.js
   외부 라이브러리 없음 · 입력값은 localStorage에만 저장
   ========================================================= */
(function () {
  "use strict";

  var CONFIG = window.MOVE_IN_CONFIG || {};
  var STORAGE_KEY = "movein-kit:v1";

  /* ---------------------------------------------------------
     데이터
     --------------------------------------------------------- */
  var CONTRACT_ITEMS = [
    { id: "c01", title: "등기부등본 — 소유자·근저당·가압류 확인", hint: "계약 직전과 잔금 직전, 두 번 발급해서 확인하세요. (대법원 인터넷등기소)" },
    { id: "c02", title: "선순위 보증금 + 근저당 합계가 시세보다 작은지", hint: "등기부 을구의 채권최고액과 기존 임차인 보증금(전입세대 열람)을 더해 주변 시세와 비교합니다." },
    { id: "c03", title: "건축물대장 용도가 주거용이고 위반건축물이 아닌지", hint: "근린생활시설·위반건축물은 전세보증금 반환보증 가입이 거절될 수 있습니다." },
    { id: "c04", title: "임대인 신분증과 등기부상 소유자가 같은지", hint: "대리인 계약이면 위임장·인감증명서·신분증을 확인하고 사본을 받아 두세요." },
    { id: "c05", title: "전세보증금 반환보증(HUG·HF·SGI) 가입 가능 여부", hint: "보증금 + 선순위채권이 주택가격의 90% 이내인지, 보증금 한도(수도권 7억·그 외 5억 원 이하)에 맞는지 미리 확인하세요." },
    { id: "c06", title: "전입신고가 가능한 집인지", hint: "타 세대 전입 여부(전입세대 열람), 임대인의 국세·지방세 완납 여부를 확인하세요." },
    { id: "c07", title: "관리비 포함 항목과 별도 항목 확인", hint: "전기·수도·가스·인터넷·청소비·수선비 중 무엇이 포함인지 계약서나 확인설명서에 적어 두세요." },
    { id: "c08", title: "계약 기간·갱신 조건·중도 퇴실 위약금 확인", hint: "묵시적 갱신, 계약갱신요구권, 중도 퇴실 시 위약금과 재임대 조건을 문서로 남기세요." },
    { id: "c09", title: "옵션·가전 목록과 현재 상태를 계약서에 기재", hint: "에어컨·냉장고·세탁기·인덕션·도어락 등은 목록과 상태를 적고 사진을 남겨 두세요." },
    { id: "c10", title: "반려동물·전대·주차 가능 여부 확인", hint: "규정에 없으면 나중에 원상복구·추가금 분쟁이 생깁니다." },
    { id: "c11", title: "보증금은 등기부상 소유자 명의 계좌로만 이체", hint: "중개사 계좌·현금 거래는 피하고, 계좌 예금주가 임대인과 같은지 확인하세요." },
    { id: "c12", title: "계약서·영수증·대화 기록 사진 촬영 후 보관", hint: "계약서, 중개대상물 확인·설명서, 이체 영수증, 카톡·문자 대화를 한 폴더에 모아 두세요." }
  ];

  var MOVEIN_ITEMS = [
    { id: "m01", title: "현관·도어락", hint: "잠금·비밀번호 변경, 문 닫힘, 경첩 소음" },
    { id: "m02", title: "벽·도배", hint: "찢김, 얼룩, 들뜸, 벽면 곰팡이" },
    { id: "m03", title: "바닥·장판", hint: "긁힘, 들뜸, 물자국, 단차" },
    { id: "m04", title: "창틀·창문", hint: "개폐, 방충망 파손, 유리 균열, 실리콘 벌어짐" },
    { id: "m05", title: "누수·결로", hint: "천장·모서리 얼룩, 창가 물기·곰팡이" },
    { id: "m06", title: "욕실 배수", hint: "세면대·샤워·바닥 배수 속도" },
    { id: "m07", title: "변기", hint: "물 내림, 물샘, 소음, 냄새" },
    { id: "m08", title: "수압·온수", hint: "냉·온수 압력, 샤워기 수압, 온수 나오는 시간" },
    { id: "m09", title: "주방 싱크·수전", hint: "누수, 배수, 하수구 냄새" },
    { id: "m10", title: "가스레인지·인덕션·후드", hint: "점화·작동, 후드 환풍 세기" },
    { id: "m11", title: "전기·조명", hint: "콘센트 전원, 스위치·조명, 두꺼비집(차단기)" },
    { id: "m12", title: "냉장고·세탁기·에어컨", hint: "전원·작동·배수, 리모컨, 소음" },
    { id: "m13", title: "인터폰·환풍기", hint: "작동 여부, 통화·잠금 해제" },
    { id: "m14", title: "계량기", hint: "전기·수도·가스 검침 숫자 사진 촬영" },
    { id: "m15", title: "곰팡이·벌레 흔적", hint: "싱크대 하부, 벽지 들뜬 곳, 바퀴벌레 배설물" },
    { id: "m16", title: "냄새", hint: "담배·반려동물·곰팡이 냄새, 환기 후 확인" },
    { id: "m17", title: "현관·공용 공간", hint: "우편함, 분전함, 가스 밸브, 베란다·창고" },
    { id: "m18", title: "열쇠·출입카드", hint: "열쇠 개수, 관리소 등록, 공동현관 비밀번호" }
  ];

  var CLAUSES = [
    {
      id: "cl-guarantee", no: "01", title: "보증금 반환보증 가입 협조", tag: "전세·월세", optional: false, defaultOn: true,
      text: "임대인은 임차인의 전세보증금 반환보증(HUG·HF·SGI 등) 가입에 필요한 계약서 사본, 등기부등본, 납세증명 등 서류 제공과 임대차 신고에 협조한다. 임대인은 보증기관의 요청이 있는 경우 전세보증금 반환채권의 양도·담보 제공을 승낙하며, 이를 금지하는 별도 특약을 두지 않는다."
    },
    {
      id: "cl-no-change", no: "02", title: "권리변동·근저당 설정 금지", tag: "전세·월세", optional: false, defaultOn: true,
      text: "임대인은 임대차 기간 중 임차인의 서면 동의 없이 대상 주택에 근저당권·질권·가압류 설정, 소유권 이전, 담보 제공 등 임차인의 보증금 회수에 영향을 줄 수 있는 권리 변동을 하지 않는다. 이를 위반하여 보증금 회수에 위험이 발생한 경우 임차인은 계약을 해지할 수 있고, 임대인은 보증금 전액을 즉시 반환한다."
    },
    {
      id: "cl-repair", no: "03", title: "하자 수선 의무", tag: "전세·월세", optional: false, defaultOn: true,
      text: "계약 체결 전부터 존재한 하자와 보일러·배관·누수·결로·곰팡이·방수 등 구조적·설비적 하자는 임대인의 부담으로 입주일 전까지 수선한다. 입주 후 3개월 이내에 발견된 위 하자의 수선 비용도 임대인이 부담한다."
    },
    {
      id: "cl-restore", no: "04", title: "원상복구 기준", tag: "전세·월세", optional: false, defaultOn: true,
      text: "임차인의 원상복구 의무는 임차인의 고의·과실로 인한 손해에 한한다. 통상의 사용에 따른 마모, 경과에 의한 도배·장판·페인트의 자연 노화는 임대인의 부담으로 한다. 원상복구 상태는 입주 당일 촬영한 사진과 입주 하자 확인 기록을 기준으로 판단한다."
    },
    {
      id: "cl-refund", no: "05", title: "보증금 반환 시기·지연이자", tag: "전세·월세", optional: false, defaultOn: true,
      text: "계약이 종료되거나 해지된 경우 임대인은 임차인이 주택을 인도하고 전입세대 열람 등으로 인도를 확인한 날부터 5영업일 이내에 보증금 전액을 반환한다. 반환을 지체한 경우 그 지체일수에 따라 연 12%의 지연손해금을 가산하여 지급한다."
    },
    {
      id: "cl-early", no: "06", title: "중도퇴실·재임대", tag: "전세·월세", optional: false, defaultOn: true,
      text: "임차인이 계약 기간 중 퇴실을 원하는 경우 1개월 전에 서면으로 통지하고, 위약금으로 1개월분의 월세를 부담한다. 임대인은 새 임차인 모집에 협조하며, 새 임대차 계약이 체결된 날부터 발생한 차임은 임차인에게 청구하지 않는다."
    },
    {
      id: "cl-maintenance", no: "07", title: "관리비·공과금 정산", tag: "전세·월세", optional: false, defaultOn: true,
      text: "관리비는 매월 ___만 원(포함 항목: 일반관리비, 청소비, 수선비, 공용전기료 등)으로 하고, 계약 전에 발생한 관리비·공과금은 임대인 부담으로 한다. 전기·수도·가스 요금은 입주 당일과 퇴실 당일 계량기 검침값을 서로 확인하여 정산한다."
    },
    {
      id: "cl-options", no: "08", title: "옵션·가전 목록과 수리", tag: "전세·월세", optional: false, defaultOn: true,
      text: "입주 당시 제공되는 옵션과 가전제품(에어컨, 냉장고, 세탁기, 인덕션·가스레인지, 도어락, 인터폰, 후드, 환풍기 등)의 목록과 상태는 별첨 ‘입주 시설물 목록’과 같다. 임대인 소유 시설물이 자연 노후로 고장 난 경우 수리·교체 비용은 임대인이 부담한다."
    },
    {
      id: "cl-pet", no: "09", title: "반려동물·전대", tag: "해당 시", optional: true, defaultOn: false,
      text: "임차인은 임대인의 서면 동의 없이 주택을 전대하거나 용도를 변경하지 않는다. 다만 반려동물(___마리) 사육은 허용하며, 이로 인한 이웃 소음·냄새 민원은 임차인이 책임지고 퇴실 시 원상복구한다."
    },
    {
      id: "cl-parking", no: "10", title: "주차 공간", tag: "해당 시", optional: true, defaultOn: false,
      text: "임대인은 임차인에게 주차 공간 1면(호실: ___)을 제공하며, 주차비는 월 ___원으로 한다."
    }
  ];

  var COST_DEFAULTS = {
    dealType: "monthly",
    deposit: 1000,
    rent: 55,
    maintenance: 7,
    brokerageMode: "auto",
    brokerageManual: 0,
    brokerageVat: true,
    cleaning: 18,
    moving: 35,
    internet: 3,
    essentials: 30,
    includeFirst: true,
    buffer: false
  };

  var COST_NUM_KEYS = ["deposit", "rent", "maintenance", "brokerageManual", "cleaning", "moving", "internet", "essentials"];

  /* ---------------------------------------------------------
     유틸
     --------------------------------------------------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function clampNum(v) {
    var n = parseFloat(v);
    if (!isFinite(n) || n < 0) n = 0;
    if (n > 999999) n = 999999;
    return Math.round(n * 100) / 100;
  }

  function wonFromMan(man) { return Math.round((Number(man) || 0) * 10000); }

  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function formatDateKR(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    if (!m) return formatDateKR(todayISO());
    return Number(m[1]) + "년 " + Number(m[2]) + "월 " + Number(m[3]) + "일";
  }

  /* 원 단위 → "1억 2,340만 원" / "1,176만 6,000원" */
  function formatWon(won) {
    won = Math.round(Number(won) || 0);
    if (won === 0) return "0원";
    var neg = won < 0;
    if (neg) won = -won;
    var eok = Math.floor(won / 100000000);
    var man = Math.floor((won % 100000000) / 10000);
    var rest = won % 10000;
    var out = "";
    if (eok > 0) out += eok.toLocaleString("ko-KR") + "억 ";
    if (man > 0) out += man.toLocaleString("ko-KR") + "만 ";
    if (rest > 0) out += rest.toLocaleString("ko-KR") + "원";
    else if (out) out += "원";
    return (neg ? "-" : "") + out.trim();
  }

  function toNum(v) {
    var n = Number(v);
    return isFinite(n) ? n : 0;
  }

  /* ---------------------------------------------------------
     법정 중개보수 상한 — 공인중개사법 시행규칙 제20조·별표 1
       주택 임대차(2026. 8. 28. 시행, 요율 숫자 동일)
       5천만 미만 0.5% 한도 20만 / 5천만~1억 0.4% 한도 30만
       1억~6억 0.3% / 6억~12억 0.4% / 12억~15억 0.5% / 15억 이상 0.6%
       월세 거래금액 = 보증금 + 월세×100, 5천만 미만이면 보증금 + 월세×70
     --------------------------------------------------------- */
  var BROKER_BRACKETS = [
    { upTo: 50000000, rate: 0.005, cap: 200000, label: "5천만 원 미만" },
    { upTo: 100000000, rate: 0.004, cap: 300000, label: "5천만~1억 원 미만" },
    { upTo: 600000000, rate: 0.003, cap: null, label: "1억~6억 원 미만" },
    { upTo: 1200000000, rate: 0.004, cap: null, label: "6억~12억 원 미만" },
    { upTo: 1500000000, rate: 0.005, cap: null, label: "12억~15억 원 미만" },
    { upTo: Infinity, rate: 0.006, cap: null, label: "15억 원 이상" }
  ];

  function calcBrokerage(depositWon, rentWon) {
    depositWon = Math.max(0, Math.round(depositWon));
    rentWon = Math.max(0, Math.round(rentWon));
    var trade, used70 = false, mode = "deposit";
    if (rentWon > 0) {
      trade = depositWon + rentWon * 100;
      mode = "x100";
      if (trade < 50000000) {
        trade = depositWon + rentWon * 70;
        used70 = true;
        mode = "x70";
      }
    } else {
      trade = depositWon;
      mode = "jeonse";
    }
    var b = BROKER_BRACKETS[BROKER_BRACKETS.length - 1];
    for (var i = 0; i < BROKER_BRACKETS.length; i++) {
      if (trade < BROKER_BRACKETS[i].upTo) { b = BROKER_BRACKETS[i]; break; }
    }
    var raw = Math.round(trade * b.rate);
    var capApplied = false;
    var fee = raw;
    if (b.cap != null && raw > b.cap) { fee = b.cap; capApplied = true; }
    return {
      trade: trade, rate: b.rate, cap: b.cap, label: b.label,
      raw: raw, fee: fee, capApplied: capApplied, used70: used70, mode: mode
    };
  }

  /* ---------------------------------------------------------
     상태
     --------------------------------------------------------- */
  function makeDefaults() {
    var cost = {};
    COST_NUM_KEYS.concat(["brokerageVat", "includeFirst", "buffer"]).forEach(function (k) { cost[k] = COST_DEFAULTS[k]; });
    cost.dealType = COST_DEFAULTS.dealType;
    cost.brokerageMode = COST_DEFAULTS.brokerageMode;

    var contract = {};
    CONTRACT_ITEMS.forEach(function (it) { contract[it.id] = false; });

    var moveIn = {};
    MOVEIN_ITEMS.forEach(function (it) { moveIn[it.id] = { checked: false, defect: false, memo: "" }; });

    var included = {}, texts = {};
    CLAUSES.forEach(function (c) { included[c.id] = c.defaultOn; texts[c.id] = c.text; });

    return {
      tab: "cost",
      cost: cost,
      contract: contract,
      moveIn: moveIn,
      msg: { recipient: "landlord", address: "", date: todayISO(), sender: "" },
      clauses: { included: included, texts: texts }
    };
  }

  function loadState() {
    var base = makeDefaults();
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"); } catch (e) { saved = null; }
    if (!saved || typeof saved !== "object") return base;

    if (saved.cost && typeof saved.cost === "object") {
      COST_NUM_KEYS.forEach(function (k) { if (typeof saved.cost[k] === "number") base.cost[k] = clampNum(saved.cost[k]); });
      ["brokerageVat", "includeFirst", "buffer"].forEach(function (k) { if (typeof saved.cost[k] === "boolean") base.cost[k] = saved.cost[k]; });
      if (saved.cost.dealType === "jeonse" || saved.cost.dealType === "monthly") base.cost.dealType = saved.cost.dealType;
      if (saved.cost.brokerageMode === "auto" || saved.cost.brokerageMode === "manual") base.cost.brokerageMode = saved.cost.brokerageMode;
    }
    if (saved.contract && typeof saved.contract === "object") {
      CONTRACT_ITEMS.forEach(function (it) { if (saved.contract[it.id] === true) base.contract[it.id] = true; });
    }
    if (saved.moveIn && typeof saved.moveIn === "object") {
      MOVEIN_ITEMS.forEach(function (it) {
        var s = saved.moveIn[it.id];
        if (s && typeof s === "object") {
          base.moveIn[it.id] = {
            checked: !!s.checked,
            defect: !!s.defect && !!s.checked,
            memo: typeof s.memo === "string" ? s.memo.slice(0, 200) : ""
          };
        }
      });
    }
    if (saved.msg && typeof saved.msg === "object") {
      if (saved.msg.recipient === "agent" || saved.msg.recipient === "landlord") base.msg.recipient = saved.msg.recipient;
      if (typeof saved.msg.address === "string") base.msg.address = saved.msg.address.slice(0, 80);
      if (typeof saved.msg.sender === "string") base.msg.sender = saved.msg.sender.slice(0, 30);
      if (typeof saved.msg.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(saved.msg.date)) base.msg.date = saved.msg.date;
    }
    if (saved.clauses && typeof saved.clauses === "object") {
      if (saved.clauses.included && typeof saved.clauses.included === "object") {
        CLAUSES.forEach(function (c) { if (typeof saved.clauses.included[c.id] === "boolean") base.clauses.included[c.id] = saved.clauses.included[c.id]; });
      }
      if (saved.clauses.texts && typeof saved.clauses.texts === "object") {
        CLAUSES.forEach(function (c) {
          if (typeof saved.clauses.texts[c.id] === "string" && saved.clauses.texts[c.id].trim()) {
            base.clauses.texts[c.id] = saved.clauses.texts[c.id].slice(0, 2000);
          }
        });
      }
    }
    if (["cost", "check", "clauses"].indexOf(saved.tab) !== -1) base.tab = saved.tab;
    return base;
  }

  var state = loadState();

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* 저장 불가 브라우저면 무시 */ }
  }

  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    // 강제 리플로우 후 표시 클래스
    void el.offsetWidth;
    el.classList.add("is-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove("is-show");
      setTimeout(function () { el.hidden = true; }, 220);
    }, 2200);
  }

  function copyToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-1000px";
    ta.style.left = "0";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  function copyWithFeedback(btn, text, okMessage) {
    if (!text) { toast("복사할 내용이 없습니다."); return; }
    var original = btn.dataset.label || btn.textContent;
    btn.dataset.label = original;
    copyToClipboard(text).then(function (ok) {
      if (!ok) {
        toast("복사에 실패했습니다. 내용을 직접 선택해 복사해 주세요.");
        return;
      }
      toast(okMessage || "클립보드에 복사했습니다.");
      btn.textContent = "복사됨";
      btn.classList.add("is-copied");
      clearTimeout(btn._copyTimer);
      btn._copyTimer = setTimeout(function () {
        btn.textContent = original;
        btn.classList.remove("is-copied");
      }, 1600);
    });
  }

  /* ---------------------------------------------------------
     01 초기비용 계산기
     --------------------------------------------------------- */
  var costForm = $("#cost-form");

  function syncCostInputs() {
    var c = state.cost;
    $$('input[name="dealType"]', costForm).forEach(function (r) { r.checked = (r.value === c.dealType); });
    $$('input[name="brokerageMode"]', costForm).forEach(function (r) { r.checked = (r.value === c.brokerageMode); });
    COST_NUM_KEYS.forEach(function (k) {
      var input = $('[data-field="' + k + '"]', costForm);
      if (input) input.value = c[k];
    });
    $('[data-field="brokerageVat"]', costForm).checked = !!c.brokerageVat;
    $('[data-field="includeFirst"]', costForm).checked = !!c.includeFirst;
    $('[data-field="buffer"]', costForm).checked = !!c.buffer;
    syncDealTypeUI();
  }

  function syncDealTypeUI() {
    var isJeonse = state.cost.dealType === "jeonse";
    $("#row-rent").hidden = isJeonse;
    $("#cost-deposit-label").textContent = isJeonse ? "전세금 (보증금)" : "보증금";
    $("#cost-deposit-hint").textContent = isJeonse
      ? "전세 계약이면 전세금 전액을 적으세요."
      : "월세 계약이면 보증금을 적으세요. 월세가 없으면 전세로 바꿔 주세요.";
    $("#row-broker-manual").hidden = state.cost.brokerageMode !== "manual";
    $("#first-month-label").textContent = isJeonse ? "첫 달 관리비 포함" : "첫 달 월세·관리비 포함";
  }

  function readCostForm() {
    var c = state.cost;
    var dt = $('input[name="dealType"]:checked', costForm);
    c.dealType = dt ? dt.value : "monthly";
    var bm = $('input[name="brokerageMode"]:checked', costForm);
    c.brokerageMode = bm ? bm.value : "auto";
    COST_NUM_KEYS.forEach(function (k) {
      var input = $('[data-field="' + k + '"]', costForm);
      c[k] = input ? clampNum(input.value) : 0;
    });
    c.brokerageVat = $('[data-field="brokerageVat"]', costForm).checked;
    c.includeFirst = $('[data-field="includeFirst"]', costForm).checked;
    c.buffer = $('[data-field="buffer"]', costForm).checked;
  }

  function updatePresetStates() {
    $$(".chip[data-preset]", costForm).forEach(function (btn) {
      var group = btn.dataset.preset;
      var val = Number(btn.dataset.value);
      btn.classList.toggle("is-active", Number(state.cost[group]) === val);
    });
  }

  function computeCost() {
    var c = state.cost;
    var isJeonse = c.dealType === "jeonse";
    var depositWon = wonFromMan(c.deposit);
    var rentWon = isJeonse ? 0 : wonFromMan(c.rent);
    var maintWon = wonFromMan(c.maintenance);

    var brok = calcBrokerage(depositWon, rentWon);
    var feeWon = c.brokerageMode === "auto" ? brok.fee : wonFromMan(c.brokerageManual);
    var vatWon = c.brokerageVat ? Math.round(feeWon * 0.1) : 0;
    var brokerageTotal = feeWon + vatWon;

    var firstMonthWon = c.includeFirst ? (rentWon + maintWon) : 0;
    var cleaningWon = wonFromMan(c.cleaning);
    var movingWon = wonFromMan(c.moving);
    var internetWon = wonFromMan(c.internet);
    var essentialsWon = wonFromMan(c.essentials);

    var base = depositWon + firstMonthWon + brokerageTotal + cleaningWon + movingWon + internetWon + essentialsWon;
    var nonDeposit = base - depositWon;
    var bufferWon = c.buffer ? Math.round(nonDeposit * 0.1) : 0;
    var total = base + bufferWon;
    var monthlyWon = rentWon + maintWon;

    return {
      isJeonse: isJeonse, depositWon: depositWon, rentWon: rentWon, maintWon: maintWon,
      brok: brok, feeWon: feeWon, vatWon: vatWon, brokerageTotal: brokerageTotal,
      firstMonthWon: firstMonthWon, cleaningWon: cleaningWon, movingWon: movingWon,
      internetWon: internetWon, essentialsWon: essentialsWon,
      bufferWon: bufferWon, total: total, actualCost: total - depositWon, monthlyWon: monthlyWon
    };
  }

  function renderCost() {
    var c = state.cost;
    var r = computeCost();
    var b = r.brok;

    // 영수증
    $("#res-total").textContent = formatWon(r.total);
    if (r.total === 0) {
      $("#res-sub").textContent = "보증금·월세를 입력하면 통장에서 나갈 금액을 계산합니다.";
    } else {
      var depName = r.isJeonse ? "전세금" : "보증금";
      $("#res-sub").textContent = "이 중 퇴거 시 돌려받는 " + depName + " " + formatWon(r.depositWon) + " · 실제로 나가는 비용 " + formatWon(r.actualCost);
    }

    var lines = [];
    lines.push({ label: r.isJeonse ? "전세금" : "보증금", tag: "퇴거 시 반환", value: r.depositWon });

    if (!r.isJeonse && c.includeFirst && r.rentWon > 0) lines.push({ label: "첫 달 월세", value: r.rentWon });
    if (c.includeFirst && r.maintWon > 0) lines.push({ label: "첫 달 관리비", value: r.maintWon });

    lines.push({
      label: c.brokerageMode === "auto" ? "중개보수 (법정 상한)" : "중개보수 (직접 입력)",
      value: r.brokerageTotal
    });
    if (r.cleaningWon > 0) lines.push({ label: "입주청소", value: r.cleaningWon });
    if (r.movingWon > 0) lines.push({ label: "이사비", value: r.movingWon });
    if (r.internetWon > 0) lines.push({ label: "인터넷 설치비", value: r.internetWon });
    if (r.essentialsWon > 0) lines.push({ label: "생필품·가전 초기 세팅", value: r.essentialsWon });
    if (r.bufferWon > 0) lines.push({ label: "예비비 10%", value: r.bufferWon });

    $("#res-breakdown").innerHTML = lines.map(function (ln) {
      return '<div class="rline"><dt>' + esc(ln.label) +
        (ln.tag ? ' <span class="row-tag">' + esc(ln.tag) + "</span>" : "") +
        "</dt><dd>" + esc(formatWon(ln.value)) + "</dd></div>";
    }).join("");

    $("#res-monthly").textContent = formatWon(r.monthlyWon);
    var monthlySub = $(".receipt-monthly small");
    if (monthlySub) monthlySub.textContent = r.isJeonse ? "관리비" : "월세 + 관리비";

    // 중개보수 설명
    var note = "";
    if (r.depositWon <= 0 && r.rentWon <= 0) {
      note = "보증금·월세를 입력하면 공인중개사법 시행규칙 별표 1의 주택 임대차 상한요율로 중개보수 상한을 계산합니다.";
    } else if (c.brokerageMode === "auto") {
      var tradeStr = formatWon(b.trade);
      var formula;
      if (b.mode === "jeonse") formula = "전세금 " + tradeStr;
      else if (b.used70) formula = "보증금 " + formatWon(r.depositWon) + " + 월세 " + formatWon(r.rentWon) + "×70 (5천만 원 미만 재계산) = " + tradeStr;
      else formula = "보증금 " + formatWon(r.depositWon) + " + 월세 " + formatWon(r.rentWon) + "×100 = " + tradeStr;
      var rateStr = (b.rate * 100).toFixed(1).replace(/\.0$/, "") + "%";
      var calcStr = formula + " × " + rateStr + " = " + formatWon(b.raw);
      if (b.capApplied) calcStr += " → 한도액 " + formatWon(b.cap) + " 적용";
      else if (b.cap != null) calcStr += " (한도액 " + formatWon(b.cap) + ")";
      calcStr += ".";
      calcStr += c.brokerageVat ? " VAT 10% " + formatWon(r.vatWon) + " 포함." : " VAT 별도.";
      note = calcStr;
    } else {
      note = "직접 입력한 중개보수입니다. 법정 상한은 " + formatWon(b.fee) + "입니다." +
        (c.brokerageVat ? " VAT 10% " + formatWon(r.vatWon) + " 포함." : " VAT 별도.");
    }
    $("#res-brokerage-note").textContent = note;

    // 경고 (직접 입력이 법정 상한 초과)
    var warn = $("#res-warning");
    if (c.brokerageMode === "manual" && b.fee > 0 && r.feeWon > b.fee) {
      warn.hidden = false;
      warn.textContent = "입력한 중개보수(" + formatWon(r.feeWon) + ")가 법정 상한(" + formatWon(b.fee) + ")을 넘습니다. 상한을 초과한 중개보수는 청구할 수 없습니다.";
    } else {
      warn.hidden = true;
      warn.textContent = "";
    }

    // 폼 안의 중개보수 안내 박스
    var infoMain, infoSub;
    if (c.brokerageMode === "auto") {
      infoMain = "법정 중개보수 상한 " + formatWon(b.fee) + (b.capApplied ? " (한도액 적용)" : "") + " · VAT 별도";
    } else {
      infoMain = "직접 입력 " + formatWon(r.feeWon) + " · 법정 상한 " + formatWon(b.fee) + " · VAT 별도";
    }
    if (r.depositWon <= 0 && r.rentWon <= 0) {
      infoSub = "보증금" + (r.isJeonse ? "만" : "·월세") + "을 입력하면 거래금액과 상한요율을 계산합니다.";
    } else {
      var f;
      if (b.mode === "jeonse") f = "거래금액 = 전세금 " + formatWon(b.trade);
      else if (b.used70) f = "거래금액 " + formatWon(b.trade) + " = 보증금 " + formatWon(r.depositWon) + " + 월세×70 (5천만 원 미만 재계산)";
      else f = "거래금액 " + formatWon(b.trade) + " = 보증금 " + formatWon(r.depositWon) + " + 월세×100";
      f += " · 상한요율 " + (b.rate * 100).toFixed(1).replace(/\.0$/, "") + "% · 구간 " + b.label;
      if (b.cap != null) f += " · 한도액 " + formatWon(b.cap);
      infoSub = f + ".";
    }
    $("#broker-info-main").textContent = infoMain;
    $("#broker-info-sub").textContent = infoSub;

    updatePresetStates();
  }

  function onCostInput() {
    readCostForm();
    syncDealTypeUI();
    renderCost();
    saveState();
  }

  /* ---------------------------------------------------------
     02 체크리스트
     --------------------------------------------------------- */
  var listContract = $("#list-contract");
  var listMovein = $("#list-movein");

  function buildContractList() {
    var html = CONTRACT_ITEMS.map(function (it) {
      return '<li class="check-item" data-row="' + it.id + '">' +
        '<div class="check-row">' +
        '<input class="check-box" type="checkbox" id="chk-' + it.id + '" data-check="contract" data-item-id="' + it.id + '">' +
        '<label class="check-text" for="chk-' + it.id + '">' +
        '<span class="check-title">' + esc(it.title) + "</span>" +
        '<span class="check-hint">' + esc(it.hint) + "</span>" +
        "</label></div></li>";
    }).join("");
    listContract.innerHTML = html;
  }

  function buildMoveinList() {
    var html = MOVEIN_ITEMS.map(function (it) {
      return '<li class="check-item" data-row="' + it.id + '">' +
        '<div class="check-row">' +
        '<input class="check-box" type="checkbox" id="chk-' + it.id + '" data-check="moveIn" data-item-id="' + it.id + '">' +
        '<label class="check-text" for="chk-' + it.id + '">' +
        '<span class="check-title">' + esc(it.title) + "</span>" +
        '<span class="check-hint">' + esc(it.hint) + "</span>" +
        "</label>" +
        '<button type="button" class="defect-btn" data-defect data-item-id="' + it.id + '" aria-pressed="false" aria-label="' + esc(it.title) + ' 하자로 표시">하자</button>' +
        "</div>" +
        '<div class="memo-row" hidden>' +
        '<input class="memo-input" type="text" data-memo data-item-id="' + it.id + '" maxlength="120" placeholder="하자 내용 메모 — 예) 창틀 실리콘 벌어짐, 비 올 때 누수 우려" aria-label="' + esc(it.title) + ' 하자 메모">' +
        "</div></li>";
    }).join("");
    listMovein.innerHTML = html;
  }

  function syncContractRow(id) {
    var li = listContract.querySelector('[data-row="' + id + '"]');
    if (!li) return;
    var checked = !!state.contract[id];
    li.classList.toggle("is-checked", checked);
    var cb = li.querySelector('input[data-check="contract"]');
    if (cb) cb.checked = checked;
  }

  function syncMoveInRow(id) {
    var li = listMovein.querySelector('[data-row="' + id + '"]');
    if (!li) return;
    var s = state.moveIn[id];
    li.classList.toggle("is-checked", !!s.checked);
    li.classList.toggle("is-defect", !!s.defect);
    var cb = li.querySelector('input[data-check="moveIn"]');
    if (cb) cb.checked = !!s.checked;
    var btn = li.querySelector("[data-defect]");
    if (btn) btn.setAttribute("aria-pressed", s.defect ? "true" : "false");
    var memoRow = li.querySelector(".memo-row");
    if (memoRow) memoRow.hidden = !s.defect;
    var memoInput = li.querySelector("[data-memo]");
    if (memoInput && memoInput.value !== s.memo) memoInput.value = s.memo;
  }

  function paintChecklist() {
    CONTRACT_ITEMS.forEach(function (it) { syncContractRow(it.id); });
    MOVEIN_ITEMS.forEach(function (it) { syncMoveInRow(it.id); });
    updateCheckCounts();
  }

  function updateCheckCounts() {
    var cTotal = CONTRACT_ITEMS.length;
    var cDone = CONTRACT_ITEMS.filter(function (it) { return !!state.contract[it.id]; }).length;
    var mTotal = MOVEIN_ITEMS.length;
    var mDone = 0, defects = 0;
    MOVEIN_ITEMS.forEach(function (it) {
      var s = state.moveIn[it.id];
      if (s.checked) mDone++;
      if (s.defect) defects++;
    });

    $("#count-contract").textContent = cDone + " / " + cTotal;
    $("#meter-contract").style.width = (cTotal ? Math.round(cDone / cTotal * 100) : 0) + "%";
    $("#count-movein").textContent = mDone + " / " + mTotal + (defects ? " · 하자 " + defects : "");
    $("#meter-movein").style.width = (mTotal ? Math.round(mDone / mTotal * 100) : 0) + "%";
    return { cDone: cDone, mDone: mDone, defects: defects };
  }

  /* ---------- 하자 확인 문자 ---------- */
  function buildMessage() {
    var defects = MOVEIN_ITEMS.filter(function (it) { return state.moveIn[it.id].defect; });
    if (!defects.length) return "";

    var msg = state.msg;
    var lines = [];
    lines.push("[입주 하자 확인]");
    if (msg.address.trim()) lines.push("주소: " + msg.address.trim());
    lines.push("점검일: " + formatDateKR(msg.date));
    lines.push("");
    lines.push(msg.recipient === "agent" ? "부동산 담당자님, 안녕하세요." : "집주인님, 안녕하세요.");
    lines.push("입주 당일 집 상태를 점검하고 아래 하자·특이사항을 기록했습니다.");
    lines.push("");
    defects.forEach(function (it, i) {
      var memo = (state.moveIn[it.id].memo || "").trim();
      lines.push((i + 1) + ". " + it.title + (memo ? " — " + memo : ""));
    });
    lines.push("");
    var okCount = MOVEIN_ITEMS.filter(function (it) { return state.moveIn[it.id].checked && !state.moveIn[it.id].defect; }).length;
    if (okCount > 0) {
      lines.push("그 외 점검 항목 " + okCount + "개는 이상 없음을 확인했습니다.");
      lines.push("");
    }
    lines.push("해당 부위는 사진 촬영해 두었습니다. 입주 전 상태 기준으로 기록한 사항이니 수선·조치 가능 여부를 회신 부탁드립니다.");
    lines.push("감사합니다.");
    if (msg.sender.trim()) lines.push("- " + msg.sender.trim());
    return lines.join("\n");
  }

  function renderMessage() {
    var text = buildMessage();
    var preview = $("#msg-preview");
    var empty = $("#msg-empty");
    var count = $("#msg-count");
    var copyBtn = $("#btn-copy-msg");
    var sms = $("#btn-sms");

    if (!text) {
      preview.hidden = true;
      preview.value = "";
      empty.hidden = false;
      count.textContent = "0자";
      copyBtn.disabled = true;
      sms.hidden = true;
      sms.setAttribute("href", "#");
      return;
    }
    preview.hidden = false;
    empty.hidden = true;
    preview.value = text;
    count.textContent = text.length + "자";
    copyBtn.disabled = false;

    var isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    sms.hidden = false;
    sms.setAttribute("href", "sms:" + (isIOS ? "&" : "?") + "body=" + encodeURIComponent(text));
  }

  function syncMsgInputs() {
    $("#msg-recipient").value = state.msg.recipient;
    $("#msg-address").value = state.msg.address;
    $("#msg-date").value = state.msg.date || todayISO();
    $("#msg-sender").value = state.msg.sender;
  }

  /* ---------------------------------------------------------
     03 계약서 특약
     --------------------------------------------------------- */
  var clauseList = $("#clause-list");

  function buildClauseList() {
    var html = CLAUSES.map(function (c) {
      return '<article class="clause" data-clause="' + c.id + '">' +
        '<header class="clause-head">' +
        '<label class="clause-toggle"><input type="checkbox" data-clause-toggle data-clause-id="' + c.id + '"><span>포함</span></label>' +
        '<h3 class="clause-title"><span class="clause-no">' + esc(c.no) + "</span>" + esc(c.title) + "</h3>" +
        '<span class="clause-tag' + (c.optional ? " is-optional" : "") + '">' + esc(c.tag) + "</span>" +
        "</header>" +
        '<div class="clause-text" contenteditable="true" spellcheck="false" role="textbox" aria-multiline="true" aria-label="' + esc(c.title) + ' 특약 문구" data-clause-text data-clause-id="' + c.id + '"></div>' +
        '<div class="clause-foot">' +
        '<span class="clause-edit-hint">문구를 눌러 직접 고칠 수 있습니다.</span>' +
        '<button type="button" class="btn btn-outline btn-sm" data-copy-clause data-clause-id="' + c.id + '">이 특약만 복사</button>' +
        "</div></article>";
    }).join("");
    clauseList.innerHTML = html;

    CLAUSES.forEach(function (c) {
      var el = clauseList.querySelector('[data-clause="' + c.id + '"]');
      var textEl = el.querySelector("[data-clause-text]");
      var toggle = el.querySelector("[data-clause-toggle]");
      textEl.textContent = state.clauses.texts[c.id];
      toggle.checked = !!state.clauses.included[c.id];
      el.classList.toggle("is-included", !!state.clauses.included[c.id]);
      el.classList.toggle("is-excluded", !state.clauses.included[c.id]);
    });
  }

  function selectedClauses() {
    return CLAUSES.filter(function (c) { return !!state.clauses.included[c.id]; });
  }

  function buildClauseBundle() {
    var list = selectedClauses();
    if (!list.length) return "";
    var parts = ["[계약서 특약사항]"];
    list.forEach(function (c, i) {
      var text = String(state.clauses.texts[c.id] || "").replace(/\u00A0/g, " ").trim();
      parts.push("");
      parts.push((i + 1) + ". " + c.title);
      parts.push(text);
    });
    return parts.join("\n");
  }

  function updateClauseSide() {
    var list = selectedClauses();
    $("#clause-count").textContent = list.length;
    var bundle = buildClauseBundle();
    var preview = $("#clause-preview");
    preview.textContent = bundle || "포함할 특약을 체크하면 여기에 복사될 문안이 나타납니다.";
    var btn = $("#btn-copy-clauses");
    btn.disabled = list.length === 0;
  }

  /* ---------------------------------------------------------
     전환 영역 (config.js)
     --------------------------------------------------------- */
  function renderConfig() {
    var kit = CONFIG.paidKit || {};
    var kitBadge = $("#kit-status-badge");
    var kitName = $("#kit-name");
    var kitSummary = $("#kit-summary");
    var kitItems = $("#kit-items");
    var kitCta = $("#kit-cta");
    var kitCtaSoon = $("#kit-cta-soon");
    var kitCtaNote = $("#kit-cta-note");
    var inlineSummary = $("#inline-kit-summary");
    var inlineLink = $(".inline-kit .text-link");

    if (kitName && kit.name) kitName.textContent = kit.name;
    if (kitSummary) kitSummary.textContent = kit.summary || "";
    if (kitItems && Array.isArray(kit.items)) {
      kitItems.innerHTML = kit.items.map(function (it) {
        return '<li><span class="kit-no">' + esc(it.no) + '</span><div><strong>' + esc(it.title) + '</strong><span>' + esc(it.desc) + "</span></div></li>";
      }).join("");
    }
    var kitLive = kit.status === "live" && kit.url;
    if (kitBadge) kitBadge.textContent = kitLive ? "판매 중" : (kit.priceLabel || "출시 준비 중");
    if (kitLive) {
      kitCta.href = kit.url;
      kitCta.textContent = "키트 보러 가기";
      kitCta.setAttribute("target", "_blank");
      kitCta.setAttribute("rel", "noopener");
      kitCta.hidden = false;
      kitCtaSoon.hidden = true;
      kitCtaNote.textContent = "판매 페이지(크몽·Gumroad)로 이동합니다.";
    } else {
      kitCta.hidden = true;
      kitCtaSoon.hidden = false;
      kitCtaNote.textContent = "판매가 열리면 이 자리에서 크몽·Gumroad 링크로 바로 이동합니다.";
    }
    if (inlineSummary && kit.summary) inlineSummary.textContent = kit.summary;
    if (inlineLink) {
      if (kitLive) {
        inlineLink.href = kit.url;
        inlineLink.textContent = "키트 보러 가기 →";
        inlineLink.setAttribute("target", "_blank");
        inlineLink.setAttribute("rel", "noopener");
      } else {
        inlineLink.href = "#more";
        inlineLink.textContent = "키트 구성 보기 →";
      }
    }

    var partnerList = $("#partner-list");
    if (partnerList && Array.isArray(CONFIG.partners)) {
      partnerList.innerHTML = CONFIG.partners.map(function (p) {
        var live = p.status === "live" && p.url;
        var cta = live
          ? '<a class="partner-cta" href="' + esc(p.url) + '" target="_blank" rel="sponsored noopener" data-partner="' + esc(p.id) + '">' + esc(p.ctaLabel || "보기") + "</a>"
          : '<span class="partner-cta is-soon" data-partner="' + esc(p.id) + '" aria-disabled="true">' + esc(p.note || "준비 중") + "</span>";
        return '<article class="partner-card">' +
          "<div>" +
          '<p class="partner-kicker">' + esc(p.kicker || "") + "</p>" +
          "<h4>" + esc(p.title || "") + "</h4>" +
          "<p>" + esc(p.desc || "") + "</p>" +
          "</div>" + cta + "</article>";
      }).join("");
    }

    var disclosure = $("#disclosure");
    if (disclosure && CONFIG.disclosure) disclosure.textContent = CONFIG.disclosure;
  }

  /* ---------------------------------------------------------
     탭
     --------------------------------------------------------- */
  var TAB_NAMES = ["cost", "check", "clauses"];
  var tabButtons = $$(".tab");

  function activateTab(name, opts) {
    opts = opts || {};
    if (TAB_NAMES.indexOf(name) === -1) name = "cost";
    state.tab = name;

    tabButtons.forEach(function (btn) {
      var on = btn.dataset.tab === name;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
      btn.tabIndex = on ? 0 : -1;
    });
    TAB_NAMES.forEach(function (n) {
      var panel = document.getElementById("panel-" + n);
      if (!panel) return;
      var on = n === name;
      panel.hidden = !on;
      panel.classList.toggle("is-active", on);
    });

    if (opts.updateHash !== false) {
      try { history.replaceState(null, "", "#" + name); } catch (e) { /* ignore */ }
    }
    if (opts.focus) {
      var activeBtn = tabButtons.filter(function (b) { return b.dataset.tab === name; })[0];
      if (activeBtn) activeBtn.focus();
    }
    if (opts.scroll) {
      var panelEl = document.getElementById("panel-" + name);
      if (panelEl) panelEl.scrollIntoView({ behavior: opts.instant ? "auto" : "smooth", block: "start" });
    }
    saveState();
  }

  /* ---------------------------------------------------------
     이벤트 연결
     --------------------------------------------------------- */
  function bindEvents() {
    // 탭
    tabButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        activateTab(btn.dataset.tab, { scroll: true });
      });
      btn.addEventListener("keydown", function (e) {
        var idx = TAB_NAMES.indexOf(btn.dataset.tab);
        var next = null;
        if (e.key === "ArrowRight") next = TAB_NAMES[(idx + 1) % TAB_NAMES.length];
        if (e.key === "ArrowLeft") next = TAB_NAMES[(idx - 1 + TAB_NAMES.length) % TAB_NAMES.length];
        if (e.key === "Home") next = TAB_NAMES[0];
        if (e.key === "End") next = TAB_NAMES[TAB_NAMES.length - 1];
        if (next) {
          e.preventDefault();
          activateTab(next, { focus: true, scroll: false });
        }
      });
    });

    window.addEventListener("hashchange", function () {
      var h = (location.hash || "").replace("#", "");
      if (TAB_NAMES.indexOf(h) !== -1 && state.tab !== h) activateTab(h, { updateHash: false, scroll: false });
    });

    // 계산기 입력
    costForm.addEventListener("input", function (e) {
      var t = e.target;
      if (t.matches("[data-field]") || t.name === "dealType" || t.name === "brokerageMode") onCostInput();
    });
    costForm.addEventListener("change", function (e) {
      var t = e.target;
      if (t.matches("[data-field]") || t.name === "dealType" || t.name === "brokerageMode") onCostInput();
    });
    costForm.addEventListener("submit", function (e) { e.preventDefault(); });

    costForm.addEventListener("click", function (e) {
      var chip = e.target.closest(".chip[data-preset]");
      if (!chip) return;
      var group = chip.dataset.preset;
      var val = Number(chip.dataset.value);
      var input = costForm.querySelector('[data-field="' + group + '"]');
      if (input) input.value = val;
      onCostInput();
    });

    $("#btn-reset-cost").addEventListener("click", function () {
      var c = state.cost;
      Object.keys(COST_DEFAULTS).forEach(function (k) { c[k] = COST_DEFAULTS[k]; });
      syncCostInputs();
      renderCost();
      saveState();
      toast("초기비용 입력을 기본값으로 되돌렸습니다.");
    });

    $("#btn-copy-summary").addEventListener("click", function () {
      var c = state.cost;
      var r = computeCost();
      var b = r.brok;
      var lines = ["[자취·이사 초기비용 계산 요약]"];
      lines.push("· 계약 유형: " + (r.isJeonse ? "전세" : "월세"));
      lines.push("· " + (r.isJeonse ? "전세금" : "보증금") + ": " + formatWon(r.depositWon));
      if (!r.isJeonse) lines.push("· 월세: " + formatWon(r.rentWon) + " / 관리비: " + formatWon(r.maintWon));
      else lines.push("· 관리비: " + formatWon(r.maintWon));
      lines.push("· 중개보수(" + (c.brokerageMode === "auto" ? "법정 상한" : "직접 입력") + (c.brokerageVat ? ", VAT 포함" : ", VAT 별도") + "): " + formatWon(r.brokerageTotal));
      if (c.includeFirst && r.firstMonthWon > 0) lines.push("· 첫 달 월세·관리비: " + formatWon(r.firstMonthWon));
      if (r.cleaningWon > 0) lines.push("· 입주청소: " + formatWon(r.cleaningWon));
      if (r.movingWon > 0) lines.push("· 이사비: " + formatWon(r.movingWon));
      if (r.internetWon > 0) lines.push("· 인터넷 설치비: " + formatWon(r.internetWon));
      if (r.essentialsWon > 0) lines.push("· 생필품·가전 초기 세팅: " + formatWon(r.essentialsWon));
      if (r.bufferWon > 0) lines.push("· 예비비 10%: " + formatWon(r.bufferWon));
      lines.push("");
      lines.push("→ 지금 통장에 있어야 할 현금: " + formatWon(r.total));
      lines.push("   (퇴거 시 반환 " + (r.isJeonse ? "전세금" : "보증금") + " " + formatWon(r.depositWon) + " · 실제 지출 " + formatWon(r.actualCost) + ")");
      lines.push("→ 입주 후 매월 주거비: " + formatWon(r.monthlyWon));
      if (c.brokerageMode === "auto") {
        lines.push("");
        lines.push("※ 중개보수 상한: 공인중개사법 시행규칙 별표 1(주택 임대차) 기준" +
          (b.capApplied ? " · 한도액 적용" : "") + " · 법정 상한은 VAT 별도");
      }
      copyWithFeedback(this, lines.join("\n"), "계산 내역을 복사했습니다.");
    });

    // 체크리스트 — 계약 전
    listContract.addEventListener("change", function (e) {
      var cb = e.target.closest('input[data-check="contract"]');
      if (!cb) return;
      var id = cb.dataset.itemId;
      state.contract[id] = cb.checked;
      syncContractRow(id);
      updateCheckCounts();
      saveState();
    });

    $("#btn-all-contract").addEventListener("click", function () {
      CONTRACT_ITEMS.forEach(function (it) { state.contract[it.id] = true; });
      paintChecklist();
      saveState();
      toast("계약 전 확인 12개 항목을 모두 확인으로 표시했습니다.");
    });

    // 체크리스트 — 입주 당일
    listMovein.addEventListener("change", function (e) {
      var cb = e.target.closest('input[data-check="moveIn"]');
      if (!cb) return;
      var id = cb.dataset.itemId;
      var s = state.moveIn[id];
      s.checked = cb.checked;
      if (!cb.checked) s.defect = false;
      syncMoveInRow(id);
      updateCheckCounts();
      renderMessage();
      saveState();
    });

    listMovein.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-defect]");
      if (!btn) return;
      var id = btn.dataset.itemId;
      var s = state.moveIn[id];
      s.defect = !s.defect;
      if (s.defect) s.checked = true;
      syncMoveInRow(id);
      if (s.defect) {
        var memo = listMovein.querySelector('[data-memo][data-item-id="' + id + '"]');
        if (memo) memo.focus();
      }
      updateCheckCounts();
      renderMessage();
      saveState();
    });

    listMovein.addEventListener("input", function (e) {
      var memo = e.target.closest("[data-memo]");
      if (!memo) return;
      var id = memo.dataset.itemId;
      state.moveIn[id].memo = memo.value.slice(0, 120);
      renderMessage();
      saveState();
    });

    $("#btn-reset-check").addEventListener("click", function () {
      var any = CONTRACT_ITEMS.some(function (it) { return state.contract[it.id]; }) ||
        MOVEIN_ITEMS.some(function (it) { var s = state.moveIn[it.id]; return s.checked || s.defect || s.memo; });
      if (!any) { toast("지울 점검 내용이 없습니다."); return; }
      if (!window.confirm("입주 점검 체크와 하자 메모를 모두 지울까요?")) return;
      CONTRACT_ITEMS.forEach(function (it) { state.contract[it.id] = false; });
      MOVEIN_ITEMS.forEach(function (it) { state.moveIn[it.id] = { checked: false, defect: false, memo: "" }; });
      paintChecklist();
      // 메모 입력칸 비우기
      $$("[data-memo]", listMovein).forEach(function (el) { el.value = ""; });
      renderMessage();
      saveState();
      toast("점검 내용을 지웠습니다.");
    });

    // 문자 입력 필드
    $("#msg-recipient").addEventListener("change", function () {
      state.msg.recipient = this.value;
      renderMessage();
      saveState();
    });
    $("#msg-address").addEventListener("input", function () {
      state.msg.address = this.value.slice(0, 80);
      renderMessage();
      saveState();
    });
    $("#msg-date").addEventListener("change", function () {
      state.msg.date = this.value || todayISO();
      renderMessage();
      saveState();
    });
    $("#msg-sender").addEventListener("input", function () {
      state.msg.sender = this.value.slice(0, 30);
      renderMessage();
      saveState();
    });

    $("#btn-copy-msg").addEventListener("click", function () {
      var text = buildMessage();
      if (!text) return;
      copyWithFeedback(this, text, "하자 확인 문자를 복사했습니다. 문자 앱에서 붙여넣어 보내세요.");
    });

    // 특약
    clauseList.addEventListener("change", function (e) {
      var toggle = e.target.closest("[data-clause-toggle]");
      if (!toggle) return;
      var id = toggle.dataset.clauseId;
      state.clauses.included[id] = toggle.checked;
      var card = clauseList.querySelector('[data-clause="' + id + '"]');
      if (card) {
        card.classList.toggle("is-included", toggle.checked);
        card.classList.toggle("is-excluded", !toggle.checked);
      }
      updateClauseSide();
      saveState();
    });

    clauseList.addEventListener("input", function (e) {
      var el = e.target.closest("[data-clause-text]");
      if (!el) return;
      var id = el.dataset.clauseId;
      state.clauses.texts[id] = el.innerText.replace(/\u00A0/g, " ").replace(/\n{3,}/g, "\n\n").slice(0, 2000);
      updateClauseSide();
      saveState();
    });

    clauseList.addEventListener("paste", function (e) {
      var el = e.target.closest("[data-clause-text]");
      if (!el) return;
      e.preventDefault();
      var text = (e.clipboardData || window.clipboardData).getData("text/plain") || "";
      try { document.execCommand("insertText", false, text); }
      catch (err) { el.innerText = el.innerText; }
    });

    clauseList.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-copy-clause]");
      if (!btn) return;
      var id = btn.dataset.clauseId;
      var clause = CLAUSES.filter(function (c) { return c.id === id; })[0];
      var text = "[" + clause.title + "]\n" + String(state.clauses.texts[id] || "").replace(/\u00A0/g, " ").trim();
      copyWithFeedback(btn, text, "특약 문구를 복사했습니다.");
    });

    $("#btn-copy-clauses").addEventListener("click", function () {
      var bundle = buildClauseBundle();
      if (!bundle) { toast("먼저 포함할 특약을 체크해 주세요."); return; }
      copyWithFeedback(this, bundle, "선택한 특약 " + selectedClauses().length + "개를 복사했습니다.");
    });

    $("#btn-default-clauses").addEventListener("click", function () {
      CLAUSES.forEach(function (c) {
        state.clauses.included[c.id] = c.defaultOn;
        var card = clauseList.querySelector('[data-clause="' + c.id + '"]');
        if (card) {
          var toggle = card.querySelector("[data-clause-toggle]");
          if (toggle) toggle.checked = c.defaultOn;
          card.classList.toggle("is-included", c.defaultOn);
          card.classList.toggle("is-excluded", !c.defaultOn);
        }
      });
      updateClauseSide();
      saveState();
      toast("기본 8종 특약만 선택했습니다.");
    });

    $("#btn-reset-clause-text").addEventListener("click", function () {
      if (!window.confirm("수정한 특약 문구를 원래대로 되돌릴까요?")) return;
      CLAUSES.forEach(function (c) {
        state.clauses.texts[c.id] = c.text;
        var el = clauseList.querySelector('[data-clause-text][data-clause-id="' + c.id + '"]');
        if (el) el.textContent = c.text;
      });
      updateClauseSide();
      saveState();
      toast("특약 문구를 원래대로 되돌렸습니다.");
    });
  }

  /* ---------------------------------------------------------
     초기화
     --------------------------------------------------------- */
  function init() {
    buildContractList();
    buildMoveinList();
    buildClauseList();
    syncCostInputs();
    syncMsgInputs();
    paintChecklist();
    updateClauseSide();
    renderCost();
    renderMessage();
    renderConfig();

    bindEvents();

    var hash = (location.hash || "").replace("#", "");
    var initialTab = TAB_NAMES.indexOf(hash) !== -1 ? hash : (state.tab || "cost");
    activateTab(initialTab, { updateHash: false, scroll: false });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
