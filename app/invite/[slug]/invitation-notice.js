"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { normalizeNotice, noticeDateInSeoul } from "../../../lib/invitation-notice";

export default function InvitationNotice({ notice: rawNotice, slug, imageUrl, preview = false, autoOpen = true, afterIntro = false, onClose, pagePortal = false }) {
  const notice = normalizeNotice(rawNotice);
  const noticeTitleId = useId();
  const canRenderNotice = Boolean(notice.enabled && notice.title && notice.body);
  const [open, setOpen] = useState(false);
  const [introPending, setIntroPending] = useState(afterIntro);
  const autoOpenedKey = useRef(null);
  const [skipToday, setSkipToday] = useState(false);
  const [previewPortal, setPreviewPortal] = useState(null);
  const [overlayPortal, setOverlayPortal] = useState(null);
  const [previewTriggerStyle, setPreviewTriggerStyle] = useState(undefined);
  const previewMarkerRef = useRef(null);
  const storageKey = `dearday-notice:${slug}:${notice.version}`;
  useLayoutEffect(() => {
    if (!afterIntro || !canRenderNotice) return;
    const scope = previewMarkerRef.current?.closest("[data-dd-intro-notice-scope]");
    if (!scope) { setIntroPending(false); return; }
    const sync = () => setIntroPending(Boolean(scope.querySelector(".classic-hero > .dd-hero-intro[data-intro-phase]:not([data-intro-phase=complete])")));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(scope, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-intro-phase"] });
    return () => observer.disconnect();
  }, [afterIntro, canRenderNotice]);

  useEffect(() => {
    if (!autoOpen || !canRenderNotice || introPending || autoOpenedKey.current === storageKey) return;
    autoOpenedKey.current = storageKey;
    try {
      setOpen(window.localStorage.getItem(storageKey) !== noticeDateInSeoul());
    } catch { setOpen(true); }
  }, [canRenderNotice, storageKey, autoOpen, introPending]);
  useEffect(() => {
    if (!preview || !canRenderNotice) { setPreviewPortal(null); setOverlayPortal(null); setPreviewTriggerStyle(undefined); return; }
    if (pagePortal) { setPreviewPortal(document.body); setOverlayPortal(document.body); setPreviewTriggerStyle(undefined); return; }
    const marker = previewMarkerRef.current;
    const device = marker?.closest(".admin-draft-preview-device, .admin-draft-full-preview-device, .full-preview-document, .preview-phone, .full-invitation-renderer");
    const adminViewport = device?.closest(".admin-draft-preview-scroll, .admin-draft-full-preview") || null;
    if (!device) { setPreviewPortal(null); setOverlayPortal(null); setPreviewTriggerStyle(undefined); return; }
    const phone = marker?.closest(".preview-phone");
    if (phone) {
      setPreviewPortal(phone);
      setOverlayPortal(null);
      setPreviewTriggerStyle({ position: "absolute", top: "25%", right: 0, left: "auto", transform: "translateY(-50%)" });
      return;
    }
    setOverlayPortal(device.classList.contains("admin-draft-full-preview-device") ? document.body : null);
    if (!adminViewport) { setPreviewPortal(device); setPreviewTriggerStyle(undefined); return; }

    const positionTrigger = () => {
      const viewportRect = adminViewport.getBoundingClientRect();
      const deviceRect = device.getBoundingClientRect();
      setPreviewTriggerStyle({
        position: "absolute",
        top: adminViewport.scrollTop + adminViewport.clientHeight / 2,
        left: Math.min(adminViewport.scrollLeft + deviceRect.right - viewportRect.left, adminViewport.scrollLeft + adminViewport.clientWidth),
        right: "auto",
        transform: "translate(-100%, -50%)",
      });
    };
    positionTrigger();
    setPreviewPortal(adminViewport);
    adminViewport.addEventListener("scroll", positionTrigger, { passive: true });
    window.addEventListener("resize", positionTrigger);
    const resizeObserver = new ResizeObserver(positionTrigger);
    resizeObserver.observe(adminViewport);
    resizeObserver.observe(device);
    return () => {
      adminViewport.removeEventListener("scroll", positionTrigger);
      window.removeEventListener("resize", positionTrigger);
      resizeObserver.disconnect();
    };
  }, [preview, slug, pagePortal, canRenderNotice]);
  if (!canRenderNotice) return null;
  const close = () => {
    if (skipToday) {
      try {
        window.localStorage.setItem(storageKey, noticeDateInSeoul());
      } catch {}
    }
    setOpen(false);
    onClose?.();
    setSkipToday(false);
  };
  const trigger = <button type="button" className={`dd-notice-trigger${preview && previewPortal ? " dd-notice-trigger-preview" : ""}${previewPortal?.classList.contains("preview-phone") ? " dd-notice-trigger-phone" : ""}${pagePortal ? " dd-collection-notice-trigger" : ""}`} style={previewTriggerStyle} onClick={() => setOpen(true)}>공지사항</button>;
  return <>
    <span ref={previewMarkerRef} data-dd-notice-preview={preview ? slug : undefined} style={{display:"none"}} />
    {!introPending && (preview ? (previewPortal ? createPortal(trigger, previewPortal) : null) : trigger)}
    {open && !introPending && (preview && overlayPortal ? createPortal(<div className={`dd-notice-overlay${pagePortal ? " dd-collection-notice-overlay" : ""}`} role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
      <section className="dd-notice-dialog" role="dialog" aria-modal="true" aria-labelledby={noticeTitleId}>
        <div className="dd-notice-top"><span>NOTICE</span><button type="button" aria-label="공지사항 닫기" onClick={close}>×</button></div>
        <h2 id={noticeTitleId}>{notice.title}</h2>
        {imageUrl && <img src={imageUrl} alt="공지사항 첨부 이미지" />}
        <p>{notice.body}</p>
        <div className="dd-notice-bottom"><label><input type="checkbox" checked={skipToday} onChange={event => setSkipToday(event.target.checked)} /> 오늘 하루 보지 않기</label><button type="button" onClick={close}>닫기</button></div>
      </section>
    </div>, overlayPortal) : <div className={`dd-notice-overlay${pagePortal ? " dd-collection-notice-overlay" : ""}`} role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
      <section className="dd-notice-dialog" role="dialog" aria-modal="true" aria-labelledby={noticeTitleId}>
        <div className="dd-notice-top"><span>NOTICE</span><button type="button" aria-label="공지사항 닫기" onClick={close}>×</button></div>
        <h2 id={noticeTitleId}>{notice.title}</h2>
        {imageUrl && <img src={imageUrl} alt="공지사항 첨부 이미지" />}
        <p>{notice.body}</p>
        <div className="dd-notice-bottom"><label><input type="checkbox" checked={skipToday} onChange={event => setSkipToday(event.target.checked)} /> 오늘 하루 보지 않기</label><button type="button" onClick={close}>닫기</button></div>
      </section>
    </div>)}
  </>;
}
