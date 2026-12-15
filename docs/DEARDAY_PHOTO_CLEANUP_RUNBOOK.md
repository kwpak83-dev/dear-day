# 초대장 전용 사진 정리 운영 절차

## 적용 순서

1. 기존 업로드 예약, 삭제 감사·큐, Storage 쓰기 가드, 갤러리 썸네일 경로 마이그레이션과 `202611230001`, `202611230002` 적용을 확인한다. 이관 전 함수 정의와 기존 큐·감사 집계를 별도로 보관한다.
2. 별도 Supabase에서 [202611290001](../supabase/migrations/202611290001_event_photo_cleanup.sql)을 적용하고, 완료·보존·재시도·늦은 업로드 차단을 확인한다. 운영에서는 DB 마이그레이션을 앱 변경보다 먼저 반영한다. 신규 수동 삭제 응답의 `photo_only` 플래그가 있어야 앱이 즉시 워커를 호출한다.
3. Vercel Production에서 `RETENTION_SCHEMA_READY`, `RETENTION_STORAGE_DELETE_ENABLED`, `RETENTION_STORAGE_INVENTORY_VERIFIED` 및 전역 실행 시 `RETENTION_STORAGE_GLOBAL_ENABLED`를 확인한다. `RETENTION_STORAGE_CLEANUP_EVENT_ID`가 설정되면 일반 실행도 그 초대장으로 제한된다. `RETENTION_SCOPED_TEST_EVENT_ID`는 별도의 서명 토큰과 `testEventId`를 사용하는 테스트 요청에만 적용된다. 운영 옵션은 검토·승인 후 별도로 조정한다.
4. 기존 사진 Cron은 매일 00:50 KST다. 한 번에 최대 100개를 5개씩 처리하고, 처리 시간 예산을 넘긴 작업은 큐에 남긴다. 미처리·보존 누적이 계속 늘면 이용 가능한 Vercel 일정과 Storage 부하를 확인해 실행 빈도를 조정한다.

## 기존 삭제 건 복구

완료 감사에서 초대장 ID를 확인한다. 승인 후보마다 다음 SQL을 실행한다. 결과는 Storage 카탈로그 스냅샷이며, dry-run은 큐나 파일을 변경하지 않는다.

```sql
begin read only;
select set_config('request.jwt.claim.role', 'service_role', true);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.recover_deleted_invitation_photos('<검토할-event-uuid>'::uuid, false);
rollback;
```

각 결과의 `events`, `jobStatuses`, `previousFailures`, `storageRemaining`, `eligible`, `excluded`, `alreadyAbsent`, `estimatedBytes`를 검토한다. 여러 초대장은 승인 후보 UUID별 결과만 모아 합산한다. 레거시 파일을 전용 경로 사진과 합쳐 승인하지 않는다.

실행 승인 후 같은 UUID에 대해 새 트랜잭션에서 동일한 서비스 역할 컨텍스트를 사용해 두 번째 인수를 `true`로 바꾸고 커밋한다. 이 단계는 큐 등록·재개만 수행한다. Storage 워커는 기존 Cron 또는 기존 인증된 단일 초대장 실행으로 처리한다. 관리자 검증에서 실제 전용 폴더의 잔여 0, 미확정·보류 건수, 최종 상태를 확인한다. 이미 삭제한 사진은 복구할 수 없다.

## 문제 발생 시

운영 Cron 실행을 중지하거나 승인된 단일 초대장으로 범위를 제한한다. 마이그레이션 이전 함수 정의는 적용 전 `pg_get_functiondef`로 추출해 둔다. 롤백이 필요하면 앱을 먼저 이전 버전으로 되돌린 뒤, 수동 삭제·자동 최종화·claim·전용 경로 판정·업로드 차단 함수 정의와 권한을 복원한다. 복구 및 보류 집계 RPC가 남았는지 확인하고, 큐·감사 데이터와 적용 후 실제로 삭제된 파일은 되돌리거나 덮어쓰지 않는다. 이미 등록된 새 작업은 범위를 검토할 때까지 워커를 비활성 상태로 유지한다.
### 관리자 화면에서 보류 사진 재확인

삭제 로그 관리의 **보류 사진 재확인**은 선택 기간과 전체 누적을 나란히 표시한다. 파일 없음은 Storage가 객체 없음으로 응답한 경우에만 확인 완료로 표시한다. 오류나 시간 초과는 미확인으로 남긴다. 잔존 파일의 초대장에는 기존 복구 RPC를 모의 실행으로 호출해 안전 검토 결과를 표시한다.

재확인 결과는 조회 시점의 상태이며 기존 작업 기록이나 Cron 실행 이력에 덮어쓰지 않는다. 실제 정리 작업은 별도 승인 후 기존 절차로 실행한다.
