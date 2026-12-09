import { BUSINESS_INFO as b } from "../lib/business-info";

export default function BusinessFooter({ fromCollection = false }) {
  return <footer aria-label="디어데이 사업자 정보" style={{ background: "#f8f7f5", color: "#665d55", borderTop: "1px solid #e6e0da", padding: "28px 20px", fontSize: 13, lineHeight: 1.8, overflowWrap: "anywhere", textAlign: "left" }}>
    <div style={{ maxWidth: 1100, margin: "0 auto" }}>
      <nav aria-label="서비스 정책 및 문의" style={{ display: "flex", flexWrap: "wrap", gap: "8px 20px", marginBottom: 14 }}>
        <a href={fromCollection ? "/terms?from=templates" : "/terms"}>이용약관</a><a href={fromCollection ? "/privacy?from=templates" : "/privacy"} style={{ fontWeight: 700 }}>개인정보처리방침</a><a href="/my-inquiries">문의하기</a>
      </nav>
      <div>상호: {b.name} | 대표자: {b.representative}</div>
      <div>사업자등록번호: {b.registrationNumber}</div>
      <div>사업장 소재지: {b.publicAddress}</div>
      <div>이메일: <a href={`mailto:${b.email}`}>{b.email}</a></div>
      {b.phone && <div>고객센터: {b.phone}</div>}
      {b.mailOrderNumber && <div>통신판매업 신고번호: {b.mailOrderNumber}</div>}
      <div>호스팅 서비스 제공자: {b.hostingProvider}</div>
      <div style={{ marginTop: 12 }}>Copyright © DearDay. All rights reserved.</div>
    </div>
  </footer>;
}
