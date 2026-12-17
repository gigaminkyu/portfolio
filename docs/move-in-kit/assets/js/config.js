/*
 * 입주 전 확인서 — 전환(회수) 구간 설정
 * ------------------------------------------------------------
 * 판매 링크·제휴 링크만 이 파일에서 교체하면 사이트 전체 CTA가 한 번에 바뀝니다.
 *  - status: "soon"  → 준비 중 안내(링크 없음, 클릭 불가)
 *            "live"  → url로 이동하는 링크 버튼 활성화
 *  - url: 실제 상품/제휴 주소 (https://...)
 *  - 제휴 링크는 아정당 등 제휴 승인이 난 뒤에만 status를 "live"로 바꾸고
 *    url에 추적 파라미터 포함 주소를 넣으면 됩니다. (허위 링크는 넣지 않습니다)
 */
window.MOVE_IN_CONFIG = {
  updatedAt: "2026-12-17",

  paidKit: {
    status: "live", // "live" | "soon"
    // 2026-12-16 Gumroad 공개($7.99): https://lostblood.gumroad.com/l/moving-in-checklist-kit-korea
    // 크몽 #931725 (10,000원, 승인 대기) 승인되면 url을 https://kmong.com/gig/931725 로 교체
    url: "https://lostblood.gumroad.com/l/moving-in-checklist-kit-korea",
    name: "자취·독립 올인원 실전키트",
    priceLabel: "₩10,000 · $7.99",
    priceNote: "지금은 Gumroad에서 $7.99(USD)로 결제합니다. 크몽(₩10,000)은 승인 후 열립니다.",
    ctaLabel: "Gumroad에서 구매하기 · $7.99",
    summary:
      "노션 마스터 템플릿 · 입주·계약 실전 가이드 PDF · 공과금·고정비 월간 예산 시트(xlsx·csv)를 한 묶음으로.",
    items: [
      { no: "01", title: "노션 마스터 템플릿", desc: "입주 D-day 체크리스트, 계약 정보, 하자 점검표, 12개월 살림 캘린더 (가져오기용 파일)" },
      { no: "02", title: "입주·계약 실전 가이드 PDF", desc: "등기부등본 읽는 법, 계약 특약 10종, 전세반환보증, 입주 30일·1년 타임라인" },
      { no: "03", title: "공과금·고정비 월간 예산 시트", desc: "수식이 들어간 12개월 가계부 Excel(.xlsx)과 CSV" },
      { no: "04", title: "보너스 템플릿", desc: "입주 하자 확인 문자 문안, 이사 당일 타임라인, 퇴실 점검표" }
    ]
  },

  partners: [
    {
      id: "internet",
      kicker: "통신",
      title: "인터넷 신규가입 사은품 비교",
      desc: "통신사별 설치비·사은품·약정 기간을 나란히 비교합니다. 입주 2~3주 전 신청이 가장 빠릅니다.",
      ctaLabel: "비교 보기",
      status: "soon",
      url: "",
      note: "제휴처 연결 준비 중"
    },
    {
      id: "cleaning",
      kicker: "청소",
      title: "입주청소 견적 비교",
      desc: "평수·오염도에 따른 견적과 포함 항목(샷시·외부창·세탁기 분해)을 확인합니다.",
      ctaLabel: "견적 보기",
      status: "soon",
      url: "",
      note: "제휴처 연결 준비 중"
    },
    {
      id: "moving",
      kicker: "이사",
      title: "원룸·소형 이사 견적",
      desc: "용달·반포장·포장이사 중 짐 양에 맞는 방식을 고르고 견적을 비교합니다.",
      ctaLabel: "견적 보기",
      status: "soon",
      url: "",
      note: "제휴처 연결 준비 중"
    }
  ],

  disclosure:
    "이 사이트는 무료 도구입니다. 제휴 링크가 연결된 뒤 그 링크를 통해 상품을 이용·가입하면 운영자가 일정 수수료를 받을 수 있으며, 가격·조건에는 영향이 없습니다. 현재는 연결된 제휴 링크가 없습니다."
};
