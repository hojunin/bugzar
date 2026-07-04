# P3 — rrweb 2.x 마이그레이션 + 번들 다이어트

## 목표

rrweb `2.0.0-alpha.20`(현재, `pnpm-workspace.yaml` catalog 고정) → **2.x 안정판**으로 올리고,
모놀리스 `rrweb` 임포트를 패키지 분리 임포트로 전환해 SDK 코어 번들을 줄인다.

- rrweb 2.0.0 안정판: 2026-06-01 출시. 모놀리스가 `@rrweb/record` / `@rrweb/replay` /
  `@rrweb/packer` + 플러그인 패키지로 분리됨.
- 2.1.0(2026-06-27): 공식 network 플러그인(PR #1689) 추가 — 자체 network-patch와 비교 평가 대상.

## 현재 상태

| 위치 | 임포트 | 실제 필요 |
|---|---|---|
| `capture-core/src/rrweb-recorder.ts` | `rrweb` (record) | `@rrweb/record` 만 |
| `viewer/src/player/*`, `ScrubberPreview.tsx` | `rrweb` (Replayer, lazy import) | `@rrweb/replay` 만 |
| catalog | `rrweb`, `@rrweb/types`, `rrweb-player` = `2.0.0-alpha.20` | 2.x 안정판 |

## 구현 단계

### Phase 1 — 안정판 범프 (임포트 구조 유지)
1. catalog 를 2.x 안정판으로 범프, `pnpm install`.
2. 컴파일 에러/브레이킹 체인지 흡수 (alpha.20 → stable 사이 API 변경은 릴리스 노트로 확인).
3. **게이트**: 기존 테스트 무수정 통과 — 특히 `rrweb-recorder.test.ts`(rrweb mock),
   `recorder.test.ts`(오케스트레이션), viewer 리플레이 테스트.

### Phase 2 — 분리 임포트 전환
1. `capture-core`: `rrweb` → `@rrweb/record` (의존성 교체 포함).
2. `viewer`: `rrweb` lazy import → `@rrweb/replay`.
3. viewer 인라인 에셋 재생성: `pnpm --filter @bugzar/viewer build:inline && node scripts/gen-viewer-asset.mjs`
   (sdk `pretest`/`prebuild` 훅이 자동 수행하지만 사이즈 비교를 위해 명시 실행).
4. **게이트** + export 스모크 (`export.test.ts`, `refactor-safety-net.test.tsx`).

### Phase 3 — 공식 network 플러그인 평가 (결정만, 전환은 별도 판단)
자체 `network-patch` 대비 비교표 작성. **비교 기준**: 요청/응답 body 캡처 여부,
redaction 훅 주입 가능 여부(`sanitizeHeaders`/`sanitizeNetworkBody` 상당), 바이트 예산(`capBody`),
XHR+fetch 커버리지, uninstall 안전성.
→ 하나라도 미달이면 **현상 유지가 기본값** (Bugzar의 이중 redaction은 핵심 차별점이라 양보 불가).
결정과 근거를 이 문서 하단에 추기한다.

## 완료 정의 (DoD)

- [ ] catalog가 rrweb 2.x 안정판을 가리킨다 (alpha 태그 잔존 0).
- [ ] `capture-core`는 `@rrweb/record` 만, `viewer`는 `@rrweb/replay` 만 의존한다
      (`grep -rn "from 'rrweb'" packages/*/src` 결과 0).
- [ ] 전체 게이트 green — **기존 테스트 수정 0건** (행동 보존 증명).
- [ ] `viewer-asset.generated.ts` 재생성 후 export 스모크 통과 + 생성된 self-contained HTML
      더블클릭 오프라인 재생 수동 스모크 1회 기록.
- [ ] 번들 사이즈 기록: 마이그레이션 전/후 sdk 코어 번들(gzip)과 viewer 인라인 에셋 크기를
      `scripts/check-bundle-size.mjs`(신규)로 측정해 이 문서에 표로 기록. **후 ≤ 전**이 목표,
      증가 시 사유 문서화 없이는 머지 불가.
- [ ] Phase 3 비교표와 결정(플러그인 채택/보류)이 이 문서에 기록됨.

## 테스트 전략

신규 동작이 없는 마이그레이션이므로 **기존 스위트가 곧 안전망**이다
(2026-07-04에 recorder/vitals-patch 오케스트레이션 테스트를 선제 보강 완료 — PR #14).
추가 산출물은 `scripts/check-bundle-size.mjs` 하나: 빌드 산출물 gzip 크기를 출력하고
예산 초과 시 exit 1 (예산 값은 Phase 2에서 측정 후 고정).

## 리스크

- alpha.20 → 2.x 사이 이벤트 스키마 변경 시 **기존 캡처 리포트 재생 호환성** 확인 필요:
  구버전으로 캡처된 HTML 리포트 1개를 픽스처로 보관하고 신버전 viewer로 열리는지 스모크.
- `rrweb-player`(viewer 의존)의 2.x 대응 버전 존재 여부 확인 — 없으면 viewer 쪽은 Phase 1에서 정지.
  → **해소됨**: rrweb-player 2.1.0 배포 확인 (2026-07-04). 실사용 임포트는 없어 catalog 버전만 정렬.

---

## 실행 기록 (2026-07-04)

### 번들 사이즈 — 마이그레이션 전(alpha.20) / 후(2.1.0 + 분리 임포트)

| 산출물 | 전 gzip | 후 gzip | 변화 |
|---|---|---|---|
| `sdk/dist/index.js` | 138,271 | 89,658 | **−35.2%** |
| `sdk/dist/index.cjs` | 138,914 | 90,301 | **−35.0%** |
| `sdk/dist/export.js` | 180,109 | 180,814 | +0.4% |
| `viewer/dist-inline/bugzar-viewer-inline.js` | 157,696 | 158,392 | +0.4% |

+0.4% 사유(문서화 의무 이행): export/viewer 인라인은 replay 엔진을 실제로 내장하므로 분리
임포트로 줄지 않으며, 2.1.0 안정판 replay 코드가 alpha.20보다 소폭 크다. 임베더블 SDK의
채택 결정 요인인 **코어 번들이 35% 감소**했으므로 목표 달성으로 판정.
예산은 `scripts/check-bundle-size.mjs`에 고정 (현 사이즈 + ~10% 헤드룸).

### Phase 3 결정 — 공식 network 플러그인: **보류 (현상 유지)**

| 기준 | Bugzar `network-patch` | 공식 플러그인 (2.1.0 타입 기준) |
|---|---|---|
| 요청/응답 body 캡처 | ✅ + FormData/Blob stringify | ✅ `recordBody` 옵션 |
| redaction | ✅ 기본 내장 (`sanitizeHeaders` + `sanitizeNetworkBody`, 키/JWT/PII) | △ `transformRequestFn` 훅에 직접 구현해야 함 |
| 바이트 예산 | ✅ `capBody` (요청별 + 세션 상한) | ❌ 없음 |
| fetch + XHR | ✅ | ✅ (`initiatorTypes`) |
| uninstall 안전성 | ✅ 라이브러리 스택 unwinding + 테스트 | 확인 불가 |
| **배포 상태** | 자체 코드 | **독립 npm 패키지 미출시** — 타입만 `@rrweb/types`에 존재, `@rrweb/rrweb-plugin-network-record` npm 부재 (2026-07-04 확인) |

결정: 이중 redaction은 Bugzar의 핵심 차별점이라 기본 미내장인 플러그인으로의 전환은
이득(코드 삭제) 대비 리스크(redaction 회귀)가 크고, 무엇보다 1st-party 패키지가 npm에 없다.
**재평가 조건**: ① 공식 플러그인 npm 출시 ② 바이트 예산 옵션 추가. 둘 다 충족 시 재검토.

### 오프라인 리플레이 스모크 (2026-07-04)

빌드된 `dist/export.js`(2.1.0 replay 내장)의 `exportReportHtml`로 샘플 리포트 HTML 생성 →
정적 서빙으로 열어 확인: 진단 바(URL·에러 칩·Copy for AI), rrweb Replayer iframe에 캡처 DOM
렌더, Console/Network/Resources/System Info 탭 정상, **브라우저 콘솔 에러 0**. 통과.
