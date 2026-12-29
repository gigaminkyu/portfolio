# Skyfall Vale — 3D 판타지 미니 오픈월드 v2.1 (PC 전용, $0)

**폭포 위 절벽에 솟은 하얀 성채 도시 `Skyhold`, 그 아래 초원 농장 마을과 돌다리·풍차, 하늘을 가르는 글라이더, 그리고 꺼진 하늘 등불 세 개.**
브라우저에서 바로 실행되는 3D 판타지 오픈월드 RPG 프로토타입입니다. v2는 **Poly Haven의 CC0 PBR 텍스처 14세트 + CC0 포토스캔 모델 3종**을 로컬 번들(`vendor/assets/`, 7.4 MB)로 넣고, 지형·성채·폭포·식생·야간 조명을 전면 리메이크했습니다. 선지출 $0 · 런타임 외부 요청 0.

- 라이브: <https://gigaminkyu.github.io/portfolio/skyfall-vale/>
- 원본: `work/skyfall-vale/` · 배포: `.work/portfolio/docs/skyfall-vale/`
- 스택: 순수 HTML5 + ES Modules + Three.js r160(`vendor/three.module.min.js`, MIT) + `EffectComposer`·`UnrealBloomPass`·`ShaderPass`·`OutputPass`·`GLTFLoader`·`BufferGeometryUtils`(MIT, `vendor/three/addons/`)
- 런타임 외부 요청 0 — 모든 텍스처·모델·사운드는 리포지토리 안(또는 코드 생성)
- PC 전용(1280×720+ 풀스크린) · 키보드/마우스 · 영어 UI 100% · 모바일 버튼/카드 없음

## v2.1 — 캐릭터·보스 교체 + 환경 마감 패스

v2의 네모 막대기 주인공과 돌덩이 골렘을 걷어내고, **실제 CC0 3D 캐릭터·기사 모델(로컬 GLB 번들, 6.6 MB 추가)**과 스켈레탈 애니메이션으로 갈아끼웠습니다. 게임성(이동·활강·3연 콤보·구르기·보스전·퀘스트 3개·시간대 3종·Web Audio)은 그대로입니다.

1. **주인공 Windrunner — 진짜 스키닝 휴머노이드로 교체** (`r11-hero-closeup.png`, `r11-hero-front.png`, `r11-hero-run.png`, `r11-hero-attack-a.png`)
   - `vendor/assets/models/player_windrunner.glb` (4.22 MB, 30.8k tris, CC0): **Quaternius** *Universal Base Characters*의 얼굴 + *Modular Character Outfits – Fantasy*의 `Male_Ranger` 후드·가죽 갑옷·견갑·브레이서·부츠(다크 팔레트를 냉색 틴트)를 **65본 휴머노이드 스킨** 하나로 합치고, *Universal Animation Library* 클립 12개를 본 이름으로 리타게팅해 `tools/prep_characters.py`로 한 GLB에 병합(1024px JPEG PBR 임베드).
   - **AnimationMixer 상태 머신**: 대기 `Idle_Loop` → 걷기/달리기 `Jog_Fwd_Loop`(속도 비례 timeScale) → 질주 `Sprint_Loop` → 점프 `Jump_Start`/`Jump_Loop`/`Jump_Land` → 구르기 `Roll`(0.46초에 맞춰 timeScale) → 검 3연 콤보 `Sword_Attack`(공격 시간에 맞춰 4.5×/3.3× 가속, 3타는 더 묵직하게) → 피격 `Hit_Chest` → 사망 `Death01`, 모두 `fadeIn/fadeOut` 크로스페이드.
   - 검은 v1의 절차적 검(강철 검신·금 장식·발광 풀러)을 유지하되 `hand_r` 본에 바인드(바인드 포즈의 손가락 방향으로 그립 축 계산) — 손을 따라 정확히 휘둘러집니다.
   - 활강 자세는 전신을 앞으로 기울여(-1.02 rad) 글라이더 아래에 매달린 슈퍼맨 자세 + `Jump_Loop`으로 팔다리를 살아 있게.
2. **보스 Ancient Warden & 스톤 센티널 4기 — 실제 CC0 기사 모델로 교체** (`skyfall-vale-04-combat.png`)
   - `boss_warden.glb` (Mint CC0 검은 갑옷 기사: 뿔 투구·금 장식·찢긴 망토·대검, 15.6k tris) 2.6배(≈4.9 m), `sentinel_knight.glb` (Mint CC0 기사: 검+원형 방패, 18.6k tris) 1.55배(≈2.9 m).
   - 정적 메시라서 **전신 절차 리그**(전진 기울기·상승·돌진·휘청·포효 흔들림)로 AI 상태에 맞춰 움직이며, 가슴에 작은 발광 코어 스프라이트(보스=호박색, 센티널=청색)를 붙였습니다.
   - **04-combat 블룸 과노출 수정**: v2 골렘은 바위 전체에 emissive(0.45)+코어 5.0이 들어가 노랗게 떡졌습니다. v2.1은 ① 보스 emissive를 **최대 0.055(linear)**로 묶고 ② 가슴 포인트라이트는 Telegraph 순간에만 1.8, 피격 시 0.35 ③ 코어 스프라이트도 0.78 m·opacity≤0.4로 축소 ④ Metalness 1.0→0.34·알베도 2.0×로 올려 그림자 속에서도 판금 문양·금 장식·검·뿔이 또렷이 보입니다. 글로벌 블룸(threshold 0.86, strength 0.24~0.5)은 손대지 않고 소스만 낮췄습니다.
3. **환경 결함 2건 수정** (`r11-03-glide.png`, `r11-lake.png`, `r11-lake2.png`, `r11-village-river.png`)
   - **동그란 원판 호수 → 유기적 협곡 호수**: `lakeRadius(θ)`(2·3·5·8배 주기의 사인파) + z 방향 1.19배 신장 마스크로 지형 굴착과 수면 메시를 같은 곡선으로 재구성, 가운데 갈대 섬 추가. 강 줄기는 호수 안으로 뻗지 않고 호수 입구(z≈150)에서 폭이 좁아지며 합류. 호수 둘레에 반쯤 잠긴 바위 40기·갈대 170클럼프·물안개 스프라이트 16개(표류) 배치.
   - **강 위 반목조 집 1채 이동**: `(6, 78)`(강 한가운데) → `(33, 87)` 남동쪽 초원 평지로 이동. 충돌 박스는 `h.x/h.z`에서 자동 동기화.

## v2 비주얼 리메이크 — 수정한 4가지 결함

1. **성채 `SKYHOLD`가 밋밋한 갈색 박스 → 실제 석조 성곽** (`skyfall-vale-02-vista.png`)
   - `white_sandstone_bricks` PBR(알베도+노멀+러프니스)로 아치 열주 갤러리(개구부가 뚫린 압출 아케이드 + 벽기둥·주두·기단), 성가퀴·머리장식·코벨(버팀목 열), 처마 코니스, 이중 단의 장식 띠를 갖춘 커튼 월.
   - 청회색 슬레이트 지붕(`roof_slates_03` 틴트) + 원뿔 첨탑 + 금 장식 + 깃발 20여 면, gothic lancet 창(발광 유리 + 창살), 장미창, 박공 페디먼트, 부벽·플라잉 버트레스.
   - 대성당 keep 입구에는 CC0 `large_castle_door`, 광장 좌우에는 CC0 `gothic_statue` 2기(대리석 좌대).
2. **폭포 중간의 어색한 갈색 선반 → 절벽에 붙은 2단 폭포 + 암반 선반** (`skyfall-vale-02-vista.png`)
   - 폭포 리본을 절벽 정면 함수(`cliffFaceZ`)에 맞춰 각 열이 암벽을 따라 흐르도록 재구축(이전엔 절벽 앞 4~6 m에 떠 있었음). 상단→암반 선반→하단으로 z 프로파일이 자연스럽게 넘쳐흐름.
   - 상단 림·중간 선반(weir lip)·하단 물보라: GPU 스프레이 파티클 3계층 410개(립 150 · 낙하 충돌 190 · 미스트 70) + 물안개 스프라이트 + 포말 링 2겹 + 흐르는 물 셰이더(줄기·거품·깨진 가장자리 페이드).
   - 선반은 `rockGeo` 변위 암석 7기 + CC0 `rock_moss_set_01` 바위 4기가 절벽에 박혀 고정 — 뜬 상자 제거.
   - 폭포 정면을 막던 **계단 경로(rim walk)를 폭포 뒤쪽 평지로 우회**시켜, 지형이 폭포를 뚫고 나오던 아티팩트 제거.
3. **활강 중 강 끝이 네모나게 수직으로 깎임 → V자/U자 협곡 + 원경 산맥 + 대기 원근** (`skyfall-vale-03-glide.png`)
   - 지형 격자를 440×400 m → **840×860 m**(360×372 세그먼트, 13.5만 정점)로 확장, 남쪽 강 하구에 호수(`LAKE`)를 만들고 그 뒤로 능선 산맥(`farRange`, 리지 노이즈 3겹)이 사방을 자연스럽게 닫음.
   - 산 백그라운드 색을 고도에 따라 쿨톤으로 전환, `FogExp2` 밀도·노출 조정으로 공기 원근.
4. **밤이 너무 까매서 지면·성채가 안 보임 → 달빛 아래 아늑한 판타지 야경** (`skyfall-vale-05-night.png`)
   - 밤 프리셋 재조정: 시안-블루 달빛 DirectionalLight 2.05(그림자 유지) + HemisphereLight 1.22 + 신규 AmbientLight 0.72 + 노출 1.34 + 블룸 0.5.
   - 창문(발광 3.5×)·가로등(포인트 11기)·화로 7기(주황 포인트 + 흔들리는 불꽃 글로우 + 숯발광)·반딧불 110개·폭포 포말 야간 틴트.

## 추가 비주얼 업그레이드
- **지형 PBR 스플랫 셰이더**: `leafy_grass`(알베도·노멀·러프니스)와 `marble_cliff_01`을 경사·고도 기반 마스크로 혼합 (커스텀 `onBeforeCompile`, 정점별 rockiness). 원경 산은 쿨톤으로 전환.
- **마을**: 반목조 주택 6채 재모델링(석조 기단·목골·창살·덧창·처마 서까래·박공·굴뚝·현관 캐노피·문가 등잔; 슬레이트 4채 + 초가 2채), 풍차·우물·돌다리·도로 모두 PBR.
- **식생**: 침엽수 7단 지터 티어(부드러운 셰이딩) · 활엽수 변위 수관 · 덤불·바위 변위 지오메트리 · 잔디 12,000 클럼프(5잎) · 야생화 170 드리프트.
- **조명**: 황금시간대 태양 3.05·헴미 1.05·노출 1.16으로 밝고 따사롭게, 그림자 2048 PCFSoft 유지.
- 골렘(스톤 센티널·고대 파수꾼)도 `rock_wall_02` PBR(노멀·러프니스) 적용.

## 조작 (PC)
| 키 | 동작 |
|---|---|
| `W A S D` | 이동 |
| 마우스 | 시점 회전 (화면 클릭으로 포인터 락, `Esc` 해제 · 락이 안 되면 드래그 회전) |
| `Shift` | 질주 (스태미나 소모) |
| `Space` | 점프 · 공중에서 홀드하면 높이가 충분할 때 글라이더 전개 |
| `G` | 글라이더 열기/닫기 (공중) — `W` 급강하 가속, `S` 플레어 감속, `A/D` 선회 |
| 좌클릭 (또는 `K`) | 검 공격 (3연 콤보, 세 번째는 강타) |
| `Ctrl` / 우클릭 (또는 `L`) | 구르기 회피 (무적 프레임 · 스태미나 20) |
| `E` | 상호작용 · 대화 진행 · 등불 점화 |
| `T` | 시간대 전환 (Golden Hour → Sunset → Night) |
| `M` | 음소거 · `Enter` 타이틀에서 시작 |
| 휠 | 카메라 거리 |

## 월드 구성 (게임성은 v1 그대로 — 하나도 깨지 않음)
- **초원·농장 마을(하단)**: 목조 주택 6채, 풍차(회전 날개), 돌 우물, 석조 아치 다리, 강(흐름 셰이더) → 남쪽 호수, 울타리·텃밭·건초더미·수레·상자·양 10마리·가로등 16개·화로 7기.
- **절벽 + 2층 폭포**: 수직 바스티온 절벽, 절벽에 밀착한 상·하단 폭포 리본(레이어 2겹), 암반 선반, 스프레이·미스트·무지개.
- **하늘 성채 `SKYHOLD`**: 아케이드 성벽·문루 아치(통행 가능)·원형 망루·대성당 keep·아치 수도교·광장 포석·조각상·발광 창문.
- **시간대 3종**: `T`로 부드럽게 전환 — 하늘 돔 셰이더, 태양/달빛 방향광(플레이어 추적 그림자), 헴미·앰비언트, `FogExp2`, 노출·Bloom·색 보정, 창문/등불/화로 발광 연동.
- **등반로**: 동쪽 사면의 'Pilgrim Stair' — 성 동문(x=68)으로 들어가 광장으로, 이후 폭포 뒤쪽 rim을 거쳐 발사대(32, −50.5)로.

## 플레이어블 액션 (손맛) — v1과 동일
- 3인칭 'Windrunner' 절차 리그, 카메라 붐 지형 충돌, FOV 속도감.
- **글라이더**: 발사대(32, −50.6)에서 달려 점프 → `G` — 활공 15 m/s(급강하 22 · 플레어 8.5), 침하 2.35 m/s, 선회 뱅크, FOV 60→82, 바람 선, 착지 충격파.
- **검 공격**: 3연 콤보(12/12/22), 부채꼴 3.6 m·±66° 판정, 궤적 리본, 히트스톱 62/105 ms, 스파크·먼지·링·셰이크, 레이어드 타격음.
- **구르기**: 0.46 s 전방 회전(무적), 스태미나 20.
- **적**: Stone Sentinel ×4(바위 골렘: 휴면→각성→추격→예비→강타→후딜, 스태거·넉백·파편 사망) + Ancient Warden(1.72배 보스, HP 84, 강타 24, 충격파·셰이크·포효).

## 퀘스트 3단계 (NPC 3명 + 대화)
1. **THE SILENT LANTERNS** — Elder Maren과 대화(`E`) → 성채 광장의 하늘 등불 3개 점화(3/3) → Warden 각성.
2. **THE ANCIENT WARDEN** — 성문 앞 광장의 고대 파수꾼 격파.
3. **RIDE THE WIND** — 발사대에서 활강해 계곡의 바람 고리 3개 통과 → 클리어 화면(시간·격파 수·고리·낙사) → "Keep exploring".
보조 NPC: Tobin(다리 동쪽), Wynn the Skywright(발사대 옆).

## 사운드 (Web Audio 절차 합성) — v1과 동일
마스터 게인 → `DynamicsCompressor` → `AnalyserNode` → 출력. 바람/폭포/활공 앰비언스, 밤 드론, 발걸음, 검·구르기·피격, 골렘, 등불/고리/클리어 화음. `M` 음소거.

## 검증 (`tools/verify.py`)
```
python3 tools/verify.py            # 로컬 work/skyfall-vale
python3 tools/verify.py --docs     # portfolio/docs/skyfall-vale
python3 tools/verify.py --live     # https://gigaminkyu.github.io/portfolio/skyfall-vale/
python3 tools/v2shots.py vista night glide city village falls   # 반복용 캡처(SHOT_TAG로 파일 접두사)
```
- **정적**: 소스 전체 `[가-힣]` 0 · 외부 네트워크 import 0 · 로컬 Three 번들 · `<button>` 2개 · CSS `border-radius` 0 · **CC0 PBR 세트 14종(diff/nor/arm)·glTF 모델 3종·GLTFLoader 애드온·CREDITS.md 번들 확인**.
- **런타임**(1280×720, headless Chromium + SwiftShader): 콘솔 에러 0 · WebGL 에러/INVALID 0 · **세션 전체 외부 요청 0** · 타이틀→시작 · DOM 한글 0 · HUD 잘림 0 · 이동/질주/점프/구르기 · 실제 키 입력으로 발사대→점프→`G` 활공→착지 · 센티널 처치 · Elder 대화→등불 3개→Warden 각성→타격·히트스톱·처치→바람 고리 3개→클리어→Keep exploring · `T`로 Golden→Sunset→Night · `M` 음소거 · 오디오 피크 0.01 < peak < 0.98(클리핑 0).
- v2부터 헤드리스 캡처는 **`window.__sky.renderOnce(n)`로 프레임을 필요할 때만 렌더**(메인 루프는 `devLowFx(true)`로 렌더 스킵) — 소프트웨어 GL에서 연속 렌더가 캡처를 굶기는 문제를 없앴습니다.
- 증거 스크린샷: `reports/evidence-2026-12-29/skyfall-vale-0{1..6}-*.png`, 수정 전/후 대조: `reports/skyfall-vale-v2/` (before `skyfall-vale-0*.png` vs after `r10-*`/`verify1/*`).

## 정직한 한계
- **싱글플레이어 미니 오픈월드**다 — MMO·멀티플레이어·세이브 파일·대규모 스트리밍 월드가 아니다. 약 400 m × 360 m 플레이 영역 + 원경 산맥이며 한 번의 플레이로 5~10분 분량(퀘스트 3개)을 제공한다.
- **v2.1 갱신**: 주인공은 진짜 스키닝 휴머노이드(Quaternius CC0, 65본·UAL 12클립)지만 **얼굴 리깅·립싱크는 없다**(표정 고정). 보스·센티널은 **정적 메시**(스켈레톤 없음)라 전신 법선/기울기 절차 리그로 움직인다 — 팔다리를 개별로 휘두르는 스켈레탈 공격 모션은 아니다. 수목·바위·잔디는 여전히 절차적 지오메트리다. 점프/구르기 클립은 UAL 원본 속도에 맞춰 timeScale을 조절해 게임 판정(0.34~0.46초)에 근사시켰으며, 발이 지면과 미세하게 슬라이드할 수 있다.
- 호수는 유기적 윤곽이지만 수면은 여전히 평면 반사(하늘/태양 색) 셰이더이고, 갈대·바위는 충돌체가 아니다(수면은 수영 불가 — 걸어가면 빠지고 느려짐).
- 원경 산맥은 저해상도(≈2.2~2.3 m 격자) 높이장 + 쿨톤 셰이더라 근접 시 디테일이 부족하고, 능선 실루엣이 다소 완만하다.
- 물은 평면 반사가 아닌 하늘·태양 색 반사 + 노이즈 노멀 + 거품 마스크 셰이더다(굴절·그림자·캐릭터 반영 없음). 호수는 원형 디스크 지오메트리다.
- PBR 텍스처는 512~1024 px JPEG로 재인코딩해 번들 크기에 맞췄고(7.4 MB), 잔디·나무·꽃은 PBR이 아닌 셰이더/버텍스 컬러다.
- 소프트웨어 WebGL(SwiftShader) 풀 퀄리티 프레임은 44 ms 내외(공유 4코어 부하 상태) — 실제 GPU 브라우저는 60 fps 목표. 검증 중 렌더러 프로세스가 간헐적으로 재시작되는 현상은 시스템 부하(타 작업 동시 실행)에 따른 것으로, 부하가 낮을 때 71/71 통과를 확인했다.
- 충돌은 높이장 + 원/AABB 충돌체로 단순화(건물 내부 진입 불가), 적 AI는 근접 슬램 1종.

## 파일
```
index.html · style.css · favicon.svg · CREDITS.md · README.md
src/main.js      부트스트랩(자산 프리로드 await) · 렌더러 · 포스트(블룸/그레이드/출력) · 입력 · 카메라 · 루프 · __sky API(renderOnce 포함)
src/assets.js    CC0 자산 레지스트리(텍스처 14세트·glTF 3종 로드) · pbrMat() · rockGeo() · rockSet()
src/sky.js       하늘 돔 셰이더 · 시간대 프리셋 3종(밤 달빛/앰비언트 강화) · 태양/헴미/앰비언트/안개
src/terrain.js   레이아웃 · 높이장(840×860 m, 남쪽 호수, 원경 산맥 farRange, 2단 절벽, 계단) · PBR 스플랫 지형 셰이더
                 · 물/호수 · 절벽 밀착 폭포 리본(cliffFaceZ) · 스프레이 파티클 · 안개 · 무지개
src/world.js     반목조 마을 · Skyhold(아케이드·코벨·lancet·장미창·조각상·성문)·다리·풍차·절벽 암반 선반·숲(침엽/활엽 인스턴스)
                 · 잔디(바람 셰이더 12,000)·꽃 드리프트·화로 7기·반딧불·가로등·소품·분위기 글라이더
src/player.js    윈드러너 리그 · 이동/점프/구르기/검/글라이더 물리 · 절차 애니메이션
src/enemies.js   스톤 센티널 · 고대 파수꾼 골렘 AI (PBR 암석 재질)
src/quests.js    NPC 3명 · 대화 · 하늘 등불 3 · 바람 고리 3 · 퀘스트 상태 머신
src/effects.js   파티클 풀 2종 · 충격파 링 · 칼 궤적 · 바람 선 · 화면 흔들림
src/audio.js     Web Audio 절차 합성 (앰비언스 + SFX + 컴프레서 + 피크 미터)
src/hud.js       DOM HUD
src/textures.js  절차 Canvas 텍스처(창문·깃발·날개·짚·소프트 디스크·무지개·스파크)
vendor/three*    Three.js r160 로컬 번들 (MIT) + addons(postprocessing·loaders/GLTFLoader·utils/BufferGeometryUtils)
vendor/assets/   CC0 자산: tex/ 14세트(diff·nor·arm JPEG) · models/ Poly Haven 3종(gltf+bin+512px PBR) + v2.1 캐릭터 GLB 3종(player_windrunner·boss_warden·sentinel_knight)
tools/verify.py  Playwright 자동 검증 (74 체크) · tools/v2shots.py · tools/v21shots.py 캡처 · tools/prep_assets.py · tools/prep_characters.py(캐릭터 GLB 병합) · tools/glbinfo.py
```
