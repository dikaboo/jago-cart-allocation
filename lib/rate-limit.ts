import { NextResponse } from "next/server";

type BucketEntry = {
  timestamps: number[];
};

// Persistent in-memory store (lives across requests in Node.js VPS / Coolify)
const buckets = new Map<string, BucketEntry>();
let lastPruneAt = 0;

const MAX_BUCKETS = 5_000;

function pruneExpiredBuckets(now: number, maxWindowMs: number) {
  if (now - lastPruneAt < 60_000 && buckets.size < MAX_BUCKETS) return;
  lastPruneAt = now;
  const cutoff = now - maxWindowMs;
  for (const [key, entry] of buckets.entries()) {
    const fresh = entry.timestamps.filter((t) => t > cutoff);
    if (fresh.length === 0) {
      buckets.delete(key);
    } else {
      entry.timestamps = fresh;
    }
  }
}

export function getClientIp(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  return "unknown";
}

export function enforceRateLimit(options: {
  scope: string;
  identifier: string;
  limit: number;
  windowMs: number;
}): NextResponse | null {
  const now = Date.now();
  pruneExpiredBuckets(now, options.windowMs);

  const key = `${options.scope}:${options.identifier}`;
  const cutoff = now - options.windowMs;
  const existing = buckets.get(key);
  const recent = existing ? existing.timestamps.filter((t) => t > cutoff) : [];

  if (recent.length >= options.limit) {
    const oldestInWindow = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldestInWindow + options.windowMs - now) / 1000));
    return NextResponse.json(
      {
        error: `Terlalu banyak permintaan dalam waktu singkat. Coba lagi dalam ${retryAfterSec} detik.`,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(retryAfterSec),
          "Cache-Control": "no-store",
        },
      },
    );
  }

  recent.push(now);
  buckets.set(key, { timestamps: recent });
  return null;
}
