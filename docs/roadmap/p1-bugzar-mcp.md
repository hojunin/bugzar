# P1 — `@bugzar/mcp` 로컬-퍼스트 MCP 서버

## 목표

Bugzar 리포트(self-contained HTML 파일 또는 공유 URL)를 AI 코딩 에이전트가
**구조화된 도구로 직접 쿼리**하게 한다. Copy for AI(1회성 클립보드 덤프)의 진화형.

**차별화 원칙 — 로컬 퍼스트**: Jam/Sentry MCP는 벤더 클라우드 API가 필요하다.
Bugzar 리포트는 HTML 파일 안에 전체 데이터가 내장되어 있으므로, 이 MCP는
**네트워크 0 · 계정 0 · 로컬 파일만으로** 동작해야 한다. 이 원칙을 깨는 설계는 반려.

## 데이터 기반 (이미 존재)

- 리포트 HTML은 `<script type="application/json" id="bugzar-data" data-encoding="gzip|identity">`
  에 base64(±gzip) 인코딩된 viewer `ReportData` JSON을 내장한다 — `sdk/src/export.ts` `buildHtml`.
- Copy for AI 큐레이션 로직: `viewer/src/report/ai-context.ts`
  (`formatSessionForAI` / `formatConsoleErrorForAI` / `formatRequestForAI`).
- 재현 절차: `shared/src/repro-actions.ts` `extractReproActions`.
- **redaction 불변**: 리포트에 담긴 데이터는 캡처 시점에 이미 redact 완료
  (`sanitize-network-body`). MCP는 저장된 것만 노출하므로 추가 redaction 계층이 불필요하다 —
  단, 이 가정은 아래 DoD의 redaction 확인 테스트로 고정한다.

## 구현 단계

### Phase 1 — 추출기 `shared/src/report-data.ts` (스펙 테스트 선커밋됨)
`extractReportData(html: string): Promise<unknown | null>` 구현:
1. `id="bugzar-data"` script 태그를 앵커로 본문·`data-encoding` 추출 (정규식은 태그 1개
   앵커링에만 사용, 콘텐츠는 태그 사이 원문 그대로).
2. base64 디코드 → `identity`면 즉시, `gzip`이면 `DecompressionStream('gzip')`
   (Node 22+/브라우저 공통) → `JSON.parse`.
3. 리포트가 아니거나 손상된 입력은 throw 대신 `null` (MCP 도구가 사용자 메시지로 변환).

**완료 신호**: `shared/src/report-data.test.ts`의 `it.todo` 전부 `it` 전환 + green.
라운드트립 테스트는 `sdk/src/export.ts`의 실제 `buildHtml` 출력을 픽스처로 사용한다
(수제 HTML 아님 — 인코딩 포맷이 바뀌면 테스트가 같이 깨져야 하므로).

### Phase 2 — ai-context를 shared로 승격
`viewer/report/ai-context.ts`(+ 의존하는 `diagnostics` 판별 로직)를 `shared`로 이동,
viewer에는 re-export shim을 남긴다 (safe-url 이전과 동일한 패턴 — shim은 후속 PR에서 제거).
**게이트**: viewer의 `ai-context.test.ts` 무수정 통과.

### Phase 3 — `packages/mcp` 스캐폴드
- 의존성: `@modelcontextprotocol/sdk` (stdio transport), `@bugzar/shared`.
- 실행: `npx @bugzar/mcp` → 세션 상태에 열린 리포트 0..n개.
- **도구 (7종)** — 이름과 시그니처가 곧 공개 API:

| 도구 | 인자 | 반환 |
|---|---|---|
| `open_report` | `path`(로컬 파일) 또는 `url` | 리포트 핸들 + 메타 요약(URL·기간·에러/실패 수) |
| `get_repro_steps` | handle | 자동 합성 재현 절차 (번호·시각 포함 텍스트) |
| `get_console_errors` | handle, `limit?` | 에러 + 상위 스택 프레임 |
| `get_failed_requests` | handle, `limit?` | 실패 요청 목록 (method·url·status·시각) |
| `get_network_request` | handle, `index` | 단일 요청 상세 (요청/응답 본문 — 이미 redact됨) |
| `get_system_info` | handle | 브라우저/OS/뷰포트/Web Vitals |
| `get_ai_context` | handle | Copy for AI와 동일한 큐레이션 마크다운 |

- `url` 로더는 명시적 opt-in(사용자가 URL을 인자로 준 경우)만 fetch — 로컬 퍼스트 원칙 유지.

### Phase 4 — 문서 + 배포
README에 `claude mcp add bugzar -- npx -y @bugzar/mcp` 설치법, Cursor/Claude Code 사용
시나리오("이 리포트 열고 실패 요청 원인 고쳐줘"), npm publish (`deploy-sdk-backend` 절차 준용).

## 완료 정의 (DoD)

- [ ] `report-data.test.ts` todo 0, 전부 green (buildHtml 라운드트립 포함).
- [ ] ai-context가 shared에서 export되고 viewer 테스트 무수정 통과.
- [ ] MCP 통합 테스트: 서버를 in-process로 띄워 `tools/list`에 도구 7종 노출,
      실제 리포트 픽스처에 대해 `open_report → get_repro_steps`가 1개 이상의 스텝 반환,
      `get_ai_context` 출력이 viewer `formatSessionForAI` 출력과 동일 문자열.
- [ ] redaction 확인 테스트: `Authorization: Bearer x` 를 포함해 캡처한 픽스처 리포트에서
      어떤 도구 출력에도 원문 토큰이 등장하지 않음 (`[REDACTED]`만 존재).
- [ ] 손상 입력(비-리포트 HTML, 잘린 base64)에 도구가 크래시 없이 오류 메시지 반환.
- [ ] Claude Code 실기 스모크 1회: 로컬 리포트 → 에이전트가 스텝/실패 요청 조회 성공, 기록 남김.
- [ ] 전체 게이트 green. npm에 `@bugzar/mcp` 배포 완료.

## 비범위 (이번 항목에서 하지 않음)

- 리플레이 프레임 스크린샷 도구(`seek_screenshot`) — rrweb 재생이 필요해 headless 브라우저
  의존성이 생김. 수요 확인 후 별도 항목으로.
- Worker 경유 원격 리포트 목록/검색 — 로컬 퍼스트 원칙과 별개 트랙.
