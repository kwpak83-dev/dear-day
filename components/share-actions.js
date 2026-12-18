"use client";

import { PUBLIC_ORIGIN } from "../lib/public-origin.js";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { prepareKakaoImage } from "../lib/kakao-share-image";
import { recordAnalytics } from "./analytics-collector";

let qrCodePromise;
function loadQrCode() {
  if (!qrCodePromise) {
    qrCodePromise = import("qrcode").then((module) => module.default || module).catch((error) => {
      qrCodePromise = null;
      throw error;
    });
  }
  return qrCodePromise;
}

const KAKAO_SDK_SRC = "https://t1.kakaocdn.net/kakao_js_sdk/2.7.4/kakao.min.js";

function loadKakaoSdk() {
  if (typeof window === "undefined") return Promise.reject(new Error("Kakao SDK is only available in the browser"));
  if (window.Kakao) return Promise.resolve(window.Kakao);
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${KAKAO_SDK_SRC}"]`);
    const script = existing || document.createElement("script");
    const onLoad = () => window.Kakao ? resolve(window.Kakao) : reject(new Error("Kakao SDK unavailable"));
    const onError = () => reject(new Error("Kakao SDK failed to load"));
    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });
    if (!existing) {
      script.src = KAKAO_SDK_SRC;
      script.async = true;
      script.crossOrigin = "anonymous";
      document.head.appendChild(script);
    }
  });
}

export async function writeToClipboard(value) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(value);
  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand("copy");
  textarea.remove();
  if (!copied) throw new Error("Clipboard unavailable");
}

export default function ShareActions({ path, title = "DearDay 초대장", text, imageUrl = "", fallbackImageUrl = "", imageUnavailable = false, imageWidth = 800, imageHeight = 600, className = "", showPath = false, previewOnly = false, displayMode = "inline", renderMenuIcon, analyticsEventId }) {
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [qrUrl, setQrUrl] = useState("");
  const [qrError, setQrError] = useState("");
  const noticeTimer = useRef(null);
  const qrHistoryRef = useRef(null);
  const qrPendingRef = useRef(false);

  useEffect(() => {
    const onPopState = () => {
      if (!qrHistoryRef.current) return;
      qrHistoryRef.current = null;
      setQrOpen(false);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const closeQr = () => {
    const token = qrHistoryRef.current;
    qrHistoryRef.current = null;
    setQrOpen(false);
    if (token && window.history.state?.ddInvitationQr === token) window.history.back();
  };

  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);
  useEffect(() => {
    if (!qrOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [qrOpen]);

  const publicUrl = () => new URL(path, window.location.origin).toString();
  const showNotice = (message, isCopied = false, duration = 2200) => {
    window.clearTimeout(noticeTimer.current);
    setNotice(message);
    setCopied(isCopied);
    if (duration) noticeTimer.current = window.setTimeout(() => { setNotice(""); setCopied(false); }, duration);
  };
  const copy = async (fallback = false) => {
    if (previewOnly) return showNotice("미리보기입니다. 발행 후 공유할 수 있어요.");
    try {
      await writeToClipboard(publicUrl());
      if (analyticsEventId) void recordAnalytics("copy", analyticsEventId);
      showNotice(fallback ? "공유 기능을 지원하지 않아 링크를 복사했습니다." : "링크가 복사되었습니다.", true);
    } catch {
      showNotice("링크를 복사하지 못했습니다. 다시 시도해 주세요.");
    }
  };
  const share = async () => {
    if (previewOnly) return showNotice("미리보기입니다. 발행 후 공유할 수 있어요.");
    if (!navigator.share) return copy(true);
    try {
      await navigator.share({ title, url: publicUrl() });
      showNotice("공유를 완료했습니다.");
    } catch (error) {
      if (error?.name !== "AbortError") showNotice("공유하지 못했습니다. 다시 시도해 주세요.");
    }
  };
  const shareKakao = async () => {
    if (previewOnly) return showNotice("미리보기입니다. 발행 후 공유할 수 있어요.");
    if (analyticsEventId) void recordAnalytics("kakao", analyticsEventId);
    if (imageUnavailable) return showNotice("외부에서 접근 가능한 HTTPS 공유 이미지가 준비되지 않았어요. 링크 복사 또는 일반 공유를 이용해 주세요.", false, 0);
    const jsKey = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;
    if (!jsKey) return showNotice("카카오 공유 설정을 확인해 주세요.");
    try {
      let verifiedImageUrl;
      let usedOriginalFallback = false;
      try {
        verifiedImageUrl = await prepareKakaoImage(imageUrl);
      } catch (error) {
        if (!fallbackImageUrl || error?.code !== "KAKAO_IMAGE_UNAVAILABLE") throw error;
        verifiedImageUrl = await prepareKakaoImage(fallbackImageUrl);
        usedOriginalFallback = true;
      }
      const Kakao = await loadKakaoSdk();
      if (!Kakao.isInitialized()) Kakao.init(jsKey);
      const url = new URL(path, PUBLIC_ORIGIN).toString();
      const content = {
        title,
        description: text || "초대장을 확인해 주세요.",
        link: { mobileWebUrl: url, webUrl: url },
      };
      if (imageUrl) {
        content.imageUrl = verifiedImageUrl;
        content.imageWidth = usedOriginalFallback ? 800 : imageWidth;
        content.imageHeight = usedOriginalFallback ? 600 : imageHeight;
      }
      Kakao.Share.sendDefault({
        objectType: "feed",
        content,
        buttons: [{
          title: "초대장 보기",
          link: { mobileWebUrl: url, webUrl: url },
        }],
      });
    } catch (error) {
      if (error?.code !== "KAKAO_IMAGE_UNAVAILABLE") console.error("Kakao share failed:", error);
      showNotice(error?.code === "KAKAO_IMAGE_UNAVAILABLE" ? error.message : "카카오톡 공유를 열지 못했습니다. 다시 시도해 주세요.", false, 0);
    }
  };
  const openQr = async () => {
    if (previewOnly) return showNotice("미리보기입니다. 발행 후 QR 코드를 사용할 수 있어요.");
    if (qrPendingRef.current) return;
    qrPendingRef.current = true;
    const url = publicUrl();
    if (!qrHistoryRef.current) {
      const token = `dd-invitation-qr-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      window.history.pushState({ ...window.history.state, ddInvitationQr: token }, "", window.location.href);
      qrHistoryRef.current = token;
    }
    setQrOpen(true);
    setQrUrl(url);
    setQrDataUrl("");
    setQrError("");
    const requestToken = qrHistoryRef.current;
    try {
      const QRCode = await loadQrCode();
      const dataUrl = await QRCode.toDataURL(url, { errorCorrectionLevel: "M", width: 320, margin: 4, color: { dark: "#000000", light: "#ffffff" } });
      if (qrHistoryRef.current === requestToken) setQrDataUrl(dataUrl);
    } catch {
      if (qrHistoryRef.current === requestToken) setQrError("QR 코드를 만들지 못했습니다. 다시 시도해 주세요.");
    } finally {
      qrPendingRef.current = false;
    }
  };
  const saveQr = () => {
    if (!qrDataUrl) return;
    try {
      const link = document.createElement("a");
      link.href = qrDataUrl;
      link.download = "dearday-invitation-qr.png";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      setQrError("QR 이미지를 저장하지 못했습니다. 다시 시도해 주세요.");
    }
  };

  return <>
    {showPath && <div className="share-link"><span>{path}</span><button type="button" onClick={() => copy()}>{copied ? "복사됨" : "링크 복사"}</button></div>}
    <div className={`${className.includes("public-share-copy") ? "dd-public-share-pills" : "share-actions"} ${className} ${displayMode === "menu" ? "dd-share-actions-menu" : ""}`.trim()}>
      {displayMode === "menu" ? <>
        <button type="button" onClick={() => copy()}>{renderMenuIcon?.("link")}링크 복사</button>
        <button type="button" onClick={share}>{renderMenuIcon?.("share")}공유하기</button>
        <button type="button" onClick={shareKakao}>{renderMenuIcon?.("kakao")}카카오톡 공유</button>
        <button type="button" onClick={openQr}>{renderMenuIcon?.("qr")}QR코드</button>
      </> : className.includes("public-share-copy") ? <>
        <button type="button" className="dd-share-kakao" onClick={shareKakao}><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3C6.5 3 2 6.4 2 10.7c0 2.8 1.9 5.3 4.8 6.7L6 21l4.2-2.5c.6.1 1.2.1 1.8.1 5.5 0 10-3.5 10-7.9S17.5 3 12 3z"/></svg>카톡공유</button>
        <button type="button" className="dd-share-link" onClick={() => copy()}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>링크복사</button>
        <button type="button" className="dd-share-qr" onClick={openQr}><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M2 2h8v8H2V2zm2 2v4h4V4H4zm10-2h8v8h-8V2zm2 2v4h4V4h-4zM2 14h8v8H2v-8zm2 2v4h4v-4H4zm10-2h3v3h-3v-3zm5 0h3v3h-3v-3zm-5 5h3v3h-3v-3zm5 0h3v3h-3v-3z"/></svg>QR코드</button>
      </> : <>
        {!showPath && <button type="button" onClick={() => copy()}>링크 복사</button>}
        <button type="button" onClick={share}>공유하기</button>
        <button type="button" onClick={openQr}>QR 코드</button>
      </>}
      <span className="share-actions-notice" role="status" aria-live="polite">{notice}</span>
    </div>
    {qrOpen && createPortal(<div className="qr-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="qr-modal-title" onKeyDown={(event) => { if (event.key === "Escape") closeQr(); }}>
      <div className="qr-modal">
        <button type="button" className="qr-modal-close" aria-label="QR 코드 닫기" onClick={closeQr} autoFocus>×</button>
        <p className="section-kicker">DEARDAY</p>
        <h2 id="qr-modal-title">초대장 QR 코드</h2>
        <div className="qr-image-frame">{qrDataUrl ? <img src={qrDataUrl} alt="공개 초대장 QR 코드" width="320" height="320" /> : !qrError && <span>QR 코드를 만들고 있어요.</span>}</div>
        {qrError ? <p className="qr-modal-error" role="alert">{qrError}</p> : <><p>스마트폰 카메라로 스캔해<br />초대장을 확인할 수 있습니다.</p><span className="qr-public-url">{qrUrl}</span></>}
        <div className="qr-modal-actions"><button type="button" className="save-button" onClick={closeQr}>닫기</button><button type="button" className="publish-button" onClick={saveQr} disabled={!qrDataUrl}>QR 이미지 저장</button></div>
      </div>
    </div>, document.body)}
  </>;
}
