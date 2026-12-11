export const publicSmartstore = () => process.env.SMARTSTORE_PUBLIC_ENABLED === "true";
export const smartstoreAllowed = id => Boolean(id) && (publicSmartstore() ||
  (process.env.DEARDAY_SMARTSTORE_TEST_USER_IDS || "").split(",").map(value => value.trim()).includes(id));
