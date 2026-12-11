CREATE TABLE IF NOT EXISTS doctors (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  role VARCHAR(255),
  qualification VARCHAR(255),
  image VARCHAR(500),
  bio TEXT,
  badge_text VARCHAR(255),
  profile_href VARCHAR(500),
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS seo_pages (
  id SERIAL PRIMARY KEY,
  slug VARCHAR(255) NOT NULL UNIQUE,
  status VARCHAR(50) NOT NULL DEFAULT 'draft',
  meta_title VARCHAR(255),
  meta_description TEXT,
  keywords TEXT,
  canonical_url VARCHAR(500),
  og_image VARCHAR(500),
  hero_badge VARCHAR(255),
  h1_title VARCHAR(255) NOT NULL,
  hero_subtitle TEXT,
  hero_image VARCHAR(500),
  hero_chips JSONB DEFAULT '[]'::jsonb,
  cta_primary_text VARCHAR(100) DEFAULT 'Book Consultation',
  cta_primary_link VARCHAR(500) DEFAULT 'https://www.oracleeyehospital.com/',
  cta_phone VARCHAR(50) DEFAULT '+919458422606',
  sections JSONB DEFAULT '[]'::jsonb,
  doctor_ids INTEGER[] DEFAULT ARRAY[]::INTEGER[],
  faqs JSONB DEFAULT '[]'::jsonb,
  custom_schema TEXT,
  schema_json JSONB,
  schema_updated_at TIMESTAMP(3),
  related_ids INTEGER[] DEFAULT ARRAY[]::INTEGER[],
  custom_links JSONB DEFAULT '[]'::jsonb,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE seo_pages ADD COLUMN IF NOT EXISTS cta_primary_link VARCHAR(500) DEFAULT 'https://www.oracleeyehospital.com/';
ALTER TABLE seo_pages ADD COLUMN IF NOT EXISTS custom_links JSONB DEFAULT '[]'::jsonb;
ALTER TABLE seo_pages ADD COLUMN IF NOT EXISTS schema_json JSONB;
ALTER TABLE seo_pages ADD COLUMN IF NOT EXISTS schema_updated_at TIMESTAMP(3);
ALTER TABLE seo_pages ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
ALTER TABLE seo_pages ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE seo_pages ADD COLUMN IF NOT EXISTS hero_chips JSONB DEFAULT '[]'::jsonb;
ALTER TABLE seo_pages ADD COLUMN IF NOT EXISTS sections JSONB DEFAULT '[]'::jsonb;
ALTER TABLE seo_pages ADD COLUMN IF NOT EXISTS faqs JSONB DEFAULT '[]'::jsonb;
ALTER TABLE seo_pages ADD COLUMN IF NOT EXISTS doctor_ids INTEGER[] DEFAULT ARRAY[]::INTEGER[];
ALTER TABLE seo_pages ADD COLUMN IF NOT EXISTS related_ids INTEGER[] DEFAULT ARRAY[]::INTEGER[];

CREATE INDEX IF NOT EXISTS idx_seo_pages_status_slug ON seo_pages(status, slug);
CREATE INDEX IF NOT EXISTS idx_seo_pages_status_updated_at ON seo_pages(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS doctors_active_sort_order_idx ON doctors(active, sort_order, id);
CREATE INDEX IF NOT EXISTS Appointment_preferredDate_idx ON "Appointment"("preferredDate");
CREATE INDEX IF NOT EXISTS Appointment_name_idx ON "Appointment"(name);
CREATE INDEX IF NOT EXISTS Appointment_createdAt_idx ON "Appointment"("createdAt");
CREATE INDEX IF NOT EXISTS Enquiry_isRead_createdAt_idx ON "Enquiry"("isRead", "createdAt");
CREATE INDEX IF NOT EXISTS Enquiry_createdAt_idx ON "Enquiry"("createdAt");
CREATE INDEX IF NOT EXISTS Enquiry_name_idx ON "Enquiry"(name);
CREATE INDEX IF NOT EXISTS Enquiry_subject_idx ON "Enquiry"(subject);
CREATE INDEX IF NOT EXISTS Post_type_title_idx ON "Post"(type, title);
CREATE INDEX IF NOT EXISTS Post_type_createdAt_idx ON "Post"(type, "createdAt");
CREATE INDEX IF NOT EXISTS Photo_sortOrder_idx ON "Photo"("sortOrder");
CREATE INDEX IF NOT EXISTS Video_sortOrder_idx ON "Video"("sortOrder");
CREATE INDEX IF NOT EXISTS seo_pages_created_at_idx ON seo_pages(created_at);
CREATE INDEX IF NOT EXISTS seo_pages_h1_title_idx ON seo_pages(h1_title);
