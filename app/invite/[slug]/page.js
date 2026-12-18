import { composeHeroTextLayers } from "../../../lib/hero-text-binding";
import { scopedHeroDecorOverrides } from "../../../lib/hero-decor-overrides.mjs";
import { PUBLIC_ORIGIN } from "../../../lib/public-origin.js";
import { createClient } from "@supabase/supabase-js";
import { notFound } from "next/navigation";
import { preload } from "react-dom";
import InvitationRenderer from "../../../components/invitation/invitation-renderer";
import InvitationMap from "../../../components/invitation/invitation-map";
import TransportGuide from "../../../components/invitation/transport-guide";
import DearDayBrandFooter from "../../../components/invitation/dearday-brand-footer";
import GrowthTimeline from "../../../components/invitation/growth-timeline";
import ParentsIntro from "../../../components/invitation/parents-intro";
import Gallery from "./gallery";
import InvitationNotice from "./invitation-notice";
import AccountCopy from "./account-copy";
import AddressCopy from "./address-copy";
import LinkCopy from "./link-copy";
import { InvitationAnalytics } from "../../../components/analytics-collector";
import OptionalInvitationSections from "./optional-invitation-sections";
import { getInvitationTitle } from "../../../lib/invitation-title";
import { getInvitationPresentation } from "../../../components/invitation/presentation";
import { normalizeNotice } from "../../../lib/invitation-notice";
import { isPublicPeriodExpired } from "../../../lib/invitation-retention";
import { getTemplateAssetReferences, resolveTemplateAssetUrls, applySaleTemplateStyles } from "../../../lib/template-config";
import ExtendedEventInfo from "../../../components/invitation/extended-event-info";
import { cache } from "react";
import { selectCardShareImage } from "../../../lib/card-share-image";

// Keep browser zoom disabled only on published invitation pages.
export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};



function withTopAlignedHeroFallback(selected, settings, hero, slug, updatedAt) {
  if (settings?.kakaoShareImageUrl || hero?.mode === "illustration" || !selected?.imageUrl) return selected;
  // Use the stable public production domain, not a deployment-specific VERCEL_URL.
  const origin = PUBLIC_ORIGIN;
  const version = updatedAt ? `?v=${encodeURIComponent(new Date(updatedAt).getTime())}` : "";
  return { ...selected, fallbackImageUrl: selected.imageUrl, imageUrl: `${origin}/invite/${encodeURIComponent(slug)}/share-fallback.png${version}`, imageWidth: 1200, imageHeight: 630 };
}

export const dynamic = "force-dynamic";

const loadPublicEvent = cache(async (slug) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) notFound();
  const supabase = createClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const columns = "id,owner_id,updated_at,status,kind,template_id,template_version_id,hero_preset_id,starts_at,service_expires_at,grace_ends_at,cover_image_url,settings";
  const selectEvent = (fields) => supabase.from("public_invitation_events").select(fields).eq("slug", slug).in("status", ["published", "suspended"]).limit(1);
  let { data: events, error } = await selectEvent(`${columns},retention_v2`);
  if (error?.code === "42703" && /\bretention_v2\b/.test(error.message || "")) {
    console.warn("Public invitation lookup using legacy schema:", error.code);
    const legacy = await selectEvent(columns);
    error = legacy.error;
    events = legacy.data?.map((event) => ({ ...event, retention_v2: false }));
  }
  if (error) {
    console.error("Public invitation lookup failed:", error.code);
    throw new Error("Public invitation lookup failed");
  }
  const event = events?.[0];
  return { url, supabase, event };
});

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const { supabase, event } = await loadPublicEvent(slug);
  if (!event || event.status !== "published" || isPublicPeriodExpired(event)) return { title: "DearDay 초대장", openGraph: { images: [] } };
  const settings = event.settings || {};
  const heroPresetId = event.hero_preset_id || settings.heroPresetId;
  let version = supabase.from("template_versions").select("config").eq("template_id", event.template_id);
  version = event.template_version_id ? version.eq("id", event.template_version_id) : version.order("version", { ascending: false }).limit(1);
  const [versionResult, heroResult] = await Promise.all([
    event.template_id ? version.maybeSingle() : null,
    heroPresetId ? supabase.from("hero_presets").select("config").eq("id", heroPresetId).maybeSingle() : null,
  ]);
  const config = versionResult?.data?.config;
  const hero = { ...config?.hero, ...heroResult?.data?.config };
  const image = withTopAlignedHeroFallback(selectCardShareImage(settings, { hero }, event.cover_image_url || settings.heroImageUrl || settings.hero_image_url), settings, hero, slug, event.updated_at);
  const title = getInvitationTitle(settings, event.kind);
  const presentation = getInvitationPresentation({ ...settings, eventKind: event.kind }, event.kind);
  const description = [presentation.heroSchedule, presentation.venue].filter(Boolean).join(" · ") || "초대장을 확인해 주세요.";
  return { title, description, openGraph: { title, description,
    images: image.imageUrl ? [{ url: image.imageUrl, ...(image.imageWidth ? { width: image.imageWidth, height: image.imageHeight } : {}) }] : [],
  } };
}

export default async function InvitationPage({ params, searchParams }) {
  const { slug } = await params;
  const ownerView = (await searchParams)?.from === "owner";
  const { url, supabase, event } = await loadPublicEvent(slug);
  if (!event) notFound();
  if (event.status === "suspended") return <main className="public-invitation suspended-invitation">
    {ownerView && <nav className="owner-return-nav" aria-label="DearDay 관리 화면으로 돌아가기"><a href="/my-invitations">내 초대장</a><a href="/">DearDay 홈</a></nav>}
    <section><p className="section-kicker">DEARDAY INVITATION</p><h1>현재 공개가 중지된<br />초대장입니다.</h1><p>초대장 소유자가 다시 발행하면<br />같은 주소에서 확인할 수 있습니다.</p></section>
  </main>;
  if (isPublicPeriodExpired(event)) return <main className="public-invitation suspended-invitation">
    {ownerView && <nav className="owner-return-nav" aria-label="DearDay 관리 화면으로 돌아가기"><a href="/my-invitations">내 초대장</a><a href="/">DearDay 홈</a></nav>}
    <section><p className="section-kicker">DEARDAY INVITATION</p><h1>이 초대장은 이용기간이<br />만료되었습니다.</h1><p>초대장 내용은 현재 공개되지 않습니다.</p></section>
  </main>;
  const settings = event.settings || {};
  const heroPresetId = event.hero_preset_id || settings.heroPresetId;
  const invitation = {
    ...settings,
    heroDecorOverrides: scopedHeroDecorOverrides(settings.heroDecorOverrides, process.env.NEXT_PUBLIC_SUPABASE_URL, event.owner_id, event.id),
    heroPresetId,
    eventKind: event.kind || settings.eventKind || "wedding",
    templateId: event.template_id || settings.templateId || "",
  };
  // The selected template version depends only on the event, so fetch it alongside other metadata.
  let versionQuery = null;
  if (event.template_id) {
    versionQuery = supabase.from("template_versions")
      .select("id,template_id,status,config").eq("template_id", event.template_id);
    if (event.template_version_id) {
      versionQuery = versionQuery.eq("id", event.template_version_id);
    } else {
      versionQuery = versionQuery.order("version", { ascending: false }).limit(1);
    }
    versionQuery = versionQuery.maybeSingle();
  }
  // Promise.all consumes the query builders, starting these independent requests together.
  const [eventTypeResult, galleryResult, heroPresetResult, heroAssetsResult, bgmTrackResult, selectedVersionResult] = await Promise.all([
    supabase.from("event_type_configs")
      .select("kind,label,fields")
      .eq("kind", invitation.eventKind)
      .maybeSingle(),
    supabase.from("event_media")
      .select("id,storage_path,gallery_thumbnail_path").eq("event_id", event.id).eq("gallery_state", "ready").order("sort_order").order("id").limit(20),
    heroPresetId
      ? supabase.from("hero_presets").select("id,config").eq("id", heroPresetId).maybeSingle()
      : null,
    heroPresetId
      ? supabase.from("hero_preset_assets").select("id,asset_type,storage_bucket,storage_path").eq("hero_preset_id", heroPresetId).in("asset_type", ["hero_frame", "hero_background"]).eq("is_active", true)
      : null,
    settings.bgmMode === "user" && settings.userBgmTrackId
      ? supabase.from("bgm_tracks").select("storage_bucket,storage_path,is_active").eq("id", settings.userBgmTrackId).maybeSingle()
      : null,
    versionQuery,
  ]);
  const { data: eventTypeConfig, error: eventTypeConfigError } = eventTypeResult;
  let { data: galleryRows, error: galleryError } = galleryResult;
  if (galleryError?.code === "42703" || galleryError?.code === "PGRST204") {
    ({data:galleryRows,error:galleryError}=await supabase.from("event_media").select("id,storage_path").eq("event_id",event.id).eq("gallery_state","ready").order("sort_order").order("id").limit(20));
  }
  if (eventTypeConfigError) console.error("Event type config query failed:", eventTypeConfigError.code);
  // Only trust paths that match the decoration UUID and supported file types.
  // Older layers without a path continue using the Storage listing fallback.
  const decorationPathFor = (layer) => {
    const id = layer?.assetId;
    const path = layer?.assetPath;
    if (typeof id !== "string" || typeof path !== "string") return null;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const prefix = `hero-decoration-library/${id}.`;
    if (!path.toLowerCase().startsWith(prefix.toLowerCase())) return null;
    const extension = path.slice(prefix.length).toLowerCase();
    return ["png", "jpg", "webp"].includes(extension) ? path : null;
  };
  // Start the HERO decoration listing early; template styles/assets can resolve in parallel.
  const hasEarlyDecorations = Boolean(
    heroPresetResult?.data?.config?.decorLayers?.some((layer) => layer.assetId && !decorationPathFor(layer)) ||
    selectedVersionResult?.data?.config?.decorations?.some((item) => item.assetId && !decorationPathFor(item))
  );
  const decorationListPromise = heroPresetId && hasEarlyDecorations
    ? supabase.storage.from("template-assets").list("hero-decoration-library", { limit: 1000 })
    : null;
  let templateConfig = null;
  let templateAssets = {};
  let userBgmUrl = null;
  if (settings.bgmMode === "user" && settings.userBgmTrackId) {
    const { data: track } = bgmTrackResult;
    if (track?.storage_bucket && track?.storage_path) userBgmUrl = supabase.storage.from(track.storage_bucket).getPublicUrl(track.storage_path).data.publicUrl;
  } else if (settings.bgmMode === "upload" && settings.userBgmUploadPath) {
    userBgmUrl = supabase.storage.from("invitation-bgm").getPublicUrl(settings.userBgmUploadPath).data.publicUrl;
  }
  if (event.template_id) {
    // Pinned events must not silently switch to newer or draft versions.
    // Only legacy events without a version pin use the previous latest-version fallback.
    const { data: selectedVersion, error: versionError } = selectedVersionResult;
    if (versionError) console.error("Template version query failed:", versionError.code);
    if (event.template_version_id && !selectedVersion) console.error("Pinned template version unavailable for invitation:", slug);
    if (selectedVersion) {
      templateConfig = selectedVersion.config;
      // Admin visual edits are saved to the draft. Only its presentation fields
      // override the pinned event; keep HERO, layout and media pinned.
      const { data: draft, error: draftError } = await supabase.from("template_versions")
        .select("config").eq("template_id", event.template_id).eq("status", "draft")
        .order("version", { ascending: false }).limit(1).maybeSingle();
      if (draftError) console.error("Public draft style lookup failed:", draftError.code);
      if (draft?.config) {
        templateConfig = applySaleTemplateStyles(templateConfig, draft.config);
      } else {
        const { data: template, error: saleLookupError } = await supabase.from("templates")
          .select("current_sale_version_id,status").eq("id", event.template_id).maybeSingle();
        if (saleLookupError) console.error("Public sale template lookup failed:", saleLookupError.code);
        if (template?.status === "on_sale" && template.current_sale_version_id && template.current_sale_version_id !== selectedVersion.id) {
          const { data: saleVersion, error: saleVersionError } = await supabase.from("template_versions")
            .select("config").eq("id", template.current_sale_version_id).eq("template_id", event.template_id).maybeSingle();
          if (saleVersionError) console.error("Public sale version lookup failed:", saleVersionError.code);
          if (saleVersion?.config) templateConfig = applySaleTemplateStyles(templateConfig, saleVersion.config);
        }
      }
      const references = getTemplateAssetReferences(templateConfig);
      if (references.length) {
        const { data: assets, error: assetError } = await supabase.from("template_assets")
          .select("id,template_id,asset_type,storage_bucket,storage_path")
          .eq("template_id", event.template_id).in("id", references.map((item) => item.id));
        if (assetError) console.error("Latest template asset query failed:", assetError.code);
        templateAssets = resolveTemplateAssetUrls(templateConfig, assets, event.template_id, (asset) =>
          supabase.storage.from(asset.storage_bucket).getPublicUrl(asset.storage_path).data.publicUrl);
      }
    }
  }
  if (heroPresetId) {
    const { data: heroPreset, error: heroError } = heroPresetResult;
    if (heroError) console.error("Hero preset query failed:", heroError.code);
    if (heroPreset) {
      const { data: heroAssets, error: heroAssetError } = heroAssetsResult;
      if (heroAssetError) console.error("Hero asset query failed:", heroAssetError.code);
      const frame = heroAssets?.find((asset) => asset.asset_type === "hero_frame") || null;
      const heroBackground = heroAssets?.find((asset) => asset.asset_type === "hero_background") || null;
      const layers = [...(heroPreset.config?.decorLayers || []), ...(templateConfig?.decorations || [])];
      const decorIds = new Set(layers.map((layer) => layer.assetId).filter(Boolean));
      const directPaths = new Map(layers.flatMap((layer) => {
        const path = decorationPathFor(layer);
        return path ? [[layer.assetId, path]] : [];
      }));
      const missingIds = new Set([...decorIds].filter((id) => !directPaths.has(id)));
      let decorations = [...directPaths].map(([id, storage_path]) => ({ id, storage_bucket: "template-assets", storage_path }));
      if (missingIds.size) {
        const listed = await (decorationListPromise || supabase.storage.from("template-assets").list("hero-decoration-library", { limit: 1000 }));
        if (listed.error) console.error("Hero decoration library query failed:", listed.error.message);
        else decorations = [...decorations, ...(listed.data || []).map((file) => ({ id: file.name.split(".")[0], storage_bucket: "template-assets", storage_path: `hero-decoration-library/${file.name}` })).filter((asset) => missingIds.has(asset.id))];
      }
      templateConfig = templateConfig ? { ...templateConfig, hero: { ...templateConfig.hero, ...(heroPreset.config || {}), intro:{...(heroPreset.config?.intro||{}),...(settings.heroIntroOverrides||{})}, textLayers:composeHeroTextLayers(heroPreset.config?.textLayers, invitation), frameAssetId: frame?.id || null, backgroundAssetId: heroBackground?.id || null } } : templateConfig;
      const mobileDecorations = layers.flatMap((layer) => { const path = layer?.mobileAssetPath; const id = layer?.assetId; return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) && path === `hero-decoration-library/${id}-mobile.webp` ? [[`${id}:mobile`, supabase.storage.from("template-assets").getPublicUrl(path).data.publicUrl]] : []; });
      templateAssets = { ...templateAssets, ...Object.fromEntries(decorations.map((asset) => [asset.id, supabase.storage.from(asset.storage_bucket).getPublicUrl(asset.storage_path).data.publicUrl])), ...Object.fromEntries(mobileDecorations), ...(frame ? { [frame.id]: supabase.storage.from(frame.storage_bucket).getPublicUrl(frame.storage_path).data.publicUrl } : {}), ...(heroBackground ? { [heroBackground.id]: supabase.storage.from(heroBackground.storage_bucket).getPublicUrl(heroBackground.storage_path).data.publicUrl } : {}) };
    }
  }

  // Hint only the above-the-fold images. Keep the existing <img> sources and
  // Storage lookups unchanged so old decoration IDs continue to resolve.
  const heroImageUrls = new Set();
  const coverUrl = settings.coverPhotoUrl || settings.coverPhoto || null;
  // The cover is resolved by the invitation renderer; only preload when a
  // fully qualified URL is already present in the saved settings.
  if (typeof coverUrl === "string" && (coverUrl.startsWith("https://") || coverUrl.startsWith("http://"))) heroImageUrls.add(coverUrl);
  for (const layer of templateConfig?.hero?.decorLayers || []) {
    if (layer.visible === false) continue;
    const src = templateAssets[layer.assetId];
    const mobileSrc = templateAssets[`${layer.assetId}:mobile`];
    if (mobileSrc) { preload(mobileSrc, { as: "image", fetchPriority: "high", media: "(max-width: 767px)" }); if (src) preload(src, { as: "image", fetchPriority: "high", media: "(min-width: 768px)" }); }
    else if (src) heroImageUrls.add(src);
    if (heroImageUrls.size >= 5) break;
  }
  for (const item of templateConfig?.decorations || []) {
    if (item.visible === false || item.slot !== "hero") continue;
    const src = templateAssets[item.assetId];
    if (src) heroImageUrls.add(src);
    if (heroImageUrls.size >= 5) break;
  }
  for (const src of heroImageUrls) preload(src, { as: "image", fetchPriority: "high" });

  // A missing migration must not take down an existing published invitation.
  if (galleryError) console.error("Gallery query failed:", galleryError.code);
  const galleryPhotos = (galleryRows || []).map(row => ({ id: row.id, url: supabase.storage.from("invitation-photos").getPublicUrl(row.storage_path).data.publicUrl, thumbnailUrl: row.gallery_thumbnail_path ? supabase.storage.from("invitation-photos").getPublicUrl(row.gallery_thumbnail_path).data.publicUrl : null }));

  const matrixFields = eventTypeConfig?.fields || {};
  const effectiveNotice = matrixFields.notice?.state === "required" ? { ...(settings.notice || {}), enabled: true } : settings.notice;
  const publicNotice = matrixFields.notice?.state === "none" ? normalizeNotice(null) : normalizeNotice(effectiveNotice);
  const waitForNoticeBeforeHeroIntro = publicNotice.enabled && Boolean(publicNotice.title) && Boolean(publicNotice.body);
  const existingShareFallback = event.cover_image_url || invitation.heroImageUrl || invitation.hero_image_url || galleryPhotos[0]?.url || "";
  const shareImage = withTopAlignedHeroFallback(selectCardShareImage(settings, templateConfig, existingShareFallback), settings, templateConfig?.hero, slug, event.updated_at);

  return <main style={{ touchAction: "pan-x pan-y" }} className={`public-invitation shared-public-invitation${waitForNoticeBeforeHeroIntro ? " dd-hero-intro-waits-for-notice" : ""}`}>
    {!ownerView && <InvitationAnalytics eventId={event.id} />}
    {ownerView && <nav className="owner-return-nav" aria-label="DearDay 관리 화면으로 돌아가기"><a href="/my-invitations">내 초대장</a><a href="/">DearDay 홈</a></nav>}
    {matrixFields.notice?.state !== "none" && <InvitationNotice notice={effectiveNotice} slug={slug} imageUrl={settings.notice?.imagePath ? supabase.storage.from("invitation-photos").getPublicUrl(settings.notice.imagePath).data.publicUrl : null} />}
    <div className="full-invitation-renderer dd-bgm-public-style" data-share-capture-details="" data-card-share-title={getInvitationPresentation(invitation, invitation.eventKind).heroTitle || getInvitationTitle(invitation, invitation.eventKind)} data-card-share-schedule={getInvitationPresentation(invitation, invitation.eventKind).heroSchedule} data-card-share-venue={getInvitationPresentation(invitation, invitation.eventKind).venue} data-card-share-kind={getInvitationPresentation(invitation, invitation.eventKind).kindLabel}><InvitationRenderer heroDemo={false} invitation={invitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig} templateId={invitation.templateId} templateConfig={templateConfig} templateAssets={templateAssets} userBgmUrl={userBgmUrl} placeActions={<><AddressCopy invitation={invitation} /><InvitationMap address={invitation.venueAddress} venue={invitation.venue} staticView deferUntilVisible /></>}>
      <div className="public-invitation-sections"><ParentsIntro invitation={invitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig} /><GrowthTimeline invitation={invitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig} /><ExtendedEventInfo invitation={invitation} eventTypeConfig={eventTypeConfig} />{matrixFields.gallery?.state !== "none" && <Gallery photos={galleryPhotos} allowZoom={invitation.eventKind === "gathering"} title={matrixFields.gallery?.label || "우리의 순간들"} />}{matrixFields.transport?.state !== "none" && <TransportGuide invitation={invitation} title={matrixFields.transport?.label || "교통 안내"} required={matrixFields.transport?.state === "required"} />}<AccountCopy invitation={invitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig} /><OptionalInvitationSections invitation={invitation} eventTypeConfig={eventTypeConfig} slug={slug} startsAt={event.starts_at} /><LinkCopy analyticsEventId={ownerView ? undefined : event.id} path={`/invite/${slug}`} title={getInvitationTitle(invitation, invitation.eventKind)} text={[getInvitationPresentation(invitation, invitation.eventKind).heroSchedule, getInvitationPresentation(invitation, invitation.eventKind).venue].filter(Boolean).join(" · ")} imageUnavailable={shareImage.imageUnavailable} imageWidth={shareImage.imageWidth} imageHeight={shareImage.imageHeight} imageUrl={shareImage.imageUrl} fallbackImageUrl={shareImage.fallbackImageUrl} /><DearDayBrandFooter /></div>
    </InvitationRenderer></div>
</main>;
}
