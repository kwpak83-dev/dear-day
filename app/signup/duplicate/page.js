import DearDayLogo from "../../../components/dearday-logo";

export const metadata = { title: "회원가입 안내 | 디어데이", robots: { index: false } };

export default async function SignupNotice({ searchParams }) {
  const missing = (await searchParams).missing === "1";
  return (
    <main style={{ minHeight:"100dvh", display:"grid", placeItems:"center", padding:24, textAlign:"center", wordBreak:"keep-all" }}>
      <div>
        <DearDayLogo />
        <h1 style={{ margin:"24px auto 16px", fontSize:"clamp(19px, 4vw, 26px)" }}>
          {missing ? "회원정보 확인이 필요합니다." : "이미 가입된 회원입니다."}
        </h1>
        <p style={{ lineHeight:1.7, marginBottom:24 }}>{missing ? "네이버 계정의 이름과 휴대전화 번호를 확인한 후 다시 로그인해 주세요." :
          <>동일한 이름과 휴대전화 번호로 가입된 계정이 있습니다.<br />기존에 가입하신 네이버 계정으로 로그인해 주세요.</>}</p>
        <a href="/api/auth/naver" style={{ display:"inline-block", background:"#79634f", color:"white", padding:"13px 28px", borderRadius:10 }}>다시 로그인하기</a>
        <a href="/" style={{ display:"block", marginTop:18 }}>디어데이 홈으로 돌아가기</a>
      </div>
    </main>
  );
}
