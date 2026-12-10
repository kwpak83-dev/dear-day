# 스마트스토어 연동 1차 분석 및 주문 진단

2026-12-10 · dev 소스와 마이그레이션 기준. 운영 DB 스키마 적용 상태나 배포 코드와 동일하다고 가정하지 않았다.

## 구현 현황

| 구분 | 상태 | 근거 |
| --- | --- | --- |
| 네이버 로그인·동의 | 구현 완료 | `app/api/auth/naver/route.js`, `app/api/auth/naver/callback/route.js`. OAuth state 검증, 네이버 ID 기반 합성 이메일로 Supabase Auth 사용자 생성·로그인, 동의 기록 저장. 네이버 제공 이름·닉네임·실제 이메일·정규화한 전화번호는 `user_metadata`에 기록한다. |
| 회원 조회·연락처 변경 | 부분 구현 | `app/my-profile/page.js`의 `saveMobile`은 숫자 정규화·형식 검증 후 Auth 메타데이터를 갱신한다. `202609090001_initial_event_platform.sql`의 `profiles`와 Auth 메타데이터를 구분한다. 네이버 계정 기반 중복 처리와 별도로 이름·전화 조합의 DB 유일성 및 전화 소유 확인은 미확인이다. |
| 관리자 권한 | 구현 완료 | `app/api/admin/credits/route.js`의 `context`는 세션 및 `is_admin` RPC를 검증한다. 지급·회수는 `DEARDAY_SUPER_ADMIN_IDS`에 포함된 사용자만 가능하다. 리뷰 이벤트 알파테스터 서버 제한은 후속 요구사항이며 일반 계정으로 구매 기능에 접근 가능한지는 별도 검증한다. |
| 이용권 잔액·내역 | 구현 완료 | `app/api/credits/route.js`, `components/credit-balance.js`, `app/my-profile/page.js`. 잔액은 만료되지 않은 `credit_grants.remaining`의 합으로 계산한다. 별도 지갑 테이블을 전제로 삼지 않는다. |
| 수동 지급·회수·감사 | 구현 완료 | `app/admin/credits/page.js`, `app/api/admin/credits/route.js`, `202611110004_manual_credits.sql`. `credit_issue_admin` 및 `credit_revoke_admin`이 `credit_grants`, `credit_ledger`, `credit_admin_audit`를 갱신한다. 회수는 지정 묶음의 잔여분을 잠그고 처리한다. |
| 최초 발행 및 차감 | 구현 완료 | `app/api/events/route.js` → `credit_publish_invitation`. 이벤트·지급 묶음 잠금, 만료일이 빠른 유효 묶음 우선 소비, 발행과 차감·원장 기록을 같은 DB 트랜잭션으로 처리한다. 이벤트당 spend 부분 유일 인덱스가 있다. |
| 구매 진입점 | 부분 구현 | `lib/smartstore-config.js`의 `openSmartstorePurchase`는 `NEXT_PUBLIC_SMARTSTORE_PRODUCT_URL`을 검증해 새 탭으로 연다. 편집기·잔액 카드 및 마이페이지, `app/templates/[key]/page.js`, 모바일 메뉴가 공통 경로를 사용한다. URL 미설정 시 안내한다. 유형별 설정, 클릭 연계 저장·실패 차단, 구매 복귀 감지·자동 잔액 갱신은 미구현이다. |
| 상품·주문 동기화 | 미구현 | 진단 CLI와 과거 인프라 검증만 있다. 상품·옵션 매핑, 주문 귀속, 자동 지급·자동 회수, 주문 및 리뷰 통합 관리 스키마·화면은 이번 범위 밖이다. |
| 문의 증빙·관리 | 재사용 가능 | `lib/prepare-inquiry-photo.js`, `lib/inquiry-attachments.js`, `app/api/inquiries/route.js`, `app/api/admin/inquiries/route.js`, `app/manage-inquiries/page.js`. 사진 축소·WebP, 비공개 `inquiry-attachments`, 120초 서명 URL, 권한·목록/검색 패턴을 참고한다. 리뷰 신청자·관리자 전용 접근과 증빙 보존 정책은 따로 설계한다. |

앞선 요구사항의 26/26.2.1·28·30·32·33.3~33.5를 대조했다. 28장은 수동 지급의 현재 기반, 30·32·33장은 후속 자동화 요구사항이다. 증정분 유효기간과 회원별 참여 횟수는 협의 사항으로 남긴다.

## 실제 API 관측

기존 로컬 자격증명·Fixie HTTPS 경유. curl의 프록시 및 대상 서버 인증서 검증을 유지했다. 한 실행에서 발급한 토큰을 모든 조회에 재사용했다. 재시도나 직접 연결 대체는 없다.

| 요청 | 최종 결과 | 시간 |
| --- | --- | ---: |
| 인증 토큰 | HTTP 200 | 1,965 ms |
| 채널번호 지정 상품 검색 | HTTP 200 | 2,055 ms |
| 채널 상품 상세 | HTTP 200 | 2,472 ms |
| 최근 약 20분 변경 상품주문 | HTTP 200, 응답에 data 미포함, 후보 0건 | 2,353 ms |

최종 실행은 4회, 최초 일시 포맷 오류와 빈 응답 구조 확인을 포함한 진단 전체는 12회. 판매 상품명은 디어데이 모바일 청첩장 결혼식 웨딩 초대장, 채널 **13937555125**, 원상품 **13875537091**, 판매자 관리 코드 **DD-WEDDING-001**. 목록·상세 판매가 1,000원, 목록 할인가 1,000원, 재고 9,999, 판매 상태 `SALE`, 채널 전시 상태 `SUSPENSION`. 상세의 배송 정보 객체 없음, 단독·조합·직접입력 옵션 0개. 일반 고객 결제 화면의 진입 가능 여부, 14,900원 정식 가격, 주문 상세 권한과 실제 필드는 미검증이다. 두 번째 Fixie 송신 IP 및 프록시 한도 초과 동작도 이번에 확인하지 않았다.

공식 문서 기준으로 주문번호는 주문 묶음, 상품주문번호는 상품 행 조회·멱등성에 쓰는 별도 식별자다. 변경 목록은 변경 일시·상태와 상품주문번호를 제공하며 상품 식별·개인정보는 상세에서 확인해야 한다. 상품 정보에 배송 객체가 없어도 주문의 수취 정보가 어떤 필드로 제공되는지는 실제 응답 확인이 필요하다.

| 실제 주문에서 확인할 항목 | 진단 대상 |
| --- | --- |
| 주문번호·상품주문번호, 원상품·채널·판매자 코드, 상품명 | 주문 ID는 로컬 내 비교용 HMAC 참조로만 출력. 상품 식별이 검증된 행만 채택 |
| 옵션·수량·가격·할인·실결제 및 부분 취소 | 옵션과 직접입력은 존재 여부·HMAC만 출력. 기본·초기·잔여 수량과 금액, 판매자 부담 할인 등 허용 필드만 표시 |
| 주문자와 수신자 이름·전화·이메일 | `order.ordererName/ordererTel`, `productOrder.shippingAddress.name/tel1` 등 후보의 존재·마스킹 및 비교 결과만 출력. 이메일·배송 없음 상품에서의 실제 반환은 미검증 |
| 결제·구매확정·변경·취소·환불 | 변경 목록과 상세의 주문·클레임 키, 시각, 상태, 허용된 금액·수량 비교 |
| 리뷰 | 확인한 공개 주문 API에 리뷰 본문 조회 또는 리뷰 작성 증명 필드가 확인되지 않았다. 정산의 리뷰 관련 분류를 후기 증명으로 사용하지 않는다. 판매자센터 확인을 기본 설계 후보로 두고 실제 정책과 접근권한을 별도 확인한다. |

공식 자료 — [상품 검색](https://apicenter.commerce.naver.com/docs/commerce-api/current/search-product) · [채널 상품 조회](https://apicenter.commerce.naver.com/docs/commerce-api/current/read-channel-product-1-product) · [변경 상품 주문](https://apicenter.commerce.naver.com/docs/commerce-api/current/seller-get-last-changed-status-pay-order-seller) · [주문 상세](https://apicenter.commerce.naver.com/docs/commerce-api/current/seller-get-product-orders-pay-order-seller)

## 로컬 도구 실행

저장소 루트, Node 24 및 curl 기준. 기존 `.env.local`을 읽는다. 의존성은 Git 추적에서 제외되는 경로에만 설치한다.

```powershell
npm install --prefix node_modules/.commerce-diagnostics bcryptjs@3.0.3 --no-audit --no-fund
node --env-file=.env.local scripts/smartstore-diagnostics.mjs product
node --env-file=.env.local scripts/smartstore-diagnostics.mjs scan --from "<시작 ISO 시각 +09:00>" --to "<종료 ISO 시각 +09:00>"
node --env-file=.env.local scripts/smartstore-diagnostics.mjs order --id "<상품주문번호>"
node --env-file=.env.local scripts/smartstore-diagnostics.mjs order --id "<상품주문번호>" --compare "<앞 단계의 snapshot 파일명>"
```

- 상품주문번호를 알고 있으면 `order`를 우선 사용한다. 실제 번호를 공용 채팅이나 문서에 게시하지 않는다. `scan`은 최대 24시간·50후보·1페이지로 제한하며 `hasMore: true`이면 기간을 좁혀 확인한다. 변경 목록은 판매자 범위 응답이므로 메모리에서만 상세 후보를 조회하고 디어데이 상품 외 행은 출력·저장하지 않는다.
- 호출 수와 시간, HTTP 상태 및 오류 범주를 출력한다. 상태 변경 요청은 없다. 상품 검색과 주문 상세는 공식 조회용 POST다.
- 마스킹 스냅샷은 `node_modules/.commerce-diagnostics/snapshots/`에 저장된다. 응답 원문, 전화번호·이메일·주소 및 토큰은 쓰지 않는다. `--compare`는 기존 스냅샷과 같은 상품주문 참조의 변경 경로를 보여준다. 자격증명 교체 전후의 HMAC 참조는 달라진다.

## 실제 구매 및 후속 개발

### 구매 링크 테스트 설정

- 로컬 실행 환경에 서버 전용 `SMARTSTORE_PRODUCT_URL=https://smartstore.naver.com/deardayinvite/products/13937555125`와 `DEARDAY_SMARTSTORE_TEST_USER_IDS=<일반 테스트 회원의 Supabase Auth UUID>`를 설정한다. 복수 회원은 쉼표로 구분한다. 기존 Supabase URL과 publishable key를 사용한다. 운영 환경은 이번 단계에서 설정하지 않는다.
- 추후 승인된 Vercel 테스트 환경에도 해당 두 서버 전용 변수를 설정한다. 기존 `NEXT_PUBLIC_SMARTSTORE_PRODUCT_URL`은 이번 테스트 경로에서 읽지 않는다. URL이나 허용 ID가 빠지면 구매 준비 중 상태다.
- 별도의 기존 알파테스터 권한 구현은 발견되지 않았다. 관리자 지급용 권한과 분리해 `/api/smartstore/purchase`에서 Supabase 세션을 검증하고 등록된 UUID에만 링크를 제공한다. 이 제한은 디어데이의 링크 제공에 적용된다. 스마트스토어 상품 페이지의 공개·결제 가능 여부는 판매자센터에서 관리한다.
- 공통 구매 함수는 새 탭을 사용한다. 편집기 구매 전 미저장 안내가 표시되며 필요하면 사용자가 직접 저장한다. 클릭은 주문·이용권을 변경하지 않는다.

1. **A 정상 구매.** 기존 일반 회원으로 로그인해 초대장을 제작·저장한다. 판매자센터에서 전시/구매 가능 상태와 구매 화면 1,000원을 확인한 뒤 사용자가 결제한다. 결제 시각을 기준으로 즉시 상세를 조회해 주문자·수신자·마스킹·상품 및 상태를 확인한다. 구매확정 후 다시 조회한다. 자동 지급·최초 발행·리뷰 승인 검증은 해당 기능 구현 이후 진행한다.
2. **B 취소·환불.** 별도 주문 결제 직후, 취소 요청 직후, 사용자 또는 판매자센터 환불 완료 후 상세를 비교한다. 발행에 사용하지 않은 구매분으로 검증하고 이용권 회수 실증은 후속 구현 단계에서 진행한다.
3. **C 선구매.** 스마트스토어 선구매 후 회원가입과 미귀속 주문 처리를 검증한다. 별도 구매·회원 계정이 필요한 경우 협의한다.
4. **D 반복/경합.** 반복·동시 조회, 중복 복귀, 귀속 충돌, 가격 변경 전후, 부분 취소/환불은 격리 DB 테스트에 우선 적용한다. 실제 공개 리뷰 작성은 네이버 정책 확인 후 진행한다.

**매칭.** 네이버 로그인 ID와 주문의 식별값이 같은 체계라는 근거가 없다. 현재 회원 전화번호는 사용자가 수정할 수 있어 주문자나 수신자의 정규화한 이름·전화 일치만으로 소유권을 인정할 수 없다. 주문자와 수신자를 분리해 후보만 찾고, 실제 제공된 식별값과 그 권한 범위를 확인한 뒤 선구매·대리구매·번호 변경·복수 후보·이미 귀속을 분리한다. 강한 소유 근거가 없는 주문은 관리자 검증으로 보낸다. 주문별 유일 귀속과 지급의 원자성은 DB에서 강제한다.

| 단계 | 범위 |
| --- | --- |
| 2차 | 공통 서버 API, 상품·옵션·URL 설정, 주문 상태/가격 스냅샷, 검증된 귀속·선구매, 주문 행 단위 원자적 적립, 편집기 구매 전 저장·복귀 후 서버 잔액 갱신, 관리자 주문 화면 |
| 3차 | 취소·환불 동기화, 해당 주문의 미사용분 회수, 부분 환불·사용 완료 예외, 누락 복구·재시도·운영 감사 |
| 4차 | 대상 구매 선택과 발행·구매확정 확인, 증빙 및 상태 화면, 관리자 개별/일괄 지급, 보상 중복 방지·환불 시 회수, 배너 |
| 5차 | PGlite/격리 PostgreSQL 통합, 권한 및 동시성 회귀, 실제 결제·발행·환불, PC·Android·iOS 복귀, 승인 후 배포 준비 |

기존 지급 묶음/원장/감사와 발행 RPC를 재사용한다. 주문·리뷰 전용 트랜잭션에서 주문 식별자에 대한 DB 유일성, 지급 출처 및 환불 대상 묶음 연결을 추가하고 관리자 수동 지급 RPC에 외부 주문을 억지로 끼워 넣지 않는다. DEV와 MAIN이 공유하는 운영 DB에서는 가상 주문·지급 검증을 실행하지 않는다.

