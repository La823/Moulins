-- When Google indexed the product's public page (/medicines/...), set by staff
-- from Search Console. Empty: not indexed (or not checked yet).
ALTER TABLE products ADD COLUMN IF NOT EXISTS google_indexed_at timestamptz;
