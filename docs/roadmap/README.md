# Bugzar 고도화 로드맵 (2026 H2)

경쟁 분석·QA 방법론 딥리서치(2026-07-04)에서 도출된 로드맵의 실행 계획.
근거·출처는 리서치 보고서 참조. 각 항목은 독립 문서에 구현 계획과 **완료 정의(DoD)** 를 가진다.

| 순서 | 항목 | 문서 | 상태 |
|---|---|---|---|
| 1 | P3 — rrweb 2.x 마이그레이션 + 번들 다이어트 | [p3-rrweb-2x-migration.md](./p3-rrweb-2x-migration.md) | ✅ 완료 |
| 2 | P1 — `@bugzar/mcp` 로컬-퍼스트 MCP 서버 | [p1-bugzar-mcp.md](./p1-bugzar-mcp.md) | ✅ 완료 (npm publish만 보류) |
| 3 | P2 — Copy as Test (세션 → Playwright 템플릿) | [p2-copy-as-test.md](./p2-copy-as-test.md) | ✅ 완료 |
| 4 | P4 — 유사 티켓 탐지 (Jira 검색 dedup) | [p4-similar-ticket-dedup.md](./p4-similar-ticket-dedup.md) | ❌ 제거됨 — Worker 미배포로 프로덕션에서 죽은 기능이라 코드 정리. Worker 배포 후 재구현 권장 |
| 5 | P5 — 리포트 품질 게이트 + 재현 보강 루프 | [p5-quality-gate-loop.md](./p5-quality-gate-loop.md) | 📋 상세 설계 완료 · 코드는 파일럿 데이터 확보 전까지 보류 |

## 진행 규칙 (모든 항목 공통)

- **게이트**: 각 phase 완료 시 `pnpm -r test` · `pnpm -r typecheck` · `pnpm check` 전부 exit 0.
  파이프 없이 exit code 직접 확인.
- **행동 보존**: 마이그레이션·리팩토링 phase는 기존 테스트 무수정 통과가 원칙.
  기존 테스트를 고쳐야 한다면 그 자체가 리뷰 대상.
- **스펙 테스트 = 완료 신호**: P1·P2는 계약 테스트가 `it.todo` 로 선커밋되어 있다
  (`packages/shared/src/report-data.test.ts`, `steps-to-playwright.test.ts`).
  구현 시 `it.todo` → `it` 로 전환하며, **해당 파일의 todo가 0이 되고 전부 green이면 그 phase 완료**.
  이는 resource-timing(M5) 때 확립된 이 저장소의 선작성 계약 테스트 패턴을 따른다.
- **phase별 독립 커밋**, 항목별 독립 PR. 문서의 DoD 체크리스트를 PR 본문에 복사해 체크한다.
