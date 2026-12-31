# Mafia — 요구사항 (현재 버전)

같은 장소에 모여 각자 자기 폰으로 플레이하는 마피아 게임. 토론은 얼굴 보고, 선택·투표만 앱으로 한다.
라이브: https://jgchoi.github.io/mafia_online/

## 플레이어와 역할
- 3~13명. 방장이 플레이어로 함께 참여하고, 방장 기기가 모든 판정을 한다.
- 역할 구성: 3명 마피아1·시민2 / 4 +시민 / 5 +경찰·의사 / 6 +시민 / 7 +마피아(2) / 8 +영매 / 9 +정치인 / 10 +마피아(3) / 11 +시민 / 12 +연인 / 13 +군인.
- 마피아: 밤에 1명 제거. 처형투표와 같은 조기 확정: 남은 마피아 선택으로 결과가 뒤집힐 수 없으면(예: 3명 중 2명 같은 대상) 전원이 고르기 전에도 확정되어 밤이 진행된다. 서로의 선택이 실시간 이름표로 보이고, 자기 자신과 동료 마피아는 고를 수 없다.
- 경찰: 밤마다 1명 조사(마피아 여부). 과거 결과는 대상 카드에 이름표로 남고 재조사는 불가.
- 의사: 밤마다 1명 보호(자기 자신 가능).
- 영매: 전날 처형된 사람이 마피아였는지 밤마다 확인, 전체 이력 표시.
- 정치인: 투표 처형 면역(면역 발동 시 정체 공개), 본인 표는 찬반 포함 2표.
- 연인: 첫날 밤 서로 확인. 연동 사망 없음.
- 군인: 마피아 공격 1회 방어. 경찰이 조사하면 경찰이 누구인지 알게 된다.
- 시민: 능력 없음.

## 게임 흐름
로비 → 역할 확인 → 밤 → 아침 공지 → 토론 2분 → 투표 → 투표 결과 확인 → 최후변론 30초 → 찬반 → 찬반 결과 확인 → 밤 …
- 토론과 처형투표는 한 화면(원형 아바타+화살표): 토론 중엔 투표 비활성·스킵 버튼 없음, 하단 고정 박스에 토론 타이머. 타이머 끝나면 같은 화면에서 투표 활성화. 스킵 버튼은 원 밖, 스킵 표시는 본인 아바타 우상단 🚫. 역할 확인 화면에는 플레이어 리스트 없음.
- 역할 확인: Got it 버튼 없음. 카드를 한 번 뒤집어 보면 자동으로 준비 완료. 손을 떼면 카드가 배너의 역할 다시 보기 아이콘으로 날아가 위치를 알려준다. 전원 확인하면 첫날 밤 자동 시작.
- 첫날 밤: 마피아/연인 확인, 경찰만 실제 조사, 나머지는 가짜 선택. 사망 없음, 바로 토론.
- 밤 대기(v1.3.27): 선택/확인할 사람이 아무도 없으면 즉시 낮으로. 시민·정치인·배신자(선택 감지)는 밤을 막지 않고, 첫날 마피아·의사도 막지 않는다. 영매·군인·연인은 스킬 결과 확인이 완료 조건. 마피아 전멸+배신자만 남으면 킬 없이 밤 종료. 경찰은 미조사 생존 대상이 없으면 막지 않는다(본인 조사 불가).
- 밤 행동은 동시 진행, 시간 제한 없음. 전원이 선택하면 밤 종료. 단독 결정(경찰·의사·단독 마피아)은 확인 대화상자 후 확정.
- 밤 화면 가림(v1.1.16): 밤 행동을 마치면 전원 같은 눈 감은 스플래시로 화면이 가려진다. 눌러서 다시 보고, 밤 동안 "화면 가리기" 버튼으로 언제든 다시 가릴 수 있다. 경찰·배신자는 결과를 읽고 Got it을 누른 뒤 가려진다.
- 시민·정치인은 마피아와 똑같은 가짜 선택 화면(선택 효과 없음, 마피아 식별 방지 목적 안내).
- 아침 공지: 사망자 이름만, 역할 비공개. 무사망 시 이유 비공개.
- 투표: 공개 투표(누가 누구에게), 변경 가능, 기권은 1차 투표만, 최다 동률이면 처형 없음.
- 버튼 통일(v1.3.28): 비슷한 행동은 같은 위치·같은 디자인. 배신자 밤 "오늘은 안 쓸래요/Skip tonight"는 처형투표 기권과 같은 원형 우상단 점선 알약 버튼(🚫).
- 모든 버튼에 맥락에 맞는 이모지(v1.3.36). 로비 프로필 저장: 변경 없으면 패널만 닫힘. 설정 언어 알약·방 나가기 버튼 패딩 확대.
- 최후변론 대상은 찬반 투표에 참여하지 않는다. 찬성 > 반대일 때만 처형, 동률이면 부결.
- 투표·찬반 조기 종료(v1.0.12): 남은 표(정치인 2표 계산)가 결과를 바꿀 수 없으면 전원이 투표하기 전에 즉시 종료한다.
- 결과 확인 화면(v1.1.7): 투표 후에는 누가 누구를 찍었는지, 찬반 후에는 처형/살리기/미투표 명단을 한눈에 보여준다. 전원 Got it 확인 또는 10초 경과(타이머 표시) 중 먼저 오는 쪽으로 다음 단계 진행. 동률/무처형이면 투표 결과 확인 후 바로 밤.
- 승리: 마피아 전멸 시 시민 승, 생존 마피아 ≥ 생존 시민측이면 마피아 승. 밤 판정 후와 처형 후 확인.
- 죽은 사람은 진행만 관전, 역할은 종료 시 공개.

## 방과 입장
- 방은 1개뿐이다(내부 고정 코드). 방 번호 입력 없음. QR 스캔 또는 닉네임 입력만으로 바로 입장, 중복 닉네임 불가. 방장이 아직 방을 안 열었으면 참가자는 대기 화면에서 자동 입장한다. 다른 방장이 이미 방을 열고 있으면 새 방 만들기는 막히고 참가자로 입장하라고 안내한다.
- 방장은 로비에서 참가자 이름을 눌러 확인 후 내보낼 수 있다(본인 제외). 내보내진 참가자는 안내와 함께 홈으로 돌아간다.
- 게임 중 새 입장 불가, 재입장(닉네임 claim)만 가능. 새로고침 시 같은 방·역할로 자동 복귀.
- 홈 화면: Join 먼저, Create room은 한참 아래(오터치 방지).
- 언어: 개인별 한글/English 선택, 기본 English, 기기에 기억. 한자 사용 금지.

## 화면 (v3)
- TTS 없음. 배경음악은 방장 기기에서만 페이즈별로 재생(설정에서 끄기 가능). 전원이 자기 폰을 본다.
- 상단 고정 상태 배너: 단계(단어만, 금색) + 일차, 대기 인원 숫자만(이름 금지), 내 상태 배지(Your turn은 맥박 애니메이션), 최신 공지 한 줄(공지 박스를 눌러 이력 펼침), 🪪 내 정보 버튼(역할 카드·기록·① 스킬 선택/② 의심 지목 토글 통합 서랍, 전원 표시), 설정 아이콘.
- 방장 화면은 참가자와 동일. 방장 전용 동작은 설정 안에만: 토론 중 지금 투표 시작, 변론 중 지금 찬반 시작, 게임 중단(빨간 버튼, 확인 필요 → 전원 로비, 멤버 유지). 로비 설정에는 게임 방 삭제.
- 선택 단계에서는 플레이어 목록 숨김. 선택 전에는 고를 수 있는 항목이 숨쉬듯 빛나고, 다음 단계에 필요한 버튼(Got it, 찬반, Confirm, Start game)도 pending일 때 빛난다.
- 최후변론·찬반·찬반 결과는 한 페이지(v1.1.14): 상단 변론자 아바타+이름, 30초 타이머(초.백분의일초, 줄어드는 바, 10초 미만 빨강+펄스) 자리가 투표현황/공개 박스로 같은 높이 교체(레이아웃 이동 없음), 생존자 아바타에 👍👎❓ 실시간, 하단 고정 [사형 찬성][사형 반대] 2분할 버튼은 변론 중 disabled. 결과도 같은 페이지에서 Got it/10초(죽은 사람 제외). 타이머 갱신은 숫자만 바꾼다.
- 단계 전환 스낵바 없음(v1.3.50 제거). 특수→의심 전환 안내 스낵바도 없음.
- 아래 캡션은 현재 상태와 일치해야 한다(선택 전/후 문구 구분).
- 배경: 비 오는 골목 일러스트(assets/bg-alley.webp). 역할 확인 단계만 카드 배경(assets/bg-rolecheck.webp).

## 기술
- 정적 파일: index.html, app.js, app.css, game.js(순수 로직), i18n.js, firebase-config.js, database.rules.json, assets/.
- Firebase Realtime Database(무료 Spark, 카드 없음), 익명 인증. 프로젝트 mafia-online-53a3f.
- 데이터: rooms/{code}/meta, players, pub(waiting/votes/yesno/result/reveal/notices), secret/{pid}, actions, mafiaPicks, claims.
- 보안 룰: 남의 secret은 본인+방장만, actions는 방장+본인만 읽기, 투표/찬반은 살아있는 멤버만 해당 단계에, 게임 중 alive/닉네임 변경 불가, 데이터 모양 검증(닉네임 20자 등), mafiaPicks는 실제 마피아만 쓰기.
- 알려진 한계: 방장 기기가 판정하므로 기술적으로 전원 역할을 읽을 수 있다(화면에는 표시 안 함). 완전 차단은 유료 서버 함수 필요, 범위 밖.
- 방 정리(클라이언트만): 종료 화면에서 방장이 나가면 방 삭제. 새 방 코드가 종료됐거나 24시간 넘은 방과 겹치면 덮어쓴다.

## 역할 구성 조절 (2026-12-25)
- 로비에서 방장만 역할별 −/+ 조절. 기본값은 인원수별 기존 룰. 총합은 인원수 고정, 특수 역할 증감은 시민 수로 상쇄(시민 0 미만 불가). 마피아 최소 1, 시민 쪽보다 적게. 경찰/의사/영매/정치인/군인 각 0~2(복수 판정 지원), 연인 0 또는 2. 인원수 변경 시 기본값으로 초기화. 참가자는 구성만 확인, 역할 구성(책)에도 반영.


## Version

- `APP_VERSION` in app.js, starting at 1.0.0. Bump the patch number on every release so the user can confirm deployment from the settings sheet / lobby footer.

## 배신자 (Traitor) v1.1.0
- 마피아팀 소속이나 마피아 정체를 모르고, 마피아도 배신자를 모른다. 밤 회의/공격 참여 불가, 마피아 공격 대상이 될 수 있다.
- 밤에 게임 중 1회, 생존자 1명(본인 제외)을 조사해 마피아 여부만 본인에게 공개. 사용 안 해도 밤 진행을 막지 않는다(선택 행동).
- 승리 판정: 마피아팀 생존 = 마피아+배신자. 0이면 시민 승리, 시민 쪽 이상이면 마피아팀 승리.
- 경찰 조사/영매 판정에서 배신자는 시민으로 표시(is_mafia=false).
- 로비 구성에서 방장이 0~1명 조절, 기본값 0(기존 밸런스 유지), 시민 수로 상쇄. 시작 시 마피아+배신자 < 시민 쪽 강제.

## 역할 구성 진영 구분 v1.1.1
- 로비 역할 구성(방장 −/+·참가자 보기)과 역할 구성(책)에서 마피아 쪽(마피아·배신자, 빨강)과 시민 쪽(경찰·의사·영매·정치인·연인·군인·시민, 초록)을 아이콘+섹션 헤더로 구분, 각 쪽 총 인원 표시.

## 로비 QR·역할 설명 v1.1.4
- 참가자 로비에도 방장과 같은 QR 카드 표시.
- 역할 구성은 모바일에서 마피아 쪽/시민 쪽 2분할(방장 −/+·참가자·역할 구성 책 공통), 각 쪽 총 인원 표시.
- 각 역할 옆 (?) 버튼: 시스템 기능만 간결히 설명. 설명 문구의 단일 출처는 i18n.js의 roleDesc* 키(역할 카드·로비·책 공통). 역할 기능이 바뀌면 roleDesc* 문구도 반드시 함께 바꾼다.

## 기기 로컬 상태·Firebase 누적 v1.1.27
- 게임별 로컬 가드(밤 종료 기록, 대기 표시, 배너, 밤 가림막, 역할 확인 등)는 gameId로 구분하거나 새 게임/로비/나가기 때 resetLocalGameState()로 지운다. 참가자 기기도 meta.gameId 변경을 감지해 같은 초기화를 한다.
- 방장 타이머는 gameId+단계+날짜가 일치할 때만 발동하고, 로비/종료/나가기 때 취소한다.
- Firebase 리스너는 전부 추적해 방 나갈 때 자식 경로까지 해제한다(roomRef.off()만으로는 안 지워짐). onDisconnect도 취소한다.
- Firebase는 방 하나(rooms/0000)를 덮어쓰는 구조라 게임마다 쌓이지 않는다: 시작/로비 때 secret·players·pub 교체, actions·mafiaPicks·claims 삭제. 게임 안에서도 전날 actions/mafiaPicks 날짜 노드는 다음 밤 시작 때 지운다. 공지(notices)만 그 게임 동안 남고 시작/로비 때 비워진다.
- 기기에 남는 것은 의도된 설정뿐: 언어, 닉네임, BGM 음소거, 버튼 봤음 표시, 세션(나가면 삭제).

## 밤 의심 지목 v1.1.30–v1.1.31
- 시민 밤 화면은 의심 지목: 마피아로 의심되는 사람을 찍고 언제든 바꿀 수 있다. 다른 사람들의 선택은 익명 색 점으로만 보이고 누가 누굴 찍었는지는 공개 데이터(pub/suspicion)에 들어가지 않는다(방장이 모아 점으로만 변환). 내 점은 테두리로 구분.
- v1.1.31부터 전 역할 공통: 자기 밤 행동을 마친 뒤(경찰·배신자는 결과 Got it 후, 마피아는 킬 확정 후, 의사·영매·군인은 완료 후, 정치인·연인·시민은 처음부터) 전원 같은 의심 지목 화면에 머문다. 화면 차이·대기 시간으로 역할이 티 나지 않게 하기 위함.
- 의심 지목은 밤 진행을 막지 않는다(안 찍어도 진행). 선택은 역할 행동과 분리된 actions/sus{day}에 저장, 다음 밤 시작 때 삭제.
- 밤 가림막은 자동이 아니라 수동(🙈 버튼)만: 전원 같은 화면이라 자동 가림이 필요 없다.

## 밤 화면 통합 v1.2.0
- 전 역할이 같은 원형 아바타 화면을 본다. 상단 안내 문구와 탭의 의미만 역할마다 다르고, 익명 의심 점·하단 고정 박스·🙈 가림막 버튼은 전원 동일.
- 📜 기록 버튼은 밤에 전원에게 있다(버튼 유무로 역할이 들키지 않음). 경찰 조사·영매 처형 기록·군인 조사/방패·배신자 감지·동료/연인 정보가 서랍으로 열리고, 기록 없는 역할은 "아직 기록이 없어요".
- 조사/확인한 사람은 원 위 아바타에 마피아(빨강)/시민(초록) 태그로 표시.
- 행동을 마치면 전원 의심 지목 모드로 이어진다. 밤 로직·대기 규칙은 기존과 동일.

## 로비 본인 패널·사진 아바타 v1.3.32
- 설정에서 닉네임 표시·변경 삭제. 닉네임 변경은 로비에서만.
- Players Joined 2분할: 왼쪽 본인(큰 아바타, 이름, 닉네임 입력+변경 버튼, 사진 업로드 버튼), 오른쪽 참가자 목록(방장 강퇴 ✕ 포함).
- 사진: 폰에서 가운데 정사각 크롭 + 200x200 jpeg로 줄여 base64 data URL을 players/{uid}/photo에 인라인 저장(최대 120,000자, 클라이언트에서 ~90,000자 이하로 품질 조절). 아바타 쓰는 모든 화면(로비·낮 원형·밤 원형·최후변론)에서 사진 표시, 없으면 👤.
- 사진은 플레이어 레코드와 함께 삭제됨(로비 나가기·강퇴·방 삭제). 게임 시작/로비 복귀 때 레코드를 다시 써도 사진 유지.
- 규칙: photo 길이 validate를 database.rules.json과 합본(database.rules.final.json)에 추가. 게시 전에도 기존 규칙이 photo 필드를 막지 않아 동작함.

## 로비 사진 삭제 v1.3.37

- 사진 없을 때 큰 아바타는 단색에 가까운 📷 카메라 표시, 누르면 사진 선택. 사진 있을 때 아바타를 누르거나 연필 편집 패널의 '사진 삭제하기'를 누르면 삭제 확인 시트, 삭제하면 카메라 아바타로 복귀해 다시 올릴 수 있음. 사진 바꾸기는 편집 패널에서 계속 가능.

## 역할 확인 단순화 v1.3.38

- 역할 확인 카드 아래 footer 설명(비밀 유지·준비 완료 대기 문구) 삭제, 카드만 plain하게 표시.
- 쓰이지 않던 status 메시지 로직(myStatus)과 관련 문자열, 역할 카드 secret 200ms polling 삭제(1회 재조회만 유지). 방장 설정의 진행 대기 이름 표시는 유지.

## 스킬 결과 확인·반짝임 v1.3.39
- ⚡ 스킬 결과 플로팅 버튼은 확인할 새 정보가 있을 때만 반짝인다(경찰·배신자 결과, 영매 처형 결과, 군인 조사/방패 소모, 연인 첫날). 눌러서 보면 반짝임이 꺼진다(기기 로컬 seen 기록).
- 영매·군인·연인의 밤 진행 대기는 확인할 게 있는 밤에만: 영매는 전날 처형이 있던 밤, 군인은 경찰이 조사한 밤/방패 소모 다음 밤, 연인은 첫날 밤만. 확인할 게 없으면(예: 영매 첫날 밤) 밤 진행을 막지 않는다.

## v1.3.79
- 확인 시트(showSheet: 강퇴·사진 삭제·방 나가기·밤 선택 확인·게임 중단) 배경 클릭에 다른 시트와 같은 0.6초 가드 추가. pointerup으로 열린 직후 뒤따라온 click이 배경에 닿아 즉시 닫히던 문제(강퇴 × 무반응) 수정. 전 시트 전수검사: 나머지 시트는 이미 가드 있음.

## v1.3.78
- 낮밤 전환 해/달 정지 위치를 상단 Day/Night 라벨 아이콘 자리와 정확히 일치(궤도 애니메이션·6초·시계방향 유지). 정착하며 라벨 아이콘 크기로 축소되고, 라벨의 정적 이모지는 숨겨 중복 방지. 해/달은 배너 위 별도 레이어(터치 통과).

## v1.3.77
- 영매 스킬 결과 자동 열림이 meta(lastExecuted)만 보고 secret(mediumHistory) 도착 전에 열려 전날 정보만 보이던 문제 수정: 오늘 밤 항목이 도착한 뒤에만 자동 열림. 열린 스킬 결과창은 secret 갱신 시 제자리에서 새로고침(경찰·배신자 수동 조기 열람, 군인 추가 정보도 같은 방식으로 최신화).
- 낮밤 전환 달은 초승달 🌙 이모지(상단 배너 밤 이모지와 동일).
- 스킬 결과창이 열리는 역할(영매·군인·연인)은 그 밤 세그먼티드 기본 탭이 특수.

## v1.3.40
- 처형투표·최후변론·찬반 동안 ⚡ 스킬 결과 플로팅 버튼 숨김.
- 처형 대상 아바타에 ⚖️ 표시(투표 결과·변론·찬반), 처형 후에는 💀.
- 밤 원형 화면도 낮과 같이 처음부터 끝까지 전원 표시: 죽은 사람은 grey out + 💀, 선택 불가.
- 하단 고정 박스의 "Vote status / result" 라벨 삭제.

## v1.3.41
- 특수 선택이 남아 있으면 ⚡ 특수 선택 세그먼트와 선택 가능한 사람들이 골드로 반짝인다(마피아 합의 전·경찰·의사·배신자 미완료). 의심 선택 화면에 있어도 세그먼트 반짝임으로 알 수 있다. 완료하면 꺼진다.

## v1.3.42
- 밤 특수 선택/의심 선택 세그먼트를 화면 하단 고정 바로 이동. 하단 바는 [세그먼트][☰ 메뉴 버튼] 구성.
- ☰ 메뉴를 누르면 🎴 역할 확인 / 📖 초기 역할 구성 / 📜 기록 버튼이 뜬다. 상단 배너의 공지·룰북·역할 카드 버튼 3개는 삭제, 설정 버튼 위치는 그대로.
- 밤이 아닌 단계에서는 ☰ 메뉴가 좌하단 플로팅 버튼(하단 박스 있는 단계는 그 위)으로 떠서 같은 메뉴에 접근 가능. 역할 확인 카드 뒤집기 후 카드는 ☰ 메뉴 버튼으로 날아간다.
- ⚡ 스킬 결과 플로팅 버튼은 유지(밤에는 하단 바 위로 올림).

## v1.3.51
- 아침 화면 상단 가로 플레이어 목록 중복 제거(원형 화면만).
- 아침·결과 자동 타이머 숫자/별도 섹션 삭제, 줄어드는 진행바는 하단 요약 알약 안에 내장(높이 52px 유지).
- 하단 요약 문구가 길면 폰트 자동 축소로 잘리지 않게 표시.

## v1.3.64
- 낮/밤 전환 애니메이션(승인 목업 적용): 해·달 180도 반대편에서 항상 시계방향 +180도, 6초(목업 최고 느린 속도). 정지 위치 좌상단(배너 패딩 정렬, 배너 아래 12px), 화면 밖에서는 완전히 투명. 밤 별, 배경 크로스페이드(밤 골목↔낮 마을광장), 새벽/노을 틴트.
- UI 낮 라이트 모드/밤 다크 모드 보간, 아바타 이름은 배경 칩으로 표시.
- 오버레이는 pointer-events 없음 + #app 밖 고정이라 게임 조작을 막지 않고 리렌더에도 재시작되지 않음.

## v1.3.65
- UI light mode removed: always dark UI; day/night bg crossfade, sun/moon orbit, stars kept.
- Night end: after all night actions complete, 10s countdown (small pill above night bottom bar) before advancing, so police etc. can check results. Cancels if someone is acting again / mafia kill un-decides. Nights with nothing to do still advance immediately.

## v1.3.66
- 낮 배경(마을광장) 위에 검은 레이어 alpha 0.5 추가(크로스페이드 레이어와 폴백 모두), 다크 UI 가독성 확보.

## v1.3.67
- 투표 결과 문구 단축: "최다 득표: {name}" / "Most votes: {name}"만 표시, 잡다한 설명 삭제.

## v1.3.68
- 밤 행동 종료 10초 카운트다운 이모지를 🌅에서 ☀️로 변경.

## v1.3.69
- 역할 확인 전원 완료 시 밤 1일차로 바로 넘어가지 않고 밤 종료와 같은 10초 카운트다운(🌙) 후 밤 시작. 마지막 확인자가 카드를 읽을 시간 확보. 대기자가 다시 생기면 취소.
- 전환 카운트다운 이모지는 가는 방향 표시: 밤으로 갈 때 🌙, 낮으로 갈 때 ☀️(밤 행동 종료).

## v1.3.70
- 10초 자동 이동 표시를 가운데 정렬 원형 링(⏭️ + 숫자 배지, 링이 닳음)으로 통일. 적용: 역할 확인 전원 완료, 밤 행동/확인 완료, 아침 발표(기존 7초→10초), 처형투표 결과, 찬반 결과.
- Got it 빠른 스킵 전부 삭제(투표 결과·찬반 결과 버튼과 ack 대기 로직, 미사용 방어 페이지/ack 화면 코드, gotIt/autoNextIn 문자열). 결과 화면은 10초 자동 이동만.
- 토론 2분·최후변론 30초 게임 타이머는 그대로.

## v1.3.71
- 언어 토글 English 쪽 아이콘을 🌐에서 🇨🇦 캐나다 국기로 변경(홈·설정 공통).

- v1.3.72: home create/join buttons get click fallback (deduped with tapScroll); empty nickname scrolls to and flags the nickname field (error line was off-screen below create button, reading as a dead button); createRoom waits for auth uid instead of writing as null.

- v1.3.74: 로비→역할 확인(카드 배경 1.4s 크로스페이드+콘텐츠 페이드), 역할 확인→밤/낮(카드 배경 2.2s 페이드아웃 + 해/달 6s 궤도 진입) 전환 애니메이션.

- v1.3.75: 모든 자동 이동 타이머 10초→5초 (역할 확인 완료, 밤 행동 완료, 아침 발표, 처형투표 결과, 찬반 결과). 메뉴 버튼(☰) 이모지 20px→25px, 가운데 정렬, 버튼 모양 유지.

- v1.3.76: 자동 이동 카운트다운 링이 절반에서 시작하던 문제 수정. 시작·종료 시각을 함께 저장해 모든 기기에서 100%→0%가 정확히 5초에 걸쳐 줄도록 함.

## v1.3.80
- Dialog audit: all 8 sheets (password, role help, settings, confirm, rulebook, log, menu, skill result) have the 600ms backdrop guard. Remaining hole was tapScroll's trailing click landing on a bottom sheet's confirm/cancel button (leave/kick/photo-delete). tapScroll now preventDefaults the successful pointerup, and confirm-sheet buttons ignore clicks in the first 400ms.

## v1.3.81
- Sky sync fix: participants could show moon/night bg during day (host correct). Orbit was a blind +180 accumulation, so a missed/doubled transition (screen off, backgrounded) left the sky 180deg off. animateSky now targets the absolute rest angle (sun 225 / moon 45, clockwise delta), updateScreenBg self-heals a settled wrong-side sky, and visibilitychange re-syncs on wake.

## v1.3.82
- Desktop role-card hold fix: mouse has no implicit pointer capture (touch does), so pointerleave hid the peek card / role-check card the moment the cursor drifted off while held, and a re-render replacing the ? button did the same. Both hold surfaces now setPointerCapture on press and hide only on pointerup/pointercancel; render() is suppressed while the peek is held (catch-up render on release); card drag/context-menu prevented.

## v1.3.83
- Player-screen transition animation missed: roleCheck -> discussion could arrive with the sun already settled, depending on who did the last action. Causes: night 1 with no night actors resolved instantly, coalescing roleCheck -> night -> discuss into one update on participant phones; and an orbit that ran behind a skill sheet / held role card / backgrounded tab was never seen. Fixes: night 1 always dwells for the 5s countdown (later no-actor nights still advance immediately); host stamps meta/skyAt on night/morning/day-1-discuss transitions so every device joins a just-started orbit at the shared progress point even if it missed the intermediate phase (mid-phase refresh still snaps); animateSky tracks covered/backgrounded time and replays an unseen orbit once the screen is uncovered (max 2 replays, within 45s of the transition). Both first-night cases animate: moonrise into night, sunrise into discussion.

## v1.3.84
- Night-1 mafia with teammates: Skill result (teammate list) auto-opens like medium/soldier/lovers, and closing it records the check — the night blocks until each such mafia closes it. Solo mafia unchanged (nothing to check, never blocks). skillCheckNeeded('mafia', day 1, teammates) + nightWaitingIds gate; later nights unchanged (kill decision gates).

## v1.3.85
- Teammate mafia picks invisible on participant mafia screens (host fine): mafiaPicks listener was attached at join, before roles exist; rules allow only mafia/host to read it, so Firebase cancelled the lobby listener with PERMISSION_DENIED and it never recovered after role assignment. Own pick showed (optimistic local write), teammates' never arrived. Fix: participants attach the mafiaPicks listener only once their secret role is mafia (ensureMafiaPicksListener, keyed by gameId, retries after a denial, detached on leave/rejoin).

## v1.3.86
- Menu button ☰ glyph sat low (ink below line-box center despite flex centering): wrapped in .mk-menu-glyph span, translateY(-2px), all three menu buttons (day bar, night bar, fab). Button shape/size unchanged.

## v1.3.87
- Central Firebase subscription registry: syncSubscriptions() is the only attach/detach site. It recomputes the desired listener set from state (waiting-for-host, in-room, host vs participant, own action paths per day, mafiaPicks only after secret confirms mafia) and reconciles on every state update; PERMISSION_DENIED cancels that sub and retries with backoff (0.5s→5s cap) in one place while still desired; leaving empties the desired set and detaches everything. Replaces attachedRefs/ownListened/mafiaPicksRef/waitingHostRef ad-hoc tracking. Behavior preserved.

## v1.3.88
- Role-check stall: participant own-action listener stored `{}` for a missing `actions/ready/{uid}`, making local `ready` truthy before the card opened, so `show()` skipped the ready write; host waited forever on those players (host unaffected: whole-node listener; a participant who opened before the listener's first callback still wrote). Fix: ready stored as the raw boolean/null, and card open always re-writes ready when server state is not true (self-heals a lost write on reopen).

## v1.3.89
- Flipped role card bottom shows mafia teammate names / lover name.

## v1.3.90
- Lover name on role card fix: secret also stores loverId; card/skill-result resolve the name from the live roster by id (fallback stored loverName). Host self-heals missing/stale loverName/loverId and mafia teammates/teammateIds from allSecret, so the card bottom line cannot silently disappear.

## v1.3.91
- Role-setup two-column layout clipped on the right on narrow phones (grid `1fr 1fr` could not shrink below the host rows' min-content: role name + ? + -/+ stepper, ~410px viewport needed in English). `.mk-role-cols` now uses `minmax(0,1fr)` columns with `min-width:0` through the column/row/name chain, and stacks the mafia/citizen sides vertically at viewport <=440px. Shared CSS, so participant lobby, rulebook and end-of-game reveal stack the same way; wider screens keep the two-column split.
