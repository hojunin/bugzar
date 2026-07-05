# P4 — 유사 티켓 탐지 (Jira 검색 기반 경량 dedup) — 제거됨

## 상태: 구현 후 제거 (2026-07-05)

2026-07-04에 Phase 1(`shared/src/similarity-signature.ts`)과 Phase 3(SDK 훅 + 드로어 UI)를
구현·머지했으나(PR #19), 다음 세션에서 기능 자체를 제거했다.

**제거 사유**: 이 기능은 Worker의 `/jira/similar` 엔드포인트(Phase 2 — 별도 저장소, 이 저장소
범위 밖)가 있어야만 실제로 동작한다. Worker 배포가 우선순위 뒤로 밀리면서, 이 기능은
**프로덕션에서 항상 빈 섹션으로만 존재하는 죽은 기능**이 되는 상태였다. Bugzar가 "백엔드가
없거나 구버전이어도 코어가 완전히 동작해야 한다"는 원칙을 지키는 것과, "동작하지 않는 기능이
코드베이스에 계속 남아 있는 것"은 별개 문제 — 후자를 정리하기로 결정.

## 제거된 것

- `packages/shared/src/similarity-signature.ts` + 테스트 (`buildSimilaritySignature`)
- `packages/sdk/src/ReviewDrawer/useSimilarTickets.ts`, `SimilarTickets.tsx` + 테스트
- `packages/sdk/src/oauth/atlassian.ts`의 `searchSimilarTickets` / `SimilarTicket`
- `packages/sdk/src/ReviewDrawer/index.tsx`·`DrawerForm.tsx`의 배선
- `packages/sdk/src/i18n.ts`의 `similarTickets` 문자열, `packages/sdk/src/styles.ts`의
  `.bugzar-similar-*` CSS

원래 구현 당시의 설계 결정(로케이터 우선순위, 시그니처 정규화 규칙, 파트별 truncation 예산
등)은 git history에 남아 있다 — 커밋 `16357b2`(Phase 1), `213a787`(Phase 3),
`4372ecd`(종합 리뷰에서 나온 truncation 버그 수정), PR #19·#21 참조.

## 재구현한다면

Worker에 `/jira/similar` 엔드포인트가 실제로 배포된 **이후에** 다시 붙이는 것을 권장한다.
당시 설계·테스트가 이미 검증됐으므로(수렴 케이스 4종, 발행 비차단 보장 등) 처음부터 다시
설계하기보다 위 커밋들을 참조해 재구현하면 된다.
