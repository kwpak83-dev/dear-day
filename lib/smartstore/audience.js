export const publicSmartstore = () => process.env.SMARTSTORE_PUBLIC_ENABLED === "true";
export const listedTester = id => Boolean(id) &&
  (process.env.DEARDAY_SMARTSTORE_TEST_USER_IDS || "").split(",").map(value => value.trim()).includes(id);
export const smartstoreAllowed = id => Boolean(id) && (publicSmartstore() || listedTester(id));
