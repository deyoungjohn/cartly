import { createHmac } from "node:crypto";
import type { NextRequest } from "next/server";
import { getMasterKeyBuffer } from "@/lib/crypto/master-key";

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const namespaceBuckets = new Map<string, Map<string, RateLimitBucket>>();
export const MAX_RATE_LIMIT_BUCKETS = 10_000;
export const MAX_BUCKETS_PER_NAMESPACE = 2_000;
const PRUNE_INTERVAL_MS = 30_000;

let totalBuckets = 0;
let lastPruneAt = 0;

function pruneExpired(now: number, force = false): void {
  if (!force && now - lastPruneAt < PRUNE_INTERVAL_MS) return;
  lastPruneAt = now;
  for (const [ns, map] of namespaceBuckets.entries()) {
    for (const [key, entry] of map.entries()) {
      if (entry.resetAt <= now) {
        map.delete(key);
        totalBuckets = Math.max(0, totalBuckets - 1);
      }
    }
    if (map.size === 0) {
      namespaceBuckets.delete(ns);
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
 * Lightweight sliding-window rate limiter partitioned by namespace so floods in
 * one namespace (e.g., distinct emails) cannot evict active per-IP or payout
 * buckets in another namespace. Throttles expired-entry scans to avoid O(N)
 * work on every call under saturation.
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
  const namespace =
    typeof keyOrParams === "string"
      ? (keyOrParams.includes(":")
          ? keyOrParams.slice(0, keyOrParams.lastIndexOf(":"))
          : "default")
      : keyOrParams.namespace;
  const key =
    typeof keyOrParams === "string"
      ? (keyOrParams.includes(":")
          ? keyOrParams.slice(keyOrParams.lastIndexOf(":") + 1)
          : keyOrParams)
      : keyOrParams.key;
  const limit =
    typeof keyOrParams === "string" ? options!.limit : keyOrParams.limit;
  const windowMs =
    typeof keyOrParams === "string" ? options!.windowMs : keyOrParams.windowMs;
  const now =
    typeof keyOrParams === "string"
      ? (nowArg ?? Date.now())
      : (keyOrParams.now ?? Date.now());

  if (totalBuckets >= MAX_RATE_LIMIT_BUCKETS) {
    pruneExpired(now);
  }

  let map = namespaceBuckets.get(namespace);
  if (!map) {
    map = new Map<string, RateLimitBucket>();
    namespaceBuckets.set(namespace, map);
  }

  const existing = map.get(key);
  if (!existing || existing.resetAt <= now) {
    if (!existing) {
      // Enforce per-namespace isolation cap first so one namespace cannot evict others
      if (map.size >= MAX_BUCKETS_PER_NAMESPACE) {
        const oldestKey = map.keys().next().value;
        if (oldestKey !== undefined) {
          map.delete(oldestKey);
          totalBuckets = Math.max(0, totalBuckets - 1);
        }
      }
      // Enforce global memory cap across namespaces by evicting from the largest namespace
      if (totalBuckets >= MAX_RATE_LIMIT_BUCKETS) {
        let largestMap: Map<string, RateLimitBucket> | null = null;
        for (const candidate of namespaceBuckets.values()) {
          if (!largestMap || candidate.size > largestMap.size) {
            largestMap = candidate;
          }
        }
        if (largestMap && largestMap.size > 0) {
          const oldestKey = largestMap.keys().next().value;
          if (oldestKey !== undefined) {
            largestMap.delete(oldestKey);
            totalBuckets = Math.max(0, totalBuckets - 1);
          }
        }
      }
      totalBuckets += 1;
    }
    map.set(key, { count: 1, resetAt: now + windowMs });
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
  namespaceBuckets.clear();
  totalBuckets = 0;
  lastPruneAt = 0;
}

/** Returns current in-memory bucket count (for testing bounded eviction). */
export function getRateLimitBucketCount(): number {
  return totalBuckets;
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
