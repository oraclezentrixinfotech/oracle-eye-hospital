ALTER TABLE seo_pages
ADD COLUMN noindex BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX idx_seo_pages_status_noindex
ON seo_pages(status, noindex);

CREATE TABLE internal_link_rules (
  id SERIAL PRIMARY KEY,
  keyword VARCHAR(160) NOT NULL,
  anchor_variations JSONB NOT NULL DEFAULT '[]'::jsonb,
  category VARCHAR(24) NOT NULL DEFAULT 'category',
  active BOOLEAN NOT NULL DEFAULT true,
  target_page_id INTEGER NOT NULL REFERENCES seo_pages(id) ON DELETE CASCADE,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX internal_link_rules_keyword_target_key
ON internal_link_rules(keyword, target_page_id);
CREATE INDEX internal_link_rules_active_category_idx
ON internal_link_rules(active, category);
CREATE INDEX internal_link_rules_target_active_idx
ON internal_link_rules(target_page_id, active);

CREATE TABLE internal_link_scans (
  id SERIAL PRIMARY KEY,
  status VARCHAR(16) NOT NULL DEFAULT 'running',
  automatic BOOLEAN NOT NULL DEFAULT false,
  is_full BOOLEAN NOT NULL DEFAULT true,
  page_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_pages INTEGER NOT NULL DEFAULT 0,
  processed_pages INTEGER NOT NULL DEFAULT 0,
  after_page_id INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMP(3)
);
CREATE INDEX internal_link_scans_status_created_idx
ON internal_link_scans(status, created_at DESC);

CREATE TABLE internal_link_suggestions (
  id SERIAL PRIMARY KEY,
  source_page_id INTEGER NOT NULL REFERENCES seo_pages(id) ON DELETE CASCADE,
  target_page_id INTEGER NOT NULL REFERENCES seo_pages(id) ON DELETE CASCADE,
  rule_id INTEGER REFERENCES internal_link_rules(id) ON DELETE SET NULL,
  scan_id INTEGER,
  matched_phrase VARCHAR(160) NOT NULL,
  anchor_text VARCHAR(200) NOT NULL,
  location JSONB NOT NULL,
  relevance DOUBLE PRECISION NOT NULL DEFAULT 0,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  dedupe_key VARCHAR(64) NOT NULL UNIQUE,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP(3) NOT NULL
);
CREATE INDEX internal_link_suggestions_status_relevance_idx
ON internal_link_suggestions(status, relevance DESC);
CREATE INDEX internal_link_suggestions_source_status_idx
ON internal_link_suggestions(source_page_id, status);
CREATE INDEX internal_link_suggestions_target_status_idx
ON internal_link_suggestions(target_page_id, status);
CREATE INDEX internal_link_suggestions_scan_id_idx
ON internal_link_suggestions(scan_id);

CREATE TABLE internal_link_edges (
  id SERIAL PRIMARY KEY,
  edge_key VARCHAR(64) NOT NULL UNIQUE,
  source_page_id INTEGER NOT NULL REFERENCES seo_pages(id) ON DELETE CASCADE,
  target_page_id INTEGER NOT NULL REFERENCES seo_pages(id) ON DELETE CASCADE,
  href VARCHAR(500) NOT NULL,
  anchor_text VARCHAR(200) NOT NULL,
  location JSONB NOT NULL,
  last_scanned_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX internal_link_edges_source_idx ON internal_link_edges(source_page_id);
CREATE INDEX internal_link_edges_target_idx ON internal_link_edges(target_page_id);

CREATE TABLE internal_link_issues (
  id SERIAL PRIMARY KEY,
  issue_key VARCHAR(64) NOT NULL UNIQUE,
  source_page_id INTEGER NOT NULL REFERENCES seo_pages(id) ON DELETE CASCADE,
  href VARCHAR(500) NOT NULL,
  anchor_text VARCHAR(200) NOT NULL,
  location JSONB NOT NULL,
  reason VARCHAR(32) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'open',
  last_seen_scan_id INTEGER,
  last_seen_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX internal_link_issues_status_reason_idx
ON internal_link_issues(status, reason);
CREATE INDEX internal_link_issues_source_status_idx
ON internal_link_issues(source_page_id, status);

CREATE TABLE internal_link_page_metrics (
  page_id INTEGER PRIMARY KEY REFERENCES seo_pages(id) ON DELETE CASCADE,
  inbound_links INTEGER NOT NULL DEFAULT 0,
  outbound_links INTEGER NOT NULL DEFAULT 0,
  last_scanned_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX internal_link_page_metrics_inbound_idx
ON internal_link_page_metrics(inbound_links);

CREATE TABLE internal_link_settings (
  id INTEGER PRIMARY KEY DEFAULT 1,
  max_links_per_page INTEGER NOT NULL DEFAULT 5,
  relevance_threshold DOUBLE PRECISION NOT NULL DEFAULT 0.55,
  batch_size INTEGER NOT NULL DEFAULT 10,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO internal_link_settings(id) VALUES (1);

CREATE TABLE internal_link_audits (
  id SERIAL PRIMARY KEY,
  source_page_id INTEGER NOT NULL,
  suggestion_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  before_content JSONB NOT NULL,
  after_content JSONB NOT NULL,
  operation VARCHAR(16) NOT NULL DEFAULT 'apply',
  rolled_back_at TIMESTAMP(3),
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX internal_link_audit_source_created_idx
ON internal_link_audits(source_page_id, created_at DESC);
