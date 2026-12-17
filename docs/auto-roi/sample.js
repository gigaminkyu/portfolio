/* 샘플 결과물 — 주문/운송장 매칭을 브라우저에서 실제로 돌린다.
   납품되는 EXE와 같은 규칙(이름 공백 무시, 연락처 뒤 4자리 일치, 실패는 기록하고 계속)을
   가상 데이터로 재현한 것. 서버 없음, 전송 없음. */

(function () {
  "use strict";

  /* ---------- 가상 데이터 (전부 합성) ---------- */

  var ORDERS = [
    { no: "ORD-1201", date: "2026-12-01", name: "김서연", phone4: "4821", item: "무선 마우스", qty: 1, memo: "부재 시 경비실" },
    { no: "ORD-1202", date: "2026-12-01", name: "박준호", phone4: "1137", item: "A4 용지", qty: 2, memo: "" },
    { no: "ORD-1203", date: "2026-12-01", name: "이수민", phone4: "7765", item: "USB-C 케이블", qty: 2, memo: "문 앞" },
    { no: "ORD-1204", date: "2026-12-02", name: "최지훈", phone4: "3902", item: "노트북 파우치", qty: 1, memo: "" },
    { no: "ORD-1205", date: "2026-12-02", name: "정하늘", phone4: "5518", item: "스탠드 조명", qty: 1, memo: "경비실" },
    { no: "ORD-1206", date: "2026-12-02", name: "임세라", phone4: "3311", item: "키보드 손목받침", qty: 1, memo: "" },
    { no: "ORD-1207", date: "2026-12-03", name: "한지우", phone4: "6640", item: "모니터 받침대", qty: 1, memo: "" },
    { no: "ORD-1208", date: "2026-12-03", name: "오세훈", phone4: "2284", item: "HDMI 케이블 2m", qty: 1, memo: "" },
    { no: "ORD-1209", date: "2026-12-03", name: "윤가은", phone4: "9073", item: "케이블 타이 세트", qty: 1, memo: "" },
    { no: "ORD-1210", date: "2026-12-04", name: "서도현", phone4: "1456", item: "무선 충전기", qty: 1, memo: "문 앞" }
  ];

  /* 운송장 파일: 택배사에서 내려받은 형태를 흉내 낸 것 (이수민 건은 아직 없음) */
  var BILLS_SEED = [
    { name: "김서연", phone4: "4821", tracking: "6501-2233-1144", carrier: "CJ대한통운" },
    { name: "박준호", phone4: "1137", tracking: "6501-2233-1155", carrier: "CJ대한통운" },
    { name: "최지훈", phone4: "3902", tracking: "6501-2233-1177", carrier: "한진택배" },
    { name: "정 하늘", phone4: "5518", tracking: "6501-2233-1188", carrier: "롯데택배" },
    { name: "임세라", phone4: "3311", tracking: "6501-2233-1199", carrier: "CJ대한통운" },
    { name: "한지우", phone4: "6640", tracking: "6501-2233-1200", carrier: "우체국택배" },
    { name: "오세훈", phone4: "2284", tracking: "6501-2233-1211", carrier: "한진택배" },
    { name: "윤가운", phone4: "9073", tracking: "6501-2233-1222", carrier: "롯데택배" },
    { name: "서도현", phone4: "1465", tracking: "6501-2233-1233", carrier: "CJ대한통운" }
  ];

  var bills = BILLS_SEED.map(function (b) { return Object.assign({}, b); });

  /* ---------- 규칙 ---------- */

  function tidy(s) { return String(s == null ? "" : s).replace(/\s+/g, ""); }

  function matchOrder(order) {
    var name = tidy(order.name);
    var phone = String(order.phone4);

    var exact = [], nameHit = [], phoneHit = [];
    bills.forEach(function (b) {
      var sameName = tidy(b.name) === name;
      var samePhone = String(b.phone4) === phone;
      if (sameName && samePhone) exact.push(b);
      else if (sameName) nameHit.push(b);
      else if (samePhone) phoneHit.push(b);
    });

    if (exact.length > 1) {
      return { ok: false, code: "duplicate", short: "중복 매칭", reason: "같은 이름·연락처 운송장이 " + exact.length + "건", action: "어느 운송장인지 사람이 확인" };
    }
    if (exact.length === 1) {
      var b = exact[0];
      if (!String(b.tracking).trim()) {
        return { ok: false, code: "blank_tracking", short: "운송장번호 빈칸", reason: "운송장번호가 비어 있음", action: "택배사에서 운송장번호 확인 후 입력" };
      }
      return { ok: true, bill: b };
    }
    if (phoneHit.length) {
      return {
        ok: false, code: "name_mismatch", short: "이름 불일치",
        reason: "이름 불일치 (연락처는 일치)",
        action: "이름 표기 확인 — 운송장 \"" + phoneHit[0].name + "\" / 주문 \"" + order.name + "\""
      };
    }
    if (nameHit.length) {
      return {
        ok: false, code: "phone_mismatch", short: "연락처 불일치",
        reason: "연락처 4자리 불일치 (이름은 일치)",
        action: "연락처 확인 — 운송장 " + nameHit[0].phone4 + " / 주문 " + order.phone4
      };
    }
    return { ok: false, code: "no_waybill", short: "운송장 없음", reason: "운송장 없음", action: "택배사 송장 등록 여부 확인" };
  }

  function run() {
    var rows = ORDERS.map(function (o) {
      var m = matchOrder(o);
      return { order: o, match: m };
    });
    var ok = rows.filter(function (r) { return r.match.ok; });
    var fail = rows.filter(function (r) { return !r.match.ok; });
    return { rows: rows, ok: ok, fail: fail };
  }

  /* ---------- 렌더 ---------- */

  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  function renderOrders() {
    $("orderBody").innerHTML = ORDERS.map(function (o) {
      return "<tr>" +
        '<td class="mono">' + esc(o.no) + "</td>" +
        "<td>" + esc(o.date.slice(5)) + "</td>" +
        "<td>" + esc(o.name) + "</td>" +
        '<td class="mono">' + esc(o.phone4) + "</td>" +
        "<td>" + esc(o.item) + (o.qty > 1 ? " ×" + o.qty : "") + "</td>" +
        '<td class="memo">' + esc(o.memo || "—") + "</td>" +
        "</tr>";
    }).join("");
  }

  function renderBills() {
    $("billBody").innerHTML = bills.map(function (b, i) {
      var empty = !String(b.tracking).trim();
      return "<tr>" +
        "<td>" + esc(b.name) + "</td>" +
        '<td class="mono">' + esc(b.phone4) + "</td>" +
        '<td><input class="track" type="text" data-i="' + i + '" value="' + esc(b.tracking) + '" data-empty="' + empty +
        '" aria-label="' + esc(b.name) + " 운송장번호\"></td>" +
        "<td>" + esc(b.carrier) + "</td>" +
        "</tr>";
    }).join("");

    Array.prototype.forEach.call(document.querySelectorAll("input.track"), function (input) {
      input.addEventListener("input", function () {
        var i = Number(input.getAttribute("data-i"));
        bills[i].tracking = input.value;
        input.setAttribute("data-empty", String(!input.value.trim()));
        render();
      });
    });
  }

  function renderResult(res) {
    $("okCount").textContent = res.ok.length;
    $("failCount").textContent = res.fail.length;
    $("totalCount").textContent = res.rows.length;
    if ($("factOk")) $("factOk").textContent = res.ok.length;
    if ($("factFail")) $("factFail").textContent = res.fail.length;

    $("okBody").innerHTML = res.ok.length
      ? res.ok.map(function (r) {
          var o = r.order, b = r.match.bill;
          return "<tr>" +
            '<td class="mono">' + esc(o.no) + "</td>" +
            "<td>" + esc(o.name) + "</td>" +
            '<td class="mono">' + esc(b.tracking) + "</td>" +
            "<td>" + esc(b.carrier) + "</td>" +
            '<td><span class="badge badge-ok">발송준비</span></td>' +
            "</tr>";
        }).join("")
      : '<tr><td colspan="5" class="empty-row">성공 건이 없습니다. 운송장번호를 넣어 보세요.</td></tr>';

    $("failBody").innerHTML = res.fail.length
      ? res.fail.map(function (r) {
          var o = r.order;
          return "<tr>" +
            '<td class="mono">' + esc(o.no) + "</td>" +
            "<td>" + esc(o.name) + "</td>" +
            '<td class="mono opt">' + esc(o.phone4) + "</td>" +
            "<td>" + esc(r.match.reason) + "</td>" +
            '<td class="cell-wrap">' + esc(r.match.action) + "</td>" +
            "</tr>";
        }).join("")
      : '<tr><td colspan="5" class="empty-row">실패 건이 없습니다. 10건 모두 처리됐습니다.</td></tr>';

    $("okNote").textContent = res.ok.length + "건";
    $("failNote").textContent = res.fail.length + "건";

    /* 로그 */
    var blanks = bills.filter(function (b) { return !String(b.tracking).trim(); }).length;
    var groups = {};
    res.fail.forEach(function (r) { groups[r.match.short] = (groups[r.match.short] || 0) + 1; });
    var summary = Object.keys(groups).map(function (k) { return k + " " + groups[k]; }).join(" · ");
    var lines = [
      "[09:14:02] 실행 — 주문 " + ORDERS.length + "건 / 운송장 " + bills.length + "건 읽음",
      "[09:14:02] 검증 — 운송장번호 빈칸 " + blanks + "건" + (blanks ? " (빈칸은 실패로 기록)" : ""),
      "[09:14:03] 매칭 — 성공 " + res.ok.length + "건",
      "[09:14:03] 실패 " + res.fail.length + "건" + (summary ? " → 실패목록.csv 기록 (" + summary + ")" : ""),
      "[09:14:03] 파일 생성 — 발송처리_결과.csv, 실패목록.csv",
      "[09:14:03] 완료 — " + res.rows.length + "건 중 " + res.ok.length + "건 처리"
    ];
    $("log").textContent = lines.join("\n");
  }

  /* ---------- 파일 내려받기 ---------- */

  function download(name, text, mime) {
    var blob = new Blob([text], { type: (mime || "text/csv") + ";charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 500);
  }

  function okCsv(res) {
    var rows = [["주문번호", "주문일", "수취인", "상품", "수량", "운송장번호", "택배사", "상태"]];
    res.ok.forEach(function (r) {
      var o = r.order, b = r.match.bill;
      rows.push([o.no, o.date, o.name, o.item, o.qty, b.tracking, b.carrier, "발송준비"]);
    });
    return "\ufeff" + rows.map(function (r) { return r.join(","); }).join("\r\n") + "\r\n";
  }

  function failCsv(res) {
    var rows = [["주문번호", "수취인", "연락처뒤4", "사유", "다음 조치"]];
    res.fail.forEach(function (r) {
      var o = r.order;
      rows.push([o.no, o.name, o.phone4, r.match.reason, r.match.action]);
    });
    return "\ufeff" + rows.map(function (r) { return r.join(","); }).join("\r\n") + "\r\n";
  }

  /* ---------- 시작 ---------- */

  function render() {
    var res = run();
    renderResult(res);
    return res;
  }

  renderOrders();
  renderBills();
  var current = render();

  $("dlOk").addEventListener("click", function () {
    download("발송처리_결과.csv", okCsv(current));
  });
  $("dlFail").addEventListener("click", function () {
    download("실패목록.csv", failCsv(current));
  });
  $("dlLog").addEventListener("click", function () {
    download("실행로그.txt", $("log").textContent + "\n", "text/plain");
  });
  $("resetSample").addEventListener("click", function () {
    bills = BILLS_SEED.map(function (b) { return Object.assign({}, b); });
    renderBills();
    current = render();
  });
})();
