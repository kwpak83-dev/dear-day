import { LegalContent } from "../../components/legal-content";
export const metadata = { title: "개인정보 처리방침 | DearDay" };
export default async function PrivacyPage({ searchParams }) {
  const params = await searchParams;
  const fromCollection = params?.from === "templates";
  const backHref = fromCollection ? "/templates" : "/";
  return <main style={{ maxWidth: 760, margin: "0 auto", padding: "20px 24px 48px", lineHeight: 1.8, fontFamily: "system-ui, sans-serif", wordBreak: "keep-all", overflowWrap: "break-word" }}>
    <div style={{ position: "sticky", top: 0, zIndex: 10, background: "#fffaf5", padding: "12px 0", margin: "0 0 18px" }}>
      <a href={backHref} style={{ display: "inline-flex", alignItems: "center", minHeight: 44, padding: "0 14px", border: "1px solid #d7c8bd", borderRadius: 9, color: "#533d34", textDecoration: "none", fontSize: 15 }}>{fromCollection ? "← 디자인 컬렉션으로 돌아가기" : "← 홈으로 돌아가기"}</a>
    </div>
    <a href="/">DearDay</a><h1 style={{ fontFamily: "inherit", fontSize: "clamp(24px, 5vw, 32px)", lineHeight: 1.4, margin: "16px 0 24px", wordBreak: "keep-all" }}>개인정보 수집·이용 안내 및 처리방침</h1>
    <LegalContent type="privacy" />
  </main>;
}
