const store = {
  directoryCache: null,
  directoryCacheExpiresAt: 0,
  staticLinksCache: null,
  staticLinksCacheExpiresAt: 0,
  staticParagraphSourcesCache: null,
  staticParagraphSourcesExpiresAt: 0,
  topicClustersStoreCache: null,
  topicClustersStoreExpiresAt: 0,
  blogLinksCache: null,
  publicCrawlCacheMemory: null,
};

export function getOrphanCacheStore() {
  return store;
}

export function invalidateOrphanDirectoryCache() {
  store.directoryCache = null;
  store.directoryCacheExpiresAt = 0;
  store.blogLinksCache = null;
  store.publicCrawlCacheMemory = null;
  store.topicClustersStoreCache = null;
  store.topicClustersStoreExpiresAt = 0;
}
