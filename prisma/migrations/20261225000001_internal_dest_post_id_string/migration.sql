ALTER TABLE internal_destinations
  ALTER COLUMN post_id TYPE VARCHAR(64) USING post_id::text;
