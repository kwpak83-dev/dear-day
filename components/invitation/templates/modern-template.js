import EventDateSummary from "../event-date-summary";
import { invitationEventDate } from "../../../lib/invitation-event-date.mjs";
import { invitationFontStylesheets } from "../../../lib/invitation-local-fonts";
import TemplateConfigEffects from "../template-config-effects";
import HeroFontGate from "../hero-font-gate";
import HeroPhotoImage from "../hero-photo-image";
import { getHeroFont } from "../../../lib/hero-fonts";
import { getTemplateConfigRenderProps, TemplateConfigDecorations, TemplateConfigHeroIntro, TemplateConfigHeroPanelCopy, TemplateConfigHeroLayers } from "../template-config-render";

function SectionHeading({ eyebrow, children }) {
  return <header className="modern-section-heading"><p>{eyebrow}</p><h3>{children}</h3><i aria-hidden="true" /></header>;
}

export default function ModernTemplate({ presentation, eventKind, templateConfig, templateAssets, placeActions, weddingContacts, bgmControl, screenEffect, afterMessage, children, sectionPreview }) {
  const { kindLabel, title, detail, note, eventDate, eventTime, heroSchedule, schedule, venue, address, addressDetail, message, coverPhotoUrl, groomRelation, brideRelation } = presentation;
  const wedding = eventKind === "wedding";
  const couple = wedding ? title.split(" & ").map(value => value.trim()).filter(Boolean) : [];
  const hasCouple = wedding && couple.length > 0;
  const hasInformation = Boolean(schedule || venue || address);
  const renderConfig = getTemplateConfigRenderProps(templateConfig, templateAssets);
  const showHero = (key) => templateConfig?.hero?.display?.[key] !== false && !((key === "title" || key === "schedule" || key === "venue") && templateConfig?.hero?.textLayers?.some((layer) => layer.source === key));
  const hideFirstBirthdayParentDetail = eventKind === "first_birthday" && templateConfig?.hero?.textLayers?.some((layer) => layer.source === "parent1" || layer.source === "parent2");
  const mastheadLabels = {
    wedding: "WEDDING INVITATION",
    first_birthday: "FIRST BIRTHDAY",
    birthday: "BIRTHDAY PARTY",
    baby_shower: "BABY SHOWER",
    bridal_shower: "BRIDAL SHOWER",
    anniversary: "ANNIVERSARY",
    housewarming: "HOUSEWARMING",
    graduation: "GRADUATION",
    corporate: "SPECIAL EVENT",
    party: "PARTY INVITATION",
    other: "INVITATION",
  };
  const defaultMastheadText = mastheadLabels[eventKind] || "INVITATION";
  const mastheadText = templateConfig?.hero?.mastheadText?.trim() || defaultMastheadText;
  const showMastheadText = templateConfig?.hero?.mastheadVisible !== false;
  const showHeader = templateConfig?.hero?.headerVisible !== false;
  const showCoverPhoto = Boolean(coverPhotoUrl && renderConfig.showCoverPhoto);
  const showIllustration = Boolean(renderConfig.illustrationMode && renderConfig.heroBackgroundConfigured);
  const hasHeroVisual = showCoverPhoto || showIllustration;

  const rootClassName = `invitation-template invitation-template-modern modern-001 dd-event-${eventKind}${renderConfig.configured ? " dd-template-configured" : ""}${renderConfig.heroConfigured ? " dd-template-hero-configured" : ""}${renderConfig.typographyConfigured ? " dd-template-typography" : ""}${renderConfig.colorsConfigured ? " dd-template-colors" : ""}${renderConfig.buttonStyleConfigured ? " dd-template-button-style" : ""}${renderConfig.backgroundConfigured ? " dd-template-background" : ""}${renderConfig.centerPanelConfigured ? " dd-template-center-panel" : ""}${renderConfig.decorationsConfigured ? " dd-template-decorated" : ""}${renderConfig.sectionClasses}${renderConfig.safeAreaClass}${templateConfig?.effects?.scrollReveal && templateConfig.effects.scrollReveal !== "none" ? ` dd-reveal-initial dd-reveal-${templateConfig.effects.scrollReveal}` : ""}`;
  if(sectionPreview) return <article className={rootClassName} style={renderConfig.rootStyle}>
    {invitationFontStylesheets(templateConfig).map(href=><link key={href} rel="stylesheet" href={href}/>)}
    <TemplateConfigDecorations config={templateConfig} assets={templateAssets} slot="background" />
    {screenEffect}
    {sectionPreview}
  </article>;
  return <article className={rootClassName} style={renderConfig.rootStyle}>
    <TemplateConfigDecorations config={templateConfig} assets={templateAssets} slot="background" />
    {invitationFontStylesheets(templateConfig).map((href, index) => <link key={href} rel="stylesheet" href={href} fetchPriority={index === 0 && templateConfig?.hero?.intro?.enabled && templateConfig.hero.intro.text?.trim() ? "high" : undefined} />)}
    <TemplateConfigHeroIntro config={templateConfig} />
    <TemplateConfigEffects mode={templateConfig?.effects?.scrollReveal} trigger={templateConfig?.effects?.scrollRevealTrigger} />
    {bgmControl}
    {screenEffect}
    {(showHeader || showMastheadText) && <header className={`modern-masthead${!showHeader && showMastheadText ? " event-only" : ""}`}>
      {showHeader && <b>DearDay</b>}
      {showMastheadText && <span>{mastheadText}</span>}
    </header>}

    <section data-share-hero className={`modern-hero${hasHeroVisual ? " has-photo" : " no-photo"}`} style={renderConfig.heroStyle}>
      <TemplateConfigHeroPanelCopy config={templateConfig} presentation={presentation} />
      {hasHeroVisual && <figure style={renderConfig.heroMediaStyle}>{showCoverPhoto && <HeroPhotoImage fetchPriority="high" loading="eager" decoding="async" style={renderConfig.heroImageStyle} zoomOut={renderConfig.heroImageZoomOut} src={coverPhotoUrl} alt={title ? `${title} 대표사진` : "등록한 대표사진"} />}</figure>}
      <TemplateConfigHeroLayers config={templateConfig} assets={templateAssets} presentation={presentation} />
      <TemplateConfigDecorations config={templateConfig} assets={templateAssets} slot="hero" />
      <HeroFontGate className="modern-hero-copy" style={renderConfig.heroCopyStyle} fonts={[templateConfig?.hero?.nameFontFamily && getHeroFont(templateConfig.hero.nameFontFamily).family, templateConfig?.typography?.heroTitle?.fontFamily && getHeroFont(templateConfig.typography.heroTitle.fontFamily).family, templateConfig?.typography?.body?.fontFamily && getHeroFont(templateConfig.typography.body.fontFamily).family].filter(Boolean)}>
        {showHero("eventLabel") && <p>{wedding ? "A NEW BEGINNING" : kindLabel}</p>}
        {showHero("title") && title && <h2>{title}</h2>}
        {showHero("relations") && (groomRelation || brideRelation) && <div className="wedding-parent-relations">
          {groomRelation && <p>{groomRelation}</p>}
          {brideRelation && <p>{brideRelation}</p>}
        </div>}
        {showHero("detail") && !hideFirstBirthdayParentDetail && detail && <span>{detail}</span>}
        {showHero("note") && note && <span>{note}</span>}
        {showHero("schedule") && heroSchedule && <time>{heroSchedule}</time>}
      </HeroFontGate>
    </section>

    {message && <section className="modern-section modern-message">
      <TemplateConfigDecorations config={templateConfig} assets={templateAssets} slot="section" />
      <SectionHeading eyebrow="INVITATION">초대의 글</SectionHeading>
      <blockquote>{message}</blockquote>
    </section>}

    {afterMessage}

    {weddingContacts}

    {hasCouple && <section className="modern-section modern-couple">
      <SectionHeading eyebrow="GROOM AND BRIDE">신랑 · 신부</SectionHeading>
      <div className={`modern-couple-grid count-${couple.length}`}>
        {couple[0] && <p><small>GROOM</small><strong>{couple[0]}</strong></p>}
        {couple[1] && <p><small>BRIDE</small><strong>{couple[1]}</strong></p>}
      </div>
    </section>}

    {hasInformation && <section className="modern-section modern-information">
      <SectionHeading eyebrow={wedding ? "WEDDING INFORMATION" : "EVENT INFORMATION"}>{wedding ? "예식 정보" : "행사 정보"}</SectionHeading>
      <div className="modern-information-body">
        {schedule && <EventDateSummary date={invitationEventDate(eventDate, eventTime)} fallback={schedule} />}
        {venue && <strong>{venue}</strong>}
        {address && <p className="dd-place-address">{address}</p>}
        {addressDetail && <p className="dd-address-detail">{addressDetail}</p>}
        {placeActions}
      </div>
    </section>}

    {children && <div className="invitation-template-sections">{children}</div>}
  </article>;
}
