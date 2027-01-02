const diagnosticEndpoint = "/api/phone-diagnostics";
let panel;
let output;
let status;
let accessCheck;

function requested() {
  if (process.env.NEXT_PUBLIC_DEARDAY_PHONE_DIAGNOSTICS !== "true") return false;
  return document.cookie.split(";").some(value => value.trim() === "dd-phone-diagnostics-hint=1");
}

export function initializePurchaseDiagnostics() {
  if (!requested()) {
    panel?.remove();
    panel = null;
    return;
  }
  if (!panel) {
    panel = document.createElement("details");
    panel.id = "dd-purchase-diagnostics";
    panel.open = true;
    panel.style.cssText = "position:fixed;top:8px;left:8px;z-index:2147483647;max-width:calc(100vw - 16px);max-height:42vh;overflow:auto;background:#222;color:white;padding:8px;font:12px monospace";
    const heading = document.createElement("summary");
    heading.textContent = "구매 진단";
    status = document.createElement("div");
    status.setAttribute("role", "status");
    output = document.createElement("pre");
    output.style.margin = "4px 0 0";
    panel.append(heading, status, output);
    document.body.append(panel);
  }
  if (accessCheck) return;
  status.textContent = "진단 서명 쿠키 확인 중…";
  const currentStatus = status;
  accessCheck = fetch(diagnosticEndpoint + "?access=1", { cache: "no-store" }).then(response => {
    currentStatus.textContent = response.status === 204
      ? "진단 활성 · 서명 쿠키 확인 (204)"
      : "진단 비활성 · 서명 쿠키 승인 안 됨 (" + response.status + ")";
  }).catch(() => {
    currentStatus.textContent = "진단 비활성 · 쿠키 확인 요청 실패";
  }).finally(() => { accessCheck = null; });
}

export function purchaseDiagnostics() {
  if (!requested()) return null;
  initializePurchaseDiagnostics();
  const currentOutput = output;
  currentOutput.textContent = "";
  const started = performance.now();
  return (stage, result) => {
    currentOutput.textContent += Math.round(performance.now() - started) + "ms " + stage + ": " + result + "\n";
    void fetch(diagnosticEndpoint + "?event=1", {
      method: "POST", cache: "no-store", keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stage, result }),
    }).catch(() => {});
  };
}
