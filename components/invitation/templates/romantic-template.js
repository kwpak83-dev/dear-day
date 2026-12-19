import EventDateSummary from "../event-date-summary";
import { invitationEventDate } from "../../../lib/invitation-event-date.mjs";
import { invitationFontStylesheets } from "../../../lib/invitation-local-fonts";
import TemplateConfigEffects from "../template-config-effects";
import HeroFontGate from "../hero-font-gate";
import HeroPhotoImage from "../hero-photo-image";
import { getHeroFont } from "../../../lib/hero-fonts";
import { getTemplateConfigRenderProps, TemplateConfigDecorations, TemplateConfigHeroIntro, TemplateConfigHeroPanelCopy, TemplateConfigHeroLayers } from "../template-config-render";

function SectionHeading({ eyebrow, children }) {
  return <header className="romantic-section-heading"><span aria-hidden="true">♡</span><p>{eyebrow}</p><h3>{children}</h3><i aria-hidden="true" /></header>;
}

export default function RomanticTemplate({ presentation, eventKind, templateConfig, templateAssets, placeActions, weddingContacts, bgmControl, screenEffect, afterMessage, children, sectionPreview }) {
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

  const rootClassName = `invitation-template invitation-template-romantic romantic-001 dd-event-${eventKind}${renderConfig.configured ? " dd-template-configured" : ""}${renderConfig.heroConfigured ? " dd-template-hero-configured" : ""}${renderConfig.typographyConfigured ? " dd-template-typography" : ""}${renderConfig.colorsConfigured ? " dd-template-colors" : ""}${renderConfig.buttonStyleConfigured ? " dd-template-button-style" : ""}${renderConfig.backgroundConfigured ? " dd-template-background" : ""}${renderConfig.centerPanelConfigured ? " dd-template-center-panel" : ""}${renderConfig.decorationsConfigured ? " dd-template-decorated" : ""}${renderConfig.sectionClasses}${renderConfig.safeAreaClass}${templateConfig?.effects?.scrollReveal && templateConfig.effects.scrollReveal !== "none" ? ` dd-reveal-initial dd-reveal-${templateConfig.effects.scrollReveal}` : ""}`;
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
    {showMastheadText && <header className="romantic-masthead">
      <p>{mastheadText}</p>
      <span aria-hidden="true">· ♡ ·</span>
    </header>}

    <section data-share-hero className={`romantic-hero${hasHeroVisual ? " has-photo" : " no-photo"}`} style={renderConfig.heroStyle}>
      <TemplateConfigHeroPanelCopy config={templateConfig} presentation={presentation} />
      {hasHeroVisual && <figure className="romantic-hero-photo" style={renderConfig.heroMediaStyle}>{showCoverPhoto && <HeroPhotoImage fetchPriority="high" loading="eager" decoding="async" style={renderConfig.heroImageStyle} zoomOut={renderConfig.heroImageZoomOut} src={coverPhotoUrl} alt={title ? `${title} 대표사진` : "등록한 대표사진"} />}</figure>}
      <TemplateConfigHeroLayers config={templateConfig} assets={templateAssets} presentation={presentation} />
      <TemplateConfigDecorations config={templateConfig} assets={templateAssets} slot="hero" />
      <HeroFontGate className="romantic-hero-copy" style={renderConfig.heroCopyStyle} fonts={[templateConfig?.hero?.nameFontFamily && getHeroFont(templateConfig.hero.nameFontFamily).family, templateConfig?.typography?.heroTitle?.fontFamily && getHeroFont(templateConfig.typography.heroTitle.fontFamily).family, templateConfig?.typography?.body?.fontFamily && getHeroFont(templateConfig.typography.body.fontFamily).family].filter(Boolean)}>
        {showHero("title") && title && (couple.length === 2
          ? <h2 className="romantic-couple-title"><span>{couple[0]}</span><i aria-hidden="true">♡</i><span>{couple[1]}</span></h2>
          : <h2>{title}</h2>)}
        {showHero("relations") && (groomRelation || brideRelation) && <div className="wedding-parent-relations">
          {groomRelation && <p>{groomRelation}</p>}
          {brideRelation && <p>{brideRelation}</p>}
        </div>}
        {showHero("detail") && !hideFirstBirthdayParentDetail && detail && <p className="romantic-detail">{detail}</p>}
        {showHero("note") && note && <p className="romantic-note">{note}</p>}
        {showHero("schedule") && heroSchedule && <time>{heroSchedule}</time>}
      </HeroFontGate>
    </section>

    {message && <section className="romantic-section romantic-message">
      <TemplateConfigDecorations config={templateConfig} assets={templateAssets} slot="section" />
      <SectionHeading eyebrow="A SPECIAL MESSAGE">초대의 글</SectionHeading>
      <blockquote>{message}</blockquote>
    </section>}

    {afterMessage}

    {weddingContacts}

    {hasCouple && <section className="romantic-section romantic-couple">
      <SectionHeading eyebrow="THE GROOM & BRIDE">신랑 · 신부</SectionHeading>
      <div className="romantic-couple-grid">
        {couple[0] && <p><small>GROOM</small><strong>{couple[0]}</strong></p>}
        {couple[1] && <p><small>BRIDE</small><strong>{couple[1]}</strong></p>}
      </div>
    </section>}

    {hasInformation && <section className="romantic-section romantic-information">
      <SectionHeading eyebrow={wedding ? "WEDDING INFORMATION" : "EVENT INFORMATION"}>{wedding ? "예식 안내" : "행사 안내"}</SectionHeading>
      {schedule && <EventDateSummary date={invitationEventDate(eventDate, eventTime)} fallback={schedule} />}
      {venue && <strong>{venue}</strong>}
      {address && <p className="dd-place-address">{address}</p>}
      {addressDetail && <p className="dd-address-detail">{addressDetail}</p>}
      {placeActions}
    </section>}

    {children && <div className="invitation-template-sections">{children}</div>}
  </article>;
}
