import { heroDecorOverrides, heroDecorPhotoPath } from "./hero-decor-overrides.mjs";

export async function validateHeroDecorSave(db, { input, previous, origin, ownerId, eventId }) {
  const overrides = heroDecorOverrides(input);
  if (!overrides) return 400;
  const changed = [];
  const paths = new Set();
  for (const [presetId, layers] of Object.entries(overrides)) {
    for (const [id, value] of Object.entries(layers)) {
      const old = previous?.[presetId]?.[id];
      const path = value.url === undefined ? null : heroDecorPhotoPath(value.url, origin, ownerId, eventId);
      if (value.url !== undefined && !path) return 400;
      if (old && Object.keys(old).length === Object.keys(value).length
        && Object.entries(value).every(([key, field]) => old[key] === field)) continue;
      changed.push({ presetId, id });
      if (path && value.url !== old?.url) paths.add(path);
    }
  }
  if (changed.length) {
    const { data, error } = await db.from("hero_presets").select("id,config").in("id", [...new Set(changed.map(item => item.presetId))]);
    if (error || !Array.isArray(data)) return 503;
    const allowed = new Map(data.map(row => [row.id, new Set((Array.isArray(row.config?.decorLayers) ? row.config.decorLayers : [])
      .filter(layer => layer?.userReplaceable === true).map(layer => layer.id))]));
    if (changed.some(({ presetId, id }) => !allowed.get(presetId)?.has(id))) return 409;
  }
  const uploads = [...paths];
  for (let offset = 0; offset < uploads.length; offset += 50) {
    const batch = uploads.slice(offset, offset + 50);
    const { data, error } = await db.from("invitation_upload_reservations").select("storage_path")
      .eq("owner_id", ownerId).eq("event_id", eventId).eq("bucket", "invitation-photos").eq("status", "uploaded").in("storage_path", batch);
    if (error || !Array.isArray(data)) return 503;
    const uploaded = new Set(data.map(row => row.storage_path));
    if (batch.some(path => !uploaded.has(path))) return 409;
  }
  return null;
}
