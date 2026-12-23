"use client";
import TimelineClipartSelect from "../../components/invitation/timeline-clipart-select";
import { normalizeTimelineClipart } from "../../lib/timeline-clipart";
import MobileInputController from "../../components/mobile-input-controller";
const HeroCoverEditHint = () => <p style={{display:"flex",alignItems:"flex-start",gap:8,margin:"4px 0 12px",padding:"12px 14px",borderRadius:10,background:"#f4efe9",color:"#756457",fontSize:13,lineHeight:1.65}}><span aria-hidden="true" style={{flexShrink:0}}>ⓘ</span><span>아래 <strong>「초대장 표지 완성하기」</strong>에서 글자 크기, 줄바꿈, 글꼴, 색상, 위치 등을 자유롭게 조정할 수 있습니다.</span></p>;
const EVENT_DATE_WARNING = "행사 날짜와 시간이 이미 지났어요. 미래 날짜와 시간으로 변경한 후 발행해 주세요.";
const todayInKorea = () => {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = type => parts.find(item => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
};
const isPastEventStart = (date, time) => {
  if (!date || !time) return false;
  const start = new Date(`${date}T${time}:00+09:00`).getTime();
  return Number.isFinite(start) && start <= Date.now();
};

import { isEventReadOnly } from "../../lib/invitation-retention";
import { openSmartstorePurchase } from "../../lib/smartstore-config";
import CreditBalance from "../../components/credit-balance";
import { HERO_FONTS } from "../../lib/hero-fonts";
import HeroWordingFontPicker from "./hero-wording-font-picker";
import { BODY_TITLE_FONT_IDS, selectedHeroWordingFontId, applyHeroWordingFont } from "../../lib/hero-wording-fonts";
import { heroPhotoSaturationValue, updateHeroPhotoChoice } from "../../lib/hero-photo-saturation";
import { HERO_USER_ZOOM_MIN, HERO_USER_ZOOM_MAX, HERO_USER_ZOOM_STEP, heroUserZoomControl, heroSlotZoomControl, updateHeroSlotZoom } from "../../lib/hero-photo-user-zoom.mjs";
import PhotoFilePicker from "../../components/photo-file-picker";
import HeroDecorationEditor from "./hero-decoration-editor";
import { createEditorPopupHistory, EditorPopupHistoryContext, useEditorPopupState } from "../../lib/editor-popup-history";
import { prepareUserHeroDecoration } from "../../lib/optimize-hero-decoration";
import HeroEnglishNameFields from "../../components/invitation/hero-english-name-fields";
import { activeHeroLayerOverrides, composeHeroTextLayers, editHeroEnglishName, heroEnglishRoles, normalizeHeroBinding, readHeroDirectText, resolveHeroText } from "../../lib/hero-text-binding";
import { getInvitationPresentation } from "../../components/invitation/presentation";
import HeroIntro from "../../components/invitation/hero-intro";
import { matchesCompletedTemplate, findLegacyCompletedTemplate, completedTemplateCardImages, resolveTemplateThumbnail } from "../../lib/completed-template-identity";

import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { heroEditorPreviewDimensions, livePreviewPhoneScale } from "../../lib/invitation-preview-layout.mjs";
import { getSupabaseBrowserClient, sessionFetch } from "../../lib/supabase/browser";
import { recordAnalytics } from "../../components/analytics-collector";
import InvitationRenderer, { TEMPLATE_IDS } from "../../components/invitation/invitation-renderer";
import TemplateScreenEffect from "../../components/invitation/template-screen-effect";
import { normalizeTemplateConfig, resolveHeroPhotoSlotSamples, TEMPLATE_FONT_OPTIONS, templateDecorationsForSlot } from "../../lib/template-config";
import { BODY_STYLE_PALETTES, normalizeBodyStyleOverrides } from "../../lib/body-style-overrides";
import BodyStyleLivePreview from "../../components/invitation/body-style-live-preview";
import InvitationMessagePreview from "../../components/invitation/invitation-message-preview";
import TemplatePreviewCanvas from "../../components/invitation/template-preview-canvas";
import HeroFrameCarousel from "../../components/invitation/hero-frame-carousel";
import AutoHeightMessageTextarea from "./auto-height-message-textarea";
import InvitationMap from "../../components/invitation/invitation-map";
import ShareActions from "../../components/share-actions";
import TransportGuide from "../../components/invitation/transport-guide";
import DearDayBrandFooter from "../../components/invitation/dearday-brand-footer";
import GrowthTimeline from "../../components/invitation/growth-timeline";
import ParentsIntro from "../../components/invitation/parents-intro";
import { parentPhotoSettings } from "../../lib/parent-photo-settings";
import CoupleIntro from "../../components/invitation/couple-intro";
import LoveStory from "../../components/invitation/love-story";
import Gallery from "../invite/[slug]/gallery";
import AccountCopy from "../invite/[slug]/account-copy";
import OptionalInvitationSections from "../invite/[slug]/optional-invitation-sections";
import InvitationNotice from "../invite/[slug]/invitation-notice";

import GalleryEditor from "./gallery-editor";
import ProgramEditor from "./program-editor";
import { normalizeProgram, restoreInvitationProgramState, hasInitializedInvitationProgram, invitationProgramTemplateKey, editInvitationProgram, applyInvitationProgramDefault, invitationProgramDefault, selectInvitationProgramSample } from "../../lib/invitation-program";
import { normalizeCoupleIntro, normalizeLoveStory } from "../../lib/wedding-story";
import { clearAutomaticTransport, transportSuggestionPatch, carDirections, TRANSPORT_AUTO_FIELDS, getAutomaticTransport, applyAutomaticTransport, editTransportField, prepareTransportPlaceSelection, mergeTransportPublic } from "../../lib/transport-autofill";
import { preparePhoto, prepareHeroPhoto, prepareKakaoSharePhoto } from "../../lib/prepare-photo";
import { normalizeNotice } from "../../lib/invitation-notice";
import { getInvitationTitle } from "../../lib/invitation-title";
import { EVENT_KIND_OPTIONS, getConfiguredEventConfig, getAllMissingRequiredFields, isExtendedEventInfoEnabled } from "../../lib/event-config";
import { getEventContactRoles } from "../../lib/event-contact-roles";
import { getEventAccountGroups } from "../../lib/event-account-groups";
import BankSelector from "../../components/bank-selector";
import DearDayLogo from "../../components/dearday-logo";
import ExtendedEventInfo from "../../components/invitation/extended-event-info";

function WeddingAutoTextarea({ value, ...props }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let previousWidth = -1;
    const resize = () => {
      if (!el.clientWidth) return;
      previousWidth = el.clientWidth;
      el.style.height = "auto";
      const border = el.offsetHeight - el.clientHeight;
      el.style.height = `${el.scrollHeight + border}px`;
    };
    resize();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
      if (el.clientWidth !== previousWidth) resize();
    }) : null;
    observer?.observe(el);
    window.addEventListener("resize", resize);
    return () => { observer?.disconnect(); window.removeEventListener("resize", resize); };
  }, [value]);
  return <textarea {...props} ref={ref} value={value} rows={1} style={{resize:"none",minHeight:46,overflowY:"hidden",boxSizing:"border-box"}} />;
}

function TransportAutoTextarea({ value, onChange, placeholder }) {
  const textareaRef = useRef(null);
  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    const resize = () => {
      element.style.height = "auto";
      element.style.height = `${Math.max(element.scrollHeight, 90)}px`;
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [value]);
  return <textarea ref={textareaRef} rows={3} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} />;
}

const DEVELOPMENT_TEMPLATE_IDS = new Set(Object.values(TEMPLATE_IDS));
const WEDDING_MESSAGE_EXAMPLES = [
  { label: "따뜻한 인사", text: "서로 다른 길을 걸어온\n두 사람이\n이제 하나의 길을\n함께 걸으려 합니다.\n소중한 분들을 모시고\n기쁨을 나누고 싶습니다.\n귀한 걸음으로\n축복해 주세요." },
  { label: "정중한 인사", text: "저희 두 사람이\n사랑과 믿음으로\n한 가정을 이루게 되었습니다.\n소중한 분들을 모시고\n뜻깊은 시작을\n함께하고자 하오니\n참석하시어\n축복해 주시면 감사하겠습니다." },
  { label: "짧고 심플하게", text: "저희 두 사람,\n평생을 함께하기로\n약속했습니다.\n새로운 시작의 순간을\n함께해 주세요." },
  { label: "감성적인 인사", text: "함께한 시간이 쌓여\n사랑이 되었고,\n이제 그 사랑으로\n한 가정을 이루려 합니다.\n저희의 새로운 시작을\n따뜻한 마음으로\n축복해 주세요." },
];
const FIRST_BIRTHDAY_MESSAGE_EXAMPLES = [
  { label: "따뜻한 초대", text: "우리 아이의 첫 번째 생일에\n소중한 분들을 초대합니다.\n함께해 주시고\n따뜻한 축복을 나누어 주세요." },
  { label: "감사한 마음", text: "작고 소중한 아이가\n저희에게 온 지\n어느덧 한 해가 되었습니다.\n첫 번째 생일의\n행복한 순간을\n감사한 분들과\n함께하고 싶습니다." },
  { label: "첫돌의 순간", text: "첫 웃음, 첫 걸음,\n그리고 첫 번째 생일.\n하루하루 사랑으로 자라온\n우리 아이의 특별한 날에\n소중한 분들을 초대합니다." },
];
const BIRTHDAY_MESSAGE_EXAMPLES = [
  { label: "밝고 신나는 초대", text: "신나는 생일 파티가 열려요!\n함께 웃고 놀며\n즐거운 추억을 만들어요.\n생일 파티에\n꼭 놀러 와 주세요!" },
  { label: "친구들에게", text: "친구들아,\n내 생일 파티에 초대할게!\n맛있는 간식도 먹고\n신나게 놀자.\n너희와 함께하면\n더 행복한 생일이 될 거야!" },
  { label: "따뜻한 초대", text: "소중한 우리 아이의\n생일을 맞아\n작은 파티를 준비했습니다.\n함께 자리해 주셔서\n즐거운 시간을 나눠 주세요." },
  { label: "짧고 귀엽게", text: "오늘의 주인공은 바로 나!\n웃음 가득한 생일 파티에\n놀러 오세요.\n우리 함께 신나게 즐겨요!" },
];
const MILESTONE_BIRTHDAY_MESSAGE_EXAMPLES = [
  { label: "정중한 초대", text: "늘 베풀어 주신\n사랑과 은혜에 감사드리며,\n소중한 분들을 모시고\n뜻깊은 자리를\n마련하였습니다.\n바쁘시더라도 참석하시어\n기쁨을 함께 나누어 주시면\n감사하겠습니다." },
  { label: "가족의 감사", text: "한평생 가족을 위해\n사랑과 정성을\n아끼지 않으신 부모님의\n뜻깊은 생신을 맞아\n작은 자리를 마련했습니다.\n소중한 걸음으로 함께하시어\n따뜻한 축복을 나누어 주세요." },
  { label: "짧고 품격 있게", text: "소중한 인연과 함께\n걸어온 세월에 감사하며\n뜻깊은 생신을 축하하는\n자리를 마련했습니다.\n귀한 걸음으로\n자리를 빛내 주시면\n감사하겠습니다." },
  { label: "감사와 축복", text: "지나온 세월의\n아름다운 순간들을 돌아보며\n감사와 축복을 나누고자 합니다.\n사랑하는 가족과\n소중한 분들을 모시고\n마련한 자리에\n함께해 주시면\n큰 기쁨이겠습니다." },
  { label: "따뜻한 초대", text: "함께한 시간만큼\n깊어진 사랑과\n감사의 마음을 담아\n특별한 하루를 준비했습니다.\n편안한 마음으로 오셔서\n웃음과 따뜻한 추억을\n함께 만들어 주세요." },
];
const GATHERING_MESSAGE_EXAMPLES = [
  { label: "일반 행사 · 정중한 초대", text: "소중한 분들을 모시고\n뜻깊은 자리를 마련했습니다.\n귀한 발걸음으로 함께하시어\n자리를 빛내 주시면 감사하겠습니다." },
  { label: "일반 행사 · 따뜻한 초대", text: "소중한 사람들과 함께할\n특별한 시간을 준비했습니다.\n따뜻한 마음과 행복한 순간을\n여러분과 함께 나누고 싶습니다." },
  { label: "식사 초대", text: "소중한 분들과 함께하는\n따뜻한 식사 자리를 마련했습니다.\n맛있는 음식과 즐거운 이야기로\n행복한 시간을 함께해 주세요." },
  { label: "모임 초대", text: "반가운 얼굴들과 함께할\n소중한 시간을 준비했습니다.\n잠시 일상에서 벗어나\n웃음과 따뜻한 이야기를 나누며\n좋은 추억을 만들어 주세요." },
  { label: "송년회", text: "한 해 동안 함께해 주신\n모든 분들께 감사드립니다.\n지나온 시간을 돌아보고\n다가올 새해를 함께 준비하는\n뜻깊은 자리에 초대합니다." },
  { label: "신년회", text: "희망찬 새해를 맞이하여\n새로운 시작을 함께하고자 합니다.\n서로의 꿈과 소망을 응원하며\n행복한 한 해를 열어가는 자리에\n여러분을 초대합니다." },
  { label: "학원·입학 설명회", text: "우리 아이들의 더 나은 성장을 위해\n소중한 자리를 마련했습니다.\n교육 방향과 학습 프로그램을 소개하고\n함께 미래를 설계하는 시간에\n학부모님을 초대합니다." },
  { label: "세미나·워크숍", text: "새로운 지식과 다양한 경험을 나누며\n함께 성장하는 자리를 마련했습니다.\n의미 있는 소통을 통해\n새로운 가능성을 발견하는 시간이\n되기를 바랍니다." },
  { label: "음악회·연주회", text: "아름다운 선율이 마음에 닿는\n특별한 순간에 여러분을 초대합니다.\n정성껏 준비한 무대에서\n음악이 전하는 감동과 여운을\n함께 느껴 보시기 바랍니다." },
  { label: "유치원·어린이집 발표회", text: "작은 꿈과 큰 설렘을 안고\n우리 아이들이 무대에 오릅니다.\n하루하루 성장하며 준비한\n사랑스러운 순간을 함께해 주시고\n따뜻한 박수와 응원을 보내주세요." },
  { label: "초청 강연회·북토크", text: "새로운 생각과 깊이 있는 이야기를\n함께 나누는 자리를 마련했습니다.\n소중한 만남을 통해\n일상에 새로운 영감과 울림을 더하는\n뜻깊은 시간이 되기를 바랍니다." },
  { label: "기업 행사·기념식", text: "변함없는 관심과 성원에\n깊은 감사의 말씀을 드립니다.\n함께 걸어온 발자취를 돌아보고\n새로운 도약을 다짐하는 자리에\n귀하를 정중히 초대합니다." },
  { label: "동창회·동문회", text: "시간이 흘러도 변하지 않는\n우리의 소중한 인연.\n반가운 얼굴들과 지난 추억을 나누고\n새로운 추억을 만들어 갈\n뜻깊은 자리에 초대합니다." },
  { label: "전시회", text: "정성과 열정을 담아 완성한\n작품들을 선보이는 자리를 마련했습니다.\n작품 속에 담긴 이야기와 감성을\n함께 나누는 소중한 시간이\n되기를 바랍니다." },
];
const OPENING_MESSAGE_EXAMPLES = [
  { label: "정중한 개업 인사", text: "많은 분들의 관심과 응원 덕분에\n새로운 시작을 하게 되었습니다.\n\n바쁘시더라도 귀한 발걸음 하시어\n축하와 격려를 보내주시면 감사하겠습니다." },
  { label: "새로운 시작", text: "오랜 시간 꿈꾸고 준비해 온\n새로운 시작을 여러분과 함께하려 합니다.\n\n설레는 첫걸음에 함께해 주세요." },
  { label: "감사의 마음", text: "늘 따뜻한 응원과 격려를 보내주신\n소중한 분들께 감사드립니다.\n\n감사의 마음을 담아 마련한 자리에\n여러분을 초대합니다." },
  { label: "따뜻하고 감성적인 초대", text: "작은 꿈에서 시작된 이야기가\n드디어 새로운 공간으로 피어납니다.\n\n소중한 분들과 함께\n그 첫 순간을 나누고 싶습니다." },
  { label: "심플한 오픈 인사", text: "설레는 마음으로 준비한 공간이\n드디어 문을 엽니다.\n\n새로운 시작에 함께해 주세요!" },
  { label: "친근하고 밝은 초대", text: "드디어 오픈합니다!\n\n정성을 다해 준비한 공간에서\n반가운 얼굴들을 만나고 싶습니다.\n부담 없이 놀러 오세요!" },
  { label: "그랜드 오픈", text: "GRAND OPEN\n\n오랜 준비 끝에 새로운 출발을 합니다.\n특별한 시작을 함께 축하해 주시고\n따뜻한 응원을 보내주세요." },
  { label: "이전·리뉴얼 오픈", text: "더욱 새로운 모습으로\n여러분을 만나 뵙게 되었습니다.\n\n한층 더 정성을 담아 준비한 공간에서\n소중한 분들을 기다리겠습니다." },
  { label: "카페·감성 공간 오픈", text: "향긋한 커피 한 잔과\n잠시 쉬어갈 수 있는 따뜻한 공간.\n\n정성을 담아 준비한 이곳에서\n여러분과 소소한 행복을 나누고 싶습니다." },
  { label: "매장·음식점 오픈", text: "좋은 것들을 함께 나누고 싶은 마음으로\n정성껏 준비했습니다.\n\n기분 좋은 만남과 즐거운 시간이 있는 곳,\n그 첫날에 여러분을 초대합니다." },
];
function HeroEditorPreview({ invitation, eventKind, templateId, templateConfig, templateAssets, fitHeight = false }) {
  const previewRef = useRef(null);
  const labelRef = useRef(null);
  const contentRef = useRef(null);
  const [dimensions, setDimensions] = useState({ width: 245, height: 310, scale: 245 / 390 });
  useLayoutEffect(() => {
    const preview = previewRef.current;
    const label = labelRef.current;
    const content = contentRef.current;
    const measure = () => {
      const hero = content.querySelector(".classic-hero,.modern-hero,.romantic-hero");
      if (!hero || preview.clientWidth === 0) return;
      const previewStyle = getComputedStyle(preview);
      const availableWidth = preview.clientWidth - parseFloat(previewStyle.paddingLeft) - parseFloat(previewStyle.paddingRight);
      let availableHeight;
      if (fitHeight) {
        // The modal gives this panel a fixed share of the available height.
        const labelHeight = label.getBoundingClientRect().height + parseFloat(getComputedStyle(label).marginBottom);
        availableHeight = preview.clientHeight - parseFloat(previewStyle.paddingTop) - parseFloat(previewStyle.paddingBottom) - labelHeight;
      }
      const maxPreviewWidth = parseFloat(previewStyle.getPropertyValue("--dd-hero-preview-max-width")) || undefined;
      const next = heroEditorPreviewDimensions(availableWidth, hero.offsetHeight, availableHeight, maxPreviewWidth);
      if (!next) return;
      setDimensions(previous => previous.scale === next.scale && previous.height === next.height ? previous : next);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(preview);
    observer.observe(content);
    observer.observe(label);
    measure();
    return () => observer.disconnect();
  }, [fitHeight]);
  return <div ref={previewRef} className="hero-editor-live-preview">
    <div ref={labelRef} className="hero-editor-live-preview-label">HERO LIVE PREVIEW · 입력 즉시 반영</div>
    <div className="hero-editor-live-preview-frame" style={{ width: dimensions.width, height: dimensions.height }}>
      <div ref={contentRef} className="hero-editor-live-preview-scaled" style={{ transform: `scale(${dimensions.scale})` }}>
        <InvitationRenderer invitation={invitation} eventKind={eventKind} templateId={templateId} templateConfig={templateConfig} templateAssets={templateAssets} />
      </div>
    </div>
  </div>;
}

const USER_SCREEN_EFFECTS = [["green", "초록 나뭇잎"], ["autumn", "가을 낙엽"], ["snow", "눈송이"], ["snowman", "감성 눈사람"], ["rose", "장미 꽃잎"], ["cherry-petal-real", "벚꽃잎 (리얼)"], ["palm-leaf", "종려나무 잎"], ["lavender", "라벤더 꽃잎"], ["daisy", "데이지 꽃"], ["heart", "하트"], ["color-confetti", "컬러 컨페티"], ["gold-silver-confetti", "골드·실버 믹스 컨페티"], ["balloon", "파스텔 풍선"], ["bubble", "비눗방울"], ["coffee-bean", "커피콩"], ["popcorn", "팝콘 낱알"]];
const latinHeroFonts = HERO_FONTS.filter(font => font.latinCss);
const INTRO_FONT_IDS = ["great-vibes","allura","alex-brush","parisienne","dancing-script","playfair-display","cormorant-garamond","cinzel","nanum-brush-script","pocheon-makgeolli",...latinHeroFonts.map(font=>font.id)];
const INTRO_RECOMMENDED_FONTS = INTRO_FONT_IDS.map(id => HERO_FONTS.find(font => font.id === id)).filter(Boolean);
function HeroPhotoSaturationSlider({ value, onChange }) {
  return <label className="dd-hero-photo-saturation">
    <span>사진 채도 · {value}%</span>
    <input type="range" min="0" max="200" step="1" value={value}
      aria-label="사진 채도" aria-valuetext={value + "%"}
      onChange={event => onChange(Number(event.target.value))} />
    <span className="dd-hero-photo-saturation-scale" aria-hidden="true"><span>흑백</span><span>원본</span><span>선명</span></span>
  </label>;
}

function HeroPhotoZoomSlider({ control, onChange }) {
  return <label style={{display:"grid",gap:5,fontSize:13}}>
    <span>사진 확대 · {control.percent}%</span>
    <input type="range" min={HERO_USER_ZOOM_MIN} max={HERO_USER_ZOOM_MAX} step={HERO_USER_ZOOM_STEP} value={control.percent} aria-label="사진 확대" aria-valuetext={control.percent + "%"} onChange={event=>onChange(Number(event.target.value)/100)} style={{width:"100%"}}/>
    <span style={{display:"flex",justifyContent:"space-between",fontSize:11,color:"#806f66"}}><span>100% (기본)</span><span>200%</span></span>
    {control.legacyOutsideRange && <small>기존 사진 배율을 유지 중이에요. 확대 조절 또는 기본 설정 초기화 시 새 범위를 적용해요.</small>}
  </label>;
}

const initialInvitation = { bodyStyleOverrides: {}, bgmMode: "none", program: { ...normalizeProgram(), style: "editorial" }, programInitialized: false, programDefaultTemplateKey: "", eventKind: "wedding", templateId: "", heroPresetId: "", heroSlotPhotos: {}, heroSlotAdjustments: {}, heroPhotoGrayscaleOverrides: {}, heroIntroOverrides: {}, heroTextOverrides: {}, heroLayerOverrides: {}, heroExtraTextLayers: [], heroPhotoFocusX: null, heroPhotoFocusY: null, heroPhotoZoom: null, heroPhotoFit: "cover", completedTemplateKey: "", rsvpEnabled: true, rsvpOptions: { mealEnabled: false, shuttleBusEnabled: false }, guestbookEnabled: true, eventTitle: "", eventSubtitle: "", hostName: "", person1Name: "", person1NameLastName: "", person1NameFirstName: "", person2Name: "", person2NameLastName: "", person2NameFirstName: "", childName: "", childNameLastName: "", childNameFirstName: "", parent1Name: "", parent2Name: "", birthDate: "", dueDate: "", age: "", anniversaryYears: "", organizationName: "", programName: "", details: "", externalLink: "", brandImageUrl: "", coverPhotoUrl: "", kakaoShareImageUrl: "",
coupleIntro: { enabled: false, title: "신랑·신부를 소개합니다", subtitle: "", groom: { photoUrl: "", intro: "", hashtags: [] }, bride: { photoUrl: "", intro: "", hashtags: [] } }, loveStory: { enabled: false, title: "우리의 이야기", beeEnabled: false, movingClipart: "none", items: [] }, parentsIntroEnabled: false, parent1PhotoUrl: "", parent1Intro: "", parent2PhotoUrl: "", parent2Intro: "", timelineEnabled: false, timelineMovingClipart: "none", timelineItems: [], parent1Phone: "", parent2Phone: "", groom: "", groomLastName: "", groomFirstName: "", groomPhone: "", groomFatherPhone: "", groomMotherPhone: "", bridePhone: "", brideFatherPhone: "", brideMotherPhone: "",
groomFatherName: "",
groomFatherDeceased: false,
groomMotherName: "",
groomMotherDeceased: false,

bride: "", brideLastName: "", brideFirstName: "",
brideFatherName: "",
brideFatherDeceased: false,
brideMotherName: "",
brideMotherDeceased: false,

date: "", time: "", venue: "", venueAddress: "", venueBuilding: "", venueDetail: "", transportPublicEnabled: false, transportPublic: "", transportCarEnabled: false, transportCar: "", transportParkingEnabled: false, transportParking: "", groomBank: "", groomAccount: "", groomAccountHolder: "", groomFatherBank: "", groomFatherAccount: "", groomFatherAccountHolder: "", groomMotherBank: "", groomMotherAccount: "", groomMotherAccountHolder: "", brideBank: "", brideAccount: "", brideAccountHolder: "", brideFatherBank: "", brideFatherAccount: "", brideFatherAccountHolder: "", brideMotherBank: "", brideMotherAccount: "", brideMotherAccountHolder: "", message: "" };
const mapClientId = process.env.NEXT_PUBLIC_NAVER_MAP_CLIENT_ID;

function Field({ label, children, fieldKey, hint, inputId }) {
  const icon = fieldKey === "date" ? "📅" : fieldKey === "time" ? "🕒" : fieldKey === "venue" ? "📍" : fieldKey === "venueAddress" ? "🗺️" : label === "상세주소" ? "🏢" : null;
  const Container = inputId ? "div" : "label";
  return <Container className="form-field" data-field-key={fieldKey || undefined}><span>{icon ? `${icon}  ` : ""}{inputId ? <label htmlFor={inputId}>{label}</label> : label}{hint && <small style={{ marginLeft: 6, fontSize: 11, fontWeight: 400, color: "#777", whiteSpace: "normal" }}>{hint}</small>}</span>{children}</Container>;
}

const parseBirthDate = value => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
  return match ? { year: match[1], month: match[2], day: match[3] } : { year: "", month: "", day: "" };
};

function BirthDateField({ label, value, onChange }) {
  const [parts, setParts] = useState(() => parseBirthDate(value));
  useEffect(() => { setParts(parseBirthDate(value)); }, [value]);
  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: 101 }, (_, index) => String(currentYear - index));
  if (parts.year && !years.includes(parts.year)) years.push(parts.year);
  const dayCount = parts.year && parts.month ? new Date(Number(parts.year), Number(parts.month), 0).getDate() : 31;
  const updatePart = (key, selected) => {
    const next = { ...parts, [key]: selected };
    const nextDayCount = next.year && next.month ? new Date(Number(next.year), Number(next.month), 0).getDate() : 31;
    if (next.day && Number(next.day) > nextDayCount) next.day = String(nextDayCount).padStart(2, "0");
    setParts(next);
    onChange(next.year && next.month && next.day ? `${next.year}-${next.month}-${next.day}` : "");
  };

  return <fieldset className="form-field birth-date-field"><legend>{label}</legend><div>
    <select aria-label={`${label} 연도`} value={parts.year} onChange={event => updatePart("year", event.target.value)}><option value="">연도</option>{years.map(year => <option key={year} value={year}>{year}년</option>)}</select>
    <select aria-label={`${label} 월`} value={parts.month} onChange={event => updatePart("month", event.target.value)}><option value="">월</option>{Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, "0")).map(month => <option key={month} value={month}>{Number(month)}월</option>)}</select>
    <select aria-label={`${label} 일`} value={parts.day} onChange={event => updatePart("day", event.target.value)}><option value="">일</option>{Array.from({ length: dayCount }, (_, index) => String(index + 1).padStart(2, "0")).map(day => <option key={day} value={day}>{Number(day)}일</option>)}</select>
  </div></fieldset>;
}

export default function CreateInvitation() {
  const [popupHistory] = useState(createEditorPopupHistory);
  const [invitation, setInvitation] = useState(initialInvitation);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const exitConfirmOpenRef = useRef(exitConfirmOpen);
  exitConfirmOpenRef.current = exitConfirmOpen;
  const [exitSaving, setExitSaving] = useState(false);
  const savedInvitationSnapshot = useRef(JSON.stringify(initialInvitation));
  const latestInvitation = useRef(invitation);
  latestInvitation.current = invitation;
  const exitDestination = useRef(null);
  const skipExitWarning = useRef(false);
  const hasUnsavedChanges = () => JSON.stringify(latestInvitation.current) !== savedInvitationSnapshot.current;
  const [expandedAccountEditors, setExpandedAccountEditors] = useState({});
  const [expandedContactEditors, setExpandedContactEditors] = useState({});
  const introPreviewRef = useRef(null);
  const [introPreviewWidth, setIntroPreviewWidth] = useState(320);
  useEffect(() => {
    const node = introPreviewRef.current;
    if (!node) return;
    const updateWidth = () => setIntroPreviewWidth(node.clientWidth);
    updateWidth();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateWidth) : null;
    observer?.observe(node);
    return () => observer?.disconnect();
  });

  const isContactEditorExpanded = (role) => expandedContactEditors[role.key] ?? Boolean(String(invitation[role.phoneKey] || "").trim() || (role.editableName && String(invitation[role.nameKey] || "").trim()));

  const accountDisclosureRef = useRef(null);
  const accountDisclosureInitialized = useRef(false);

  const isAccountEditorExpanded = (key, fields) => expandedAccountEditors[key] ?? fields.some((field) => Boolean(String(invitation[field] || "").trim()));
  const toggleAccountEditor = (key, fields, checked) => setExpandedAccountEditors((previous) => ({ ...previous, [key]: checked }));
  const [transportNotice, setTransportNotice] = useState("");
  const transportRequest = useRef(null);
  const transportAutomatic = useRef({});
  const transportRevisions = useRef({ transportPublic: 0, transportCar: 0 });
  const transportPlace = useRef(null);
  const transportAllowed = useRef(true);
  const transportLatest = useRef(invitation);
  transportLatest.current = invitation;
  useEffect(() => () => { transportRequest.current?.abort(); transportRequest.current = null; }, []);
  const [provider, setProvider] = useState("");
  const [published, setPublished] = useEditorPopupState(false, "published", popupHistory);
  const [previewOpen, setPreviewOpen] = useEditorPopupState(false, "preview", popupHistory);
  const [liveNoticeDismissed, setLiveNoticeDismissed] = useState(false);
  const [fullNoticeDismissed, setFullNoticeDismissed] = useState(false);
  const [editorStep, setEditorStep] = useState(0);
  const [stepSaving, setStepSaving] = useState(false);
  const stepSaveLock = useRef(false);
  const lastStepSavedSnapshot = useRef(null);
  const [expandedHeroTextId, setExpandedHeroTextId] = useState(null);
  const [introReplay,setIntroReplay]=useState(0);
  const [introPlaying,setIntroPlaying]=useState(false);
  const [introFontPickerOpen,setIntroFontPickerOpen]=useState(false);
  const [heroTextEditorOpen,setHeroTextEditorOpen]=useEditorPopupState(false,"hero-text",popupHistory);
  const [heroWordingFontLayerId,setHeroWordingFontLayerId]=useEditorPopupState(null,"hero-wording-font",popupHistory);
  const [heroPhotoEditorOpen,setHeroPhotoEditorOpen]=useEditorPopupState(false,"hero-photo",popupHistory);
  const [couplePreviewOpen, setCouplePreviewOpen] = useEditorPopupState(false,"couple-preview",popupHistory);
  const [parentsPreviewOpen, setParentsPreviewOpen] = useEditorPopupState(false,"parents-preview",popupHistory);
  const [loveStoryPreviewOpen, setLoveStoryPreviewOpen] = useEditorPopupState(false,"love-story-preview",popupHistory);
  const [heroTextEditorIndex,setHeroTextEditorIndex]=useState(0);
  const [heroAdjustmentLocks,setHeroAdjustmentLocks]=useState({});
  useEffect(()=>{setHeroAdjustmentLocks({});},[heroTextEditorOpen,heroTextEditorIndex]);
  const closePreview = () => setPreviewOpen(false);

  const [eventStatus, setEventStatus] = useState("draft");
  const [eventReadOnly, setEventReadOnly] = useState(false);
  const [eventReady, setEventReady] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [paymentComplete, setPaymentComplete] = useState(false);
  const [publishConfirmOpen, setPublishConfirmOpen] = useEditorPopupState(false,"publish-confirm",popupHistory);
  const [heroDecorNotice, setHeroDecorNotice] = useState("");
  const [flowNotice, setFlowNotice] = useState("");
  const [addressCopied, setAddressCopied] = useState(false);
  const [saveNotice, setSaveNotice] = useState("" );
  const [saveToastVisible, setSaveToastVisible] = useState(false);
  const [saveToastMessage, setSaveToastMessage] = useState("");
  const [saveToastIsValidation, setSaveToastIsValidation] = useState(false);
  const [loginRequired, setLoginRequired] = useState(false);
  const [mapNotice, setMapNotice] = useState("주소를 입력하면 지도를 확인할 수 있어요.");
  const [mapRevision, setMapRevision] = useState(0);
  const [venueBuildingAuto, setVenueBuildingAuto] = useState(false);
  const [placeResults, setPlaceResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [eventSlug, setEventSlug] = useState("");
  const [templateOptions, setTemplateOptions] = useState([]);
  const [templateOptionsStatus, setTemplateOptionsStatus] = useState("loading");
  const [eventTypeConfigs, setEventTypeConfigs] = useState([]);
  const [bgmTracks, setBgmTracks] = useState([]);
  const [bgmInfoTrack, setBgmInfoTrack] = useEditorPopupState(null,"bgm-info",popupHistory);
  const [uploadingBgm, setUploadingBgm] = useState(false);
  const [bgmNotice, setBgmNotice] = useState("");
  const [heroOptions, setHeroOptions] = useState([]);
  const [completedCardImages, setCompletedCardImages] = useState(null);
  const [programLoading,setProgramLoading] = useState(false);
  const [programNotice,setProgramNotice] = useState("");
  const [programDefaultSelection,setProgramDefaultSelection] = useState(null);
  const programKind = invitation.eventKind;
  const programTemplateKey = invitationProgramTemplateKey(invitation,true);
  const programEnabled = invitation.program?.enabled === true;
  const currentProgramSample = programDefaultSelection?.kind === programKind && programDefaultSelection?.templateKey === programTemplateKey
    ? programDefaultSelection : null;
  const defaultProgram = programKind === "wedding" ? invitationProgramDefault(programKind,null)
    : currentProgramSample?.sample ? invitationProgramDefault(programKind,currentProgramSample.sample) : null;
  useEffect(() => {
    if (!programEnabled || programKind === "wedding" || currentProgramSample) return;
    let active = true;
    fetchProgramSample(programKind,programTemplateKey).then(sample => {
      if (active) setProgramDefaultSelection({kind:programKind,templateKey:programTemplateKey,sample});
    }).catch(error => {
      if (active) setProgramDefaultSelection({kind:programKind,templateKey:programTemplateKey,error:error.message});
    });
    return () => { active = false; };
  }, [programEnabled,programKind,programTemplateKey,currentProgramSample]);
  const programRequest=useRef(0);
  useEffect(()=>()=>{programRequest.current++;},[]);
  const [collectionThumbnailItems, setCollectionThumbnailItems] = useState([]);
  const [templateRender, setTemplateRender] = useState({ templateId: "", eventKind: "", status: "idle", config: null, assets: {} });
  const [templateRevision, setTemplateRevision] = useState(0);
  const [templateNotice, setTemplateNotice] = useState("");
  const [designPickerOpen, setDesignPickerOpen] = useEditorPopupState(null,"design-picker",popupHistory);
  const [bodyStylePreviewOpen, setBodyStylePreviewOpen] = useState(false);
  const [bodyPaletteOpen, setBodyPaletteOpen] = useState(true);
  const [bodyColorsOpen, setBodyColorsOpen] = useState(true);
  const [bodyFontPicker, setBodyFontPicker] = useEditorPopupState(null,"body-font",popupHistory);
  const [submitting, setSubmitting] = useState("");
  const [galleryBusy, setGalleryBusy] = useState(false);
  const [galleryPhotos, setGalleryPhotos] = useState([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoUploadTarget, setPhotoUploadTarget] = useState(null);
  const [photoUploadError, setPhotoUploadError] = useState(null);
  const [photoNotice, setPhotoNotice] = useState("");
  const [kakaoSharePhotoNotice, setKakaoSharePhotoNotice] = useState("");
  const [kakaoCrop, setKakaoCrop] = useState(null);
  const [kakaoCropY, setKakaoCropY] = useState(50);
  const photoBusy = useRef(false);
  const preUploadSave = useRef(null);
  const saveToastTimer = useRef(null);
  const [mapContainer, setMapContainer] = useState(null);
  const mapInstance = useRef(null);
  const mapMarker = useRef(null);
  const lastMappedAddress = useRef("");
  const livePreviewRef = useRef(null);
  const livePreviewPanelRef = useRef(null);
  useLayoutEffect(() => {
    const panel = livePreviewPanelRef.current;
    const phone = livePreviewRef.current?.parentElement;
    const layout = panel?.parentElement;
    if (!panel || !phone || !layout) return;

    const measure = () => {
      if (!phone.offsetWidth || !phone.offsetHeight) return;
      const panelStyle = getComputedStyle(panel);
      const pixels = value => parseFloat(value) || 0;
      // Fit the visible panel, rather than reserving its initial document offset.
      // Once sticky, its viewport top (and therefore the scale) stays constant.
      const panelTop = Math.max(panel.getBoundingClientRect().top, pixels(panelStyle.top));
      const bottomInset = 16;
      const availableWidth = panel.clientWidth - pixels(panelStyle.paddingLeft) - pixels(panelStyle.paddingRight);
      // offsetTop may be relative to an ancestor outside the sticky panel.
      // The phone uses top-center transform origin, so its visual top is unscaled.
      const phoneTopInset = phone.getBoundingClientRect().top - panel.getBoundingClientRect().top;
      const availableHeight = document.documentElement.clientHeight - panelTop - phoneTopInset - bottomInset;
      const scale = livePreviewPhoneScale(phone.offsetWidth, phone.offsetHeight, availableWidth, availableHeight);
      if (scale === null) return;
      panel.style.setProperty("--dd-live-phone-transform", scale < 1 ? "scale(" + scale + ")" : "none");
      panel.style.setProperty("--dd-live-phone-reduction", phone.offsetHeight * (1 - scale) + "px");
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(layout);
    observer?.observe(phone);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure);
      observer?.disconnect();
      panel.style.removeProperty("--dd-live-phone-transform");
      panel.style.removeProperty("--dd-live-phone-reduction");
    };
  }, []);
  const templateSelectionChanged = useRef(false);
  const templatePreviewRequest = useRef(0);

  // All render-data writes go through this effect. Selection, restoration and save
  // only change its inputs; an obsolete request can never commit another theme.
  useEffect(() => {
    const requestId = ++templatePreviewRequest.current;
    if (!eventReady || !invitation.templateId) return;
    const { templateId, eventKind, completedTemplateKey, heroPresetId } = invitation;
    const controller = new AbortController();
    const isCurrent = () => !controller.signal.aborted && requestId === templatePreviewRequest.current;
    const fetchJson = async (url, headers) => {
      const response = await fetch(url, { cache: "no-store", signal: controller.signal, headers });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "템플릿 디자인을 불러오지 못했어요.");
      return result;
    };
    setTemplateRender(current => current.templateId === templateId && current.eventKind === eventKind && current.status === "ready"
      ? current : { templateId, eventKind, status: "loading", config: null, assets: {} });
    setTemplateNotice("");
    (async () => {
      try {
        let renderData = null;
        if (eventSlug) {
          const client = getSupabaseBrowserClient();
          const { data: { session } } = client ? await client.auth.getSession() : { data: {} };
          if (!isCurrent()) return;
          if (!session) throw new Error("로그인 후 초대장 디자인을 다시 불러와 주세요.");
          const result = await fetchJson(`/api/events?slug=${encodeURIComponent(eventSlug)}`, { Authorization: `Bearer ${session.access_token}` });
          // A locally restored/changed template must not use the saved Event's config.
          if (result.event?.template_id === templateId) renderData = result;
        }
        if (!isCurrent()) return;
        if (!renderData && DEVELOPMENT_TEMPLATE_IDS.has(templateId)) {
          renderData = { templateConfig: null, templateAssets: {} };
        }
        if (!renderData && completedTemplateKey) {
          const result = await fetchJson(`/api/templates/collection/${encodeURIComponent(completedTemplateKey)}`);
          if (!matchesCompletedTemplate(result.item, heroPresetId, templateId)) {
            throw new Error("선택한 완성 템플릿 정보가 일치하지 않아요. 템플릿을 다시 선택해 주세요.");
          }
          renderData = result;
        }
        if (!isCurrent()) return;
        if (!renderData) {
          const result = await fetchJson(`/api/events?templateId=${encodeURIComponent(templateId)}`);
          if (result.templateId !== templateId) throw new Error("선택한 템플릿 정보를 확인하지 못했어요.");
          renderData = result;
        }
        if (!isCurrent()) return;
        if (!renderData.templateConfig && !DEVELOPMENT_TEMPLATE_IDS.has(templateId)) {
          throw new Error("템플릿 디자인을 불러오지 못했어요. 다시 시도해 주세요.");
        }
        setTemplateRender({ templateId, eventKind, status: "ready", config: renderData.templateConfig || null, assets: renderData.templateAssets || {} });
      } catch (error) {
        if (!isCurrent()) return;
        setTemplateRender({ templateId, eventKind, status: "error", config: null, assets: {} });
        setTemplateNotice(error.message || "템플릿 디자인을 불러오지 못했어요.");
      }
    })();
    return () => controller.abort();
  }, [eventReady, invitation.templateId, invitation.eventKind, invitation.completedTemplateKey, invitation.heroPresetId, eventSlug, previewOpen, templateRevision]);

  const focusMap = (point) => {
    const maps = window.naver?.maps;
    const map = mapInstance.current;
    if (!maps || !map || !point) return false;
    maps.Event?.trigger(map, "resize");
    map.setCenter(point);
    map.setZoom(16);
    if (mapMarker.current) mapMarker.current.setPosition(point);
    else mapMarker.current = new maps.Marker({ position: point, map });
    setMapNotice("장소 위치를 찾았어요.");
    return true;
  };

  const geocodeAddress = (value, { updateAddress = true } = {}) => {
    const address = value?.trim();
    if (!address) return setMapNotice("기본주소를 입력해 주세요.");
    const maps = window.naver?.maps;
    if (!maps?.Service?.geocode || !mapInstance.current) return setMapNotice("지도를 준비 중이에요.");
    maps.Service.geocode({ query: address }, (status, response) => {
      if (status !== maps.Service.Status.OK || !response.v2.addresses?.[0]) return setMapNotice("주소를 찾지 못했어요. 도로명 주소를 다시 확인해 주세요.");
      const result = response.v2.addresses[0];
      const buildingName = (result.addressElements || []).find((element) => element.types?.includes("BUILDING_NAME"))?.longName?.trim() || "";
      let normalizedAddress = (result.roadAddress || result.jibunAddress || address).trim();
      if (buildingName && normalizedAddress.endsWith(" " + buildingName)) normalizedAddress = normalizedAddress.slice(0, -(buildingName.length + 1)).trim();
      else if (buildingName && normalizedAddress.endsWith(" (" + buildingName + ")")) normalizedAddress = normalizedAddress.slice(0, -(buildingName.length + 3)).trim();
      lastMappedAddress.current = updateAddress ? normalizedAddress : address;
      if (updateAddress) {
        setInvitation((current) => ({ ...current, venueAddress: normalizedAddress, venueBuilding: buildingName }));
        setVenueBuildingAuto(Boolean(buildingName));
      }
      focusMap(new maps.LatLng(Number(result.y), Number(result.x)));
    });
  };

  useEffect(() => {
    const initializeEditor = async () => {
    setProvider(window.localStorage.getItem("dear-day-provider") || "게스트");
    const query = new URLSearchParams(window.location.search);
    const slug = query.get("slug") || "";
    // A URL slug is the only way to enter edit mode. A plain /create starts a new event.
    setEventSlug(slug);
    if (!slug) {
      let startedFromTemplate=false;
      if (query.get("template")) {
        try {
          const selected=JSON.parse(window.localStorage.getItem("dear-day-template-start")||"null");
          if (selected?.templateKey===query.get("template")&&selected.heroPresetId&&selected.templateId) {
            setInvitation(current=>{const next={...current,eventKind:selected.eventKind||"wedding",heroPresetId:selected.heroPresetId,templateId:selected.templateId,completedTemplateKey:selected.templateKey,programDefaultTemplateKey:selected.templateKey};savedInvitationSnapshot.current=JSON.stringify(next);return next;});
            startedFromTemplate=true;
          }
        } catch {}
      }
      // New invitations start with a clean baseline, including preselected designs.
      if (!startedFromTemplate) savedInvitationSnapshot.current = JSON.stringify(initialInvitation);
      setEventReady(true);
      if (startedFromTemplate) setEditorStep(0);
    }
    if (!slug && query.get("resume") === "draft") {
      try {
        const draft = JSON.parse(window.localStorage.getItem("dear-day-draft") || "null");
        if (draft && typeof draft === "object") { const restored = { ...initialInvitation, ...draft, timelineMovingClipart: normalizeTimelineClipart(draft.timelineMovingClipart), ...restoreInvitationProgramState(draft), coupleIntro: normalizeCoupleIntro(draft.coupleIntro), loveStory: normalizeLoveStory(draft.loveStory) }; setInvitation(restored); savedInvitationSnapshot.current = JSON.stringify(restored); }
      } catch {
        setSaveNotice("기기에 저장된 작성 내용을 불러오지 못했어요.");
      }
    }
    };
    initializeEditor();
  }, []);
  useEffect(() => () => window.clearTimeout(saveToastTimer.current), []);
  useEffect(() => {
    if (livePreviewRef.current) livePreviewRef.current.scrollTop = 0;
  }, [invitation.coverPhotoUrl, invitation.templateId, templateRender.config]);
  useEffect(() => {
    if (!previewOpen && !checkoutOpen && !paymentComplete && !publishConfirmOpen && !published) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [previewOpen, checkoutOpen, paymentComplete, publishConfirmOpen, published]);
  useEffect(() => {
    const slug = new URLSearchParams(window.location.search).get("slug");
    if (!slug) return;
    const controller = new AbortController();
    const loadEvent = async () => {
      try {
      const supabase = getSupabaseBrowserClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (controller.signal.aborted) return;
      if (!session) return setSaveNotice("로그인 후 임시저장을 열 수 있어요.");
      const response = await sessionFetch(`/api/events?slug=${encodeURIComponent(slug)}`, { cache: "no-store", signal: controller.signal, headers: { Authorization: `Bearer ${session.access_token}` } });
      const result = await response.json().catch(() => ({}));
      if (controller.signal.aborted) return;
      if (!response.ok || !result.event) return setSaveNotice(result.error || "초대장을 찾지 못했어요.");
      const status = result.event.status || "draft";
      if (isEventReadOnly(result.event)) {
        setEventReadOnly(true);
        window.location.replace("/my-invitations");
        return;
      }
      const query = new URLSearchParams(window.location.search);
      let restoredInvitation = { ...initialInvitation, ...result.event.settings, timelineMovingClipart: normalizeTimelineClipart(result.event.settings?.timelineMovingClipart), eventKind: result.event.kind || result.event.settings?.eventKind || "wedding", templateId: result.event.template_id || result.event.settings?.templateId || "", heroPresetId: result.event.hero_preset_id || result.event.settings?.heroPresetId || "", ...restoreInvitationProgramState(result.event.settings), coupleIntro: normalizeCoupleIntro(result.event.settings?.coupleIntro), loveStory: normalizeLoveStory(result.event.settings?.loveStory) };
      if (query.get("resume") === "draft") {
        try {
          const draft = JSON.parse(window.localStorage.getItem("dear-day-draft") || "null");
          if (draft && typeof draft === "object") restoredInvitation = { ...initialInvitation, ...draft, timelineMovingClipart: normalizeTimelineClipart(draft.timelineMovingClipart), ...restoreInvitationProgramState(draft), coupleIntro: normalizeCoupleIntro(draft.coupleIntro), loveStory: normalizeLoveStory(draft.loveStory) };
        } catch {
          // Keep the server version when the device draft cannot be read.
        }
      }
      setInvitation(restoredInvitation);
      savedInvitationSnapshot.current = JSON.stringify(restoredInvitation);
      templateSelectionChanged.current = false;
      setEventSlug(result.event.slug);
      setEventStatus(status);
      setEventReady(true);
      setSaveNotice(status === "paid" ? "결제완료 초대장을 불러왔어요." : status === "published" ? "발행된 초대장을 불러왔어요." : "임시저장을 불러왔어요.");
      if (status === "paid" && query.get("preview") === "final") setPreviewOpen(true);
      if (status === "paid" && query.get("publish") === "ready") setPublishConfirmOpen(true);
      } catch {
        if (!controller.signal.aborted) setSaveNotice("초대장을 불러오지 못했어요. 다시 시도해 주세요.");
      }
    };
    loadEvent();
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const loadEventTypeConfigs = async () => {
      try {
        const response = await fetch("/api/event-types", { cache: "no-store" });
        const result = await response.json().catch(() => ({}));
        if (response.ok) setEventTypeConfigs(result.types || []);
      } catch {}
    };
    loadEventTypeConfigs();
  }, [invitation.eventKind]);
  useEffect(() => {
    const loadBgmTracks = async () => {
      try { const response = await fetch("/api/bgm"); const result = await response.json().catch(() => ({})); if (response.ok) setBgmTracks(result.tracks || []); } catch {}
    };
    loadBgmTracks();
  }, []);
  useEffect(() => {
    if (!eventReady) return;
    const controller = new AbortController();
    const loadHeroes = async () => {
      try { const response=await fetch("/api/hero-presets", { signal: controller.signal }); const result=await response.json().catch(()=>({})); if(!controller.signal.aborted&&response.ok) { const heroes=(result.presets||[]).filter(hero=>(hero.event_kind||"wedding")===invitation.eventKind); setHeroOptions(heroes); setInvitation(current=>current.eventKind!==invitation.eventKind||current.heroPresetId||!heroes[0]?current:{...current,heroPresetId:heroes[0].id}); } } catch {}
    };
    loadHeroes();
    return () => controller.abort();
  }, [eventReady, invitation.eventKind]);
  // Fetch completed-template images once for individual card fallbacks.
  useEffect(() => {
    if (!eventReady) return;
    const controller = new AbortController();
    fetch("/api/templates/collection", { signal: controller.signal, cache: "no-store" })
      .then(response => response.ok ? response.json() : { items: [] })
      .then(result => { if (!controller.signal.aborted) setCollectionThumbnailItems(result.items || []); })
      .catch(() => {});
    return () => controller.abort();
  }, [eventReady]);
  useEffect(() => {
    if (!eventReady) return;
    let cancelled = false;
    setTemplateOptions([]);
    setTemplateOptionsStatus("loading");
    const loadTemplates = async () => {
      try {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error("템플릿 목록을 불러오지 못했어요.");
        const { data, error } = await supabase.from("templates").select("id,name,event_kind,status,is_visible,template_assets(id,asset_type,storage_bucket,storage_path,is_active)").eq("status","on_sale").eq("is_visible",true).order("sort_order", { ascending: true });
        if (cancelled) return;
        if (error) throw error;
      const templates = (data || []).filter(template=>(template.event_kind||"wedding")===invitation.eventKind).map((template) => {
        const thumbnail = template.template_assets?.find((asset) => asset.asset_type === "thumbnail" && asset.is_active);
        const thumbnailUrl = thumbnail?.storage_bucket && thumbnail?.storage_path
          ? supabase.storage.from(thumbnail.storage_bucket).getPublicUrl(thumbnail.storage_path).data.publicUrl
          : "";
        return { id: template.id, name: template.name, thumbnailUrl };
      });
      setTemplateOptions(templates);
      setTemplateOptionsStatus(templates.length ? "ready" : "empty");
      const firstTemplateId = templates[0]?.id || "";
      setInvitation((current) => cancelled || current.eventKind !== invitation.eventKind || current.templateId || !firstTemplateId
        ? current : { ...current, templateId: firstTemplateId });
      } catch {
        if (!cancelled) setTemplateOptionsStatus("error");
      }
    };
    loadTemplates();
    return () => { cancelled = true; };
  }, [eventReady, invitation.eventKind]);
  useEffect(() => {
    if (!mapClientId || !mapContainer) return;
    const scriptId = "naver-map-sdk";
    let disposed = false;
    const createMap = () => {
      if (disposed || !window.naver?.maps) return;
      mapInstance.current?.destroy?.();
      mapMarker.current = null;
      lastMappedAddress.current = "";
      mapInstance.current = new window.naver.maps.Map(mapContainer, { center: new window.naver.maps.LatLng(37.5665, 126.978), zoom: 13, zoomControl: false });
      setMapRevision((current) => current + 1);
    };
    const existing = document.getElementById(scriptId);
    if (existing) existing.addEventListener("load", createMap);
    else {
      const script = document.createElement("script");
      script.id = scriptId;
      script.src = `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${mapClientId}&submodules=geocoder`;
      script.async = true;
      script.addEventListener("load", createMap);
      document.head.appendChild(script);
    }
    createMap();
    return () => {
      disposed = true;
      document.getElementById(scriptId)?.removeEventListener("load", createMap);
      mapInstance.current?.destroy?.();
      mapInstance.current = null;
      mapMarker.current = null;
    };
  }, [mapContainer]);
  useEffect(() => {
    if (!invitation.venueAddress?.trim()) return setMapNotice("주소를 입력하면 지도를 확인할 수 있어요.");
    if (lastMappedAddress.current === invitation.venueAddress.trim()) return;
    geocodeAddress(invitation.venueAddress, { updateAddress: false });
  }, [invitation.venueAddress, mapRevision]);
  const changeEventKind = (nextEventKind) => {
    if (!nextEventKind || nextEventKind === invitation.eventKind) return;
    if (eventStatus === "published") {
      window.alert("발행된 초대장은 행사 유형을 변경할 수 없어요. 같은 행사 유형의 템플릿만 변경할 수 있습니다.");
      return;
    }
    const selectionKeys = new Set(["eventKind", "templateId", "heroPresetId", "completedTemplateKey", "programDefaultTemplateKey", "heroIntroOverrides", "heroTextOverrides", "heroLayerOverrides", "heroExtraTextLayers", "heroPhotoFocusX", "heroPhotoFocusY", "heroPhotoZoom"]);
    const hasEnteredData = Object.keys(initialInvitation).some((key) => {
      if (selectionKeys.has(key)) return false;
      return JSON.stringify(invitation[key] ?? initialInvitation[key]) !== JSON.stringify(initialInvitation[key]);
    });
    if (hasEnteredData && !window.confirm("행사 유형을 변경하시겠습니까?\n\n기존에 입력한 초대장 정보가 초기화됩니다.\n이 작업은 되돌릴 수 없습니다.")) return;
    programRequest.current++;
    setProgramLoading(false);
    setProgramNotice("");
    ++templatePreviewRequest.current;
    setInvitation(current => ({ ...current, ...initialInvitation, eventKind: nextEventKind }));
    setTemplateRender({ templateId: "", eventKind: nextEventKind, status: "idle", config: null, assets: {} });
    setTemplateOptions([]);
    setTemplateOptionsStatus("loading");
    setTemplateNotice("");
    templateSelectionChanged.current = false;
  };
  const update = (key, value) => {
    if (TRANSPORT_AUTO_FIELDS.includes(key)) {
      transportRevisions.current[key]++;
      delete transportAutomatic.current[key];
    }
    const next = TRANSPORT_AUTO_FIELDS.includes(key) ? editTransportField(latestInvitation.current, key, value) : { ...latestInvitation.current, [key]: value };
    latestInvitation.current = next;
    setInvitation(next);
  };
  // Reconcile finalized Korean IME values on compositionend and blur.
  const commitTextInput = (key, event) => {
    const value = event.currentTarget.value;
    if (latestInvitation.current[key] !== value) update(key, value);
  };
  async function fetchProgramSample(kind,templateKey) {
    const response=await fetch("/api/templates/collection?"+new URLSearchParams({programKind:kind,templateKey}),{cache:"no-store"});
    const result=await response.json().catch(()=>null);
    if(!response.ok||!result||!Object.hasOwn(result,"program"))throw Error(result?.error||"기본 식순을 불러오지 못했어요.");
    return selectInvitationProgramSample(result.program,null);
  }
  const updateProgram = value => setInvitation(current => editInvitationProgram(current,value));
  const loadProgramDefaults = async () => {
    if(programLoading)return;
    const current=latestInvitation.current;
    const kind=current.eventKind;
    const templateKey=invitationProgramTemplateKey(current);
    const request=++programRequest.current;
    setProgramLoading(true);setProgramNotice("");
    try{
      const sample=kind==="wedding"?null:await fetchProgramSample(kind,templateKey);
      if(request!==programRequest.current)return;
      setProgramDefaultSelection({kind,templateKey,sample});
      setInvitation(value=>applyInvitationProgramDefault(value,kind,templateKey,sample));
    }catch(error){
      if(request===programRequest.current)setProgramNotice(error.message||"기본 식순을 불러오지 못했어요. 다시 시도해 주세요.");
    }finally{
      if(request===programRequest.current)setProgramLoading(false);
    }
  };
  const restoreProgramDefaults = () => {
    if (!defaultProgram || !programEnabled) return;
    setInvitation(value=>applyInvitationProgramDefault(value,programKind,programTemplateKey,defaultProgram,true));
  };
  const toggleUserProgram = enabled => {
    if(programLoading)return;
    const current=latestInvitation.current;
    if(enabled && currentProgramSample?.error)setProgramDefaultSelection(null);
    if(enabled&&!hasInitializedInvitationProgram(current))void loadProgramDefaults();
    else updateProgram({...normalizeProgram(current.program),enabled});
  };
  const uploadBgm = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || uploadingBgm || submitting) return;
    if (!/\.mp3$/i.test(file.name) || !["audio/mpeg", "audio/mp3"].includes(file.type)) return setBgmNotice("MP3 파일만 업로드할 수 있어요.");
    if (file.size > 10 * 1024 * 1024) return setBgmNotice("음악은 최대 10MB까지 업로드할 수 있어요.");
    setUploadingBgm(true); setBgmNotice("음악을 업로드하고 있어요.");
    try {
      const supabase=getSupabaseBrowserClient();
      if(!supabase) throw new Error("음악 저장 서비스를 준비하지 못했어요.");
      const {data:{session}}=await supabase.auth.getSession();
      if(!session) throw new Error("로그인 후 음악을 첨부할 수 있어요.");
      const response=await fetch("/api/bgm-upload",{method:"POST",headers:{ "X-Event-Slug": await uploadEventSlug(),"Content-Type":"audio/mpeg",Authorization:"Bearer "+session.access_token},body:file});
      const result=await response.json().catch(()=>({}));
      if(!response.ok||!result.path||!result.url) throw new Error(result.error||"음악 업로드에 실패했어요.");
      const oldPath=invitation.userBgmUploadPath;
      setInvitation(current=>({...current,bgmMode:"upload",userBgmUploadPath:result.path,userBgmUploadName:file.name,userBgmUploadUrl:result.url}));
      if(oldPath&&oldPath!==result.path) fetch("/api/bgm-upload",{method:"DELETE",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},body:JSON.stringify({path:oldPath})}).catch(()=>{});
      setBgmNotice("음악을 첨부했어요. 임시 저장 또는 발행으로 반영해 주세요.");
    } catch(error){ setBgmNotice(error.message||"음악 업로드에 실패했어요."); }
    finally{ setUploadingBgm(false); }
  };
  const deleteUploadedBgm = async () => {
    const path=invitation.userBgmUploadPath;
    setInvitation(current=>({...current,userBgmUploadPath:"",userBgmUploadName:"",userBgmUploadUrl:"",bgmMode:"none"}));
    if(!path) return;
    try{const supabase=getSupabaseBrowserClient();const {data:{session}}=await supabase.auth.getSession();if(session)await fetch("/api/bgm-upload",{method:"DELETE",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},body:JSON.stringify({path})});}catch{}
    setBgmNotice("업로드한 음악을 삭제했어요.");
  };
  const uploadPhoto = async (event, slotId = null) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || photoBusy.current || submitting || galleryBusy) return;
    photoBusy.current = true;
    setUploadingPhoto(true);
    const target = slotId ? `hero:${slotId}` : "cover";
    setPhotoUploadTarget(target);
    setPhotoNotice("사진을 준비하고 있어요.");
    try {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) throw new Error("사진 저장 서비스를 준비하지 못했어요.");
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("로그인 후 사진을 첨부할 수 있어요.");
      // WebP is optional: existing Supabase buckets may allow JPEG only.
      const prepared = await prepareHeroPhoto(file);
      const send = async (photo, mime) => {
        const response = await fetch("/api/photos", { method: "POST", headers: { "X-Event-Slug": await ensureEventSlugForUpload(), "Content-Type": mime, Authorization: "Bearer " + session.access_token }, body: photo });
        const result = await response.json().catch(() => ({}));
        return { response, result };
      };
      setPhotoNotice("사진을 업로드하고 있어요.");
      let { response, result } = await send(prepared.photo, prepared.format === "webp" ? "image/webp" : "image/jpeg");
      let fallback = false;
      if (!response.ok && prepared.format === "webp" && result.error === "WEBP_UPLOAD_FAILED") {
        fallback = true;
        ({ response, result } = await send(prepared.jpeg, "image/jpeg"));
      }
      if (!response.ok || !result.url) throw new Error(result.error || "사진 업로드에 실패했어요.");
      if (slotId) setInvitation(current => ({...current,heroSlotPhotos:{...(current.heroSlotPhotos||{}),[slotId]:result.url}}));
      else update("coverPhotoUrl", result.url);
      const kb = (bytes) => bytes == null ? "측정 불가" : `${Math.round(bytes / 1024)}KB`;
      const finalFormat = fallback ? "JPEG (WebP 저장 실패 후 재시도)" : prepared.format.toUpperCase();
      setPhotoNotice(`사진 첨부 완료 · JPEG ${kb(prepared.jpeg.size)} / WebP ${kb(prepared.webpSize)} · 최종 ${finalFormat} ${kb(fallback ? prepared.jpeg.size : prepared.photo.size)} · ${prepared.reason}. 임시 저장 또는 발행으로 반영해 주세요.`);
    } catch (error) {
      setPhotoNotice(error.message || "사진을 읽지 못했어요. 다른 사진으로 다시 시도해 주세요.");
    } finally {
      photoBusy.current = false;
      setPhotoUploadTarget(null); setUploadingPhoto(false);
    }
  };
  const updateHeroDecor = (presetId, id, modify) => {
    setInvitation(current => {
      const previous = current.heroDecorOverrides || {};
      const layers = { ...previous[presetId] };
      const value = modify(layers[id] || {});
      if (Object.keys(value).length) layers[id] = value;
      else delete layers[id];
      const next = { ...previous };
      if (Object.keys(layers).length) next[presetId] = layers;
      else delete next[presetId];
      return { ...current, heroDecorOverrides: next };
    });
  };
  const uploadHeroDecor = async (event, id) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    const presetId = invitation.heroPresetId;
    if (!file || !presetId || photoBusy.current || submitting || galleryBusy) return;
    photoBusy.current = true;
    setUploadingPhoto(true);
    setPhotoUploadTarget(`decor:${id}`);
    setHeroDecorNotice("장식 이미지를 준비하고 있어요.");
    try {
      const client = getSupabaseBrowserClient();
      const session = client && (await client.auth.getSession()).data.session;
      if (!session) throw new Error("로그인한 후 장식 이미지를 선택해 주세요.");
      const body = await prepareUserHeroDecoration(file);
      const response = await fetch("/api/photos", { method: "POST",
        headers: { "X-Event-Slug": await ensureEventSlugForUpload(), "Content-Type": "image/webp",
          Authorization: `Bearer ${session.access_token}` }, body });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.url) {
        throw new Error(data.error === "WEBP_UPLOAD_FAILED" ? "WebP 장식을 저장하지 못했어요. 기존 장식은 그대로 유지됩니다." :
          data.error || "장식 이미지를 저장하지 못했어요.");
      }
      updateHeroDecor(presetId, id, current => ({ ...current, url: data.url, visible: true }));
      setHeroDecorNotice("장식 이미지를 등록했어요. 임시 저장 또는 발행으로 반영해 주세요.");
    } catch (error) {
      setHeroDecorNotice(error.message || "장식 이미지를 불러오지 못했어요.");
    } finally {
      photoBusy.current = false;
      setUploadingPhoto(false);
      setPhotoUploadTarget(null);
    }
  };

  // WebP-first for editor photos, with JPEG fallback for legacy bucket policies.
  const uploadEditorPhoto = async (file, session) => {
    const prepared = await prepareHeroPhoto(file);
    const send = async (body, mime) => {
      const response = await fetch("/api/photos", { method: "POST", headers: { "X-Event-Slug": await ensureEventSlugForUpload(), "Content-Type": mime, Authorization: "Bearer " + session.access_token }, body });
      return { response, result: await response.json().catch(() => ({})) };
    };
    let { response, result } = await send(prepared.photo, prepared.format === "webp" ? "image/webp" : "image/jpeg");
    if (!response.ok && prepared.format === "webp" && result.error === "WEBP_UPLOAD_FAILED") ({ response, result } = await send(prepared.jpeg, "image/jpeg"));
    if (!response.ok || !result.url) throw new Error(result.error || "사진 업로드에 실패했어요.");
    return result.url;
  };
  const uploadBrandImage = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || photoBusy.current || submitting || galleryBusy) return;
    photoBusy.current = true;
    setUploadingPhoto(true);
    setPhotoNotice("로고·대표이미지를 준비하고 있어요.");
    try {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) throw new Error("사진 저장 서비스를 준비하지 못했어요.");
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("로그인 후 이미지를 첨부할 수 있어요.");
      const photoUrl = await uploadEditorPhoto(file, session);
      update("brandImageUrl", photoUrl);
      setPhotoNotice("로고·대표이미지를 첨부했어요.");
    } catch (error) {
      setPhotoNotice(error.message || "이미지를 업로드하지 못했어요.");
    } finally {
      photoBusy.current = false;
      setUploadingPhoto(false);
    }
  };
  const updateParentPhoto = patch => {
    const next = {...latestInvitation.current,...patch};
    latestInvitation.current = next;
    setInvitation(next);
  };
  const uploadParentIntroPhoto = async (event, key) => {
    const file=event.target.files?.[0]; event.target.value="";
    if(!file||photoBusy.current||submitting||galleryBusy)return;
    photoBusy.current=true; setUploadingPhoto(true);
    const target = key;
    setPhotoUploadTarget(target);
    setPhotoUploadError(current => current?.target === target ? null : current);
    try { const supabase=getSupabaseBrowserClient(); const {data:{session}}=supabase?await supabase.auth.getSession():{data:{}};
      if(!session)throw new Error("로그인 후 사진을 첨부할 수 있어요.");
      const photoUrl=await uploadEditorPhoto(file,session);
      const prefix=key.startsWith("parent2")?"parent2":"parent1";
      updateParentPhoto({[key]:photoUrl,[`${prefix}PhotoFocusX`]:50,[`${prefix}PhotoFocusY`]:50,[`${prefix}PhotoZoom`]:100});
    } catch(error){setPhotoUploadError({ target, message: error.message||"부모 소개 사진을 업로드하지 못했어요." });}
    finally{photoBusy.current=false;setPhotoUploadTarget(null); setUploadingPhoto(false);}
  };
  // Wedding-only editors: never mutate first-birthday parents or growth timeline.
  const updateCoupleIntro = (patch) => setInvitation(current => ({ ...current, coupleIntro: { ...initialInvitation.coupleIntro, ...current.coupleIntro, ...patch } }));
  const updateCouplePerson = (role, patch) => setInvitation(current => {
    const intro = { ...initialInvitation.coupleIntro, ...current.coupleIntro };
    return { ...current, coupleIntro: { ...intro, [role]: { ...intro[role], ...patch } } };
  });
  const updateLoveStory = (patch) => setInvitation(current => ({ ...current, loveStory: { ...initialInvitation.loveStory, ...current.loveStory, ...patch } }));
  const updateLoveStoryItems = (transform) => setInvitation(current => {
    const story = { ...initialInvitation.loveStory, ...current.loveStory };
    return { ...current, loveStory: { ...story, items: transform(Array.isArray(story.items) ? story.items : []) } };
  });
  const addLoveStoryItem = () => updateLoveStoryItems(items => items.length >= 10 ? items : [...items, { id: crypto.randomUUID(), photoUrl: "", date: "", title: "", description: "" }]);
  const updateLoveStoryItem = (id, patch) => updateLoveStoryItems(items => items.map(item => item.id === id ? { ...item, ...patch } : item));
  const removeLoveStoryItem = id => updateLoveStoryItems(items => items.filter(item => item.id !== id));
  const moveLoveStoryItem = (id, direction) => updateLoveStoryItems(items => {
    const from = items.findIndex(item => item.id === id);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= items.length) return items;
    const reordered = [...items];
    [reordered[from], reordered[to]] = [reordered[to], reordered[from]];
    return reordered;
  });
  const uploadWeddingSectionPhoto = async (event, roleOrId) => {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file || photoBusy.current || submitting || galleryBusy) return;
    photoBusy.current = true; setUploadingPhoto(true);
    const target = `wedding:${roleOrId}`;
    setPhotoUploadTarget(target);
    setPhotoUploadError(current => current?.target === target ? null : current);
    try {
      const supabase = getSupabaseBrowserClient();
      const { data: { session } } = supabase ? await supabase.auth.getSession() : { data: {} };
      if (!session) throw new Error("로그인 후 사진을 첨부할 수 있어요.");
      const photoUrl = await uploadEditorPhoto(file, session);
      if (roleOrId === "groom" || roleOrId === "bride") updateCouplePerson(roleOrId, { photoUrl: photoUrl, photoFocusX: 50, photoFocusY: 50, photoZoom: 100 });
      else updateLoveStoryItem(roleOrId, { photoUrl: photoUrl });
    } catch (error) { setPhotoUploadError({ target, message: error.message || "사진을 업로드하지 못했어요." }); }
    finally { photoBusy.current = false; setPhotoUploadTarget(null); setUploadingPhoto(false); }
  };
  const updateTimelineItem = (id, patch) => setInvitation(current => ({ ...current, timelineItems: (Array.isArray(current.timelineItems) ? current.timelineItems : []).map(item => item.id === id ? { ...item, ...patch } : item) }));
  const addTimelineItem = () => setInvitation(current => {
    const items = Array.isArray(current.timelineItems) ? current.timelineItems : [];
    if (items.length >= 6) return current;
    return { ...current, timelineItems: [...items, { id: crypto.randomUUID(), date: "", text: "", photoUrl: "" }] };
  });
  const removeTimelineItem = id => setInvitation(current => ({ ...current, timelineItems: (Array.isArray(current.timelineItems) ? current.timelineItems : []).filter(item => item.id !== id) }));
  const uploadTimelinePhoto = async (event, id) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || photoBusy.current || submitting || galleryBusy) return;
    photoBusy.current = true; setUploadingPhoto(true);
    const target = `timeline:${id}`;
    setPhotoUploadTarget(target);
    setPhotoUploadError(current => current?.target === target ? null : current);
    try {
      const supabase = getSupabaseBrowserClient();
      const { data: { session } } = supabase ? await supabase.auth.getSession() : { data: {} };
      if (!session) throw new Error("로그인 후 사진을 첨부할 수 있어요.");
      const photoUrl = await uploadEditorPhoto(file, session);
      updateTimelineItem(id, { photoUrl });
    } catch (error) { setPhotoUploadError({ target, message: error.message || "성장 기록 사진을 업로드하지 못했어요." }); }
    finally { photoBusy.current = false; setPhotoUploadTarget(null); setUploadingPhoto(false); }
  };
  const kakaoSaveRevision = useRef(0);
  const kakaoSaveBusy = useRef(null);
  const confirmedKakaoUpload = useRef(null);
  const uploadKakaoSharePhoto = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || photoBusy.current || submitting || galleryBusy) return;
    const previewUrl = URL.createObjectURL(file);
    setKakaoCrop(current => {
      if (current?.previewUrl) URL.revokeObjectURL(current.previewUrl);
      return { file, previewUrl };
    });
    setKakaoCropY(50);
    setKakaoSharePhotoNotice("사진을 자동 저장할게요. 상하 위치도 조절할 수 있어요.");
  };
  // Debounce position changes; a revision guard prevents older uploads from
  // overwriting a newer crop. The crop editor remains open for adjustments.
  useEffect(() => {
    if (!kakaoCrop?.file) return;
    const revision = ++kakaoSaveRevision.current;
    const timer = window.setTimeout(async () => {
      if (kakaoSaveBusy.current) await kakaoSaveBusy.current;
      if (revision !== kakaoSaveRevision.current || photoBusy.current || submitting || galleryBusy) return;
      let release;
      kakaoSaveBusy.current = new Promise(resolve => { release = resolve; });
      photoBusy.current = true;
      setPhotoUploadTarget("kakao-share");
      setUploadingPhoto(true);
      setKakaoSharePhotoNotice("공유 이미지 자동 저장 중...");
      try {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error("사진 저장 서비스를 준비하지 못했어요.");
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error("로그인 후 사진을 첨부할 수 있어요.");
        const photo = await prepareKakaoSharePhoto(kakaoCrop.file, 50, kakaoCropY);
        const slug = await ensureEventSlugForUpload();
        const digest = await crypto.subtle.digest("SHA-256", await photo.arrayBuffer());
        const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
        if (revision !== kakaoSaveRevision.current) return;
        const cached = confirmedKakaoUpload.current;
        let imageUrl = cached?.ownerId === session.user.id && cached.slug === slug && cached.hash === hash ? cached.url : null;
        if (!imageUrl) {
          const response = await fetch("/api/photos", {
            method: "POST",
            headers: { "X-Event-Slug": slug, "Content-Type": "image/jpeg", Authorization: "Bearer " + session.access_token },
            body: photo,
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || !result.url) throw new Error(result.error || "사진 업로드에 실패했어요.");
          imageUrl = result.url;
          confirmedKakaoUpload.current = { ownerId: session.user.id, slug, hash, url: imageUrl };
        }
        if (revision === kakaoSaveRevision.current) {
          setInvitation(current => ({ ...current, kakaoShareImageUrl: imageUrl }));
          setKakaoSharePhotoNotice("이미지 자동 저장 완료 · 초대장에 반영하려면 임시 저장 또는 수정사항 반영을 눌러 주세요.");
        }
      } catch (error) {
        if (revision === kakaoSaveRevision.current) setKakaoSharePhotoNotice(error.message || "공유 이미지 저장에 실패했어요.");
      } finally {
        photoBusy.current = false;
        setPhotoUploadTarget(null);
        setUploadingPhoto(false);
        kakaoSaveBusy.current = null;
        release();
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [kakaoCrop, kakaoCropY, eventSlug, submitting, galleryBusy]);
  const updateNotice = (key, value) => setInvitation(current => ({ ...current, notice: { ...normalizeNotice(current.notice), [key]: value } }));
  const [noticeUploadBusy, setNoticeUploadBusy] = useState(false);
  const [noticeUploadMessage, setNoticeUploadMessage] = useState("");
  const [noticePreviewUrl, setNoticePreviewUrl] = useState("");
  const uploadNoticePhoto = async event => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !eventSlug || noticeUploadBusy) return;
    if (noticePreviewUrl) URL.revokeObjectURL(noticePreviewUrl);
    setNoticePreviewUrl(URL.createObjectURL(file));
    setNoticeUploadBusy(true);
    setNoticeUploadMessage("공지 이미지를 올리고 있어요.");
    try {
      const supabase = getSupabaseBrowserClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("로그인이 필요해요.");
      const prepared = await prepareHeroPhoto(file);
      const send = async (body, mime) => {
        const response = await fetch("/api/notice-photo", { method: "POST", headers: { "Content-Type": mime, "Authorization": "Bearer " + session.access_token, "X-Event-Slug": eventSlug }, body });
        return { response, result: await response.json().catch(() => ({})) };
      };
      let { response, result } = await send(prepared.photo, prepared.format === "webp" ? "image/webp" : "image/jpeg");
      if (!response.ok && prepared.format === "webp" && result.error === "WEBP_UPLOAD_FAILED") {
        ({ response, result } = await send(prepared.jpeg, "image/jpeg"));
      }
      if (!response.ok) throw new Error(result.error || "업로드 실패");
      updateNotice("imagePath", result.path);
      if (result.url) setNoticePreviewUrl(result.url);
      setNoticeUploadMessage("이미지가 첨부됐어요. 수정사항 반영을 눌러 주세요.");
    } catch (error) { setNoticeUploadMessage(error.message || "이미지 업로드 실패"); }
    finally { setNoticeUploadBusy(false); }
  };
  useEffect(() => {
    if (noticePreviewUrl || !invitation.notice?.imagePath) return;
    const supabase = getSupabaseBrowserClient();
    const publicUrl = supabase.storage.from("invitation-photos").getPublicUrl(invitation.notice.imagePath).data.publicUrl;
    if (publicUrl) setNoticePreviewUrl(publicUrl);
  }, [invitation.notice?.imagePath, noticePreviewUrl]);

  const searchPlaces = async () => {
    const query = invitation.venue.trim();
    if (!query) return setMapNotice("예식장 이름을 입력해 주세요.");
    setSearching(true);
    const response = await fetch(`/api/places?q=${encodeURIComponent(query)}`);
    const data = await response.json();
    setPlaceResults(data.items || []);
    setSearching(false);
  };
  const selectPlace = (place) => {
    const address = place.roadAddress || place.address || "";
    const venue = place.title.replace(/<[^>]+>/g, "");
    transportRequest.current?.abort();
    const controller = new AbortController();
    transportRequest.current = controller;
    const previous = { ...getAutomaticTransport(transportLatest.current), ...transportAutomatic.current };
    const selected = { venue, address, eventKind: invitation.eventKind };
    const previousPlace = transportPlace.current || invitation.transportAutoSource;
    const baseline = prepareTransportPlaceSelection(invitation, selected, previousPlace, previous, transportAllowed.current);
    const revisions = { ...transportRevisions.current };
    transportPlace.current = selected;
    transportAutomatic.current = {};
    const suggestions = { transportCar: transportAllowed.current ? carDirections(venue, address) : "" };
    if (!baseline.transportCar && suggestions.transportCar) transportAutomatic.current.transportCar = suggestions.transportCar;
    setInvitation(current => {
      const cleared = prepareTransportPlaceSelection(current, selected, previousPlace, previous, transportAllowed.current);
      return { ...applyAutomaticTransport(cleared, transportSuggestionPatch(cleared, baseline, transportRevisions.current, revisions, suggestions), selected), venue, venueAddress: address, venueBuilding: "" };
    });
    setTransportNotice(transportAllowed.current ? "주변 버스 정보를 확인하고 있어요. 자동 입력 후 내용을 확인해 주세요." : "");
    const isCurrent = () => transportRequest.current === controller && !controller.signal.aborted && transportAllowed.current
      && transportLatest.current.eventKind === selected.eventKind && transportLatest.current.venue === venue && transportLatest.current.venueAddress === address;
    const sections = { bus: "", subway: "" };
    let busDone = false, subwayDone = false;
    const applyPublicSections = () => {
      if (!isCurrent()) return;
      const merged = mergeTransportPublic(transportLatest.current, baseline, transportRevisions.current, revisions, sections, selected);
      if (merged !== transportLatest.current) transportAutomatic.current.transportPublic = merged.transportPublic;
      setInvitation(current => mergeTransportPublic(current, baseline, transportRevisions.current, revisions, sections, selected));
    };
    if (transportAllowed.current) {
      const latitude = Number(place.mapy) / 10000000, longitude = Number(place.mapx) / 10000000;
      (async () => {
        const timer = setTimeout(() => controller.abort(), 12000);
        try {
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !latitude || !longitude) throw new Error("장소 좌표를 확인하지 못했어요. 대중교통 안내는 직접 입력해 주세요.");
          const response = await fetch(`/api/transport?lat=${latitude}&lng=${longitude}`, { signal: controller.signal });
          const result = await response.json();
          if (!isCurrent()) return;
          if (!response.ok) throw new Error(result.error || "버스 정보를 조회하지 못했어요. 직접 입력할 수 있어요.");
          const text = typeof result.transportPublic === "string" ? result.transportPublic.slice(0, 2000) : "";
          sections.bus = text;
          applyPublicSections();
          setTransportNotice(result.status === "unconfigured" ? "버스 조회 키가 설정되지 않았어요. 대중교통 안내는 직접 입력해 주세요."
            : result.status === "empty" ? "주변 버스 정보를 확인하지 못했어요. 대중교통 안내를 직접 입력해 주세요."
            : "확인된 버스 정보를 반영했어요. 기존 입력 내용은 유지하며 노선·방향을 확인 후 수정해 주세요.");
        } catch (error) {
          const latest = transportLatest.current;
          if (transportRequest.current === controller && transportAllowed.current && latest.eventKind === selected.eventKind && latest.venue === venue && latest.venueAddress === address)
            setTransportNotice(error.name === "AbortError" ? "버스 조회 시간이 초과됐어요. 대중교통 안내는 직접 입력해 주세요." : error.message || "버스 조회에 실패했어요. 직접 입력할 수 있어요.");
        } finally { clearTimeout(timer); busDone = true; if (subwayDone && transportRequest.current === controller) transportRequest.current = null; }
      })();
      // Independent request: a slow/failed subway lookup never delays bus text.
      (async () => {
        const subwayController = new AbortController();
        const cancel = () => subwayController.abort();
        controller.signal.addEventListener("abort", cancel, { once: true });
        const timer = setTimeout(cancel, 9000);
        try {
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !latitude || !longitude) return;
          const params = new URLSearchParams({ mode: "subway", lat: String(latitude), lng: String(longitude), venue: venue.slice(0, 200) });
          const response = await fetch("/api/transport?" + params, { signal: subwayController.signal });
          const result = await response.json();
          if (response.ok && isCurrent() && typeof result.transportPublic === "string") {
            sections.subway = result.transportPublic.slice(0, 2000);
            applyPublicSections();
          }
        } catch { /* The bus result and manual edits remain intact. */ }
        finally {
          clearTimeout(timer); controller.signal.removeEventListener("abort", cancel);
          subwayDone = true;
          if (busDone && transportRequest.current === controller) transportRequest.current = null;
        }
      })();
    }
    setVenueBuildingAuto(false);
    // Local Search returns WGS84 coordinates multiplied by 10,000,000. Use them
    // directly so the map follows the selected result even when geocoding is slow.
    const longitude = Number(place.mapx) / 10000000;
    const latitude = Number(place.mapy) / 10000000;
    if (Number.isFinite(longitude) && Number.isFinite(latitude) && longitude && latitude && window.naver?.maps) {
      if (focusMap(new window.naver.maps.LatLng(latitude, longitude))) lastMappedAddress.current = address.trim();
    }
    setPlaceResults([]);
  };
  // Recover completed-template thumbnails after opening a saved invitation.
  // Older drafts have no completedTemplateKey, so resolve a unique matching pair.
  useEffect(() => {
    const heroId = invitation.heroPresetId;
    const bodyId = invitation.templateId;
    if (!heroId || !bodyId) return;
    if (completedCardImages?.heroPresetId === heroId && completedCardImages?.templateId === bodyId) return;
    const savedKey = invitation.completedTemplateKey;
    const reopeningDraft = Boolean(eventSlug || new URLSearchParams(window.location.search).get("resume") === "draft");
    if (!savedKey && !reopeningDraft) return;
    let cancelled = false;
    const restore = async () => {
      try {
        let item = null;
        if (savedKey) {
          const response = await fetch(`/api/templates/collection/${encodeURIComponent(savedKey)}`);
          if (response.ok) item = (await response.json()).item;
        } else {
          const response = await fetch("/api/templates/collection");
          if (!response.ok) return;
          const items = (await response.json()).items || [];
          // Legacy published invitations may have no template key, and their
          // category may differ from the current completed-template category.
          item = findLegacyCompletedTemplate(items, heroId, bodyId, invitation.eventKind);
        }
        if (!cancelled && matchesCompletedTemplate(item, heroId, bodyId)) {
          setCompletedCardImages(completedTemplateCardImages(item));
          // Persist a safely recovered legacy identity on the next save.
          if (!savedKey && item.template_key) setInvitation(current =>
            current.heroPresetId === heroId && current.templateId === bodyId && !current.completedTemplateKey
              ? { ...current, completedTemplateKey: item.template_key }
              : current);
        }
      } catch {
        // Keep the existing preset thumbnail when the collection cannot be reached.
      }
    };
    restore();
    return () => { cancelled = true; };
  }, [invitation.heroPresetId, invitation.templateId, invitation.eventKind, invitation.completedTemplateKey, eventSlug, completedCardImages]);
  const completedCardMatch=completedCardImages?.heroPresetId===invitation.heroPresetId&&completedCardImages?.templateId===invitation.templateId;
  const collectionHeroThumbnail = id => collectionThumbnailItems.find(item => item.hero_preset_id === id && item.thumbnail_1_url)?.thumbnail_1_url || "";
  const collectionBodyThumbnail = id => collectionThumbnailItems.find(item => item.body_template_id === id && item.thumbnail_2_url)?.thumbnail_2_url || "";
  const selectedHero=heroOptions.find((item)=>item.id===invitation.heroPresetId)||null;
  const activePhotoSlots=Array.isArray(selectedHero?.config?.photoLayers)?selectedHero.config.photoLayers.slice(0,3):[];
  const hasPhotoSlots=activePhotoSlots.length>0;
  const setPhotoSaturation = (slotId, value) => setInvitation(current => {
    if (!current.heroPresetId) return current;
    return {
      ...current,
      heroPhotoSaturationOverrides: updateHeroPhotoChoice(current.heroPhotoSaturationOverrides, current.heroPresetId, slotId, value),
    };
  });
  const resetHeroPhoto = (slotId = null) => setInvitation(current => {
    if (!current.heroPresetId) return current;
    const reset = {
      ...current,
      heroPhotoSaturationOverrides: updateHeroPhotoChoice(current.heroPhotoSaturationOverrides, current.heroPresetId, slotId, undefined),
      heroPhotoGrayscaleOverrides: updateHeroPhotoChoice(current.heroPhotoGrayscaleOverrides, current.heroPresetId, slotId, undefined),
    };
    if (slotId === null) return { ...reset, heroPhotoFocusX: null, heroPhotoFocusY: null, heroPhotoZoom: null };
    const adjustments = { ...current.heroSlotAdjustments };
    delete adjustments[slotId];
    return { ...reset, heroSlotAdjustments: adjustments };
  });
  const editableHeroTextLayers=(selectedHero?.config?.textLayers||[]).filter(layer=>normalizeHeroBinding(layer.binding)||((!layer.source||layer.source==="custom")&&typeof layer.text==="string"&&layer.text.trim()));
  const heroWordingFontLayer = heroTextEditorOpen ? editableHeroTextLayers.find(layer => layer.id === heroWordingFontLayerId) : null;
  useEffect(() => {
    if (!heroWordingFontLayer) return;
    const index = editableHeroTextLayers.findIndex(layer => layer.id === heroWordingFontLayer.id);
    if (index >= 0 && index !== heroTextEditorIndex) setHeroTextEditorIndex(index);
  }, [heroWordingFontLayer?.id, heroTextEditorIndex]);
  useEffect(() => {
    if (heroTextEditorOpen && !editableHeroTextLayers.length) setHeroTextEditorOpen(false);
    if (heroPhotoEditorOpen && (hasPhotoSlots || !invitation.coverPhotoUrl)) setHeroPhotoEditorOpen(false);
  }, [heroTextEditorOpen, editableHeroTextLayers.length, heroPhotoEditorOpen, hasPhotoSlots, invitation.coverPhotoUrl]);
  const selectedHeroFrame=selectedHero?.assets?.hero_frame||null;
  const introDefaults=selectedHero?.config?.intro || templateRender.config?.hero?.intro || {};
  const effectiveIntro={enabled:false,text:"We’re getting Married!",fontId:"great-vibes",fontSize:36,textColor:"#7b665d",backgroundColor:"#f8f4ef",writeDuration:1.8,holdDuration:0.8,fadeDuration:0.6,...introDefaults,...(invitation.heroIntroOverrides||{})};
  const setIntroOverride=(key,value)=>setInvitation(current=>({...current,heroIntroOverrides:{...(current.heroIntroOverrides||{}),[key]:value}}));
  const introDefaultWriteDuration=Number(introDefaults.writeDuration ?? 1.8)||1.8;
  const introSpeedOptions=[{id:"slow",label:"느리게",duration:Number((introDefaultWriteDuration*1.5).toFixed(2))},{id:"normal",label:"보통",duration:introDefaultWriteDuration},{id:"fast",label:"빠르게",duration:Number((introDefaultWriteDuration*0.65).toFixed(2))}];
  const introSpeedSelected=introSpeedOptions.find(option=>Math.abs(option.duration-Number(effectiveIntro.writeDuration))<0.015)?.id||"custom";
  const introSelectedFont=HERO_FONTS.find(font=>font.id===effectiveIntro.fontId);
  const introFontChoices=introSelectedFont&&!INTRO_FONT_IDS.includes(introSelectedFont.id)?[introSelectedFont,...INTRO_RECOMMENDED_FONTS]:INTRO_RECOMMENDED_FONTS;
  const selectedHeroBackground=selectedHero?.assets?.hero_background||null;
  const selectedHeroDecorations=selectedHero?.assets?.hero_decorations||[];
  const selectedHeroAssets=Object.fromEntries(selectedHeroDecorations.filter(item=>item?.id&&item?.url).map(item=>[item.id,item.url]));
  const previewReady = eventReady && templateRender.status === "ready"
    && templateRender.templateId === invitation.templateId && templateRender.eventKind === invitation.eventKind;
  const previewLoading = <div className="photo-notice" role="status" style={{ padding: 24 }}>
    {!invitation.templateId && templateOptionsStatus === "empty" ? "이 행사 유형에 판매 중인 템플릿이 없어요."
      : !invitation.templateId && templateOptionsStatus === "error" ? "템플릿 목록을 불러오지 못했어요. 다시 시도해 주세요."
      : templateRender.templateId === invitation.templateId && templateRender.status === "error"
      ? <>{templateNotice}<button type="button" onClick={() => setTemplateRevision(current => current + 1)}>다시 불러오기</button></>
      : "템플릿 디자인을 불러오는 중이에요."}
  </div>;
  const resetHeroLayerTextState = (current, id, resetDesign = false) => {
    const heroTextOverrides = { ...current.heroTextOverrides };
    const heroBoundTextOverrides = { ...current.heroBoundTextOverrides };
    const preset = { ...heroBoundTextOverrides[current.heroPresetId] };
    delete heroTextOverrides[id];
    delete preset[id];
    if (Object.keys(preset).length) heroBoundTextOverrides[current.heroPresetId] = preset;
    else delete heroBoundTextOverrides[current.heroPresetId];
    const next = { ...current, heroTextOverrides, heroBoundTextOverrides };
    if (resetDesign) {
      next.heroLayerOverrides = { ...activeHeroLayerOverrides(current) };
      delete next.heroLayerOverrides[id];
    }
    return next;
  };
  const resetHeroLayerText = id => setInvitation(current=>resetHeroLayerTextState(current,id));
  const composedTemplateRender=selectedHero?{config:templateRender.config?{...templateRender.config,hero:{...templateRender.config.hero,...selectedHero.config,intro:effectiveIntro,textLayers:composeHeroTextLayers(selectedHero.config?.textLayers, invitation),frameAssetId:selectedHeroFrame?.id||null,backgroundAssetId:selectedHeroBackground?.id||null}}:templateRender.config,assets:{...templateRender.assets,...selectedHeroAssets,...resolveHeroPhotoSlotSamples(selectedHero.config,process.env.NEXT_PUBLIC_SUPABASE_URL),...(selectedHeroFrame?.url?{[selectedHeroFrame.id]:selectedHeroFrame.url}:{}),...(selectedHeroBackground?.url?{[selectedHeroBackground.id]:selectedHeroBackground.url}:{})}}:templateRender;
  const replaceableDecor = (selectedHero?.config?.decorLayers || []).filter(layer => layer.userReplaceable === true);
  const activeDecorOverrides = invitation.heroDecorOverrides?.[invitation.heroPresetId];
  const hasSampleDecor = replaceableDecor.some(layer => {
    if (layer.additionSlot === true) return false;
    const override = activeDecorOverrides?.[layer.id];
    return !override?.url && (override?.visible ?? layer.visible) !== false;
  });
  // Use the active Hero photo as the editor preview fallback; never persist it into invitation settings.
  const previewInvitation = selectedHero && !hasPhotoSlots && !invitation.coverPhotoUrl && selectedHero.config?.mode !== "illustration" && selectedHeroFrame?.url
    ? { ...invitation, coverPhotoUrl: selectedHeroFrame.url }
    : invitation;
  const eventTypeConfig = eventTypeConfigs.find((item) => item.kind === invitation.eventKind) || null;
  const eventConfig = getConfiguredEventConfig(invitation.eventKind, eventTypeConfig);
  const contactConfig = getEventContactRoles(invitation.eventKind, eventTypeConfig);
  const accountConfig = getEventAccountGroups(invitation.eventKind, eventTypeConfig);
  useEffect(() => {
    if (!accountConfig.enabled || accountDisclosureInitialized.current || !accountDisclosureRef.current) return;
    const groups = [...accountConfig.groups.map((group) => [group.bankKey, group.holderKey, group.accountKey])];
    if (invitation.eventKind === "wedding") {
      for (const key of ["groomFather", "groomMother", "brideFather", "brideMother"]) groups.push([`${key}Bank`, `${key}AccountHolder`, `${key}Account`]);
    }
    const hasAccountData = groups.some((fields) => fields.some((field) => Boolean(String(invitation[field] || "").trim())));
    if (hasAccountData) {
      accountDisclosureRef.current.open = true;
      accountDisclosureInitialized.current = true;
    }
  }, [accountConfig.enabled, accountConfig.groups, invitation]);

  const matrixFields = eventTypeConfig?.fields || {};
  const matrixField = (key, fallbackLabel) => ({
    state: ["required", "optional", "none"].includes(matrixFields[key]?.state) ? matrixFields[key].state : "optional",
    label: String(matrixFields[key]?.label || fallbackLabel).trim() || fallbackLabel,
  });
  const galleryMatrix = matrixField("gallery", "우리의 순간들");
  const transportMatrix = matrixField("transport", "교통 안내");
  transportAllowed.current = transportMatrix.state !== "none";
  useEffect(() => {
    const selected = transportPlace.current || invitation.transportAutoSource;
    if (!selected) {
      if (eventReady && invitation.venueAddress) transportPlace.current = { venue: invitation.venue, address: invitation.venueAddress, eventKind: invitation.eventKind };
      return;
    }
    if (transportMatrix.state !== "none" && selected.venue === invitation.venue && selected.address === invitation.venueAddress && selected.eventKind === invitation.eventKind) return;
    transportRequest.current?.abort(); transportRequest.current = null;
    const previous = { ...transportAutomatic.current };
    transportAutomatic.current = {};
    // Keep the last selected venue identity while the user types a new search.
    transportPlace.current = selected.eventKind === invitation.eventKind ? selected : null;
    setInvitation(current => clearAutomaticTransport(current, previous));
    setTransportNotice("");
  }, [invitation.venue, invitation.venueAddress, invitation.eventKind, transportMatrix.state, invitation.transportAutoSource, eventReady]);
  const noticeMatrix = matrixField("notice", "공지사항");
  const rsvpMatrix = matrixField("rsvp", "참석 여부");
  const guestbookMatrix = matrixField("guestbook", "방명록");
  const detailsMatrix = matrixField("details", "안내 내용");
  const externalLinkMatrix = matrixField("external_link", "관련 링크");
  const brandImageMatrix = matrixField("brand_image", "로고·대표이미지");
  const extendedInfoFields = [[detailsMatrix, "details"], [externalLinkMatrix, "externalLink"], [brandImageMatrix, "brandImageUrl"]];
  const extendedInfoEnabled = isExtendedEventInfoEnabled(invitation);
  const extendedInfoRequired = extendedInfoFields.some(([field]) => field.state === "required");
  const parentsIntroMatrix = matrixField("parents_intro", "부모 소개");
  const timelineMatrix = matrixField("timeline", "성장 기록");
  // Preserve an existing selection even if an administrator changes its categories.
  const selectedBgmTrack = bgmTracks.find((track) => track.id === invitation.userBgmTrackId) || null;
  const visibleBgmTracks = bgmTracks.filter((track) => track.isActive !== false && (!track.eventKinds?.length || track.eventKinds.includes(invitation.eventKind)));
  const gatheringHeroFields = new Set();
  if (invitation.eventKind === "gathering") {
    const layers = composedTemplateRender.config?.hero?.textLayers || [];
    for (const layer of layers) {
      if ((activeHeroLayerOverrides(invitation)[layer.id]?.visible ?? layer.visible) === false || readHeroDirectText(invitation, layer) !== undefined) continue;
      const binding = normalizeHeroBinding(layer.binding);
      const target = binding ? (binding.type === "field" ? binding.target : null) : ({ event_title: "eventTitle", event_subtitle: "eventSubtitle" })[layer.source];
      if (target === "eventTitle" || target === "eventSubtitle") gatheringHeroFields.add(target);
    }
  }
  const renderConfigField = (field) => {
    if (field.type === "splitName") {
      const lastKey = `${field.key}LastName`;
      const firstKey = `${field.key}FirstName`;
      const legacyFallback = !invitation[lastKey] && !invitation[firstKey] ? (invitation[field.key] || "") : "";
      const updateNamePart = (partKey, value) => setInvitation((current) => {
        const otherKey = partKey === lastKey ? firstKey : lastKey;
        const otherValue = current[otherKey] || (!current[lastKey] && !current[firstKey] ? (partKey === lastKey ? "" : current[field.key] || "") : "");
        const lastName = partKey === lastKey ? value : otherValue;
        const firstName = partKey === firstKey ? value : otherValue;
        return { ...current, [partKey]: value, [field.key]: `${lastName}${firstName}`.trim() };
      });
      return <div key={field.key} className="field-grid">
        <Field label={`${field.label} 성`} fieldKey={lastKey}><input value={invitation[lastKey] || ""} onChange={(e) => updateNamePart(lastKey, e.target.value)} /></Field>
        <Field label={`${field.label} 이름`} fieldKey={firstKey}><input value={invitation[firstKey] || legacyFallback} onChange={(e) => updateNamePart(firstKey, e.target.value)} /></Field>
      </div>;
    }
    if (field.type === "time") {
      const rawTime = String(invitation[field.key] || "");
      const matched = /^(\d{1,2}):(\d{2})/.exec(rawTime);
      const hour = matched ? matched[1].padStart(2, "0") : "";
      const minute = matched ? matched[2] : "";
      const hours = Array.from({length: 24}, (_, h) => ({
        value: String(h).padStart(2, "0"),
        label: h === 0 ? "밤 12시" : h < 12 ? `오전 ${h}시` : h === 12 ? "낮 12시" : `오후 ${h - 12}시`
      }));
      const minutes = Array.from({length: 12}, (_, i) => String(i * 5).padStart(2, "0"));
      if (minute && !minutes.includes(minute)) minutes.push(minute);
      minutes.sort((a,b) => Number(a) - Number(b));
      const changePart = (part, value) => {
        const nextHour = part === "hour" ? value : (hour || "12");
        const nextMinute = part === "minute" ? value : (minute || "00");
        update(field.key, `${nextHour}:${nextMinute}`);
      };
      return <Field key={field.key} label={field.label} fieldKey={field.key}>
        <div className="dd-time-selects">
          <select aria-label={field.label + " 시간"} value={hour} onChange={(event) => changePart("hour", event.target.value)}>
            <option value="" disabled>시간 선택</option>
            {hours.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
          <select aria-label={field.label + " 분"} value={minute} onChange={(event) => changePart("minute", event.target.value)}>
            <option value="" disabled>분 선택</option>
            {minutes.map(item => <option key={item} value={item}>{item}분</option>)}
          </select>
        </div>
      </Field>;
    }
    if (field.key === "date") {
      const today = todayInKorea();
      const pastSavedDate = invitation.date && invitation.date < today;
      return <Field key={field.key} label={field.label} fieldKey="date">
        <input type="date" min={today} value={invitation.date || ""} onChange={event => {
          const nextDate = event.target.value;
          if (nextDate && nextDate < todayInKorea()) {
            showSavedToast("오늘 이전 날짜는 선택할 수 없어요.", { validation: true });
            return;
          }
          update("date", nextDate);
        }} />
        {pastSavedDate && <p role="alert" style={{ color: "#c3483e", fontSize: 12, margin: "6px 0 0" }}>오늘 이전 날짜는 선택할 수 없어요. 행사 날짜를 변경해 주세요.</p>}
      </Field>;
    }
    if (field.key === "birthDate") return <BirthDateField key={field.key} label={field.label} value={invitation.birthDate || ""} onChange={value => update("birthDate", value)} />;
    if (field.type === "venue") return <div key={field.key}><Field label={field.label || "장소명"} fieldKey="venue"><div className="place-search"><input placeholder="웨딩홀, 식당, 회사, 행사장 등을 검색하세요" value={invitation.venue || ""} onChange={(e) => update("venue", e.target.value)} onCompositionEnd={(e) => commitTextInput("venue", e)} onBlur={(e) => commitTextInput("venue", e)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229 && (e.preventDefault(), searchPlaces())} /><button type="button" onClick={searchPlaces}>{searching ? "검색 중" : "검색"}</button></div></Field>{placeResults.length > 0 && <div className="place-results"><div className="place-results-heading"><strong>검색 결과</strong><span>{placeResults.length}건</span></div><div className="place-results-list">{placeResults.map((place) => <button className="place-result-option" type="button" key={[place.mapx, place.mapy, place.title].join("-")} onClick={() => selectPlace(place)}><span className="place-result-pin" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#a86c60" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg></span><span className="place-result-details"><strong>{place.title.replace(/<[^>]+>/g, "")}</strong><span>{place.roadAddress || place.address}</span></span><span className="place-result-chevron" aria-hidden="true">›</span></button>)}</div><p className="place-search-guide">원하는 장소가 없다면 지역명을 함께 입력해 검색해 주세요.</p></div>}<Field label="기본주소" fieldKey="venueAddress"><div className="place-search"><input placeholder="도로명주소를 입력하세요" value={invitation.venueAddress || ""} onChange={(e) => update("venueAddress", e.target.value)} onCompositionEnd={(e) => commitTextInput("venueAddress", e)} onBlur={(e) => commitTextInput("venueAddress", e)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229 && (e.preventDefault(), geocodeAddress(e.currentTarget.value))} /><button type="button" onClick={() => geocodeAddress(invitation.venueAddress)}>검색</button></div></Field><Field label="상세주소"><input placeholder="동·호수, 층, 홀 이름 등을 입력하세요" value={invitation.venueDetail || ""} onChange={(e) => update("venueDetail", e.target.value)} onCompositionEnd={(e) => commitTextInput("venueDetail", e)} onBlur={(e) => commitTextInput("venueDetail", e)} /></Field>{invitation.venueAddress && <div className="venue-address"><span>{[invitation.venueAddress, invitation.venueBuilding, invitation.venueDetail].filter(Boolean).join(" ")}</span><button type="button" onClick={copyAddress}>{addressCopied ? "복사됨" : "주소 복사"}</button></div>}<div className="venue-map"><div ref={setMapContainer} className="venue-map-canvas" /><div className="venue-map-bottom"><span>{mapClientId ? mapNotice : "지도 연결을 준비 중이에요."}</span></div></div>{transportMatrix.state !== "none" && <div className="form-section"><div className="dd-share-card-heading"><div><h2>🚗 {transportMatrix.label}</h2><p>교통 및 주차 안내를 설정해요.</p>{transportNotice && <p role="status" aria-live="polite">{transportNotice}</p>}</div><label className="dd-share-switch"><input type="checkbox" checked={transportMatrix.state === "required" || invitation.transportGuideEnabled === true} disabled={transportMatrix.state === "required"} onChange={event => update("transportGuideEnabled", event.target.checked)} aria-label={transportMatrix.label + " 사용"} /><span className="dd-share-switch-track" aria-hidden="true" /></label></div>{(transportMatrix.state === "required" || invitation.transportGuideEnabled === true) && <div className="dd-transport-guide-editor">{[["transportPublicEnabled","transportPublic","🚇 대중교통","지하철·버스 등 대중교통 이용 방법을 입력하세요."],["transportCarEnabled","transportCar","🚙 자가용 이용 시","자가용 이용 시 찾아오는 방법을 입력하세요."],["transportParkingEnabled","transportParking","🅿️ 주차 안내","주차 위치·무료 주차 시간 등을 입력하세요."]].map(([enabledKey,valueKey,label,placeholder])=><div className="dd-transport-guide-editor-item" key={enabledKey}><label className="dd-transport-guide-item-toggle"><input type="checkbox" checked={invitation[enabledKey] === true} onChange={event => update(enabledKey,event.target.checked)} /> {label}</label>{invitation[enabledKey] === true && <TransportAutoTextarea placeholder={placeholder} value={invitation[valueKey] || ""} onChange={value => update(valueKey, value)} />}</div>)}</div>}</div>}</div>;
    if (field.type === "textarea") {
      const messageExamples = field.key === "message"
        ? invitation.eventKind === "wedding"
          ? WEDDING_MESSAGE_EXAMPLES
          : invitation.eventKind === "first_birthday"
            ? FIRST_BIRTHDAY_MESSAGE_EXAMPLES
            : invitation.eventKind === "birthday"
              ? BIRTHDAY_MESSAGE_EXAMPLES
              : invitation.eventKind === "milestone_birthday"
                ? MILESTONE_BIRTHDAY_MESSAGE_EXAMPLES
                : invitation.eventKind === "gathering"
                  ? GATHERING_MESSAGE_EXAMPLES
                  : invitation.eventKind === "opening"
                    ? OPENING_MESSAGE_EXAMPLES
                    : null
        : null;
      const messageInputId = field.key === "message" ? "invitation-message" : undefined;
      const hasMessageDecoration = messageInputId && previewReady && templateDecorationsForSlot(
        normalizeTemplateConfig(composedTemplateRender.config), composedTemplateRender.assets, "section",
      ).some((item) => item.opacity > 0);
      return <Field key={field.key} label={field.label} inputId={messageInputId}>
        {messageExamples && <select className="message-example-select" defaultValue="" onChange={(e) => {
          if (e.target.value === "direct") {
            update("message", "");
            return;
          }
          const example = messageExamples[Number(e.target.value)];
          if (example) update("message", example.text);
        }}>
          <option value="">예시문 선택</option>
          {messageExamples.map((example, index) => <option key={example.label} value={index}>{example.label}</option>)}
          <option value="direct">직접 입력</option>
        </select>}
        {field.key === "message" && <div className="dd-message-linebreak-tools">
          <div className="dd-message-linebreak-tools-head"><strong>✎ 줄바꿈 직접 편집</strong></div>
          <p>엔터로 줄바꿈을 조정할 수 있어요. 아래<br />미리보기에 바로 반영됩니다.</p>
        </div>}
        <AutoHeightMessageTextarea id={messageInputId} value={invitation[field.key] || ""} onChange={(value) => update(field.key, value)} />
        {field.key === "message" && <>
          {hasMessageDecoration && <label className="dd-message-decoration-toggle">
            <input type="checkbox" checked={invitation.messageDecorationEnabled !== false} onChange={(event) => update("messageDecorationEnabled", event.target.checked)} />
            초대글 배경 장식 사용
          </label>}
          {previewReady && <InvitationMessagePreview inline desktopFixedWidth invitation={previewInvitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig} templateId={invitation.templateId} templateConfig={composedTemplateRender.config} templateAssets={composedTemplateRender.assets} />}
          <p className="dd-message-linebreak-footnote">입력창의 자동 줄바꿈은 편집용입니다. 아래 실시간 미리보기가 실제 초대장과 같은 글꼴·여백·본문 폭으로 표시됩니다.</p>
        </>}
      </Field>;
    }
   if (field.type === "parentName") return (
  <div key={field.key} className="form-field parent-name-field">
    <div className="parent-name-label">
      <span>{field.label}</span>

      <label className="deceased-check">
        <input
          className="deceased-checkbox"
          type="checkbox"
          checked={Boolean(invitation[field.deceasedKey])}
          onChange={(e) => update(field.deceasedKey, e.target.checked)}
        />
        <span>故</span>
      </label>
    </div>

    <input
      type="text"
      value={invitation[field.key] || ""}
      onChange={(e) => update(field.key, e.target.value)}
    />
  </div>
);
    const gatheringSubtitle = invitation.eventKind === "gathering" && field.key === "eventSubtitle";
    const hint = gatheringHeroFields.has(field.key) ? (field.key === "eventTitle" ? "※ 표지 제목에 자동 반영됩니다." : "※ 표지 부제목에 자동 반영됩니다.") : undefined;
    return <Field key={field.key} label={gatheringSubtitle ? "행사 부제목" : field.label} hint={hint} fieldKey={field.key}><input type={field.type} inputMode={field.inputMode} placeholder={field.placeholder} value={invitation[field.key] || ""} onChange={(e) => update(field.key, e.target.value)} /></Field>;
  };

  const showSavedToast = (message, { validation = false } = {}) => {
    window.clearTimeout(saveToastTimer.current);
    setSaveToastMessage(message);
    setSaveToastIsValidation(validation);
    setSaveToastVisible(true);
    saveToastTimer.current = window.setTimeout(() => setSaveToastVisible(false), 3800);
  };
  const selectTemplate = (templateId) => {
    templateSelectionChanged.current = true;
    setInvitation(current=>({...current,templateId,bodyStyleOverrides:current.templateId===templateId?current.bodyStyleOverrides:{},completedTemplateKey:current.templateId===templateId?current.completedTemplateKey:""}));
    setTemplateNotice("");
    setTemplateRevision(current => current + 1);
  };
  const validateDraftMinimum = ({ dismissExitConfirm = false } = {}) => {
    // Existing published invitations retain their established update behavior.
    if (eventStatus === "published" || eventStatus === "paid") return true;
    const present = (key) => String(invitation[key] ?? "").trim().length > 0;
    const hasName = (key) => present(key) || (present(key + "LastName") && present(key + "FirstName"));
    const kind = invitation.eventKind;
    const missing = kind === "wedding"
      ? [["신랑 이름", hasName("groom")], ["신부 이름", hasName("bride")]]
      : kind === "first_birthday" ? [["아이 이름", hasName("childName")]]
      : kind === "birthday" || kind === "milestone_birthday" ? [["주인공 이름", hasName("person1Name")]]
      : kind === "gathering" ? [["행사명", present("eventTitle")]]
      : kind === "opening" ? [["상호·행사명", present("eventTitle")]]
      : [];
    const firstMissing = missing.find(([, valid]) => !valid);
    if (!firstMissing) return true;
    // Close the exit dialog before focusing the missing field; otherwise the
    // modal stays over the editor (and the mobile keyboard opens behind it).
    if (dismissExitConfirm) setExitConfirmOpen(false);
    const message = `임시저장하려면 ${firstMissing[0]}을(를) 입력해 주세요.`;
    setSaveNotice(message);
    showSavedToast(message, { validation: true });
    setEditorStep(0);
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      const basic = document.querySelector(".dd-required-fields .dd-custom-accordion");
      // The first accordion is event type; the second contains the subject/title inputs.
      const basicInfo = basic?.nextElementSibling;
      if (basicInfo?.tagName === "DETAILS") basicInfo.open = true;
      const input = kind === "wedding"
        ? document.querySelector(`input[aria-label="${firstMissing[0].startsWith("신랑") ? "신랑" : "신부"} 성"]`)
        : document.querySelector(`[data-field-key="${kind === "first_birthday" ? "childName" : kind === "birthday" || kind === "milestone_birthday" ? "person1Name" : "eventTitle"}"] input`);
      (input || basicInfo)?.scrollIntoView({ behavior: "smooth", block: "center" });
      input?.focus({ preventScroll: true });
    }));
    return false;
  };
  const validateNoticeFields = ({ dismissExitConfirm = false, closeFullPreview = false, data = latestInvitation.current } = {}) => {
    if (noticeMatrix.state === "none" || (noticeMatrix.state !== "required" && data.notice?.enabled !== true)) return true;
    const missing = !String(data.notice?.title || "").trim() ? "title" : !String(data.notice?.body || "").trim() ? "body" : null;
    if (!missing) return true;
    const message = missing === "title" ? "공지사항 제목을 입력해 주세요." : "공지사항 내용을 입력해 주세요.";
    if (dismissExitConfirm) setExitConfirmOpen(false);
    if (closeFullPreview && previewOpen) closePreview();
    setSaveNotice(message);
    showSavedToast(message, { validation: true });
    setEditorStep(4);
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      const target = document.querySelector(`[data-notice-field="${missing}"]`);
      target?.scrollIntoView({ behavior: "smooth", block: "center" });
      target?.focus({ preventScroll: true });
    }));
    return false;
  };
  const saveDraft = async ({ showLoading = true, showSuccessToast = false, allowLocalSuccess = false, allowUploadBusy = false, dismissExitOnValidationFailure = false } = {}) => {
    if (eventReadOnly) { setSaveNotice("행사가 종료되어 초대장을 수정할 수 없어요."); return; }
    if (!eventReady) {
      setSaveNotice("기존 초대장 정보를 불러오는 중이에요. 잠시 후 다시 시도해 주세요.");
      return;
    }
    if (galleryBusy || (!allowUploadBusy && photoBusy.current) || (showLoading && submitting)) return;
    if (!validateDraftMinimum({ dismissExitConfirm: dismissExitOnValidationFailure })) return;
    if (!validateNoticeFields({ dismissExitConfirm: dismissExitOnValidationFailure, closeFullPreview: true })) return;
    const draftToSave = latestInvitation.current;
    const savingSnapshot = JSON.stringify(draftToSave);
    if (showSuccessToast) { window.clearTimeout(saveToastTimer.current); setSaveToastVisible(false); }
    if (showLoading) setSubmitting("draft");
    try {
      window.localStorage.setItem("dear-day-draft", savingSnapshot);
      window.localStorage.removeItem("dear-day-draft-owner");
      setPublished(false);
      const supabase = getSupabaseBrowserClient();
      if (!supabase) { setSaveNotice("이 기기 임시 저장 완료"); return allowLocalSuccess ? "local" : undefined; }
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { setLoginRequired(true); setSaveNotice("이 기기 임시 저장 완료 · 로그인 후 온라인 저장이 가능해요"); return allowLocalSuccess ? "local" : undefined; }
      window.localStorage.setItem("dear-day-draft-owner", session.user.id);
      const slug = eventSlug || `invite-${window.crypto.randomUUID()}`;
      const response = await sessionFetch("/api/events", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ slug, invitation: draftToSave, templateSelectionChanged: templateSelectionChanged.current }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) return setSaveNotice(result.error || "저장에 실패했어요. 잠시 후 다시 시도해 주세요.");
      const savedStatus = result.status || "draft";
      templateSelectionChanged.current = false;
      setTemplateRevision(current => current + 1);
      savedInvitationSnapshot.current = savingSnapshot;
      setLoginRequired(false); window.localStorage.setItem("dear-day-event-slug", slug); setEventSlug(slug); setEventStatus(savedStatus);
      if ((savedStatus === "draft" || savedStatus === "suspended") && showSuccessToast) { setSaveNotice(""); showSavedToast(savedStatus === "suspended" ? "변경사항이 저장되었습니다. 재발행은 내 초대장 → 다시 발행하기에서 가능합니다.." : "임시 저장이 완료되었습니다."); }
      else if (savedStatus === "published" && showSuccessToast) { setSaveNotice(""); showSavedToast("수정사항이 공개 초대장에 반영되었습니다."); }
      else setSaveNotice(savedStatus === "paid" ? "결제완료 상태로 저장했어요." : savedStatus === "published" ? "발행된 초대장을 저장했어요." : "");
      return slug;
    } finally {
      if (showLoading) setSubmitting("");
    }
  };
  const purchaseSaving = useRef(false);
  const purchaseFromEditor = async () => {
    if (purchaseSaving.current) return;
    purchaseSaving.current = true;
    try {
      await openSmartstorePurchase({ save: () => saveDraft({ showSuccessToast: true }), kind: invitation.eventKind });
    } finally { purchaseSaving.current = false; }
  };
  // When the reservation feature is enabled, a Storage upload needs an existing
  // event row. Reuse the regular draft validation/save path; never invent a slug
  // without persisting the event. Only one pre-upload save may run at a time.
  const ensureEventSlugForUpload = async () => {
    if (eventSlug) return eventSlug;
    if (!preUploadSave.current) {
      preUploadSave.current = saveDraft({ showLoading: false, allowUploadBusy: true })
        .finally(() => { preUploadSave.current = null; });
    }
    const slug = await preUploadSave.current;
    if (!slug || slug === "local") throw new Error("사진·음악을 올리려면 필수 정보를 입력하고 먼저 임시저장해 주세요.");
    return slug;
  };
  const uploadEventSlug = async () =>
    process.env.NEXT_PUBLIC_INVITATION_UPLOAD_RESERVATIONS_READY === "true"
      ? ensureEventSlugForUpload()
      : eventSlug || "";
  // The editor guard runs only after the top popup has handled navigation.
  useEffect(() => {
    if (!eventReady) return;
    popupHistory.activate();
    const onBack = event => {
      if (skipExitWarning.current || popupHistory.onPopState(event.state)) return;
      popupHistory.ensureGuard();
      if (exitConfirmOpenRef.current) {
        exitDestination.current = null;
        setExitConfirmOpen(false);
        return;
      }
      if (hasUnsavedChanges()) { exitDestination.current = { type: "back" }; setExitConfirmOpen(true); }
      else { skipExitWarning.current = true; window.history.go(-2); }
    };
    const onEscape = event => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (popupHistory.closeTop()) { event.preventDefault(); event.stopImmediatePropagation(); }
    };
    const onBeforeUnload = event => {
      if (!skipExitWarning.current && hasUnsavedChanges()) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("popstate", onBack);
    window.addEventListener("keydown", onEscape, true);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => { popupHistory.deactivate(); window.removeEventListener("popstate", onBack); window.removeEventListener("keydown", onEscape, true); window.removeEventListener("beforeunload", onBeforeUnload); };
  }, [eventReady, popupHistory]);
  const requestEditorExit = (event, href) => {
    if (!hasUnsavedChanges()) return;
    event.preventDefault();
    exitDestination.current = { type: "url", href };
    setExitConfirmOpen(true);
  };
  const completeEditorExit = () => {
    const destination = exitDestination.current;
    skipExitWarning.current = true;
    setExitConfirmOpen(false);
    if (destination?.type === "url") window.location.assign(destination.href);
    else window.history.go(-2);
  };
  const saveAndExitEditor = async () => {
    if (exitSaving) return;
    setExitSaving(true);
    try {
      const result = await saveDraft({ showSuccessToast: true, dismissExitOnValidationFailure: true });
      if (result && result !== "local" && !hasUnsavedChanges()) completeEditorExit();
    } catch (error) {
      setSaveNotice(error?.message || "저장에 실패했어요. 다시 시도해 주세요.");
    } finally { setExitSaving(false); }
  };
  const moveEditorStep = async (nextStep) => {
    if (stepSaveLock.current || submitting || galleryBusy || photoBusy.current || uploadingPhoto || !eventReady || nextStep === editorStep) return;
    if (editorStep === 4 && nextStep !== 4 && !validateNoticeFields()) return;
    stepSaveLock.current = true;
    setStepSaving(true);
    try {
      setEditorStep(nextStep);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      setSaveNotice(error?.message || "자동 저장에 실패했어요. 다시 시도해 주세요.");
    } finally {
      stepSaveLock.current = false;
      setStepSaving(false);
    }
  };
  useEffect(() => {
    const preserve = event => {
      if (!eventReady) return;
      if (galleryBusy || photoBusy.current) { event.preventDefault(); return; }
      try {
        window.localStorage.setItem("dear-day-draft", JSON.stringify(latestInvitation.current));
        window.localStorage.removeItem("dear-day-draft-owner");
        if (eventSlug) event.detail.searchParams.set("slug", eventSlug);
        event.detail.searchParams.set("resume", "draft");
        skipExitWarning.current = true;
      } catch { event.preventDefault(); }
    };
    window.addEventListener("dearday:before-login", preserve);
    return () => window.removeEventListener("dearday:before-login", preserve);
  }, [eventReady, eventSlug, galleryBusy]);
  const continueAfterLogin = () => {
    window.localStorage.setItem("dear-day-draft", JSON.stringify(invitation));
    window.localStorage.removeItem("dear-day-draft-owner");
    const query = new URLSearchParams(window.location.search);
    query.set("resume", "draft");
    const returnPath = `${window.location.pathname}?${query.toString()}`;
    window.location.assign(`/?login=required&returnUrl=${encodeURIComponent(returnPath)}`);
  };
  const validateForPublish = () => {
    if (!validateNoticeFields({ closeFullPreview: true })) return false;
    if (isPastEventStart(invitation.date, invitation.time) || (invitation.date && invitation.date < todayInKorea())) {
      setFlowNotice(EVENT_DATE_WARNING);
      showSavedToast(EVENT_DATE_WARNING, { validation: true });
      if (previewOpen) closePreview();
      setEditorStep(0);
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
        const target = document.querySelector('[data-field-key="date"]');
        if (!target) return;
        let ancestor = target.closest("details");
        while (ancestor) { ancestor.open = true; ancestor = ancestor.parentElement?.closest("details"); }
        target.scrollIntoView({ behavior: "smooth", block: "center" });
      }));
      return false;
    }
    const unfilledPhotoSlots = activePhotoSlots.filter(layer => !invitation.heroSlotPhotos?.[layer.id]);
    if (unfilledPhotoSlots.length) {
      const message = `HERO 사진 ${unfilledPhotoSlots.length}장을 더 등록해 주세요.`;
      setFlowNotice(message);
      showSavedToast(message, { validation: true });
      setEditorStep(0);
      return false;
    }
    const invitationForValidation = { ...invitation, galleryImages: galleryPhotos.map((photo) => photo.url).filter(Boolean) };
    const missingFields = getAllMissingRequiredFields(invitationForValidation, invitation.eventKind, eventTypeConfig);
    if (!missingFields.length) {
      if (eventStatus !== "published") void recordAnalytics("complete", null, true);
      return true;
    }

    const message = `필수 항목을 입력해 주세요: ${missingFields.join(", ")}`;
    setFlowNotice(message);
    showSavedToast(message, { validation: true });

    const fields = eventConfig.sections.flatMap((section) => section.rows.flat());
    const firstMissing = missingFields[0];
    const missingField = fields.find((field) => field.label === firstMissing);
    const missingExtendedField = extendedInfoFields.find(([field, key]) =>
      field.state === "required" && field.label === firstMissing && (!extendedInfoEnabled || !String(invitation[key] || "").trim()));
    const targetKey = missingExtendedField?.[1] || missingField?.requiredKeys?.find((key) => !String(invitation[key] ?? "").trim()) || missingField?.key;

    if (firstMissing === "템플릿") {
      setEditorStep(1);
    } else {
      if (previewOpen) closePreview();
      if (firstMissing === galleryMatrix.label) setEditorStep(2);
      else if (missingExtendedField) {
        setEditorStep(4);
        if (!extendedInfoEnabled) update("extendedEventInfoEnabled", true);
      }
      else if (firstMissing === noticeMatrix.label) setEditorStep(4);
      else setEditorStep(0);
      // The required fields live inside collapsed accordions. Open their ancestors
      // before scrolling, otherwise the target has no visible position to focus.
      if (targetKey) {
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
          const target = Array.from(document.querySelectorAll("[data-field-key]"))
            .find(element => element.getAttribute("data-field-key") === targetKey);
          if (!target) return;
          let ancestor = target.closest("details");
          while (ancestor) {
            ancestor.open = true;
            ancestor = ancestor.parentElement?.closest("details");
          }
          target.classList.add("dd-required-field-missing");
          window.requestAnimationFrame(() => {
            target.scrollIntoView({ behavior: "smooth", block: "center" });
            target.querySelector("input:not([disabled]),select:not([disabled]),textarea:not([disabled])")?.focus({ preventScroll: true });
          });
          window.setTimeout(() => target.classList.remove("dd-required-field-missing"), 2200);
        }));
      }
    }
    return false;
  };
  const preparePayment = async () => {
    setFlowNotice("");
    if (!validateForPublish()) return;
    const slug = await saveDraft();
    if (!slug) return;
    setPreviewOpen(false);
    setPublishConfirmOpen(true);
  };
  const requestPublish = () => {
    setFlowNotice("");
    if (!validateForPublish()) return;
    setPreviewOpen(false);
    setPublishConfirmOpen(true);
  };
  const publish = async () => {
    if (submitting || photoBusy.current || galleryBusy || eventStatus === "published") return;
    if (!validateForPublish()) return;
    setSubmitting("publish");
    setFlowNotice("");
    try {
      const slug = await saveDraft({ showLoading: false });
      if (!slug) return;
      const supabase = getSupabaseBrowserClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return setFlowNotice("로그인 후 발행할 수 있어요.");
      const response = await sessionFetch("/api/events", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ slug, invitation: latestInvitation.current, publish: true }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) return setFlowNotice(result.code === "NO_CREDITS" ? "이용권이 없어요. 초대장을 발행하려면 이용권 1개가 필요합니다." : result.missingFields?.length ? `${result.error} (${result.missingFields.join(", ")})` : result.error || "발행에 실패했어요.");
      setEventStatus("published");
      setPublishConfirmOpen(false);
      setPublished(true);
    } finally {
      setSubmitting("");
    }
  };
  const copyAddress = async () => {
    const address = [invitation.venueAddress, invitation.venueBuilding, invitation.venueDetail].map((value) => value?.trim()).filter(Boolean).join(" ");
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = address;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      textarea.remove();
    }
    setAddressCopied(true);
    window.setTimeout(() => setAddressCopied(false), 1800);
  };
  const previewPlaceActions = () => invitation.venueAddress ? <><div className="public-address-copy"><button type="button" onClick={copyAddress}>{addressCopied ? "복사됨" : "주소 복사"}</button><span role="status" aria-live="polite">{addressCopied ? "주소가 복사되었습니다." : ""}</span></div><InvitationMap address={invitation.venueAddress} /></> : null;

  return <EditorPopupHistoryContext.Provider value={popupHistory}><main className={`create-page${editorStep === 4 ? " dd-program-step" : ""}`}>
    <MobileInputController rootSelector=".create-page" hero={heroTextEditorOpen ? { index: heroTextEditorIndex, count: editableHeroTextLayers.length, move: delta => setHeroTextEditorIndex(i => Math.max(0, Math.min(editableHeroTextLayers.length - 1, i + delta))) } : null} />
    <header className="create-header"><a className="brand" href="/" aria-label="DearDay 홈" onClick={event=>requestEditorExit(event,"/")}><DearDayLogo /></a><div className="create-user"><a href="/my-invitations" onClick={event=>requestEditorExit(event,"/my-invitations")}>마이페이지</a><button type="button" className="dd-header-save" onClick={() => saveDraft({ showSuccessToast: true })} disabled={!eventReady || Boolean(submitting) || uploadingPhoto || galleryBusy}>{eventStatus === "published" ? "수정사항 반영" : "저장하기"}</button></div></header>
    <div className="create-layout">
      <section className="editor-panel">
        <p className="dd-editor-group-label">기본 정보 <small>행사 내용을 입력해 주세요.</small></p>
        <div className="dd-required-fields">
        <details className="dd-custom-accordion" open><summary><span><strong>🎉 행사 종류</strong></span><span className="dd-accordion-chevron" aria-hidden="true">⌄</span></summary><div className="dd-accordion-body"><div className="form-section"><Field label="초대장 종류"><select value={invitation.eventKind} onChange={(e) => changeEventKind(e.target.value)} disabled={eventStatus === "published"}>{EVENT_KIND_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field></div></div></details>
        {eventConfig.sections.flatMap((section) => section.id !== "basic" ? [section] : [{...section, rows: section.rows.filter((row) => !row.some((field) => field.key === "date" || field.key === "time" || field.key === "venue"))}, {id:"schedule", title:"행사 날짜 · 시간", rows:section.rows.filter((row) => row.some((field) => field.key === "date" || field.key === "time"))}, {id:"venue", title:"행사 장소", rows:section.rows.filter((row) => row.some((field) => field.key === "venue"))}].filter((part) => part.rows.length || part.id === "basic")).map((section) => <details className={`dd-custom-accordion${section.id === "venue" ? " dd-venue-accordion" : ""}`} key={`${invitation.eventKind}-${section.id}` }><summary><span><strong>{section.id === "basic" ? "👤 " : section.id === "message" ? "💌 " : section.id === "schedule" ? "📅 " : section.id === "venue" ? "📍 " : ""}{section.id === "message" ? "인사말" : section.title}</strong></span><span className="dd-accordion-chevron" aria-hidden="true">⌄</span></summary><div className="dd-accordion-body"><div className="form-section">{invitation.eventKind === "wedding" && section.id === "basic" && <div className="dd-wedding-people">
          {["groom","bride"].map((person) => {
            const label = person === "groom" ? "신랑" : "신부";
            const prefix = person === "groom" ? "groom" : "bride";
            const lastKey = person + "LastName";
            const firstKey = person + "FirstName";
            const setNamePart = (key, value) => { const current = latestInvitation.current;
              const lastName = key === lastKey ? value : (current[lastKey] || "");
              const firstName = key === firstKey ? value : (current[firstKey] || (!current[lastKey] && !current[firstKey] ? current[person] || "" : ""));
              const next = {...current, [key]: value, [person]: `${lastName}${firstName}`.trim()};
              latestInvitation.current = next;
              setInvitation(next);
            };
            return <div className="dd-wedding-person" key={person}>
              <div className="dd-wedding-person-row dd-wedding-main-row">
                <span className="dd-wedding-role"><span aria-hidden="true">{person === "groom" ? "👨🏻‍💼" : "👰🏻‍♀️"}</span> {label}</span>
                <input aria-label={label + " 성"} placeholder="성" value={invitation[lastKey] || ""} onChange={(event) => setNamePart(lastKey, event.target.value)} onCompositionEnd={(event) => setNamePart(lastKey, event.currentTarget.value)} onBlur={(event) => setNamePart(lastKey, event.currentTarget.value)} />
                <input aria-label={label + " 이름"} placeholder="이름" value={invitation[firstKey] || (!invitation[lastKey] && !invitation[firstKey] ? invitation[person] || "" : "")} onChange={(event) => setNamePart(firstKey, event.target.value)} onCompositionEnd={(event) => setNamePart(firstKey, event.currentTarget.value)} onBlur={(event) => setNamePart(firstKey, event.currentTarget.value)} />
              </div>
              {["Father","Mother"].map((parent) => {
                const nameKey = prefix + parent + "Name";
                const deceasedKey = prefix + parent + "Deceased";
                const parentLabel = parent === "Father" ? "아버지" : "어머니";
                return <div className="dd-wedding-person-row dd-wedding-parent-row" key={nameKey}>
                  <span className="dd-wedding-role">{parentLabel}</span>
                  <input aria-label={label + " " + parentLabel + " 성함"} placeholder="성함" value={invitation[nameKey] || ""} onChange={(event) => update(nameKey, event.target.value)} onCompositionEnd={(event) => commitTextInput(nameKey, event)} onBlur={(event) => commitTextInput(nameKey, event)} />
                  <label className="dd-wedding-deceased"><input type="checkbox" checked={Boolean(invitation[deceasedKey])} onChange={(event) => update(deceasedKey, event.target.checked)} /><span>故</span></label>
                </div>;
              })}
            </div>;
          })}
        </div>}
        {section.id === "basic" && invitation.eventKind === "wedding" && <HeroEnglishNameFields creator roles={heroEnglishRoles(selectedHero?.config?.textLayers, activeHeroLayerOverrides(invitation))} value={invitation.heroEnglishNames} onChange={(role,field,text)=>setInvitation(current=>({...current,heroEnglishNames:editHeroEnglishName(current.heroEnglishNames,role,field,text)}))} />}
        {section.rows.map((row, rowIndex) => {
          const isWeddingBasic = invitation.eventKind === "wedding" && section.id === "basic";
          if (isWeddingBasic && rowIndex < 3) return null;
          const lastLinkedRow = section.rows.reduce((last, fields, index) => fields.some(field => gatheringHeroFields.has(field.key)) ? index : last, -1);
          const showHint = selectedHero && section.id === "basic" && invitation.eventKind === "gathering" && rowIndex === lastLinkedRow;
          return <Fragment key={rowIndex}>{row.length > 1 ? <div className="field-grid">{row.map(renderConfigField)}</div> : row.map(renderConfigField)}{showHint && <HeroCoverEditHint />}</Fragment>;
        })}
        {selectedHero && section.id === "basic" && invitation.eventKind !== "gathering" && <HeroCoverEditHint />}</div></div></details>)}
        <div >
        {accountConfig.enabled && <details ref={accountDisclosureRef} className="dd-custom-accordion"><summary><span><strong>💝 {accountConfig.sectionLabel}</strong><small>은행 및 계좌 정보를 입력해요.</small></span><span className="dd-accordion-chevron" aria-hidden="true">⌄</span></summary><div className="dd-accordion-body">
        <div className="form-section"><h2>{accountConfig.sectionLabel} <small>선택</small></h2>{accountConfig.groups.map((group) => {
          const accountFields = [group.bankKey, group.holderKey, group.accountKey];
          const expanded = isAccountEditorExpanded(group.key, accountFields);
          return <div className="account-editor dd-account-choice" key={group.key}><label style={{display:"flex",alignItems:"center",gap:9,cursor:"pointer",fontWeight:700,fontSize:13}}><input type="checkbox" checked={expanded} onChange={(event)=>toggleAccountEditor(group.key,accountFields,event.target.checked)} style={{width:16,height:16,flex:"none",accentColor:"#a87856"}}/>{group.label}</label>{expanded && <div style={{marginTop:12}}><div className="field-grid"><Field label="은행명"><BankSelector value={invitation[group.bankKey]||""} onChange={(bankName)=>update(group.bankKey,bankName)}/></Field><Field label="예금주"><input placeholder={invitation[group.nameKey]||"예금주 이름"} value={invitation[group.holderKey]||""} onChange={(e)=>update(group.holderKey,e.target.value)}/></Field></div><Field label="계좌번호"><input inputMode="numeric" placeholder="- 없이 입력해도 돼요" value={invitation[group.accountKey]||""} onChange={(e)=>update(group.accountKey,e.target.value)}/></Field></div>}</div>;
        })}{invitation.eventKind==="wedding"&&[["신랑 아버지","groomFather",invitation.groomFatherName],["신랑 어머니","groomMother",invitation.groomMotherName],["신부 아버지","brideFather",invitation.brideFatherName],["신부 어머니","brideMother",invitation.brideMotherName]].map(([label,key,name])=>{
          const accountFields = [`${key}Bank`,`${key}AccountHolder`,`${key}Account`];
          const expanded = isAccountEditorExpanded(key,accountFields);
          return <div className="account-editor dd-account-choice" key={key}><label style={{display:"flex",alignItems:"center",gap:9,cursor:"pointer",fontWeight:700,fontSize:13}}><input type="checkbox" checked={expanded} onChange={(event)=>toggleAccountEditor(key,accountFields,event.target.checked)} style={{width:16,height:16,flex:"none",accentColor:"#a87856"}}/>{label}</label>{expanded && <div style={{marginTop:12}}><div className="field-grid"><Field label="은행명"><BankSelector value={invitation[`${key}Bank`]||""} onChange={(bankName)=>update(`${key}Bank`,bankName)}/></Field><Field label="예금주"><input placeholder={name||"예금주 이름"} value={invitation[`${key}AccountHolder`]||""} onChange={(e)=>update(`${key}AccountHolder`,e.target.value)}/></Field></div><Field label="계좌번호"><input inputMode="numeric" placeholder="- 없이 입력해도 돼요" value={invitation[`${key}Account`]||""} onChange={(e)=>update(`${key}Account`,e.target.value)}/></Field></div>}</div>;
        })}</div>
        </div></details>}
        </div>
        {contactConfig.enabled && <details className="dd-custom-accordion"><summary><span><strong>📞 연락처</strong><small>{invitation.eventKind === "wedding" ? "신랑·신부와 양가 혼주 연락처를 설정해요." : invitation.eventKind === "first_birthday" ? "부모 연락처를 설정해요." : "행사 연락처를 설정해요."}</small></span><span className="dd-accordion-chevron" aria-hidden="true">⌄</span></summary><div className="dd-accordion-body">
        <div className="form-section"><h2>{contactConfig.sectionLabel} <small>선택</small></h2><p style={{fontSize:12,color:"#8c7468"}}>{invitation.eventKind === "wedding" ? "기존에 입력한 이름을 사용합니다. 전화번호를 입력한 사람에게만 전화·문자 버튼이 표시돼요." : invitation.eventKind === "first_birthday" ? "기본정보에서 입력한 부모 이름을 사용합니다. 전화번호를 입력한 사람에게만 연락처를 표시할 수 있어요." : contactConfig.roles.some((role) => role.editableName) ? "연락 담당자별 이름과 전화번호를 선택해서 입력할 수 있어요. 전화번호를 입력한 사람만 초대장에 표시됩니다." : "기본정보에서 입력한 이름을 사용합니다. 전화번호를 입력한 사람만 초대장에 표시됩니다."}</p><div style={{display:"flex",flexDirection:"column",gap:12}}>{contactConfig.roles.map((role)=>{
          const expanded = isContactEditorExpanded(role);
          return <div key={role.key} style={{border:"1px solid #e9e3df",borderRadius:12,padding:"12px 14px",background:"#fff"}}>
            <label style={{display:"flex",alignItems:"center",gap:9,cursor:"pointer",fontWeight:700,fontSize:13}}>
              <input type="checkbox" checked={expanded} onChange={(event)=>setExpandedContactEditors((previous)=>({...previous,[role.key]:event.target.checked}))} style={{width:16,height:16,flex:"none",accentColor:"#a87856"}}/>
              {role.label}{!role.editableName && invitation[role.nameKey] ? " · " + invitation[role.nameKey] : ""}
            </label>
            {expanded && <div style={{marginTop:12}}>
              {role.editableName && <Field label={role.label + " 이름"}><input type="text" autoComplete="off" placeholder="이름 (선택)" value={invitation[role.nameKey]||""} onChange={event=>update(role.nameKey,event.target.value)} maxLength={40}/></Field>}
              <Field label="전화번호"><input type="tel" inputMode="tel" autoComplete="off" placeholder="전화번호 (선택)" value={invitation[role.phoneKey]||""} onChange={event=>update(role.phoneKey,event.target.value)} maxLength={20}/></Field>
            </div>}
          </div>;
        })}</div></div>
        </div></details>}
        </div>
        <div >
        <details className="dd-custom-accordion"><summary><span><strong>✨ 인트로 화면</strong><small>초대장을 열 때 잠깐 나타나는 레터링을 꾸며요.</small></span><span className="dd-accordion-chevron" aria-hidden="true">⌄</span></summary><div className="dd-accordion-body"><div className="form-section dd-user-intro-editor">
          <label className="dd-user-intro-toggle"><span>인트로 사용</span><input type="checkbox" checked={effectiveIntro.enabled===true} onChange={event=>setIntroOverride("enabled",event.target.checked)}/></label>
          {effectiveIntro.enabled===true&&<>
            <label>레터링 문구<textarea rows={3} maxLength={80} value={effectiveIntro.text} onChange={event=>setIntroOverride("text",event.target.value)} placeholder="인트로 문구를 입력하세요 (Enter로 줄바꿈)" style={{resize:"vertical",minHeight:76,whiteSpace:"pre-wrap"}}/></label>
            <div className="dd-user-intro-font-field"><span>글꼴</span><button type="button" className="dd-user-intro-font-trigger" aria-expanded={introFontPickerOpen} onClick={()=>setIntroFontPickerOpen(open=>!open)}><span style={{fontFamily:introSelectedFont?.family||"inherit"}}>{introSelectedFont?.name||"글꼴 선택"}</span><span aria-hidden="true">{introFontPickerOpen?"⌃":"⌄"}</span></button>{introFontPickerOpen&&<div className="dd-user-intro-font-list" role="group" aria-label="인트로 글꼴 선택">{latinHeroFonts.map(font=><link key={font.id} rel="stylesheet" href={font.latinCss}/>)}{introFontChoices.map(font=><button key={font.id} type="button" className={"dd-user-intro-font-option"+(effectiveIntro.fontId===font.id?" is-selected":"")} aria-pressed={effectiveIntro.fontId===font.id} onClick={()=>{setIntroOverride("fontId",font.id);setIntroFontPickerOpen(false)}}><span className="dd-user-intro-font-sample" style={{fontFamily:font.family,fontWeight:font.weight}}>{font.sample}</span><span className="dd-user-intro-font-name">{font.name}{!INTRO_FONT_IDS.includes(font.id)?" · 템플릿 글꼴":""}</span>{effectiveIntro.fontId===font.id&&<span className="dd-user-intro-font-check" aria-hidden="true">✓</span>}</button>)}</div>}</div>
            <div className="dd-user-intro-grid"><label>글자 크기 <span>{effectiveIntro.fontSize}px</span><input type="range" min="16" max="72" step="1" value={effectiveIntro.fontSize} onChange={event=>setIntroOverride("fontSize",Number(event.target.value))}/></label><label>글자 색상<div className="dd-user-intro-color"><input type="color" value={effectiveIntro.textColor} onChange={event=>setIntroOverride("textColor",event.target.value)}/><span>{effectiveIntro.textColor}</span></div></label><label>배경 색상<div className="dd-user-intro-color"><input type="color" value={effectiveIntro.backgroundColor} onChange={event=>setIntroOverride("backgroundColor",event.target.value)}/><span>{effectiveIntro.backgroundColor}</span></div></label></div><div className="dd-user-intro-speed"><span>레터링 쓰기 속도</span><div className="dd-user-intro-speed-options" role="group" aria-label="레터링 쓰기 속도">{introSpeedOptions.map(option=><button key={option.id} type="button" className={introSpeedSelected===option.id?"is-selected":""} aria-pressed={introSpeedSelected===option.id} onClick={()=>setIntroOverride("writeDuration",option.duration)}>{option.label}</button>)}</div>{introSpeedSelected==="custom"&&<small>현재 설정 {effectiveIntro.writeDuration}초 · 버튼을 누르면 속도가 변경됩니다.</small>}</div>
            <div ref={introPreviewRef} className="dd-user-intro-preview" style={{backgroundColor:effectiveIntro.backgroundColor,position:"relative",overflow:"hidden",padding:0}}>
              <div style={{position:"relative",width:390,height:210,flex:"none",transform:`scale(${Math.min(1,introPreviewWidth/390)})`,transformOrigin:"center center"}}>
                <div style={{position:"absolute",inset:0,display:"flex",alignItems:"center",justifyContent:"center"}}><span style={{display:"block",width:"88%",maxWidth:390,minWidth:0,fontFamily:HERO_FONTS.find(font=>font.id===effectiveIntro.fontId)?.family||"cursive",fontSize:effectiveIntro.fontSize+"px",lineHeight:1.35,color:effectiveIntro.textColor,whiteSpace:"pre-wrap",overflowWrap:"break-word",wordBreak:"normal",textAlign:"center"}}>{effectiveIntro.text}</span></div>
                {introPlaying&&<div className="dd-user-intro-animation classic-hero" key={introReplay} style={{position:"absolute",inset:0,width:"100%",height:"100%"}}><HeroIntro intro={effectiveIntro}/><span className="dd-user-intro-animation-timer" style={{animationDuration:`${Number(effectiveIntro.writeDuration)+Number(effectiveIntro.holdDuration)+Number(effectiveIntro.fadeDuration)}s`}} onAnimationEnd={()=>setIntroPlaying(false)}/></div>}
              </div>
            </div>
            <div className="dd-user-intro-actions"><button type="button" className="save-button" onClick={()=>{setIntroReplay(n=>n+1);setIntroPlaying(true)}}>▶ 애니메이션 미리보기</button><button type="button" className="save-button" onClick={()=>update("heroIntroOverrides",{})}>템플릿 기본값 복원</button></div>
            
          </>}
          </div></div></details>
        <details className="dd-custom-accordion"><summary><span><strong>🖼️ HERO 프레임</strong><small>초대장의 첫 화면 디자인을 선택하세요.</small></span><span className="dd-accordion-chevron" aria-hidden="true">⌄</span></summary><div className="dd-accordion-body"><div className="dd-design-picker-row"><span>선택된 디자인: {heroOptions.find((hero)=>hero.id===invitation.heroPresetId)?.name || "없음"}</span><button type="button" className="dd-design-picker-launch" onClick={()=>setDesignPickerOpen("hero")}>디자인 선택</button></div></div></details>
        <details className="dd-custom-accordion"><summary><span><strong>🎨 본문 테마</strong><small>초대장 본문의 스타일을 선택하세요.</small></span><span className="dd-accordion-chevron" aria-hidden="true">⌄</span></summary><div className="dd-accordion-body"><div className="dd-design-picker-row"><div className="dd-body-theme-selection-info"><span>선택된 디자인: {templateOptions.find((template)=>template.id===invitation.templateId)?.name || "없음"}</span><small className="dd-body-theme-auto-help">HERO 프레임에 맞는 본문 테마가 자동 적용돼요. 원하는 디자인으로 변경할 수도 있어요.</small></div><button type="button" className="dd-design-picker-launch" onClick={()=>setDesignPickerOpen("body")}>디자인 선택</button></div>{templateNotice && <p className="photo-notice" role="status">{templateNotice}</p>}
          <div className="dd-body-style-controls">
            <div className="dd-body-style-heading"><strong>본문 스타일 꾸미기</strong><button type="button" className="dd-body-live-preview-button" aria-expanded={bodyStylePreviewOpen} onClick={()=>setBodyStylePreviewOpen(value=>!value)}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg><span>{bodyStylePreviewOpen?"미리보기 접기":"미리보기 열기"}</span></button></div>
            {bodyStylePreviewOpen && (previewReady ? <div className="dd-body-style-sticky-preview"><BodyStyleLivePreview invitation={previewInvitation} eventKind={invitation.eventKind} templateId={invitation.templateId} templateConfig={composedTemplateRender.config} templateAssets={composedTemplateRender.assets}/></div> : <div>{previewLoading}</div>)}
            <button type="button" className="dd-body-style-accordion-trigger" aria-expanded={bodyPaletteOpen} onClick={()=>setBodyPaletteOpen(open=>!open)}><strong>추천 색상 조합</strong><span aria-hidden="true">{bodyPaletteOpen?"⌃":"⌄"}</span></button>
            {bodyPaletteOpen && <div className="dd-body-style-palettes">{BODY_STYLE_PALETTES.map(palette=><button key={palette.id} type="button" onClick={()=>setInvitation(current=>({...current,bodyStyleOverrides:{...normalizeBodyStyleOverrides(current.bodyStyleOverrides),overlayColor:palette.overlayColor,overlayOpacity:current.bodyStyleOverrides?.overlayOpacity??0.25,textColor:palette.textColor,titleColor:palette.titleColor,calendarColor:palette.calendarColor}}))}><span className="dd-body-style-swatches">{["overlayColor","textColor","titleColor","calendarColor"].map(key=><i key={key} style={{background:palette[key]}}/>)}</span><span>{palette.name}</span></button>)}</div>}
            <button type="button" className="dd-body-style-accordion-trigger" aria-expanded={bodyColorsOpen} onClick={()=>setBodyColorsOpen(open=>!open)}><strong>개별 색상</strong><span aria-hidden="true">{bodyColorsOpen?"⌃":"⌄"}</span></button>
            {bodyColorsOpen && <div className="dd-body-style-color-fields">
            {([["overlayColor","배경 Overlay 색상"],["textColor","기본 글자색"],["titleColor","본문 제목색"],["calendarColor","달력 포인트색"]]).map(([key,label])=>{const current=normalizeBodyStyleOverrides(invitation.bodyStyleOverrides);const defaultColor=key==="overlayColor"?(templateRender.config?.background?.overlayColor||"#FFFFFF"):key==="textColor"?(templateRender.config?.colors?.text||"#303030"):key==="titleColor"?(templateRender.config?.colors?.title||"#604E47"):(templateRender.config?.colors?.accent||"#B78B72");const value=current[key]||defaultColor;return <label key={key} className="dd-body-style-color-row"><span>{label}</span><input type="color" value={value} onChange={event=>setInvitation(old=>({...old,bodyStyleOverrides:{...normalizeBodyStyleOverrides(old.bodyStyleOverrides),[key]:event.target.value,...(key==="overlayColor"&&old.bodyStyleOverrides?.overlayOpacity===undefined?{overlayOpacity:0.25}:{})}}))}/><input type="text" aria-label={label+" HEX"} maxLength={7} value={value} onChange={event=>{if(/^#[0-9a-fA-F]{6}$/.test(event.target.value))setInvitation(old=>({...old,bodyStyleOverrides:{...normalizeBodyStyleOverrides(old.bodyStyleOverrides),[key]:event.target.value}}))}}/></label>})}
            <label className="dd-body-style-opacity"><span>Overlay 투명도 · {Math.round((invitation.bodyStyleOverrides?.overlayOpacity??templateRender.config?.background?.overlayOpacity??0)*100)}%</span><input type="range" min="0" max="100" step="1" value={Math.round((invitation.bodyStyleOverrides?.overlayOpacity??templateRender.config?.background?.overlayOpacity??0)*100)} onChange={event=>setInvitation(old=>({...old,bodyStyleOverrides:{...normalizeBodyStyleOverrides(old.bodyStyleOverrides),overlayOpacity:Number(event.target.value)/100}}))}/></label>
            </div>}
            <strong className="dd-body-style-subheading">글꼴</strong>
            {([["titleFont","제목 글꼴"],["bodyFont","기본 글꼴"]]).map(([key,label])=><div key={key} className="dd-body-style-font-row"><span>{label}</span><button type="button" className="dd-body-font-open" onClick={()=>{setBodyPaletteOpen(false);setBodyColorsOpen(false);setBodyFontPicker(key)}}>{TEMPLATE_FONT_OPTIONS.find(font=>font.value===invitation.bodyStyleOverrides?.[key])?.label||"테마 기본값"} <span aria-hidden="true">⌄</span></button></div>)}
            <button type="button" className="dd-body-style-reset" onClick={()=>setInvitation(old=>({...old,bodyStyleOverrides:{}}))}>색상·글꼴 테마 기본값 복원</button>
            <p className="dd-body-style-hint">버튼 디자인과 퀵메뉴 아이콘 색상은 관리자 공통 설정을 유지합니다.</p>
          </div></div></details>
        {bodyFontPicker && <div className="dd-body-font-modal-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setBodyFontPicker(null)}}><section className="dd-body-font-modal" role="dialog" aria-modal="true" aria-labelledby="dd-body-font-modal-title"><header className="dd-body-font-modal-header"><div><strong id="dd-body-font-modal-title">{bodyFontPicker==="titleFont"?"제목 글꼴":"기본 글꼴"} 선택</strong><p>예시 글씨를 눌러 바로 적용하세요.</p></div><button type="button" aria-label="글꼴 선택 닫기" onClick={()=>setBodyFontPicker(null)}>×</button></header><div className="dd-body-font-modal-scroll"><div className="dd-body-font-modal-grid">{[{id:"",name:"테마 기본값",category:"현재 테마 설정",family:"inherit",sample:"우리의 소중한 순간"},...((bodyFontPicker==="titleFont"?BODY_TITLE_FONT_IDS:["gowun-dodum","nanum-myeongjo","gowun-batang","hahmlet","song-myung","nanum-pen-script","hi-melody","cormorant-garamond","great-vibes","dancing-script","pocheon-makgeolli","bm-euljiro","gamja-flower","barlow-condensed-extrabold-italic","kalam-regular","rock-salt","caveat-regular","alex-brush"]).map(id=>HERO_FONTS.find(font=>font.id===id)).filter(Boolean))].map(font=><button key={font.id||"default"} type="button" className={`dd-body-font-card${(invitation.bodyStyleOverrides?.[bodyFontPicker]||"")===font.id?" is-selected":""}`} onClick={()=>{setInvitation(old=>{const overrides={...normalizeBodyStyleOverrides(old.bodyStyleOverrides)};if(font.id)overrides[bodyFontPicker]=font.id;else delete overrides[bodyFontPicker];return {...old,bodyStyleOverrides:overrides}});setBodyFontPicker(null)}}><span className="dd-body-font-card-name">{font.name}</span><span className="dd-body-font-card-category">{font.category}</span><span className="dd-body-font-card-sample" style={{fontFamily:font.family,fontWeight:font.weight||400,fontStyle:font.style||"normal"}}>{font.sample}</span>{(invitation.bodyStyleOverrides?.[bodyFontPicker]||"")===font.id&&<span className="dd-body-font-card-selected">✓ 선택됨</span>}</button>)}</div></div></section></div>}
        {designPickerOpen && <div className="dd-design-picker-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setDesignPickerOpen(null)}}><section className={`dd-design-picker-dialog${designPickerOpen==="hero"||designPickerOpen==="body"?" dd-design-picker-dialog-hero":""}`} role="dialog" aria-modal="true" aria-label={designPickerOpen==="hero"?"HERO 프레임 선택":"본문 테마 선택"}><header className="dd-design-picker-header"><strong>{designPickerOpen==="hero"?"HERO 프레임 선택":"본문 테마 선택"}</strong><button type="button" aria-label="닫기" onClick={()=>setDesignPickerOpen(null)}>×</button></header>{designPickerOpen==="hero"?<HeroFrameCarousel onClose={()=>setDesignPickerOpen(null)} options={heroOptions} selectedId={invitation.heroPresetId} getThumbnail={hero=>resolveTemplateThumbnail(hero.assets?.thumbnail?.url,completedCardMatch&&hero.id===invitation.heroPresetId?completedCardImages?.heroUrl:collectionHeroThumbnail(hero.id),true)} onSelect={id=>{const matched=collectionThumbnailItems.find(item=>item.hero_preset_id===id&&templateOptions.some(template=>template.id===item.body_template_id));const matchedBodyId=matched?.body_template_id||"";setInvitation(current=>{const heroChanged=current.heroPresetId!==id;const nextBodyId=heroChanged&&matchedBodyId?matchedBodyId:current.templateId;const bodyChanged=nextBodyId!==current.templateId;return {...current,heroPresetId:id,templateId:nextBodyId,completedTemplateKey:heroChanged?(matchedBodyId?matched.template_key||"": ""):current.completedTemplateKey,bodyStyleOverrides:bodyChanged?{}:current.bodyStyleOverrides,heroIntroOverrides:heroChanged?{}:current.heroIntroOverrides,heroTextOverrides:heroChanged?{}:current.heroTextOverrides,heroLayerOverrides:heroChanged?{}:current.heroLayerOverrides,heroExtraTextLayers:heroChanged?[]:current.heroExtraTextLayers};});if(matchedBodyId){setTemplateNotice("");setTemplateRevision(value=>value+1);}setDesignPickerOpen(null)}}/>:<HeroFrameCarousel onClose={()=>setDesignPickerOpen(null)} designType="본문 테마" options={templateOptions} selectedId={invitation.templateId} getThumbnail={template=>collectionBodyThumbnail(template.id)||(completedCardMatch&&invitation.templateId===template.id?completedCardImages?.bodyUrl:"")||template.thumbnailUrl} onSelect={id=>{selectTemplate(id);setDesignPickerOpen(null)}}/>}</section></div>}
        </div>
        <div >
        <details className="dd-custom-accordion"><summary><span><strong>📸 대표사진</strong><small>초대장 대표사진을 등록하거나 교체해요.</small></span><span className="dd-accordion-chevron" aria-hidden="true">⌄</span></summary><div className="dd-accordion-body">
        <div className="form-section photo-editor">{hasPhotoSlots ? <><h2>📸 HERO 사진 <small>{activePhotoSlots.length}장</small></h2><p>선택한 HERO 디자인에는 사진 {activePhotoSlots.length}장이 필요해요. 각 사진을 따로 등록해 주세요.</p><div style={{display:"grid",gap:14}}>{activePhotoSlots.map((layer,index)=>{const url=invitation.heroSlotPhotos?.[layer.id];const label=layer.role==="groom"?"신랑 사진":layer.role==="bride"?"신부 사진":`사진 ${index+1}`;return <div key={layer.id} style={{border:"1px solid #dce8fa",borderRadius:12,padding:12,display:"grid",gap:8}}><strong>{label} {url?"✓ 등록됨":"· 미등록"}</strong><Field label={url?"사진 교체":"사진 선택"}><PhotoFilePicker registered={Boolean(url)} uploading={photoUploadTarget === `hero:${layer.id}`} aria-label={label} accept="image/jpeg,image/png,image/webp" onChange={event=>uploadPhoto(event,layer.id)} disabled={uploadingPhoto||Boolean(submitting)||galleryBusy}/></Field>{url&&<div className="photo-selection"><img src={url} alt={label}/><button type="button" className="save-button" disabled={uploadingPhoto||Boolean(submitting)||galleryBusy} onClick={()=>setInvitation(current=>({...current,heroSlotPhotos:{...(current.heroSlotPhotos||{}),[layer.id]:""}}))}>사진 삭제</button></div>}{url&&<div className="hero-photo-focus-controls" style={{display:"grid",gap:10,padding:"12px 0"}}><strong style={{fontSize:13}}>{label} 편집 · 실시간 HERO 미리보기</strong>{previewReady?<HeroEditorPreview invitation={previewInvitation} eventKind={invitation.eventKind} templateId={invitation.templateId} templateConfig={composedTemplateRender.config} templateAssets={composedTemplateRender.assets}/>:previewLoading}<p style={{margin:0,fontSize:12,color:"#8c7468"}}>아래 조절바를 움직이면 위 HERO 미리보기에 바로 반영됩니다.</p><HeroPhotoSaturationSlider value={heroPhotoSaturationValue(invitation, selectedHero?.config, layer)} onChange={value => setPhotoSaturation(layer.id, value)} /><label style={{display:"grid",gap:5,fontSize:13}}>사진 표시 방식<select value={invitation.heroSlotAdjustments?.[layer.id]?.imageFit||"cover"} onChange={event=>setInvitation(current=>({...current,heroSlotAdjustments:{...(current.heroSlotAdjustments||{}),[layer.id]:{...(current.heroSlotAdjustments?.[layer.id]||{}),imageFit:event.target.value}}}))}><option value="cover">프레임 채우기 (일부 잘림)</option><option value="contain">사진 전체 보기 (원본 비율 유지)</option></select></label>{([["imageX","사진 내부 가로 초점",0,100,1],["imageY","사진 내부 세로 초점",0,100,1]]).map(([key,title,min,max,step])=>{const value=invitation.heroSlotAdjustments?.[layer.id]?.[key]??layer[key]??50;return <label key={key} style={{display:"grid",gap:5,fontSize:13}}><span>{title} · {Math.round(value)}%</span><input type="range" min={min} max={max} step={step} value={value} onChange={event=>setInvitation(current=>({...current,heroSlotAdjustments:{...(current.heroSlotAdjustments||{}),[layer.id]:{...(current.heroSlotAdjustments?.[layer.id]||{}),[key]:Number(event.target.value)}}}))}/></label>})}<HeroPhotoZoomSlider control={heroSlotZoomControl(layer.imageZoom,invitation.heroSlotAdjustments?.[layer.id])} onChange={factor=>setInvitation(current=>({...current,heroSlotAdjustments:{...(current.heroSlotAdjustments||{}),[layer.id]:updateHeroSlotZoom(current.heroSlotAdjustments?.[layer.id],factor)}}))}/><button type="button" className="save-button" onClick={() => resetHeroPhoto(layer.id)}>템플릿 기본 설정으로 초기화</button></div>}</div>})}</div><p>JPG · PNG · WEBP, 최대 15MB · 사진은 자동으로 최적화됩니다.</p>{photoNotice&&<p className="photo-notice" role="status">{photoNotice}</p>}</> : selectedHero?.config?.mode === "illustration" ? <p style={{fontSize:13,color:"#8c7468"}}>카드형 HERO는 완성된 디자인이 적용되어 대표사진 등록이 필요하지 않습니다.</p> : <><h2>📸 대표사진 <small>필수</small></h2><p>초대장에 보여줄 대표사진을 등록해보세요.</p><Field label={invitation.coverPhotoUrl ? "사진 교체" : "사진 선택"}><PhotoFilePicker registered={Boolean(invitation.coverPhotoUrl)} uploading={photoUploadTarget === "cover"} aria-label="대표사진" accept="image/jpeg,image/png,image/webp" onChange={uploadPhoto} disabled={uploadingPhoto || Boolean(submitting) || galleryBusy} aria-describedby="photo-help" /></Field><p id="photo-help">JPG · PNG · WEBP, 최대 15MB · 사진은 자동으로 크기를 줄여요.</p>{photoNotice && <p className="photo-notice" role="status" aria-live="polite" style={{margin:"10px 0",padding:"10px 12px",borderRadius:8,background:"#eef5f0",color:"#244a35",fontSize:12,lineHeight:1.6,overflowWrap:"anywhere"}}>{photoNotice}</p>}{invitation.coverPhotoUrl && <div className="photo-selection"><img src={invitation.coverPhotoUrl} alt="첨부한 대표사진" /><button type="button" className="save-button" disabled={uploadingPhoto || Boolean(submitting) || galleryBusy} onClick={() => { update("coverPhotoUrl", ""); setPhotoNotice("사진을 뺐어요. 임시 저장 또는 발행으로 반영해 주세요."); }}>사진 삭제</button></div>}</>}{selectedHero && !hasPhotoSlots && (!hasPhotoSlots && selectedHero.config?.mode !== "illustration" && !invitation.coverPhotoUrl ? <div className="dd-empty-hero-photo" role="status"><span aria-hidden="true">📷</span><strong>대표사진을 등록해 주세요</strong><small>사진을 등록하면 이곳에 HERO 미리보기가 표시됩니다.</small></div> : previewReady ? <HeroEditorPreview invitation={previewInvitation} eventKind={invitation.eventKind} templateId={invitation.templateId} templateConfig={composedTemplateRender.config} templateAssets={composedTemplateRender.assets} /> : previewLoading)}{!hasPhotoSlots && invitation.coverPhotoUrl && ["frame","photo"].includes(selectedHero?.config?.mode) && <><button type="button" className="save-button dd-single-photo-open" onClick={()=>setHeroPhotoEditorOpen(true)}>사진 조정하기</button><div className="dd-single-photo-desktop">{!hasPhotoSlots && invitation.coverPhotoUrl && ["frame","photo"].includes(selectedHero?.config?.mode) && <div className="hero-photo-focus-controls" style={{padding:"14px 0",display:"grid",gap:12}}>
          <HeroPhotoSaturationSlider value={heroPhotoSaturationValue(invitation, composedTemplateRender.config?.hero || selectedHero?.config)} onChange={value => setPhotoSaturation(null, value)} /><label style={{display:"grid",gap:6,fontSize:13}}><span>사진 표시 방식</span><select value={invitation.heroPhotoFit === "contain" ? "contain" : "cover"} onChange={event=>update("heroPhotoFit",event.target.value)} style={{padding:"9px",borderRadius:6,border:"1px solid #d7dbe5",background:"#fff"}}><option value="cover">프레임 채우기 (일부 잘림)</option><option value="contain">사진 전체 보기 (원본 비율 유지)</option></select></label>
          <p style={{margin:0,fontSize:13}}>사진 전체 보기는 여백이 생길 수 있어요. 위치와 크기는 아래에서 조절하세요.</p>
          {([["heroPhotoFocusX","사진 내부 가로 초점","imageX"],["heroPhotoFocusY","사진 내부 세로 초점","imageY"]]).map(([key,label,frameKey])=>{
            const presetValue=Number(selectedHero?.config?.photoFrame?.[frameKey] ?? (frameKey==="imageX"?selectedHero?.config?.positionX:selectedHero?.config?.positionY) ?? 50);
            const value=invitation[key] == null ? presetValue : Number(invitation[key]);
            return <label key={key} style={{display:"grid",gap:5,fontSize:13}}><span>{label} · {Math.round(value)}%</span><input type="range" min="0" max="100" step="1" value={value} onChange={event=>update(key,Number(event.target.value))} style={{width:"100%"}}/></label>;
          })}
          <HeroPhotoZoomSlider control={heroUserZoomControl(invitation.heroPhotoZoom)} onChange={factor=>update("heroPhotoZoom",factor)}/>
          <div><button type="button" className="save-button" onClick={() => resetHeroPhoto()}>템플릿 기본 설정으로 초기화</button></div>
        </div>}</div>{heroPhotoEditorOpen&&<div className="dd-hero-text-modal-backdrop dd-single-photo-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)setHeroPhotoEditorOpen(false)}}><section className="dd-hero-text-modal dd-single-photo-modal" role="dialog" aria-modal="true" aria-label="대표사진 조정"><header className="dd-hero-text-modal-header"><strong>대표사진 조정</strong><button type="button" aria-label="닫기" onClick={()=>setHeroPhotoEditorOpen(false)}>✕</button></header><div className="dd-hero-text-modal-preview">{previewReady?<HeroEditorPreview fitHeight invitation={previewInvitation} eventKind={invitation.eventKind} templateId={invitation.templateId} templateConfig={composedTemplateRender.config} templateAssets={composedTemplateRender.assets} />:previewLoading}</div><div className="dd-hero-text-modal-controls dd-single-photo-controls"><HeroPhotoSaturationSlider value={heroPhotoSaturationValue(invitation, composedTemplateRender.config?.hero || selectedHero?.config)} onChange={value => setPhotoSaturation(null, value)} /><label style={{display:"grid",gap:6,fontSize:13}}><span>사진 표시 방식</span><select value={invitation.heroPhotoFit === "contain" ? "contain" : "cover"} onChange={event=>update("heroPhotoFit",event.target.value)} style={{padding:"9px",borderRadius:6,border:"1px solid #d7dbe5",background:"#fff"}}><option value="cover">프레임 채우기 (일부 잘림)</option><option value="contain">사진 전체 보기 (원본 비율 유지)</option></select></label>
          <p style={{margin:0,fontSize:13}}>사진 전체 보기는 여백이 생길 수 있어요. 위치와 크기는 아래에서 조절하세요.</p>
          {([["heroPhotoFocusX","사진 내부 가로 초점","imageX"],["heroPhotoFocusY","사진 내부 세로 초점","imageY"]]).map(([key,label,frameKey])=>{
            const presetValue=Number(selectedHero?.config?.photoFrame?.[frameKey] ?? (frameKey==="imageX"?selectedHero?.config?.positionX:selectedHero?.config?.positionY) ?? 50);
            const value=invitation[key] == null ? presetValue : Number(invitation[key]);
            return <label key={key} style={{display:"grid",gap:5,fontSize:13}}><span>{label} · {Math.round(value)}%</span><input type="range" min="0" max="100" step="1" value={value} onChange={event=>update(key,Number(event.target.value))} style={{width:"100%"}}/></label>;
          })}
          <HeroPhotoZoomSlider control={heroUserZoomControl(invitation.heroPhotoZoom)} onChange={factor=>update("heroPhotoZoom",factor)}/>
          <div><button type="button" className="save-button" onClick={() => resetHeroPhoto()}>템플릿 기본 설정으로 초기화</button></div>
        </div><footer className="dd-single-photo-footer"><button type="button" className="save-button" onClick={()=>setHeroPhotoEditorOpen(false)}>조정 완료</button></footer></section></div>}</>}<div className="kakao-share-photo-editor"><h3>💬 카카오 공유 대표 이미지 <small>선택</small></h3><p>카카오톡 공유 카드에만 사용하는 이미지예요. 미설정 시 초대장 대표사진이 자동으로 사용됩니다.</p><Field label={invitation.kakaoShareImageUrl ? "공유 이미지 교체" : "공유 이미지 선택"}><PhotoFilePicker registered={Boolean(invitation.kakaoShareImageUrl)} uploading={photoUploadTarget === "kakao-share"} aria-label="카카오 공유 대표 이미지" accept="image/jpeg,image/png,image/webp" onChange={uploadKakaoSharePhoto} disabled={uploadingPhoto || Boolean(submitting) || galleryBusy} aria-describedby="kakao-share-photo-help" /></Field><p id="kakao-share-photo-help">JPG · PNG · WEBP, 최대 15MB · 카카오 카드용 2:1 비율로 저장돼요.</p>{kakaoCrop && <div className="kakao-crop-editor"><div className="kakao-crop-preview" style={{backgroundImage:`url("${kakaoCrop.previewUrl}")`,backgroundPosition:`50% ${kakaoCropY}%`}} /><label>상하 위치 <input type="range" min="0" max="100" value={kakaoCropY} onChange={event=>setKakaoCropY(Number(event.target.value))}/></label><div><button type="button" onClick={()=>{kakaoSaveRevision.current++;URL.revokeObjectURL(kakaoCrop.previewUrl);setKakaoCrop(null);setKakaoSharePhotoNotice("위치 조절을 닫았어요.");}}>위치 조절 닫기</button></div></div>}{invitation.kakaoShareImageUrl && <div className="photo-selection"><img src={invitation.kakaoShareImageUrl} alt="카카오 공유 대표 이미지" /><button type="button" className="save-button" disabled={uploadingPhoto || Boolean(submitting) || galleryBusy} onClick={() => { update("kakaoShareImageUrl", ""); setKakaoSharePhotoNotice("공유 전용 이미지를 삭제했어요. 이제 초대장 대표사진이 자동으로 사용됩니다."); }}>공유 이미지 삭제</button></div>}<p className="photo-notice" role="status" aria-live="polite">{kakaoSharePhotoNotice}</p></div></div>
        </div></details>
        {selectedHero && <details className="dd-custom-accordion"><summary><span><strong>📝 초대장 표지 완성하기</strong><small>{replaceableDecor.length > 0 ? "로고·이미지를 추가하거나 교체하고 표지 문구를 편집해요." : "표지 문구를 확인하고 글자 위치와 크기를 조절해요."}</small></span><span className="dd-accordion-chevron" aria-hidden="true">⌄</span></summary><div className="dd-accordion-body">{replaceableDecor.length>0&&<>
          {previewReady&&<HeroEditorPreview invitation={previewInvitation} eventKind={invitation.eventKind} templateId={invitation.templateId} templateConfig={composedTemplateRender.config} templateAssets={composedTemplateRender.assets}/>}
          <HeroDecorationEditor presetId={invitation.heroPresetId} layers={replaceableDecor} overrides={activeDecorOverrides} assets={composedTemplateRender.assets} disabled={uploadingPhoto||Boolean(submitting)||galleryBusy}
            preview={previewReady?<HeroEditorPreview fitHeight invitation={previewInvitation} eventKind={invitation.eventKind} templateId={invitation.templateId} templateConfig={composedTemplateRender.config} templateAssets={composedTemplateRender.assets}/>:<p>HERO 미리보기를 불러오는 중이에요.</p>} uploadTarget={photoUploadTarget} onUpload={uploadHeroDecor} onChange={(id,modify)=>updateHeroDecor(invitation.heroPresetId,id,modify)}/>
          {heroDecorNotice&&<p className="photo-notice" role="status">{heroDecorNotice}</p>}
        </>}{selectedHero && <div className="dd-hero-display-card"><div className="dd-hero-display-card-title"><span aria-hidden="true"><svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3M13 3v5h5M13 3l5 5M8 12h5M8 16h2"/><path d="m14 17 1-4 5-5 3 3-5 5-4 1Z"/></svg></span><strong>표지 문구 자동 연동</strong></div><p>표지 디자인에 따라 입력하신 이름·날짜·시간·장소 등의 정보가 자동으로 반영돼요. 원하는 경우 문구를 직접 수정할 수 있어요.</p><button type="button" className="dd-hero-display-card-button" onClick={()=>{if(editableHeroTextLayers.length>0){setHeroTextEditorIndex(0);setHeroTextEditorOpen(true)}}}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 20 4-1 12-12-4-4L4 15l-1 5Z"/><path d="m14 5 4 4"/></svg>표지 문구 편집하기</button></div>}
        {heroTextEditorOpen&&editableHeroTextLayers.length>0&&<div className="dd-hero-text-modal-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setHeroTextEditorOpen(false)}}><section className="dd-hero-text-modal dd-hero-wording-modal" role="dialog" aria-modal="true" inert={Boolean(heroWordingFontLayer)} aria-label="HERO 문구 위치 편집"><header className="dd-hero-text-modal-header"><strong>HERO 문구 편집</strong><button type="button" onClick={()=>setHeroTextEditorOpen(false)} aria-label="편집 닫기">✕</button></header><div className="dd-hero-text-modal-preview">{previewReady?<HeroEditorPreview fitHeight invitation={previewInvitation} eventKind={invitation.eventKind} templateId={invitation.templateId} templateConfig={composedTemplateRender.config} templateAssets={composedTemplateRender.assets}/>:<p>HERO 미리보기를 불러오는 중이에요.</p>}</div><div className="dd-hero-text-modal-controls"><div className="dd-hero-wording-scroll"><div className="dd-hero-text-modal-visibility">{[["schedule","날짜·시간"],["venue","행사 장소"],...(invitation.eventKind==="wedding"?[["venue_detail","상세 장소"]]:[])].map(([source,label])=>{const layers=(selectedHero?.config?.textLayers||[]).filter(layer=>layer.source===source);return layers.length?<label key={source}><input type="checkbox" checked={layers.some(layer=>(invitation.heroLayerOverrides?.[layer.id]?.visible??layer.visible??true)!==false)} onChange={event=>setInvitation(current=>({...current,heroLayerOverrides:{...(current.heroLayerOverrides||{}),...Object.fromEntries(layers.map(layer=>[layer.id,{...(current.heroLayerOverrides?.[layer.id]||{}),visible:event.target.checked}]))}}))}/>{label}</label>:null;})}</div>{editableHeroTextLayers.map((layer,index)=>index!==heroTextEditorIndex?null:(()=>{const overrides=activeHeroLayerOverrides(invitation)[layer.id]||{};const binding=normalizeHeroBinding(layer.binding);const value=binding?resolveHeroText(layer,{...getInvitationPresentation(invitation),heroTextContext:{invitation,fields:eventTypeConfig?.fields}}):typeof invitation.heroTextOverrides?.[layer.id]==="string"?invitation.heroTextOverrides[layer.id]:layer.text;const visible=overrides.visible??layer.visible??true;const changeLayer=(key,value)=>setInvitation(current=>({...current,heroLayerOverridesPresetId:current.heroPresetId,heroLayerOverrides:{...activeHeroLayerOverrides(current),[layer.id]:{...activeHeroLayerOverrides(current)[layer.id],[key]:value}}}));return <div key="hero-wording-fields" className="dd-hero-text-modal-fields"><div className="dd-hero-text-modal-row"><strong>표지 문구 {index+1} <small>/ {editableHeroTextLayers.length}</small></strong><label><input type="checkbox" checked={visible} onChange={event=>changeLayer("visible",event.target.checked)}/> 표시</label><span className="dd-hero-wording-linebreak-help">※ 줄바꿈 가능 · 미리보기를 보며 편집하세요.</span></div><WeddingAutoTextarea maxLength={200} value={value} onChange={event=>{const text=event.target.value;setInvitation(current=>binding?{...current,heroBoundTextOverrides:{...current.heroBoundTextOverrides,[current.heroPresetId]:{...current.heroBoundTextOverrides?.[current.heroPresetId],[layer.id]:text}}}:{...current,heroTextOverrides:{...current.heroTextOverrides,[layer.id]:text}})}}/>
<div style={{display:"flex",alignItems:"center",gap:12,fontSize:13}}>
  <span>글꼴</span>
  <button type="button" className="dd-body-font-open" style={{flex:1}} aria-haspopup="dialog" aria-expanded={heroWordingFontLayerId===layer.id} onClick={()=>setHeroWordingFontLayerId(layer.id)}>
    {HERO_FONTS.find(font=>font.id===selectedHeroWordingFontId(layer,overrides))?.name||"템플릿 기본 글꼴"} <span aria-hidden="true">⌄</span>
  </button>
</div>
{binding&&<div className="dd-hero-binding-status"><span className="dd-hero-binding-state">{readHeroDirectText(invitation,layer)===undefined?"자동 연동 중":"직접 편집 중"}</span>{readHeroDirectText(invitation,layer)!==undefined&&<button className="dd-hero-binding-restore" type="button" onClick={()=>resetHeroLayerText(layer.id)}><svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 1 9 9 9 9 0 0 1-6.4-2.6M3 12V5m0 7h7"/></svg>자동 연동 복원</button>}</div>}<p className="dd-hero-adjustment-help">디자인에 맞춰 최적화된 설정값이에요. 필요한 경우에만 체크하여 조정해 주세요.</p><div className="dd-hero-text-modal-sliders">{[["x","가로 위치"],["y","세로 위치"]].map(([axis,label])=><div className="dd-hero-adjustment-field" key={axis}><span className="dd-hero-text-modal-axis-heading"><label className="dd-hero-adjustment-toggle"><input type="checkbox" checked={Boolean(heroAdjustmentLocks[axis])} onChange={event=>setHeroAdjustmentLocks(current=>({...current,[axis]:event.target.checked}))}/><span>{label} · {Math.round(Number(overrides[axis]??layer[axis]??50))}%</span></label><button type="button" className="dd-hero-text-modal-center" onClick={()=>changeLayer(axis,layer[axis]??50)} aria-label={`${label} 기본값 복원`}>기본값</button></span><input type="range" aria-label={label} disabled={!heroAdjustmentLocks[axis]} min="0" max="100" step="1" value={overrides[axis]??layer[axis]??50} onChange={event=>changeLayer(axis,Number(event.target.value))}/></div>)}</div><div className="dd-hero-text-modal-font-size"><span className="dd-hero-text-modal-axis-heading"><label className="dd-hero-adjustment-toggle"><input type="checkbox" checked={Boolean(heroAdjustmentLocks.fontSize)} onChange={event=>setHeroAdjustmentLocks(current=>({...current,fontSize:event.target.checked}))}/><span>글자 크기 · {Math.round(Number(overrides.fontSize??layer.fontSize??32))}px</span></label><button type="button" className="dd-hero-text-modal-center" onClick={()=>changeLayer("fontSize",layer.fontSize??32)} aria-label="글자 크기 기본값 복원">기본값</button></span><input type="range" aria-label="글자 크기" disabled={!heroAdjustmentLocks.fontSize} min="8" max="100" step="1" value={overrides.fontSize??layer.fontSize??32} onChange={event=>changeLayer("fontSize",Number(event.target.value))}/></div>
<div className="dd-hero-text-modal-font-size">
  <span className="dd-hero-text-modal-axis-heading">
    <span>곡률 · {overrides.curvature ?? layer.curvature ?? 0}</span>
    <button type="button" className="dd-hero-text-modal-center" onClick={()=>changeLayer("curvature",layer.curvature ?? 0)} aria-label="곡률 기본값 복원">기본값</button>
  </span>
  <input type="range" aria-label="곡률" min={-100} max={100} step={1} value={overrides.curvature ?? layer.curvature ?? 0} onChange={event=>changeLayer("curvature",Number(event.target.value))}/>
</div>
<button type="button" className="dd-hero-user-text-reset" onClick={()=>setInvitation(current=>{return resetHeroLayerTextState(current,layer.id,true)})}>이 문구 기본값 복원</button></div>})())}</div><nav className="dd-hero-text-modal-nav"><button type="button" disabled={heroTextEditorIndex===0} onClick={()=>setHeroTextEditorIndex(i=>Math.max(0,i-1))}>이전 문구</button>{heroTextEditorIndex===editableHeroTextLayers.length-1?<button type="button" className="is-primary" onClick={()=>setHeroTextEditorOpen(false)}>편집 완료</button>:<button type="button" className="is-primary" onClick={()=>setHeroTextEditorIndex(i=>Math.min(editableHeroTextLayers.length-1,i+1))}>다음 문구</button>}</nav></div></section>{heroWordingFontLayer&&<HeroWordingFontPicker layer={heroWordingFontLayer} overrides={activeHeroLayerOverrides(invitation)[heroWordingFontLayer.id]||{}} onClose={()=>setHeroWordingFontLayerId(null)} onSelect={fontId=>{setInvitation(current=>current.heroPresetId===invitation.heroPresetId?applyHeroWordingFont(current,heroWordingFontLayer,fontId):current);setHeroWordingFontLayerId(null)}}/>}</div>}</div></details>}

        {invitation.eventKind === "wedding" && <details className="dd-custom-accordion"><summary><span><strong>💑 신랑·신부 소개</strong><small>두 사람의 사진과 소개글을 등록해요.</small></span><span className="dd-accordion-chevron" aria-hidden="true">⌄</span></summary><div className="dd-accordion-body"><div className="form-section dd-parents-intro-editor"><h2>신랑·신부 소개 <small>선택</small></h2><label className="dd-transport-guide-toggle"><input type="checkbox" checked={invitation.coupleIntro?.enabled === true} onChange={event => updateCoupleIntro({ enabled: event.target.checked })}/> 소개 사용</label>{invitation.coupleIntro?.enabled === true && <><Field label="섹션 제목"><input maxLength={80} value={invitation.coupleIntro?.title ?? "신랑·신부를 소개합니다"} onChange={event => updateCoupleIntro({ title: event.target.value })}/></Field><Field label="부제목 (선택)"><input maxLength={100} value={invitation.coupleIntro?.subtitle || ""} onChange={event => updateCoupleIntro({ subtitle: event.target.value })}/></Field><div className="dd-parents-intro-editor-grid">{[["신랑","groom"],["신부","bride"]].map(([label,role]) => { const person = invitation.coupleIntro?.[role] || {}; return <article key={role}><strong>{label}{invitation[role] ? ` · ${invitation[role]}` : ""}</strong><Field label="사진 (선택)"><div className="dd-couple-photo-file-picker"><PhotoFilePicker registered={Boolean(person.photoUrl)} uploading={photoUploadTarget === `wedding:${role}`} error={photoUploadError?.target === `wedding:${role}` ? photoUploadError.message : undefined} aria-label={`${label} 사진`} accept="image/jpeg,image/png,image/webp" disabled={uploadingPhoto || Boolean(submitting) || galleryBusy} onChange={event => uploadWeddingSectionPhoto(event, role)}/></div></Field>{person.photoUrl && <div className="dd-couple-photo-editor"><div className="dd-couple-photo-editor-frame"><img src={person.photoUrl} alt={`${label} 사진 초점 미리보기`} style={{ objectPosition: `${person.photoFocusX ?? 50}% ${person.photoFocusY ?? 50}%`, transform: `scale(${(person.photoZoom ?? 100) / 100})`, transformOrigin: `${person.photoFocusX ?? 50}% ${person.photoFocusY ?? 50}%` }}/></div><p>사진 확대·축소 및 초점 조정 (저장 시 반영)</p><label>확대·축소 {person.photoZoom ?? 100}% <input type="range" min="100" max="200" step="1" value={person.photoZoom ?? 100} onChange={event => updateCouplePerson(role,{photoZoom:Number(event.target.value)})}/></label><label>좌우 <input type="range" min="0" max="100" step="1" value={person.photoFocusX ?? 50} onChange={event => updateCouplePerson(role,{photoFocusX:Number(event.target.value)})}/></label><label>상하 <input type="range" min="0" max="100" step="1" value={person.photoFocusY ?? 50} onChange={event => updateCouplePerson(role,{photoFocusY:Number(event.target.value)})}/></label><div className="dd-couple-photo-editor-actions"><button type="button" onClick={() => updateCouplePerson(role,{photoFocusX:50,photoFocusY:50,photoZoom:100})}>초점 초기화</button><button type="button" onClick={() => updateCouplePerson(role,{photoUrl:"",photoFocusX:50,photoFocusY:50,photoZoom:100})}>사진 빼기</button></div></div>}<Field label="소개글"><WeddingAutoTextarea maxLength={160} placeholder="사진 없이 소개글만 작성해도 표시돼요." value={person.intro || ""} onChange={event => updateCouplePerson(role, { intro: event.target.value })}/></Field><Field label="해시태그 (쉼표로 구분, 최대 8개)"><input value={(person.hashtags || []).join(", ")} placeholder="예: 여행, 커피, 산책" onChange={event => updateCouplePerson(role, { hashtags: event.target.value.split(",").slice(0,8).map(tag => tag.trim().slice(0,30)) })}/></Field></article>; })}</div><button type="button" className="dd-couple-preview-launch" onClick={() => setCouplePreviewOpen(true)}>👀 신랑·신부 소개 미리보기</button></>}</div></div></details>}
        {invitation.eventKind === "wedding" && <details className="dd-custom-accordion"><summary><span><strong>💕 우리의 이야기</strong><small>두 사람의 추억을 타임라인으로 기록해요.</small></span><span className="dd-accordion-chevron" aria-hidden="true">⌄</span></summary><div className="dd-accordion-body"><div className="form-section dd-growth-timeline-editor"><h2>러브스토리 <small>선택</small></h2><label className="dd-transport-guide-toggle"><input type="checkbox" checked={invitation.loveStory?.enabled === true} onChange={event => updateLoveStory({ enabled: event.target.checked })}/> 러브스토리 사용</label>{invitation.loveStory?.enabled === true && <><Field label="이정표 이동효과"><select value={["none", "bee", "heart", "star"].includes(invitation.loveStory?.movingClipart) ? invitation.loveStory.movingClipart : (invitation.loveStory?.beeEnabled === true ? "bee" : "none")} onChange={event => updateLoveStory({ movingClipart: event.target.value, beeEnabled: event.target.value === "bee" })}><option value="none">사용 안 함</option><option value="bee">🐝 꿀벌</option><option value="heart">❤️ 두근두근 하트</option><option value="star">⭐ 반짝이는 별</option></select></Field><Field label="섹션 제목"><input maxLength={80} value={invitation.loveStory?.title ?? "우리의 이야기"} onChange={event => updateLoveStory({ title: event.target.value })}/></Field><p>날짜·제목·설명·사진을 최대 10개까지 등록할 수 있어요. 화살표로 순서를 변경하세요.</p><div className="dd-growth-timeline-editor-list">{(invitation.loveStory?.items || []).map((item,index,items) => <article key={item.id} className="dd-growth-timeline-editor-item"><strong>이야기 {index+1}</strong><div style={{display:"flex",gap:8,justifyContent:"flex-end"}}><button type="button" disabled={index===0} onClick={() => moveLoveStoryItem(item.id,-1)} aria-label={`이야기 ${index+1} 위로 이동`}>↑ 위로</button><button type="button" disabled={index===items.length-1} onClick={() => moveLoveStoryItem(item.id,1)} aria-label={`이야기 ${index+1} 아래로 이동`}>↓ 아래로</button></div><Field label="사진 (선택)"><div className="dd-couple-photo-file-picker"><PhotoFilePicker registered={Boolean(item.photoUrl)} uploading={photoUploadTarget === `wedding:${item.id}`} error={photoUploadError?.target === `wedding:${item.id}` ? photoUploadError.message : undefined} aria-label={`이야기 ${index + 1} 사진`} accept="image/jpeg,image/png,image/webp" disabled={uploadingPhoto || Boolean(submitting) || galleryBusy} onChange={event => uploadWeddingSectionPhoto(event,item.id)}/></div></Field>{item.photoUrl && <div className="dd-growth-timeline-editor-photo"><img src={item.photoUrl} alt=""/><button type="button" onClick={() => updateLoveStoryItem(item.id,{photoUrl:""})}>사진 빼기</button></div>}<Field label="날짜 또는 기념일"><input maxLength={40} placeholder="예: 2024. 05. 12" value={item.date || ""} onChange={event => updateLoveStoryItem(item.id,{date:event.target.value})}/></Field><Field label="이야기 제목"><input maxLength={50} placeholder="예: 우리의 첫 만남" value={item.title || ""} onChange={event => updateLoveStoryItem(item.id,{title:event.target.value})}/></Field><Field label="설명"><WeddingAutoTextarea maxLength={200} value={item.description || ""} onChange={event => updateLoveStoryItem(item.id,{description:event.target.value})}/></Field><button type="button" className="dd-growth-timeline-remove" onClick={() => removeLoveStoryItem(item.id)}>이 이야기 삭제</button></article>)}</div>{(invitation.loveStory?.items?.length || 0) < 10 && <button type="button" className="save-button dd-growth-timeline-add" onClick={addLoveStoryItem}>+ 이야기 추가</button>}<button type="button" className="dd-couple-preview-launch" onClick={() => setLoveStoryPreviewOpen(true)}>👀 우리의 이야기 미리보기</button></>}</div></div></details>}
        {invitation.eventKind === "first_birthday" && parentsIntroMatrix.state !== "none" && <details className="dd-custom-accordion"><summary><span><strong>👨‍👩‍👧 {parentsIntroMatrix.label}</strong><small>아빠·엄마의 사진과 소개를 등록해요.</small></span><span className="dd-accordion-chevron" aria-hidden="true">⌄</span></summary><div className="dd-accordion-body"><div className="form-section dd-parents-intro-editor"><h2>{parentsIntroMatrix.label} <small>{parentsIntroMatrix.state === "required" ? "필수" : "선택"}</small></h2><label className="dd-transport-guide-toggle"><input type="checkbox" checked={parentsIntroMatrix.state === "required" || invitation.parentsIntroEnabled===true} disabled={parentsIntroMatrix.state === "required"} onChange={event=>update("parentsIntroEnabled",event.target.checked)}/> {parentsIntroMatrix.label} 사용</label>{(parentsIntroMatrix.state === "required" || invitation.parentsIntroEnabled===true)&&<><div className="dd-parents-intro-editor-grid">{[["아빠","parent1Name","parent1PhotoUrl","parent1Intro"],["엄마","parent2Name","parent2PhotoUrl","parent2Intro"]].map(([role,nameKey,photoKey,introKey])=><article key={photoKey}><strong>{role}{invitation[nameKey]?` · ${invitation[nameKey]}`:""}</strong><Field label="사진"><div className="dd-couple-photo-file-picker"><PhotoFilePicker registered={Boolean(invitation[photoKey])} uploading={photoUploadTarget === photoKey} error={photoUploadError?.target === photoKey ? photoUploadError.message : undefined} aria-label={`${role} 사진`} accept="image/jpeg,image/png,image/webp" disabled={uploadingPhoto||Boolean(submitting)||galleryBusy} onChange={event=>uploadParentIntroPhoto(event,photoKey)}/></div></Field>{invitation[photoKey]&&<div className="dd-couple-photo-editor"><div className="dd-couple-photo-editor-frame dd-parent-editor-square"><img src={invitation[photoKey]} alt={`${role} 사진 초점 미리보기`} style={{objectPosition:`${parentPhotoSettings(invitation,photoKey.startsWith("parent2")?2:1).x}% ${parentPhotoSettings(invitation,photoKey.startsWith("parent2")?2:1).y}%`,transform:`scale(${parentPhotoSettings(invitation,photoKey.startsWith("parent2")?2:1).zoom/100})`,transformOrigin:`${parentPhotoSettings(invitation,photoKey.startsWith("parent2")?2:1).x}% ${parentPhotoSettings(invitation,photoKey.startsWith("parent2")?2:1).y}%`}}/></div><p>사진 확대·축소 및 초점 조정</p>{[["PhotoZoom","확대·축소",100,200],["PhotoFocusX","좌우",0,100],["PhotoFocusY","상하",0,100]].map(([suffix,label,min,max])=>{const prefix=photoKey.startsWith("parent2")?"parent2":"parent1";const settings=parentPhotoSettings(invitation,prefix==="parent2"?2:1);const value=suffix==="PhotoZoom"?settings.zoom:suffix==="PhotoFocusX"?settings.x:settings.y;return <label key={suffix}>{label} {value}{suffix==="PhotoZoom"?"%":""}<input type="range" min={min} max={max} step="1" value={value} onChange={event=>update(`${prefix}${suffix}`,Number(event.target.value))}/></label>})}<div className="dd-couple-photo-editor-actions"><button type="button" onClick={()=>{const prefix=photoKey.startsWith("parent2")?"parent2":"parent1";updateParentPhoto({[`${prefix}PhotoFocusX`]:50,[`${prefix}PhotoFocusY`]:50,[`${prefix}PhotoZoom`]:100});}}>초점 초기화</button><button type="button" onClick={()=>{const prefix=photoKey.startsWith("parent2")?"parent2":"parent1";updateParentPhoto({[photoKey]:"",[`${prefix}PhotoFocusX`]:50,[`${prefix}PhotoFocusY`]:50,[`${prefix}PhotoZoom`]:100});}}>사진 빼기</button></div></div>}<Field label="소개글"><textarea rows={3} maxLength={160} placeholder="짧은 소개글을 입력해 주세요." value={invitation[introKey]||""} onChange={event=>update(introKey,event.target.value)}/></Field></article>)}</div><button type="button" className="dd-couple-preview-launch" onClick={()=>setParentsPreviewOpen(true)}>👀 부모 소개 미리보기</button></>}</div></div></details>}
        {invitation.eventKind === "first_birthday" && timelineMatrix.state !== "none" && <details className="dd-custom-accordion"><summary><span><strong>🌱 {timelineMatrix.label}</strong><small>첫돌까지의 소중한 순간을 기록해요.</small></span><span className="dd-accordion-chevron" aria-hidden="true">⌄</span></summary><div className="dd-accordion-body"><div className="form-section dd-growth-timeline-editor"><h2>{timelineMatrix.label} <small>{timelineMatrix.state === "required" ? "필수" : "선택"}</small></h2><label className="dd-transport-guide-toggle"><input type="checkbox" checked={timelineMatrix.state === "required" || invitation.timelineEnabled === true} disabled={timelineMatrix.state === "required"} onChange={event => update("timelineEnabled", event.target.checked)} /> {timelineMatrix.label} 사용</label>{(timelineMatrix.state === "required" || invitation.timelineEnabled === true) && <><Field label="이정표 이동효과"><TimelineClipartSelect value={invitation.timelineMovingClipart} onChange={value => update("timelineMovingClipart", value)} /></Field><p>사진·날짜·한 줄 문구를 최대 6개까지 등록할 수 있어요.</p><div className="dd-growth-timeline-editor-list">{(Array.isArray(invitation.timelineItems) ? invitation.timelineItems : []).map((item,index)=><article key={item.id} className="dd-growth-timeline-editor-item"><strong>성장 기록 {index+1}</strong><Field label="사진"><div className="dd-couple-photo-file-picker"><PhotoFilePicker registered={Boolean(item.photoUrl)} uploading={photoUploadTarget === `timeline:${item.id}`} error={photoUploadError?.target === `timeline:${item.id}` ? photoUploadError.message : undefined} aria-label={`성장 기록 ${index + 1} 사진`} accept="image/jpeg,image/png,image/webp" disabled={uploadingPhoto || Boolean(submitting) || galleryBusy} onChange={event=>uploadTimelinePhoto(event,item.id)} /></div></Field>{item.photoUrl && <div className="dd-growth-timeline-editor-photo"><img src={item.photoUrl} alt="" /><button type="button" onClick={()=>updateTimelineItem(item.id,{photoUrl:""})}>사진 빼기</button></div>}<Field label="날짜"><input type="date" value={item.date || ""} onChange={event=>updateTimelineItem(item.id,{date:event.target.value})} /></Field><Field label="한 줄 문구"><input maxLength={80} placeholder="예: 처음 두 발로 선 날" value={item.text || ""} onChange={event=>updateTimelineItem(item.id,{text:event.target.value})} /></Field><button type="button" className="dd-growth-timeline-remove" onClick={()=>removeTimelineItem(item.id)}>이 기록 삭제</button></article>)}</div>{(!Array.isArray(invitation.timelineItems) || invitation.timelineItems.length < 6) && <button type="button" className="save-button dd-growth-timeline-add" onClick={addTimelineItem}>+ 성장 기록 추가</button>}</>}</div></div></details>}
        {galleryMatrix.state !== "none" && <details className="dd-custom-accordion"><summary><span><strong>🖼️ {galleryMatrix.label}</strong><small>갤러리에 사진을 추가하고 관리해요.</small></span><span className="dd-accordion-chevron" aria-hidden="true">⌄</span></summary><div className="dd-accordion-body">
        <GalleryEditor slug={eventSlug} disabled={Boolean(submitting) || uploadingPhoto} onSaveInvitation={saveDraft} onBusyChange={setGalleryBusy} onPhotosChange={setGalleryPhotos} />
        </div></details>}
        </div>
        <p className="dd-editor-group-label">선택 기능 <small>필요한 기능만 켜서 사용하세요.</small></p><div className="dd-share-settings" >
          <details className="dd-share-card dd-expand-switch-card" open={(invitation.bgmMode ?? "none") !== "none"}><summary className="dd-share-card-heading" onClick={event => { event.preventDefault(); update("bgmMode", (invitation.bgmMode ?? "none") !== "none" ? "none" : "user"); }}><div><h2>🎵 배경음악</h2><p>공용 BGM에서 초대장 음악을 선택해요.</p></div><span className="dd-expand-switch-track" aria-hidden="true" /></summary><div className="form-section"><p className="dd-share-help">🎼 공용 BGM 선택</p>{(invitation.bgmMode ?? "none") !== "none" && <div>{visibleBgmTracks.length ? visibleBgmTracks.map(track => <div key={track.id} style={{display:"flex",alignItems:"center",gap:10,padding:"10px 0"}}><input type="radio" id={`bgm-track-${track.id}`} name="bgmTrack" checked={invitation.userBgmTrackId === track.id} onChange={() => { update("bgmMode", "user"); update("userBgmTrackId", track.id); }} /><label htmlFor={`bgm-track-${track.id}`} style={{flex:1,minWidth:0,cursor:"pointer",fontSize:12,fontWeight:500,lineHeight:1.4,overflowWrap:"break-word"}}>{track.title}</label><audio controls controlsList="nodownload noplaybackrate" preload="none" src={track.url} style={{width:120,height:32}} /><button type="button" aria-label={`${track.title} 원곡 정보`} title="원곡 정보" onClick={() => setBgmInfoTrack(track)} style={{border:0,background:"transparent",padding:"8px",cursor:"pointer",fontSize:20,lineHeight:1}}>⋮</button></div>) : <p className="dd-share-help">이 초대장 유형에 등록된 공용 BGM이 아직 없습니다.</p>}{bgmInfoTrack && <div role="dialog" aria-modal="true" aria-label="원곡 정보" style={{position:"fixed",inset:0,zIndex:1000,background:"rgba(0,0,0,.45)",display:"flex",alignItems:"center",justifyContent:"center",padding:20}} onClick={() => setBgmInfoTrack(null)}><div style={{background:"#fff",color:"#332820",borderRadius:16,padding:20,width:"min(100%,420px)",boxShadow:"0 12px 40px rgba(0,0,0,.18)"}} onClick={event => event.stopPropagation()}><h3 style={{margin:"0 0 12px"}}>♫ 원곡 정보</h3><p style={{fontSize:12,color:"#766b65"}}>선택한 음악의 상세 정보</p><dl style={{display:"grid",gridTemplateColumns:"100px 1fr",gap:"12px 8px",fontSize:14,overflowWrap:"anywhere"}}><dt>표시 제목</dt><dd style={{margin:0}}>{bgmInfoTrack.title}</dd><dt>작곡가 / 곡명</dt><dd style={{margin:0}}>{bgmInfoTrack.composer || "정보 없음"}</dd><dt>라이선스</dt><dd style={{margin:0}}>{bgmInfoTrack.licenseName || "정보 없음"}</dd></dl><button type="button" onClick={() => setBgmInfoTrack(null)} style={{width:"100%",padding:10,marginTop:12,border:"1px solid #ddd",borderRadius:20,background:"#fff",cursor:"pointer"}}>닫기</button></div></div>}</div>}<p className="dd-share-help">{(invitation.bgmMode ?? "none") === "background" ? "관리자가 템플릿에 지정한 기본 음악을 사용합니다." : invitation.bgmMode === "user" ? "저작권 확인이 완료된 공용 BGM 중 한 곡을 선택합니다." : invitation.bgmMode === "upload" ? "직접 업로드한 MP3 한 곡을 사용합니다." : "배경음악을 사용하지 않습니다."}</p></div></details>
          <details className="dd-share-card dd-expand-switch-card" open={(invitation.screenEffectMode || (invitation.petalEffectEnabled === true ? "legacy-blossom" : "none")) !== "none"}><summary className="dd-share-card-heading" onClick={event => { event.preventDefault(); update("screenEffectMode", (invitation.screenEffectMode || (invitation.petalEffectEnabled === true ? "legacy-blossom" : "none")) !== "none" ? "none" : "background"); }}><div><h2>✨ 화면 효과 설정</h2><p>초대장에 표시할 움직이는 장식을 선택해요.</p></div><span className="dd-expand-switch-track" aria-hidden="true" /></summary><div className="form-section"><Field label="🌸 효과 선택"><select value={invitation.screenEffectMode || (invitation.petalEffectEnabled === true ? "legacy-blossom" : "none")} onChange={event => update("screenEffectMode", event.target.value)}><option value="none">사용 안 함</option><option value="background">배경 템플릿 효과</option><option value="user">사용자 효과 선택</option>{!invitation.screenEffectMode && invitation.petalEffectEnabled === true && <option value="legacy-blossom">기존 벚꽃 효과 유지</option>}</select></Field>{invitation.screenEffectMode === "user" && <Field label="장식 종류"><select value={USER_SCREEN_EFFECTS.some(([id]) => id === invitation.userScreenEffectOrnament) ? invitation.userScreenEffectOrnament : "green"} onChange={event => update("userScreenEffectOrnament", event.target.value)}>{USER_SCREEN_EFFECTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Field>}<p className="dd-share-help">{invitation.screenEffectMode === "background" ? "관리자가 배경 템플릿에 지정한 Screen Effect 설정을 그대로 사용합니다." : invitation.screenEffectMode === "user" ? "장식 종류만 선택하고 움직임·개수·크기·속도·투명도 등은 선택한 템플릿의 Screen Effect 설정을 그대로 사용합니다." : !invitation.screenEffectMode && invitation.petalEffectEnabled === true ? "기존에 저장한 벚꽃 효과를 유지합니다." : "화면 효과를 표시하지 않습니다."}</p><div className="dd-effect-inline-preview" aria-label="화면 효과 실시간 미리보기">
            <div className="dd-effect-inline-preview-heading">실시간 화면 효과 미리보기 · 실제 템플릿 기준</div>
            {previewReady && <InvitationMessagePreview inline desktopFixedWidth invitation={previewInvitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig} templateId={invitation.templateId} templateConfig={composedTemplateRender.config} templateAssets={composedTemplateRender.assets} screenEffectConfig={{ effects: { screenEffect: (() => {
                const mode = invitation.screenEffectMode || (invitation.petalEffectEnabled === true ? "legacy-blossom" : "none");
                const templateEffect = composedTemplateRender.config?.effects?.screenEffect;
                const defaults = { motion: "fall", count: 12, minSize: 18, maxSize: 24, minDuration: 20, maxDuration: 25, sway: 40, rotate: true, opacity: 0.8 };
                return mode === "background" ? templateEffect : mode === "user" ? { ...defaults, ...(templateEffect || {}), ornament: USER_SCREEN_EFFECTS.some(([id]) => id === invitation.userScreenEffectOrnament) ? invitation.userScreenEffectOrnament : "green" } : mode === "legacy-blossom" ? { ornament: "blossom", motion: "flutter", count: 10, minSize: 14, maxSize: 28, minDuration: 10, maxDuration: 18, sway: 35, rotate: true, opacity: 0.75 } : null;
              })() } }} />}
          </div></div></details>
        </div>
        <div className="dd-share-settings" >
          <div className="dd-share-card dd-program-share-card">
            <div className="dd-share-card-heading">
              <div>
                <h2>📋 식순·일정 관리</h2><p>행사 순서와 시간을 입력해요.</p>
                {invitation.program?.enabled === true && <p style={{marginTop:6,fontSize:11,lineHeight:1.5,color:"#72849A",wordBreak:"keep-all"}}>
                  {defaultProgram
                    ?"기본 식순이 입력되어 있어요. 행사에 맞게 자유롭게 수정해 보세요."
                    :currentProgramSample?.error?"기본 식순을 확인하지 못했어요."
                    :currentProgramSample?"행사에 맞게 식순과 일정을 직접 추가해 주세요."
                    :"기본 식순을 확인 중이에요."}
                </p>}
              </div>
              <label className="dd-share-switch"><input type="checkbox" checked={invitation.program?.enabled === true} disabled={programLoading} onChange={event=>toggleUserProgram(event.target.checked)} aria-label="식순·일정 사용"/><span className="dd-share-switch-track" aria-hidden="true"/></label>
            </div>
            {programLoading&&<p role="status" style={{fontSize:12,color:"#72849A"}}>기본 식순을 불러오는 중이에요.</p>}
            {programNotice&&<p role="alert" style={{fontSize:12,color:"#9b514d"}}>{programNotice}</p>}
            {invitation.program?.enabled === true && <>
              <fieldset disabled={programLoading} style={{border:0,padding:0,margin:0,minWidth:0}}><ProgramEditor key={programKind+":"+programTemplateKey} value={invitation.program} eventKind={invitation.eventKind} onChange={updateProgram} defaultProgram={defaultProgram} onRestore={restoreProgramDefaults}/></fieldset>
            </>}
          </div>
          {extendedInfoFields.some(([field]) => field.state !== "none") && <div className="dd-share-card dd-extended-info-card">
            <div className="dd-share-card-heading">
              <div><h2>📋 추가 정보 안내</h2><p>추가 안내 내용 및 관련 링크를 설정해요.</p>
                {extendedInfoRequired && <p>필수 항목이 있어 발행하려면 추가 정보 안내를 켜고 입력해야 해요.</p>}
              </div>
              <label className="dd-share-switch"><input type="checkbox" checked={extendedInfoEnabled}
                disabled={extendedInfoRequired && extendedInfoEnabled}
                onChange={event => update("extendedEventInfoEnabled", event.target.checked)} aria-label="추가 정보 안내 사용" /><span className="dd-share-switch-track" /></label>
            </div>
            {extendedInfoEnabled && <div className="form-section">
              {detailsMatrix.state !== "none" && <Field label={detailsMatrix.label === "행사 세부안내" ? "안내 내용" : detailsMatrix.label} fieldKey="details"><textarea className="dd-extended-info-input" rows={5} maxLength={2000} value={invitation.details || ""} onChange={event => update("details", event.target.value)} /></Field>}
              {externalLinkMatrix.state !== "none" && <Field label={externalLinkMatrix.label === "외부링크" ? "관련 링크" : externalLinkMatrix.label} fieldKey="externalLink"><input type="url" inputMode="url" placeholder="https://..." value={invitation.externalLink || ""} onChange={event => update("externalLink", event.target.value)} /></Field>}
              {brandImageMatrix.state !== "none" && <Field label={brandImageMatrix.label} fieldKey="brandImageUrl"><div className="dd-notice-image-editor">{invitation.brandImageUrl && <div className="dd-notice-image-preview"><img src={invitation.brandImageUrl} alt={brandImageMatrix.label} /></div>}<label className="dd-notice-file-button">{invitation.brandImageUrl ? "이미지 변경" : "이미지 선택"}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadBrandImage} disabled={uploadingPhoto || Boolean(submitting) || galleryBusy} /></label>{invitation.brandImageUrl && <button type="button" className="dd-notice-image-delete" onClick={() => update("brandImageUrl", "")}>이미지 삭제</button>}</div></Field>}
            </div>}
          </div>}
          {noticeMatrix.state !== "none" && <div className="dd-share-card"><div className="dd-share-card-heading"><div><h2>📢 {noticeMatrix.label}</h2><p>초대장 접속 시 중요한 안내를 보여줘요.</p></div><label className="dd-share-switch"><input type="checkbox" checked={noticeMatrix.state === "required" || invitation.notice?.enabled === true} disabled={noticeMatrix.state === "required"} onChange={event => updateNotice("enabled", event.target.checked)} aria-label={noticeMatrix.label + " 사용"} /><span className="dd-share-switch-track" aria-hidden="true" /></label></div>
            {(noticeMatrix.state === "required" || invitation.notice?.enabled === true) && <>
              <div className="form-section"><Field label="📝 공지 제목"><input data-notice-field="title" maxLength={80} placeholder="하객 안내사항" value={invitation.notice?.title || ""} onChange={event => updateNotice("title", event.target.value)} /></Field><Field label="공지 내용"><textarea data-notice-field="body" rows={5} maxLength={3000} placeholder="셔틀버스 및 주차 안내 등을 입력하세요." value={invitation.notice?.body || ""} onChange={event => updateNotice("body", event.target.value)} /></Field><Field label="이미지 1장 (선택)"><div className="dd-notice-image-editor">{invitation.notice?.imagePath ? <p className="dd-notice-image-state">현재 이미지가 첨부되어 있습니다.</p> : <p className="dd-notice-image-state">첨부된 이미지가 없습니다.</p>}{noticePreviewUrl && <div className="dd-notice-image-preview"><img src={noticePreviewUrl} alt="새 공지 이미지 미리보기" /><small>새로 선택한 이미지 미리보기</small></div>}<label className="dd-notice-file-button dd-notice-file-button--compact"><span className="dd-notice-file-button-icon" aria-hidden="true">▧</span><span>{invitation.notice?.imagePath ? "이미지 변경" : "이미지 선택"}</span><input type="file" accept="image/jpeg,image/png,image/webp" disabled={!eventSlug || noticeUploadBusy} onChange={uploadNoticePhoto} /></label>{invitation.notice?.imagePath && <button type="button" className="dd-notice-image-delete" onClick={() => { updateNotice("imagePath", ""); setNoticePreviewUrl(""); setNoticeUploadMessage("첨부 이미지를 삭제했어요. 수정사항 반영을 눌러 주세요."); }}>첨부 이미지 삭제</button>}</div></Field>{!eventSlug && <p>이미지를 올리려면 초대장을 먼저 임시저장해 주세요.</p>}{noticeUploadMessage && <p role="status">{noticeUploadMessage}</p>}</div>
              <p className="dd-share-help">접속 시 자동 표시 · 오늘 하루 보지 않기 · 내용 수정 시 다시 표시. 제목과 내용을 입력해야 활성화됩니다.</p>
            </>}</div>}
          <p className="dd-share-help">참석 여부와 방명록 현황은 <strong style={{fontWeight:700,color:"#79533f"}}>마이페이지 → 하객관리</strong>에서 실시간으로 확인할 수 있어요.</p>
          {rsvpMatrix.state !== "none" && <div className="dd-share-card"><div className="dd-share-card-heading"><div><h2>🙋 {rsvpMatrix.label}</h2><p>하객이 로그인 없이 참석 여부를 전달할 수 있어요.</p></div><label className="dd-share-switch"><input type="checkbox" checked={rsvpMatrix.state === "required" || invitation.rsvpEnabled === true} disabled={rsvpMatrix.state === "required"} onChange={(event) => update("rsvpEnabled", event.target.checked)} aria-label={rsvpMatrix.label + " 사용"} /><span className="dd-share-switch-track" aria-hidden="true" /></label></div><p className="dd-share-state">{rsvpMatrix.state === "required" || invitation.rsvpEnabled === true ? "사용 중 · 초대장에 참석 여부 확인 버튼이 표시돼요." : "사용 안 함 · 초대장에 참석 여부 확인 버튼이 표시되지 않아요."}</p><div style={{display:"grid",gap:10,marginTop:14,fontSize:13}}><label><input type="checkbox" checked={invitation.rsvpOptions?.mealEnabled === true} onChange={(event) => update("rsvpOptions", { ...invitation.rsvpOptions, mealEnabled: event.target.checked })} /> 식사 여부 항목 사용</label><label><input type="checkbox" checked={invitation.rsvpOptions?.shuttleBusEnabled === true} onChange={(event) => update("rsvpOptions", { ...invitation.rsvpOptions, shuttleBusEnabled: event.target.checked })} /> 전세버스 탑승 여부 항목 사용</label></div></div>}
          {guestbookMatrix.state !== "none" && <div className="dd-share-card"><div className="dd-share-card-heading"><div><h2>💬 {guestbookMatrix.label}</h2><p>하객이 축하 메시지를 남길 수 있어요.</p></div><label className="dd-share-switch"><input type="checkbox" checked={guestbookMatrix.state === "required" || invitation.guestbookEnabled !== false} disabled={guestbookMatrix.state === "required"} onChange={(event) => update("guestbookEnabled", event.target.checked)} aria-label={guestbookMatrix.label + " 사용"} /><span className="dd-share-switch-track" aria-hidden="true" /></label></div><p className="dd-share-state">{guestbookMatrix.state === "required" || invitation.guestbookEnabled !== false ? "사용 중 · 초대장에 방명록 버튼이 표시돼요." : "사용 안 함 · 기존 방명록 글은 삭제되지 않아요."}</p></div>}
          <p className="dd-share-help">설정을 변경한 뒤 임시저장 또는 수정사항 반영을 눌러 주세요. 기존 방명록 데이터는 설정을 꺼도 유지됩니다.</p>
        </div>
        <CreditBalance variant="editor" onPurchase={purchaseFromEditor} /><p className="dd-editor-group-label">최종 확인 · 발행 <small>미리보기 후 발행하세요.</small></p><div className="dd-editor-final">
          <div className="dd-final-card"><span className="dd-final-eyebrow">FINAL CHECK</span><h2>🔍 초대장 최종 확인</h2><p>발행하기 전 행사 정보와 디자인을 확인해 주세요.</p><dl className="dd-final-summary"><div><dt>행사 종류</dt><dd>{eventConfig.label}</dd></div><div><dt>본문 테마</dt><dd>{templateOptions.find((template) => template.id === invitation.templateId)?.name || "선택한 템플릿"}</dd></div><div><dt>진행 상태</dt><dd>{eventStatus === "published" ? "발행 완료" : eventStatus === "paid" ? "발행 대기" : "임시저장 · 발행 전"}</dd></div></dl><button type="button" className="dd-final-preview" onClick={() => { setFlowNotice(""); setFullNoticeDismissed(false); setPreviewOpen(true); }}>◉ 전체 미리보기</button></div>
          <div className="dd-final-card"><span className="dd-final-eyebrow">PAYMENT & PUBLISH</span><h2>{eventStatus === "published" ? "🎊 초대장 발행 완료" : eventStatus === "paid" ? "발행을 준비해 주세요" : "🎉 결제 및 발행"}</h2><div className="dd-final-flow"><span className={eventStatus === "paid" || eventStatus === "published" ? "done" : "current"}>01 · 이용권</span><span className={eventStatus === "published" ? "done" : eventStatus === "paid" ? "current" : ""}>02 · 발행</span><span className={eventStatus === "published" ? "done" : ""}>03 · 링크 공유</span></div><p>{eventStatus === "published" ? "발행된 초대장을 확인하고 링크를 공유해 주세요." : eventStatus === "paid" ? "아직 초대장은 공개되지 않았습니다. 최종 확인 후 직접 발행해 주세요." : "초대장 최초 발행에는 이용권 1개가 필요합니다. 이용권이 없다면 구매 기능 준비 중 안내를 확인해 주세요."}</p>{eventStatus === "published" && eventSlug ? <a className="dd-final-primary" href={`/invite/${eventSlug}?from=owner`}>발행된 초대장 보기 →</a> : <button type="button" className="dd-final-primary" disabled={Boolean(submitting) || uploadingPhoto || galleryBusy} onClick={requestPublish}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></svg><span>{"초대장 발행하기 →"}</span></button>}</div>
          
        </div>
        {saveNotice && <p role="status" className={`dd-editor-save-notice ${["발행된 초대장을 불러왔어요.", "임시저장을 불러왔어요.", "결제완료 초대장을 불러왔어요.", "이 기기 임시 저장 완료", "결제완료 상태로 저장했어요.", "발행된 초대장을 저장했어요."].includes(saveNotice) ? "is-success" : /실패|못했|못했어요|찾지 못|오류/.test(saveNotice) ? "is-error" : ""}`}>{["발행된 초대장을 불러왔어요.", "임시저장을 불러왔어요.", "결제완료 초대장을 불러왔어요.", "이 기기 임시 저장 완료", "결제완료 상태로 저장했어요.", "발행된 초대장을 저장했어요."].includes(saveNotice) && <span aria-hidden="true">✓ </span>}{saveNotice}</p>}{loginRequired && <button type="button" className="save-button" onClick={continueAfterLogin}>로그인하고 계속하기</button>}
        <button type="button" className="dd-editor-bottom-save" onClick={() => saveDraft({ showSuccessToast: true })} disabled={!eventReady || Boolean(submitting) || uploadingPhoto || galleryBusy}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2Z"/><path d="M7 3v6h10V3M7 21v-8h10v8"/></svg>{eventStatus === "published" ? "수정사항 반영" : "저장하기"}</button>
      </section>
      <aside className="preview-panel" ref={livePreviewPanelRef}><div className="preview-label"><span>LIVE PREVIEW</span><i /> <b>실제 화면 기준 · 입력 즉시 반영</b></div><div className="preview-phone"><div className="preview-notch" /><div ref={livePreviewRef} className={`preview-content full-invitation-renderer dd-bgm-public-style${noticeMatrix.state !== "none" && (noticeMatrix.state === "required" || invitation.notice?.enabled) && invitation.notice?.title && invitation.notice?.body && !liveNoticeDismissed ? " dd-editor-intro-waits-for-notice" : ""}`}><TemplatePreviewCanvas matchPublicViewport desktopFixedWidth stageClassName="dd-editor-live-preview-stage" canvasClassName="dd-editor-live-preview-canvas">{previewReady ? <>{noticeMatrix.state !== "none" && <InvitationNotice notice={noticeMatrix.state === "required" ? { ...invitation.notice, enabled: true } : invitation.notice} slug="editor-live-preview" imageUrl={noticePreviewUrl || null} preview onClose={() => setLiveNoticeDismissed(true)} />}<InvitationRenderer invitation={previewInvitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig} templateId={invitation.templateId} templateConfig={composedTemplateRender.config} templateAssets={composedTemplateRender.assets} userBgmUrl={invitation.bgmMode === "upload" ? (invitation.userBgmUploadUrl || null) : (selectedBgmTrack?.url || null)} placeActions={previewPlaceActions()}><><ParentsIntro invitation={invitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig} /><GrowthTimeline invitation={invitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig} /><ExtendedEventInfo invitation={invitation} eventTypeConfig={eventTypeConfig} />{galleryMatrix.state !== "none" && <Gallery photos={galleryPhotos} idPrefix="live-preview-gallery" title={galleryMatrix.label} />}{transportMatrix.state !== "none" && <TransportGuide invitation={invitation} title={transportMatrix.label} required={transportMatrix.state === "required"} />}<AccountCopy invitation={invitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig} /><OptionalInvitationSections invitation={invitation} eventTypeConfig={eventTypeConfig} previewMode="desktop-live" /><ShareActions className="public-share-copy" path={eventSlug ? `/invite/${eventSlug}` : "#preview"} title={getInvitationTitle(invitation, invitation.eventKind)} previewOnly={eventStatus !== "published" || !eventSlug} /><DearDayBrandFooter /></></InvitationRenderer></> : previewLoading}</TemplatePreviewCanvas></div></div></aside>
    </div>
    {!previewOpen && <button type="button" className="dd-preview-float" onClick={() => { setFlowNotice(""); setFullNoticeDismissed(false); setPreviewOpen(true); }}>미리보기</button>}
    {previewOpen && <div className="full-preview-overlay" role="dialog" aria-modal="true" aria-label={eventStatus === "draft" ? "초대장 전체 미리보기" : "초대장 최종 미리보기"} onKeyDown={(event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Native dialogs handle Escape through their own cancel event.
      if (event.target.closest?.("dialog[open]")) return;
      closePreview();
    }}>
      <button type="button" className="dd-preview-close-float" onClick={closePreview} autoFocus>닫기</button>
      {flowNotice && <p className="full-preview-notice" role="alert">{flowNotice}</p>}
      <div className="full-preview-scroll"><TemplatePreviewCanvas matchPublicViewport desktopFixedWidth stageClassName="dd-editor-full-preview-stage" canvasClassName="dd-editor-full-preview-canvas"><div className={`full-preview-document full-invitation-renderer dd-bgm-public-style${noticeMatrix.state !== "none" && (noticeMatrix.state === "required" || invitation.notice?.enabled) && invitation.notice?.title && invitation.notice?.body && !fullNoticeDismissed ? " dd-editor-intro-waits-for-notice" : ""}`}>{previewReady ? <>{noticeMatrix.state !== "none" && <InvitationNotice notice={noticeMatrix.state === "required" ? { ...invitation.notice, enabled: true } : invitation.notice} slug="editor-full-preview" imageUrl={noticePreviewUrl || null} preview pagePortal onClose={() => setFullNoticeDismissed(true)} />}<InvitationRenderer invitation={previewInvitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig} templateId={invitation.templateId} templateConfig={composedTemplateRender.config} templateAssets={composedTemplateRender.assets} userBgmUrl={invitation.bgmMode === "upload" ? (invitation.userBgmUploadUrl || null) : (selectedBgmTrack?.url || null)} placeActions={previewPlaceActions()}><><ParentsIntro invitation={invitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig} /><GrowthTimeline invitation={invitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig} /><ExtendedEventInfo invitation={invitation} eventTypeConfig={eventTypeConfig} />{galleryMatrix.state !== "none" && <Gallery photos={galleryPhotos} idPrefix="full-preview-gallery" title={galleryMatrix.label} />}{transportMatrix.state !== "none" && <TransportGuide invitation={invitation} title={transportMatrix.label} required={transportMatrix.state === "required"} />}<AccountCopy invitation={invitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig} /><OptionalInvitationSections invitation={invitation} eventTypeConfig={eventTypeConfig} previewMode="editor-full" /><ShareActions className="public-share-copy" path={eventSlug ? `/invite/${eventSlug}` : "#preview"} title={getInvitationTitle(invitation, invitation.eventKind)} previewOnly={eventStatus !== "published" || !eventSlug} /><DearDayBrandFooter /></></InvitationRenderer></> : previewLoading}</div></TemplatePreviewCanvas></div>
    </div>}
    {publishConfirmOpen && <div className="modal-backdrop dd-publish-dialog-backdrop" role="presentation"><div className="publish-confirm-card dd-publish-dialog" role="dialog" aria-modal="true" aria-labelledby="publish-confirm-title">
      {flowNotice.includes("이용권이 없어요") ? <>
        <div className="dd-publish-dialog-icon" aria-hidden="true"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M8 3v5M16 3v5M8 14h8"/></svg></div>
        <h2 id="publish-confirm-title">이용권이 부족해요</h2>
        <p>초대장을 발행하려면 이용권 1개가 필요합니다.</p>
        <div className="dd-publish-dialog-credit"><span>보유 이용권</span><strong className="dd-credit-empty">0개</strong></div>
        <button type="button" className="dd-publish-dialog-action dd-publish-dialog-primary" onClick={() => {setPublishConfirmOpen(false);setFlowNotice("");}}>확인</button>
        <button type="button" className="dd-publish-dialog-action dd-publish-dialog-secondary" onClick={purchaseFromEditor}>이용권 구매</button>
      </> : <>
        <div className="dd-publish-dialog-icon" aria-hidden="true"><svg width="29" height="29" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg></div>
        <h2 id="publish-confirm-title">초대장을 발행할까요?</h2>
        {hasSampleDecor&&<p>표지에 기본 샘플 장식이 표시됩니다. 필요하면 표지 편집에서 교체하거나 숨길 수 있어요.</p>}
        <p>발행하면 초대장 링크가 활성화되어 소중한 분들에게 공유할 수 있어요.</p>
        <div className="dd-publish-dialog-credit"><span>사용 이용권</span><strong>1개</strong></div>
        {flowNotice && <p className="dd-publish-dialog-error" role="alert">{flowNotice}</p>}
        <div className="dd-publish-dialog-actions"><button type="button" className="dd-publish-dialog-action dd-publish-dialog-secondary" onClick={() => {setPublishConfirmOpen(false);setFlowNotice("");}}>취소</button><button type="button" className="dd-publish-dialog-action dd-publish-dialog-primary" disabled={Boolean(submitting)} onClick={publish}>발행하기</button></div>
      </>}
    </div></div>}
    {exitConfirmOpen && <div className="modal-backdrop dd-exit-confirm-backdrop" role="presentation"><div className="dd-exit-confirm-card" role="dialog" aria-modal="true" aria-labelledby="dd-exit-confirm-title"><h2 id="dd-exit-confirm-title">저장하지 않은 변경사항이 있어요</h2><p>지금 나가면 입력하거나 수정한 내용이 사라질 수 있어요.</p><div className="dd-exit-confirm-actions"><button type="button" disabled={exitSaving} onClick={saveAndExitEditor}>저장하고 나가기</button><button type="button" disabled={exitSaving} onClick={completeEditorExit}>저장하지 않고 나가기</button><button type="button" disabled={exitSaving} onClick={()=>{exitDestination.current=null;setExitConfirmOpen(false)}}>계속 편집하기</button></div></div></div>}
    {submitting && <div className="save-loading" role="status" aria-live="polite"><div className="dd-save-loading-card"><div className="dd-save-logo-scene" aria-hidden="true"><span className="dd-save-orbit" /><span className="dd-save-spark dd-save-spark-one">✦</span><span className="dd-save-spark dd-save-spark-two">✧</span><span className="dd-save-spark dd-save-spark-three">✦</span><span className="dd-save-spark dd-save-spark-four">✧</span><DearDayLogo /></div><strong>{submitting === "publish" ? "초대장을 발행하고 있어요" : submitting === "payment" ? "이용권을 확인하고 있어요" : "초대장을 저장하고 있어요"}</strong><span>잠시만 기다려 주세요.</span></div></div>}
    {saveToastVisible && <div className={`save-success-toast${saveToastIsValidation ? " save-validation-toast" : ""}`} role="status" aria-live="polite"><strong>{saveToastMessage}</strong>{saveToastMessage === "임시 저장이 완료되었습니다." && <span>발행하려면 미리보기 → 발행 준비하기를 진행해 주세요.</span>}</div>}
    {published && <div className="publish-overlay dd-publish-dialog-backdrop"><div className="publish-card dd-publish-dialog dd-publish-done" role="dialog" aria-modal="true" aria-labelledby="dd-publish-done-title"><div className="dd-publish-dialog-icon dd-publish-done-icon" aria-hidden="true">✓</div><p className="dd-publish-dialog-kicker">YOUR INVITATION IS READY</p><h2 id="dd-publish-done-title">초대장이 발행되었어요!</h2><p>이제 소중한 분들에게 초대장을 공유해 보세요.</p><a className="dd-publish-dialog-action dd-publish-dialog-primary" href={`/invite/${eventSlug}?from=owner`}>초대장 보기 및 공유 →</a><button type="button" className="dd-publish-dialog-action dd-publish-dialog-secondary" onClick={() => setPublished(false)}>완료했어요</button></div></div>}
    {parentsPreviewOpen && <div className="dd-couple-preview-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setParentsPreviewOpen(false);}}><div className="dd-couple-preview-dialog" role="dialog" aria-modal="true" aria-label="부모 소개 미리보기"><div className="dd-couple-preview-header"><strong>부모 소개 미리보기</strong><button type="button" aria-label="미리보기 닫기" onClick={()=>setParentsPreviewOpen(false)}>×</button></div><div className="dd-couple-preview-body"><ParentsIntro invitation={invitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig}/></div></div></div>}
    {couplePreviewOpen && <div className="dd-couple-preview-overlay" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setCouplePreviewOpen(false); }}><div className="dd-couple-preview-dialog" role="dialog" aria-modal="true" aria-label="신랑·신부 소개 미리보기"><div className="dd-couple-preview-header"><strong>신랑·신부 소개 미리보기</strong><button type="button" aria-label="미리보기 닫기" onClick={() => setCouplePreviewOpen(false)}>×</button></div><div className="dd-couple-preview-body dd-wedding-section-preview">{previewReady?<TemplatePreviewCanvas matchPublicViewport stageClassName="dd-wedding-section-preview-stage" canvasClassName="dd-wedding-section-preview-canvas"><InvitationRenderer previewSection="coupleIntro" invitation={previewInvitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig} templateId={invitation.templateId} templateConfig={composedTemplateRender.config} templateAssets={composedTemplateRender.assets}/></TemplatePreviewCanvas>:previewLoading}</div></div></div>}
    {loveStoryPreviewOpen && <div className="dd-couple-preview-overlay" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setLoveStoryPreviewOpen(false); }}><div className="dd-couple-preview-dialog" role="dialog" aria-modal="true" aria-label="우리의 이야기 미리보기"><div className="dd-couple-preview-header"><strong>우리의 이야기 미리보기</strong><button type="button" aria-label="미리보기 닫기" onClick={() => setLoveStoryPreviewOpen(false)}>×</button></div><div className="dd-couple-preview-body dd-wedding-section-preview">{previewReady?<TemplatePreviewCanvas matchPublicViewport stageClassName="dd-wedding-section-preview-stage" canvasClassName="dd-wedding-section-preview-canvas"><InvitationRenderer previewSection="loveStory" invitation={previewInvitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig} templateId={invitation.templateId} templateConfig={composedTemplateRender.config} templateAssets={composedTemplateRender.assets}/></TemplatePreviewCanvas>:previewLoading}</div></div></div>}
  </main></EditorPopupHistoryContext.Provider>;
}
