"use client";

const CACHE_TTL_MS = 2 * 60 * 1000; // 2 minutes

let cachedEntry = null;
let inFlightPromise = null;
let cacheVersion = 0;

/**
 * Returns cached SEO references if still fresh, otherwise null.
 */
export function getCachedSeoReferences() {
  if (!cachedEntry) return null;
  if (Date.now() - cachedEntry.fetchedAt > CACHE_TTL_MS) {
    cachedEntry = null;
    return null;
  }
  return cachedEntry.data;
}

/**
 * Fetches SEO reference data (active doctors + published pages) with
 * in-flight deduplication and short-lived client-side caching.
 */
export async function fetchSeoReferences({ force = false } = {}) {
  if (!force) {
    const fresh = getCachedSeoReferences();
    if (fresh) return fresh;
    if (inFlightPromise) return inFlightPromise;
  }

  const requestVersion = cacheVersion;
  const promise = (async () => {
    const res = await fetch("/api/admin/seo-pages/references", {
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || "Failed to load SEO references.");
    }

    const normalized = {
      doctorsList: Array.isArray(data.doctorsList) ? data.doctorsList : [],
      allPages: Array.isArray(data.allPages) ? data.allPages : [],
    };

    // Only commit to cache if no mutation invalidated the cache mid-flight.
    if (requestVersion === cacheVersion) {
      cachedEntry = { data: normalized, fetchedAt: Date.now() };
    }
    return normalized;
  })();

  inFlightPromise = promise;
  try {
    return await promise;
  } finally {
    if (inFlightPromise === promise) {
      inFlightPromise = null;
    }
  }
}

/**
 * Invalidates cached SEO references after create/update/delete/status/doctor mutations.
 */
export function invalidateSeoReferencesCache() {
  cacheVersion += 1;
  cachedEntry = null;
  inFlightPromise = null;
}

const LIST_URL_STORAGE_KEY = "seo_pages_last_list_url";

export function saveSeoPagesListUrl(url) {
  try {
    if (typeof window !== "undefined" && url) {
      sessionStorage.setItem(LIST_URL_STORAGE_KEY, url);
    }
  } catch {
    // ignore storage errors
  }
}

export function getSavedSeoPagesListUrl() {
  try {
    if (typeof window !== "undefined") {
      const saved = sessionStorage.getItem(LIST_URL_STORAGE_KEY);
      if (saved && saved.startsWith("/admin/seo-pages")) {
        return saved;
      }
    }
  } catch {
    // ignore storage errors
  }
  return "/admin/seo-pages";
}
