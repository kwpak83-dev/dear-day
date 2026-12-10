import { createHmac } from "node:crypto";

export function recipientKeys(name, phone, secret = process.env.SMARTSTORE_RECIPIENT_HMAC_KEY) {
  const missing = { recipientKey: null, recipientPhoneKey: null };
  if (!secret || Buffer.byteLength(secret) < 32) throw Error("SMARTSTORE_IDENTITY_CONFIG");
  if (typeof name !== "string" || typeof phone !== "string" ||
      /[*•●]/.test(name) || !/^[+0-9\s().-]+$/.test(phone)) return missing;
  const normalizedName = name.normalize("NFKC").trim().replace(/\s+/g, " ");
  const number = phone.replace(/\D/g, "").replace(/^0082/, "82").replace(/^82(?:0)?/, "0");
  if (!normalizedName || normalizedName.length > 100 || !/^01[016789]\d{7,8}$/.test(number)) return missing;
  return {
    recipientKey: createHmac("sha256", secret).update(JSON.stringify([normalizedName, number])).digest("hex"),
    recipientPhoneKey: createHmac("sha256", secret).update("smartstore-recipient-phone:" + number).digest("hex"),
  };
}

export const recipientKey = (name, phone, secret) => recipientKeys(name, phone, secret).recipientKey;

export async function recordNaverRecipient(db, userId, profile) {
  const keys = recipientKeys(profile.name, profile.mobile);
  const result = await db.rpc("smartstore_record_recipient", {
    p_user: userId, p_key: keys.recipientKey, p_phone_key: keys.recipientPhoneKey,
  });
  if (result.error) throw Error("SMARTSTORE_IDENTITY_WRITE");
  const match = await db.rpc("smartstore_reconcile_recipient", { p_user: userId });
  if (match.error) throw Error("SMARTSTORE_IDENTITY_RECONCILE");
}

