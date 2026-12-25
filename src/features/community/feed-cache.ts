type CachedPost = { id: string };

let cache: CachedPost[] | null = null;
let cacheAt = 0;
let cacheShop: string | null | undefined;

/** Reuse the last Moments fetch for this shop for one minute (v1.0.58). */
export const FEED_REUSE_MS = 60_000;

export function communityFeedFresh(shopId: string | null, now = Date.now()) {
  return cache !== null && cacheShop === shopId && now - cacheAt < FEED_REUSE_MS;
}

export function rememberCommunityFeed<T extends CachedPost>(posts: T[], shopId: string | null, now = Date.now()) {
  cache = posts;
  cacheAt = now;
  cacheShop = shopId;
}

export function peekCommunityFeed() {
  return cache;
}

export function _resetCommunityFeedCache() {
  cache = null;
  cacheAt = 0;
  cacheShop = undefined;
}
