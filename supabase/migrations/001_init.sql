-- 001_init.sql — fresh installs. Existing projects: run 002_rpc.sql and 003_security_and_chunks.sql too.
CREATE EXTENSION IF NOT EXISTS vector;

-- Owner-scoped note chunks. owner_openid is the WeChat OPENID of the single allowed owner.
CREATE TABLE IF NOT EXISTS note_chunks (
  id            BIGSERIAL PRIMARY KEY,
  owner_openid  TEXT NOT NULL DEFAULT '',
  page_id       TEXT NOT NULL,
  chunk_index   INTEGER NOT NULL DEFAULT 0,
  content       TEXT NOT NULL,
  embedding     vector(1536) NOT NULL,
  notebook      TEXT NOT NULL DEFAULT '',
  notebook_id   TEXT NOT NULL DEFAULT '',
  section       TEXT NOT NULL DEFAULT '',
  section_id    TEXT NOT NULL DEFAULT '',
  page_title    TEXT NOT NULL DEFAULT '',
  page_url      TEXT NOT NULL DEFAULT '',
  modified_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_note_chunks_owner_page_chunk
  ON note_chunks (owner_openid, page_id, chunk_index);

CREATE INDEX IF NOT EXISTS idx_note_chunks_embedding
  ON note_chunks USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_note_chunks_owner_page
  ON note_chunks (owner_openid, page_id);

ALTER TABLE note_chunks ENABLE ROW LEVEL SECURITY;

-- Only the server-side service_role may touch this table. service_role bypasses RLS;
-- never create a permissive USING (true) policy for PUBLIC/anon/authenticated.
REVOKE ALL ON TABLE note_chunks FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE note_chunks TO service_role;
GRANT USAGE, SELECT ON SEQUENCE note_chunks_id_seq TO service_role;
