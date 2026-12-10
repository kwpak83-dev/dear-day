export function productUrl(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" && ["smartstore.naver.com", "brand.naver.com"].includes(url.host) &&
        !url.username && !url.password && /^\/[^/]+\/products\/\d+\/?$/.test(url.pathname)) return url.href;
  } catch {}
  return null;
}

