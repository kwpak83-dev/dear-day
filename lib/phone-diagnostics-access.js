import { createHmac, timingSafeEqual } from "node:crypto";

export const diagnosticAccessCookie = "dd-phone-diagnostics-access";

export function diagnosticSecret() {
  const secret = process.env.DEARDAY_PHONE_DIAGNOSTICS_CODE;
  return process.env.DEARDAY_PHONE_DIAGNOSTICS === "true" && secret?.length >= 32 ? secret : null;
}

export function equalDiagnosticValue(expected, actual) {
  if (typeof actual !== "string") return false;
  const left = Buffer.from(expected);
  const right = Buffer.from(actual);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function signDiagnosticAccess(secret, expires) {
  return expires + "." + createHmac("sha256", secret).update("dearday-phone-diagnostics:" + expires).digest("hex");
}

export function hasDiagnosticAccess(request) {
  const secret = diagnosticSecret();
  if (!secret) return false;
  const value = request.cookies?.get(diagnosticAccessCookie)?.value;
  if (!value || !/^\d{13}\.[a-f0-9]{64}$/.test(value)) return false;
  const expires = Number(value.split(".")[0]);
  return expires > Date.now() && equalDiagnosticValue(signDiagnosticAccess(secret, expires), value);
}
