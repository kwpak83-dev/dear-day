import DearDayLogo from "../../../components/dearday-logo";

export const metadata = { title: "회원가입 안내 | 디어데이", robots: { index: false } };

export default function SignupClosed() {
  return (
    <main style={{ minHeight:"100dvh", display:"grid", placeItems:"center", padding:24, textAlign:"center" }}>
      <div>
        <DearDayLogo />
        <h1 style={{ margin:"24px auto 32px", fontSize:"clamp(19px, 4vw, 26px)", lineHeight:1.65, wordBreak:"keep-all" }}>
          디어데이는 현재 정식 오픈을 준비하고 있습니다. <br />곧 만나 뵙겠습니다!
        </h1>
        <a href="/" style={{ display:"inline-block", background:"#79634f", color:"white", padding:"13px 28px", borderRadius:10 }}>디어데이 홈으로</a>
      </div>
    </main>
  );
}
