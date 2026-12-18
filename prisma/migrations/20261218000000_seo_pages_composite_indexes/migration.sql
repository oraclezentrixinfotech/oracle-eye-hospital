-- Composite indexes to optimize SEO Pages list default sorting and published reference lookups
CREATE INDEX IF NOT EXISTS idx_seo_pages_created_at_id_desc ON seo_pages(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_seo_pages_status_h1_title ON seo_pages(status, h1_title);
