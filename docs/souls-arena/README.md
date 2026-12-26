# The Pillar Warden — 기둥의 파수꾼

**3D 소울류 1룸 보스 아레나.** 부서지는 금 간 석주 6개, 넘어뜨리면 바닥이 타는 화로 4개, 기둥을 차고 뛰어오르는 도약→낙하 공격, 잔해를 손 짚고 넘는 파쿠르, 기둥 뒤에 숨어 보스 돌진을 유도하면 기둥이 박살나며 보스가 3초 스턴에 빠진다.

- 라이브: <https://gigaminkyu.github.io/portfolio/souls-arena/>
- 원본: `work/souls-arena/` · 배포: `portfolio/docs/souls-arena/`
- 스택: 순수 HTML5 + ES Modules + **Three.js r160 로컬 번들**(`vendor/three.module.min.js`, MIT) — 빌드 스텝 0, CDN·외부 요청 0, 이미지·사운드 파일 0장
- 모든 텍스처는 런타임 `CanvasTexture` 18종, 모든 소리는 Web Audio 합성, 모든 모델은 기본 도형 조합

---

## 조작

| 동작 | 데스크톱 | 모바일(터치) |
|---|---|---|
| 이동 | `WASD` / 방향키 (카메라 기준) | 좌하단 조이스틱 |
| 구르기 (무적 0.05–0.30s, 스태미나 20) | `Space` / `Shift` | **구르기/도약** 버튼 |
| **기둥 차고 도약 → 낙하 내려찍기** | 온전한 기둥 2.15m 안에서 기둥 쪽 입력 + `Space` → 공중에서 `J`/좌클릭 | 같은 버튼 → 공중에서 **약공** |
| **잔해 뛰어넘기(볼트)** | 부서진 기둥 밑동·상자·배럴 0.95m 안에서 그쪽 입력 + `Space` | 같은 버튼 |
| 약공 3연타 (14 / 16 / 24) | `J` / 좌클릭 | **약공** |
| 강공 (38, 기둥 1방 파괴) | `K` / 우클릭 | **강공** |
| 패링 (0.03–0.20s 판정) | `F` / `L` | **패링** |
| 에스트 플라스크 ×3 (+45) | `R` | **에스트** |
| 락온 토글 | `Tab` / `Q` (기본 ON) | **락온** (기본 ON) |
| 카메라 자유 회전 | 캔버스 클릭 → 포인터 락 + 마우스 | — (락온 카메라) |
| 음소거 / 일시정지 / 도움말 | `M` / `P` / `H` | — |

체간(자세) 게이지: 보스 체간 100. 패링 성공 시 +50, 강타·낙하 공격으로 누적. 가득 차면 **체간 붕괴 2.6초** — 받는 대미지 1.5배.

---

## 보스 — THE PILLAR WARDEN / 기둥의 파수꾼

체력 1000, 50% 이하에서 **제2형태(EMBER UNBOUND)**. 모든 공격은 바닥 경고(부채꼴·원·차선·원형)와 눈·검의 점화로 미리 알린다.

| 패턴 | 텔레그래프 | 판정 |
|---|---|---|
| ① 가로 휩쓰기 | 오른쪽 어깨 젖힘 + 부채꼴 경고 0.72s (2페이즈 0.6s) | 전방 5.4m·±76°, 22 피해. **패링 가능** |
| ② 내려찍기 + 충격파 | 검을 머리 위로 + 착탄점 원형 경고 0.9s | 직격 2.65m 28 피해(**패링 가능**), 충격파 반경 2.2→9.2m 16 피해(구르기 무적만 통과). 충격파는 **온전한 기둥에 막힌다** |
| ③ 돌진 | 웅크림 + 15m 차선 경고 0.7s | 17m/s(2페이즈 19), 32 피해·넉다운. **기둥에 박히면 기둥 박살 + 보스 −45 + 3.0초 스턴** |
| ④ 화염 휠윈드 (2페이즈) | 검 점화 + 4.6m 원형 경고 0.9s | 2초간 회전 돌진, 0.55초마다 반경 4.35m 18 피해 |

보스의 휩쓰기·내려찍기·돌진·휠윈드는 주변 석주·상자·화로도 함께 부순다. 즉 **보스에게 화로를 넘겨줄 수도 있다** — 화로가 넘어지면 불 지대가 생기고 파수꾼은 그 안에서 스스로 탄다.

---

## 파괴·환경 상호작용 (전부 실제 시뮬레이션)

### 파괴 가능 오브젝트

| 오브젝트 | 수명 | 파괴 시 |
|---|---|---|
| **금 간 석주 6개** (반경 9m 링) | HP 2 (약공 1·강공 2·낙하 1·충격파 1·돌진 즉시 파괴) | 금박 균열 셸 점등 → 박살: 돌 파편 16 + **금 파편 4**(InstancedMesh 물리 — 중력 26, 바닥 반사 0.32, 회전, 벽 반사), 돌먼지 2층, 금빛 섬광, 히트스톱 60ms, 카메라 셰이크. 밑동(높이 0.95m)은 **볼트 대상**으로 남는다 |
| **나무 상자 3 + 배럴 4** | 1타 | 구르기로 들이받아도 파괴. 목재 파편 11–12 + 철편 2, 먼지·불똥. 보스가 지나가면 밟고 부순다 |
| **화로 4개** | 1회 전도 | 공격·구르기·보스 공격으로 넘어가며 0.42s 회전 → **바닥 화염 지대**(반경 2.7m, 14초), 그을음 데칼 영구 잔존. 지대 안의 보스는 **화상 22 dps + 체간 10/s**, 플레이어도 9 dps. 불똥·화염 스프라이트 14개·가산 지면 글로우·점광원 |

### 외부 오브젝트 활용 이동 3종

1. **기둥 차고 도약(Pillar Leap) → 낙하 내려찍기(Plunge)** — 온전한 기둥 2.15m 안에서 기둥 쪽으로 입력 + `Space`(스태미나 18). `vy 9.6`(약 1.9m 상승)로 기둥을 차고 튀어나가고 공중에서 공격을 누르면 `vy −13.5`로 급강하. 착지 반경 4.6m 판정: **60 피해(3연타 3타 24의 2.5배)**, 체간 +40, 히트스톱 100ms, 이중 충격파 링, 파편·먼지. 주변 석주(2.9m)·상자(2.8m)·화로(2.3m)도 함께 부순다.
2. **잔해 넘기(Vault)** — 부서진 기둥 밑동(0.95m)·상자(0.98m)·배럴(1.08m) 0.95m 안에서 그쪽 입력 + `Space`(스태미나 8). 0.5초 아치 궤적(정점 높이 = 장애물 높이+0.62m)으로 손을 짚고 넘으며, 착지 후 0.75초 이동속도 +26%.
3. **기둥 방패 / 유도** — 돌진 경로에 온전한 석주가 있으면 **보스가 기둥을 박살내고 스스로 −45 HP + 3.0초 스턴**(`PILLAR REDIRECT`). 내려찍기 충격파는 확산 중 석주에 닿으면 석주에 1 데미지를 주고 그 각도 뒤로는 **차단**된다(석주가 부서지면 통과). 기둥 뒤에 숨은 플레이어는 무피해.

### 바닥에 남는 전투 흔적 (리셋 전까지)

- 물리 파편(석재 420 / 목재 220 / 금편 80 인스턴스 풀)은 굴러 멈춘 자리에 그대로 쌓인다
- 화로가 넘어진 자리의 검은 그을음(스코치 데칼 12장 풀), 화염이 꺼진 뒤의 잿빛 먼지
- 부서진 석주의 금 간 밑동 6개

### 전투 손맛

- 구르기 i-frame(0.05–0.30s)·잔상 고스트 스프라이트·시작 먼지
- 3연타 콤보 입력 버퍼(0.32s)·강공·공중 낙하
- 패링 성공: 금속 파편 34+12개, 섬광, 120ms 히트스톱, 충격 링, 보스 체간 +50 → 2회 패링으로 체간 붕괴
- 히트스톱(약 40ms·3타 60ms·강공 75ms·파괴 60ms·낙하 100ms·패링 120ms), 트라우마 기반 카메라 셰이크
- Web Audio 절차 합성 SFX 20여 종(스윙, 타격, 강타, 석주 파괴, 패링 금속음, 구르기 바람, 도약, 낙하, 화로 점화, 화상, 포효, 에스트, 승리/패배 종, 컴프레서 + 마스터 게인)
- HUD: 다크 미니멀 — 가는 금/아이보리 라인, 각진 바(둥근 카드·네온 그라데이션 없음), 보스 대형 체력바 + 체간 바 + 상태(BURNING · STAGGERED · STUNNED 2.9s · PHASE II), 상황 프롬프트(`SPACE — 기둥 차고 도약` 등), 시네마틱 배너

---

## 아레나·연출

- 20각 폐허 벽(일부 무너진 아치로 달이 보임), 버트레스, 낙석 10개, 바닥 석재 512px 캔버스 텍스처(7×7 타일), 중앙 금빛 봉인진(1024px 캔버스)
- 달 스프라이트 + 별 260개 + 부유 먼지 150개(가산 포인트)
- 조명: 헤미스피어 + 달 방향광 + 림 방향광 + 화로/화염 추적 점광원 1개(반짝임)
- 톤매핑 ACES Filmic, Fog, SRGB 출력
- 255 draw call / 16.6k 삼각형 — 외장 GPU 없이 SwiftShader(소프트웨어 WebGL)에서도 ~15–20 fps, 하드웨어 GPU에서는 60 fps를 겨냥한 경량 구조

---

## 디버그 / 쇼츠 캡처 훅 — `window.__SOULS_DEBUG__`

`but → therefore` 쇼츠 캡처용으로 시뮬레이션을 완전 결정론적으로 돌린다. `pause()` 후 `step(dt)`(고정 1/60s 서브스텝)로 원하는 프레임을 정확히 잡는다.

```js
__SOULS_DEBUG__.pause();                       // RAF 시뮬 정지 (렌더는 계속)
__SOULS_DEBUG__.step(1/60);                    // dt만큼 서브스텝 + 렌더 + 상태 반환
__SOULS_DEBUG__.advance(1/60);                 // 렌더 없이 서브스텝 (빠른 루프용)
__SOULS_DEBUG__.reset();                       // 아레나·보스·플레이어 전체 리셋
__SOULS_DEBUG__.getState();                    // 상태 스냅샷 (아래)
__SOULS_DEBUG__.setOverview(true|false);       // 전체 조망 시네마틱 카메라
__SOULS_DEBUG__.hideBanner();

// 컷 전용 트리거 — 위치·카메라·상태를 한 번에 세팅
__SOULS_DEBUG__.triggerBossChargeIntoPillar(idx?)  // 보스가 석주에 돌진 → 박살 + 3초 스턴
__SOULS_DEBUG__.triggerBrazierTopple(idx?)         // 화로 전도 → 화염 지대 + 그 위에 보스
__SOULS_DEBUG__.triggerPillarLeap(idx?)            // 플레이어가 기둥을 차고 도약
__SOULS_DEBUG__.plunge()                           // 공중 낙하 내려찍기
__SOULS_DEBUG__.triggerParry()                     // 보스 휩쓰기 + 다음 타격을 자동 패링 (연속 2회 → 체간 붕괴)
__SOULS_DEBUG__.triggerVault()                     // 가장 가까운 낮은 잔해를 넘는다

// 조작 미러
__SOULS_DEBUG__.attackLight() / attackHeavy() / pressParry() / roll() / estus() / toggleLock()
```

`getState()` 필수 필드:

`playerHp`, `bossHp`, `stamina`, `intactPillars`, `brokenPillars`, `debrisCount`, `activeFires`, `lastAction`, `fps`
+ 확장: `playerMaxHp`, `staminaMax`, `estus`, `playerState`, `playerPos`, `airborne`, `lockOn`, `bossMaxHp`, `bossPosture`, `bossPhase`, `bossState`, `bossStunned`, `bossBurning`, `bossPos`, `cratesIntact`, `braziersUpright`, `hitstop`, `parryCount`, `leapCount`, `plungeCount`, `vaultCount`, `rollCount`, `lightCount`, `heavyCount`, `hitCount`, `dodgeCount`, `pillarShatterCount`, `crateBreakCount`, `brazierToppleCount`, `blockedCount`, `bossStaggerCount`, `victory`, `defeat`, `overview`, `camYaw`, `audioReady`, `time`, `frames`, `started`, `paused`.

쿼리 파라미터: `?autostart=1`(타이틀 스킵), `?touch=1` / `?notouch=1`(터치 UI 강제), `?debug=1` 무관.

---

## 파일 구조

```
work/souls-arena/
  index.html            HUD 마크업 · 스타트/엔드 스크린 · 터치 컨트롤
  style.css             다크 미니멀 HUD (각진 바·가는 금선·세리프 대문자), 모바일 레이아웃(390×844)
  favicon.svg
  src/
    main.js             렌더러 · 카메라 · 입력(키보드/마우스 포인터락/터치 조이스틱) · RAF · __SOULS_DEBUG__
    game.js             플레이어 상태기계 · 보스 AI(4패턴+2페이즈) · 전투/패링/체간 · 카메라 · 포즈 애니메이션 · 트리거
    arena.js            바닥·벽·달·별·먼지, 석주 6, 화로 4, 상자·배럴 7, 파편 InstancedMesh 물리, 화염 지대, 그을음, 조명
    rigs.js             플레이어("THE FALLEN")·보스("THE PILLAR WARDEN") 절차 리그(기본 도형)
    effects.js          풀링 VFX: 먼지·불똥·금속 파편·잔상·충격파 링·검 아크·카메라 셰이크
    textures.js         CanvasTexture 18종(석재 바닥·벽·기둥·금 균열·봉인진·그을음·불꽃·연기·검 아크·차선 경고·달·천 등)
    audio.js            Web Audio 절차 합성 SFX (컴프레서 + 마스터)
    hud.js              HP/스태미나/에스트, 보스 바·체간 바·상태, 배너, 프롬프트, 스크린
    util.js             수학·시드 RNG
  vendor/
    three.module.min.js Three.js r160 (MIT, 로컬 번들)
    THREE-LICENSE.txt
  tools/
    verify.py           Playwright 검증 + 증거 캡처 (로컬 · --docs · --live)
  LICENSE               MIT (+ 번들 고지)
  README.md
```

---

## 검증

```
LD_LIBRARY_PATH=/workspace/.tools/sysroot/usr/lib/x86_64-linux-gnu python3 tools/verify.py          # 로컬
LD_LIBRARY_PATH=/workspace/.tools/sysroot/usr/lib/x86_64-linux-gnu python3 tools/verify.py --live   # 라이브
```

Playwright Chromium(headless) + SwiftShader 소프트웨어 WebGL(`--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`).
`pause()` → 고정 1/60s `step`으로 결정론적으로 돌리고, 실제 키보드 이벤트(`KeyW/J/K/F/R/Space/Tab`)·터치 탭·조이스틱 포인터 이벤트도 함께 검증한다.

**결과 (2026-12-27, 커밋 `d9009aa`):** 로컬 79/79 · `docs/` 빌드 79/79 · **라이브(`https://gigaminkyu.github.io/portfolio/souls-arena/`) 79/79 PASS** — 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0. 리포트: `reports/evidence-2026-12-27/souls-arena-verify-{local,docs,live}.json`.

증거 스크린샷 `reports/evidence-2026-12-27/`:

| 파일 | 내용 |
|---|---|
| `souls-01-arena-start.png` | 시작 아레나 조망 — 보스·석주 6·화로 4·상자/배럴·봉인진 |
| `souls-02-pillar-shatter.png` | 보스 돌진 → 석주 박살 + 물리 파편 비산 + `PILLAR REDIRECT` + `STUNNED` |
| `souls-03-brazier-fire.png` | 화로 전도 → 바닥 화염 지대 + `BURNING` 보스 |
| `souls-04-pillar-leap.png` | 기둥 차고 도약 → 공중 낙하 내려찍기(황금 궤적) |
| `souls-05-mobile.png` | 390×844 모바일 — 터치 버튼 6개 + 조이스틱 + HUD |

핵심 단언: `intactPillars` 6→5 · `brokenPillars` 0→1 · `debrisCount > 0` · `activeFires > 0` · `bossHp` 감소(돌진 1000→955, 화상 996→976, 낙하 1000→940) · `bossState == 'stunned'` · `parryCount` 2회 → `bossState == 'stagger'` · `vaultCount` 1 · `plungeCount` 1.

---

## 한계 · 다음

- 사운드는 Web Audio 합성이라 코드상 오프라인 렌더·무클리핑만 확인했고 **사람 귀 청음과 Safari/Firefox 재생은 미검증**이다.
- 밸런스(보스 1000 HP·패턴 간격)는 자동 검증만 통과한 초기값이라 사람 손 플레이 데이터가 필요하다.
- 보스 1종·1룸 한정. 모바일은 단일 터치 조이스틱(멀티터치 동시 입력은 버튼별 포인터 분리로 지원).
- SwiftShader 소프트웨어 렌더링에서는 15–20 fps 수준(하드웨어 GPU 기준 설계).

## 라이선스

- 본 프로젝트 코드: MIT (`LICENSE`)
- `vendor/three.module.min.js`: Three.js r160, MIT (`vendor/THREE-LICENSE.txt`)
