"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getProgramPresentation } from "../../../lib/invitation-program";
import InvitationProgram from "../../../components/invitation/invitation-program";
import "./invitation-stationery-sheets.css";
import { useEditorPopupState } from "../../../lib/editor-popup-history";
const formPromises = {};
function loadForm(kind) {
  if (!formPromises[kind]) {
    formPromises[kind] = (kind === "rsvp" ? import("./rsvp-form") : import("./guestbook"))
      .then(module => module.default).catch(error => { delete formPromises[kind]; throw error; });
  }
  return formPromises[kind];
}

export function LazyInvitationForm({ kind, ...props }) {
  const [Form, setForm] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setFailed(false);
    loadForm(kind).then(Component => { if (active) setForm(() => Component); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [kind, attempt]);
  if (Form) return <Form {...props} />;
  if (failed) return <div role="alert">폼을 불러오지 못했어요. <button type="button" onClick={() => setAttempt(value => value + 1)}>다시 시도</button></div>;
  return <p role="status">불러오는 중이에요.</p>;
}

function BottomSheet({ title, onClose, children, portalTarget = null, preview = false, phonePreview = false, layerStyle, className = "" }) {
  useEffect(() => {
    // Preview sheets are visually constrained to the preview viewport, so they
    // must not lock the surrounding admin/editor page. Published invitations
    // still lock the document body while a modal sheet is open.
    const previous = document.body.style.overflow;
    if (!preview) document.body.style.overflow = "hidden";
    const escape = (event) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", escape);
    return () => {
      if (!preview) document.body.style.overflow = previous;
      document.removeEventListener("keydown", escape);
    };
  }, [onClose, preview]);

  const sheet = <div className={`invitation-bottom-sheet-layer${preview ? " invitation-bottom-sheet-layer--preview" : ""}${phonePreview ? " invitation-bottom-sheet-layer--live-phone" : ""}`} style={layerStyle}>
    <button className="invitation-bottom-sheet-backdrop" type="button" aria-label="닫기" onClick={onClose} />
    <section className={`invitation-bottom-sheet${className ? ` ${className}` : ""}`} role="dialog" aria-modal="true" aria-label={title}>
      <i className="invitation-bottom-sheet-handle" aria-hidden="true" />
      <header>{!className.includes("invitation-bottom-sheet--stationery") && <h2>{title}</h2>}<button type="button" onClick={onClose} aria-label={title + " 닫기"}>×</button></header>
      <div className="invitation-bottom-sheet-content">{children}</div>
    </section>
  </div>;
  return portalTarget ? createPortal(sheet, portalTarget) : sheet;
}

function QuickMenuIcon({ kind }) {
  if (kind === "rsvp") return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none">
    <path d="M5 21v-2.2c0-3.1 2.7-5.2 6.4-5.2h1.2c3.7 0 6.4 2.1 6.4 5.2V21" fill="#245CA2" stroke="#153C74" strokeWidth="1.1" strokeLinejoin="round"/>
    <path d="M8 20.8v-3.1M16 20.8v-3.1" stroke="#163E79" strokeWidth="1"/>
    <circle cx="12" cy="8.3" r="4.3" fill="#F4C5A3" stroke="#DDA581" strokeWidth=".7"/>
    <path d="M7.8 8.3c-.4-3.7 1.4-5.7 4.3-5.7 2.8 0 4.5 2 4.1 5.7-.9-1.4-1.5-2.4-2-3.5-1.5 1.7-3.7 2.4-6.4 3.5Z" fill="#182E54"/>
    <path d="M17.8 16.7 19.1 7.5" stroke="#153C74" strokeWidth="2.2" strokeLinecap="round"/>
    <path d="M19.1 7.8 19.5 3.2M19.1 7.8l-2.4-3.6M19.1 7.8l2-2.9" stroke="#F4C5A3" strokeWidth="1.9" strokeLinecap="round"/>
    <path d="m18 2.1 1.4-1M21.4 9.8l1.3.6" stroke="#3C86D4" strokeWidth="1.2" strokeLinecap="round"/>
  </svg>;
  const symbol = kind === "guestbook" ? "💌" : "📜";
  return <span aria-hidden="true" style={{ fontSize: 17, lineHeight: 1 }}>{symbol}</span>;
}

export default function InvitationQuickMenu({ invitation, slug, startsAt, previewMode = "", rsvpLabel = "참석 여부", guestbookLabel = "방명록", sheetRequest }) {
  const [visible, setVisible] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const hintShownRef = useRef(false);
  const hintDismissedRef = useRef(false);
  const [sheet, setSheet, managedHistory] = useEditorPopupState(null, "invitation-sheet");
  const [desktopLivePortal, setDesktopLivePortal] = useState(null);
  const [landingMenuPortal, setLandingMenuPortal] = useState(null);
  const [desktopLiveStyle, setDesktopLiveStyle] = useState(undefined);
  const [previewSheetPortal, setPreviewSheetPortal] = useState(null);
  const [previewSheetStyle, setPreviewSheetStyle] = useState(undefined);
  const markerRef = useRef(null);
  const sheetHistoryRef = useRef(null);

  // A published invitation uses one history entry for its open bottom sheet.
  // Android back/swipe pops that entry and closes the sheet without leaving the page.
  useEffect(() => {
    if (managedHistory || (previewMode && previewMode !== "sales-preview")) return;
    const onPopState = () => {
      if (!sheetHistoryRef.current) return;
      sheetHistoryRef.current = null;
      setSheet(null);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [previewMode, managedHistory]);

  const openSheet = (nextSheet) => {
    hintDismissedRef.current = true;
    setShowHint(false);
    if (!managedHistory && (!previewMode || previewMode === "sales-preview") && !sheetHistoryRef.current) {
      const token = `dd-invitation-sheet-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      window.history.pushState({ ...window.history.state, ddInvitationSheet: token }, "", window.location.href);
      sheetHistoryRef.current = token;
    }
    setSheet(nextSheet);
  };

  const closeSheet = () => {
    if ((!previewMode || previewMode === "sales-preview") && sheetHistoryRef.current) {
      const token = sheetHistoryRef.current;
      sheetHistoryRef.current = null;
      setSheet(null);
      if (window.history.state?.ddInvitationSheet === token) window.history.back();
      return;
    }
    setSheet(null);
  };


  const rsvpEnabled = invitation.rsvpEnabled === true;
  const guestbookEnabled = invitation.guestbookEnabled !== false;
  const program = getProgramPresentation(invitation.program, invitation.eventKind);
  const menuEnabled = rsvpEnabled || guestbookEnabled || program.enabled;
  const menuCount = Number(rsvpEnabled) + Number(guestbookEnabled) + Number(program.enabled);
  useEffect(() => {
    if (previewMode !== "landing-experience" || !sheetRequest) return;
    const next = sheetRequest.sheet;
    setSheet((next === "program" && program.enabled) || (next === "rsvp" && rsvpEnabled) || (next === "guestbook" && guestbookEnabled) ? next : null);
  }, [previewMode, sheetRequest, program.enabled, rsvpEnabled, guestbookEnabled]);
  const hasLocation = Boolean(invitation.venue || invitation.venueAddress || invitation.address);
  const isEditorFullPreview = previewMode === "editor-full";
  const isUserEditorPreview = previewMode === "desktop-live" || isEditorFullPreview;
  const isSalesPreview = previewMode === "sales-preview";
  const isDesktopLivePreview = previewMode === "desktop-live" || previewMode === "admin-live" || previewMode === "admin-full" || isEditorFullPreview;
  const usesPreviewPortal = isDesktopLivePreview || isSalesPreview;
  // Only the landing demo quick menu escapes the transformed preview canvas.
  // Keep the sheet portal/scroll-lock behavior unchanged.
  useEffect(() => {
    if (previewMode !== "landing-experience") return;
    setLandingMenuPortal(document.body);
    return () => setLandingMenuPortal(null);
  }, [previewMode]);

  useEffect(() => {
    const templateRoot = markerRef.current?.closest(".invitation-template") || (previewMode === "landing-experience" ? document.querySelector(".invitation-template") : null);
    if (!templateRoot) return;
    const isAdminPreview = previewMode === "admin-live" || previewMode === "admin-full";
    const phone = isAdminPreview
      ? markerRef.current?.closest(".admin-draft-preview-device, .admin-draft-full-preview-device") || null
      : markerRef.current?.closest(isEditorFullPreview ? ".full-preview-document" : ".preview-phone") || null;
    const scroller = isAdminPreview
      ? markerRef.current?.closest(".admin-draft-preview-scroll, .admin-draft-full-preview") || null
      : markerRef.current?.closest(isEditorFullPreview ? ".full-preview-scroll" : ".preview-content") || null;
    if (isSalesPreview) setDesktopLivePortal(document.body);
    else if (isDesktopLivePreview) setDesktopLivePortal(isEditorFullPreview ? markerRef.current?.closest(".full-preview-overlay") : phone);
    {
      const computed = getComputedStyle(templateRoot);
      setDesktopLiveStyle({
        "--dd-program-font": computed.getPropertyValue("--dd-body-font").trim() || computed.fontFamily,
        "--dd-program-text": computed.getPropertyValue("--dd-color-text").trim() || computed.color,
        "--dd-invite-action-bg": computed.getPropertyValue("--dd-invite-action-bg"),
        "--dd-invite-action-text": computed.getPropertyValue("--dd-invite-action-text"),
        "--dd-invite-action-accent": computed.getPropertyValue("--dd-color-accent").trim() || computed.getPropertyValue("--dd-invite-action-accent"),
        "--dd-invite-action-divider": computed.getPropertyValue("--dd-invite-action-divider"),
        "--dd-invite-action-radius": computed.getPropertyValue("--dd-invite-action-radius"),
        "--dd-quick-menu-bg": computed.getPropertyValue("--dd-quick-menu-bg") || computed.getPropertyValue("--dd-template-quick-bg"),
        "--dd-template-quick-bg": computed.getPropertyValue("--dd-template-quick-bg"),
        "--dd-template-quick-image": computed.getPropertyValue("--dd-template-quick-image"),
        "--dd-quick-menu-text": computed.getPropertyValue("--dd-quick-menu-text"),
        "--dd-quick-menu-border": computed.getPropertyValue("--dd-quick-menu-border"),
        "--dd-quick-menu-radius": computed.getPropertyValue("--dd-quick-menu-radius"),
        "--dd-quick-menu-item-bg": computed.getPropertyValue("--dd-quick-menu-item-bg").trim() || computed.getPropertyValue("--dd-button-bg").trim() || computed.getPropertyValue("--dd-invite-action-bg").trim() || undefined,
        "--dd-quick-menu-item-text": computed.getPropertyValue("--dd-quick-menu-item-text").trim() || computed.getPropertyValue("--dd-button-text").trim() || computed.getPropertyValue("--dd-invite-action-text").trim() || undefined,
        "--dd-quick-menu-item-radius": computed.getPropertyValue("--dd-quick-menu-item-radius"),
        "--dd-quick-menu-item-border": computed.getPropertyValue("--dd-quick-menu-item-border"),
        "--dd-quick-menu-item-border-width": computed.getPropertyValue("--dd-quick-menu-item-border-width"),
        "--dd-quick-menu-font-size": computed.getPropertyValue("--dd-quick-menu-font-size"),
        "--dd-quick-menu-button-height": computed.getPropertyValue("--dd-quick-menu-button-height"),
      "--dd-quick-menu-font": computed.getPropertyValue("--dd-quick-menu-font"),
        "--dd-quick-menu-font-weight": computed.getPropertyValue("--dd-quick-menu-font-weight"),
        "--dd-quick-menu-icon-size": computed.getPropertyValue("--dd-quick-menu-icon-size"),
        "--dd-quick-menu-rsvp-icon": computed.getPropertyValue("--dd-quick-menu-rsvp-icon"),
        "--dd-quick-menu-location-icon": computed.getPropertyValue("--dd-quick-menu-location-icon"),
        "--dd-quick-menu-guestbook-icon": computed.getPropertyValue("--dd-quick-menu-guestbook-icon"),
        "--dd-quick-menu-rsvp-icon-image": computed.getPropertyValue("--dd-quick-menu-rsvp-icon-image"),
        "--dd-quick-menu-location-icon-image": computed.getPropertyValue("--dd-quick-menu-location-icon-image"),
        "--dd-quick-menu-guestbook-icon-image": computed.getPropertyValue("--dd-quick-menu-guestbook-icon-image"),
      });
    }
    if (!isDesktopLivePreview || !scroller) return;

    if (isAdminPreview) {
      scroller.scrollTop = 0;
      setVisible(true);
    }

    const positionPreviewSheet = () => {
      if (previewMode === "desktop-live" && phone) {
        const inset = Math.max(0, phone.clientHeight - scroller.offsetTop - scroller.offsetHeight);
        phone.style.setProperty("--dd-live-quick-menu-bottom", `${inset + 8}px`);
      }
      const viewportRect = scroller.getBoundingClientRect();
      const phoneRect = phone?.getBoundingClientRect() || viewportRect;
      const left = Math.max(viewportRect.left, phoneRect.left);
      const right = Math.min(viewportRect.right, phoneRect.right);
      const top = isEditorFullPreview ? viewportRect.top : Math.max(viewportRect.top, phoneRect.top);
      const bottom = isEditorFullPreview ? viewportRect.bottom : Math.min(viewportRect.bottom, phoneRect.bottom);
      // The admin sheet is portaled outside the transformed canvas. Use the
      // canvas scale so the sheet retains its layout width and visible bounds.
      const scale = isAdminPreview && phone?.offsetWidth && phoneRect.width
        ? phoneRect.width / phone.offsetWidth
        : 1;
      setPreviewSheetStyle({
        position: "fixed", inset: "auto", left, top,
        width: Math.max(0, right - left) / scale,
        height: Math.max(0, bottom - top) / scale,
        ...(scale !== 1 ? { transform: `scale(${scale})`, transformOrigin: "top left" } : {}),
      });
    };
    setPreviewSheetPortal(document.body);
    positionPreviewSheet();
    scroller.addEventListener("scroll", positionPreviewSheet, { passive: true });
    // The preview itself moves when the surrounding admin/editor page scrolls.
    // Recompute the fixed body-portal rectangle for both inner preview scrolling
    // and outer document scrolling so the sheet stays attached to the preview.
    window.addEventListener("scroll", positionPreviewSheet, { passive: true });
    window.addEventListener("resize", positionPreviewSheet);
    const resizeObserver = new ResizeObserver(positionPreviewSheet);
    resizeObserver.observe(scroller);
    if (phone) resizeObserver.observe(phone);
    return () => {
      scroller.removeEventListener("scroll", positionPreviewSheet);
      window.removeEventListener("scroll", positionPreviewSheet);
      window.removeEventListener("resize", positionPreviewSheet);
      resizeObserver.disconnect();
      if (previewMode === "desktop-live") phone?.style.removeProperty("--dd-live-quick-menu-bottom");
    };
  }, [isDesktopLivePreview, isEditorFullPreview, isSalesPreview, previewMode, invitation.templateId, menuEnabled]);

  useEffect(() => {
    if (!visible || !isDesktopLivePreview) return;
    const templateRoot = markerRef.current?.closest(".invitation-template");
    if (!templateRoot) return;
    const computed = getComputedStyle(templateRoot);
    const nextStyle = {
      "--dd-program-font": computed.getPropertyValue("--dd-body-font").trim() || computed.fontFamily,
      "--dd-program-text": computed.getPropertyValue("--dd-color-text").trim() || computed.color,
      "--dd-invite-action-bg": computed.getPropertyValue("--dd-invite-action-bg"),
      "--dd-invite-action-text": computed.getPropertyValue("--dd-invite-action-text"),
      "--dd-invite-action-accent": computed.getPropertyValue("--dd-invite-action-accent"),
      "--dd-invite-action-divider": computed.getPropertyValue("--dd-invite-action-divider"),
      "--dd-invite-action-radius": computed.getPropertyValue("--dd-invite-action-radius"),
      "--dd-quick-menu-bg": computed.getPropertyValue("--dd-quick-menu-bg"),
      "--dd-quick-menu-text": computed.getPropertyValue("--dd-quick-menu-text"),
      "--dd-quick-menu-border": computed.getPropertyValue("--dd-quick-menu-border"),
      "--dd-quick-menu-radius": computed.getPropertyValue("--dd-quick-menu-radius"),
      "--dd-quick-menu-item-bg": computed.getPropertyValue("--dd-quick-menu-item-bg"),
      "--dd-quick-menu-item-text": computed.getPropertyValue("--dd-quick-menu-item-text"),
      "--dd-quick-menu-item-radius": computed.getPropertyValue("--dd-quick-menu-item-radius"),
      "--dd-quick-menu-item-border": computed.getPropertyValue("--dd-quick-menu-item-border"),
      "--dd-quick-menu-item-border-width": computed.getPropertyValue("--dd-quick-menu-item-border-width"),
      "--dd-quick-menu-font-size": computed.getPropertyValue("--dd-quick-menu-font-size"),
        "--dd-quick-menu-button-height": computed.getPropertyValue("--dd-quick-menu-button-height"),
      "--dd-quick-menu-font": computed.getPropertyValue("--dd-quick-menu-font"),
        "--dd-quick-menu-font-weight": computed.getPropertyValue("--dd-quick-menu-font-weight"),
      "--dd-quick-menu-icon-size": computed.getPropertyValue("--dd-quick-menu-icon-size"),
      "--dd-quick-menu-rsvp-icon": computed.getPropertyValue("--dd-quick-menu-rsvp-icon"),
      "--dd-quick-menu-location-icon": computed.getPropertyValue("--dd-quick-menu-location-icon"),
      "--dd-quick-menu-guestbook-icon": computed.getPropertyValue("--dd-quick-menu-guestbook-icon"),
      "--dd-quick-menu-rsvp-icon-image": computed.getPropertyValue("--dd-quick-menu-rsvp-icon-image"),
      "--dd-quick-menu-location-icon-image": computed.getPropertyValue("--dd-quick-menu-location-icon-image"),
      "--dd-quick-menu-guestbook-icon-image": computed.getPropertyValue("--dd-quick-menu-guestbook-icon-image"),
    };
    setDesktopLiveStyle(previous => JSON.stringify(previous) === JSON.stringify(nextStyle) ? previous : nextStyle);
  });

  useEffect(() => {
    if (!menuEnabled || visible || previewMode === "admin-live" || previewMode === "admin-full") return;

    if (previewMode === "landing-experience") {
      // The landing sample scrolls inside its iframe window, not a preview-content
      // scroller. Resolve the directions section from the document (the quick-menu
      // marker is rendered after the template, so closest(".invitation-template")
      // can be null). Never show the menu merely because a target is missing.
      const findDirections = () => document.querySelector(
        ".classic-information, .modern-information, .romantic-information, .dd-transport-guide"
      );
      const onScroll = () => {
        const directions = findDirections();
        if (!directions) return;
        const rect = directions.getBoundingClientRect();
        if (rect.top <= window.innerHeight * 0.85) setVisible(true);
      };
      onScroll();
      window.addEventListener("scroll", onScroll, { passive: true });
      window.addEventListener("resize", onScroll);
      return () => {
        window.removeEventListener("scroll", onScroll);
        window.removeEventListener("resize", onScroll);
      };
    }

    const menuRoot = markerRef.current?.closest(".invitation-template");
    const scrollRoot = (previewMode === "admin-live" || previewMode === "admin-full")
      ? markerRef.current?.closest(".admin-draft-preview-scroll") || null
      : markerRef.current?.closest(".preview-content, .full-preview-scroll, .admin-template-editor-preview, .admin-draft-full-preview") || null;
    const trigger = menuRoot?.querySelector(".classic-information, .romantic-information, .modern-information, .public-accounts");

    if (!trigger) {
      setVisible(true);
      return;
    }

    const revealFromGeometry = () => {
      const triggerRect = trigger.getBoundingClientRect();
      const rootRect = scrollRoot?.getBoundingClientRect();
      const viewportTop = rootRect?.top ?? 0;
      const viewportBottom = rootRect?.bottom ?? window.innerHeight;
      if (triggerRect.top < viewportBottom && triggerRect.bottom > viewportTop) {
        setVisible(true);
        return true;
      }
      return false;
    };

    if (scrollRoot && !isUserEditorPreview) {
      const onScroll = () => { revealFromGeometry(); };
      scrollRoot.addEventListener("scroll", onScroll, { passive: true });
      return () => scrollRoot.removeEventListener("scroll", onScroll);
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { root: isUserEditorPreview ? scrollRoot : null, threshold: 0.1 });
    observer.observe(trigger);
    return () => observer.disconnect();
  }, [visible, isUserEditorPreview, previewMode, menuEnabled, invitation.templateId]);

  useEffect(() => {
    if (!visible || !menuEnabled || (previewMode && !isSalesPreview) ||
        (isSalesPreview && !desktopLivePortal) || hintShownRef.current || hintDismissedRef.current) return;
    let hideTimer;
    const showTimer = window.setTimeout(() => {
      if (hintDismissedRef.current) return;
      hintShownRef.current = true;
      setShowHint(true);
      hideTimer = window.setTimeout(() => setShowHint(false), 7000);
    }, 300);
    return () => {
      window.clearTimeout(showTimer);
      window.clearTimeout(hideTimer);
      setShowHint(false);
    };
  }, [visible, menuEnabled, previewMode, isSalesPreview, desktopLivePortal]);

  const goToLocation = () => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    markerRef.current?.closest(".invitation-template")
      ?.querySelector(".classic-information, .romantic-information, .modern-information")
      ?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
  };

  // Only synchronized versions define item-specific variables. Apply them directly
  // to the fixed menu buttons so legacy/global button rules cannot override them.
  const itemValue = (key) => desktopLiveStyle?.[key]?.trim?.() || undefined;
  const synchronizedItemStyle = itemValue("--dd-quick-menu-item-bg") && itemValue("--dd-quick-menu-item-border-width")
    ? {
        background: itemValue("--dd-quick-menu-item-bg"),
        color: itemValue("--dd-quick-menu-item-text"),
        borderColor: itemValue("--dd-quick-menu-item-border"),
        borderWidth: itemValue("--dd-quick-menu-item-border-width"),
        borderStyle: "solid",
        borderRadius: itemValue("--dd-quick-menu-item-radius"),
        minHeight: itemValue("--dd-quick-menu-button-height"),
        fontFamily: itemValue("--dd-quick-menu-font"),
        fontWeight: itemValue("--dd-quick-menu-font-weight"),
        fontSize: itemValue("--dd-quick-menu-font-size"),
      }
    : undefined;

  if (!menuEnabled) return null;

  return <>
    <span ref={markerRef} className="invitation-quick-menu-trigger" aria-hidden="true" />
    {visible && (((usesPreviewPortal && desktopLivePortal) || (previewMode === "landing-experience" && landingMenuPortal)) ? createPortal(<nav className={`invitation-quick-menu invitation-quick-menu--minimal invitation-quick-menu--pills invitation-quick-menu--modern${program.enabled ? " invitation-quick-menu--program" : ""}${isDesktopLivePreview ? " invitation-quick-menu--desktop-live" : ""}${isEditorFullPreview ? " invitation-quick-menu--editor-full" : ""}${isSalesPreview ? " invitation-quick-menu--sales-preview" : ""}`} data-program-menu={program.enabled ? "" : undefined} style={program.enabled ? { ...desktopLiveStyle, "--dd-quick-menu-count": menuCount, "--dd-program-menu-width": `${menuCount * 166 + 16}px` } : desktopLiveStyle} aria-label="초대장 빠른 메뉴">
      {showHint && <span className="dd-quick-menu-hint" aria-hidden="true">확인과 참여 부탁드려요 <span>↓</span></span>}
      {rsvpEnabled && <button className="invitation-quick-rsvp" type="button" onClick={() => openSheet("rsvp")}><span className="dd-quick-icon-bubble"><QuickMenuIcon kind="rsvp" /></span><span className="invitation-quick-copy"><strong>{rsvpLabel}</strong></span></button>}
      
      {guestbookEnabled && <button className="invitation-quick-guestbook" type="button" onClick={() => openSheet("guestbook")}><span className="dd-quick-icon-bubble"><QuickMenuIcon kind="guestbook" /></span><span className="invitation-quick-copy"><strong>{guestbookLabel}</strong></span></button>}

      {program.enabled && <button className="invitation-quick-program" type="button" onClick={() => openSheet("program")} title={program.title} aria-label={program.title}><span className="dd-quick-icon-bubble"><QuickMenuIcon kind="program" /></span><span className="invitation-quick-copy"><strong>{program.title}</strong></span></button>}
    </nav>, previewMode === "landing-experience" ? landingMenuPortal : desktopLivePortal) : <nav className={`invitation-quick-menu invitation-quick-menu--minimal invitation-quick-menu--pills invitation-quick-menu--modern${program.enabled ? " invitation-quick-menu--program" : ""}${isDesktopLivePreview ? " invitation-quick-menu--desktop-live" : ""}`} data-program-menu={program.enabled ? "" : undefined} style={program.enabled ? { ...desktopLiveStyle, "--dd-quick-menu-count": menuCount, "--dd-program-menu-width": `${menuCount * 166 + 16}px` } : desktopLiveStyle} aria-label="초대장 빠른 메뉴">
      {showHint && <span className="dd-quick-menu-hint" aria-hidden="true">확인과 참여 부탁드려요 <span>↓</span></span>}
      {rsvpEnabled && <button className="invitation-quick-rsvp" type="button" onClick={() => openSheet("rsvp")}><span className="dd-quick-icon-bubble"><QuickMenuIcon kind="rsvp" /></span><span className="invitation-quick-copy"><strong>{rsvpLabel}</strong></span></button>}
      
      {guestbookEnabled && <button className="invitation-quick-guestbook" type="button" onClick={() => openSheet("guestbook")}><span className="dd-quick-icon-bubble"><QuickMenuIcon kind="guestbook" /></span><span className="invitation-quick-copy"><strong>{guestbookLabel}</strong></span></button>}

      {program.enabled && <button className="invitation-quick-program" type="button" onClick={() => openSheet("program")} title={program.title} aria-label={program.title}><span className="dd-quick-icon-bubble"><QuickMenuIcon kind="program" /></span><span className="invitation-quick-copy"><strong>{program.title}</strong></span></button>}
    </nav>)}
    {sheet === "program" && program.enabled && <BottomSheet title={program.title} className={`invitation-bottom-sheet--program${program.style === "editorial" ? " invitation-bottom-sheet--program-editorial" : ""}`} onClose={closeSheet} portalTarget={usesPreviewPortal ? (isDesktopLivePreview ? previewSheetPortal : desktopLivePortal) : (typeof document !== "undefined" ? document.body : null)} preview={usesPreviewPortal} phonePreview={previewMode === "desktop-live"} layerStyle={{ ...desktopLiveStyle, ...(isDesktopLivePreview ? previewSheetStyle : {}) }}>
      <InvitationProgram program={invitation.program} eventKind={invitation.eventKind} />
    </BottomSheet>}
    {sheet === "rsvp" && rsvpEnabled && <BottomSheet title={rsvpLabel} className="invitation-bottom-sheet--stationery" onClose={closeSheet} portalTarget={usesPreviewPortal ? (isDesktopLivePreview ? previewSheetPortal : desktopLivePortal) : (typeof document !== "undefined" ? document.body : null)} preview={usesPreviewPortal} phonePreview={previewMode === "desktop-live"} layerStyle={isDesktopLivePreview ? previewSheetStyle : undefined}>
      <LazyInvitationForm key="rsvp" kind="rsvp" slug={slug} startsAt={startsAt} preview={Boolean(previewMode)} title={rsvpLabel} wedding={invitation.eventKind === "wedding"} mealEnabled={invitation.rsvpOptions?.mealEnabled === true} busEnabled={invitation.rsvpOptions?.shuttleBusEnabled === true} />
    </BottomSheet>}
    {sheet === "guestbook" && guestbookEnabled && <BottomSheet title={guestbookLabel} className="invitation-bottom-sheet--stationery" onClose={closeSheet} portalTarget={usesPreviewPortal ? (isDesktopLivePreview ? previewSheetPortal : desktopLivePortal) : (typeof document !== "undefined" ? document.body : null)} preview={usesPreviewPortal} phonePreview={previewMode === "desktop-live"} layerStyle={isDesktopLivePreview ? previewSheetStyle : undefined}>
      <LazyInvitationForm key="guestbook" kind="guestbook" slug={slug} startsAt={startsAt} preview={Boolean(previewMode)} title={guestbookLabel} />
    </BottomSheet>}
  </>;
}
