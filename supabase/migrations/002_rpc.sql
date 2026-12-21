-- 002_rpc.sql — owner-scoped vector search and atomic per-page replacement.

DROP FUNCTION IF EXISTS search_note_chunks(vector, double precision, integer);
DROP FUNCTION IF EXISTS search_note_chunks(vector, double precision, integer, text);

CREATE OR REPLACE FUNCTION search_note_chunks(
  query_embedding vector(1536),
  match_threshold double precision,
  match_count integer,
  p_owner text
)
RETURNS TABLE (
  id bigint,
  content text,
  notebook text,
  section text,
  page_title text,
  page_url text,
  similarity double precision
)
LANGUAGE plpgsql
SET search_path = public, extensions
AS $$
DECLARE
  safe_limit integer := LEAST(GREATEST(COALESCE(match_count, 5), 1), 20);
  safe_threshold double precision := LEAST(GREATEST(COALESCE(match_threshold, 0.7), 0), 1);
BEGIN
  IF p_owner IS NULL OR btrim(p_owner) = '' THEN
    RAISE EXCEPTION 'owner is required';
  END IF;

  RETURN QUERY
  SELECT
    nc.id,
    nc.content,
    nc.notebook,
    nc.section,
    nc.page_title,
    nc.page_url,
    1 - (nc.embedding <=> query_embedding) AS similarity
  FROM note_chunks nc
  WHERE nc.owner_openid = p_owner
    AND nc.embedding IS NOT NULL
    AND 1 - (nc.embedding <=> query_embedding) > safe_threshold
  ORDER BY nc.embedding <=> query_embedding
  LIMIT safe_limit;
END;
$$;

REVOKE ALL ON FUNCTION search_note_chunks(vector, double precision, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION search_note_chunks(vector, double precision, integer, text) TO service_role;

CREATE OR REPLACE FUNCTION replace_note_chunks(
  p_owner text,
  p_page_id text,
  p_chunks jsonb DEFAULT '[]'::jsonb
)
RETURNS integer
LANGUAGE plpgsql
SET search_path = public, extensions
AS $$
DECLARE
  inserted integer := 0;
BEGIN
  IF p_owner IS NULL OR btrim(p_owner) = '' THEN
    RAISE EXCEPTION 'owner is required';
  END IF;
  IF p_page_id IS NULL OR btrim(p_page_id) = '' THEN
    RAISE EXCEPTION 'page_id is required';
  END IF;
  IF p_chunks IS NULL OR jsonb_typeof(p_chunks) <> 'array' THEN
    RAISE EXCEPTION 'p_chunks must be a JSON array';
  END IF;

  DELETE FROM note_chunks WHERE owner_openid = p_owner AND page_id = p_page_id;

  INSERT INTO note_chunks (
    owner_openid, page_id, chunk_index, content, embedding,
    notebook, notebook_id, section, section_id, page_title, page_url, modified_at
  )
  SELECT
    p_owner,
    p_page_id,
    (chunk ->> 'chunk_index')::integer,
    chunk ->> 'content',
    (chunk ->> 'embedding')::vector,
    COALESCE(chunk ->> 'notebook', ''),
    COALESCE(chunk ->> 'notebook_id', ''),
    COALESCE(chunk ->> 'section', ''),
    COALESCE(chunk ->> 'section_id', ''),
    COALESCE(chunk ->> 'page_title', ''),
    COALESCE(chunk ->> 'page_url', ''),
    NULLIF(chunk ->> 'modified_at', '')::timestamptz
  FROM jsonb_array_elements(p_chunks) AS chunk;

  GET DIAGNOSTICS inserted = ROW_COUNT;
  RETURN inserted;
END;
$$;

REVOKE ALL ON FUNCTION replace_note_chunks(text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION replace_note_chunks(text, text, jsonb) TO service_role;
