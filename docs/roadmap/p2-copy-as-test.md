# P2 — Copy as Test (세션 → Playwright 테스트 템플릿)

## 목표

캡처된 재현 절차(`ReproAction[]`)와 실패 컨텍스트를 **Playwright 테스트 템플릿**으로 변환해
viewer에 "Copy as Test" 버튼으로 노출한다. 목표 수준은 **완성 테스트가 아니라 템플릿**:
로케이터·행동 순서·assertion 힌트가 채워져 있고, 사람이 확정해야 할 지점은 `// TODO:` 로
명시된 코드 (Bird Eats Bug Premium의 'E2E Test Generator'도 템플릿 수준 — 과약속 금지).

## 데이터 기반 (이미 존재)

- `shared/src/repro-actions.ts`: `extractReproActions` → `navigate | click | type` 액션,
  각 액션의 `ActionTarget` (`testId` / `ariaLabel` / `role` / `text` / `tag` / `inputType`).
- viewer `Steps` 패널이 같은 데이터를 이미 소비 — 코드젠은 순수 함수로 shared에 둔다.
- 클립보드 UI 패턴: `viewer/ui/CopyForAiButton` 재사용.

## 설계 결정

**로케이터 우선순위** (Playwright 권장 관행 순, `ActionTarget` 필드로 결정):
1. `testId` → `page.getByTestId('…')`
2. `role` + 접근 가능한 이름(`ariaLabel` 또는 `text`) → `page.getByRole('…', { name: '…' })`
3. `ariaLabel` 단독 → `page.getByLabel('…')`
4. `text` (짧고 비어있지 않음) → `page.getByText('…', { exact: true })`
5. 그 외 → `page.locator('<tag>')` + `// TODO: 로케이터를 구체화하세요`

**액션 매핑**:
- `navigate` → `await page.goto('<href>')` (첫 navigate가 테스트 시작점)
- `click` → `await <locator>.click()`
- `type` → `await <locator>.fill('<value>')`;
  `masked: true` 면 값 대신 `process.env.TEST_INPUT ?? ''` + `// TODO: 마스킹된 입력` —
  **마스킹된 원문은 어떤 경우에도 출력하지 않는다** (redaction 불변).

**assertion 힌트**: 실패 요청이 주어지면 마지막에
`await expect(page).toHaveURL(…)` 대신 네트워크 힌트 주석 + `page.waitForResponse` 스켈레톤을
생성 — 무엇이 실패했는지(method/url/status)를 주석으로 박아 사람이 assertion을 확정한다.

**결정성**: 같은 입력 → 같은 출력 (`Date`/`Math.random` 사용 금지). 문자열 이스케이프
(`'`, `\n`, 백틱) 필수.

## 구현 단계

1. **Phase 1**: `shared/src/steps-to-playwright.ts` 구현 (shell 커밋됨 → full).
   완료 신호: `steps-to-playwright.test.ts`의 `it.todo` 전부 `it` 전환 + green.
2. **Phase 2**: viewer Steps 패널에 "Copy as Test" 버튼 (CopyForAiButton 패턴).
   리포트의 `meta.url`을 시작 URL로, diagnostics의 첫 실패 요청을 assertion 힌트로 주입.
3. **Phase 3 (선택)**: README 문서화 + 생성 샘플 스크린샷.

## 완료 정의 (DoD)

- [x] `steps-to-playwright.test.ts` todo 0, 전부 green (17개 — template frame 5개 +
      per-action codegen 12개; 리뷰에서 최초 기록한 "16개/10개"가 실제 개수(당시 16/11)와
      달랐던 걸 지적받아 정정, 이후 escape 회귀 테스트 1개 추가로 현재 17/12).
- [x] **문법 유효성**: 대표 입력 3종(클릭만 / 타이핑+따옴표+개행 / 실패 요청 포함)의 생성
      결과가 `ts.transpileModule({reportDiagnostics:true})`로 diagnostics 0 확인
      (`typescript`를 shared의 devDependency로 명시 추가 — 이전엔 루트에만 있어 개별
      패키지 typecheck에서만 우연히 hoisting으로 동작했을 수 있는 상태였음).
- [x] 마스킹된 `type` 액션의 원문 값(`THE-SECRET-PASSWORD`)이 출력에 등장하지 않음을
      `expect(out).not.toContain(...)`으로 고정.
- [x] 결정성 테스트 green (동일 입력 2회 → 동일 문자열, `Date`/`Math.random` 미사용).
- [x] viewer에서 버튼 클릭 → 클립보드 복사 동작 테스트 (`copy-as-test.test.tsx`, 기존
      CopyForAiButton/per-item-copy 테스트 패턴 재사용): Steps 탭에서만 노출, 클릭 시
      캡처된 클릭 액션 + `meta.url` + 첫 실패 요청(POST /api/checkout → 500)이 포함된
      Playwright 코드가 클립보드에 복사됨을 확인. 인터랙션이 없는 리포트는 Steps 탭 자체가
      없음(버튼도 자동으로 사라짐)도 별도 테스트로 고정.
- [x] 전체 게이트 green (`pnpm -r test`/`typecheck`/`check` 전부 exit 0: shared 170,
      mcp 23, capture-core 70, viewer 147, sdk 153 — 리뷰 발견사항 수정 반영 후 최신 수치).

### 실행 메모
- 로케이터 텍스트 길이 상한은 40자로 결정 (repro-actions.ts의 `type` 값 슬라이스 40자
  컨벤션과 일치).
- `failedRequest.status === null`(transport error) 케이스는 계획에 없던 분기 — status
  동등 비교 없이 URL만 확인하는 `waitForResponse`로 낮춰 생성하도록 설계해 추가.
- 실패 요청 힌트는 "diagnostics 헤드라인이 가리키는 요청"이 아니라 `data.network.find(
  isFailedRequest)`(캡처 순서상 첫 실패 요청)로 단순화 — `headlineRequest`는 ai-context.ts
  내부 비공개 함수라 별도 export 없이 동일 효과를 내는 기존 공개 API로 대체.
- Phase 3(README 문서화 + 스크린샷)은 선택 사항으로 스킵 — 기능 자체의 완료 정의에는
  영향 없음.

## 리스크

- `ActionTarget.text`가 동적 텍스트(카운터 등)면 로케이터가 불안정 — 템플릿에 TODO 주석으로
  전가하는 것이 1차 답. 셀렉터 안정성 스코어링은 수요 확인 후 후속.
- rrweb 이벤트에 없는 hover/드래그는 스텝에 없음 → 생성 테스트도 재현 못 함. 문서에 한계 명시.
