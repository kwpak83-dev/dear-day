export const SMARTSTORE_EVENT_KINDS = [
  ["wedding", "결혼식"], ["first_birthday", "돌잔치"], ["birthday", "생일"],
  ["milestone_birthday", "환갑·칠순·팔순"], ["gathering", "모임·행사"], ["opening", "개업·오픈"],
];

const validKinds = new Set(SMARTSTORE_EVENT_KINDS.map(([kind]) => kind));

export function productEventKinds(product) {
  return Array.isArray(product?.event_kinds) ? product.event_kinds
    : validKinds.has(product?.event_kind) ? [product.event_kind] : [];
}

export function validProductEventKinds(kinds) {
  return Array.isArray(kinds) && kinds.length > 0 && kinds.length <= validKinds.size &&
    kinds.every(kind => validKinds.has(kind)) && new Set(kinds).size === kinds.length;
}

export function selectPurchaseProduct(products, kind) {
  // The caller only supplies active products, ordered by channel ID.
  return products.find(product => productEventKinds(product).includes(kind)) ||
    (products.length === 1 ? products[0] : products.find(product => productEventKinds(product).includes("wedding")));
}
