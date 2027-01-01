"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabaseBrowserClient, sessionFetch, signOutByUser } from "../lib/supabase/browser";
import { DEFAULT_AUTH_RETURN_PATH, getSafeAuthReturnPath } from "../lib/auth-return-url";
import DearDayLogo from "../components/dearday-logo";
import BusinessFooter from "../components/business-footer";
import ReviewEventBanner from "../components/review-event-banner";
import DearDayDesktopHeader from "../components/dearday-desktop-header";
import DearDayMobileDrawer from "../components/dearday-mobile-drawer";
import InvitationProgram from "../components/invitation/invitation-program";
import { PROGRAM_DEFAULTS, normalizeProgram } from "../lib/invitation-program";
import LandingInvitationExperience from "../components/landing-invitation-experience";
import LandingConceptCarousel from "../components/landing-concept-carousel";
import LandingOccasionCarousel from "../components/landing-occasion-carousel";
import LandingIntroEditorDemo from "../components/landing-intro-editor-demo";
import LandingSpecialEffectsDemo from "../components/landing-special-effects-demo";
import LandingSmartRsvpDemo from "../components/landing-smart-rsvp-demo";
import LandingFlexibleEditingDemo from "../components/landing-flexible-editing-demo";
import LandingOfficePosterDemo from "../components/landing-office-poster-demo";
import "./landing-refresh.css";


const steps = [["01", "▧", "템플릿 선택", "마음에 드는 디자인을 골라주세요."], ["02", "✎", "내용 입력", "날짜, 장소, 사진 등 간단히 입력하세요."], ["03", "➤", "완성하고 공유", "카카오톡, 링크로 바로 공유하세요."]];

// Disable this temporary homepage announcement when the service officially opens.
const LAUNCH_NOTICE_ENABLED = true;
const LAUNCH_NOTICE_KEY = "dearday-launch-notice-hidden-kst-v1";
const launchNoticeDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

function LaunchNotice({ blocked }) {
  const dialogRef = useRef(null);
  const [hidden, setHidden] = useState(false);
  const [hideToday, setHideToday] = useState(false);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!LAUNCH_NOTICE_ENABLED || blocked || hidden || !dialog) return;
    try { if (localStorage.getItem(LAUNCH_NOTICE_KEY) === launchNoticeDay()) return; } catch {}
    if (!dialog.open) dialog.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      if (dialog.open) dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [blocked, hidden]);
  const dismiss = () => {
    if (hideToday) {
      try { localStorage.setItem(LAUNCH_NOTICE_KEY, launchNoticeDay()); } catch {}
    }
    setHidden(true);
  };
  return (
    <dialog ref={dialogRef} className="dd-launch-notice" aria-labelledby="dd-launch-notice-title"
      onCancel={(event) => { event.preventDefault(); dismiss(); }}>
      <style>{`
        .dd-launch-notice { position:fixed; inset:0; margin:auto; box-sizing:border-box; width:min(400px, calc(100% - 32px)); max-width:none; max-height:calc(100dvh - 32px); overflow:auto; border:0; border-radius:16px; padding:26px 20px 18px; background:#fff; color:#252525; box-shadow:0 18px 70px #0002; text-align:center; font-family:inherit; }
        .dd-launch-notice[open] { animation:dd-launch-enter .24s ease-out both; }
        .dd-launch-notice::backdrop { background:rgba(25,22,20,.42); }
        @keyframes dd-launch-enter { from { opacity:0; transform:translateY(10px); } to { opacity:1; transform:translateY(0); } }
        .dd-launch-notice .dd-launch-x { position:absolute; top:10px; right:12px; width:32px; height:32px; border:0; background:transparent; color:#777; font-size:24px; cursor:pointer; }
        .dd-launch-notice .dd-launch-logo { display:block; width:164px; height:auto; margin:5px auto 8px; }
        .dd-launch-notice .dd-launch-kicker { color:#928071; font-size:10px; letter-spacing:2px; margin:0 0 20px; }
        .dd-launch-notice h2 { font-size:23px; line-height:1.45; font-weight:700; letter-spacing:-.7px; margin:0 0 22px; color:#252525; }
        .dd-launch-notice .dd-launch-copy { font-size:clamp(11px, 3.4vw, 14px); line-height:1.8; letter-spacing:-.35px; color:#666; margin:0 0 15px; word-break:keep-all; }
        .dd-launch-notice .dd-launch-last { color:#928071; margin-bottom:24px; }
        .dd-launch-notice .dd-launch-primary { width:100%; border:0; border-radius:8px; padding:13px 8px; background:#857568; color:white; font-size:14px; font-weight:600; cursor:pointer; }
        .dd-launch-notice .dd-launch-footer { display:flex; align-items:center; justify-content:space-between; gap:8px; border-top:1px solid #eee; margin-top:16px; padding-top:13px; font-size:12px; color:#777; }
        .dd-launch-notice .dd-launch-footer label { display:flex; align-items:center; gap:6px; cursor:pointer; }
        .dd-launch-notice input { accent-color:#857568; width:15px; height:15px; margin:0; }
        .dd-launch-notice .dd-launch-footer button { border:0; background:transparent; color:#666; padding:5px; cursor:pointer; font-size:12px; }
        @media(prefers-reduced-motion:reduce) { .dd-launch-notice[open] { animation:none; } }
      `}</style>
      <button type="button" className="dd-launch-x" aria-label="닫기" onClick={dismiss}>×</button>
      <img className="dd-launch-logo" src="/dearday-logo-black.png" alt="DearDay" width="1920" height="800" />
      <p className="dd-launch-kicker">COMING SOON</p>
      <h2 id="dd-launch-notice-title">2027년 1월 초<br />디어데이 정식 오픈</h2>
      <p className="dd-launch-copy">현재 디어데이는 정식 오픈을 앞두고<br />알파테스트를 진행하고 있습니다.</p>
      <p className="dd-launch-copy">더욱 다양하고 특별한 초대장을 위해<br />새로운 템플릿 디자인도 추가 제작 중입니다.</p>
      <p className="dd-launch-copy dd-launch-last">많은 관심과 기대 부탁드립니다.</p>
      <button type="button" className="dd-launch-primary" onClick={dismiss}>디어데이 둘러보기</button>
      <div className="dd-launch-footer">
        <label><input type="checkbox" checked={hideToday} onChange={(event) => setHideToday(event.target.checked)} />오늘 하루 보지 않기</label>
        <button type="button" onClick={dismiss}>닫기</button>
      </div>
    </dialog>
  );
}

export default function Home() {
  const landingRef = useRef(null);
  const fixedEdgeRef = useRef(null);
  const viewportDebugRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [landingProgramStyle, setLandingProgramStyle] = useState("editorial");
  const heroButtonsRef = useRef(null);
  const [showQuickButtons, setShowQuickButtons] = useState(false);
  const [showLandingTop, setShowLandingTop] = useState(false);
  const [heroVariant, setHeroVariant] = useState("c");
  const [headlineFontReady, setHeadlineFontReady] = useState(false);
  const [eyebrowFontReady, setEyebrowFontReady] = useState(false);
  useEffect(() => {
    const landing = landingRef.current;
    const fixedEdge = fixedEdgeRef.current;
    const debug = viewportDebugRef.current;
    const viewport = window.visualViewport;
    const mobile = window.matchMedia("(max-width: 800px)");
    const showDebug = new URLSearchParams(window.location.search).get("debugViewport") === "1";
    let frame = 0;

    const update = () => {
      frame = 0;
      if (!mobile.matches) {
        landing.style.removeProperty("--dd-landing-viewport-bottom");
        debug.hidden = true;
        return;
      }
      const fixedBottom = fixedEdge.getBoundingClientRect().bottom;
      const visualBottom = viewport ? viewport.offsetTop + viewport.height : fixedBottom;
      const difference = fixedBottom - visualBottom;
      const adjustment = viewport?.scale === 1 && viewport.height > 0 && Number.isFinite(difference)
        ? Math.round(difference)
        : 0;
      const value = `${adjustment}px`;
      if (landing.style.getPropertyValue("--dd-landing-viewport-bottom") !== value) {
        landing.style.setProperty("--dd-landing-viewport-bottom", value);
      }
      if (!showDebug) return;
      const quick = landing.querySelector(".dd-floating-quick");
      const top = landing.querySelector(".dd-landing-top-button");
      const bottom = (element) => element ? Math.round(element.getBoundingClientRect().bottom) : "—";
      debug.hidden = false;
      debug.textContent = [
        `innerHeight: ${window.innerHeight}  clientHeight: ${document.documentElement.clientHeight}`,
        `visual height: ${viewport?.height.toFixed(1) ?? "—"}  offsetTop: ${viewport?.offsetTop.toFixed(1) ?? "—"}`,
        `fixed bottom: ${Math.round(fixedBottom)}  visual bottom: ${Math.round(visualBottom)}`,
        `safe area: ${getComputedStyle(fixedEdge).paddingBottom}  adjustment: ${value}`,
        `quick bottom: ${bottom(quick)}  TOP bottom: ${bottom(top)}`,
      ].join("\n");
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, { passive: true });
    schedule();
    return () => {
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule);
      window.cancelAnimationFrame(frame);
      landing.style.removeProperty("--dd-landing-viewport-bottom");
    };
  }, []);
  useEffect(() => {
    let cancelled = false;
    const font = '500 10px "Montserrat"';
    document.fonts.load(font, "DEARDAY · MOBILE INVITATION").then((faces) => {
      if (!cancelled && faces.length > 0 && document.fonts.check(font, "DEARDAY · MOBILE INVITATION")) {
        setEyebrowFontReady(true);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    let cancelled = false;
    const font = '400 48px "Cormorant Garamond"';
    document.fonts.load(font, "소중한 날을, 더 특별하게.").then((faces) => {
      if (!cancelled && faces.length > 0 && document.fonts.check(font, "소중한 날을, 더 특별하게.")) {
        setHeadlineFontReady(true);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  const heroVideoRefs = useRef([null, null]);
  const heroFrameRequests = useRef(new WeakMap());
  const [heroVideoIndex, setHeroVideoIndex] = useState(null);
  const [heroExtraVideoAvailable, setHeroExtraVideoAvailable] = useState(true);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [authLoading, setAuthLoading] = useState("");
  const [notice, setNotice] = useState("");
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [canManageAdmin, setCanManageAdmin] = useState(false);
  const [authReturnPath, setAuthReturnPath] = useState(DEFAULT_AUTH_RETURN_PATH);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) { setAuthReady(true); return; }
    const syncSession = (session) => { setUser(session?.user || null); setAuthReady(true); };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => syncSession(session));
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let active = true;
    setCanManageAdmin(false);
    if (!user?.id) return;
    (async () => {
      try {
        const supabase = getSupabaseBrowserClient();
        const { data: { session } } = await supabase.auth.getSession();
        if (!session || session.user.id !== user.id) return;
        const response = await sessionFetch("/api/admin/menu-access", { headers: { Authorization: "Bearer " + session.access_token }, cache: "no-store" });
        const result = response.ok ? await response.json() : null;
        if (active) setCanManageAdmin(result?.canManage === true);
      } catch { if (active) setCanManageAdmin(false); }
    })();
    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get("login") === "required") {
      setAuthReturnPath(getSafeAuthReturnPath(searchParams.get("returnUrl")));
      setAuthOpen(true);
    }
  }, []);

  useEffect(() => {
    const variant = new URLSearchParams(window.location.search).get("hero");
    if (variant === "a" || variant === "b") setHeroVariant(variant);
  }, []);
  useEffect(() => {
    const buttons = heroButtonsRef.current;
    if (!buttons) return;
    const experience = document.getElementById("how");
    let frame = 0;
    const update = () => {
      frame = 0;
      const rect = buttons.getBoundingClientRect();
      const experienceRect = experience?.getBoundingClientRect();
      const experienceVisible = experienceRect && experienceRect.top < window.innerHeight && experienceRect.bottom > 0;
      setShowQuickButtons(rect.bottom < 0 && !experienceVisible);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    const observer = experience && typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(onScroll, { threshold: 0 }) : null;
    observer?.observe(experience);
    return () => {
      observer?.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    const updateTopVisibility = () => setShowLandingTop(window.scrollY > 500);
    updateTopVisibility();
    window.addEventListener("scroll", updateTopVisibility, { passive: true });
    return () => window.removeEventListener("scroll", updateTopVisibility);
  }, []);

  const cancelHeroFrame = useCallback((video) => {
    const request = heroFrameRequests.current.get(video);
    if (request === undefined) return;
    heroFrameRequests.current.delete(video);
    video.cancelVideoFrameCallback?.(request);
  }, []);

  const revealHeroVideo = useCallback((video, index) => {
    if (heroVideoRefs.current[index] !== video || video.paused || video.ended ||
        heroFrameRequests.current.has(video)) return;
    const reveal = () => {
      if (heroVideoRefs.current[index] === video && !video.paused && !video.ended) {
        setHeroVideoIndex(index);
      }
    };
    if (typeof video.requestVideoFrameCallback === "function") {
      const request = video.requestVideoFrameCallback(() => {
        if (heroFrameRequests.current.get(video) !== request) return;
        heroFrameRequests.current.delete(video);
        reveal();
      });
      heroFrameRequests.current.set(video, request);
    } else {
      reveal();
    }
  }, []);

  const attachFirstHeroVideo = useCallback((video) => {
    const previous = heroVideoRefs.current[0];
    if (previous) cancelHeroFrame(previous);
    heroVideoRefs.current[0] = video;
    if (!video) return;
    // Native autoplay can start or finish before React attaches media handlers.
    if (video.ended) {
      video.currentTime = 0;
      video.play()?.catch(() => {});
    } else if (!video.paused && video.readyState >= video.HAVE_CURRENT_DATA) {
      revealHeroVideo(video, 0);
    }
  }, [cancelHeroFrame, revealHeroVideo]);

  const advanceHeroVideo = (finishedVideo, finishedIndex) => {
    if (heroVideoRefs.current[finishedIndex] !== finishedVideo || !finishedVideo.ended) return;
    cancelHeroFrame(finishedVideo);
    const nextIndex = heroExtraVideoAvailable ? 1 - finishedIndex : 0;
    const nextVideo = heroVideoRefs.current[nextIndex];
    if (!nextVideo) return;
    nextVideo.currentTime = 0;
    const playback = nextVideo.play();
    if (playback && typeof playback.catch === "function") playback.catch(() => {
      if (nextIndex === 1) {
        setHeroExtraVideoAvailable(false);
        const original = heroVideoRefs.current[0];
        if (original) { original.currentTime = 0; original.play().catch(() => {}); }
      }
    });
  };
  const handleHeroVideoError = (index) => {
    if (index !== 1) return;
    setHeroExtraVideoAvailable(false);
    const original = heroVideoRefs.current[0];
    if (original?.paused) { original.currentTime = 0; original.play().catch(() => {}); }
  };

  const switchHero = (variant) => {
    setHeroVariant(variant);
    const url = new URL(window.location.href);
    if (variant === "a" || variant === "b") url.searchParams.set("hero", variant);
    else url.searchParams.delete("hero");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  };

  const openLogin = (returnPath = DEFAULT_AUTH_RETURN_PATH) => { setAuthReturnPath(getSafeAuthReturnPath(returnPath)); setAuthOpen(true); };
  const start = () => { if (!authReady) return; if (user) return window.location.assign("/create"); openLogin("/create"); };
  const chooseLogin = () => {
    const returnPath = getSafeAuthReturnPath(authReturnPath);
    setAuthLoading("naver");
    window.location.assign(`/api/auth/naver?returnUrl=${encodeURIComponent(returnPath)}`);
  };
  const signOut = async () => { const supabase = getSupabaseBrowserClient(); if (supabase) await signOutByUser(supabase); setUser(null); setMenuOpen(false); };
  const comingSoon = () => { setNotice("준비 중인 기능이에요."); window.setTimeout(() => setNotice(""), 2200); };

  return <main className="landing-v2" ref={landingRef}>
    <span className="dd-landing-fixed-edge" ref={fixedEdgeRef} aria-hidden="true" />
    <pre className="dd-landing-viewport-debug" ref={viewportDebugRef} hidden />
    <DearDayDesktopHeader user={user} canManageAdmin={canManageAdmin} onLogin={()=>openLogin()} onSignOut={signOut} />
    <ReviewEventBanner placement="home" userId={user?.id} />
    <header className="landing-header">
      <a className="landing-brand" href="#top" aria-label="DearDay 홈"><DearDayLogo /></a>
      <div className="landing-mobile-actions"><button aria-label="검색" onClick={comingSoon}>⌕</button><button className="landing-menu" aria-label="메뉴 열기" onClick={() => setMenuOpen(!menuOpen)}>☰</button></div>
      <a className="landing-mobile-invitations" href={user ? "/my-invitations" : "/?login=required&returnUrl=%2Fmy-invitations"} aria-label="내 초대장" title="내 초대장"><svg viewBox="0 0 24 24" width="25" height="25" fill="none" aria-hidden="true"><defs><linearGradient id="dd-sealed-envelope" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fffaf3"/><stop offset="1" stopColor="#e8d7c7"/></linearGradient></defs><rect x="2.5" y="4" width="19" height="16" rx="2.3" fill="url(#dd-sealed-envelope)" stroke="#d5bfae" strokeWidth=".8"/><path d="M3.5 5.5 12 12.2l8.5-6.7M3.5 18.5l6.3-6.1M20.5 18.5l-6.3-6.1" stroke="#c9ad98" strokeWidth=".85" strokeLinejoin="round"/><circle cx="12" cy="12.2" r="2.15" fill="#a87856" stroke="#d6b18d" strokeWidth=".65"/><circle cx="12" cy="12.2" r="1.3" fill="none" stroke="#e8cfb3" strokeWidth=".45"/><path d="M12 11.2v2M11.3 11.8l.7-.6.7.6" stroke="#e8cfb3" strokeWidth=".45" strokeLinecap="round"/></svg></a>
      <DearDayMobileDrawer open={menuOpen} onClose={() => setMenuOpen(false)} user={user} canManageAdmin={canManageAdmin} onStart={start} onLogin={() => openLogin()} onSignOut={signOut} />
    </header>

    <section className={`landing-hero dd-cinematic-hero dd-hero-variant-${heroVariant}`} id="top">
      <div className="dd-paper-scene" aria-hidden="true"><span className="dd-paper-sheet dd-paper-sheet-left" /><span className="dd-paper-sheet dd-paper-sheet-right" /><span className="dd-leaf-shadow dd-leaf-shadow-top" /><span className="dd-leaf-shadow dd-leaf-shadow-bottom" /></div>
      <div className="dd-hero-media">
      <img src="/landing/dearday-seaside-hero-poster.webp" alt="" aria-hidden="true" className="dd-hero-video dd-hero-poster" fetchPriority="high" />
      <video ref={attachFirstHeroVideo} className={`dd-hero-video dd-hero-video-layer${heroVideoIndex === 0 ? " dd-hero-video-active" : ""}`} autoPlay muted playsInline preload="auto" aria-hidden="true" onPlaying={(event) => revealHeroVideo(event.currentTarget, 0)} onEnded={(event) => advanceHeroVideo(event.currentTarget, 0)}>
        <source src="/landing/dearday-seaside-hero.mp4" type="video/mp4" />
      </video>
      <video ref={(node) => { heroVideoRefs.current[1] = node; }} className={`dd-hero-video dd-hero-video-layer${heroVideoIndex === 1 ? " dd-hero-video-active" : ""}`} muted playsInline preload="none" aria-hidden="true" onPlaying={(event) => revealHeroVideo(event.currentTarget, 1)} onEnded={(event) => advanceHeroVideo(event.currentTarget, 1)} onError={() => handleHeroVideoError(1)}>
        <source src="/landing/dearday-seaside-extra.mp4" type="video/mp4" />
      </video>
      <div className="dd-hero-shade" aria-hidden="true" />
      </div>
      <div className="dd-hero-preview-switch" role="group" aria-label="HERO 디자인 비교">
        <button type="button" className={heroVariant === "a" ? "active" : ""} aria-pressed={heroVariant === "a"} onClick={() => switchHero("a")}>A · Editorial</button>
        <button type="button" className={heroVariant === "b" ? "active" : ""} aria-pressed={heroVariant === "b"} onClick={() => switchHero("b")}>B · Cinema</button>
        <button type="button" className={heroVariant === "c" ? "active" : ""} aria-pressed={heroVariant === "c"} onClick={() => switchHero("c")}>C · Split</button>
      </div>
      <div className="landing-shell dd-hero-content">
        <div className={`dd-hero-copy-group${headlineFontReady ? " dd-hero-headline-ready" : ""}${eyebrowFontReady ? " dd-hero-eyebrow-ready" : ""}`}>
        <p className="dd-hero-eyebrow">DEARDAY · MOBILE INVITATION</p>
        {heroVariant === "a" ? <h1>소중한 날을,<br />더 특별하게.</h1> : heroVariant === "b" ? <h1>소중한 날을,<br />더 특별하게.</h1> : <h1 className="dd-hero-script-title"><span className="dd-hero-script-first">소중한 날을,</span><span className="dd-hero-script-second">더 특별하게.<svg className="dd-hero-script-flourish" viewBox="0 0 270 38" preserveAspectRatio="none" fill="none" aria-hidden="true"><path d="M2 24 C57 12 109 11 157 19 C192 25 221 28 241 19 C247 16 249 13 251 11 C245 3 236 4 237 12 C238 18 246 21 251 25 C256 21 266 15 266 9 C266 2 256 3 251 11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg></span></h1>}
        <p className="dd-hero-description">{"우리의 마음을 담아 전하는 초대장"}</p>
        </div>
        <div className="dd-hero-buttons" ref={heroButtonsRef}>
          <a className="dd-hero-button dd-hero-button-outline" href="/templates">디자인 둘러보기 <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg></a>
          <button type="button" onClick={start} className="dd-hero-button dd-hero-button-primary">무료 시안 만들기 <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M12 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6"/><path d="M16 4h4v4"/><path d="m10 14 10-10"/></svg></button>
        </div>
      </div>
      <span className="dd-hero-scroll" aria-hidden="true">SCROLL DOWN <span className="dd-scroll-chevrons"><span /><span /></span></span>
    </section>
    <nav className={`dd-floating-quick ${showQuickButtons ? "is-visible" : ""}`} aria-label="빠른 초대장 메뉴" aria-hidden={!showQuickButtons}>
      <a href="/templates" tabIndex={showQuickButtons ? 0 : -1} className="dd-floating-quick-secondary">디자인 둘러보기 <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg></a>
      <button type="button" onClick={start} tabIndex={showQuickButtons ? 0 : -1} className="dd-floating-quick-primary">무료 시안 만들기 <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M12 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6"/><path d="M16 4h4v4"/><path d="m10 14 10-10"/></svg></button>
    </nav>
    <section className="dd-features" id="benefits">
      <div className="landing-shell">
        <header className="dd-features-heading">
          <p className="dd-section-eyebrow">THE DEARDAY EXPERIENCE</p>
          <h2>초대하는 순간부터,<br /><span className="dd-features-heading-highlight">특별하게.</span></h2>
          <p>소중한 날을 더 아름답고 편리하게 만드는 DearDay의 핵심 기능을 만나보세요.</p>
        </header>
        {[
          ["01", "UNIQUE DESIGN", "흔한 초대장이 아닌, 다채로운 콘셉트의 초대장", "각종 프레임, 인생네컷, 영화 포스터, 계절 테마까지. 개성 있고 재치 있는 디자인으로 초대장을 받는 분들에게 특별한 즐거움을 선물하세요.", "theme"],
          ["02", "EVENT PROGRAM", "식순지까지 담은 초대장, 준비는 더 간편하게.", "결혼식부터 학원 설명회, 기업 행사, 송년회, 음악회까지. 종이 식순지 대신, 초대장 하나에 모든 행사 순서를 담아보세요.", "program"],
          ["03", "SPECIAL EFFECTS", "초대장을 여는 순간, 감동이 시작돼요.", "다양한 테마별 인트로, 배경 및 효과까지 특별한 연출. 행사마다 색다른 분위기를 전해요.", "effects"],
          ["04", "SMART RSVP", "참석부터 방명록까지, 더 스마트하게.", "참석 여부와 동반 인원, 식사 및 셔틀버스 이용 현황부터 소중한 축하 메시지까지. 모든 정보를 실시간으로 확인하고 간편하게 관리하세요.", "rsvp"],
          ["05", "OFFICE INVITATION", "회사 게시판에도, 간편하게 초대하세요", "종이 청첩장을 스캔하거나 모바일 초대장을 여러 번 캡처할 필요 없이, 발행한 초대장 정보로 회사 게시판에 딱 맞는 초대 이미지를 손쉽게 만들 수 있어요.", "office"],
          ["06", "INSTANT PREVIEW", "모바일에서도, 수정하고 바로 확인하세요.", "작은 모바일 화면에서도 편집은 더 편리하게. 인사말부터 표지 문구, 인트로, 행사 식순까지. 전체 미리보기 화면을 오갈 필요 없이, 편집 중인 부분만 팝업 미리보기로 바로 확인할 수 있어요.", "preview"],
          ["07", "FLEXIBLE EDITING", "발행한 뒤에도, 마음껏 바꿔보세요.", "초대장을 발행한 뒤에도 사진과 문구, 행사 정보를 수정하고 디자인까지 변경할 수 있어요. 변화하는 일정에도 편리하게 대응하세요.", "edit"],
          ["08", "ALL OCCASIONS", "인생의 순간부터, 새로운 시작까지.", "결혼 → 돌잔치 → 자녀 생일 → 부모님 칠순, 그리고 모임·행사와 개업·오픈까지. 행사별 맞춤 테마에 어울리는 연출을 제공해요.", "occasions"],
        ].map(([number, eyebrow, title, description, kind]) => (
          <article className={`dd-feature dd-feature-${kind}`} key={number}>
            <div className="dd-feature-visual" aria-label={`${title} 기능 시연 화면 자리`}>
              <div className="dd-feature-demo">
                <div className="dd-feature-demo-content">
                  <span className="dd-feature-demo-kicker">{eyebrow}</span>
                  {kind === "theme" ? <LandingConceptCarousel /> : kind === "program" ? <div className="dd-landing-program-demo">
                    <div className="dd-landing-program-switch" role="group" aria-label="식순 디자인 선택">
                      <button type="button" className={landingProgramStyle === "editorial" ? "is-active" : ""} aria-pressed={landingProgramStyle === "editorial"} onClick={() => setLandingProgramStyle("editorial")}>감성 타임라인</button>
                      <button type="button" className={landingProgramStyle === "card" ? "is-active" : ""} aria-pressed={landingProgramStyle === "card"} onClick={() => setLandingProgramStyle("card")}>카드형</button>
                    </div>
                    <div className="dd-landing-program-scroll" aria-label="예식 식순 디자인 미리보기"><div className="dd-landing-program-canvas dd-program-preview-content invitation-bottom-sheet--program invitation-bottom-sheet--program-editorial">
                      <InvitationProgram eventKind="wedding" program={normalizeProgram({enabled:true,title:PROGRAM_DEFAULTS.wedding.title,displayMode:"number",style:landingProgramStyle,items:PROGRAM_DEFAULTS.wedding.items.map((item,index)=>({id:`landing-program-${index+1}`,title:item.title,description:item.description||"",time:"",iconId:item.iconId||""}))})} />
                    </div></div>
                    <p className="dd-landing-program-note">식순 디자인을 전환해 보세요</p>
                  </div> :
                    kind === "preview" ? <LandingIntroEditorDemo /> :
                    kind === "effects" ? <LandingSpecialEffectsDemo /> :
                    kind === "rsvp" ? <LandingSmartRsvpDemo /> :
                    kind === "occasions" ? <LandingOccasionCarousel /> :
                    kind === "office" ? <LandingOfficePosterDemo /> :
                    kind === "edit" ? <LandingFlexibleEditingDemo /> :
                    <div className="dd-feature-demo-paper"><span>YOUR SPECIAL DAY</span><strong>{kind === "effects" ? "A moment to remember" : kind === "edit" ? "Make it yours" : "소중한 날을, 더 특별하게."}</strong><i /><small>DEARDAY · MOBILE INVITATION</small></div>}
                </div>
                {kind !== "theme" && kind !== "program" && kind !== "preview" && kind !== "effects" && kind !== "rsvp" && kind !== "occasions" && kind !== "office" && kind !== "edit" && <div className="dd-feature-demo-bottom">미리보기 · 영상 교체 예정</div>}
              </div>
            </div>
            <div className="dd-feature-copy">
              <div className="dd-feature-labels"><span className="dd-feature-number">{number} <span>/ 08</span></span><span className="dd-feature-eyebrow">{eyebrow}</span></div>
              <h3>{kind === "theme" ? <>흔한 초대장이 아닌, <br className="dd-feature-title-break" /><span className="dd-feature-title-highlight">다채로운 콘셉트</span>의 초대장</> : kind === "program" ? <><span className="dd-feature-title-highlight"><span className="dd-program-desktop-copy">식순지</span><span className="dd-program-mobile-copy">식순</span>까지 담은 초대장</span><span className="dd-program-desktop-copy">, 준비는 더 간편하게.</span></> : kind === "preview" ? <>모바일에서도, <br className="dd-feature-title-break" /><span className="dd-feature-title-highlight">수정하고 바로 확인하세요.</span></> : kind === "effects" ? <>초대장을 여는 순간, <br className="dd-feature-title-break" /><span className="dd-feature-title-highlight">감동이 시작돼요.</span></> : kind === "rsvp" ? <>참석부터 방명록까지, <br className="dd-feature-title-break" /><span className="dd-feature-title-highlight">더 스마트하게.</span></> : kind === "office" ? <><span className="dd-feature-title-highlight">회사 게시판</span>에도, <br className="dd-feature-title-break" />간편하게 초대하세요.</> : kind === "occasions" ? <><span className="dd-occasions-desktop-copy">인생의 순간부터, <br className="dd-feature-title-break" /><span className="dd-feature-title-highlight">새로운 시작까지.</span></span><span className="dd-occasions-mobile-copy">청첩장을 넘어, <br className="dd-feature-title-break" /><span className="dd-feature-title-highlight">다양한 행사의 초대장까지.</span></span></> : kind === "edit" ? <>발행한 뒤에도, <br className="dd-feature-title-break" /><span className="dd-feature-title-highlight">마음껏 바꿔보세요.</span></> : title}</h3>
              <p>{kind === "theme" ? <>각종 프레임, 인생네컷, 영화 포스터, 계절 테마까지. 개성 있고 재치 있는 디자인으로 초대장을 받는 분들에게 <strong className="dd-feature-description-accent">특별한 즐거움</strong>을 선물하세요.</> : kind === "program" ? <>결혼식부터 학원 설명회, 기업 행사, 송년회, 음악회까지. <strong className="dd-feature-description-accent">종이 식순지 대신, 초대장 하나에 모든 행사 순서를 담아보세요.</strong></> : kind === "preview" ? <>작은 모바일 화면에서도 편집은 더 편리하게. 인사말부터 표지 문구, 인트로, 행사 식순까지. 전체 미리보기 화면을 오갈 필요 없이, <strong className="dd-feature-description-accent">편집 중인 부분만 팝업 미리보기로 바로 확인</strong>할 수 있어요.</> : kind === "effects" ? <>다양한 테마별 인트로, 배경 및 효과까지 <strong className="dd-feature-description-accent">특별한 연출</strong>. 행사마다 색다른 분위기를 전해요.</> : kind === "rsvp" ? <>참석 여부와 동반 인원, 식사 및 셔틀버스 이용 현황부터 소중한 축하 메시지까지. 모든 정보를 <strong className="dd-feature-description-accent">실시간으로 확인하고 간편하게 관리</strong>하세요.</> : kind === "office" ? <>종이 청첩장을 스캔하거나 모바일 초대장을 여러 번 캡처할 필요 없이, <strong className="dd-feature-description-accent">발행한 초대장 정보로 회사 게시판에 딱 맞는 초대 이미지</strong>를 손쉽게 만들 수 있어요.</> : kind === "occasions" ? <>결혼부터 돌잔치, 생일, 환갑·칠순·팔순, 모임·행사와 개업·오픈까지. <strong className="dd-feature-description-accent">다양한 행사에 어울리는 맞춤 테마</strong>로 특별한 순간을 더욱 빛내보세요.</> : kind === "edit" ? <>초대장을 발행한 뒤에도 사진과 문구, 행사 정보를 수정하고 디자인까지 변경할 수 있어요. <strong className="dd-feature-description-accent">발행 후에도 자유로운 수정</strong>으로 변화하는 일정에 편리하게 대응하세요.</> : description}</p>
              <ul className="dd-feature-checks">
                {(kind === "theme" ? ["클래식부터 유니크까지 다양한 콘셉트", "취향과 분위기에 맞는 디자인 선택"] :
                  kind === "program" ? ["행사 유형에 맞춘 식순·일정 안내", "클립아트와 감성 타임라인"] :
                  kind === "preview" ? ["모바일에서도 화면 이동 없이 간편한 부분 미리보기", "PC에서는 Live Preview로 실시간 확인"] :
                  kind === "effects" ? ["인트로와 배경음악으로 감성 연출", "행사 테마별 애니메이션·특수효과"] :
                  kind === "rsvp" ? ["참석·식사·셔틀버스 이용 현황 실시간 확인", "방명록과 축하 메시지 간편 관리"] :
                  kind === "office" ? ["스캔과 캡처 없이 간편하게 제작", "회사 게시판에 맞는 이미지로 다운로드"] :
                  kind === "occasions" ? ["인생의 주요 순간부터 모임·개업까지", "행사별 테마와 맞춤 연출"] :
                  ["발행 후 내용과 사진 수정", "발행 후에도 디자인 변경"]).map((benefit) => <li key={benefit} className={kind === "office" ? "dd-office-desktop-check" : kind === "occasions" ? "dd-occasions-desktop-copy" : undefined}><span aria-hidden="true">✓</span>{benefit}</li>)}
              {kind === "office" && ["종이 청첩장을 스캔할 필요 없이", "모바일 청첩장을 여러 번 캡처할 필요 없이", "회사 게시판용 초대 이미지 자동 제작 및 다운로드"].map((benefit) => <li key={benefit} className="dd-office-mobile-check"><span aria-hidden="true">✓</span>{benefit}</li>)}
              {kind === "occasions" && ["돌잔치·생일·환갑·칠순 등 가족 행사", "송년회·워크숍·음악회 등 다양한 행사", "행사별 맞춤 디자인 지속 업데이트"].map((benefit) => <li key={benefit} className="dd-occasions-mobile-copy"><span aria-hidden="true">✓</span>{benefit}</li>)}
              </ul>
              <span className="dd-feature-pill">{kind === "theme" ? "두 사람의 취향을 담은 초대장" : kind === "program" ? "감성적인 식순·일정 안내" : kind === "preview" ? "모바일에서도 편리한 부분 미리보기" : kind === "effects" ? "테마마다 다른 특별한 연출" : kind === "rsvp" ? "실시간 참석 관리 · 방명록" : kind === "office" ? "초대장 하나로, 회사 동료들에게도 마음을 전하세요." : kind === "occasions" ? "인생의 모든 특별한 날에" : "발행 후에도 유연하게 변경"}</span>
            </div>
          </article>
        ))}
      </div>
    </section>
    <LandingInvitationExperience />
    {showLandingTop && !menuOpen && <button className="dd-landing-top-button" type="button" aria-label="랜딩페이지 맨 위로 이동" onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" })}><span aria-hidden="true">↑</span><small>TOP</small></button>}
    <div id="story" className="dd-detail-end-anchor" aria-hidden="true" />
    <BusinessFooter />
    <LaunchNotice blocked={authOpen || !authReady} />
    {notice && <p className="landing-notice" role="status">{notice}</p>}
    {authOpen && <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="간편 로그인"><div className="login-modal"><button className="modal-close" onClick={() => setAuthOpen(false)} aria-label="닫기">×</button><p className="section-kicker">WELCOME TO DEAR DAY</p><h2>3분 만에 시작하는<br /><em>우리의 청첩장</em></h2><p>간편 로그인 후 언제든 수정할 수 있어요.</p><button className="social-login naver" disabled={Boolean(authLoading)} onClick={chooseLogin}>N <span>{authLoading === "naver" ? "네이버로 연결 중..." : "네이버로 계속하기"}</span></button>{authMessage && <p role="status">{authMessage}</p>}<small>네이버 로그인 후 디어데이 약관 동의 절차가 진행됩니다.</small></div></div>}
  </main>;
}
