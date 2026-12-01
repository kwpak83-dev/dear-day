"use client";

export default function HeroEnglishNameFields({ roles, value, inherited, onChange }) {
  return roles.map(role => <div key={role} className="field-grid">
    {[["lastName", "성"], ["firstName", "이름"]].map(([field, title]) => {
      const label = (role === "groom" ? "신랑" : "신부") + " 영문 " + title;
      return <div key={field}><label className="form-field"><span>{label}</span>
        <input maxLength={80} value={value?.[role]?.[field] ?? ""} placeholder={inherited?.[role]?.[field] || undefined}
          onChange={event => onChange(role, field, event.target.value)} />
      </label>{inherited && Object.hasOwn(value?.[role] || {}, field) &&
        <button type="button" onClick={() => onChange(role, field, undefined)} aria-label={label + " 공통값 사용"}>공통값 사용</button>}
      </div>;
    })}
  </div>);
}
