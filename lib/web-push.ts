import crypto from "node:crypto";

export type PushSubscriptionTarget = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

export type PushMessagePayload = {
  title: string;
  body: string;
  tag?: string;
  url?: string;
};

export type VapidConfig = {
  publicKey: string;
  privateKey: string;
  subject: string;
};

const EXACT_PUSH_HOSTS = new Set([
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  "push.services.mozilla.com",
]);

const SUFFIX_PUSH_HOSTS = [
  ".push.apple.com",
  ".notify.windows.com",
  ".push.samsungosp.com",
  ".push.services.mozilla.com",
];

/**
 * Validates that a Web Push subscription endpoint belongs to a known official
 * browser push service over HTTPS on the default port (prevents Blind SSRF).
 */
export function isAllowedPushEndpoint(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== "443") return false;

    const host = parsed.hostname.toLowerCase();
    if (EXACT_PUSH_HOSTS.has(host)) return true;
    return SUFFIX_PUSH_HOSTS.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
  } catch {
    return false;
  }
}

export function getVapidConfig(): VapidConfig | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = (process.env.VAPID_SUBJECT?.trim() || "mailto:admin@jagocoffee.com");

  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject };
}

/**
 * Generates an ES256 VAPID JWT (RFC 8292) for the target push service origin.
 */
export function createVapidAuthorizationHeader(
  endpoint: string,
  vapid: VapidConfig,
  nowMs = Date.now(),
): string {
  const origin = new URL(endpoint).origin;
  const pubBytes = Buffer.from(vapid.publicKey, "base64url");
  const privBytes = Buffer.from(vapid.privateKey, "base64url");

  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error("INVALID_VAPID_PUBLIC_KEY");
  }
  if (privBytes.length !== 32) {
    throw new Error("INVALID_VAPID_PRIVATE_KEY");
  }

  const x = pubBytes.subarray(1, 33).toString("base64url");
  const y = pubBytes.subarray(33, 65).toString("base64url");
  const d = privBytes.toString("base64url");

  const privateKeyObj = crypto.createPrivateKey({
    key: { kty: "EC", crv: "P-256", x, y, d },
    format: "jwk",
  });

  const header = Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })).toString("base64url");
  const exp = Math.floor(nowMs / 1000) + 12 * 3600;
  const payload = Buffer.from(
    JSON.stringify({ aud: origin, exp, sub: vapid.subject }),
  ).toString("base64url");

  const signingInput = `${header}.${payload}`;
  const signature = crypto
    .sign("sha256", Buffer.from(signingInput), {
      key: privateKeyObj,
      dsaEncoding: "ieee-p1363",
    })
    .toString("base64url");

  return `vapid t=${signingInput}.${signature}, k=${vapid.publicKey}`;
}

/**
 * Encrypts a JSON payload using Web Push Encryption RFC 8291 (`aes128gcm`).
 */
export function encryptWebPushPayload(
  plaintext: Buffer,
  uaPublicBase64Url: string,
  uaAuthBase64Url: string,
): Buffer {
  const uaPublic = Buffer.from(uaPublicBase64Url, "base64url");
  const uaAuth = Buffer.from(uaAuthBase64Url, "base64url");

  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error("INVALID_SUBSCRIBER_P256DH");
  }
  if (uaAuth.length !== 16) {
    throw new Error("INVALID_SUBSCRIBER_AUTH");
  }

  const asEcdh = crypto.createECDH("prime256v1");
  const asPublic = asEcdh.generateKeys();
  const ecdhSecret = asEcdh.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "utf8"),
    uaPublic,
    asPublic,
  ]);

  const ikm = Buffer.from(
    crypto.hkdfSync("sha256", ecdhSecret, uaAuth, keyInfo, 32),
  );

  const salt = crypto.randomBytes(16);
  const cekInfo = Buffer.from("Content-Encoding: aes128gcm\0", "utf8");
  const nonceInfo = Buffer.from("Content-Encoding: nonce\0", "utf8");

  const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, cekInfo, 16));
  const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, nonceInfo, 12));

  // Single final record delimiter 0x02 per RFC 8188 / RFC 8291
  const paddedPlaintext = Buffer.concat([plaintext, Buffer.from([0x02])]);

  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(paddedPlaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  // RFC 8188 header: salt (16) || rs (uint32BE = 4096) || idlen (uint8 = 65) || keyid (65)
  const rsBuf = Buffer.alloc(4);
  rsBuf.writeUInt32BE(4096, 0);
  const idLenBuf = Buffer.from([asPublic.length]);

  return Buffer.concat([salt, rsBuf, idLenBuf, asPublic, ciphertext, authTag]);
}

export type SendPushResult =
  | { ok: true; status: number }
  | { ok: false; status: number; expired: boolean; error: string };

export async function sendWebPushNotification(
  target: PushSubscriptionTarget,
  message: PushMessagePayload,
  vapid: VapidConfig,
): Promise<SendPushResult> {
  if (!isAllowedPushEndpoint(target.endpoint)) {
    return {
      ok: false,
      status: 0,
      expired: true,
      error: "Disallowed push endpoint host",
    };
  }

  try {
    const bodyBytes = encryptWebPushPayload(
      Buffer.from(JSON.stringify(message), "utf8"),
      target.p256dh,
      target.auth,
    );
    const authorization = createVapidAuthorizationHeader(target.endpoint, vapid);

    const response = await fetch(target.endpoint, {
      method: "POST",
      headers: {
        Authorization: authorization,
        "Content-Type": "application/octet-stream",
        "Content-Encoding": "aes128gcm",
        "Content-Length": String(bodyBytes.byteLength),
        TTL: "300",
        Urgency: "high",
      },
      body: new Uint8Array(bodyBytes),
      signal: AbortSignal.timeout(6_000),
    });

    if (response.ok) {
      return { ok: true, status: response.status };
    }

    const expired = response.status === 404 || response.status === 410;
    return {
      ok: false,
      status: response.status,
      expired,
      error: `Push service returned HTTP ${response.status}`,
    };
  } catch (cause) {
    return {
      ok: false,
      status: 0,
      expired: false,
      error: cause instanceof Error ? cause.message : "Push request failed",
    };
  }
}

/**
 * Dispatches Web Push notifications in bounded concurrency chunks (default 20)
 * so depot-wide broadcasts never saturate outbound sockets or CPU.
 */
export async function sendWebPushBatch<T extends PushSubscriptionTarget & { id: string }>(
  targets: T[],
  message: PushMessagePayload,
  vapid: VapidConfig,
  batchSize = 20,
): Promise<{ sentCount: number; expiredIds: string[] }> {
  let sentCount = 0;
  const expiredIds: string[] = [];

  for (let i = 0; i < targets.length; i += batchSize) {
    const chunk = targets.slice(i, i + batchSize);
    const results = await Promise.all(
      chunk.map(async (sub) => {
        const res = await sendWebPushNotification(
          { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
          message,
          vapid,
        );
        if (!res.ok && res.expired) expiredIds.push(sub.id);
        return res.ok;
      }),
    );
    sentCount += results.filter(Boolean).length;
  }

  return { sentCount, expiredIds };
}
