-- 003_security_and_chunks.sql — upgrade an existing project created by the old migrations.
-- Run 002_rpc.sql (updated) after this file, or run the files in order 001, 002, 003 on a fresh project.

ALTER TABLE note_chunks ADD COLUMN IF NOT EXISTS owner_openid TEXT NOT NULL DEFAULT '';
ALTER TABLE note_chunks ADD COLUMN IF NOT EXISTS chunk_index INTEGER NOT NULL DEFAULT 0;
ALTER TABLE note_chunks ADD COLUMN IF NOT EXISTS notebook_id TEXT NOT NULL DEFAULT '';
ALTER TABLE note_chunks ADD COLUMN IF NOT EXISTS section_id TEXT NOT NULL DEFAULT '';

-- Existing rows have no real owner. They are legacy, unowned vectors and must
-- not survive the upgrade, so private old notes cannot linger unaccounted for.
DELETE FROM note_chunks WHERE owner_openid = '';

-- Re-number their chunk_index before adding the unique constraint (old rows defaulted to 0).
WITH ranked AS (
  SELECT id, row_number() OVER (PARTITION BY owner_openid, page_id ORDER BY id) - 1 AS rn
  FROM note_chunks
)
UPDATE note_chunks nc
SET chunk_index = ranked.rn
FROM ranked
WHERE nc.id = ranked.id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_note_chunks_owner_page_chunk
  ON note_chunks (owner_openid, page_id, chunk_index);

CREATE INDEX IF NOT EXISTS idx_note_chunks_owner_page
  ON note_chunks (owner_openid, page_id);

ALTER TABLE note_chunks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "service_role_all" ON note_chunks;
REVOKE ALL ON TABLE note_chunks FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE note_chunks TO service_role;
GRANT USAGE, SELECT ON SEQUENCE note_chunks_id_seq TO service_role;
