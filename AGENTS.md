# AGENTS.md — private-form-filler 코딩 가이드

> 이 파일을 읽는 AI 코딩 에이전트를 위한 규칙. 작업 전에 읽는다.

---

## 1. 프로젝트

**한 줄**: 빈 양식을 올리면 AI가 칸을 찾아 주고, 저장된 프로필 값을 채워 주는 서비스. 로그인 없음, 데스크톱 전용, 마감 2026-12-03.

**정체성 (절대 위반 금지)**: 프로필 값·이미지·채워진 파일은 서버·AI로 절대 보내지 않는다. 서버는 받은 파일·텍스트를 저장·로그하지 않는다(오류 로그엔 오류 종류만). 채워진 파일은 서버에서 보내지 않는다 — 내려받기는 브라우저에서 만든다.

세부: `docs/SRS/requirements.md` 7장, `docs/adr/001-ai-proxy.md` "서버가 지켜야 할 것".

---

## 2. 카파시룰 (Karpathy 4원칙)

1. **Think Before Coding**: 애매하면 추측 말고 질문·문서 확인. 충돌 보이면 바로 드러낼 것. 검증 필요 항목(`@rhwp/core` 채우기 품질 등)은 "되겠지"로 넘기지 말 것.
2. **Simplicity First**: 문제 해결 minimums만. 추측성 코드·불필요한 추상화·발생 불가능한 오류 처리 금지.
3. **Surgical Changes**: 요청과 직접 연결되는 줄만 수정. 주변 멀쩡한 코드·주석·포맷팅 건드리지 말 것. 고장 안 난 코드 리팩터링 금지.
4. **Goal-Driven Execution**: 성공 기준 먼저 확인(6장·`docs/user-stories.md` 인수조건). "대충 된 듯" 금지, `npm run eval`로 검증.

---

## 3. 기술 스택 요약 (`docs/adr/002-tech-stack.md`)

- Next.js App Router + React. 화면 2개: 메인(`/`), 작업(`/work`, 3단)
- AI 칸 추출: Upstage Solar LLM. `/api/ai/extract-fields` 프록시. 모델명 `UPSTAGE_EXTRACT_MODEL` env.
- 임베딩: Upstage Embeddings. 칸 이름=query, 프로필 키=passage. `/api/ai/embed` 프록시.
- HWP→HWPX: `hwp-convert` 서버. HWP/HWPX 읽기·채우기: `jszip`+XML 직접 수정(D-37). `@rhwp/core`는 쪽별 SVG 렌더링(PDF로 받기)에만.
- DOCX: `jszip`+XML. PDF로 받기: 올릴 때 서버에서 빈 DOCX→PDF(LibreOffice) 변환, 브라우저 `pdf-lib`로 값 그림.
- PDF: `pdfjs-dist` 읽기, `pdf-lib` 채우기.
- 프로필: 텍스트=`localStorage`, 이미지=`IndexedDB`.
- 배포: AWS Lightsail + Docker Compose(`app`+`caddy`). 호출 제한 IP당 분당 20회.
- 쓰지 않기로: `mammoth`, `docx` npm 패키지.

---

## 3-1. 화면·UI 디자인 접근 (`docs/design/DESIGN.md`)

이 모델을 포함한 해당 모델은 **비주얼라이제이션(이미지·스크린샷 생성) 기능이 없다.** 따라서 화면과 UI 디자인은 다음 순서로 한다:

1. **1차: 자연어 묘사 + HTML 파일.** 컴포넌트의 레이아웃·구조·상태·상호작용을 자연어로 서술하고, 이를 `docs/design/` 아래 HTML 파일로 만든다. HTML은 실제 브라우저에서 열어 확인할 수 있는 최소한의 구현이다.
2. **2차: 실 개발 파일(React JSX/TSX).** HTML·자연어 묘사를 바탕으로 `app/components/`에 실제 컴포넌트를 구현한다.

**규칙**:
- 디자인은 자연어 묘사를 먼저 확정하고, HTML로 구체화, 그 뒤 React 구현으로 간다. 한 단계에서 다음 단계로 넘어가기 전에 앞 단계가 검토·승인된 상태여야 한다.
- HTML 파일은 뷰어 용도가 아니라 **디자인 명세**다. 픽셀 완벽함보다 구조·상태·상호작용이 명세화되어 있는지가 중요하다.
- `docs/design/DESIGN.md`는 기존 디자인 시스템 문서를 참고하되, 새로 디자인할 컴포넌트는 이 섹션의 절차를 따른다.
- 화면 2개(메인 `/`, 작업 `/work`)의 3단 구조와 컴포넌트 구성은 `docs/design/DESIGN.md` 10장을 기준으로 한다.

---

## 4. 작업 흐름 (`docs/adr/003-field-pipeline.md`, `docs/SRS/requirements.md` 6장)

1. 양식 올리기(HWP·HWPX·DOCX·PDF) → 업로드 전 경고창 → HWP면 서버서 HWPX 변환
2. 브라우저에서 구조 읽고 셀 ID 붙임
3. 구조 텍스트 → `/api/ai/extract-fields` → 칸 목록. 실패 시 기본 방식(표 라벨) fallback + "다시 시도"
4. 칸 이름 + 프로필 키 임베딩 → 코사인 유사도 → 칸 상태. 완전 동일 이름=유사도 1.0(API 호출 안 함). 키 임베딩 localStorage 캐시.
5. 칸 상태에 따라 확인·고르기·직접 입력. "내 정보에 저장"으로 프로필 저장.
6. 브라우저에서 원본 양식/PDF로 채워 내려받기. 미해결 칸(needs+manual) 있으면 경고 모달.

**칸 상태 4종**: 자동 채움(`auto`)/확인 필요(`needs`)/직접 입력 필요(`manual`)/완료(`done`)

**기준값(D-38)**: 자동 채움 ≥0.95, 확인 필요 ≥0.80, 차이 0.03. AI 결과에 규칙 기반 결과 항상 합침(D-39).

---

## 5. 성공 기준 (`docs/demo-scenario.md` 3장, D-34)

`data/eval/expected-fields.json` 기준 5개 양식 측정: 칸 찾기 재현율 90%↑, 잘못 찾은 칸 양식당 2개↓, 값 종류 정확도 90%↑, **자동 채움 오답 0건**, 처리 시간 파일당 15초↓, 서식 유지 5개 모두. 자동 채움 오답 생기면 기준값(0.80) 올림.

---

## 6. 인수조건 (`docs/user-stories.md`)

구현 완료 확인은 US-01~US-13 인수조건 `[ ]` 체크리스트로. 주요: US-01 양식 올리기(경고창·5개 제한·429·HWP 변환), US-02 칸 추출, US-03 키 추천·칸 상태, US-04 확인 필요 고르기, US-05 직접 입력·프로필 저장(키 중복 방지), US-06 이미지 첨부, US-07 여러 파일, US-08 내려받기(미해결 칸 모달·칸에 맞추기), US-09 AI 실패·재시도(완료 칸 유지), US-10 체험하기, US-12 칸 추가·제외, US-13 화면 이동·떠나기 확인.

---

## 7. 먼저 읽을 파일

`docs/SRS/requirements.md`(기준 문서), `docs/decisions.md`, `docs/adr/{001,002,003,004}*.md`, `docs/user-stories.md`, `docs/user-flow/user-flow.md`, `docs/demo-scenario.md`, `docs/terminology.md`(용어), `docs/design/DESIGN.md`, `data/eval/expected-fields.json`, `app/`.

## 8. 미정 사항 (`docs/open-questions.md`)

Q7(여러 파일 zip 내려받기), Q9(프로필 값 label), Q10(경고창 "다시 보지 않기"), Q1·Q6·Q12·Q13(기술 검증). 구현 전 결정 필요.

## 9. 위반 금지 요약

1. 프로필 값·이미지·채워진 파일 서버·AI 전송 금지
2. 서버 수신 파일 저장·로그 금지
3. 채워진 파일 서버에서 전송 금지
4. P0 완료 전 P1 시작 금지 (마감 2026-12-03)
5. 추측성 코드·불필요한 추상화·요청 범위 넘는 기능 확장 금지 (카파시룰)
