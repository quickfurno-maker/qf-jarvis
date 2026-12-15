-- Manual admin review only. Never applied by the catalogue reader or poller.
-- Replays preserve the signed rollback fence and fail closed on schema drift.
BEGIN;
SET LOCAL search_path=pg_catalog;
SELECT pg_advisory_xact_lock(8174221516::bigint);
DO $checkpoint$
DECLARE
  existing boolean := to_regclass('qf_jarvis_knowledge.core_export_checkpoint') IS NOT NULL;
  relation regclass;
  fingerprint text;
BEGIN
  IF NOT existing THEN
    CREATE TABLE qf_jarvis_knowledge.core_export_checkpoint (
      singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton=true),
      raw text NOT NULL CHECK (octet_length(raw) BETWEEN 1 AND 524288),
      key_id text NOT NULL CHECK (key_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
      signature text NOT NULL CHECK (signature ~ '^[A-Za-z0-9_-]{86}$'),
      wire_digest text NOT NULL CHECK (wire_digest ~ '^[0-9a-f]{64}$')
    );
    ALTER TABLE qf_jarvis_knowledge.core_export_checkpoint ENABLE ROW LEVEL SECURITY;
    CREATE POLICY core_export_read ON qf_jarvis_knowledge.core_export_checkpoint
      FOR SELECT USING (current_user IN ('qf_jarvis_runtime','qf_jarvis_knowledge_ingestor'));
    CREATE POLICY core_export_insert ON qf_jarvis_knowledge.core_export_checkpoint
      FOR INSERT WITH CHECK (current_user='qf_jarvis_knowledge_ingestor');
    CREATE POLICY core_export_write ON qf_jarvis_knowledge.core_export_checkpoint
      FOR UPDATE USING (current_user='qf_jarvis_knowledge_ingestor')
      WITH CHECK (current_user='qf_jarvis_knowledge_ingestor');
    REVOKE ALL ON qf_jarvis_knowledge.core_export_checkpoint FROM PUBLIC;
    GRANT SELECT ON qf_jarvis_knowledge.core_export_checkpoint TO qf_jarvis_runtime;
    GRANT SELECT,INSERT,UPDATE ON qf_jarvis_knowledge.core_export_checkpoint TO qf_jarvis_knowledge_ingestor;
  END IF;
  relation := 'qf_jarvis_knowledge.core_export_checkpoint'::regclass;
  WITH facts AS (
    SELECT jsonb_build_array('table',relkind,relrowsecurity,relacl,relowner)::text AS value
      FROM pg_class WHERE oid=relation
    UNION ALL
    SELECT jsonb_build_array('column',a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,
      pg_get_expr(d.adbin,d.adrelid))::text
      FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      WHERE a.attrelid=relation AND a.attnum>0 AND NOT a.attisdropped
    UNION ALL
    SELECT jsonb_build_array('constraint',conname,pg_get_constraintdef(oid),convalidated)::text
      FROM pg_constraint WHERE conrelid=relation
    UNION ALL
    SELECT jsonb_build_array('index',pg_get_indexdef(indexrelid),indisvalid)::text
      FROM pg_index WHERE indrelid=relation
    UNION ALL
    SELECT jsonb_build_array('policy',polname,polcmd,polpermissive,polroles,
      pg_get_expr(polqual,polrelid),pg_get_expr(polwithcheck,polrelid))::text
      FROM pg_policy WHERE polrelid=relation
  )
  SELECT 'core-export-checkpoint-v1:' || md5(string_agg(value,chr(10) ORDER BY value COLLATE "C"))
    INTO fingerprint FROM facts;
  IF existing THEN
    IF obj_description(relation,'pg_class') IS DISTINCT FROM fingerprint THEN
      RAISE EXCEPTION 'core export checkpoint schema drift';
    END IF;
  ELSE
    EXECUTE format('COMMENT ON TABLE qf_jarvis_knowledge.core_export_checkpoint IS %L',fingerprint);
  END IF;
END
$checkpoint$;
COMMIT;
