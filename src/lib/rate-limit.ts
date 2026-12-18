import { createHmac } from "node:crypto";
import type { NextRequest } from "next/server";
import { getMasterKeyBuffer } from "@/lib/crypto/master-key";

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateLimitBucket>();
export const MAX_RATE_LIMIT_BUCKETS = 10_000;

function pruneExpired(now: number): void {
  if (buckets.size < MAX_RATE_LIMIT_BUCKETS) return;
  for (const [key, entry] of buckets.entries()) {
    if (entry.resetAt <= now) {
      buckets.delete(key);
    }
  }
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  retryAfterSec: number;
}

export interface RateLimitObjectParams {
  namespace: string;
  key: string;
  limit: number;
  windowMs: number;
  now?: number;
}

/**
 * Lightweight sliding-window rate limiter keyed by endpoint + client identifier.
 * Strictly bounds memory to MAX_RATE_LIMIT_BUCKETS via expired-entry pruning
 * followed by oldest-entry eviction.
 */
export function checkRateLimit(params: RateLimitObjectParams): RateLimitResult;
export function checkRateLimit(
  key: string,
  options: { limit: number; windowMs: number },
  now?: number
): RateLimitResult;
export function checkRateLimit(
  keyOrParams: string | RateLimitObjectParams,
  options?: { limit: number; windowMs: number },
  nowArg?: number
): RateLimitResult {
  const bucketKey =
    typeof keyOrParams === "string"
      ? keyOrParams
      : `${keyOrParams.namespace}:${keyOrParams.key}`;
  const limit =
    typeof keyOrParams === "string" ? options!.limit : keyOrParams.limit;
  const windowMs =
    typeof keyOrParams === "string" ? options!.windowMs : keyOrParams.windowMs;
  const now =
    typeof keyOrParams === "string"
      ? (nowArg ?? Date.now())
      : (keyOrParams.now ?? Date.now());

  pruneExpired(now);
  const existing = buckets.get(bucketKey);
  if (!existing || existing.resetAt <= now) {
    if (!existing && buckets.size >= MAX_RATE_LIMIT_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey !== undefined) {
        buckets.delete(oldestKey);
      }
    }
    buckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    const retry = Math.ceil(windowMs / 1000);
    return {
      allowed: true,
      remaining: Math.max(0, limit - 1),
      retryAfterSeconds: retry,
      retryAfterSec: retry,
    };
  }

  if (existing.count >= limit) {
    const retry = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: retry,
      retryAfterSec: retry,
    };
  }

  existing.count += 1;
  const retry = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
  return {
    allowed: true,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSeconds: retry,
    retryAfterSec: retry,
  };
}

/** Clears in-memory rate-limit buckets (for deterministic unit tests). */
export function resetRateLimitBuckets(): void {
  buckets.clear();
}

/** Returns current in-memory bucket count (for testing bounded eviction). */
export function getRateLimitBucketCount(): number {
  return buckets.size;
}

/**
 * Extracts the trusted client IP behind our reverse proxy (Caddy/Nginx).
 * Prefers X-Real-IP (overwritten by the proxy from $remote_addr), trusts
 * CF-Connecting-IP only when TRUST_CF_CONNECTING_IP=true, and falls back to
 * the rightmost X-Forwarded-For hop (added by our proxy) — never the leftmost
 * client-spoofable entry.
 */
export function getTrustedClientIp(
  request: NextRequest | Request
): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  if (process.env.TRUST_CF_CONNECTING_IP === "true") {
    const cfIp = request.headers.get("cf-connecting-ip")?.trim();
    if (cfIp) return cfIp;
  }

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const hops = forwarded
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (hops.length > 0) {
      return hops[hops.length - 1];
    }
  }

  return "unknown";
}

/**
 * Computes a domain-separated HMAC-SHA256 hash of a client IP keyed by
 * CARTLY_MASTER_KEY (eliminating static-salt reversibility).
 */
export function hashTrustedIp(ip: string): string {
  return createHmac("sha256", getMasterKeyBuffer())
    .update(`cartly-ip-hash-v1:${ip.trim().toLowerCase()}`)
    .digest("hex");
}
