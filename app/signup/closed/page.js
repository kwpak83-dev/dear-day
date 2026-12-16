import AccountNotice from "../../../components/account-notice";

export const metadata = { title: "회원가입 안내 | 디어데이", robots: { index: false } };

export default function SignupClosed() {
  return <AccountNotice title={<>디어데이는 현재 정식 오픈을 준비하고 있습니다. <br />곧 만나 뵙겠습니다!</>} />;
}
