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

**질의**: Worker `GET /jira/similar?q=…&project=…` → JQL
`project = X AND text ~ "<시그니처>" ORDER BY updated DESC` 상위 5건
(summary·key·status·updated 반환). OAuth 모드는 기존 BFF 쿠키 세션 재사용
(`jiraFetch` 경로), 서비스 계정 모드는 기존 `/jira/*` 패턴 준용.

**UI**: ReviewDrawer 발행 버튼 위에 접이식 "유사한 티켓" 섹션. 발행을 막지 않는다
(참고 정보) — 클릭 시 새 탭(`isSafeUrl` 가드 경유).

## 구현 단계

1. **Phase 1 (이 저장소)**: `shared/src/similarity-signature.ts` — 번들에서 시그니처 문자열을
   뽑는 순수 함수 + 단위 테스트 (정규화 규칙 고정: 숫자→`#`, UUID/해시 제거, 128자 상한).
2. **Phase 2 (Worker 저장소)**: `/jira/similar` 프록시. 계약 테스트는 Worker 저장소에.
3. **Phase 3 (이 저장소)**: `sdk/ReviewDrawer/useSimilarTickets.ts` 훅 + 드로어 섹션.
   테스트는 `use-epic-search.test.tsx` 패턴(Harness + mock) 준용.

## 완료 정의 (DoD)

- [ ] `similarity-signature` 단위 테스트 green — 같은 에러의 변형 입력(다른 ID/타임스탬프)이
      같은 시그니처로 수렴하는 케이스 3종 포함.
- [ ] `useSimilarTickets` 훅 테스트 green: 성공(목록 표시) / 실패(섹션 숨김, 발행 흐름 무영향) /
      Worker 미설정(호출 자체 없음).
- [ ] 유사 티켓 섹션이 발행을 지연·차단하지 않음 (비동기, 실패 무해) — 테스트로 고정.
- [ ] Worker `/jira/similar` 배포 + 실기 스모크 (Jira 샌드박스 프로젝트에서 중복 티켓 검출 1회).
- [ ] 전체 게이트 green.

## 비고

Worker 코드는 이 저장소에 없다 (README: "백엔드 구현/배포는 이 저장소에 포함되지 않는다").
Phase 2는 Worker 저장소에서 진행하고, 이 문서에는 엔드포인트 계약만 기록한다.
