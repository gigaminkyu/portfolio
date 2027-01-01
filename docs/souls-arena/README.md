# The Pillar Warden — 기둥의 파수꾼 (v5.0 · PC 전용 · 65본 스켈레탈 모션 리빌드 · CC0)

**3D 소울류 1룸 보스 아레나 v4.4 — PC 전용(키보드·마우스) · CC0 PBR `.glb` 기사/보스 · 평면 반사·웜 셰인·모션 블러 · 스쿼시&스트레치 + 피격 리액션 + 천/바닥 클리핑 방지 · 중독 트릭 4종(#13·#14·#4·#8).**

- 라이브: <https://gigaminkyu.github.io/portfolio/souls-arena/>
- 원본: `work/souls-arena/` · 배포: `portfolio/docs/souls-arena/`
- 스택: 순수 HTML5 + ES Modules + **Three.js r160 로컬 번들**(`vendor/three.module.min.js`, MIT) + `GLTFLoader`/`BufferGeometryUtils`/`ShaderPass`(MIT, `vendor/three/addons/`)
- 외부 요청 0 — 모델 10.3 MB(CC0 GLB 9개) + PBR 텍스처 4.7 MB(Poly Haven CC0 6장) + 절차 텍스처/오디오. 출처·라이선스 전문은 [`CREDITS.md`](./CREDITS.md).


## v5.0 — 스켈레탈 모션 리빌드 (2027-01-01) — "캐릭터가 모션이 없어 ㅈ간지 모션" → 진짜 뼈대 + 클립

v4.5의 정적 단일 메시(통짜 rigid GLB를 통째로 기울이기/돌리기만 하던 것)를 버리고 **65관절 `THREE.Skeleton` + `SkinnedMesh` + `AnimationMixer`** 로 근본 리빌드했다. 선지출 **$0**. 2027-01-01 GitHub Pages(`docs/souls-arena`)·itch.io HTML5 ZIP 배포 완료.

### 에셋 (전부 CC0 · 상세 `CREDITS.md`)
- **`assets/models/v5-knight.glb` (2.54 MB)** — Quaternius CC0 *Universal Base Characters* 65본 스켈레톤 + *Modular Character Outfits Fantasy*(Male_Ranger, 스키닝 9메시 26,082 tris) + *Universal Animation Library*(UAL1) 13클립(Idle_Loop, Sword_Idle, Jog_Fwd_Loop, Sprint_Loop, Roll, Death01, Hit_Chest, Walk_Loop, Jump_Loop, Sword_Attack, Attack_Windup/Strike/Recover). 기사·보스가 각각 `SkeletonUtils.clone` 으로 따로 사용(체급·팔레트·판금·스케일 1.06 / 2.90).
- **`src/v5armor.js`** — 런타임 절차 다크 판타지 판금(헬름·큐이러스·폴드론·건틀릿·그리브·케이프)을 **같은 스켈레톤에 바인딩한 SkinnedMesh 6장(기사)/7장(보스)** 으로 생성(케이프는 spine_03→spine_02→pelvis→thigh 블렌드 웨이트). 대검·원형 방패만 `hand_r`·`lowerarm_l` 뼈에 리지드 부착. 팔레트: Fallen 강철/푸른 엠버 · Warden 흑철/호박.
- **`src/v5anim.js`** — **기사 24클립 + 보스 16클립**을 65관절 쿼터니언/위치 키프레임 `THREE.AnimationClip` 으로 직접 제작(`ClipBuilder`: 캐릭터 공간 오일러 → 본 로컬 쿼터니언, `pelvis` 이동, `sword:[x,y,z]` 로 `hand_r` 손목을 풀어 **검끝 방향을 지정**). 손가락은 UAL `Sword_Idle` 그립을 복사해 고정.
  - 기사: `p_idle` · `p_combo1/2/3`(횡베기→역횡베기→양손 오버헤드) · `p_heavy` · `p_thrust` · `p_sunder`(도약+수직 찌르기) · `p_roll_slash` · `p_riposte`(깊은 코일→0.10~0.13 s 스냅 찌르기→0.26 s 잔심) · `p_cinder` · `p_lance`(저자세 돌진) · `p_parry`/`p_parry_success` · `p_hurt` · `p_knock` · `p_quickstep` · `p_estus` · `p_mend` · `p_roll`(pelvis 360° 전방 텀블) · `p_leap` · `p_plunge` · `p_vault` · `p_counter_step` · `p_recover` (+ UAL Sprint/Jog/Death01).
  - 보스: `b_idle` · `b_walk` · `b_sweep_tele`/`b_sweep_hit` · `b_sweep2_tele`/`b_sweep_hit2`(2연속 백핸드) · `b_slam_tele`(대검 높이 치켜들고 고정)/`b_slam_hold`(떨림 루프)/`b_slam_hit` · `b_charge_tele`/`b_charge_go` · `b_whirl_tele`/`b_whirl_spin` · `b_phase_shift`(무릎→`EMBER UNBOUND` 포효→기립) · `b_stagger`(한쪽 무릎+검 지면, 검은 그로기/스턴/최후의 불씨 공용) · `b_recover` (+ UAL Death01).
- **`src/v5rig.js`** + **`src/rigs.js`** — 리그 빌더·`AnimationMixer`·X-ray 실루엣(SkinnedMesh가 같은 스켈레톤 공유)·잔상(고정 포즈 `SkeletonUtils.clone`).

### 게임플레이 연결 (`src/game.js`)
- `_posePlayer`/`_poseBoss` 전면 교체: 상태 → 클립 매핑, **크로스페이드 0.04~0.22 s**(`_anim` 가 이전 액션을 가중치 0으로 페이드), 상태 지속에 맞춘 `action.timeScale`, 원샷 클립 `clampWhenFinished`.
- **히트스톱 중 `mixer.timeScale = 0`** → 타격 프레임에서 뼈가 그대로 얼었다가 이어서 재생.
- `body`/`modelPivot` 래퍼는 보스 히트 릴·버클·스쿼시의 소형 additive 전용(메인 모션은 전부 클립).
- **검 궤적 리본·블레이드 글로우·패링 글린트**가 하드코딩 좌표가 아니라 **`hand_r` 에 붙은 실제 `rig.sword` 월드 행렬**(`swordBase`/`swordTip`)을 따라간다.
- **`_floorClampRig`** 를 본 월드 높이(foot/ball/calf/hand/Head) 기반으로 재작성.
- `style.css` **HUD 비침 버그 수정**: 숨김 선택자 목록이 `.screen.end { background… }` 와 이어 붙어 규칙이 깨져 있던 것을 `{ opacity:0; visibility:hidden }` 로 분리 → intro/killcam/epilogue/ended 에서 HUD가 확실히 숨는다.
- **도파민 추가**: 콤보가 이어질수록 궤적 리본 두께·밝기(`uGain`)·불씨·타격음 피치 상승, 공격/패링/보스 슬램 시 **다이나믹 사이드 앵글 카메라**(`camSide` 스프링)+FOV 펀치, 그로기 시 **황금 락온 링**(0xffd24a, 맥동 확대), 퍼펙트 패링 골드 링·`PERFECT`·리포스트 220 팝업·SLAYED 킬캠 유지.

### v5.0 검증 — **182/182 PASS** (`python3 tools/verify.py`) · 콘솔/페이지 에러 0
v5 실측(리포트 `reports/evidence-2026-12-28/souls-arena-v42-verify-local.json` → `v5`):
- 스킨: 기사 SkinnedMesh 45(판금 6)·보스 16(판금 7), 본 65, 스켈레톤 1, 클립 37/29, 검 부모 `hand_r`, 부착 오차 0.
- p_combo1 공격 1회 중 **본 월드 회전 스윙**: `upperarm_r` 최대 **179.8°**, `lowerarm_r` 156.6°, `spine_03` 91.8°, `thigh_r` 9.6°, 검끝 이동 **2.24 m**, 검-손 worldErr **0.0**, 크로스페이드 `p_idle→p_combo1` **0.05 s**.
- 히트스톱(heavy 95 ms): `mixer.timeScale = 0`, actionTime 0.317→0.317 고정(본 쿼트 변화 0), 종료 후 0.367 로 재개.
- 구르기: `p_roll`(fade 0.06 s) 중 `pelvis` 월드 회전 **179.5°**(전방 텀블) → `p_idle` 복귀.
- 보스 상태→클립: 17종 전부 일치, `sweep_tele` 팔 108.1°·`sweep_hit` 166.1°·`slam_tele` 171.2°(t=0.67 s 고정)·`slam_hit` 척추 32°, 그로기 `pelvis` Y 2.44→1.46 m·머리 56.3°, 페이즈 무릎 `pelvis` 1.48 m·포효 척추 55.7°.
- HUD: `body.ended` 에서 `.hud-player` opacity 0 / visibility hidden.
- 필: 궤적 샘플 12·`camSide` 0.56·스태거 락온 링 색 0xffd24a·스케일 1.26.
- 기존 165체크(중독 트릭 4종 포함) 전부 유지, v4.2 리그 내부 체크(Verlet 망토/천 콜라이더/스쿼시/니포 등)는 v5 스키닝 등가(스키닝 케이프·본 회전·히트스톱 동결·바닥 클램프)로 **정직하게 교체**.

### 증거 (전부 `read_file` 육안 검수)
- `reports/evidence-2027-01-01/souls-v50-action-sheet.png` — 25컷 컨택트 시트(기사 15·보스 9·킬캠 1)
- 대표 컷: `souls-v50-01-combo3-impact.png` · `souls-v50-02-perfect-parry.png` · `souls-v50-03-boss-slam-telegraph.png`
- 도파민: `souls-v50-04-riposte-220.png`(220·PERFECT 팝업) · `souls-v50-05-stagger-gold-lockon.png`(황금 락온)
- 비교: `souls-v50-compare-v45-vs-v50.png`(v4.5 통짜 정적 vs v5.0 스켈레탈 선더 슬램 히트 프레임)
- 원본 프레임 `reports/evidence-2027-01-01/v5-frames/*.png` · 캡처 스크립트 `tools/v5_evidence.py` · 리그 빌더 `tools/prep_v5_rigs.py` · 프로브 `tools/v5_probe.py`

### v5.0 UI 수정 — `J — RIPOSTE` 프롬프트와 보스 이름 겹침 (2027-01-01)
- `style.css` `.prompt` 의 `bottom: 118px` 이 보스 HUD(`.hud-boss`, bottom 26/30px, 높이 ~103px)의 첫 줄 `THE PILLAR WARDEN — KEEPER OF THE BROKEN HALL` 위에 걸쳐 있던 것을 분리했다. `.prompt { bottom: 156px }`(기본), `@media (min-width: 1200px)` 에서 `.prompt { bottom: 160px }`.
- 실측(1280×720): 프롬프트 533–560, 보스 머리 587–609 → **겹침 0, 간격 27px** (1920×1080 25px · 1024×640 31px). 수정 전에는 프롬프트 575–602 가 보스 이름 587–609 와 15px 겹쳤다.
- 증거: `reports/evidence-2027-01-01/souls-v50-05-stagger-gold-lockon.png`(수정 전) → `souls-v50-riposte-ui-fixed.png`(수정 후). 다른 모션·로직·카메라는 변경 없음, `python3 tools/verify.py` **182/182 PASS** 재확인.

### 솔직한 한계
- 전투 클립은 절차 키프레임이라 손가락은 고정 그립(개별 손가락 애니메이션 없음), 얼굴/시선은 헬름이라 없음.
- `p_roll` 중간 약 0.15 s 는 몸이 바닥에서 ~0.15 m 뜨는 다이빙 텀블 구간(스크린샷상 자연스럽지만 완전한 지면 밀착은 아님).
- `b_walk`·`b_charge_go`·`Jog/Sprint` 는 루트 모션이 없는 in-place 루프 → 발이 약간 미끄러질 수 있음(이동은 게임 코드가 위치를 옮김).
- 스키닝 케이프는 뼈 블렌드(물리 시뮬 아님) — v4.2 Verlet 망토 시뮬은 v5에서 은퇴.
- v4.5 정적 GLB 3종(`player-knight/boss-warden/knight-echo.glb`)은 비교·롤백용으로 `assets/models/` 에 남아 있음(게임은 로드하지 않음, 약 3.4 MB).


## v4.4 — 중독 트릭 패스 (2026-12-31) — #13 아슬아슬한 실패 · #14 즉시 재도전 · #4 완벽한 타이밍 · #8 하나의 자원 두 용도

v4.3의 비주얼 폴리시·v4.2 그래픽/필·오디오·밸런스는 전부 그대로다.

- **#13 니어미스 바.** 죽음 화면(`YOU DIED`)에 **WARDEN BROKEN 0~100 %** 진행도 바(보스 HP 실제 값만 사용)와 `localStorage`에 저장되는 `BEST` 마커(얇은 금선 + BEST 라벨)를 표시. 이번 판이 최고 기록이면 `NEW BEST` + `NEW BEST — n% DEEPER`(첫 기록은 `FIRST MARK SET`), 아니면 현재 지점(붉은 채움)과 최고 기록 선을 나란히 두고 `ALMOST THERE — n% SHORT`(15 % 이내) / `n% SHORT OF BEST`. 격노·최후의 불씨 단계는 보스 HP 0으로 치지 않고 실제 HP만 반영. 프로필 키 `pillarwarden.v3.profile`의 `bestBossPct`.
- **#14 즉시 재도전.** 사망 즉시(킬캠 첫 프레임부터) `PRESS R — RETRY` 힌트가 뜨고 **`R`·`Enter`·화면 클릭·`RETRY R` 버튼 한 번**으로 확인 창·페이드·메뉴 없이 그 자리에서 재시작. 사망 화면 등장도 킬캠 1.1 s 뒤 1.2 s → **0.35 s**. 상태 리셋 실측 **0.2~0.4 ms**(키다운→핸들러 종료 0.5 ms) — HP·EMBER·에스투스·스태미나·보스 HP/자세/페이즈/화상·기둥 6/6·화로 4·화재·파편·콤보·리본 잔상·이펙트 풀·글린트·히트스톱·슬로모·쿨다운·글린트·최고 기록(유지) 전부 초기 상태 일치 검증.
- **#4 완벽한 타이밍.** `F` 패링 판정은 0.03~0.20 s(기존 170 ms 유지), 그 앞 **100 ms(0.03~0.13 s)가 PERFECT 구간**. 퍼펙트 시 ⓐ 2프레임 금색 섬광(0.034 s에 소멸) ⓑ Web Audio 고음(2093/2794 Hz)+저음(104→46 Hz) 타격음 `perfectParry()` ⓒ 히트스톱 0.13 → **0.17 s** ⓓ 자세 피해 ×2(30→60, KNEEL 서약 중에도 즉시 STAGGER) ⓔ EMBER 24→**48** ⓕ `PERFECT PARRY / COUNTER ×2 · J` 배너 + `PERFECT` 플로팅 ⓖ **2.0 s 카운터 창**: 다음 RIPOSTE 110→**220**(`PERFECT RIPOSTE ×2`, 카운터 히트에도 ×2 적용 후 소모). 글린트(160 ms 전) 반응은 일반 패링, 한 박자 늦춘 패링이 PERFECT.
- **#8 하나의 EMBER, 세 가지 용도.** EMBER는 공격 적중으로만 차고(자연 회복 0). Cinder 40 · Lance 35 외에 신규 **`G` MEND = EMBER 60을 태워 30 회복**(0.5 s 무장, 0.25 s 시점 회복). 가득 찬 EMBER로 회복을 고르면 반격기가 사라지고, 스킬을 고르면 회복이 사라진다. 스킬바에 `G MEND` 슬롯(준비 시 금색), HP 60 % 미만·엑스투스 0일 때 `G — MEND · EMBER 60` 프롬프트.
- **보강 점검(#9/#3).** 예고: 스위프 0.72 s(복구 0.62 s)·슬램 0.88~0.90 s(0.84 s)·차지 0.68~0.70 s·회전 0.88~0.90 s — 0.5 s 이상 유지, 추가 변경 없음. 콤보 미터: 2.4 s 타이머 + 적중 리필 + CHAIN ×1.35 그대로.
- 검증: **167/167 PASS** (`python3 tools/verify.py --docs`), v4.4 신규 37항목 포함, 콘솔/페이지 에러 0. 증거 스크린샷: `reports/evidence-2026-12-31/souls-v44-01..07`.

## v4.5 — 니어미스 바 라벨 겹침 수정 (2026-12-31)

죽음 화면 니어미스 바에서 `BEST` 마커 라벨(금색)과 바 상단 우측의 `BEST n%` 태그가 오른쪽 끝(예: BEST 90 %)에서 `BESBEST 0%`처럼 겹치던 버그를 수정.

- 바 상단 우측의 중복 `BEST n%` 태그는 제거(비움). 기록 경신 시의 `NEW BEST` 배지만 유지 — `BEST n%` 표기는 바 **하단 우측** 한 곳.
- 헤더(`WARDEN BROKEN` / `NEW BEST`)와 마커 라벨 사이에 전용 여백(`.nm-head` margin-bottom 24px)을 두어 `0 %`에 붙어도 왼쪽 라벨과 겹치지 않음.
- 금색 마커가 오른쪽 끝(≥ 90 %)에 붙으면 `BEST` 라벨을 마커 왼쪽(`.flip`)으로 접어 트랙(0~100 %) 안에 유지.
- 검증: `v44_nearmiss_marker_label_clear_of_header_90` · `v44_nearmiss_marker_label_clear_of_header_zero` 항목 추가 — 169/169 PASS. 증거: `reports/evidence-2026-12-31/souls-v44-02-nearmiss-fixed.png`.

## v4.3 — 비주얼 폴리시 패스 (2026-12-31) — "번지는 주황 안개"와 바닥 룬 경쟁 제거

v4.2의 모델·PBR·블룸(존재)·어포던스 3종·스쿼시&스트레치·리액션·반사·모션 블러·치마 클리핑·오디오·밸런스는 전부 그대로다. 게임플레이 로직 변경 0 — 렌더·조명·발광 커브만 손봤다.

- **블룸은 진짜 발광체에만.** `UnrealBloomPass` strength 0.5 → 0.22, radius 0.38 → 0.30, threshold 0.9 → 1.05, 노출 1.12 → 1.0. 어두운 아레나가 주황 헤이즈에 잠기지 않고 금장·석재 대비가 살아난다.
- **중앙 룬인 원반의 양보.** 17.4 m 가산 룬 원반 opacity 0.62 → 0.30(색 0xc2a86c → 0xa6946e), 내부 반전 룬 0.34 → 0.15, 매 프레임 0.56±… → 0.27±… / 0.13±…. 바닥 금선이 보스·기사 실루엣과 경쟁하지 않는다(2페이즈 `pk` 가산은 유지).
- **등불 → 작은 따뜻한 섬.** 화로 화염 스프라이트 1.42/1.08/0.96 → 1.04/0.80/0.70(코어 0.46/0.36, 불꽃 중심을 그릇에 재정렬), 화로 글로우 2.8 → 1.9(0.40 → 0.24), 화로 점광 7.5/d12 → 4.2/d9.5(decay 2.0), `fireLight` 10 → 3.6(기본 강도 8 → 3.2, 화염 지대 22 → 9), 벽 횃불 5.0 → 3.0. hemi 0.5 → 0.34, warm rim 0.95 → 0.62, moon 1.3 → 1.75, cool rim 0.85 → 1.25.
- **네온 파랑 아치 제거.** 창 글로우 색 0x4768ff → 0x38508c, base 0.42 → 0.24(2페이즈 lerp 유지), GLB 고딕 창 emissive 1.5 → 0.72. 빛줄기(god ray) 0.66×, 부유 불티 78 → 44개·크기 0.2 → 0.13, 모트 0.5 → 0.36.
- **HUD 겹침 수정.** 좌하단 `E CINDER` / `Q LANCE` 칩이 보스 이름·체력바와 겹치던 문제: 세로 스택으로 변경(왼쪽 26 px·아래 24 px·폭 126 px) → 중앙 보스 HUD와 충돌 없음.
- 검증: **130/130 PASS** (`python3 tools/verify.py`), 콘솔/페이지 에러 0.

## v4.2 — 그래픽·타격감 패스 (2026-12-28) — 정적 GLB 위에 얹은 4가지

v4.1의 모델·PBR·블룸·어포던스 3종(기둥 균열·화로 하이라이트·패링 글린트)·퀵스텝/저스트 회피·히트스톱·SIX OATHS·CHOIR OF ASH·`packages/` 3종과 밸런스는 전부 그대로다. 오늘 3개 쇼츠(밤달곰 타격감 9요소 · 비상계단 3D 그래픽 12요소 · 치마/망토 클리핑)에서 빠져 있던 것만 정밀하게 얹었다.

### ① Squash & Stretch — 묵직한 탄성 (만화풍 아님)
- **적용 대상** — 양쪽 GLB 루트(`holder.scale`): 보스 최대 **±9.5 %**, 기사 **±7.5 %**, 감쇠 **140 ms**(`V42_SQUASH`), 체적 보존(`scaleXZ = 1/√scaleY`, 오차 0).
- **엔벨로프** — `f(u) = (1-u)^1.6 · cos(1.35πu)`: 타격 순간 압축(1) → 영점 교차 → 작은 반발(−0.12) → 0. **히트스톱 동안 얼어붙어** 타격 프레임의 실루엣을 그대로 보여 준다.
- **트리거** — 강공/피니셔 적중(보스 +0.08(+체인 0.09), 기사 스트레치 −0.042), 일반 약공(보스 +0.03~0.034 / 기사 −0.018), 패링 성공(보스 +0.068 / 기사 −0.05), 기사 피격(기사 +0.07 / 보스 −0.022), 리포스트(+0.095, 160 ms), 그로기(+0.09), 페이즈 전환(+0.08), 퍼펙트 회피(−0.05), 퀵스텝(−0.04).

### ② 강한 Hit Reaction — 휘청임 + 무릎 꿇기(정적 단일 메시 한계 안에서)
- **일반 강타 리액션(뒤로 젖혀짐)** — 보스 `reel` 임펄스: 강타 1.0 / 약공 0.32 / 패링 0.75 / 아츠 0.9 / 리포스트 1.15, `e^(−9.5t)·cos(14t)` 감쇠(≈0.42 s). 힙 `body.rotation.x −0.115·k` + 상체 `modelPivot.x −0.135·k`로 상체가 뒤로 젖혀진다.
- **그로기/스턴/리포스트/페이즈 전환 무릎 꿇기** — GLB가 정적 단일 메시라 다리 관절이 없으므로, 발바닥을 축으로 **실루엣을 22 % 수직 압축 + 13 % 확장**(`kneelComp`, `scaleXZ = 1/√scaleY`)하고 앞으로 숙이며(힙 +0.12 rad, 상체 0.10 rad) **몸통을 옆으로 기울여**(bodyRoll ≈ 0.08–0.15 rad, sway) 주저앉은 자세를 만든다. 머리·어깨가 내려가고 대검 끝은 지면에 붙는다.
  - `stagger`(2.0–2.6 s)·`stunned`(2.2 s)·`phase_shift`(1.6 s)·`last_stand`(2.4 s) 상태 포즈 + **리포스트 버클**(0.62 s `sin(πu^0.72)` 오버레이) → 회복(`recover`) 후 원래 키로 돌아온다(`totalY` 1.0).
  - **대검 지면 낙하** — 그로기 진입 순간 대검 끝 지점에 스파크 14 + 먼지 8 + 금속음(`hitMaterial('iron')`).
- **정직한 한계** — 단일 메시라 실제 관절 굴곡은 불가능하다. 무릎 꿇기는 "수직 압축 + 전방 숙임 + 몸통 기울임"으로 읽히게 했고, 바닥 클램프가 로브 자락이 지면에 닿는 곳에서 멈춰 "뜨는" 자세를 막는다.

### ③ 3D 그래픽 3요소 — Planar Reflection · 웜 셰인(SSS 느낌) · Motion Blur
- **Planar Reflection (`src/reflection.js`, 새 파일)** — 바닥 평면 y=0 기준으로 카메라를 거울 반사한 가상 카메라로 씬을 **작은 HalfFloat 타깃(512×288 HIGH / 320×180 MID)**에 한 번 더 렌더(사선 근평면 클리핑으로 바닥 아래 차단, 그림자맵 재사용, 그림자는 재렌더 안 함)하고, 바닥에 **한 장의 투명 오버레이 원판**(반지름 13.2 m, `renderOrder −1`, polygonOffset)으로 합성한다.
  - **연마된 중심 석판** (r < 6.16): 은은한 반사(alpha ≈ 0.34×fresnel). **중앙 붕괴(phase 2) 때 `centerK → 0`으로 중심만 닫힌다**.
  - **물 웅덩이** (6.2 < r < 13.2): 4-옥타브 fbm 마스크(`smoothstep(0.54,0.67)`)로 불규칙한 웅덩이만 반사, 잔물결 왜곡 + 5탭 블러 + 그레이징 프레넬. 중앙 붕괴·불기둥 상태에서도 유지된다.
  - **비용 제어** — 라이브 루프에서는 3프레임마다(HIGH) 갱신하고 fps<40이면 12프레임, 소프트웨어 GL(fps<15)이면 첫 프레임 후 정지. 일시정지/캡처 중에는 `renderOnce()`(강제)에서만 렌더된다. LOW 품질에서는 꺼진다.
  - 톤: 차가운 틴트(0.86,0.91,1.0) · alpha ≤ 0.62 · 블룸 문턱(0.90) 아래라 과번짐 없음.
- **웜 셰인 / Subsurface 느낌** — 두 기사 GLB의 `MeshStandardMaterial`에 `onBeforeCompile`로 **Fresnel + 역광(back-lit) 투과** 항을 주입(`totalEmissiveRadiance += uSheenColor · uSheenK · fres · (0.22 + 0.78·trans)`):
  - `uSheenLight`는 가장 가까운 **화로 그릇 / 중앙 불빛(불기둥·화염 지대)**, 기사에게는 보스 가슴 룬도 후보. 빛이 표면 뒤에 있을 때 가장 밝아 갑옷 가장자리·망토 끝·어깨에 따뜻하게 번진다.
  - `uSheenK`: 기사 0.15(+근접 0.12), 보스 0.17(+2페이즈 0.10 · 무릎 꿇기 0.08 · 근접 0.08), 최대 0.42 클램프. Fresnel 지수 2.6(기사)/2.9(보스).
  - **불기둥(용암) 투과광** — 페이즈 2에서 기둥 잔해가 분출하는 0.6 s 동안 그 주위에 **fresnel-가산 열기 껍질**(`CylinderGeometry`, `CHIMNEY_AURA_FRAG`)을 씌워 불기둥 가장자리가 따뜻하게 번진다.
- **Motion Blur (`src/main.js` `MotionBlurShader`, `ShaderPass`)** — `RenderPass → MotionBlur → Bloom → OutputPass` 순서의 8탭 **방사형(zoom) 블러**.
  - **속도/순간 게이트** — 강공(0.72·w)·낙뢰(0.78)·강습(0.92)·찌르기(0.65)·퀵스텝(0.85)·롤(0.5)·카운터 스텝(0.72)·리포스트(0.8)·보스 돌진(0.6)·카메라 펀치(최대 0.55+0.35)·**퍼펙트 회피 0.24 s 홀드(k=1.0)**.
  - **철저한 클램프** — `uStrength = k × 0.034`(화면의 최대 3.4 %), 중심은 선명하고 가장자리로 갈수록 커진다. **k < 0.0008이면 패스 자체를 비활성화**(정지 시 0 비용·0 흐림), k는 26/s로 급상승, 5.2/s로 감쇠(≈0.2 s). HIGH 품질(컴포저)에서만.

### ④ 치마/망토 클리핑(관통) 방지
- **Verlet 망토(48노드) 콜라이더** — `VerletCape._collide`: ① 몸통 캡슐(반지름 0.30 m) + 좌우 다리 캡슐(0.155 m)을 `rig.inner` 공간에 두어 **롤·퀵스텝의 몸 회전을 그대로 따라간다** → 노드를 밀어낸다. ② **뒤판 클램프**: 어깨 아래 노드는 `capeFrame`(척추) 공간에서 몸통 평면(z ≤ −0.04) 뒤·어깨 폭(|x| ≤ 0.50) 안에 머문다(롤 중에도 등 뒤 유지). ③ **실제 바닥 높이**: `floorY + 0.06` — **분지 붕괴(바닥 −1.2 m)에서도 분지 바닥을 따른다**.
  - 매 프레임 `stats`(post-clamp 감사: `minCapsuleGap`, `minFloorGap`, `maxLocalZAfter`) + 누적 `totals`(클램프 횟수·클램프 전 최대 침투) 기록. 검증 실측(롤): floor 104회·capsule 316회·angle 27회 클램프, 클램프 전 침투 최대 0.27 m, **클램프 후 침투 0**.
- **바닥 클리어런스 클램프(양쪽 리그)** — GLB의 실제 정점 780(기사)/796(보스)개(최하단 48개 + ±x/±z 극점 + 등간격)를 매 프레임 모델 행렬의 y행에 투영해 **최저점이 floorY+4 mm 아래로 내려가지 않게 힙 피벗을 그만큼 올린다**(`_floorClampRig`).
  - 롤 한가운데에서 기사가 머리부터 바닥을 뚫던 문제(원시 침투 최대 0.26 m) → **0 침투**(플레이어 minY = floorY + 0.004).
  - 무릎 꿇기(그로기)에서 로브 자락이 0.86 m 잠기던 문제 → 자락이 지면에 닿는 높이에서 멈춘다(원시 0.86 → 0). 보스의 넓은 자락이 모든 무릎 자세에서 지면 위에 머문다.
  - 정적 GLB의 스컬프트 망토/옷자락 자체는 메시 변형이 불가능하므로, **바닥 관통은 이 클램프**로, **천 시뮬레이션 관통은 캡슐/평면 클램프**로 막는다.

### ⑤ 보너스 — 칼날 앵커 `footY` 보정
- v4.0부터 `rig.sword`/`swordGlow`(칼날 트레일 리본·칼날 글로우 앵커)가 모델의 `footY`(+0.94) 보정 없이 `holder` 원점 기준으로 놓여 **실제 칼날보다 0.94 m(보스는 2.59 m) 아래**에 떠 있던 문제를 바로잡았다. 이제 하이라이트 리본·칼날 글로우가 기사의 검을 그대로 따라간다.
- 패링 글린트는 종전처럼 모델 메시 실측 칼날선(`modelHilt/modelTip` + `localToWorld`)을 직접 쓰므로 이중 보정 없음. 검증: 앵커-실제 칼날 위치 오차 **0.000 m**(양쪽).

### v4.2 검증
`python3 tools/verify.py` (로컬 / `--docs` / `--live`) — **130 단언**(기존 95 + 그래픽/타격감 35):
- **스쿼시&스트레치** — 강타 적중 보스 압축(≥0.05, scaleY·scaleXZ·체적 오차 ≤0.01) + 기사 스트레치, 히트스톱 중 동결 → 0.6 s 후 1.0 복귀, 약공/패링/피격/리포스트 트리거.
- **리액션** — 강타 뒤로 젖혀짐(힙·상체 음의 회전) vs 약공 작음, 그로기/스턴 `kneelK=1`·`kneelComp ≥ 0.18`·`totalY ≤ 0.82`·전방 숙임 0.05–0.24 rad·몸통 기울기·머리 숙임, 리포스트 버클→회복, 페이즈 전환 무릎 꿇기, 바닥 클램프 후 침투 0.
- **반사·셰인·오라** — 반사 활성/렌더 수 증가/화면 픽셀 차(바닥 영역 평균 차)·중앙 붕괴 시 `centerK→0`·리셋 시 복귀, 셰인 셰이더 컴파일+유니폼(0.08–0.42)·무릎/2페이즈 상승, 불기둥 열기 껍질(peakK ≥0.3, 5프레임 이상)·리셋 시 소거.
- **모션 블러** — 정지 시 k=0·패스 비활성, 강공/퀵스텝/퍼펙트 회피에서 k·strength(≤0.034)·패스 적용, 감쇠 후 비활성, 블러 on/off 프레임 픽셀 차.
- **천/바닥 클램프** — 롤 중 floor/capsule/angle 클램프 발동 + post-clamp 감사(침투 0), 분지(−1.2 m)에서 바닥·클램프가 분지 바닥 추종, 플레이어 롤 클램프, 칼날 앵커 오차 0, `getError()==0`.
- 증빙 PNG **6장 추가**(1280×720): `souls-v42-01-reflection-glow.png` · `souls-v42-02-squash-reaction.png` · `souls-v42-02b-kneel-stagger.png` · `souls-v42-03-motion-blur.png` · `souls-v42-04-cloth-clipping.png` · `souls-v42-05-chimney-sheen.png`. 리포트: `reports/evidence-2026-12-28/souls-arena-v42-verify-*.json`, `souls-arena-v42-audio.json`.

### v4.2 솔직한 한계
- **정적 GLB 단일 메시** — 관절 굴곡이 없어 "무릎 꿇기"는 수직 압축+숙임+기울임으로 표현했다. 스컬프트 망토/옷자락 자체를 시뮬레이션하지는 않는다.
- **소프트웨어 GL(SwiftShader) 검증 환경** — 실제 GPU 60 fps 실측은 이 환경에서 불가(리플렉션 패스 1회 추가·모션 블러 8탭 패스를 HIGH에서만 켜고, fps<40이면 반사 주기를 늦추게 설계). Safari/Firefox·실기기 미검증.
- **반사 품질** — 고해상도 거울이 아니라 512×288 저해상도 + 5탭 블러의 "젖은 석조" 톤이다. 평면 반사라 카메라가 수평선 아래로 내려가면(발밑 시선) 비활성.

## v4.1 — 어포던스 패스 (2026-12-28) — 설명 없이도 읽히는 행동 신호 3종

기존 모델·PBR·블룸·퀵스텝/잔상/저스트 회피·히트스톱·SIX OATHS·CHOIR OF ASH·`packages/` 3종은 100% 보존하고, 첫눈에 "부순다 / 넘어뜨린다 / 지금 막는다"가 읽히도록 시각 신호만 다듬었다.

### ① 부술 수 있는 맹세 기둥 — 금빛 균열 이음새 + 오스 룬 링
- **균열 이음새(seam shell)** — 모든 온전한 기둥 표면에 가는 금빛 균열 + 작은 룬 마디(다이아몬드) 이음새 레이어(`tex.seam`, additive, `src/arena.js` `_buildPillars`)가 상시 표시된다. 100% 온전할 땐 절제된 앰버(`seamLevel 0.20`, 맥동 0.14~0.20)로 "부서질 돌"임을 조용히 알린다.
- **금 가면 더 밝게** — `hp 1`이 되는 순간 `seamLevel 0.42`(≈2.1×)로 치솟고 v4.0의 균열 셸(`crack shell` 0.82~1.0)과 앰버 글로우가 함께 켜진다. 기둥에서 **떨어지는 돌가루가 0.16 s 간격(≈6/s, 온전할 때 1.6 s 간격 ≈0.6/s)**으로 늘고, 3번에 1번 금빛 부스러기가 섞인다.
- **오스 룬 링(oath ring)** — 기둥 밑동 바닥(반지름 ≈1.58 m)에 얇은 이중 링 + 룬 눈금 24개 + 추상 오스 문양 12개 + 다이아몬드 6개(맹세 6개)를 그린 룬 링(`tex.oathRing`). 천천히 회전하며 온전할 때 0.22~0.30, 금 가면 0.46~0.52로 밝아지고, 기둥이 부서지면 꺼진다. 카메라 가림 페이드 중에는 함께 흐려진다.
- 톤 규칙: 과한 네온/게임 버튼 금지 — 저채도 앤티크 앰버(`0xffb25a`) + additive 얇은 선만.

### ② 넘어뜨릴 수 있는 화로 — 근접 앰버 하이라이트 + 미세한 흔들림 + 쏟아지는 방향
- **근접 판정** — 플레이어가 4.2 m 이내(1.4 m에서 최대) 또는 **보스가 5.0 m 이내**(1.6 m에서 최대 0.9)면 화로 `hl`이 0→1로 차오른다(`Arena.update(dt, ctx)`에 플레이어·보스 좌표 전달).
- **하이라이트** — 받침(그릇 `bowlMat.emissiveIntensity` 0→1.05) + 화로 글로우(0.36) + 발밑 얇은 앰버 링(`tex.ring`, 0.62)이 켜지고 불꽃이 커지며(×1.1) 더 빠르게 흔들린다.
- **미세한 흔들림** — 다리 그룹(`inner`)이 ±0.022 rad(≈1.3°) 느린 주기(7.4/6.3 Hz)로 기울며 불꽃 끝도 같은 방향으로 기운다 — "망설이는 화로".
- **쏟아지는 방향감** — `toppleBrazier(brazier, dir)` 순간부터 넘어지는 0.42 s 동안 매 0.03 s 2발씩 불씨가 **넘어지는 벡터(`dir`) 원뿔**로 쏟아지고(`embers(coneDir)`, `sparks(coneDir)`), 바닥에 닿는 `_finishBrazierTopple`에서 26발 불씨 + 18발 스파크가 같은 방향(보스 쪽)으로 한 번 더 퍼진다. 검증 실측: 넘어진 방향 정렬도 평균 0.8~0.9(불씨 20여 발).

### ③ 패링 타이밍 — 크로스 글린트(십자 섬광)
- **신호** — 적이 실제로 패링 가능한 공격(`sweep_tele`·`sweep2_tele`·`slam_tele`·지연 내려찍기의 `slam_hold`)이 **착지하기 0.16 s 전**(`PARRY_GLINT_LEAD`)에, 대검 칼날(메시 실측 칼날 선의 42 %, hilt→tip)에 길고 날카로운 **십자 섬광**(차가운 백색 `0xe6f3ff` + 안쪽 금빛 `0xffd98a`)과 가슴 룬(`coreGlow`)에 작은 차가운 다이아 섬광을 0.20 s 동안 터뜨린다(`tex.glint` 4점 별, `effects.glint()` 스냅-아웃 후 급소멸).
- **차가운/황금빛 스파크** — 같은 지점에서 차가운 스파크 10발 + 황금 스파크 8발 점멸. 넓은 소프트 글로우는 쓰지 않아 보스 실루엣이 날아가지 않는다.
- **정직한 텔** — 패링 불가 공격(돌진 `charge_tele`, 회전 `whirl_tele`, 충격파, 불기둥)에는 글린트가 뜨지 않는다. 지연 내려찍기(`slam_delayed`)는 `slam_tele`에서는 뜨지 않고 `slam_hold` 끝에서만 뜬다.
- **반응 검증** — 글린트가 뜬 그 프레임에 패링을 누르면 11프레임(≈0.18 s) 뒤 착지하는 일격이 `parry_success`로 받아쳐진다(패링 윈도 0.03~0.20 s 안). 텍스트 힌트 0.
- **패링 과번짐 진정** — v4.0 패링 성공 컷에서 기사 전신을 하얗게 덮던 넓은 소프트 글로우(1.8×0.42)와 46발 스파크를 → 칼날 교차점의 **십자 별**(`glint` 1.9 + 1.2) + 30발 타이트 스파크 + 0.14 글로우로 교체하고, 기사 골드 플래시 계수(0.55→0.34)를 낮춰 실루엣이 선명하게 남는다.

### v4.1 검증
`python3 tools/verify.py` (로컬 / `--docs` / `--live`) — **95 단언**(기존 77 + 어포던스 18):
- **기둥** — 온전한 기둥의 절제된 균열·룬 링(emissive 단계) → 균열 시 seam·crack·ring 상승 + 돌가루 6/s 대 1/s → 파괴 시 룬 링 소등.
- **화로** — 멀 때 하이라이트 0 → 플레이어/보스 근접 시 hl≥0.7·링·그릇 emissive·기울기·글로우 → 전도 시 spill≥8·방향 일치(±0.01)·불씨 정렬도 ≥0.35·화염 지대 생성.
- **패링 글린트** — 패링 가능 일격 0.16 s 전 1회 발화(블레이드 y 1–3.6, 가슴 룬 y 2.5–4.2, 스프라이트 3) · 글린트 반응 패링 성공(간격 6–13프레임) · 0.2 s 후 소멸 · 패링 불가 돌진은 0회 · 지연 내려찍기는 `slam_hold`에서만 · 패링 컷 과번짐 진정(flashK ≤0.32, 글로우 ≤0.16).
- 증빙 PNG 8장(1280×720): `souls-v40-0{1..6}-*.png` + **`souls-v41-01-pillar-affordance.png`**(금빛 균열·룬 링 기둥 + 하이라이트 화로) · **`souls-v41-02-parry-glint.png`**(패링 타이밍 십자 섬광, 선명한 실루엣). 리포트: `reports/evidence-2026-12-28/souls-arena-v41-verify-*.json`, `souls-arena-v41-audio.json`.

## v4.0 — 달라진 것 (2026-12-28)

### 1. CC0 GLB 모델 (상세: `CREDITS.md`)
| 파일 | 역할 | 출처 | 라이선스 | 크기 | 삼각형 |
|---|---|---|---|---|---|
| `assets/models/player-knight.glb` | THE FALLEN — 플레이어 (흑철 판금·푸른 안광·장검+원방패) | Mint `armored-skeleton-knight` | CC0 1.0 | 1.14 MB | 18,594 |
| `assets/models/boss-warden.glb` | THE PILLAR WARDEN — 보스 (뿔 투구·호박 안광 슬릿·금장 흑갑·대검) | Mint `black-armored-knight` (받침 원판 3,397삼각형 제거) | CC0 1.0 | 1.24 MB | 15,585 |
| `assets/models/knight-echo.glb` | 예비 — 뿔 달린 흑기사 | Mint `low-poly-dark-fantasy-knight` | CC0 1.0 | 0.99 MB | 19,062 |
| `gothic-window.glb` · `wall-brazier.glb` · `knight-statue.glb` · `tomb-greatsword.glb` · `lion-banner.glb` · `bone-throne.glb` | 고딕 창 6개 · 벽 화로 6개 · 기사 석상 2개 · 무덤 대검 · 붉은 사자기 5개 · 뼈 왕좌 | Stuffin3D (512px, PNG→JPEG 재인코딩) | CC0 1.0 | 합 7.0 MB | 각 ~30k |
| `assets/tex/dark_brick_wall_*` · `cobblestone_floor_08_*` (diff/nor_gl/arm 1k) | 벽·바닥·석주 PBR | Poly Haven | CC0 1.0 | 4.7 MB (6장) | — |

- 세 캐릭터 GLB는 정적 단일 메시(PBR 1K diffuse/ORM/normal 내장)다. v3.1의 스프링 골격(`body→spine→chest→…`)은 그대로 돌되, 관절 그룹에 메시를 두지 않고 **`modelPivot`(inner 자식)에 GLB를 장착**해 `body`(골반) 스프링이 모델 전체를, `spine/chest` 스프링이 `modelPivot`으로 감겨 모델 전체의 기울기·비틀림·무게이동·무릎 꿇기·전도가 실린다.
- 검기 리본 앵커(`rig.sword`)는 **메시에서 실측한 칼날 선**(플레이어 hilt `(-0.282,0.064,0.025)` → tip `(-0.671,-0.771,0.562)`, 보스 hilt → tip 1.434u)에 배치해 모델의 실제 검을 따라간다.
- X-ray 실루엣(`createPlayerSilhouette`)은 GLB 메시를 그대로 복제(3메시: fill + rim + cape)해 기둥 뒤에서도 앰버 에코가 뜬다.
- 적재: `src/models.js`가 `GLTFLoader`로 9개 GLB + 6장 PBR을 로드 → `Game.attachModels(models)` → `Arena.attachProps(models)`·`applyPbrTextures(pbr)`. 타이틀의 `loadLine`이 진행률을 표시하고, 캐릭터 GLB가 없으면 시작 버튼이 잠긴다(박스 로봇 폴백 없음).

### 2. PC 전용 (모바일 UI 전면 제거)
- `#touchUI`·플로팅 조이스틱·`.tbtn` 8버튼·`howto-list-touch`·`#pauseBtn`·`body.touch` CSS/JS 전부 삭제. `index.html`/`style.css`/`src/*.js`에 잔존 0.
- 입력: `WASD`/방향키 · `J/K/E/Q/F(L)/R/Tab/M/P/H` · 마우스 `LMB`(약공)·`RMB`(강공/드래그 자유시야)·`MMB`(패링) · `SPACE`/`SHIFT`(회피) · `Enter`(시작/재시작).
- 720px 이하 좁은 창에서는 터치 버튼 대신 한 줄 안내(`Best played on desktop (keyboard & mouse)`)만 표시.

### 3. 타격감 · 전투 피드백
| 항목 | 수치 / 구현 |
|---|---|
| 차등 히트스톱 | 약공 **45 / 60 / 75 ms** · 강공 **95 ms** · 패링 **130 ms**(+슬로모 0.25s@0.35×) · 리포스트 **150 ms**(+줌 펀치) · 피격 **65 ms** · 오의 95~110 ms |
| 방향성 카메라 셰이크 | `effects.shakeDir(dx,dz,amount,dur)` — 타격 벡터를 따라 2.25주기 감쇠 정현(무작위 멀미 없음) · `shake(amount)` 트라우마와 합성 |
| FOV 펀치 | `addCamFx(punch, zoom, dx, dz)` → `camZoom*9`(줌) + `camPunch*3.5`(확대) + 방향 오프셋 |
| 3중 피드백 | ① 금속 스파크(16~52발)+앰버 glow ② GLB 머티리얼 **hit flash**(`rig.setFlash`, scene-linear 0.04 스케일 — 실루엣이 날아가지 않음) ③ 강공/내려찍기 **바닥 충격파 링 + 먼지** |
| 오디오 동기화 | `hitMaterial('armor'/'stone'/'wood'/'iron'/'hurt')` 저역 펀치 + 금속 링잉 · 패링 = 종(1568/2349 Hz) + 합창 **duck 0.30(≈-10.5 dB, 0.16 s)** · 스윙 피치 변조(+7%/콤보) |
| 입력 버퍼 | **160 ms** (`INPUT_BUFFER`) — 약공·강공·패링·회피·E/Q 전부 |
| 구르기 캔슬 | 약공은 히트 후 40 ms, 그 외 오의(heavy/thrust/sunder/roll_slash/cinder/lance/recover/counter_step)는 **회수 후반 50 %**(`hitTime+(dur-hitTime)*0.5`)부터 회피로 캔슬(스태미나 8) |
| drift forgiveness | 락온 해제 시 공격/회피 방향이 보스와 ±0.62 rad 이내로 빗나가면 오차의 70 %를 부드럽게 보정(`_aimAssist`) — 강제 스냅 없음 |
| oneshot protection | HP 15 % 초과 상태에서 단타 치명타를 받으면 죽지 않고 **HP 1 %**로 한 번 버팀(`oneshotUsed`, `NOT YET` 배너 + 붉은 충격파), 다음 치명타는 사망 |
| 체간 붕괴 | 보스 체간 100 → `stagger`(2.0~2.6 s, 무릎 꿇기 모션) → `J` RIPOSTE 110(또는 스턴 시 90) |

### 4. 회피 — 퀵스텝 vs 롤 · 잔상 · 저스트 회피 · 카운터 스텝
- **퀵스텝(락온 중 / 무입력 백스텝)** — 스태미나 16, 0.34 s, 초속 34 m/s 지수 감속(총 ≈3.5 m), 무적 0.03~0.24 s, 낮은 자세·강한 전방 기울기, `quickstep` SFX, FOV 스냅 **+3.4°**.
- **전술 롤(락온 해제 또는 보스 반대 방향으로 크게 이동 / 이동기 도약·볼트)** — 기존 0.42 s 구르기, 스태미나 20, 무적 0.05~0.30 s, FOV 스냅 +2.6°.
- **잔상(AFTERIMAGE)** — GLB 메시 지오메트리를 공유하는 풀 12개(`createAfterimagePool`), 퀵스텝 0.055 s 간격 최대 5겹·롤 0.04 s 간격, 앰버/애쉬 반투명(NormalBlending)이 빠르게 소멸. 발밑 재/먼지 퍼프 트레일 + FOV 스냅.
- **저스트 회피(PERFECT DODGE)** — 구르기/퀵스텝 무적 프레임 중 보스 공격이 실제로 적중(`bossAttackPlayer` → `'dodged'`)하면 발동: 슬로모 **0.22 s @ 0.35×**, 기사 골드 플래시 + 골드 충격파 + 잔상 2배(3겹 이상), 합창 duck 0.25(≈-12 dB) + 호흡/바람 스냅, `PERFECT DODGE · COUNTER-STEP OPEN · J` 배너, **1.2 s 카운터 윈도**.
- **카운터 스텝 슬래시(COUNTER STEP)** — 윈도 안에 `J`: 보스 옆구리로 활주 후 **46 피해·체간 28**, 골드 초승달 2겹 + 충격파 링, 히트스톱 110 ms + 슬로모 0.1 s, 스파크 34발, EMBER +16.

### 5. 시네마틱 아트 디렉션 ($0 Three.js)
- `EffectComposer` + `UnrealBloomPass`(threshold 0.90 · strength 0.50 · radius 0.38 — 횃불·칼날·안광·불기둥·룬만 번짐) + `OutputPass`, `ACESFilmicToneMapping`(exposure 1.12), `PCFSoftShadowMap`(HIGH), `FogExp2` 인디고 틸(`0x08111d`, 0.0148).
- 조명: 차가운 달빛 키 `0x9ab6ea`(1.3) + 쿨 림 `0x8fb6ff`(1.15) vs 화로·벽 화로 앰버 풀(`0xff7a30`, HIGH 4등 + 2등) + 보스 백 림 `0xffa25a`(HIGH 30) + 2단계 `rimCool` 주홍 전환.
- 바닥 `cobblestone_floor_08` PBR(color 0x6a7182) 위 회전 봉인진, 벽·석주·버트레스·난간 `dark_brick_wall` PBR, 금장은 저채도 앤티크 골드(0x9c7c3e).
- 고딕 스테인드 글라스 창 6개(역광 emissive, 2단계에서 주홍), 벽 화로 6개(2겹 불꽃 스프라이트 + 글로우 + 2점광), 기사 석상 2개, 사자기 5개, 무덤 대검, 뼈 왕좌.
- 타이틀 키아트·본게임 모두 같은 차가운 달빛/앰버 화염 색온도.

### 6. v3.1 시스템 보존
SIX OATHS 6기둥·비문·Ending A/B(`THE SEVENTH OATH`) · CHOIR OF ASH(절차 IR 리버브·HRTF·72→84 BPM) · `phase_shift` 1.6 s + 바닥 붕괴·불기둥 굴뚝 · LAST BREATH 킬캠 · LIVING RUBBLE · NEW VOW(NG+) · 카메라 가림 0.24 페이드 + 앰버 X-ray · 4박자 PRACTICE 튜토리얼(SKIP) · `packages/` 독립 모듈 3종.

### 7. v4.0 검증 (당시 기록 — **77 단언**)
`python3 tools/verify.py` (로컬 / `--docs` / `--live`) — **77 단언**: PC 전용 마크업·CSS·JS(터치 0) · GLB 9개·+PBR 6장 검증(파일 존재·총량 ≤20 MB·CREDITS) · 모델 장착(18,594 / 15,585 삼각형, 텍스처 3맵, 소드 앵커, 실루엣 3) · 프롭 21개 · PBR 맵 적용 · 외부 요청 0 · 콘솔/페이지/요청 에러 0 · `[가-힣]` 0 · 금지 문구 0 · 타격감 수치(45/95/130/150/65 ms, 방향 셰이크 감쇠, 버퍼 0.16, duck −10.5 dB, oneshot) · 회피(퀵스텝/롤 선택, 잔상 ≥3, FOV 2.4–4.2°, 저스트 회피, 카운터 스텝) · v3.1 보존(오스 6·붕괴·킬캠·엔딩·튜토리얼·시야 가림·프로필·키바인딩) · 오디오 오프라인 20렌더(클리핑 0, 피크 ≤ −1 dBFS) · 증빙 PNG 6장(1280×720). 증빙: `reports/evidence-2026-12-28/souls-v40-0{1..6}-*.png`, `souls-arena-v4-verify-*.json`, `souls-arena-v4-audio.json`.

---

## (v3.1 이하 기록 — 아래 내용은 v4.0/v4.1에서도 유효한 시스템의 역사 문서)


**3D 소울류 1룸 보스 아레나 — v2.1: 카메라 시야 처리(기둥 페이드 + X-ray 실루엣) · 100% 영문화.**
v2.1에서는 플레이어가 기둥·벽·보스 뒤로 가려질 때의 카메라 시야를 처리하고(② 가림 기둥 페이드 + ① X-ray 실루엣), 게임 안의 한국어 문자열을 전부 걷어내 영어 UI만 남겼다.
v1의 파괴·상호작용 뼈대(금 간 석주 6개 박살·물리 파편·화로 4개 전도/화상·기둥 도약·잔해 볼트·보스 돌진 유도 3초 스턴·패링/체간·에스트)를 그대로 유지하면서, 분지형 콤보 체인 + EMBER 게이지 오의 + 3D 검기 리본/블레이드 트레일 + 고딕 다크판타지 실루엣/조명으로 갈아입혔다.

- 라이브: <https://gigaminkyu.github.io/portfolio/souls-arena/>
- 원본: `work/souls-arena/` · 배포: `portfolio/docs/souls-arena/`
- 스택: 순수 HTML5 + ES Modules + **Three.js r160 로컬 번들**(`vendor/three.module.min.js`, MIT) — 빌드 스텝 0, CDN·외부 요청 0, 이미지·사운드 파일 0장
- 모든 텍스처는 런타임 `CanvasTexture` 23종, 모든 소리는 Web Audio 합성, 모든 모델·물리(망토 Verlet 포함)는 코드

---

## 조작

| 동작 | 데스크톱 | 모바일(터치) |
|---|---|---|
| 이동 | `WASD` / 방향키 (카메라 기준) | 좌하단 조이스틱 |
| 구르기 (무적 0.05–0.30s, 스태미나 20) | `Space` / `Shift` | **ROLL LEAP** 버튼 |
| **J → J → J** 3연타 (14 / 16 / 24) | `J` / 좌클릭 | **LIGHT** |
| **J → K** 엠버 돌진 찌르기 (Ember Thrust, 34) | 2타 안에 `K` | LIGHT → **HEAVY** |
| **J → J → J → K** 낙뢰 내려찍기 (Sunder Slam, 55 AoE) | 3타 후 `K` | LIGHT×3 → **HEAVY** |
| **구르기 → J** 회피 돌진 베기 (Roll Slash, 22) | 구르기 중/직후 0.28s 안에 `J` | ROLL → **LIGHT** |
| **기둥 도약 / 잔해 볼트 → J** 공중 처단 내려찍기 (Plunge Cleave, 60 AoE) | 공중에서 `J` | 약공 |
| **패링 → J** ★ 처형 일격 (RIPOSTE, 110) | 체간 붕괴·스턴 중 근접 `J` | 약공 |
| **E** 화염 베기 (Cinder Arc, 45 · EMBER 40) | `E` | **CINDER** 버튼 |
| **Q** 강습 돌진 (Lance Dash, 36 · EMBER 35 · 무적) | `Q` | **LANCE** 버튼 |
| E→Q / Q→K 체인 보너스 | `CHAIN ×1.35` | 동일 |
| 강공 단독 (38, 기둥 1방 파괴) | `K` / 우클릭 | **HEAVY** |
| 패링 (0.03–0.20s 판정) | `F` / `L` / **MMB** | **PARRY** |
| 에스트 플라스크 ×3 (+45) | `R` | **ESTUS** |
| 락온 토글 | `Tab` (기본 ON) | **LOCK** (기본 ON) |
| 카메라 자유 회전 | 캔버스 클릭 → 포인터 락 + 마우스 / **락 없으면 RMB 드래그** | **열린 화면(캔버스) 드래그** (v3.1) |
| 음소거 / 일시정지 / 도움말 | `M` / `P` / `H` | — |

체간(자세) 게이지: 보스 체간 100. 패링 성공 시 +50, 강타·낙하 공격으로 누적. 가득 차면 **체간 붕괴 2.6초** — 받는 대미지 1.5배, 이때 `J`가 **RIPOSTE**로 이어진다.

---

## v2.1 — 카메라 시야 처리 & 100% 영문화 (2026-12-27)

### 카메라 시야 처리 (② 가림 기둥 페이드 + ① X-ray 실루엣)

- **판정** — `Game.updateCamera()`가 실제 카메라 위치(줌·셰이크 반영 후)에서 플레이어의 세 시선(정강이 y+0.3 · 가슴 y+1.0 · 머리 y+1.5)을 `Arena.updateCameraOcclusion()`에 넘긴다. 온전한 석주(`intact && hp > 0`)는 반경 0.88·높이 6.4 원기둥, 벽 세그먼트·버트레스는 방향 박스, 보스는 반경 1.25·높이 5.2 원기둥으로 선분 교차를 검사한다(교차 파라미터 t는 0.001–0.985로 제한 — 카메라 바로 앞이나 플레이어 뒤쪽 객체는 제외).
- **② 페이드** — 시선을 막은 석주만 기둥별 복제 머티리얼(샤프트·받침·주두·금 장식)의 `opacity`를 `1 → 0.24`로 감쇠(λ 12, `transparent = true`, `depthWrite = false`), 시야가 열리면 λ 7로 되돌려 정확히 `opacity 1 / transparent false / depthWrite true`로 복원한다. 흐려진 기둥이 밤 배경에서도 유리 기둥처럼 읽히도록 차가운 자체 발광을 아주 약하게 더한다(`GHOST_EMISSIVE`). 벽 세그먼트·버트레스도 같은 판정·페이드를 갖춘다(카메라가 r ≤ 18로 제한돼 실제로는 거의 걸리지 않음). 부서진 기둥은 판정에서 빠지고, 페이드 중 기둥이 부서지거나 `reset()`되면 즉시 원복된다. 균열 셸·글로우는 페이드 중 함께 어두워진다.
- **① X-ray 실루엣** — `createPlayerSilhouette()`가 플레이어 리그의 큰 메시(바운딩 구 반경 ≥ 0.115, 50개)와 Verlet 망토를 같은 지오메트리·같은 부모로 복제해(포즈 애니메이션 상속) `depthTest: false`, `depthWrite: false`, `transparent: true`, renderOrder 18(가산 BackSide 림, 1.12배) / 19(앰버 필) 두 겹으로 그린다. `playerOccluded`일 때만 λ 14로 나타나고 시야가 열리면 λ 9로 사라진다. 보스가 카메라–플레이어 사이에 있을 때는 페이드 없이 이 실루엣만 보여준다.
- **디버그** — `getState()`에 `cameraOcclusionEnabled`, `occludedPillars`, `occludedWalls`, `occlusionByBoss`, `playerOccluded`, `playerSilhouetteVisible`, `silhouetteK`, `silhouetteMeshes`, `pillarFade`, `camPos` 추가. `__SOULS_DEBUG__.triggerCameraOcclusion(idx)`(기둥 뒤·카메라 앞을 잇는 시선에 플레이어 배치 — 그 자리가 상자·화로로 막혀 있으면 다음 기둥/거리를 자동 선택), `__SOULS_DEBUG__.setCameraOcclusion(bool)` 추가.
- **일시정지 최적화** — `game.paused` 동안 RAF 루프가 더 이상 매 프레임 다시 그리지 않는다(마지막 화면 유지, `__SOULS_DEBUG__.step()`에서만 렌더). SwiftShader 검증이 288s → 99s로 빨라지고 GPU 프로세스도 안정적이다.

### 100% 영문화

- `index.html` · `style.css` · `src/*.js`의 사용자 노출 문자열(타이틀·aria-label·title 툴팁·HUD 라벨·보스 부제·배너·프롬프트·모바일 터치 버튼·시작/승리/패배 화면·조작 안내·통계 라벨)을 전부 영어로 교체했다. `[가-힣ㄱ-ㅎㅏ-ㅣ]` 스캔 결과 **게임 소스 0건 · 렌더 DOM(시작·전투·HUD·승리·패배·모바일) 0건**.
- 모바일 터치 버튼: `CINDER / LANCE / PARRY / LIGHT / ROLL LEAP / HEAVY / ESTUS / LOCK` (aria-label 포함 영어).
- `<html lang="en">`, `<title>The Pillar Warden — 3D Souls-Like Boss Arena</title>`. 이 README는 개발 문서라 한국어를 유지한다.

---

## v2 — 콤보 스킬 & EMBER 오의

### 분지형 콤보 체인 (입력 버퍼 0.32s + 캔슬 윈도우)

| 입력 | 기술 | 피해/체간 | 히트스톱 | 특징 |
|---|---|---|---|---|
| `J` | 1타 가로 베기 | 14 / 9 | 45ms | 금빛 리본 아크 + 블레이드 트레일 |
| `J → J` | 2타 역방향 올려베기 | 16 / 10 | 60ms | 아크 방향 반전, 스파크 증가 |
| `J → J → J` | 3타 회전 마무리 | 24 / 15 | 75ms | 스핀 아크 + 카메라 펀치 |
| `J → K` / `J → J → K` | **Ember Thrust** 돌진 찌르기 | 34 / 20 | 80ms | 22m/s 전방 돌진, 경로 위 상자·화로·기둥 타격, 주황 화염 리본 |
| `J → J → J → K` | **Sunder Slam** 낙뢰 내려찍기 | 55 / 30 (반경 4.2) | 110ms | 하늘에서 낙뢰 3줄기 + 황금 균열 링 + 이중 충격파 — **금 간 기둥·상자·화로까지 파괴** |
| `구르기 → J` | **Roll Slash** 회피 돌진 베기 | 22 / 14 | 60ms | 구르기 캔슬(0.10s 이후) 또는 구르기 직후 0.28s 윈도우, 넓은 초승달 검기 |
| `볼트/기둥도약 → J` | **Plunge Cleave** 공중 처단 | 60 / 40 (반경 4.6) | 110ms | 황금 균열 링 + 카메라 줌 펀치 + 낙뢰 |
| `패링/스턴 → J` | ★ **RIPOSTE** 처형 일격 | **110** | **140ms** | 짧은 슬로모(0.26s) + 카메라 줌 클로즈업 + 폭발적 금/주황 스파크 + `RIPOSTE` 배너. 체간 붕괴를 소비하고 보스는 휘청 후 복귀 |

- 모든 검격에 **실제 3D 검기 리본 아크 메시**(가산 혼합 glow, 스윕·확산·페이드) + **블레이드 리본 트레일**(검 밑동→끝을 프레임마다 샘플링한 나선형 리본, 커스텀 셰이더로 나이 감쇠)이 붙는다.
- 콤보가 올라갈수록 히트스톱(45→60→75→110→140ms)·카메라 펀치/줌·스파크 수·SFX 피치(+7%/단계)가 커진다.
- 우측 **콤보 카운터**: `3 HIT`, 기술명(`J · J · J` / `EMBER THRUST` / `SUNDER SLAM` / `ROLL SLASH` / `PLUNGE CLEAVE` / `RIPOSTE` / `CINDER ARC` / `LANCE DASH` / `CHAIN · K`), 체인 열리면 `CHAIN ×1.35`.

### EMBER 게이지 (0–100) & 오의

- **충전**: 콤보 적중(5/6/8, 강공 10) · 패링 +20 · 기둥 유도 +15 · 화상 틱 +2 · 플런지 +16 · 처형 +25. HUD 좌상단 `EMBER` 바(40 이상에서 `ready` 금테).
- **`E` — Cinder Arc (화염 베기, EMBER 40, 쿨 1.0s)**: 전방 부채꼴(반경 6.8m·±0.9rad) 거대 화염 검기 파동 — 45 피해·체간 26, 범위 안의 **화로를 넘뜨려 바닥을 불태우고** 상자·기둥도 파괴.
- **`Q` — Lance Dash (강습 돌진, EMBER 35, 쿨 1.8s)**: 0.02–0.26s **무적 프레임**의 고속 관통 돌진(24m/s) + 4개 잔상, 관통 피해 36·체간 20.
- **체인 보너스**: `E → Q`(1.5s 안) 또는 `Q → K` 연계 시 배율 **×1.35** 적용 + `CHAIN ×1.35` 표시·전용 차임·카운터 증가. (E: 45 → Q 49 / Q: 36 → K 51)
- 데스크톱 좌하단 **E/Q 각진 미니멀 스킬 슬롯**(쿨다운 마스크·준비 상태 금테), 모바일 터치 패드에 **CINDER(E)/LANCE(Q)** 버튼(50px, 겹침 0).

---

## v2 — 고딕 비주얼 & 디자인 업그레이드

### 플레이어 — THE FALLEN
- 박스 팔다리 → **다층 흉갑(육각 흉갑 + 3단 복부 라멜 + 고릿 + 금 켈)**, **날카로운 3단 견갑(스파이크 셸)**, **기사 투구(뾰족 정수리 + 발광 바이저 슬릿 + 볼가드 + 크레스트)** + **5절 깃털 플룸**(속도에 따라 뒤로 눕는다).
- **Verlet 물리 망토**: 6×8(48점) 격자 천 시뮬레이션(중력·바람·감쇠·3회 제약 반복·바닥 충돌·법선 재계산)이 어깨에서 실제로 휘날린다 — 금 간 금박 테두리·균열 무늬 `capeTexture`.
- **룬 각인 롱소드**: 발광 절삭날 양쪽 엣지 + 룬 풀러(교차 글리프) + 각진 퀼리언 가드 + 금 폴멜.

### 보스 — THE PILLAR WARDEN
- 박스형 로보트 → **웅장한 고딕 판금 실루엣**: 6각 흉갑 2단 적층 + 켈 + 스파이크 칼라, **층층 겹친 견갑(아이코사헤드론 + 2단 스파이어 플레이트 + 금 트림)**, 3단 다리(퀴스·콘 니코프·그리브·웨지 사바톤·스퍼), **뾰족 왕관 + 두 개의 거대한 굽은 뿔 투구**, 분노한 브로우·발광 눈 슬릿·이마 보석.
- **회전하는 엠버 코어 링 3겹**(금 링 + 룬 틱 링 + 내부 링, 각각 다른 축·속도로 회전) + 발광 옥타헤드론 코어.
- **찢어진 다크 망토 띠 6장**(양쪽 3장씩, 금박 끝단, 달려들 때 크게 휘날림).
- **양날 룬 대검**: 발광 엣지 2겹·룬 풀러·교차 룬 글리프·긴 퀼리언·코어 보석.
- **제2형태 `EMBER UNBOUND`**: 대검 엣지·룬·눈이 불타는 오렌지로 각성, **어깨 틈새 엠버 벤트가 점등**, 아레나 외곽 엠버 라이트 14개·창문·갓레이가 붉게 물들고 림라이트가 주황으로 전환.

### 아레나 & 건축
- **기둥**: 매끈한 원기둥 → **12홈 플루티드 고딕 석주**(정점 변위 지오메트리) + 8각 2단 받침·금 몰딩·4잎 보스 + 금 인레이 밴드 + **종형 주두·8각 아바쿠스·4 코로켓·아치 스프링거·첨탑 피니클**; 부서지면 **9니 톱니 잔해 밑동**(파편 왕관 + 금 균열 링).
- **바닥**: **어두운 습석 플래그스톤**(물웅덩이·젖은 하이라이트 스트릭 텍스처) + Phong 스페큘러로 달빛/화로 반사, **중앙 봉인진 회전** + 반대 회전하는 내부 룬 링(발광 펄스, 2페이즈에 적열).
- **화로**: 삼각 철제 발판(발톱·X 브레이스·2겹 링) + 늘어진 사슬 3줄 × 3링 + 삼각 핀리얼 + **이글거리는 숯 침대(8개 숯덩이)** + **2층 불꽃(외부 3 + 흰 코어 2 스프라이트)** + **위로 솟는 불씨 파티클** + 화로별 주황 포인트라이트 4개(점멸).
- **조명/대기**: 차가운 청회색 달빛 + **쿨 백 림라이트**(실루엣 분리) + 따뜻한 프론트 림 + 화로 포인트라이트 + **갓레이 빛줄기 6개**(가산 콘, 천천히 흔들림) + **부유하는 불씨 78 + 잿가루 64**(상승/표류) + 모트 150 + 별 260 + 달 + 거리 Fog.
- **벽**: 높낮이 다른 20각 폐허 벽 + 버트레스 + **고딕 첨탑(스파이어·금 파이널)** + **란셋 창 발광**(달빛 → 2페이즈에 붉게).

### HUD (다크 미니멀 금/아이보리 선 유지 — 둥근 카드·네온 그라데이션 없음)
- 좌상단: HP·스태미나 + **EMBER 바(0–100, 40 ready 금테)** + 에스트.
- 좌하단: **`E` CINDER ARC / `Q` LANCE DASH 각진 슬롯**(쿨다운 마스크, 준비 금테, EMBER 부족 시 흐림). 모바일에서는 숨기고 터치 패드 왼쪽 열에 **CINDER/LANCE 버튼**.
- 우측: **콤보 카운터**(`N HIT` + 기술명 + `CHAIN ×1.35`).
- 기존 보스 바·체간 바·상태(`STAGGERED · STUNNED · BURNING · PHASE II · POSTURE BREAK NEAR`)·배너(`RIPOSTE` 금색) 유지.

---

## 보스 — THE PILLAR WARDEN / 기둥의 파수꾼

체력 1000, 50% 이하에서 **제2형태(EMBER UNBOUND)**. 모든 공격은 바닥 경고(부채꼴·원·차선·원형)와 눈·검의 점화로 미리 알린다.

| 패턴 | 텔레그래프 | 판정 |
|---|---|---|
| ① 가로 휩쓰기 | 오른쪽 어깨 젖힘 + 부채꼴 경고 0.72s (2페이즈 0.6s) | 전방 5.4m·±76°, 22 피해. **패링 가능** |
| ② 내려찍기 + 충격파 | 검을 머리 위로 + 착탄점 원형 경고 0.9s | 직격 2.65m 28 피해(**패링 가능**), 충격파 반경 2.2→9.2m 16 피해(구르기 무적만 통과). 충격파는 **온전한 기둥에 막힌다** |
| ③ 돌진 | 웅크림 + 15m 차선 경고 0.7s | 17m/s(2페이즈 19), 32 피해·넉다운. **온전한 기둥에 박히면 기둥 박살 + 보스 −45 + 3.0초 스턴**(EMBER +15) |
| ④ 화염 휠윈드 (2페이즈) | 검 점화 + 4.6m 원형 경고 0.9s | 2초간 회전 돌진, 0.55초마다 반경 4.35m 18 피해 |

보스의 공격은 주변 석주·상자·화로도 함께 부순다 — **화로를 보스 쪽으로 넘겨줄 수도 있다**.

---

## 파괴·환경 상호작용 (전부 실제 시뮬레이션 · v1 그대로 유지)

| 오브젝트 | 수명 | 파괴 시 |
|---|---|---|
| **금 간 석주 6개** (반경 9m 링) | HP 2 (약공 1·강공/엠버 스러스트 1·낙하/선더 1·충격파 1·돌진 즉시) | 금박 균열 셸 점등 → 박살: 돌 파편 16 + 금 파편 4(InstancedMesh 물리 — 중력 26, 바닥 반사 0.32, 회전, 벽 반사), 돌먼지 2층, 금빛 섬광, 히트스톱 60ms, 균열 링, 셰이크. 밑동(0.95m)은 **볼트 대상** |
| **나무 상자 3 + 배럴 4** | 1타 | 구르기·대시로 들이받아도 파괴. 목재 파편 11–12 + 철편 2. 보스가 지나가면 밟고 부순다 |
| **화로 4개** | 1회 전도 | 공격·구르기·보스 공격·Cinder Arc로 넘어가며 0.42s 회전 → **바닥 화염 지대**(반경 2.7m, 14초), 그을음 데칼 영구 잔존. 지대 안의 보스는 **화상 22 dps + 체간 10/s + EMBER +2/tick**, 플레이어도 9 dps |

### 외부 오브젝트 활용 이동 3종
1. **기둥 차고 도약(Pillar Leap) → 낙하 내려찍기(Plunge Cleave)** — 온전한 기둥 2.15m 안에서 기둥 쪽 입력 + `Space`(스태미나 18). `vy 9.6` 상승 후 공중 `J` → `vy −13.5` 급강하. 반경 4.6m **60 피해**, 체간 +40, 히트스톱 110ms, 황금 균열 링·이중 충격파·낙뢰. 주변 석주·상자·화로도 파괴.
2. **잔해 넘기(Vault)** — 부서진 기둥 밑동·상자·배럴 0.95m 안에서 그쪽 입력 + `Space`(스태미나 8). 0.5초 아치 궤적, 착지 후 0.75초 이동속도 +26%. 공중에서 `J` → **Plunge Cleave**.
3. **기둥 방패 / 유도** — 돌진 경로에 온전한 석주가 있으면 **보스가 기둥을 박살내고 스스로 −45 HP + 3.0초 스턴**(`PILLAR REDIRECT`). 내려찍기 충격파는 석주에 1 데미지를 주고 그 뒤로 차단된다.

---

## 디버그 / 쇼츠 캡처 훅 — `window.__SOULS_DEBUG__`

`pause()` 후 `step(dt)`(고정 1/60s 서브스텝)로 원하는 프레임을 정확히 잡는다.

```js
__SOULS_DEBUG__.pause(); step(1/60); advance(1/60); reset(); getState(); setOverview(true|false); hideBanner();
// v1 컷 트리거
__SOULS_DEBUG__.triggerBossChargeIntoPillar(idx?) / triggerBrazierTopple(idx?) / triggerPillarLeap(idx?)
__SOULS_DEBUG__.plunge() / triggerParry() / triggerVault()
// 조작 미러 (v2 추가: E/Q 오의·EMBER)
__SOULS_DEBUG__.attackLight() / attackHeavy() / cinder() / lance() / setEmber(0..100) / pressParry() / roll() / estus() / toggleLock()
// v2.1 카메라 시야 처리
__SOULS_DEBUG__.triggerCameraOcclusion(idx?) / setCameraOcclusion(true|false)
```

`getState()` 핵심 필드: `playerHp`, `bossHp`, `stamina`, `intactPillars`, `brokenPillars`, `debrisCount`, `activeFires`, `lastAction`, `fps`
+ v1 확장(`bossPosture`, `bossPhase`, `bossState`, `bossStunned`, `bossBurning`, `cratesIntact`, `braziersUpright`, `hitstop`, `parryCount`, `leapCount`, `plungeCount`, `vaultCount`, …)
+ **v2 확장**: `ember`, `emberMax`, `skillECd`, `skillQCd`, `attackKind`, `attackIndex`, `attackT`, `playerInvuln`, `rollSlashWindow`, `chainFrom`, `chainActive`, `chainT`, `attackMult`, `comboHits`, `comboLabel`, `chainFlash`, `thrustCount`, `sunderCount`, `rollSlashCount`, `riposteCount`, `cinderCount`, `lanceCount`, `chainCount`, `vaultCleaveCount`, `lanceGhosts`, `ribbonsActive`, `trailSamples`, `capeNodes`, `capeTip`, `camZoom`, `camPunch`, `slowmo`, `arenaPhase`, `dashDist`.
+ **v2.1 확장**: `cameraOcclusionEnabled`, `occludedPillars`(현재 시선을 막은 석주 인덱스), `occludedWalls`, `occlusionByBoss`, `playerOccluded`, `playerSilhouetteVisible`, `silhouetteK`, `silhouetteMeshes`(101), `pillarFade`(석주 6개 현재 opacity), `camPos`.

쿼리 파라미터: `?autostart=1`(타이틀 스킵), `?touch=1` / `?notouch=1`(터치 UI 강제).

---

## 파일 구조

```
work/souls-arena/
  index.html            HUD 마크업(EMBER 바·E/Q 슬롯·콤보 카운터) · 터치 버튼 8개 · 스크린
  style.css             다크 미니멀 HUD(각진 바·가는 금선), 모바일 레이아웃(390×844, 겹침 0)
  favicon.svg
  src/
    main.js             렌더러 · 카메라 · 입력(E/Q 포함) · RAF(일시정지 중 재렌더 생략) · __SOULS_DEBUG__(triggerCameraOcclusion·setCameraOcclusion 포함)
    game.js             플레이어 상태기계(+thrust/sunder/roll_slash/riposte/cinder/lance) · 보스 AI · EMBER/체인/콤보 · 카메라 펀치/줌 · 포즈
    arena.js            습석 바닥·회전 봉인진·고딕 벽/첨탑/란셋 · 플루티드 석주 6 · 화로 4 · 파편 물리 · 화염 지대 · 갓레이 · 앰비언트 불씨/잿가루 · 조명 · 2페이즈 점등 · v2.1 시선 판정/석주·벽 페이드
    rigs.js             플레이어/보스 절차 리그(다층 판금·투구·룬 검) + VerletCape(6×8) + v2.1 createPlayerSilhouette(림+필)
    effects.js          풀링 VFX: 먼지·불똥·파편·잔상·충격파·검 아크·3D 슬래시 리본·블레이드 트레일(셰이더)·낙뢰·지면 균열 링·셰이크
    textures.js         CanvasTexture 23종(습석 바닥·플루티드 기둥·금 균열·봉인진·불꽃·아크 리본·낙뢰·균열 링·갓레이·망토·달·천 등)
    audio.js            Web Audio 절차 합성 SFX 28종(thrust·sunder·riposte·cinder·lance·chain·emberReady 추가)
    hud.js              HP/스태미나/EMBER/에스트, E/Q 슬롯, 콤보/체인, 보스 바·체간·상태, 배너, 프롬프트, 스크린
    util.js             수학·시드 RNG
  vendor/three.module.min.js  Three.js r160 (MIT, 로컬 번들)
  tools/verify.py       Playwright 검증 + 증거 캡처 (로컬 · --docs · --live)
  LICENSE · README.md
```

---

## 검증

```
LD_LIBRARY_PATH=/workspace/.tools/sysroot/usr/lib/x86_64-linux-gnu python3 tools/verify.py          # 로컬
LD_LIBRARY_PATH=/workspace/.tools/sysroot/usr/lib/x86_64-linux-gnu python3 tools/verify.py --docs   # docs 빌드 (푸시 전)
LD_LIBRARY_PATH=/workspace/.tools/sysroot/usr/lib/x86_64-linux-gnu python3 tools/verify.py --live   # 라이브
```

Playwright Chromium(headless) + SwiftShader 소프트웨어 WebGL. `pause()` → 고정 1/60s `step`으로 결정론적으로 돌리고, 실제 키보드(`KeyW/J/K/E/Q/F/R/Space/Tab`)·터치 탭·조이스틱 이벤트도 함께 검증한다.

**결과 (2026-12-27, v2.1)**: 로컬 222/222 · `docs/` 빌드 222/222 · **라이브 222/222 PASS** — 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · Hangul 게임 소스 0 / 서빙 HTML 0 / 렌더 DOM 0. (v2.0 기록: 177/177)
리포트: `reports/evidence-2026-12-27/souls-arena-v2-verify-{local,docs,live}.json` (v1 기록은 같은 폴더의 `souls-arena-verify-*.json`과 `souls-0{1..5}-*.png`에 보존).

증거 스크린샷 `reports/evidence-2026-12-27/`:

| 파일 | 내용 |
|---|---|
| `souls-v2-01-arena.png` | v1과 같은 구도의 조망 — 고딕 첨탑 벽·회전 봉인진·플루티드 석주·화로·보스 새 실루엣·플레이어 망토 |
| `souls-v2-02-combo-slash.png` | `E` Cinder Arc 적중 — 화염 리본 아크·불씨·화로 전도·`1 HIT / CINDER ARC / CHAIN ×1.35`·E 쿨다운 |
| `souls-v2-03-riposte.png` | 2회 패링 → 체간 붕괴 → `J` **RIPOSTE** — 카메라 줌 클로즈업·금/주황 스파크·`RIPOSTE` 배너·`1 HIT` |
| `souls-v2-04-pillar-shatter.png` | v1과 같은 구도의 돌진 유도 — 금 간 고딕 석주 박살 + 물리 파편 + `PILLAR REDIRECT` + `STUNNED 2.9s` + 톱니 잔해 밑동 |
| `souls-v2-05-mobile.png` | 390×844 모바일 — 터치 버튼 8개(화염 E·강습 Q 포함, 겹침 0) + EMBER 바 + 조이스틱 + HUD |
| `souls-v21-01-english-hud.png` | v2.1 영문 HUD 전투 — `E` Cinder Arc 적중(`1 HIT / CINDER ARC / CHAIN ×1.35`), `souls-v2-02-combo-slash.png`와 같은 프레임 |
| `souls-v21-01b-start-english.png` | v2.1 시작 화면 — 영문 타이틀·부제 `KEEPER OF THE BROKEN HALL`·기능 5줄·`ENTER THE ARENA` |
| `souls-v21-02-camera-occlusion.png` | v2.1 카메라 시야 처리 — 기둥(인덱스 1) 뒤에 선 플레이어: 기둥 opacity 0.24 반투명 + X-ray 실루엣, 보스는 측면 |
| `souls-v21-03-mobile-english.png` | 390×844 모바일 영문 터치 버튼 8개(`CINDER · LANCE · PARRY · LIGHT · ROLL LEAP · HEAVY · ESTUS · LOCK`) + 영문 HUD |

핵심 단언(v2.1 추가분): 게임 소스 `[가-힣ㄱ-ㅎㅏ-ㅣ]` **0건**(index.html·style.css·favicon.svg·src 9파일) · 서빙 HTML 0건 · 렌더 DOM 0건(시작/전투/HUD/승리 `WARDEN FELLED`/패배 `YOU DIED`/모바일) · `<html lang="en">` · `triggerCameraOcclusion` → `occludedPillars=[1]` · 가림 석주 머티리얼 5종 opacity 0.24·transparent·!depthWrite · 다른 석주 opacity 1.0 유지 · 실루엣 101메시 표시(depthTest false·renderOrder 18/19) · `playerOccluded=true` → 시야 열림 → `occludedPillars=[]`·opacity 1.0·transparent false·depthWrite true 복원·실루엣 숨김 · 보스 가림(`occlusionByBoss`, 석주 페이드 없음) · 부서진 석주는 비가림·페이드 원복·`reset()` 복원 · `setCameraOcclusion(false/true)` 토글.

핵심 단언(v2 추가분): `J→J→J` 14/16/24 & 히트스톱 45/60/75ms · `J→K` **Ember Thrust 34** · `J→J→J→K` **Sunder Slam 55** + 금 간 석주 박살 + 상자/화로 파괴 · `구르기→J` **Roll Slash 22**(구르기 중 캔슬·직후 윈도우 둘 다) · `볼트→J` **Plunge Cleave** · `패링→J` **RIPOSTE 110** (히트스톱 140ms·슬로모·카메라 줌·배너 DOM) · `E` **Cinder Arc 45**(EMBER −40·쿨다운·화로 전도·체인 개방) · `Q` **Lance Dash 36**(무적·잔상 4·EMBER −35) · `E→Q` 49 / `Q→K` 51 (`CHAIN ×1.35`) · 리본 아크/블레이드 트레일 샘플 · Verlet 망토 이동 · 2페이즈 아레나 점등 · 모바일 8버튼 겹침 0·E/Q 탭 동작.

---

## 한계 · 다음

- 사운드는 Web Audio 합성이라 코드상 오프라인 렌더·무클리핑만 확인했고 **사람 귀 청음과 Safari/Firefox 재생은 미검증**이다.
- 밸런스(보스 1000 HP·EMBER 수급·오의 피해)는 자동 검증만 통과한 수치라 사람 손 플레이 데이터가 필요하다.
- 보스 1종·1룸 한정. SwiftShader 소프트웨어 렌더링에서는 10–20 fps 수준(하드웨어 GPU 기준 설계).

## 라이선스

- 본 프로젝트 코드: MIT (`LICENSE`)
- `vendor/three.module.min.js`: Three.js r160, MIT (`vendor/THREE-LICENSE.txt`)

---

## v3 — 데모에서 게임으로 (Phase 1 → 3 전량)

설계 단일 진실 공급원: `reports/souls-arena-v3-research-and-story-blueprint.md`.

### Phase 1 — 손맛 · 오디오 · 2페이즈 · 제품 셸
- **밸런스/버그**: 지배 전략(기둥 유도) 붕괴 — 유도 자기 피해 45→**30**, 스턴 3.0→**2.2s**, 스턴 RIPOSTE 110→**90**(붕괴는 110), 스태미나 규칙 `stamina ≥ cost×0.5`, 공격→구르기/패링 캔슬(히트 후 +8), E/Q 0.2s 버퍼, 패링 연타 페널티(0.45s 내 2회 → 판정 100ms), 텔레그래프음 4종 분리, `stunned` 1.25× 배수, 파편 `needsUpdate` 1회, 프레임당 `new Color()` 제거, 타이틀 `M/H/P` 시작 버그 수정, 수정 안개 반경 4.6 통일.
- **CARD 03 `CHOIR OF ASH`** — `packages/choir-of-ash-audio.js` (파일 0장): 측정 소프트클립 버스(comp −6 dBFS/knee 8/4:1 → WaveShaper 0.82→0.87), 절차 IR 리버브(Convolver 1.9s·τ0.45), HRTF Panner, 재질별 타격음 5종, 수직 레이어 악보(드론·전쟁 북·아르페지오·포먼트 합창·심장·종, **P1 72 → P2 84 BPM**), 상태 레이어 9종(`title·intro·p1·p2·last_stand·low_hp·ending_a·ending_b·defeat`). 오프라인 렌더 24회 **클립 0 · 최악 피크 −2.99 dBFS**.
- **`phase_shift` 1.6s** 전환 상태(무적·카메라 후퇴 8.6→12.5m·FOV 55→48·슬로모·80° 궤도) + P2 신규 무브 `sweep_double`(두 번째 패링 가능) · `slam_delayed`(정점 0.35s 정지).
- **셸**: 게임패드(표준 매핑 — 좌스틱·A/B/X/Y·LB/RB·LT·R3·Start), Pause/설정 오버레이(재개·재시작·음량 3종·품질 LOW/MID/HIGH·컨트롤·뮤트·VOW), 터치 Pause 44px, `localStorage` `pillarwarden.v3.profile`(bestTime·clears·endings·seenIntro·quality·volume·inscriptions·telemetry).
- **카피**: anti-slop 전면 교체 — 시작 화면 기능 5줄 삭제 → `Six oaths keep him standing.` + 접이식 `HOW TO FIGHT`, `ENTER THE HALL`, 배너 부제 0, 상태 배지는 예외만, 스킬 슬롯 키캡+1단어, 범례 기본 숨김(`H`).
- **품질 티어**: HIGH = UnrealBloomPass(0.55/0.4/0.82, half-res) + OutputPass(로컬 번들 `vendor/three/addons/`), MID = bloom off·파티클 60%·화로 라이트 2, LOW = 25%·라이트 0·pr 1; 롤링 3s FPS<45 자동 강하, freeze guard, 화염 지대 외곽 링.

### Phase 2 — SIX OATHS · 인트로 · 멀티 엔딩
- **CARD 01 `SIX OATHS`** — 기둥 6개 = 맹세 6개(`HOLD·WAIT·COUNT·BURN·KNEEL·REMAIN`). 온전한 기둥은 보스 강화(자세 ×0.75 / 회복 창 ×0.8 / 대검 ×1.1 / 화염 ×0.5 / 패링 자세 +30·붕괴 2.0s / REMAIN: HP 0에서 `last_stand` 2.4s→HP 120 1회), 부수면 비문 1줄 + 강화 소멸. 보스 HUD 맹세 점 6개(룬 이미지), 기둥 밑동 투영 비문(2.6s).
- **5초 무대사 인트로 컷시트** (문간 로우앵글 → 푸시인 아크 → 어깨 너머 → 전투 카메라, 0.22s 간격 기둥 차임 6타, 0.8s 후 입력 스킵, 2회차 자동 스킵, `?skipintro=1`), 북쪽 벽 부서진 문 아치.
- **바크 7종**(B1~B7, 1회성·우선순위·한 번에 1줄) + 자막, B4는 `phase_shift`에 연결.
- **멀티 엔딩**: 킬캠 → 3초 에필로그 → REMAIN 파괴 시 자동 **Ending A `LAST OATH BROKEN`**, 유지 시 4.0s 선택 창(`F — KNEEL · TAKE THE OATH` → **Ending B `THE SEVENTH OATH`** / `J — SUNDER` 또는 무입력 → A). 엔드카드 6칸(COMBAT TIME·PARRIES·OATHS BROKEN n/6·DEBRIS·ENDINGS FOUND n/2·BEST TIME), 타이틀 엔딩 문양 2칸 + `THE SIX OATHS` 도감.

### Phase 3 — 시그니처 스펙타클
- **CARD 02 `THE FLOOR GIVES WAY`** — 50% 전환 중 중앙 4.6m가 −1.2m 엠버 분지로 붕괴(`floorHeight(x,z)`), 슬래브 14파편, 이미/이후 부순 기둥 밑동은 **불기둥 굴뚝**(9s 주기·1.0s 예고·0.6s 분출·12 피해·구르기 무적 통과, `FireChimneyField`).
- **CARD 04 `LAST BREATH`** — 30Hz × 90샘플(3초) 링 버퍼 + 3키 스플라인 킬캠(측면 → 전면 로우 → 푸시인, 2.6s / RIPOSTE 킬 1.4s / 사망 캠 1.1s, 0.25× 이펙트, 12% 레터박스, 0.4s 후 스킵, 고정 스텝 결정론적).
- **CARD 05 `LIVING RUBBLE`** — 정착 파편 6개 이상 군집(공간 해시, 정착 이벤트 시에만) → 잔해 언덕(반경 1.3~2.4m, 높이 0.35~0.95m, 최대 6개): 볼트 대상, 화염 지대 r+0.8, 보스 돌진 시 1.0s 스턴 + 자기 피해 15.
- **`NEW VOW`(NG+)** — `VOW OF THE UNBROKEN`(기둥 파괴 불가·6맹세 온전 시 보스 피해 ×0.8), `VOW OF THE UNBOUND`(Nine Sols식 부정밀 패링 0.20–0.34s = 40% 칩, 자세 0).

### 재사용 패키지 (`packages/`)
| 모듈 | 파일 | 의존성 |
|---|---|---|
| CHOIR OF ASH | `packages/choir-of-ash-audio.js` + README + `dist/choir-of-ash-audio-1.0.0.zip` | 없음 |
| PILLAR OCCLUSION + X-RAY | `packages/pillar-occlusion-xray.js` + README + `dist/pillar-occlusion-xray-1.0.0.zip` | three |
| LAST BREATH | `packages/last-breath-killcam.js` + README + `dist/last-breath-killcam-1.0.0.zip` | three |

게임은 이 파일들을 직접 import한다(단일 소스). 오프라인 렌더 결과: `reports/evidence-2026-12-28/souls-arena-v3-audio.json`.

### 아트 에셋 (`assets/art/`)
`title-keyart.webp`(타이틀 배경 + 절차적 폴백), `oath-{hold,wait,count,burn,kneel,remain}.webp`(맹세 점 룬, `onerror` 제거), `stone-relief-albedo.webp`, `crest-seventh-oath(-512).webp`(Ending B 문장). `art-manifest.json` 참고.

### v3 검증
`python3 tools/verify.py` (로컬 / `--docs` / `--live`) — **188 단언**: Phase 1~3 전 기능 + 데스크톱·모바일(390×844) + 콘솔/페이지/요청 에러 0 + WebGL 컨텍스트 + `[가-힣]` 0 + 금지어 0 + 오디오 24회 오프라인 렌더. 증빙: `reports/evidence-2026-12-28/souls-v3-*.png`, `souls-arena-v3-verify-*.json`.


## v3.1 — 검은사막급 모션·조작 개편 + Wukong식 PBR 패스 + Practice Beats (2026-12-28)

사용자가 v3.0을 직접 플레이한 뒤 남긴 두 가지 평("좀 더 부드럽게 움직이고 사람처럼 — 검은사막 보면", "조작도 모바일 최적화인 게 좀 꼴받긴 하네")과 "검은신화 오공처럼 현실감 넘치게", "튜토리얼도 만들면 좋고"를 그대로 반영한 개편.

### ① 절차적 모션 — 스프링 관절 연쇄 + 이동 관성
- **포즈 블렌딩(하드 스냅 0)**: `rigs.js`를 `pelvis → spine → chest → head`, `armR → elbowR → handR(검)`, `armL → elbowL`, `legL/R → kneeL/R` 계층으로 재구성. `game.js`의 `_spring()`(반음함수 오일러 감쇠 스프링)으로 관절마다 다른 고유진동(골반 30 → 척추 24 → 어깨 20 → 팔꿈치 16 → 손목 12)을 주어 **골반 → 척추 비틀림 → 어깨 → 팔꿈치 → 손목** 순서로 위상차가 생긴다(예비동작 → 폭발 → 여운).
- **이동 물리**: 입력 중 λ18(빠른 가속) / 놓으면 λ9.5(미끄러지듯 감속), 좌우 이동·선회 시 `gait·turnRate·lateral` 기반 **몸통 뱅킹(body roll)** + 카메라 미세 기울기, 정지 시 `settleT`로 무게가 무릎에 안착.
- **보행 사이클(`gait` 0..1 블렌딩)**: 위아래 2회 바운스 + 골반 틸트 + 무릎 접힘 아크(`max(0,-sin(φ+0.55))`) + 반대팔 스윙(상관 −0.94) + 척추 역회전 + 전경 자세.
- **대기**: 호흡(가슴·어깨·머리), 좌우 체중 이동, 검 손목 흔들림, 망토/장식(plume) 지연.
- **보스(THE PILLAR WARDEN)**: 어깨 들썩임(`spine.position.y`), 예비동작 웅크림, 척추 감김→채찍, 대검 끌림(휘두른 뒤 0.6s간 블레이드가 남아 있다가 느리게 복귀), 스프링 ζ 0.62~0.66의 언더슈트 여운.
- **카메라**: 위치(ω10.5, ζ0.9)·시선(ω13)·FOV(ω9) 모두 스프링. 달리면 FOV +1.6, 구르기/돌진 시 −1.4, 뱅킹 시 `camRollK` 미세 기울기. `phase_shift`의 FOV 48·후퇴는 그대로(0.85s 시점 ≤50.5).

### ② PBR 실사 패스 (HIGH 우선 · MID 절충 · LOW 안전 폴백)
- `textures.js`: `deriveSurfaceMaps()` — 알베도에서 **노멀(소벨)·러프니스·AO** 맵을 절차 생성. 바닥은 아트 슬롯(`stone-relief-albedo.webp`)에서 파생, 기둥·금속·석재는 디테일 맵.
- `rigs.js`/`arena.js`: Phong/Lambert → **MeshStandardMaterial**(금속 metalness 0.92~1.0, 석재 0.06~0.32, roughness 0.2~0.94, envMapIntensity로 톤 조절).
- `pbr.js`: 코드로 만든 라이트박스(달빛 샤프트·화로 앰버·창문 쿨 카드·바닥 반사)를 `PMREMGenerator.fromScene()` → `scene.environment`(IBL). **HIGH**: `PCFSoftShadowMap` 1024(달빛 키 라이트, ±17 ortho, normalBias 0.035) + UnrealBloom. **MID**: IBL+맵, 그림자 패스 없음. **LOW**: env 없음·그림자 없음(모바일 기본).
- `ACESFilmicToneMapping`(노출 HIGH 1.0 / MID 1.03 / LOW 1.1) + `FogExp2`(0.0165 / 0.0175 / 0.011).
- 빛줄기(god rays) 6 → 9(추가 3줄은 HIGH·MID만), 낙하하는 **재 입자(ashFall 72)**, 보스 뒤 **웜 림라이트(`arena.bossRim`)** — 카메라 반대편에 붙어 실루엣을 하늘에서 떼어 낸다.

### ③ PC / 모바일 완전 분리 조작
- 판별: `isTouchDevice()` = coarse 포인터이거나(fine & !coarse면 절대 PC) `?touch`/`?notouch` 오버라이드. PC에서는 `#touchUI`가 `display:none`.
- **PC**: `LMB` = Light, `RMB` = Heavy(포인터 락 중) — 락이 없으면 **RMB 드래그 = 자유 카메라 회전**(8px 미만 짧은 클릭은 Heavy), `MMB` = Parry. 기존 키보드 `J/K/F/Space/Shift/E/Q/R/Tab` 완전 병행.
- **모바일 — 플로팅 조이스틱**: 좌하단 `#joyZone`(48vw×56vh) 안 아무 곳이나 터치하면 **그 지점이 스틱 중심**(`joyPlace`, 존 좌표 변환)으로 순간 이동, 데드존 0.12·반경 56px 아날로그 곡선, `pointerId` 추적(둘째 손가락이 스틱을 빼앗지 않음), 놓으면 제자리로.
- **모바일 — 엄지 부채꼴(ergonomic arc)**: 우측 하단 중심 부채꼴 배치 — `LIGHT` 84px, `ROLL/HEAVY/PARRY` 66~70px, 스킬 3종(CINDER/LANCE/ESTUS) 54~56px 2열, `LOCK` 50px. 버튼 간 최소 간격 ≥10px(실측), 원형 배치라 십자 그리드의 겹침 없음. `touch-action:none`, `user-select:none`, `pointerdown` 미세 스케일 + 진동(6ms), `safe-area-inset` 반영, `Pause`는 HUD와 분리(우상단 44px).
- **모바일 카메라**: 캔버스(열린 플레이 영역) 터치 드래그로 회전(`camYaw/camPitch`, 락온 해제). 버튼 터치는 `stopPropagation`으로 카메라를 절대 건드리지 않음.

### ④ Practice Beats — 4박자 다이제틱 튜토리얼
- 첫 방문(인트로 종료 직후, `profile.seenTutorial` 저장 → 2회차 자동 생략 · `?tutorial=1` 강제 · `?tutorial=0` 끄기 · 타이틀 `TRAINING` 버튼).
- `MOVE → ROLL → STRIKE → PARRY` 4칩. 입력을 막지 않고(어떤 버튼이든 즉시 동작) PC는 키캡(`WASD/SPACE/J/F`), 모바일은 **누를 버튼에 금빛 펄스**(`.tut-target`). `SKIP`은 언제나 한 번에.
- PARRY 박자는 보스가 1.15s 느린 예비동작 스윕을 날림(8 대미지·환경 파괴 없음·패링 가능) — 성공 시 0.3s 슬로모(0.4×) 보상. 실패하면 다시 걸어온다.
- 타이틀 상단 문구 `ONE ROOM · SIX OATHS · ZERO ASSETS` → **`ONE ROOM · SIX OATHS · BROKEN HALL`**.

### v3.1 검증
`python3 tools/verify.py` (로컬 / `--docs` / `--live`) — **255 단언(v3.0 188 + v3.1 67)**: 모션(가속·감속 글라이드, 바운스·무릎·반대팔 상관, idle 호흡, 뱅킹 부호, 프레임당 최대 각변화 ≤0.4rad, 어깨→팔꿈치→손목 시작 프레임 순서, 예비동작·여운·오버슈트), 보스(들썩임·웅크림·척추 채찍·대검 끌림), 카메라 FOV 스프링, PBR(env·그림자·tone mapping·FogExp2·파생 맵·godrays 9·ashFall 72·림라이트), PC(터치 UI 숨김·LMB/RMB/MMB·키보드 병행·RMB 드래그), 모바일(플로팅 스틱 좌표·멀티터치·데드존·버튼 크기/간격/겹침 0·`touch-action`·캔버스 드래그·버튼 터치 무회전·Practice Beats 4박자 E2E·SKIP), 압축 PNG 증빙 4장.
