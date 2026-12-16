import AccountNotice from "../../../components/account-notice";
import WithdrawalHomeLink from "./withdrawal-home-link";

export const metadata = { title: "회원탈퇴 접수 | 디어데이", robots: { index: false } };

export default function WithdrawalAccepted() {
  return (
    <AccountNotice title="회원탈퇴가 접수되었습니다." homeLink={<WithdrawalHomeLink />}>
      <p style={{ margin: "0 0 24px", lineHeight: 1.7 }}>그동안 디어데이를 이용해 주셔서 감사합니다.</p>
    </AccountNotice>
  );
}
