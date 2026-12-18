import { normalizeHeroEnglishNames, normalizeHeroBoundOverrides } from "../../../lib/hero-text-binding";
import { runScopedStorageCleanup } from "../../../lib/scoped-invitation-storage-worker.mjs";
import { normalizeTimelineClipart } from "../../../lib/timeline-clipart";
import { isHeroSlotPhotoUrl } from "../../../lib/hero-slot-photo-url.mjs";
import { TERMS_VERSION, PRIVACY_VERSION } from "../../../lib/consent";
import { normalizeProgram, validateProgram } from "../../../lib/invitation-program";
import { normalizeCoupleIntro, normalizeLoveStory } from "../../../lib/wedding-story";
import { prepareNoticeForSave, isNoticeImagePath } from "../../../lib/invitation-notice";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getInvitationTitle } from "../../../lib/invitation-title";
import { getAllMissingRequiredFields, isExtendedEventInfoEnabled } from "../../../lib/event-config";
import { calculateRetentionDates, isEventReadOnly } from "../../../lib/invitation-retention";
import { getTemplateAssetReferences, resolveTemplateAssetUrls, applySaleTemplateStyles } from "../../../lib/template-config";
import { preserveCardShareMetadata } from "../../../lib/card-share-image";
import { validateHeroDecorSave } from "../../../lib/validate-hero-decor-save.mjs";
import { scopedHeroDecorOverrides } from "../../../lib/hero-decor-overrides.mjs";
import { addEventCardImages } from "../../../lib/event-card-images";
import { validHeroPhotoSaturationOverrides } from "../../../lib/hero-photo-saturation";
import { validHeroPhotoGrayscaleOverrides } from "../../../lib/hero-photo-grayscale";

const slugPattern = /^[a-z0-9-]{4,80}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const photoBucket = "invitation-photos";
const eventKinds = new Set([
  "wedding", "first_birthday", "birthday", "milestone_birthday", "gathering", "opening", "baby_shower",
  "bridal_shower", "anniversary", "housewarming", "graduation",
  "corporate", "party", "other",
]);

function ownedCoverPath(value, supabaseUrl, ownerId) {
  if (typeof value !== "string" || !value) return null;
  try {
    const photoUrl = new URL(value);
    const projectUrl = new URL(supabaseUrl);
    const prefix = `/storage/v1/object/public/${photoBucket}/`;
    if (photoUrl.origin !== projectUrl.origin || !photoUrl.pathname.startsWith(prefix)) return null;
    const path = decodeURIComponent(photoUrl.pathname.slice(prefix.length));
    const parts = path.split("/");
    return parts.length === 2 && parts[0] === ownerId && /^[0-9a-f-]{36}\.jpg$/i.test(parts[1]) ? path : null;
  } catch {
    return null;
  }
}

function json(body, status = 200) {
  return NextResponse.json(body, { status });
}

async function getAuthenticatedClient(request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return { error: "저장 서비스를 준비하지 못했어요.", status: 503 };

  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return { error: "로그인 정보를 찾지 못했어요.", status: 401 };

  const supabase = createClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError && ![401,403].includes(authError.status)) return { error: "인증 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.", status: 503 };
  if (authError || !user || user.app_metadata?.withdrawal_started === true) return { error: "로그인이 만료되었어요. 다시 로그인해 주세요.", status: 401 };
  return { supabase, user };
}

async function requireConsent(auth) {
  const { data, error } = await auth.supabase.from("user_consents")
    .select("terms_version,privacy_version").eq("user_id", auth.user.id).maybeSingle();
  if (error) return { error: "약관 동의 기록을 확인하지 못했어요.", status: 503 };
  if (data?.terms_version !== TERMS_VERSION || data?.privacy_version !== PRIVACY_VERSION)
    return { error: "서비스 이용을 위해 약관 동의가 필요해요.", status: 403, consentRequired: true };
  return null;
}

async function getEventTypeConfig(supabase, eventKind) {
  const { data, error } = await supabase.from("event_type_configs")
    .select("kind,label,fields").eq("kind", eventKind).maybeSingle();
  if (error) {
    console.error("Event type config query failed:", error.code);
    return null;
  }
  return data || null;
}

async function getTemplateRenderData(supabase, templateId, versionId) {
  if (!templateId || !versionId) return { templateConfig: null, templateAssets: {} };
  const { data: version, error } = await supabase.from("template_versions")
    .select("id,template_id,status,config").eq("id", versionId).eq("template_id", templateId).maybeSingle();
  if (error || !version) return { templateConfig: null, templateAssets: {} };
  const references = getTemplateAssetReferences(version.config);
  if (!references.length) return { templateConfig: version.config, templateAssets: {} };
  const { data: assets, error: assetError } = await supabase.from("template_assets")
    .select("id,template_id,asset_type,storage_bucket,storage_path")
    .eq("template_id", templateId).in("id", references.map((item) => item.id));
  if (assetError) return { templateConfig: version.config, templateAssets: {} };
  return {
    templateConfig: version.config,
    templateAssets: resolveTemplateAssetUrls(version.config, assets, templateId, (asset) =>
      supabase.storage.from(asset.storage_bucket).getPublicUrl(asset.storage_path).data.publicUrl),
  };
}

async function addSharedBodyDecorationAssets(supabase, renderData) {
  const ids = new Set(getTemplateAssetReferences(renderData.templateConfig)
    .filter((reference) => reference.type === "decoration").map((reference) => reference.id));
  if (!ids.size) return;
  // Match Public's shared decoration library lookup after the final Draft merge.
  const bucket = supabase.storage.from("template-assets");
  const { data: files, error } = await bucket.list("hero-decoration-library", { limit: 1000 });
  if (error) {
    console.error("Editor body decoration library query failed:", error.message);
    return;
  }
  for (const file of files || []) {
    const id = file.name.split(".")[0];
    if (ids.has(id)) renderData.templateAssets[id] = bucket.getPublicUrl(`hero-decoration-library/${file.name}`).data.publicUrl;
  }
}

export const maxDuration = 60;

export async function GET(request) {
  const searchParams = new URL(request.url).searchParams;
  const previewTemplateId = searchParams.get("templateId");
  if (previewTemplateId) {
    if (!uuidPattern.test(previewTemplateId)) return json({ error: "선택한 템플릿 정보가 올바르지 않아요." }, 400);
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !serviceRoleKey) return json({ error: "템플릿 서비스를 준비하지 못했어요." }, 503);
    const supabase = createClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: template, error: templateError } = await supabase.from("templates")
      .select("id,status,is_visible,current_sale_version_id").eq("id", previewTemplateId).maybeSingle();
    if (templateError) return json({ error: "템플릿을 불러오지 못했어요." }, 500);
    if (!template || template.status !== "on_sale" || template.is_visible !== true) return json({ error: "현재 사용할 수 있는 템플릿을 찾지 못했어요." }, 404);
    // Templates marked in use may have only a saved Draft (legacy sale-version
    // publishing was removed). Keep the sale version as a base when it exists.
    const { data: draft, error: draftError } = await supabase.from("template_versions")
      .select("id,config").eq("template_id", template.id).eq("status", "draft")
      .order("version", { ascending: false }).limit(1).maybeSingle();
    if (draftError) console.error("Template preview draft lookup failed:", draftError.code);
    const baseVersionId = template.current_sale_version_id || draft?.id;
    if (!baseVersionId) return json({ error: "저장된 템플릿 디자인이 없어요." }, 409);
    const renderData = await getTemplateRenderData(supabase, template.id, baseVersionId);
    if (!renderData.templateConfig) return json({ error: "템플릿 디자인을 불러오지 못했어요." }, 409);
    if (draft?.config) {
      renderData.templateConfig = applySaleTemplateStyles(renderData.templateConfig, draft.config);
      const references = getTemplateAssetReferences(renderData.templateConfig);
      renderData.templateAssets = {};
      if (references.length) {
        const { data: assets, error: assetError } = await supabase.from("template_assets")
          .select("id,template_id,asset_type,storage_bucket,storage_path")
          .eq("template_id", template.id).in("id", references.map((item) => item.id));
        if (assetError) console.error("Template preview draft asset lookup failed:", assetError.code);
        else renderData.templateAssets = resolveTemplateAssetUrls(renderData.templateConfig, assets, template.id, (asset) =>
          supabase.storage.from(asset.storage_bucket).getPublicUrl(asset.storage_path).data.publicUrl);
      }
    }
    await addSharedBodyDecorationAssets(supabase, renderData);
    return json({ templateId: template.id, templateVersionId: baseVersionId, ...renderData });
  }
  const auth = await getAuthenticatedClient(request);
  if (auth.error) return json({ error: auth.error }, auth.status);
  const slug = searchParams.get("slug");
  const selectOwnedEvents = (includeRetention) => {
    const columns = `id,slug,title,status,kind,template_id,template_version_id,hero_preset_id,starts_at,paid_at,published_at,service_started_at,service_expires_at,grace_ends_at,updated_at,settings${slug ? "" : ",cover_image_url"}${includeRetention ? ",retention_v2" : ""}`;
    const query = auth.supabase.from("events").select(columns).eq("owner_id", auth.user.id).order("updated_at", { ascending: false });
    return slug ? query.eq("slug", slug).limit(1) : query;
  };
  let { data, error } = await selectOwnedEvents(true);
  if (error?.code === "42703" && /\bretention_v2\b/.test(error.message || "")) {
    console.warn("Event lookup using legacy schema:", error.code);
    const legacy = await selectOwnedEvents(false);
    error = legacy.error;
    data = legacy.data?.map((event) => ({ ...event, retention_v2: false }));
  }
  if (error) {
    console.error("Event lookup failed:", error.code);
    return json({ error: "초대장을 불러오지 못했어요." }, 500);
  }
  if (!slug) return json({ events: await addEventCardImages(auth.supabase, data || [], process.env.NEXT_PUBLIC_SUPABASE_URL) });
  const event = data?.[0] || null;
  let renderData = { templateConfig: null, templateAssets: {} };
  if (event?.template_id) {
    let versionId = event.template_version_id;
    if (!versionId) {
      // Preserve the existing latest-version fallback only for legacy unpinned events.
      const { data: latestVersion, error: versionError } = await auth.supabase.from("template_versions")
        .select("id").eq("template_id", event.template_id).order("version", { ascending: false }).limit(1).maybeSingle();
      if (versionError) console.error("Legacy template version query failed:", versionError.code);
      versionId = latestVersion?.id || null;
    }
    if (versionId) renderData = await getTemplateRenderData(auth.supabase, event.template_id, versionId);
    if (renderData.templateConfig) {
      // Prefer the admin's saved draft styling, without changing pinned content.
      const { data: draft, error: draftError } = await auth.supabase.from("template_versions")
        .select("config").eq("template_id", event.template_id).eq("status", "draft")
        .order("version", { ascending: false }).limit(1).maybeSingle();
      if (draftError) console.error("Draft style lookup failed:", draftError.code);
      if (draft?.config) {
        renderData.templateConfig = applySaleTemplateStyles(renderData.templateConfig, draft.config);
      } else {
        const { data: template, error: saleLookupError } = await auth.supabase.from("templates")
          .select("current_sale_version_id,status").eq("id", event.template_id).maybeSingle();
        if (saleLookupError) console.error("Sale template lookup failed:", saleLookupError.code);
        if (template?.status === "on_sale" && template.current_sale_version_id && template.current_sale_version_id !== versionId) {
          const { data: saleVersion, error: saleVersionError } = await auth.supabase.from("template_versions")
            .select("config").eq("id", template.current_sale_version_id).eq("template_id", event.template_id).maybeSingle();
          if (saleVersionError) console.error("Sale template version lookup failed:", saleVersionError.code);
          if (saleVersion?.config) renderData.templateConfig = applySaleTemplateStyles(renderData.templateConfig, saleVersion.config);
        }
      }
    }
    // Resolve assets again after Draft overrides: its background/decorations
    // may reference assets absent from the pinned version.
    if (renderData.templateConfig) {
      const references = getTemplateAssetReferences(renderData.templateConfig);
      renderData.templateAssets = {};
      if (references.length) {
        const { data: assets, error: assetError } = await auth.supabase.from("template_assets")
          .select("id,template_id,asset_type,storage_bucket,storage_path")
          .eq("template_id", event.template_id).in("id", references.map((item) => item.id));
        if (assetError) console.error("Draft template asset lookup failed:", assetError.code);
        else renderData.templateAssets = resolveTemplateAssetUrls(renderData.templateConfig, assets, event.template_id, (asset) =>
          auth.supabase.storage.from(asset.storage_bucket).getPublicUrl(asset.storage_path).data.publicUrl);
      }
    }
  }
  await addSharedBodyDecorationAssets(auth.supabase, renderData);
  if (event?.settings?.heroDecorOverrides !== undefined) {
    event.settings = { ...event.settings, heroDecorOverrides: scopedHeroDecorOverrides(event.settings.heroDecorOverrides,
      process.env.NEXT_PUBLIC_SUPABASE_URL, auth.user.id, event.id) };
  }
  return json({ event, ...renderData });
}

export async function POST(request) {
  const auth = await getAuthenticatedClient(request);
  if (auth.error) return json({ error: auth.error }, auth.status);
  const consentError = await requireConsent(auth);
  if (consentError) return json({ error: consentError.error, consentRequired: Boolean(consentError.consentRequired) }, consentError.status);
  const { supabase, user } = auth;

  const body = await request.json().catch(() => null);
  const { slug, publish = false, action = "save", templateSelectionChanged = false } = body || {};
  let invitation = body?.invitation;
  if (!slugPattern.test(slug || "") || typeof publish !== "boolean" || typeof templateSelectionChanged !== "boolean") return json({ error: "초대장 정보가 올바르지 않아요." }, 400);

  if (action === "suspend" || action === "restore") {
    const sourceStatus = action === "suspend" ? "published" : "suspended";
    const targetStatus = action === "suspend" ? "suspended" : "published";
    const { data: ownedEvent, error: lookupError } = await supabase.from("events")
      .select("id,status,starts_at,retention_v2").eq("slug", slug).eq("owner_id", user.id).maybeSingle();
    if (lookupError) return json({ error: "초대장을 확인하지 못했어요." }, 500);
    if (!ownedEvent) return json({ error: "초대장을 찾지 못했어요." }, 404);
    if (isEventReadOnly(ownedEvent)) return json({ error: "행사가 종료되어 발행 상태를 변경할 수 없어요." }, 409);
    if (ownedEvent.status === targetStatus) return json({ slug, status: targetStatus });
    if (ownedEvent.status !== sourceStatus) return json({ error: "현재 상태에서는 발행 상태를 변경할 수 없어요." }, 409);

    const { data: changed, error: changeError } = await supabase.from("events").update({ status: targetStatus })
      .eq("id", ownedEvent.id).eq("owner_id", user.id).eq("status", sourceStatus).select("status").maybeSingle();
    if (changeError) return json({ error: action === "suspend" ? "초대장 발행을 중지하지 못했어요." : "초대장을 다시 발행하지 못했어요." }, 500);
    if (!changed) return json({ error: "초대장 상태가 변경되었어요. 새로고침 후 다시 시도해 주세요." }, 409);
    return json({ slug, status: changed.status });
  }

  if (action === "mock-payment") return json({ error: "테스트 결제는 종료되었어요. 이용권을 사용해 발행해 주세요." }, 410);

  if (action !== "save" || !invitation || typeof invitation !== "object" || Array.isArray(invitation)) return json({ error: "초대장 정보가 올바르지 않아요." }, 400);
  if ((invitation.date !== undefined && typeof invitation.date !== "string") || (invitation.time !== undefined && typeof invitation.time !== "string")) return json({ error: "초대장 정보가 올바르지 않아요." }, 400);
  if (invitation.notice?.enabled && (!invitation.notice?.title?.trim() || !invitation.notice?.body?.trim())) return json({ error: "공지사항을 켜려면 제목과 내용을 입력해 주세요." }, 400);
  const programError = validateProgram(invitation.program);
  if (programError) return json({ error: programError }, 400);
  const eventKind = invitation.eventKind || "wedding";
  if (!eventKinds.has(eventKind)) return json({ error: "지원하지 않는 행사 종류예요." }, 400);
  const hasTemplateId = Object.prototype.hasOwnProperty.call(invitation, "templateId");
  const templateId = invitation.templateId || null;
  if (templateId && !uuidPattern.test(templateId)) return json({ error: "선택한 템플릿 정보가 올바르지 않아요." }, 400);
  const hasHeroPresetId = Object.prototype.hasOwnProperty.call(invitation, "heroPresetId");
  if (invitation.heroPhotoSaturationOverrides !== undefined && !validHeroPhotoSaturationOverrides(invitation.heroPhotoSaturationOverrides)) return json({ error: "HERO 사진 채도 설정이 올바르지 않아요." }, 400);
  if (invitation.heroPhotoGrayscaleOverrides !== undefined && !validHeroPhotoGrayscaleOverrides(invitation.heroPhotoGrayscaleOverrides)) return json({ error: "HERO 사진 흑백 설정이 올바르지 않아요." }, 400);
  const heroPresetId = invitation.heroPresetId || null;
  if (heroPresetId && !uuidPattern.test(heroPresetId)) return json({ error: "선택한 Hero 정보가 올바르지 않아요." }, 400);

  let startsAt = null;
  if (invitation.date && invitation.time) {
    startsAt = `${invitation.date}T${invitation.time}:00+09:00`;
    if (Number.isNaN(new Date(startsAt).getTime())) return json({ error: "예식 날짜 또는 시간을 확인해 주세요." }, 400);
  }

  const { data: matches, error: lookupError } = await supabase.from("events").select("id,owner_id,status,kind,settings,template_id,template_version_id,hero_preset_id,paid_at,published_at,service_started_at,service_expires_at,starts_at,retention_v2,retention_delete_eligible,updated_at").eq("slug", slug).limit(1);
  if (lookupError) return json({ error: "기존 초대장을 확인하지 못했어요." }, 500);
  const existing = matches?.[0];
  if (existing && existing.owner_id !== user.id) return json({ error: "다른 계정의 초대장은 수정할 수 없어요." }, 403);
  if (invitation.extendedEventInfoEnabled !== undefined && typeof invitation.extendedEventInfoEnabled !== "boolean") {
    return json({ error: "추가 정보 안내 표시 설정이 올바르지 않아요." }, 400);
  }
  invitation = {
    ...invitation,
    messageDecorationEnabled: (invitation.messageDecorationEnabled ?? existing?.settings?.messageDecorationEnabled) !== false,
    extendedEventInfoEnabled: isExtendedEventInfoEnabled({
      ...invitation,
      extendedEventInfoEnabled: invitation.extendedEventInfoEnabled ?? existing?.settings?.extendedEventInfoEnabled,
    }),
  };
  if (publish) {
    const eventTypeConfig = await getEventTypeConfig(supabase, eventKind);
    const missingFields = getAllMissingRequiredFields(invitation, eventKind, eventTypeConfig);
    if (missingFields.length) return json({ error: "발행을 위해 필요한 정보를 확인해 주세요.", missingFields }, 400);
  }
  if (invitation.notice?.imagePath && !isNoticeImagePath(invitation.notice.imagePath, user.id, existing?.id)) return json({ error: "공지 이미지 경로가 올바르지 않아요." }, 400);
  // Reserved HERO photos are scoped to the saved event, never to a client-supplied ID.
  const heroSlotPhotos = invitation.heroSlotPhotos;
  if (heroSlotPhotos !== undefined) {
    if (!heroSlotPhotos || typeof heroSlotPhotos !== "object" || Array.isArray(heroSlotPhotos) || Object.keys(heroSlotPhotos).length > 30) return json({error:"HERO 사진 정보가 올바르지 않아요."},400);
    const expectedPrefix = supabase.storage.from("invitation-photos").getPublicUrl(`${user.id}/`).data.publicUrl;
    for (const [slotId, photoUrl] of Object.entries(heroSlotPhotos)) {
      if (!/^[a-zA-Z0-9_-]{1,80}$/.test(slotId) || typeof photoUrl !== "string" || (photoUrl && !isHeroSlotPhotoUrl(photoUrl, expectedPrefix, existing?.id))) return json({error:"HERO 사진 소유권 또는 형식이 올바르지 않아요."},400);
    }
  }
  if (isEventReadOnly(existing)) return json({ error: "행사가 종료되어 초대장을 수정할 수 없어요." }, 409);
  if (invitation.heroDecorOverrides !== undefined) {
    const status = await validateHeroDecorSave(supabase, {
      input: invitation.heroDecorOverrides, previous: existing?.settings?.heroDecorOverrides,
      origin: process.env.NEXT_PUBLIC_SUPABASE_URL, ownerId: user.id, eventId: existing?.id,
    });
    if (status) return json({ error: status === 503 ? "HERO 장식의 저장 정보를 확인하지 못했어요." :
      "HERO 장식 설정 또는 이미지가 유효하지 않아요. 선택한 디자인과 이미지를 확인해 주세요." }, status);
  }
  if (existing?.retention_v2 && ["published", "suspended"].includes(existing.status) && startsAt && new Date(startsAt).getTime() <= Date.now()) return json({ error: "발행된 초대장의 행사 날짜를 과거 또는 현재 시각으로 변경할 수 없어요." }, 409);
  if (heroPresetId) { const { data: hero, error: heroError } = await supabase.from("hero_presets").select("id,status,is_visible").eq("id", heroPresetId).maybeSingle(); if (heroError) return json({ error: "선택한 Hero를 확인하지 못했어요." }, 500); if (!hero) return json({ error: "선택한 Hero를 찾지 못했어요." }, 409); if (!existing && (hero.status !== "on_sale" || !hero.is_visible)) { const { data: linked, error: linkedError } = await supabase.from("completed_templates").select("id").eq("hero_preset_id", heroPresetId).eq("is_visible", true).limit(1); if (linkedError || !linked?.length) return json({ error: "현재 사용할 수 없는 Hero예요." }, 409); } }

  // Published invitations must never be overwritten by an uninitialized editor state.
  // Validate the complete incoming editor payload before allowing a published save.
  if (existing?.status === "published") {
    const publishedKind = invitation.eventKind || existing.kind || "wedding";
    const publishedEventTypeConfig = await getEventTypeConfig(supabase, publishedKind);
    const missingFields = getAllMissingRequiredFields(invitation, publishedKind, publishedEventTypeConfig);
    if (missingFields.length) {
      return json({
        error: "발행된 초대장의 필수 정보가 비어 있어 저장을 중단했어요. 새로고침 후 다시 확인해 주세요.",
        missingFields,
      }, 409);
    }
  }

  let templateVersionId = existing?.template_version_id || null;
  if (templateId) {
    const { data: templates, error: templateError } = await supabase.from("templates").select("id,status,is_visible,is_active,current_sale_version_id").eq("id", templateId).limit(1);
    if (templateError) return json({ error: "템플릿을 확인하지 못했어요." }, 500);
    if (!templates?.[0]) return json({ error: "선택한 템플릿을 찾지 못했어요." }, 400);
    const shouldPinCurrentVersion = !existing || existing.template_id !== templateId || templateSelectionChanged;
    if (shouldPinCurrentVersion) {
      if (templates[0].status !== "on_sale" || !templates[0].is_visible) return json({ error: "현재 사용할 수 없는 본문 테마예요." }, 409);
      templateVersionId = templates[0].current_sale_version_id || null;
      if (!templateVersionId) {
        // A template in use can be Draft-only; pin that saved config for
        // compatibility with existing event/public render paths.
        const { data: draft, error: draftError } = await supabase.from("template_versions")
          .select("id").eq("template_id", templateId).eq("status", "draft")
          .order("version", { ascending: false }).limit(1).maybeSingle();
        if (draftError) return json({ error: "템플릿 디자인 버전을 확인하지 못했어요." }, 500);
        if (!draft) return json({ error: "저장된 템플릿 디자인이 없어요." }, 409);
        templateVersionId = draft.id;
      }
    }
  } else if (hasTemplateId) {
    templateVersionId = null;
  }

  const retentionDates = (publish && existing?.status === "paid") || existing?.retention_v2
    ? calculateRetentionDates(startsAt)
    : null;
  if (publish && existing?.status === "paid" && !retentionDates) return json({ error: "행사 날짜와 시간을 확인해 주세요." }, 400);

  const event = {
    ...(retentionDates || {}),
    kind: eventKind,
    ...(hasTemplateId ? { template_id: templateId, template_version_id: templateVersionId } : {}),
    ...(hasHeroPresetId ? { hero_preset_id: heroPresetId } : {}),
    title: getInvitationTitle(invitation, eventKind),
    starts_at: startsAt,
    settings: { ...preserveCardShareMetadata(invitation, existing?.settings), ...(invitation.heroDecorOverrides === undefined && existing?.settings?.heroDecorOverrides !== undefined ? { heroDecorOverrides: existing.settings.heroDecorOverrides } : {}), ...(invitation.heroLayerOverridesPresetId === undefined && existing?.settings?.heroLayerOverridesPresetId !== undefined ? { heroLayerOverridesPresetId: existing.settings.heroLayerOverridesPresetId } : {}), ...(invitation.heroLayerOverrides === undefined && existing?.settings?.heroLayerOverridesPresetId && existing.settings.heroLayerOverrides !== undefined ? { heroLayerOverrides: existing.settings.heroLayerOverrides } : {}), ...(invitation.heroEnglishNames !== undefined || existing?.settings?.heroEnglishNames !== undefined ? { heroEnglishNames: normalizeHeroEnglishNames(invitation.heroEnglishNames ?? existing?.settings?.heroEnglishNames) } : {}), ...(invitation.heroBoundTextOverrides !== undefined || existing?.settings?.heroBoundTextOverrides !== undefined ? { heroBoundTextOverrides: normalizeHeroBoundOverrides(invitation.heroBoundTextOverrides ?? existing?.settings?.heroBoundTextOverrides) } : {}), ...(invitation.heroPhotoSaturationOverrides === undefined && existing?.settings?.heroPhotoSaturationOverrides !== undefined ? { heroPhotoSaturationOverrides: existing.settings.heroPhotoSaturationOverrides } : {}), ...(eventKind === "first_birthday" ? { timelineMovingClipart: normalizeTimelineClipart(invitation.timelineMovingClipart === undefined ? existing?.settings?.timelineMovingClipart : invitation.timelineMovingClipart) } : {}), heroPhotoGrayscaleOverrides: invitation.heroPhotoGrayscaleOverrides === undefined ? (existing?.settings?.heroPhotoGrayscaleOverrides || {}) : invitation.heroPhotoGrayscaleOverrides, ...(eventKind === "wedding" ? { coupleIntro: normalizeCoupleIntro(invitation.coupleIntro === undefined ? existing?.settings?.coupleIntro : invitation.coupleIntro), loveStory: normalizeLoveStory(invitation.loveStory === undefined ? existing?.settings?.loveStory : invitation.loveStory) } : {}), rsvpOptions: { mealEnabled: (invitation.rsvpOptions === undefined ? existing?.settings?.rsvpOptions?.mealEnabled : invitation.rsvpOptions?.mealEnabled) === true, shuttleBusEnabled: (invitation.rsvpOptions === undefined ? existing?.settings?.rsvpOptions?.shuttleBusEnabled : invitation.rsvpOptions?.shuttleBusEnabled) === true }, program: normalizeProgram(invitation.program === undefined ? existing?.settings?.program : invitation.program), ...(invitation.programInitialized === undefined && existing?.settings?.programInitialized !== undefined ? { programInitialized: existing.settings.programInitialized } : {}), ...(invitation.programDefaultTemplateKey === undefined && existing?.settings?.programDefaultTemplateKey !== undefined ? { programDefaultTemplateKey: existing.settings.programDefaultTemplateKey } : {}), notice: prepareNoticeForSave(invitation.notice, existing?.settings?.notice) },
  };

  if (publish && !existing) return json({ error: "초대장을 먼저 임시 저장해 주세요." }, 409);
  if (publish && !["draft", "paid", "published"].includes(existing.status)) return json({ error: "현재 상태에서는 초대장을 발행할 수 없어요." }, 409);
  // First publication consumes a credit and publishes atomically in PostgreSQL.
  if (publish && existing.status !== "published") {
    if (!startsAt || new Date(startsAt).getTime() <= Date.now()) {
      return json({ error: "행사 날짜와 시간이 이미 지났어요. 미래 날짜와 시간으로 변경한 후 발행해 주세요.", code: "PAST_EVENT_DATE" }, 400);
    }
    const dates = calculateRetentionDates(startsAt);
    if (!dates) return json({ error: "행사 날짜와 시간을 확인해 주세요." }, 400);
    const { data: result, error: publishError } = await supabase.rpc("credit_publish_invitation", {
      p_user: user.id, p_slug: slug, p_expected_updated_at: existing.updated_at,
      p_event: { ...event, ...dates },
    });
    if (publishError) {
      if (publishError.message?.includes("NO_CREDITS")) return json({ error: "이용권이 부족해요. 관리자에게 지급받거나 구매 준비 중 안내를 확인해 주세요.", code: "NO_CREDITS" }, 409);
      if (publishError.message?.includes("STALE_EVENT")) return json({ error: "초대장 정보가 변경되었어요. 다시 확인해 주세요." }, 409);
      console.error("[POST /api/events] Credit publication failed", { code: publishError.code });
      return json({ error: "이용권 발행을 완료하지 못했어요." }, 503);
    }
    return json({ slug, status: result.status, revision: result.revision });
  }
  const publishedEvent = event;
  const saveQuery = existing
    ? supabase.from("events").update(publishedEvent).eq("slug", slug).eq("owner_id", user.id).eq("updated_at", existing.updated_at)
    : supabase.from("events").insert({ ...event, owner_id: user.id, status: "draft", slug });
  const { data: saved, error: saveError } = await saveQuery.select("status,updated_at").maybeSingle();

  if (saveError) {
    // Database messages can include input values. Log only known fixed messages.
    const safeMessages = [
      "Storage object path is fenced",
      "EVENT_EDIT_CLOSED",
      "EVENT_DATE_MUST_BE_FUTURE",
      "EVENT_PUBLICATION_CANNOT_BE_RESET",
    ];
    console.error("[POST /api/events] Save failed", {
      operation: publish ? "PUBLISH" : existing ? "UPDATE" : "INSERT",
      code: typeof saveError.code === "string" && /^[0-9A-Z]{5}$/.test(saveError.code)
        ? saveError.code
        : null,
      message: safeMessages.includes(saveError.message) ? saveError.message : "[redacted]",
    });
    return json({ error: "초대장을 저장하지 못했어요." }, 500);
  }
  if (!saved && publish) {
    const { data: current } = await supabase.from("events").select("status,published_at,service_started_at,updated_at").eq("slug", slug).eq("owner_id", user.id).maybeSingle();
    if (current?.status === "published") return json({ slug, status: current.status, revision: current.updated_at, publishedAt: current.published_at, serviceStartedAt: current.service_started_at });
  }
  if (!saved) return json({ error: "초대장 상태가 변경되었어요. 새로고침 후 다시 시도해 주세요." }, 409);
  return json({ slug, status: saved.status, revision: saved.updated_at });
}
export async function DELETE(request) {
  const auth = await getAuthenticatedClient(request);
  if (auth.error) return json({ error: auth.error }, auth.status);
  const consentError = await requireConsent(auth);
  if (consentError) return json({ error: consentError.error, consentRequired: Boolean(consentError.consentRequired) }, consentError.status);
  const slug = new URL(request.url).searchParams.get("slug");
  if (!slugPattern.test(slug || "")) return json({ error: "초대장 정보가 올바르지 않아요." }, 400);

  const { supabase, user } = auth;
  const { data: event, error: lookupError } = await supabase.from("events")
    .select("id,owner_id,status,updated_at").eq("slug", slug).maybeSingle();
  if (lookupError) return json({ error: "초대장을 확인하지 못했어요." }, 500);
  if (!event) return json({ error: "초대장을 찾지 못했어요." }, 404);
  if (event.owner_id !== user.id) return json({ error: "다른 계정의 초대장은 삭제할 수 없어요." }, 403);
  if (!["draft", "suspended", "published", "paid"].includes(event.status)) return json({ error: "현재 상태에서는 초대장을 삭제할 수 없어요." }, 409);

  const serviceUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceUrl || !serviceKey) return json({ error: "안전한 삭제 서비스를 사용할 수 없어요." }, 503);
  const serviceDb = createClient(serviceUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, {
      ...init, signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(3000)]) : AbortSignal.timeout(3000),
    }) },
  });
  const { data: cleanup, error: deleteError } = await serviceDb.rpc("delete_invitation_and_queue_storage", {
    p_event: event.id,
    p_owner: user.id,
    p_expected_updated_at: event.updated_at,
  });
  if (deleteError) {
    console.error("Atomic invitation deletion failed", { code: deleteError.code });
    return json({ error: "초대장 삭제와 파일 정리 예약을 완료하지 못했어요." }, 503);
  }
  if (!cleanup) return json({ error: "초대장 상태가 변경되었어요. 새로고침 후 다시 시도해 주세요." }, 409);

  let photoCleanupStatus = null;
  if (cleanup.photo_only === true) {
    try {
      const result = await runScopedStorageCleanup(serviceDb, event.id, { deadline: Date.now() + 20000 });
      photoCleanupStatus = result.photoCleanup?.[0]?.status;
    } catch {
      console.warn("Immediate invitation photo cleanup unconfirmed");
    }
  }
  return json({
    deleted: true, slug,
    cleanupPending: cleanup.photo_only === true
      ? !["verified_zero", "no_photos"].includes(photoCleanupStatus)
      : cleanup.queued > 0 || cleanup.held > 0,
    cleanupQueued: cleanup.queued > 0,
    cleanupHeld: cleanup.held,
  });
}
