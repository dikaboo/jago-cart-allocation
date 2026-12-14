import crypto from "node:crypto";

/**
 * Constant-time Bearer token comparison using SHA-256 digests so token length
 * differences never throw or leak timing information.
 */
export function isValidBearerSecret(authorizationHeader: string | null, expectedSecret: string | undefined): boolean {
  if (!authorizationHeader || !expectedSecret) return false;
  const expectedHeader = `Bearer ${expectedSecret}`;
  const a = crypto.createHash("sha256").update(authorizationHeader, "utf8").digest();
  const b = crypto.createHash("sha256").update(expectedHeader, "utf8").digest();
  return crypto.timingSafeEqual(a, b);
}
