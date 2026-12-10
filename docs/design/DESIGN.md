# 민감정보_서류작성_자동화 디자인 시스템 v2

> 기준: `docs/SRS/requirements.md`. v2 정리 2026-12-01 (v1은 2026-11-30, Stripe 톤).
> 코드 기준: `app/globals.css`의 `:root` 토큰. **이 문서와 `:root`가 다르면 둘 다 고친다.**
> `start-screen.html`, `work-screen.html`, PNG 시안은 **v1 이전 구버전**이다. 참고하지 않는다.

새 화면이나 컴포넌트를 만들 때 여기 정의된 토큰과 컴포넌트만 쓴다. 정의되지 않은 색, 크기, 그림자가 필요하면 먼저 이 문서와 `:root`에 토큰을 추가한다.

---

## 0. 방향

**레퍼런스: Toss · Linear.** 한국 핀테크의 "믿을 수 있는 정돈감" + 생산성 툴의 "정밀한 밀도".

| v1 (Stripe 톤) | v2 (Toss/Linear 톤) |
|---|---|
| 보라 `#635BFF` | 블루 `#3182F6` |
| Noto Sans KR 400/500/700 | Pretendard Variable (450~750 자유 굵기) |
| 평면, 카드 그림자 금지 | **부드러운 깊이**: 레이어별 그림자 토큰 5단계 |
| radius 4/8/10 | radius 6/8/12/16/20/28 — 크게, 둥글게 |
| 움직임 없음 | 120/200/320ms, ease-out 하나로 통일 |
| 랜딩 섹션 규칙 없음 | 섹션 머리(kicker·제목·설명) 패턴, 짙은 마무리 카드 |

## 1. 원칙

1. **조용하고 믿음직하게.** 개인정보를 다루는 도구다. 색은 적게, 여백은 넉넉하게, 글자 위계는 분명하게.
2. **강조는 하나.** 행동(버튼·선택·진행)만 블루. 상태(확인 필요·직접 입력·완료)만 상태색. 나머지는 전부 grey 스케일.
3. **깊이로 층을 말한다.** 바탕(canvas) → 면(surface) → 떠 있는 것(popover·modal) 순서로 그림자가 커진다. 같은 층에 서로 다른 그림자를 섞지 않는다.
4. **움직임은 피드백일 때만.** 누름, 펼침, 등장. 장식 애니메이션은 없다. `prefers-reduced-motion`이면 모두 끈다.
5. **숫자는 표 숫자.** 진행률·개수·단계 번호는 `font-variant-numeric: tabular-nums` (`.tnum`).

---

## 2. 컬러

### Grey (중립 — 거의 모든 것)
| 토큰 | 값 | 쓰임 |
|---|---|---|
| `--grey-50` | `#F9FAFB` | 앱 바탕(`--color-bg`), 사이드바, 라벨 칸 |
| `--grey-100` | `#F2F4F6` | 작업 화면 캔버스(`--color-canvas`), 입력칸 바탕, 세그먼트 트랙, 진행률 트랙 |
| `--grey-200` | `#E5E8EB` | 기본 테두리(`--color-border`) |
| `--grey-300` | `#D1D6DB` | 진한 테두리, 스크롤 손잡이 |
| `--grey-400` | `#B0B8C1` | 점선 테두리, 대기 상태 점 |
| `--grey-500` | `#8B95A1` | 흐린 글자(`--color-text-faint`) — 보조 정보만, 본문 금지 |
| `--grey-600` | `#6B7684` | 보조 글자(`--color-text-sub`) — 흰 바탕 대비 4.7:1 |
| `--grey-700` | `#4E5968` | 중간 글자(`--color-text-muted`) |
| `--grey-800` | `#333D4B` | 보조 버튼 글자 |
| `--grey-900` | `#191F28` | 본문(`--color-text`), 짙은 면(`--color-dark`) |

기타: `--color-hairline: rgba(0,23,51,.08)` (유리 헤더 하단선), `--color-doc-line: #D9DEE4` (문서 표 선), `--color-scrim: rgba(0,19,43,.4)` (모달 뒤), `--color-glass: rgba(255,255,255,.78)` (blur 헤더·PDF 자동 칸).

### Primary
| 토큰 | 값 | 쓰임 |
|---|---|---|
| `--color-primary` | `#3182F6` | 주 버튼, 선택 칩, 진행률, 포커스 |
| `--color-primary-hover` | `#1B64DA` | 주 버튼 hover |
| `--color-primary-press` | `#1957C2` | 주 버튼 active |
| `--color-primary-soft` | `#E8F3FF` | 선택 배경, 아이콘 칩, 체험 중 배지 |
| `--color-primary-subtle` | `#F4F9FF` | 아주 옅은 강조 면 (현재 단계, 이어서 하기) |
| `--color-primary-text` | `#1B64DA` | 흰/옅은 바탕 위 블루 글자 |

### 상태 (글자 / 배경 / 점)
글자색은 자기 배경 위에서 WCAG AA(4.5:1) 이상. 점·밑줄처럼 글자가 아닌 표시는 채도 높은 `-dot`을 쓴다.

| 상태 | 글자 | 배경 | 점·밑줄 |
|---|---|---|---|
| 자동 채움 `auto` | `#4E5968` | `#F2F4F6` | — |
| 확인 필요 `needs` | `#B25E00` | `#FFF6E5` | `#FF9F0A` |
| 직접 입력 `manual` | `#D22030` | `#FFEFF0` | `#F04452` |
| 완료 `done` | `#027A4A` | `#E7F8F0` | `#03B26C` |
| 대기 `pending` | — | — | `#B0B8C1` |

### 사용 규칙
- 블루는 "누를 수 있음 / 지금 선택됨 / 진행" 신호다. 제목·아이콘 장식에 남발하지 않는다 (아이콘 칩, 랜딩 하이라이트 단어는 예외).
- 상태색은 상태 표시에만. 개인정보 안내 배지의 자물쇠만 `--color-done-dot`(안전 = 초록)으로 예외.
- 짙은 면(`--color-dark`)은 랜딩 마무리 카드, 단계 번호, "직접 확인" 아이콘 칩, 토스트에만.

---

## 3. 타이포그래피

**글꼴:** Pretendard Variable (`pretendard` npm 패키지, dynamic-subset — 외부 CDN 요청 없음). 대체: `-apple-system, system-ui, 'Apple SD Gothic Neo', 'Noto Sans KR'`.
PDF 내보내기 글꼴(`public/fonts/NanumGothic.ttf`)은 별개이며 바꾸지 않는다.

| 이름 | 토큰 | 크기 / 줄높이 | 굵기 | 자간 | 쓰임 |
|---|---|---|---|---|---|
| Display | `--text-display` | 52 / 1.22 | 750 | −0.03em | 랜딩 히어로 |
| Section | — | 36 / 1.3 | 750 | −0.03em | 랜딩 섹션 제목 (`.section-title`) |
| H1 | `--text-h1` | 32 | 700 | −0.03em | 예비 |
| H2 | `--text-h2` | 24 | 700 | −0.02em | 예비 |
| H3 | `--text-h3` | 18 / 1.4 | 700 | −0.02em | 모달 제목, 드롭존 제목, 히어로 설명 |
| Large | `--text-lg` | 16 | 700 | −0.02em | 패널 제목, 카드 제목, 큰 버튼 |
| Body | `--text-body` | 15 / 1.7 | 400 | — | 랜딩 본문 |
| Small | `--text-sm` | 14 / 1.55 | 400–650 | −0.005em | **작업 화면 기본**, 버튼, 칸 이름 |
| Caption | `--text-caption` | 13 / 1.6 | 400–600 | — | 보조 문장, 문서 본문 |
| Micro | `--text-micro` | 12 | 500–600 | — | 배지, 상태 줄, 힌트 |
| (Nano) | — | 11 | 700 | +0.02em | 형식 칩, 단계 위치 태그, 안내 카운터만 |

- 제목류는 음수 자간으로 단단하게. 본문은 자간을 거의 건드리지 않는다.
- 굵기는 400 / 500 / 600 / 650 / 700 / 750만 쓴다. 800 이상은 쓰지 않는다.
- 숫자 위계: 진행률 % 는 16px 700 + tnum.

---

## 4. 간격 · 모서리 · 그림자 · 움직임

### 간격 (4 배수)
`--space-1` 4 · `2` 8 · `3` 12 · `4` 16 · `5` 20 · `6` 24 · `8` 32 · `10` 40 · `12` 48 · `16` 64 · `24` 96

- 카드 안쪽: 16(작업 화면) / 24(랜딩).
- 랜딩 띠 위아래: 96. 띠 안 블록 간격: 48.
- 작업 화면 리스트 아이템 간격: 8(칸 카드), 2(파일 카드).

### 모서리
| 토큰 | 값 | 쓰임 |
|---|---|---|
| `--radius-xs` | 6 | 배지, 형식 칩, 코드, 문서 종이, 칸 강조 |
| `--radius-sm` | 8 | 작은 버튼(`.btn-sm`), 이미지 미리보기 |
| `--radius-md` | 12 | 기본 버튼, 입력칸, 파일 카드, 아이콘 칩, 세그먼트 |
| `--radius-lg` | 16 | 칸 카드, 팝오버, 토스트, 안내 말풍선, 큰 버튼 |
| `--radius-xl` | 20 | 모달, 랜딩 카드(흐름·단계·비교) |
| `--radius-2xl` | 28 | 드롭존, 마무리 카드 |
| `--radius-full` | 999 | 칩, pill 배지, 진행률 |

### 그림자 (층)
| 토큰 | 층 | 쓰임 |
|---|---|---|
| `--shadow-xs` | 면 위 살짝 | 보조 버튼, eyebrow, flow-tag |
| `--shadow-sm` | 카드 | 선택된 파일 카드, 랜딩 흐름 카드, 처리 단계, 세그먼트 선택 |
| `--shadow-md` | 들린 카드 | 드롭존, 펼친 칸 카드, 비교 이미지, 상태 pill |
| `--shadow-lg` | 떠 있는 것 | 모달, 팝오버, 토스트, 안내 말풍선, 비교 이미지 hover |
| `--shadow-paper` | 문서 종이 | `.paper` |
| `--shadow-focus` | 포커스 링 | 모든 `:focus-visible`, 입력칸 focus |
| `--shadow-primary` | 블루 글로우 | 큰 주 버튼, 히어로 아이콘, 비교 화살표 |

- 같은 리스트 안에서 기본 상태 카드는 그림자 없이 테두리만. 선택·펼침일 때만 그림자를 올린다.

### 움직임
- 곡선은 하나: `--ease-out: cubic-bezier(.2,.8,.2,1)`.
- 시간: `--dur-fast` 120ms (hover·색), `--dur-base` 200ms (펼침·팝오버), `--dur-slow` 320ms (모달·토스트·진행률·안내 링).
- 누름: 버튼 `scale(.98)`, 칩 `scale(.97)`.
- 등장 키프레임: `fade-in`(배경막), `modal-in`(8px 위로 + .97→1), `pop-in`(팝오버·말풍선), `toast-in`, `reveal`(칸 카드 본문), `shimmer`(스켈레톤).

---

## 5. 레이아웃

### 작업 화면 (1440 × 900 기준)
```
┌──────────── 헤더 64px · 흰 면 · 하단 1px grey-200 ─────────────┐
│ ■ 로고 | 체험 중 | 🔒 개인정보 pill |   PDF로 받기 | 원본 양식으로 받기 │
├──────────┬───────────────────────────────┬──────────────────┤
│ 파일 목록 │  보기 전환 툴바 (유리 blur)       │ 칸 목록 헤더(고정)  │
│  240px   │  캔버스 grey-100               │  진행률 · 필터       │
│ grey-50  │   흰 종이 640px + paper 그림자   │  400px · 흰 면     │
│          │                               │  칸 카드 리스트      │
└──────────┴───────────────────────────────┴──────────────────┘
```
- 화면 전체는 스크롤되지 않고 세 영역이 각자 스크롤한다. 3단은 줄바꿈하지 않는다.
- 면 대비: 사이드바 grey-50 / 캔버스 grey-100 / 패널·종이 흰색. 테두리로 나누고 그림자는 종이에만.

### 시작 화면 (랜딩)
띠(band) 4개, 흰 → grey-50 → 흰 → 흰.
1. **히어로 띠** (흰 + 위쪽 옅은 블루 radial 빛 — 그라데이션은 여기와 마무리 카드 두 곳만): eyebrow pill → Display 제목(핵심 구절 블루) → 18px 설명 → 드롭존(최대 820px) → [이어서 하기] → 신뢰 pill 4개.
2. **개인정보 띠** (grey-50, 위아래 hairline): 섹션 머리 → 흐름 카드 2개(내 기기 / 서버·AI) + 가운데 "값은 보내지 않아요" 태그 → "직접 확인" 카드.
3. **결과 띠** (흰): 섹션 머리 → 전후 비교 → 주석 → 섹션 머리 → 단계 카드 3개 → 주석.
4. **마무리 띠** (흰): 짙은 마무리 카드(grey-900, radius 28, 아래쪽 블루 빛).
5. 푸터: 흰, hairline, 12px grey-500.

**섹션 머리 패턴:** `.section-kicker`(13px 700 블루, 한 단어) → `.section-title`(36px 750) → `.section-sub`(15px grey-600, 최대 640px). 세 줄 모두 가운데 정렬.

---

## 6. 컴포넌트

### 버튼
| 종류 | 클래스 | 모양 |
|---|---|---|
| 주 | `.btn.btn-primary` | 블루 면, 흰 글자 600. hover `--primary-hover`, active `--primary-press` |
| 보조 | `.btn.btn-secondary` | 흰 면, grey-200 테두리, `--shadow-xs`, grey-800 글자. hover grey-50 |
| 점선 | `.btn.btn-dashed` | 투명, grey-400 점선. hover 블루 점선 + primary-subtle |
| 텍스트 | `.btn-text` | 13px 500 grey-600. hover grey-100 바탕 |

크기: 기본 44px / radius 12 · `.btn-sm` 36px / radius 8 / 13px · `.btn-lg` 56px / radius 16 / 16px (주 버튼이면 `--shadow-primary`). 최소 누름 높이 44px 규칙은 유지(`.btn-sm`은 툴바·말풍선 안에서만).
짙은 면 위 보조 버튼: 흰 8% 면 + 흰 16% 테두리.

### 배지
- 상태 배지 `.badge.badge-{auto|needs|manual|done}`: 12px 600, radius 6, 안쪽 6/8. pill이 아니라 **각진 태그**.
- 체험 중 `.badge-demo`: primary-soft + primary-text.
- 개인정보 pill `.privacy-badge`: grey-100, 12px 500 grey-700, 자물쇠만 초록.

### 헤더 `.app-header`
- 64px, sticky. 랜딩에서는 유리(`--color-glass` + blur 16 + saturate 180%) + hairline. 작업 화면에서는 흰 면 + grey-200 선.
- 로고: `<LogoMark />`(30px, 11장) + 워드마크 16px 700 −0.02em, 간격 10px.

### 아이콘 칩 `.icon-chip`
40px, radius 12, primary-soft + 블루 아이콘 18px. 큰 것 `.icon-chip-lg` 60px, radius 18, **블루 면 + 흰 아이콘 + 블루 글로우**(드롭존 전용).
변형: 서버 쪽 흐름 카드 → grey-100 + grey-700. "직접 확인" → grey-900 + 흰.

### 드롭존 `.dropzone`
흰 면, 1.5px grey-300 점선, radius 28, `--shadow-md`. hover 점선 grey-400. 끌어다 놓는 중(`.dragging`): 블루 점선 + primary-subtle + `scale(1.01)`.
안: 큰 아이콘 칩 → 18px 700 제목 → 큰 버튼 2개(파일 선택 / 체험하기) → 형식 칩(11px 700 grey-100, radius 6) + 설명.

### 신뢰 pill `.trust li`
흰 면, grey-200 테두리, pill, 13px 500 grey-700, 블루 아이콘 16px.

### 랜딩 카드
- 흐름 카드 `.flow-box`: 흰, radius 20, `--shadow-sm`. 내 기기 쪽은 블루 35% 테두리 + 4px primary-soft 링.
- 가운데 태그 `.flow-tag`: 흰 pill, 빨강 글자(`--color-manual`) — "보내지 않아요"가 금지 의미이므로 예외적으로 상태색 사용.
- 직접 확인 `.verify`: 흰, radius 20, 코드 칩은 monospace 12px grey-100 + 테두리.
- 비교 `.compare figure`: grey-50, radius 20, `--shadow-md`, hover 시 4px 들림 + `--shadow-lg`. 결과 쪽 블루 테두리. 가운데 블루 원형 화살표.
- 단계 `.step-card`: grey-50, radius 20. 번호 `.step-num` 28px grey-900 사각(radius 8) 흰 숫자 → 16px 700 제목 → 13px 설명.
- 마무리 `.closing`: grey-900, radius 28, 안쪽 72px, 아래 블루 radial 빛. 제목 흰, 설명 흰 64%.

### 파일 카드 (왼쪽) `.file-card`
- 기본: 투명, 테두리 없음, radius 12, 파일명 14px 500 grey-700. hover grey-100.
- 선택: 흰 면 + grey-200 테두리 + `--shadow-sm`, 파일명 grey-900 600.
- 상태 줄: 7px 점(`-dot` 색) + 12px grey-600. `칸 찾는 중` / `N개 확인 필요` / `완료` / `오류`.
- 사이드바 머리 "파일": 12px 600 grey-600 (섹션 라벨처럼).

### 보기 전환 툴바 · 세그먼트 `.segmented`
트랙 grey-100, radius 12, 안쪽 3px. 선택 `.on`: 흰 면 + `--shadow-sm` + grey-900 600 (iOS 세그먼트 방식). 블루를 쓰지 않는다.

### 문서 종이 · 칸 강조 (가운데)
| 상태 | 표시 |
|---|---|
| 자동 / 완료 | 흰 바탕 |
| 확인 필요 | `--color-needs-bg` + 아래 2px `--color-needs-dot` 밑줄 |
| 직접 입력 | `--color-manual-bg` + 아래 2px `--color-manual-dot` 밑줄. 값이 없으면 12px 빨강 "입력 필요" |
| hover | 안쪽 1.5px 블루 테두리 |
| 선택 | primary-soft + 안쪽 2px 블루 + 바깥 3px 블루 18% 링 |
- 종이: 흰, radius 6, `--shadow-paper`, 안쪽 44/40, 13px.
- 표 선 `--color-doc-line`, 라벨 칸 grey-50 500.
- 채운 값: 블루 글자 600.

### 팝오버 `.popover` (칸 추가·다시 칸으로)
흰, grey-200 테두리, radius 16, `--shadow-lg`, 폭 288, `pop-in`. 안의 값 종류 칩은 36px 작은 칩.

### 칸 목록 (오른쪽)
- 머리: "칸 목록" 16px 700 → 진행 줄(13px, 개수 굵게 상태색, 오른쪽 % 16px 700 tnum) → 6px 진행률(grey-100 트랙, 블루, 320ms) → 필터 세그먼트 + "다음 확인할 칸" `.btn-sm` 주 버튼.
- AI 실패 띠 `.banner`: needs-bg + needs 글자 12px 500, radius 12, 오른쪽 "다시 시도" 34px 보조 버튼.
- 처리 단계 `.steps-list`: 흰 카드 radius 16 `--shadow-sm`. 현재 단계 primary-subtle 줄 + 600. 오른쪽 위치 태그 11px grey-100.

### 칸 카드 `.field-card`
- 접힘: 흰, grey-200 테두리, radius 16, 높이 60. 칸 이름 14px 650, 값 13px grey-600(없으면 "값을 입력하세요"), 오른쪽 상태 배지. hover 테두리 grey-300.
- 펼침 `.open`: 블루 테두리 + `--shadow-md` + 3px 블루 12% 링. 본문은 grey-100 구분선 아래 `reveal`로 등장.
- 본문: 힌트 12px → 추천값 칩 → (직접 입력 시) 입력칸 + "내 정보에 저장" → 하단 "칸 아님"(텍스트 버튼) · "문서에 적용"(주 버튼).

### 추천값 칩 `.chip`
44px, pill, 흰 + grey-200 테두리, 14px 500. hover grey-50 + grey-300. 선택: 블루 면 + 흰 600. "직접 입력"은 점선 grey-400(선택되면 실선 블루). 이미지 칩 88×64 radius 12, 선택 시 primary-soft + 블루 1px 링.
후보 키가 여러 개면 칩에 키 이름을 앞에 붙인다: "학과 · 컴퓨터공학과".

### 입력칸 `.input`
Toss식 **채워진 입력칸**: grey-100 면, 테두리 없음, radius 12, 44px. hover grey-200. focus: 흰 면 + 블루 테두리 + `--shadow-focus`. textarea 최소 76px.
체크박스: accent 블루, 16px, 라벨 13px grey-700.

### 모달 `.modal`
- 배경막: `--color-scrim` + blur 4px, `fade-in`.
- 카드: 흰, radius 20, `--shadow-lg`, 안쪽 28, 최대 폭 440, `modal-in`.
- 제목 18px 700 → 본문 14px grey-700 → (목록) grey-50 상자 radius 12.
- 버튼: **꽉 찬 2열** (보조 왼쪽 / 주 오른쪽), 높이 48.
- **업로드 경고**: "빈 양식만 올려 주세요" / "칸을 찾기 위해 양식 내용이 서버와 AI로 전송돼요. 이미 개인정보를 적은 파일이라면 올리지 마세요." / "취소" · "빈 양식이에요, 올릴게요".
- **내려받기 경고**: "아직 확인하지 않은 칸이 N개 있어요" / "그래도 받을까요?" + 칸 이름(최대 5개, 나머지 "외 N개") / "취소" · "그래도 받기".

### 토스트 `.toast`
grey-900 94% + blur 8, radius 16, `--shadow-lg`, 13px 500 흰. 아래에서 12px 올라오며 등장. 닫기 버튼 32px 흰 64% → hover 흰.

### 완성본 보기
- 상태 pill `.preview-status`: 흰 pill + `--shadow-md`, 위에 고정.
- 스켈레톤: grey-100↔grey-200 shimmer, 제목 줄 `.sk-title`.

### 체험 안내 (데모 가이드)
- 링 `.guide-ring`: 2px 블루 + 6px 블루 20% 후광 + 화면 나머지를 12% 어둡게(스포트라이트). 클릭은 통과.
- 말풍선 `.guide-bubble`: 흰, radius 16, `--shadow-lg`, 안쪽 20, `pop-in`. 카운터 "1 / 3"은 primary-soft pill 11px. 제목 15px 700, 본문 13px grey-600.

### 데스크톱 전용 안내
grey-50 바탕 가운데: 로고 → "데스크톱 브라우저에서 열어 주세요"(18px 700) → "이 서비스는 PC의 Chrome·Edge·Safari에서 쓸 수 있어요."(14px grey-600).

### 스크롤바 `.scroll`
얇게: 12px 폭, 4px 투명 테두리로 실제 손잡이 4px, grey-300 → hover grey-400. 트랙 없음.

### 아이콘
lucide-react 선 아이콘, 선 굵기 2 (로고만 2.2). 크기: 14(작은 버튼) / 16(기본) / 18(아이콘 칩) / 22(큰 칩). 이모지는 쓰지 않는다.

---

## 7. 문구 톤

- 친근한 해요체: "값을 입력하세요", "직접 써 주세요", "골라 주세요".
- 개인정보 안내는 정확하게: 실제로 외부로 보내지 않는 것만 "보내지 않아요"라고 쓴다.
- 확인이 필요한 이유를 짧게: "프로필에 학과와 학부가 모두 있어요. 이 양식에 맞는 쪽을 골라 주세요."
- 섹션 kicker는 명사 한 단어("개인정보", "결과 미리보기", "사용 순서"), 섹션 제목은 사용자가 얻는 것을 말한다("세 단계면 끝나요").

---

## 8. 접근성

- 본문·보조 글자는 흰 바탕 기준 4.5:1 이상 (grey-600 이상). grey-500은 12px 이하의 부가 정보에만.
- 상태 글자색은 자기 배경 위 4.5:1 이상 (표 2장 참고). 상태는 색만으로 구분하지 않고 배지 글자를 함께 쓴다.
- 모든 상호작용 요소는 `:focus-visible`에서 `--shadow-focus` 링.
- 최소 누름 높이 44px (툴바 안 `.btn-sm`·세그먼트 예외).
- `prefers-reduced-motion: reduce`면 모든 애니메이션·트랜지션을 사실상 0으로.

---

## 9. 하지 말 것

- 블루 외의 강조색 버튼(초록 버튼 등)을 만들지 않는다.
- 기본 상태 리스트 카드에 그림자를 넣지 않는다 (선택·펼침·떠 있는 것만).
- 그라데이션은 히어로 띠의 옅은 빛, 마무리 카드의 빛, 스켈레톤 shimmer 세 곳만. 버튼·카드 면에 그라데이션 금지.
- 상태색을 장식에 쓰지 않는다 (예외는 위에 적은 두 곳).
- 제목 앞에 이모지를 붙이지 않는다.
- 하드코딩 색·그림자를 컴포넌트에 쓰지 않는다. 인라인 `style`은 위치·폭처럼 실행 중 계산되는 값에만.
- 굵기 800 이상, 자간 양수 제목을 쓰지 않는다.

---

## 10. 화면·컴포넌트 구조 (React)

화면은 두 개고, 주소가 다르다 (D-30).

| 주소 | 파일 | 화면 |
|---|---|---|
| `/` | `app/page.tsx` | `MainScreen` |
| `/work` | `app/work/page.tsx` | `WorkScreen` |

- 작업 상태(`WorkspaceProvider`)는 `AppShell`(`app/layout.tsx`에서 감쌈)에 둔다. `/` ↔ `/work`를 클라이언트 이동으로 오가도 파일과 입력값이 유지된다. 새로고침하면 사라지고 프로필만 남는다.
- 메인 → 작업은 `router.push('/work')`. `/work`에서 파일이 없으면 `router.replace('/')`.
- 화면 폭 1280px 미만이거나 모바일이면 데스크톱 전용 안내를 그린다 (D-31).

```
app/components/
├─ AppShell        WorkspaceProvider · DesktopGate · LeaveGuard · Toast
├─ AppHeader       Logo(LogoMark) · PrivacyBadge · 체험 중 배지 · 오른쪽 actions
├─ MainScreen      띠 4개: 히어로(드롭존·trust) / 개인정보(flow·verify) / 결과(compare·steps) / 마무리(closing) + 푸터
├─ WorkScreen      헤더 내려받기 2개 + 3단 + DemoGuide + 내려받기 경고 Modal
│  ├─ FileSidebar     .file-card*, 파일 추가(.btn-dashed)
│  ├─ ViewerPane      .viewer-toolbar(.segmented) → DocumentViewer | CompletedView
│  │  ├─ DocumentViewer  .paper · .doc-table · .field-hit · .popover
│  │  ├─ PdfView         .paper.pdf-page + 칸 오버레이
│  │  └─ CompletedView   .preview-page · PaperSkeleton
│  └─ FieldPanel      진행률 · 필터 · .banner · 처리 단계 · FieldCard*
│     └─ FieldCard       .chips · .input · .check-row · .card-foot
├─ Modal           Modal · UploadWarningModal
└─ DemoGuide       .guide-ring · .guide-bubble
```

---

## 11. 로고 · 파비콘

**마크 "잠긴 서류"** — 자물쇠 고리를 단 서류. 서류 안 첫 줄(블루)은 채워진 값, 둘째 줄(grey-300)은 아직 빈 칸. "내 정보는 잠근 채로 양식을 채운다"는 뜻이다.

| 요소 | 값 |
|---|---|
| 타일 | 48×48 기준, radius 12, `#191F28` (grey-900) + 1px `#333D4B` (grey-800) 테두리 |
| 고리 | 흰색 선 3px, 둥근 끝 |
| 서류 | 흰색 24×20, radius 4 |
| 채운 줄 | `#3182F6` (primary) 15×3 |
| 빈 줄 | `#D1D6DB` (grey-300) 9×3 |

**파일**
| 파일 | 쓰임 |
|---|---|
| `app/components/LogoMark.tsx` | 화면 안 로고 (인라인 SVG, `size` 기본 30) |
| `app/icon.svg` | 파비콘 (Next.js가 `<link rel="icon">` 자동 생성) |
| `app/apple-icon.png` | 홈 화면 아이콘 180px, 모서리 없는 꽉 찬 사각 (iOS가 직접 둥글림) |
| `public/logo.svg`, `public/logo-512.png` | 문서·발표·외부용 원본 |

**쓰는 법**
- 가로 로고: 마크 + 워드마크 `민감정보_서류작성_자동화`(Pretendard 700, −0.02em), 마크 높이 = 워드마크 글자 크기의 약 1.8배, 간격 10px.
- 최소 크기: 마크 16px(파비콘). 화면 안에서는 24px 이상.
- 여백: 마크 둘레로 마크 폭의 1/4 이상 비운다.
- 밝은 바탕·어두운 바탕 모두 같은 마크를 쓴다 (짙은 타일 + 테두리라 어두운 바탕에서도 윤곽이 남는다).
- 하지 말 것: 타일 색을 블루로 바꾸기, 그라데이션·그림자 넣기(헤더의 아주 옅은 drop-shadow 제외), 서류 안 줄 색 바꾸기, 마크를 늘리거나 돌리기, 워드마크를 대문자로 쓰기.
