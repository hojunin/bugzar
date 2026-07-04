# P4 — 유사 티켓 탐지 (Jira 검색 기반 경량 dedup)

## 목표

발행 직전, 캡처된 런타임 신호로 Jira를 검색해 **"유사한 기존 티켓 N건"** 을 검토 드로어에
보여주고 신고자가 중복 발행 전에 확인하게 한다.

**아키텍처 결정**: Bugzar에는 리포트 저장 백엔드가 없으므로 자체 코퍼스 dedup은 불가.
**Jira를 코퍼스로 쓰는 검색**이 구조에 맞는 답이다. Worker(별도 저장소)에 JQL 검색 프록시
엔드포인트 1개를 추가하고, SDK는 시그니처를 만들어 질의한다.

## 설계

**유사도 시그니처** (dedup 문헌의 두 입력 계열을 모두 사용):
1. **런타임**: 첫 콘솔 에러의 정규화된 메시지(숫자/ID/URL 제거) + 최상위 스택 프레임 함수명,
   실패 요청의 `METHOD + pathname`(쿼리 제거).
2. **텍스트**: 신고 제목.

**질의**: `useEpicSearch`/`usePublish`와 동일한 이중 라우트 컨벤션을 따른다 — OAuth 모드는
`GET /jira/oauth/similar?cloudId=…&project=…&q=…`(`jiraFetch`로 BFF 쿠키 세션 재사용,
`atlassian.ts`의 `searchSimilarTickets`), 서비스 계정 모드는 `GET /jira/similar?project=…&q=…`
(직접 fetch). 둘 다 JQL `project = X AND text ~ "<시그니처>" ORDER BY updated DESC` 상위
N건을 `{tickets: [{key, summary, status, updated, url}]}`로 반환 — `url`은 Worker가
site 기준으로 완성한 절대 browse URL(클라이언트는 URL을 조립하지 않음).

**UI**: ReviewDrawer 발행 버튼 위에 접이식 "유사한 티켓" 섹션. 발행을 막지 않는다
(참고 정보) — 클릭 시 새 탭(`isSafeUrl` 가드 경유).

## 구현 단계

1. **Phase 1 (이 저장소)**: `shared/src/similarity-signature.ts` — 번들에서 시그니처 문자열을
   뽑는 순수 함수 + 단위 테스트 (정규화 규칙 고정: 숫자→`#`, UUID/해시 제거, 128자 상한).
2. **Phase 2 (Worker 저장소)**: `/jira/similar` 프록시. 계약 테스트는 Worker 저장소에.
3. **Phase 3 (이 저장소)**: `sdk/ReviewDrawer/useSimilarTickets.ts` 훅 + 드로어 섹션.
   테스트는 `use-epic-search.test.tsx` 패턴(Harness + mock) 준용.

## 완료 정의 (DoD)

- [x] `similarity-signature` 단위 테스트 green (9개) — 같은 에러의 변형 입력(다른 order id,
      경로의 다른 숫자 id + 쿼리스트링, UUID, 긴 hex 해시)이 같은 시그니처로 수렴하는
      케이스 4종 포함(계획한 3종보다 1종 더 — hex 해시 케이스 추가).
- [x] `useSimilarTickets` 훅 테스트 green (6개): 성공(OAuth 목록 표시 + 레거시 라우트) /
      실패(빈 목록, `use-similar-tickets.test.tsx`) / signature·projectKey 없음(호출 자체 없음) /
      OAuth 미인증(호출 자체 없음).
- [x] 유사 티켓 섹션이 발행을 지연·차단하지 않음 — `similar-tickets-ui.test.tsx`: publish 버튼의
      활성 상태가 `similarTickets` prop과 무관하게 title+epic+phase로만 결정됨을 렌더 테스트로
      고정(전체 `<Bugzar/>` E2E 마운트 대신 `DrawerForm` 컴포넌트 단위 테스트로 검증 — 더
      surgical하고 review-drawer.test.tsx의 무거운 fixture에 의존하지 않음).
- [ ] Worker `/jira/similar`(`/jira/oauth/similar`) 배포 + 실기 스모크 — **이 저장소 범위 밖**
      (Worker는 별도 저장소, 아래 비고 참조). 엔드포인트 계약만 이 문서에 확정.
- [x] 전체 게이트 green (`pnpm -r test`/`typecheck`/`check`: shared 167, mcp 17,
      capture-core 70, viewer 147, sdk 153).

### 실행 메모
- Phase 3 시그니처 계산은 **런타임 신호만** 사용(첫 콘솔 에러 + 첫 실패 요청) — 계획에 있던
  "신고 제목"은 드로어 배선에서 뺐다. 제목은 사용자가 타이핑할 때마다 바뀌는 값이라, 이를
  포함하면 매 키스트로크마다 Jira를 재조회하게 되어 P4의 "경량" 취지에 반한다. 순수 함수
  `buildSimilaritySignature`는 `title` 파라미터를 계속 지원하므로, 향후 다른 호출자(Worker
  자체 dedup 등)는 그대로 쓸 수 있다.
- `SimilarTickets` UI는 `<details>` 네이티브 접기/펼치기 요소 사용 — 별도 상태나 토글 로직 불필요.
- `t.jiraOpenInJira` i18n 문자열(기존에 선언만 되고 실사용처가 없던 죽은 문자열)을 "Jira에서
  열기" 버튼 라벨로 재사용 — 의미가 정확히 일치해 새 문자열 추가 대신 재사용.
- **종합 리뷰에서 발견·수정**: `buildSimilaritySignature`가 전체 join 후 128자로 자르던 방식은
  `failedRequest`처럼 긴 파트가 앞에 오면 `topFrame`/`title`(서로 다른 두 버그를 구분하는
  바로 그 필드)을 통째로 날려버릴 수 있었다 — 회귀 재현 후 파트별 균등 예산(파트 개수로
  128을 나눠 각각 캡) 방식으로 수정, 신규 테스트로 고정.

## 비고

Worker 코드는 이 저장소에 없다 (README: "백엔드 구현/배포는 이 저장소에 포함되지 않는다").
Phase 2는 Worker 저장소에서 진행하고, 이 문서에는 엔드포인트 계약만 기록한다.
