"use client";

import { useId } from "react";

export default function PhotoFilePicker({
  registered = false, count = 0, limit, multiple = false, uploading = false,
  disabled = false, onChange, accept, error, emptyAction = "사진 선택", "aria-label": label, "aria-describedby": describedBy,
}) {
  const statusId = useId();
  const errorId = useId();
  const action = uploading ? "업로드 중…" : multiple ? "사진 추가" : registered ? "사진 변경" : emptyAction;
  const status = multiple ? `${count} / ${limit}장 등록`
    : uploading ? "사진 처리 중" : registered ? "사진 등록 완료" : "등록된 사진 없음";

  return <span className="dd-photo-file-picker">
    <span className="dd-photo-file-control">
      <span className="dd-photo-file-action" aria-hidden="true">{action}</span>
      <input type="file" accept={accept} multiple={multiple} disabled={disabled || uploading} onChange={onChange}
        aria-label={label || action} aria-describedby={[describedBy, statusId, error && errorId].filter(Boolean).join(" ")} />
    </span>
    <span id={statusId} role="status" className={registered && !uploading && !multiple ? "dd-photo-file-registered" : undefined}>
      {registered && !uploading && !multiple && <span aria-hidden="true">✓ </span>}{status}
    </span>
    {error && <span id={errorId} className="dd-photo-file-error" role="alert">{error}</span>}
  </span>;
}
