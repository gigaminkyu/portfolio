/* 업무 자동화 ROI 진단 — 계산·렌더링
   서버 없음. 모든 계산은 브라우저에서만. */

(function () {
  "use strict";

  var WEEKS_PER_MONTH = 52 / 12;   // 4.3333주
  var DAYS_PER_MONTH = 365 / 12;

  /* 자동화율 가정: 기본 70%, 50~90% 조절 */
  var RATE_MIN = 50, RATE_MAX = 90, RATE_DEFAULT = 70;
  var SAMPLE_URL = "sample.html";
  var KMONG = "https://kmong.com/gig/876076";

  var PACKAGES = [
    { id: "standard", name: "STANDARD", price: 19000 },
    { id: "deluxe", name: "DELUXE", price: 49000 },
    { id: "premium", name: "PREMIUM", price: 490000 }
  ];

  /* 우선순위와 권장 패키지를 한 표에서 같이 정한다(기준 두 벌 금지). */
  var TIERS = [
    { min: 15000000, priority: "1순위", pkg: "premium", sub: "연 손실 1,500만 원 이상 · PREMIUM 구간" },
    { min: 5000000, priority: "2순위", pkg: "deluxe", sub: "연 손실 500만~1,500만 원 · DELUXE 구간" },
    { min: 0, priority: "3순위", pkg: "standard", sub: "연 손실 500만 원 미만 · STANDARD 구간" }
  ];

  var TASKS = {
    order: {
      label: "주문·송장 처리",
      cond: "스마트스토어·오픈마켓 주문/송장",
      hours: 8, items: 1200, wage: 20000,
      first: "쇼핑몰 관리자에서 내려받은 주문내역을 읽어 송장번호를 매칭하고, 발송처리용 파일까지 한 번에 만드는 단계를 자동화합니다.",
      keep: "교환·반품·주소 오류처럼 예외 건은 사람이 확인합니다. 자동화는 정상 건만 처리하고 예외 목록을 따로 남깁니다.",
      method: "파이썬 + 더블클릭 EXE. 주문 파일을 넣고 실행하면 송장 파일과 실패 목록을 함께 만듭니다. 파일을 내려받는 클릭 한 번은 그대로 둡니다.",
      prepare: "주문·송장 내려받기 파일 형식 1개, 묶음배송·분할배송 같은 처리 규칙 정리",
      risk: "로그인·캡차 자동 통과는 만들지 않습니다. 관리자 페이지 접속은 의뢰인이 직접 하고, 그다음 단계부터 자동화합니다."
    },
    settle: {
      label: "매출 정산 취합",
      cond: "엑셀·CSV 채널별 정산",
      hours: 6, items: 300, wage: 22000,
      first: "여러 파일과 시트에 흩어진 같은 표를 하나로 합치고, 채널별 매출·수수료·배송비를 계산해 정산표 1장을 만듭니다.",
      keep: "원본 형식이 바뀐 달, 새로 추가된 채널의 첫 정산은 사람이 한 번 확인합니다.",
      method: "파이썬 + EXE. 폴더에 파일을 넣고 실행하면 정산표와 검증 시트(합계 불일치·중복 행)를 함께 만듭니다.",
      prepare: "정산에 쓰는 파일 2~3개월치, 채널별 수수료율과 정산 주기",
      risk: "파일 형식이 매달 달라지면 규칙을 다시 잡아야 합니다. 최근 3개월 파일로 미리 확인하는 것을 권합니다."
    },
    notify: {
      label: "거래처·예약 알림",
      cond: "예약·거래처 문자/메일 안내",
      hours: 5, items: 400, wage: 18000,
      first: "예약·주문 목록에서 내일과 이번 주 대상자를 뽑아 알림 문구까지 만들어 두고, 보내는 단계만 남깁니다.",
      keep: "환불·변경 요청처럼 판단이 필요한 답장은 사람이 직접 합니다.",
      method: "구글시트 함수 또는 파이썬 EXE. 대상자 추출과 문구 생성까지 자동, 발송은 검토 후 1클릭.",
      prepare: "예약 데이터가 있는 곳(시트 또는 예약 프로그램 내보내기), 알림 문구 템플릿",
      risk: "문자 발송 API는 발신번호 사전 등록이 필요해 준비 기간이 있습니다. 카톡 알림톡은 템플릿 검수가 별도로 필요합니다."
    },
    monitor: {
      label: "웹 데이터 수집",
      cond: "가격·재고·공고·리뷰 모니터링",
      hours: 7, items: 900, wage: 20000,
      first: "정해진 페이지의 가격·재고·공고·리뷰 수를 하루 1~2회 수집해 시트에 쌓고, 조건에 걸리면 메일로 알립니다.",
      keep: "수집 대상 페이지 구조가 바뀐 뒤 첫 점검은 사람이 확인합니다. 자동화는 실패를 기록하고 멈춥니다.",
      method: "파이썬 + EXE + 작업 스케줄러. 매일 정해진 시각에 돌고, 결과가 비었거나 차단 페이지가 나오면 실패로 기록합니다.",
      prepare: "확인할 페이지 목록(10~30개), 알림을 받을 조건",
      risk: "로그인이 필요한 페이지, 캡차가 있는 사이트, 약관이 금지한 수집은 다루지 않습니다."
    },
    classify: {
      label: "메일·문서 분류",
      cond: "거래처·유형별 메일/문서 정리",
      hours: 4, items: 600, wage: 20000,
      first: "받은 메일과 첨부 문서를 거래처·유형별로 나눠 폴더와 시트에 정리하고, 처리할 건만 목록으로 뽑습니다.",
      keep: "금액·계약 조건이 걸린 메일은 분류만 하고 답장과 처리는 사람이 합니다.",
      method: "파이썬 + EXE. 규칙 기반으로 분류하고, 확신이 낮은 건은 '확인 필요' 폴더로 따로 보냅니다.",
      prepare: "최근 2주 메일 내보내기 또는 화면 캡처, 분류 기준",
      risk: "메일 계정 권한은 의뢰인 계정에 설치하며, 앱 비밀번호 발급이 필요할 수 있습니다."
    }
  };

  var RECOMMEND_REASON = {
    standard: "먼저 반복 업무 1개를 19,000원에 실제로 자동화해 결과를 확인하는 단계가 맞습니다.",
    deluxe: "핵심 자동화 1개를 매일 자동 실행과 실패 알림까지 붙이는 구성이 손실 규모에 맞습니다.",
    premium: "손실 규모가 커서 흐름 5개를 한 번에 정리하고 복구 절차·인수인계까지 남기는 편이 낫습니다."
  };

  var $ = function (id) { return document.getElementById(id); };
  var el = {
    form: $("form"),
    hours: $("hours"), hoursRange: $("hoursRange"), hoursNote: $("hoursNote"),
    wage: $("wage"), wageRange: $("wageRange"),
    items: $("items"),
    resetBtn: $("resetBtn"),
    resultCond: $("resultCond"),
    annualLoss: $("annualLoss"), annualLossSub: $("annualLossSub"),
    monthlyHours: $("monthlyHours"), monthlyHoursSub: $("monthlyHoursSub"),
    priority: $("priority"), prioritySub: $("prioritySub"),
    savedHours: $("savedHours"), savedMonthly: $("savedMonthly"), savedAnnual: $("savedAnnual"),
    rateRange: $("rateRange"), rateOut: $("rateOut"), rateTag: $("rateTag"), rateNote: $("rateNote"),
    scFill: $("scFill"), scAfter: $("scAfter"), scBefore: $("scBefore"),
    scTime: $("scTime"), scMoney: $("scMoney"), scPayback: $("scPayback"), scItems: $("scItems"),
    perItemBefore: $("perItemBefore"), perItemAfter: $("perItemAfter"),
    perItemSaved: $("perItemSaved"), coveredItems: $("coveredItems"), totalItems: $("totalItems"),
    extraItems: $("extraItems"), itemsNote: $("itemsCalcNote"),
    perItem: $("perItem"),
    recommend: $("recommend"), tableNote: $("tableNote"),
    rxFirst: $("rxFirst"), rxKeep: $("rxKeep"), rxMethod: $("rxMethod"),
    rxPrepare: $("rxPrepare"), rxRisk: $("rxRisk"), prescriptionDesc: $("prescriptionDesc"),
    requestText: $("requestText"),
    requestPrint: $("requestPrint"),
    copyBtn: $("copyBtn"), linkBtn: $("linkBtn"), printBtn: $("printBtn"),
    mbValue: $("mbValue")
  };

  function num(v, fallback) {
    var n = parseFloat(String(v).replace(/,/g, ""));
    return isFinite(n) && n >= 0 ? n : (fallback || 0);
  }

  var WAGE_MAX = 1000000;

  /* 시급 입력: 숫자만 남기고 천 단위 쉼표 */
  function readWageInput() {
    var digits = String(el.wage.value).replace(/[^0-9]/g, "");
    var v = digits === "" ? 0 : Math.min(parseInt(digits, 10), WAGE_MAX);
    el.wage.value = digits === "" ? "" : v.toLocaleString("ko-KR");
    return v;
  }

  function setWage(v) {
    var n = Math.min(Math.max(Math.round(v) || 0, 0), WAGE_MAX);
    el.wage.value = n.toLocaleString("ko-KR");
    /* 슬라이더 상한이 입력값보다 작으면 슬라이더가 거짓말을 한다 → 상한을 늘린다 */
    var max = Math.max(100000, Math.ceil(n / 10000) * 10000);
    if (Number(el.wageRange.max) !== max) el.wageRange.max = String(max);
    el.wageRange.value = Math.min(Math.max(n, 10000), max);
    return n;
  }

  function won(n) {
    return Math.round(n).toLocaleString("ko-KR");
  }

  /* 큰 금액은 만 원·억 단위로 (시나리오 문장용) */
  function wonShort(n) {
    if (!isFinite(n) || n <= 0) return "0원";
    if (n >= 100000000) return trimZero((n / 100000000).toFixed(1)) + "억 원";
    if (n >= 10000) return Math.round(n / 10000).toLocaleString("ko-KR") + "만 원";
    return won(n) + "원";
  }

  /* 69만 3,333원처럼 만 단위 + 원 단위를 같이 */
  function wonWon(n) {
    if (!isFinite(n) || n <= 0) return "0원";
    if (n < 10000) return won(n) + "원";
    var man = Math.floor(n / 10000);
    var rest = Math.round(n % 10000);
    return man.toLocaleString("ko-KR") + "만" + (rest ? " " + won(rest) + "원" : " 원");
  }

  function hoursText(h) {
    if (!h) return "0";
    var one = Math.round(h * 10) / 10;
    return one.toLocaleString("ko-KR", { minimumFractionDigits: one % 1 === 0 ? 0 : 1, maximumFractionDigits: 1 });
  }

  function duration(min) {
    var m = Math.round(min);
    var hh = Math.floor(m / 60);
    var mm = m % 60;
    if (hh <= 0) return mm + "분";
    if (mm === 0) return hh + "시간";
    return hh + "시간 " + mm + "분";
  }

  function minuteText(minutes) {
    if (!isFinite(minutes) || minutes <= 0) return "—";
    if (minutes < 0.1) return "1분 미만";
    if (minutes < 90) return "약 " + (Math.round(minutes * 10) / 10).toLocaleString("ko-KR", { maximumFractionDigits: 1 }) + "분";
    return "약 " + (Math.round((minutes / 60) * 10) / 10).toLocaleString("ko-KR", { maximumFractionDigits: 1 }) + "시간";
  }

  function paybackText(days) {
    if (!isFinite(days) || days <= 0) return "—";
    if (days < 1) return "1일 이내";
    if (days < 30) return "약 " + Math.round(days) + "일";
    var months = days / DAYS_PER_MONTH;
    if (months < 12) return "약 " + trimZero(months.toFixed(1)) + "개월";
    return "약 " + trimZero((months / 12).toFixed(1)) + "년";
  }

  function trimZero(s) {
    return s.replace(/\.0$/, "");
  }

  function currentTask() {
    var checked = el.form.querySelector('input[name="task"]:checked');
    return TASKS[checked ? checked.value : "order"];
  }

  function currentTaskKey() {
    var checked = el.form.querySelector('input[name="task"]:checked');
    return checked ? checked.value : "order";
  }

  function rateValue() {
    var v = Number(el.rateRange.value);
    if (!isFinite(v)) return RATE_DEFAULT;
    return Math.min(Math.max(v, RATE_MIN), RATE_MAX) / 100;
  }

  function state() {
    return {
      task: currentTaskKey(),
      hours: num(el.hours.value),
      wage: num(el.wage.value),
      items: num(el.items.value),
      rate: rateValue()
    };
  }

  function compute(s) {
    var rate = s.rate;
    var monthlyHours = s.hours * WEEKS_PER_MONTH;
    var annualHours = s.hours * 52;
    var monthlyLoss = monthlyHours * s.wage;
    var annualLoss = annualHours * s.wage;

    var monthlySavedMinutes = monthlyHours * 60 * rate;
    var perItemMinutes = s.items > 0 ? (monthlyHours * 60) / s.items : NaN;
    var perItemAfterMinutes = isFinite(perItemMinutes) ? perItemMinutes * (1 - rate) : NaN;

    return {
      rate: rate,
      monthlyHours: monthlyHours,
      annualHours: annualHours,
      monthlyLoss: monthlyLoss,
      annualLoss: annualLoss,
      threeMonthLoss: monthlyLoss * 3,
      monthlySavedHours: monthlyHours * rate,
      monthAfterHours: monthlyHours * (1 - rate),
      weekAfterHours: s.hours * (1 - rate),
      savedWorkdayMinutes: (s.hours * rate / 5) * 60,
      monthlySavedMinutes: monthlySavedMinutes,
      perItemMinutes: perItemMinutes,          // 지금 건당 처리 시간
      perItemAfterMinutes: perItemAfterMinutes, // 자동화 후 건당
      perItemSavedWon: isFinite(perItemMinutes) ? (perItemMinutes / 60) * s.wage * rate : NaN,
      coveredItems: s.items * rate,            // 이번 달 자동화 대상 건수
      extraItems: s.items * rate,              // 남는 시간 = 지금 속도로 이만큼 처리 분량
      maxItemsSameHours: rate < 1 ? s.items / (1 - rate) : s.items,
      monthlySaved: monthlyLoss * rate,
      annualSaved: annualLoss * rate
    };
  }

  function tierOf(annualLoss) {
    for (var i = 0; i < TIERS.length; i++) {
      if (annualLoss >= TIERS[i].min) return TIERS[i];
    }
    return TIERS[TIERS.length - 1];
  }

  function render() {
    var s = state();
    var t = currentTask();
    var c = compute(s);
    var ratePct = Math.round(s.rate * 100);

    /* 조건 문구 */
    el.resultCond.textContent = t.label + " · 주 " + hoursText(s.hours) + "시간 · 시급 " + won(s.wage) + "원 · 자동화율 " + ratePct + "%";

    /* 핵심 수치 */
    el.annualLoss.textContent = won(c.annualLoss);
    el.annualLossSub.textContent = "월 " + won(c.monthlyLoss) + "원 · 연 " + won(c.annualHours) + "시간";
    el.monthlyHours.textContent = hoursText(c.monthlyHours);
    el.monthlyHoursSub.textContent = s.hours > 0
      ? "주 5일 기준 하루 " + duration((s.hours / 5) * 60)
      : "주당 반복 시간을 입력하세요";
    el.hoursNote.textContent = s.hours > 0
      ? "주 5일 기준 하루 약 " + duration((s.hours / 5) * 60) + "입니다."
      : "주당 반복 시간을 입력하면 하루 기준으로도 보여 드립니다.";

    var tier = tierOf(c.annualLoss);
    el.priority.textContent = c.annualLoss > 0 ? tier.priority : "—";
    el.prioritySub.textContent = c.annualLoss > 0 ? tier.sub : "입력값을 넣으면 계산됩니다";

    /* 자동화율 조절 */
    el.rateOut.textContent = ratePct + "%";
    el.rateTag.textContent = "자동화율 " + ratePct + "% 가정";
    el.rateNote.textContent = ratePct === 70
      ? "예외 처리·승인·확인이 필요한 30%는 남는다고 본 기본값입니다. 내 업무가 더 단순하거나 더 복잡하면 직접 바꿔 보세요."
      : "자동화율 " + ratePct + "%로 계산했습니다. 예외 처리·승인·확인이 필요한 " + (100 - ratePct) + "%는 남는다고 본 값입니다.";

    /* 전/후 시나리오 */
    el.scFill.style.width = (100 - ratePct) + "%";
    el.scBefore.textContent = "주 " + hoursText(s.hours) + "시간";
    el.scAfter.textContent = "주 " + hoursText(c.weekAfterHours) + "시간";

    if (s.hours > 0) {
      el.scTime.innerHTML = "지금 <strong>주 " + hoursText(s.hours) + "시간</strong> → 자동화 후 <strong>주 " +
        hoursText(c.weekAfterHours) + "시간</strong>. 주 " + hoursText(s.hours * s.rate) + "시간, 월 " +
        hoursText(c.monthlySavedHours) + "시간(하루 " + duration(c.savedWorkdayMinutes) + ")이 남습니다.";
      el.scMoney.innerHTML = "3개월 그대로 두면 <strong>" + wonShort(c.threeMonthLoss) + "</strong>이 더 사라집니다. 1년이면 " +
        wonShort(c.annualLoss) + "입니다.";
    } else {
      el.scTime.textContent = "주당 반복 시간을 넣으면 지금과 자동화 후를 나란히 계산합니다.";
      el.scMoney.textContent = "주당 반복 시간을 넣으면 3개월·1년 손실도 같이 나옵니다.";
    }

    var std = PACKAGES[0];
    if (c.monthlySaved > 0) {
      el.scPayback.innerHTML = "자동화율 " + ratePct + "%면 월 " + won(c.monthlySaved) + "원이 남습니다. " +
        std.name + " " + won(std.price) + "원은 <strong>" + paybackText((std.price / c.monthlySaved) * DAYS_PER_MONTH) + "</strong>이면 본전입니다.";
    } else {
      el.scPayback.textContent = "금액이 0이라 회수 기간을 계산할 수 없습니다.";
    }

    if (isFinite(c.perItemMinutes)) {
      el.scItems.innerHTML = "남는 월 " + hoursText(c.monthlySavedHours) + "시간은 지금 속도(건당 " +
        minuteText(c.perItemMinutes) + ")로 <strong>" + won(c.extraItems) + "건</strong>을 처리하는 시간과 같습니다.";
    } else {
      el.scItems.textContent = "월 처리 건수를 넣으면 남는 시간이 몇 건 분량인지도 보여 드립니다.";
    }

    /* 절감 */
    el.savedHours.textContent = hoursText(c.monthlySavedHours);
    el.savedMonthly.textContent = won(c.monthlySaved);
    el.savedAnnual.textContent = won(c.annualSaved);
    el.perItem.textContent = minuteText(c.perItemMinutes);

    /* 건수 기준 */
    el.perItemBefore.textContent = minuteText(c.perItemMinutes);
    el.perItemAfter.textContent = minuteText(c.perItemAfterMinutes);
    el.perItemSaved.textContent = isFinite(c.perItemSavedWon) ? "약 " + won(c.perItemSavedWon) + "원" : "—";
    el.coveredItems.textContent = isFinite(c.coveredItems) ? won(c.coveredItems) : "—";
    el.totalItems.textContent = s.items > 0 ? won(s.items) : "0";
    el.extraItems.textContent = isFinite(c.extraItems) ? "지금 속도로 " + won(c.extraItems) + "건" : "—";
    el.itemsNote.textContent = s.items > 0
      ? "월 " + won(s.items) + "건이면 건당 " + minuteText(c.perItemMinutes) + "입니다. 같은 시간을 그대로 쓰면 월 " +
        won(c.maxItemsSameHours) + "건까지 처리할 수 있습니다(자동화율 " + ratePct + "% 기준)."
      : "월 처리 건수를 넣으면 건당 처리 시간과 건당 아끼는 값이 계산됩니다. 모르면 대략으로 넣어도 됩니다.";

    /* 회수 기간 */
    var rec = c.annualLoss > 0 ? tier.pkg : null;
    var negative = null;
    PACKAGES.forEach(function (pkg) {
      var pb = $("pb-" + pkg.id);
      var net = $("net-" + pkg.id);
      var row = document.querySelector('.payback tr[data-pkg="' + pkg.id + '"]');
      if (c.monthlySaved > 0) {
        pb.textContent = paybackText((pkg.price / c.monthlySaved) * DAYS_PER_MONTH);
        var netValue = c.annualSaved - pkg.price;
        net.textContent = won(netValue) + "원";
        net.setAttribute("data-negative", netValue < 0 ? "true" : "false");
        if (netValue < 0) negative = pkg.name;
      } else {
        pb.textContent = "—";
        net.textContent = "—";
        net.setAttribute("data-negative", "false");
      }
      row.setAttribute("data-recommended", rec === pkg.id ? "true" : "false");
    });

    if (rec) {
      var pk = PACKAGES.filter(function (x) { return x.id === rec; })[0];
      el.recommend.innerHTML = "이 조건에는 <strong>" + pk.name + " (" + won(pk.price) + "원)</strong>가 맞습니다. " +
        RECOMMEND_REASON[rec] + " <span class='recommend-basis'>우선순위(" + tier.priority +
        ")도 같은 표에서 정해진 값입니다.</span>";
    } else {
      el.recommend.textContent = "주당 반복 시간이 0이라 회수 기간을 계산할 수 없습니다. 시간을 넣으면 패키지별 회수 기간이 나옵니다.";
    }

    el.tableNote.textContent = "회수 기간은 자동화율 " + ratePct + "% 기준 월 절감액으로 금액을 나눈 값입니다. 서버·API 실비(월 8,000~40,000원)는 별도입니다." +
      (negative ? " " + negative + "은 1년 안에 본전을 못 넘습니다(표의 음수). 이 규모에서는 STANDARD부터 시작하는 편이 낫습니다." : "");

    /* 처방 */
    el.rxFirst.textContent = t.first;
    el.rxKeep.textContent = t.keep;
    el.rxMethod.textContent = t.method;
    el.rxPrepare.textContent = t.prepare;
    el.rxRisk.textContent = t.risk;
    el.prescriptionDesc.textContent = "선택한 업무(" + t.cond + ") 기준으로 무엇부터 자동화하고 무엇을 손으로 남길지 정리했습니다.";

    /* 의뢰 문구 */
    el.requestText.value = requestText(t, s, c, rec);
    el.requestPrint.textContent = el.requestText.value;

    /* 모바일 요약 바 */
    el.mbValue.textContent = won(c.annualLoss);

    saveState(s);
    syncURL(s);
  }

  function requestText(t, s, c, rec) {
    var pk = PACKAGES.filter(function (x) { return x.id === rec; })[0] || PACKAGES[0];
    var ratePct = Math.round(s.rate * 100);
    var lines = [
      "안녕하세요. 업무 자동화 진단기에서 계산해 보고 문의드립니다.",
      "",
      "- 업무: " + t.cond,
      "- 주당 반복 시간: " + hoursText(s.hours) + "시간 (월 " + hoursText(c.monthlyHours) + "시간)",
      "- 월 처리 건수: " + won(s.items) + "건 (건당 " + minuteText(c.perItemMinutes) + ")",
      "- 시간당 인건비: " + won(s.wage) + "원",
      "- 계산된 연간 손실(기회비용): " + won(c.annualLoss) + "원",
      "- 자동화율 가정: " + ratePct + "% → 월 " + hoursText(c.monthlySavedHours) + "시간 확보 예상",
      "",
      "하고 싶은 일: " + t.first,
      "권장 패키지: " + pk.name + " (" + won(pk.price) + "원)",
      "",
      "결제 전에 실제 데이터 5~10건으로 무료 샘플 테스트를 먼저 받을 수 있을까요? 결과 파일을 보고 진행을 정하고 싶습니다.",
      "(샘플 결과물은 gigaminkyu.github.io/portfolio/auto-roi/sample.html 에서 먼저 봤습니다.)",
      "",
      "지금 쓰는 프로그램·파일 형식: (여기에 적어 주세요)",
      "가능한 일정: (여기에 적어 주세요)"
    ];
    return lines.join("\n");
  }

  /* ---------------- 상태 저장 ---------------- */

  var KEY = "autoRoiState.v2";
  var OLD_KEY = "autoRoiState.v1";

  function saveState(s) {
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {}
  }

  function loadState() {
    var params = new URLSearchParams(location.search);
    if (params.has("t") || params.has("h") || params.has("w") || params.has("i") || params.has("r")) {
      return {
        task: TASKS[params.get("t")] ? params.get("t") : "order",
        hours: params.has("h") ? num(params.get("h")) : TASKS.order.hours,
        wage: params.has("w") ? num(params.get("w")) : TASKS.order.wage,
        items: params.has("i") ? num(params.get("i")) : TASKS.order.items,
        ratePct: params.has("r") ? num(params.get("r")) : RATE_DEFAULT
      };
    }
    try {
      var raw = localStorage.getItem(KEY) || localStorage.getItem(OLD_KEY);
      if (raw) {
        var v = JSON.parse(raw);
        if (v && TASKS[v.task]) {
          v.ratePct = v.rate ? v.rate * 100 : RATE_DEFAULT;
          return v;
        }
      }
    } catch (e) {}
    return null;
  }

  var urlTimer = null;
  function syncURL(s) {
    if (!history.replaceState) return;
    clearTimeout(urlTimer);
    urlTimer = setTimeout(function () {
      var q = "?t=" + s.task + "&h=" + s.hours + "&w=" + s.wage + "&i=" + s.items + "&r=" + Math.round(s.rate * 100);
      history.replaceState(null, "", location.pathname + q);
    }, 450);
  }

  /* ---------------- 입력 연결 ---------------- */

  function setTask(key) {
    var input = el.form.querySelector('input[name="task"][value="' + key + '"]');
    if (!input) return;
    input.checked = true;
    var t = TASKS[key];
    el.hours.value = t.hours;
    el.hoursRange.value = Math.min(t.hours, 80);
    setWage(t.wage);
    el.items.value = t.items;
  }

  function clampNumber(input) {
    var min = parseFloat(input.min), max = parseFloat(input.max);
    var v = num(input.value, min);
    if (isFinite(min) && v < min) v = min;
    if (isFinite(max) && v > max) v = max;
    return v;
  }

  el.hours.addEventListener("input", function () {
    el.hoursRange.value = Math.min(num(el.hours.value), 80);
    render();
  });
  el.hours.addEventListener("blur", function () {
    el.hours.value = clampNumber(el.hours);
    render();
  });
  el.hoursRange.addEventListener("input", function () {
    el.hours.value = el.hoursRange.value;
    render();
  });
  el.wage.addEventListener("input", function () {
    readWageInput();
    render();
  });
  el.wage.addEventListener("blur", function () {
    setWage(num(el.wage.value));
    render();
  });
  el.wageRange.addEventListener("input", function () {
    setWage(Number(el.wageRange.value));
    render();
  });
  el.items.addEventListener("input", render);
  el.items.addEventListener("blur", function () {
    el.items.value = clampNumber(el.items);
    render();
  });
  el.rateRange.addEventListener("input", render);

  el.form.querySelectorAll('input[name="task"]').forEach(function (input) {
    input.addEventListener("change", function () {
      if (!input.checked) return;
      var t = TASKS[input.value];
      el.hours.value = t.hours;
      el.hoursRange.value = Math.min(t.hours, 80);
      setWage(t.wage);
      el.items.value = t.items;
      render();
    });
  });

  document.querySelectorAll(".chip").forEach(function (chip) {
    chip.addEventListener("click", function () {
      setWage(Number(chip.getAttribute("data-wage")));
      render();
    });
  });

  el.resetBtn.addEventListener("click", function () {
    setTask("order");
    el.rateRange.value = RATE_DEFAULT;
    render();
  });

  /* ---------------- 복사·링크·인쇄 ---------------- */

  function flash(btn, text) {
    var original = btn.textContent;
    btn.textContent = text;
    btn.disabled = true;
    setTimeout(function () {
      btn.textContent = original;
      btn.disabled = false;
    }, 1600);
  }

  function copyText(text, btn, okLabel) {
    function fallback() {
      el.requestText.focus();
      el.requestText.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      flash(btn, ok ? okLabel : "복사 실패 — 직접 선택해 주세요");
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        flash(btn, okLabel);
      }).catch(fallback);
    } else {
      fallback();
    }
  }

  el.copyBtn.addEventListener("click", function () {
    copyText(el.requestText.value, el.copyBtn, "복사됨");
  });

  el.linkBtn.addEventListener("click", function () {
    var s = state();
    var url = location.origin + location.pathname + "?t=" + s.task + "&h=" + s.hours + "&w=" + s.wage +
      "&i=" + s.items + "&r=" + Math.round(s.rate * 100);
    history.replaceState(null, "", url);
    copyText(url, el.linkBtn, "링크 복사됨");
  });

  el.printBtn.addEventListener("click", function () { window.print(); });

  /* ---------------- 표: 모바일 라벨 ---------------- */

  (function labelCells() {
    var heads = document.querySelectorAll(".payback thead th");
    var labels = [];
    heads.forEach(function (th) { labels.push(th.textContent.trim()); });
    document.querySelectorAll(".payback tbody tr").forEach(function (tr) {
      tr.querySelectorAll("td").forEach(function (td, i) {
        td.setAttribute("data-label", labels[i + 1] || "");
      });
    });
  })();

  /* ---------------- 시작 ---------------- */

  var restored = loadState();
  if (restored) {
    setTask(restored.task || "order");
    if (typeof restored.hours === "number") {
      el.hours.value = restored.hours;
      el.hoursRange.value = Math.min(restored.hours, 80);
    }
    if (typeof restored.wage === "number") setWage(restored.wage);
    if (typeof restored.items === "number") el.items.value = restored.items;
    if (typeof restored.ratePct === "number") {
      el.rateRange.value = Math.min(Math.max(restored.ratePct, RATE_MIN), RATE_MAX);
    }
  }
  setWage(num(el.wage.value));
  render();
})();
