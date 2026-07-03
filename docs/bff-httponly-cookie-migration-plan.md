# BFF / HttpOnly 쿠키 마이그레이션 구현계획 (v2)

> 목표: Atlassian OAuth 토큰(access + refresh)을 **브라우저 JS에서 완전히 제거**하고 백엔드(Cloudflare Worker)가 서버측 세션 + HttpOnly 쿠키로 관리하는 BFF(Backend-for-Frontend) 패턴 전환.
> 범위: `bugzar`(SDK) + `bugzar-backend`(Worker) **양쪽 동시**.
> 배경: 보안 이슈 #2의 완전 해결책. PR #11(refresh token in-memory)은 blast-radius만 줄인 중간 단계였고 이 계획이 후속 "완전한 BFF".
> **v2 변경점**: deep research(IETF draft-26·CHIPS·DPoP·Cloudflare 1차 출처, 24/25 claim 3-0 검증)로 §2·§3·§6·§7 재작성. 핵심 반전 2개 — (1) 서드파티 쿠키는 Chrome이 **폐기 철회**(2025-04)했으나 Safari/Firefox는 여전히 차단/분할 → 쿠키 전달은 **배포 형태에 종속**, (2) 임베드 위젯이라 **CHIPS partitioned cookie 또는 same-site 서브도메인 배포**가 load-bearing.

## 0. 확정된 제품 결정 (2026-07-03)
1. **배포 형태 = 둘 다 지원**: 단일 쿠키 config(§3)로 same-site(A)·cross-site(B) 모두 커버. 문서엔 배포 A를 권장 프로덕션으로 안내. Safari/3P차단 시 §5 in-memory 폴백 유지.
2. **replay origin 분리 = 이번 범위 제외**: §4.5 Origin allowlist + CSRF 게이트로 방어. origin 분리(§6-1 근본완화·제품결정 D)는 별도 후속 아님 — 게이트로 충분하다고 판단, 트래킹 안 함.
3. **세션 가정 = 기본값 수용**: 호스트 간 세션 공유 불필요(CHIPS 호스트별 격리 OK) + 즉시 revocation 불필요(KV eventual ~60s 수용). → KV 채택, Durable Objects 불필요.

## 0.1 구현 완료 (2026-07-03) & v2 설계 대비 편차
양쪽 레포 구현·테스트 green: **backend 209 · shared 124 · capture-core 53 · viewer 145 · sdk 128**, 양쪽 build exit 0, tsc/biome clean. *커밋은 사용자 요청 시.*

구현하며 v2 설계를 3곳에서 개선:
1. **CSRF: double-submit 토큰 → `Sec-Fetch-Site` + Origin 게이트.** 토큰은 페이지 리로드 시 JS 메모리와 함께 소실돼 "리로드 후 세션 유지"라는 BFF 목표를 깨뜨림. `Sec-Fetch-Site: same-origin` 거부(replay 페이지 정확 차단; 브라우저 forbidden 헤더라 스푸핑 불가) + Origin allowlist로 대체 — 리로드 안전, OWASP/IETF 인정 방식, SDK도 토큰 추적 불필요. (`config.ts cookieRequestAllowed`)
2. **`/oauth/probe` 신규 (pre-OAuth 쿠키 능력 탐지).** cookie/header 모드를 **일회용 auth code 소비 전에** 결정 → spent-code 문제·이중 로그인 회피. 세션 쿠키와 동일 속성이라 정확히 예측.
3. **프록시 함수 self-authenticating (`getToken` 제거).** `ensureSession` 티켓 대신 `jiraFetch`가 내부 인증(cookie: `credentials:include` / header 폴백: 내부 토큰 부착·refresh) → 소비자(`usePublish`/`useEpicSearch`)에서 토큰 개념 완전 소거.

**변경 파일**: backend — `session-store.ts`·`oauth-session.ts`(신규) + `jira-oauth.ts`·`config.ts`·`runtime.ts`·`worker.ts`·`wrangler.toml` + `oauth-session.test.ts`(신규). SDK — `oauth/atlassian.ts`·`oauth/use-atlassian-auth.ts`·`ReviewDrawer/{index,usePublish,useEpicSearch}` + 3 테스트 + README.

**배포 전 운영 작업**(코드 아님): `wrangler kv namespace create SESSIONS` → wrangler.toml `id` 치환, `ALLOWED_ORIGINS`에 호스트 앱 origin(쿠키 라우트 fail-closed), 프로덕션은 배포 A(same-site 서브도메인) 권장.

**미변경(의도)**: `/oauth/exchange`(레거시 헤더 경로) 유지 — 폴백 + 무중단 마이그레이션용. 쿠키 안정 후 제거 가능.

---

## 1. 현재 구조 (코드 조사)

### 백엔드 — stateless 토큰 프록시 (`bugzar-backend`)
- `POST /oauth/exchange` (jira-oauth.ts L39): client_secret 숨기고 Atlassian 토큰 교환 프록시. **토큰을 브라우저에 verbatim 반환**(L105). `authorization_code`·`refresh_token` grant 지원.
- `GET /oauth/callback` (L120): 팝업 랜딩. `postMessage({code,state}, '*')` — target origin `'*'`(L134).
- `GET /jira/oauth/resources`·`myself`·`epics` (L155/182/217): SDK가 매번 `X-Atlassian-Authorization: Bearer <token>`로 토큰 재전송. `getAtlassianToken`(L147)이 읽음. **origin 체크 없음**.
- `POST /jira/oauth/publish` (L269): 유일하게 `originAllowed` 게이트.
- 인프라(`wrangler.toml`): R2·AI·Cron만. **KV/Durable Object 없음**. `CORS_HEADERS`: `Access-Control-Allow-Origin: *`. **같은 origin에 `/r/:id` replay HTML 서빙**(`[assets]`), CSP `script-src 'self' 'unsafe-inline'` + `connect-src 'self'`. runtime.ts 주석: *"Worker sets no cookies, so executing this HTML on-origin has no session to steal"* → **쿠키 도입 시 이 전제 붕괴**.

### SDK — 토큰 보관·재부착 (`bugzar`)
- `atlassian.ts`: `saveSession`(L127, PR#11 이후 refresh는 in-memory·access는 localStorage 평문) / `loadSession`(L141) / `getValidAccessToken`(L204, 클라 refresh) / 프록시 4곳(L224~277)이 `X-Atlassian-Authorization` 부착.
- `use-atlassian-auth.ts`: `state`/`connect`/`getToken`/`disconnect` 노출. `getToken`을 `ReviewDrawer/usePublish.ts`·`useEpicSearch.ts`가 API 호출 전 호출.

---

## 2. 웹 리서치 결과 (deep research, 1차 출처 검증)

### 2.1 IETF 권고 — BFF가 최우선 (검증 3-0)
- **문서**: `draft-ietf-oauth-browser-based-apps` **draft-26**(2025-12-04). Intended status **Best Current Practice**, IESG 승인(2025-07-08), **RFC Ed 큐 대기 — 아직 RFC 아님**. draft-26의 만료일(2026-06-07)이 오늘(2026-07-03) 지났으나 만료가 RFC로 전환되진 않음. **섹션 번호는 최종 RFC에서 미세 변동 가능** → 확정 시 재확인.
- **패턴 우선순위(§6, "decreasing order of security")**: ① **BFF**(최상, *"strongly recommended for business applications, sensitive applications, and applications that handle personal data"* §6.1.4.3) → ② Token-Mediating Backend(BFF 불가 시에만, §6.2.4.4) → ③ 순수 브라우저 클라이언트(*"vulnerable to all attack scenarios"* §6.3). **민감 Jira 토큰 위젯 → BFF가 정답.**
- **BFF가 요구 충족 방식(§6.1)**: 토큰을 서버측 쿠키 세션에 보관, *"there are no tokens available to extract from the browser"*, *"no need for persistent token storage in the browser"*. HttpOnly가 기제 — JS는 `document.cookie`로 못 읽지만 브라우저가 fetch에 자동 부착.
- **⚠️ 잔존 위험(§5.1.4/6.1.4.1)**: BFF는 토큰 **절도**는 막지만 XSS의 **세션 라이딩**(BFF 통해 요청 대리)은 못 막음. → 우리 같은 origin replay HTML이 1급 위협인 이유(§6-1).

### 2.2 BFF 쿠키 규범 요구 (검증 3-0)
§6.1.3.2/6.1.3.3: **MUST** Secure · **MUST** HttpOnly · **SHOULD** SameSite=Strict · **SHOULD** `__Host-` prefix · **MUST** CSRF 방어. 서브도메인 takeover가 same-site라 CSRF 유발 가능 명시.
**⚠️ 긴장**: SHOULD `SameSite=Strict`는 cross-site CHIPS 임베드에 필요한 `SameSite=None`과 **양립 불가**. cross-site 위젯은 None+Partitioned을 택하고 **MUST CSRF 방어 + origin 검증에 더 의존**해야 함.

### 2.3 서드파티 쿠키 2026 현실 (검증 3-0)
- Chrome은 3P 쿠키 **폐기 철회**(2025-04, Privacy Sandbox 2025-10 종료). "2025 초 폐기 예정" 콘텐츠는 **stale**.
- 그러나 **Safari ITP·Firefox TCP는 여전히 cross-site 쿠키 기본 차단/분할**, Chrome도 사용자/시크릿 차단 가능. Duende: *"The BFF pattern operates within the same-site boundary. It does not provide token handling for cross-site embedded scenarios."*
- → **first-party BFF 쿠키는 위젯이 진짜 cross-site로 임베드되면 신뢰성 있게 전달 안 됨.** 배포 형태가 성패를 가름.

### 2.4 CHIPS partitioned cookie — cross-site 임베드의 유일 통로 (검증 3-0)
- **레시피**: `__Host-bugzar_sid=…; Secure; HttpOnly; SameSite=None; Partitioned`. Secure는 Partitioned에 **필수(spec MUST)**, SameSite=None은 cross-site iframe 전달에 **기능상 필수**, `__Host-` 권장, HttpOnly 권장.
- **하드 제약**: partition key = **top-level site**(scheme+등록가능도메인). 같은 위젯이 **각 호스트 사이트마다 격리된 쿠키 항아리** → 호스트 간 세션 공유 불가. (한 호스트의 서브도메인끼리는 공유)
- → **우리 케이스엔 수용 가능**: 각 호스트 앱의 리뷰어가 독립적으로 Jira 연결하는 게 이미 제품 모델. 호스트 간 세션 공유 요구 없음.

### 2.5 대안 아키텍처 — 채택 안 함 (검증 3-0)
- **Service Worker 토큰 프록시**: draft **§7.4 "Discouraged and Deprecated"**. 직접 읽기는 막아도 세션 라이딩 못 막음, *"does not provide meaningful security benefits"*.
- **DPoP(RFC 9449)**: 토큰 sender-constrain하나 **in-context 코드 실행(XSS) 방어 못 함** — 온라인이면 새 proof 발급 가능(§11.4). BFF 대체 불가, 잘해야 defense-in-depth. ("non-extractable key가 절도 무력화" 주장은 **1-2로 반박됨**.)

### 2.6 Cloudflare 저장소 (검증 3-0)
- **KV 권장**(공식 docs: 세션·credential 저장에 KV 추천, read-optimized·저비용). **eventual consistency ~60s 전파** — 즉시 revocation엔 제약. KV **~1 write/sec-per-key** 한도 → 세션은 refresh 시(≈시간당)만 쓰므로 OK, **매 요청 write 금지**.
- **강한 일관성/즉시 revocation 필요 시 Durable Objects**.

---

## 3. 목표 아키텍처

```
[현재] 브라우저 토큰 보관 ──X-Atlassian-Authorization──▶ Worker ──▶ Atlassian
[목표] 브라우저는 opaque sid 쿠키만(HttpOnly) + CSRF 토큰(JS 메모리)
       Worker가 KV 세션에 토큰 보관 + 서버측 refresh ──▶ Atlassian
```

- **세션 저장**: KV `SESSIONS`. `sess:<sid>` → `{accessToken, refreshToken, expiresAt, cloudId?, ...}`, TTL≈refresh 수명(90일). 매 요청 write 금지(§2.6).
- **쿠키(단일 config, 어디서나 동작)**: `__Host-bugzar_sid=<uuid>; Secure; HttpOnly; SameSite=None; Partitioned; Path=/; Max-Age=…`
  - SameSite=None+Partitioned: cross-site 임베드(CHIPS)에서 동작 + same-site 배포에서도 정상 전달.
  - SameSite=Strict의 CSRF 보호를 포기하는 대신 **명시적 CSRF 방어를 load-bearing으로**(§4.5) — 어차피 같은 origin replay 때문에 SameSite만으론 부족하므로 손해 없음.
- **CSRF 토큰(double-submit)**: `/oauth/session`이 sid 쿠키와 **별개로** JSON body에 `csrf` 랜덤값 반환 → SDK가 JS 메모리 보관 → 모든 변경 요청에 `X-Bugzar-CSRF` 헤더로 전송. replay 페이지는 이 값을 모름.

---

## 4. 백엔드 변경 (`bugzar-backend`)

### 4.1 인프라
- `wrangler.toml`: `[[kv_namespaces]] binding="SESSIONS"`. `Env`(runtime.ts)에 `SESSIONS: KVNamespace`.

### 4.2 신규 모듈 `oauth-session.ts` + 라우트(worker.ts L783 근처)
- `POST /oauth/session` — 교환 로직 재사용, 토큰을 응답에 넣지 않고: ① `sid=crypto.randomUUID()` ② `KV.put('sess:'+sid, {tokens...}, {expirationTtl})` ③ Set-Cookie(§3 레시피) ④ body `{ok:true, csrf}`.
- `GET /oauth/me` — 쿠키→KV → `{connected, site?, profile?}`(연결 진실원).
- `POST /oauth/logout` — CSRF 검증 → KV 삭제 + `Max-Age=0` 쿠키 + (선택) Atlassian revoke.

### 4.3 프록시 라우트 개조 (jira-oauth.ts)
- `getAtlassianToken`(L147) → `getSessionToken(req, env)`: 쿠키 sid→KV 조회, `expiresAt-60s` 지나면 **Worker 내부 refresh** 후 KV 갱신, access token 반환.
- `resources`/`myself`/`epics`/`publish`: 토큰 취득부만 교체.
- **마이그레이션**: 헤더 경로(`X-Atlassian-Authorization`) fallback 유지 → 무중단 롤아웃.

### 4.4 CORS (runtime.ts) — **필수**
와일드카드 → **origin echo**: `ALLOWED_ORIGINS` 통과 시 `Access-Control-Allow-Origin: <Origin>` + `Access-Control-Allow-Credentials: true` + `Vary: Origin`. `Allow-Headers`에 `X-Bugzar-CSRF` 추가. OPTIONS preflight 동일. 쿠키 모드에선 `ALLOWED_ORIGINS` **필수(fail-closed)**.

### 4.5 같은 origin replay CSRF 방어 (§6-1) — **필수·load-bearing**
쿠키 세션 라우트 전부에 **2중 게이트**:
1. **Origin allowlist**(현재 resources/myself/epics엔 없음): 정상 SDK 요청 `Origin: https://app.customer.com`(allowlist) vs replay 페이지 요청 `Origin: https://<worker>`(**미allowlist → 거부**). 이 하나로 replay-page CSRF 차단.
2. **CSRF 토큰**(`X-Bugzar-CSRF`, 세션의 csrf와 상수시간 비교): replay 페이지는 토큰 모름. Origin이 스푸핑돼도 방어.
- 보강: `Sec-Fetch-Site: same-origin` 요청 거부(정상 위젯 호출은 cross-site).

---

## 5. SDK 변경 (`bugzar`)

`atlassian.ts`:
- `exchange()` → `POST /oauth/session`(응답 `csrf` 메모리 보관). 프록시 fetch 4곳에 `credentials:'include'` + `X-Bugzar-CSRF`. `X-Atlassian-Authorization` 제거.
- `getValidAccessToken`·`refresh`·`inMemoryRefreshToken`·`toTokens` **삭제**(refresh=서버 일).
- localStorage `bugzar:atlassian`엔 **비밀 아닌 UI 캐시**(`{site,profile}`)만. 연결 진실은 `GET /oauth/me`.
- `clearSession` → `POST /oauth/logout` + 캐시 삭제.

`use-atlassian-auth.ts`(§7-5 결정):
- `getToken` 시그니처 유지 어려움(토큰이 클라에 없음). **택 (A)**: `getToken`을 `ensureSession(): Promise<boolean>`로 바꾸고 소비자(`usePublish`/`useEpicSearch`)는 토큰 부착 대신 `credentials:'include'`로 직접 호출. 드로어 3파일 소폭 변경.

**Safari/3P차단 fallback**: connect 후 `GET /oauth/me`가 `connected:false`(쿠키 미저장)면 → **PR #11 in-memory 헤더 모드로 폴백**(기존 코드 경로 capability flag 뒤로 보존). 무중단.

---

## 6. 제약 & 리스크 (리서치 반영)

### 6-1. ⚠️ 같은 origin replay HTML (최중요, §2.1 잔존위험)
BFF는 토큰 절도는 막아도 세션 라이딩은 못 막음. `/r/:id` replay(`unsafe-inline`)가 same-origin `POST /jira/oauth/publish`를 쿠키 자동부착으로 호출 가능. **방어 §4.5(Origin+CSRF 2중)**. **근본 완화(권장, open Q)**: replay HTML을 **세션 쿠키와 다른 origin**에서 서빙(custom domain `api.…`/`r.…` 분리) → replay가 세션 쿠키 자체를 못 보냄. + 여력 되면 replay CSP에서 `unsafe-inline` 제거.

### 6-2. ⚠️ 서드파티 쿠키 = 배포 형태 종속 (§2.3/2.4)
| 배포 | 쿠키 동작 |
|---|---|
| **A. same-site 서브도메인**(`bugzar.customer.com` ↔ `app.customer.com`) | first-party. 3P 차단 무관, **전 브라우저 정상**. **권장 프로덕션 배포** |
| **B. cross-site**(`*.workers.dev` ↔ `app.customer.com`) | 3P 쿠키. CHIPS(`Partitioned`)로 **Chrome 동작**, **Safari 제한적/차단**, Firefox 분할. 호스트별 세션 격리 |
- 단일 쿠키 config(§3)가 A·B 모두 커버. **B에서 Safari 실패 시 §5 fallback**.
- 문서화 필수: 보안 최상은 배포 A. 고객 온보딩에 "위젯 도메인을 앱과 same-site 서브도메인으로" 안내.

### 6-3. 멀티탭/동시 refresh (§2.6 KV 1 write/sec-per-key)
Atlassian rotating refresh token + KV write 경합 → 한 탭 401 가능. 세션 만료 취급 후 재연결로 수용. 개선: Durable Object 락(필요 시).

### 6-4. Revocation 지연 (§2.6)
KV eventual ~60s. disconnect/logout가 즉시 전역 반영 안 될 수 있음. Jira 토큰엔 대개 수용 가능. 즉시성 필수면 Durable Objects(비용↑).

### 6-5. 기타
callback `postMessage(...,'*')`(L134): PKCE라 code 단독 유출 무해하나 이참에 target origin 좁히기.

---

## 7. 열린 질문 → 리서치 답 + 남은 제품 결정

1. **표준 현황**: draft-26 BCP, **RFC 아직 아님**(§2.1). 섹션 번호 최종본에서 변동 가능 — 확정 시 재확인. → BFF 진행 확정.
2. **서드파티 쿠키/CHIPS**: Chrome 폐기 철회했으나 Safari/Firefox 차단 유지. CHIPS로 cross-site 임베드 세션 유지 **가능하나 호스트별 격리**(§2.4). → **제품 결정 A**: 호스트 간 세션 공유 불필요 확인? (현 모델상 불필요로 가정)
3. **대안(SW/DPoP)**: 전부 XSS 방어 못 해 BFF 대체 불가(§2.5). → BFF 단독.
4. **KV vs DO**: KV 채택, ~60s revocation 지연 수용(§2.6). → **제품 결정 B**: 즉시 revocation 필요? (불필요로 가정, KV)
5. **훅 API**: `getToken`→`ensureSession` 리팩터(§5 택 A). 드로어 3파일 변경.
6. **배포 형태**: → **제품 결정 C(가장 중요)**: same-site 서브도메인(A)을 프로덕션 표준으로? 아니면 `*.workers.dev`(B) + Safari fallback 감수?
7. **replay origin 분리**: → **제품 결정 D**: `/r/:id`를 API와 다른 origin으로 분리 가능?(§6-1 근본 완화) 별도 작업이므로 이번 범위 포함/분리 결정.

---

## 8. 권고 & 구현 순서

**권고**: BFF는 IETF 최우선 패턴이자 토큰을 JS에서 완전 제거하는 유일한 방법(§2.1). 진행 가치 확실. 단 **cross-site 쿠키 현실(§6-2) 때문에 배포 형태 결정(C)이 선행**돼야 하고, **replay origin(D)이 세션과 같으면 §4.5 방어가 반드시 함께 가야** 함.

**구현 순서**(양쪽 병렬, 무중단):
1. **백엔드 기반**(mode-agnostic): KV 바인딩 + `oauth-session.ts`(`/oauth/session`·`/oauth/me`·`/oauth/logout`) + 서버측 refresh. 헤더 경로 유지.
2. **백엔드 방어**: CORS origin-echo(§4.4) + 세션 라우트 Origin+CSRF 2중 게이트(§4.5).
3. **SDK**: `credentials:'include'`+CSRF 배선, refresh 로직 삭제, 훅 `ensureSession` 리팩터, `/oauth/me` fallback.
4. **정리**: 헤더 경로 제거(쿠키 안정 확인 후), 문서화(배포 A 안내), PR #11 fallback은 capability flag로 잔존.

각 단계 후 `pnpm -r test`·`pnpm -r build` green 유지. 백엔드는 `vitest`(oauth-session.test.ts 신규), SDK는 atlassian/use-atlassian-auth 테스트 갱신.
