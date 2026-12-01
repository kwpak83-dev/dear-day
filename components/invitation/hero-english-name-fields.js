"use client";

export default function HeroEnglishNameFields({ roles, value, inherited, onChange, creator = false }) {
  if (!roles.length) return null;
  return <>{creator && <p style={{ fontSize: 13, color: "#96734d", lineHeight: 1.5, margin: "12px 0 8px" }}>영문 이름이 포함된 표지 디자인을 선택하셨습니다. 영문 이름을 반드시 입력해 주세요.</p>}{roles.map(role => <div key={role} className="field-grid">
    {[["lastName", "성"], ["firstName", "이름"]].map(([field, title]) => {
      const label = (role === "groom" ? "신랑" : "신부") + " 영문 " + title;
      return <div key={field}><label className="form-field"><span>{label}</span>
        <input style={creator ? { fontSize: 14 } : undefined} maxLength={80} value={value?.[role]?.[field] ?? ""} placeholder={inherited?.[role]?.[field] || undefined}
          onChange={event => onChange(role, field, event.target.value)} />
      </label>{inherited && Object.hasOwn(value?.[role] || {}, field) &&
        <button type="button" onClick={() => onChange(role, field, undefined)} aria-label={label + " 공통값 사용"}>공통값 사용</button>}
      </div>;
    })}
  </div>)}</>;
}
