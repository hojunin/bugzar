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
