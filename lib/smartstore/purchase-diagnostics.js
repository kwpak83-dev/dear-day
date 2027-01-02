export function purchaseDiagnostics() {
  if (process.env.NEXT_PUBLIC_DEARDAY_PHONE_DIAGNOSTICS !== "true" ||
      new URLSearchParams(window.location.search).get("purchase-diagnostics") !== "1") return null;
  const panel = document.createElement("details");
  panel.id = "dd-purchase-diagnostics";
  panel.open = true;
  panel.style.cssText = "position:fixed;top:8px;left:8px;z-index:2147483647;max-width:calc(100vw - 16px);max-height:42vh;overflow:auto;background:#222;color:white;padding:8px;font:12px monospace";
  const heading = document.createElement("summary");
  heading.textContent = "구매 진단";
  const output = document.createElement("pre");
  output.style.margin = "4px 0 0";
  panel.append(heading, output);
  void fetch("/api/phone-diagnostics?access=1", { cache: "no-store" }).then(response => {
    if (response.status !== 204) return;
    document.getElementById("dd-purchase-diagnostics")?.remove();
    document.body.append(panel);
  }).catch(() => {});
  const started = performance.now();
  return (stage, result) => {
    output.textContent += `${Math.round(performance.now() - started)}ms ${stage}: ${result}\n`;
  };
}
