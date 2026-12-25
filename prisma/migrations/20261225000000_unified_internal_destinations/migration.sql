CREATE TABLE internal_destinations (
  id SERIAL PRIMARY KEY,
  canonical_url VARCHAR(500) NOT NULL UNIQUE,
  path VARCHAR(400) NOT NULL UNIQUE,
  slug VARCHAR(300) NOT NULL,
  title VARCHAR(400) NOT NULL,
  keywords TEXT,
  category VARCHAR(32) NOT NULL DEFAULT 'other',
  source_type VARCHAR(32) NOT NULL DEFAULT 'sitemap_only',
  seo_page_id INTEGER UNIQUE REFERENCES seo_pages(id) ON DELETE SET NULL ON UPDATE CASCADE,
  post_id INTEGER,
  doctor_id INTEGER,
  in_sitemap BOOLEAN NOT NULL DEFAULT false,
  in_database BOOLEAN NOT NULL DEFAULT false,
  editable_source BOOLEAN NOT NULL DEFAULT false,
  is_published BOOLEAN NOT NULL DEFAULT true,
  is_indexable BOOLEAN NOT NULL DEFAULT true,
  is_eligible BOOLEAN NOT NULL DEFAULT true,
  needs_review BOOLEAN NOT NULL DEFAULT false,
  review_reason VARCHAR(300),
  validation_status VARCHAR(32) NOT NULL DEFAULT 'verified',
  http_status INTEGER,
  resolved_canonical_url VARCHAR(500),
  last_validated_at TIMESTAMP(3),
  last_synced_at TIMESTAMP(3),
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX internal_destinations_eligible_cat_idx
ON internal_destinations(is_eligible, category);
CREATE INDEX internal_destinations_source_eligible_idx
ON internal_destinations(source_type, is_eligible);
CREATE INDEX internal_destinations_needs_review_idx
ON internal_destinations(needs_review);
CREATE INDEX internal_destinations_title_idx
ON internal_destinations(title);

DROP INDEX IF EXISTS internal_link_rules_keyword_target_key;
ALTER TABLE internal_link_rules ALTER COLUMN target_page_id DROP NOT NULL;
ALTER TABLE internal_link_rules DROP CONSTRAINT IF EXISTS internal_link_rules_target_page_id_fkey;
ALTER TABLE internal_link_rules
  ADD CONSTRAINT internal_link_rules_target_page_id_fkey
  FOREIGN KEY (target_page_id) REFERENCES seo_pages(id) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE internal_link_rules
  ADD COLUMN destination_id INTEGER REFERENCES internal_destinations(id) ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX internal_link_rules_keyword_dest_key
ON internal_link_rules(keyword, destination_id);
CREATE INDEX internal_link_rules_dest_active_idx
ON internal_link_rules(destination_id, active);

ALTER TABLE internal_link_suggestions ALTER COLUMN target_page_id DROP NOT NULL;
ALTER TABLE internal_link_suggestions DROP CONSTRAINT IF EXISTS internal_link_suggestions_target_page_id_fkey;
ALTER TABLE internal_link_suggestions
  ADD CONSTRAINT internal_link_suggestions_target_page_id_fkey
  FOREIGN KEY (target_page_id) REFERENCES seo_pages(id) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE internal_link_suggestions
  ADD COLUMN destination_id INTEGER REFERENCES internal_destinations(id) ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX internal_link_suggestions_dest_status_idx
ON internal_link_suggestions(destination_id, status);

ALTER TABLE internal_link_edges ALTER COLUMN target_page_id DROP NOT NULL;
ALTER TABLE internal_link_edges DROP CONSTRAINT IF EXISTS internal_link_edges_target_page_id_fkey;
ALTER TABLE internal_link_edges
  ADD CONSTRAINT internal_link_edges_target_page_id_fkey
  FOREIGN KEY (target_page_id) REFERENCES seo_pages(id) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE internal_link_edges
  ADD COLUMN destination_id INTEGER REFERENCES internal_destinations(id) ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX internal_link_edges_dest_idx
ON internal_link_edges(destination_id);

ALTER TABLE internal_link_settings
  ADD COLUMN sitemap_url VARCHAR(500) NOT NULL DEFAULT 'https://www.oracleeyehospital.com/sitemap.xml',
  ADD COLUMN last_sitemap_sync_at TIMESTAMP(3),
  ADD COLUMN last_sync_stats JSONB;
