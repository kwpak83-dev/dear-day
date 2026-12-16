import DearDayLogo from "./dearday-logo";

export const accountNoticeButtonStyle = {
  display: "inline-block", background: "#79634f", color: "white", padding: "13px 28px", borderRadius: 10,
};

export default function AccountNotice({ title, children, homeLink }) {
  return (
    <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24, textAlign: "center" }}>
      <div>
        <DearDayLogo />
        <h1 style={{ margin: "24px auto 32px", fontSize: "clamp(19px, 4vw, 26px)", lineHeight: 1.65, wordBreak: "keep-all" }}>
          {title}
        </h1>
        {children}
        {homeLink ?? <a href="/" style={accountNoticeButtonStyle}>디어데이 홈으로</a>}
      </div>
    </main>
  );
}
