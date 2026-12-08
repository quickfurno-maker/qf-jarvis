-- Independent vendor lane, applied explicitly after the original knowledge migration.
-- Do not edit or activate qf_jarvis_knowledge.active_release (the Riya pointer).
CREATE TABLE qf_jarvis_knowledge.vendor_lane_migration (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  checksum text NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
  installed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE qf_jarvis_knowledge.vendor_active_release (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision text NOT NULL REFERENCES qf_jarvis_knowledge.knowledge_release(revision),
  source_sha text NOT NULL CHECK (source_sha ~ '^[0-9a-f]{40}$'),
  corpus_sha256 text NOT NULL CHECK (corpus_sha256 ~ '^[0-9a-f]{64}$'),
  stored_sha256 text NOT NULL CHECK (stored_sha256 ~ '^[0-9a-f]{64}$'),
  seal_sha256 text NOT NULL CHECK (seal_sha256 ~ '^[0-9a-f]{64}$'),
  approved_at timestamptz NOT NULL,
  activated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT vendor_active_revision_shape CHECK (
    revision ~ '^knowledge[.]quickfurno[.]anisha[.]owner[.]v1[.][0-9]{8}$'
  )
);

CREATE FUNCTION qf_jarvis_knowledge.guard_vendor_active_release()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $guard$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM qf_jarvis_knowledge.knowledge_release r
    WHERE r.revision = NEW.revision AND r.release_state = 'SEALED'
      AND r.document_count = 20 AND r.embedding_model_ref = 'text-embedding-3-small'
  ) OR (
    SELECT count(*) FROM qf_jarvis_knowledge.release_document rd
    JOIN qf_jarvis_knowledge.document_version d
      ON (d.knowledge_id,d.version)=(rd.knowledge_id,rd.version)
    WHERE rd.revision=NEW.revision
      AND d.knowledge_id LIKE 'anisha.quickfurno.v1.faq.%'
      AND d.version=1 AND d.topic='anisha.vendor.support'
      AND d.source_type='FAQ' AND d.source_layer='POLICY_FAQ'
      AND d.authority_tier='APPROVED_BUSINESS_RULE'
      AND d.content_format='PLAIN_TEXT' AND d.owner_ref='quickfurno'
      AND d.source_revision=NEW.revision
      AND d.tenant_scope='quickfurno'
      AND d.allowed_agent_scopes=ARRAY['VENDOR']::text[]
      AND d.allowed_purposes=ARRAY['VENDOR_RESPONSE']::text[]
      AND d.subject_ref IS NULL AND d.superseded_by_knowledge_id IS NULL
      AND d.approved_by='owner.quickfurno' AND d.approved_at=NEW.approved_at
      AND d.effective_from=NEW.approved_at AND d.expires_at IS NULL
      AND d.classification='HOSTED_ALLOWED' AND d.lifecycle_state='ACTIVE'
      AND d.chunk_count=1
  ) <> 20 OR NEW.approved_at > clock_timestamp() THEN
    RAISE EXCEPTION 'vendor release governance refused';
  END IF;
  NEW.activated_at := clock_timestamp();
  RETURN NEW;
END
$guard$;
CREATE TRIGGER vendor_active_release_guard
BEFORE INSERT OR UPDATE ON qf_jarvis_knowledge.vendor_active_release
FOR EACH ROW EXECUTE FUNCTION qf_jarvis_knowledge.guard_vendor_active_release();

ALTER TABLE qf_jarvis_knowledge.vendor_lane_migration ENABLE ROW LEVEL SECURITY;
ALTER TABLE qf_jarvis_knowledge.vendor_active_release ENABLE ROW LEVEL SECURITY;
CREATE POLICY vendor_lane_migration_read ON qf_jarvis_knowledge.vendor_lane_migration
  FOR SELECT USING (current_user IN ('qf_jarvis_runtime','qf_jarvis_knowledge_ingestor'));
CREATE POLICY vendor_active_read ON qf_jarvis_knowledge.vendor_active_release
  FOR SELECT USING (current_user IN ('qf_jarvis_runtime','qf_jarvis_knowledge_ingestor','qf_jarvis_knowledge_maintainer'));
CREATE POLICY vendor_active_insert ON qf_jarvis_knowledge.vendor_active_release
  FOR INSERT WITH CHECK (current_user='qf_jarvis_knowledge_ingestor');
CREATE POLICY vendor_active_update ON qf_jarvis_knowledge.vendor_active_release
  FOR UPDATE USING (current_user='qf_jarvis_knowledge_ingestor')
  WITH CHECK (current_user='qf_jarvis_knowledge_ingestor');
REVOKE ALL ON qf_jarvis_knowledge.vendor_lane_migration,qf_jarvis_knowledge.vendor_active_release FROM PUBLIC;
REVOKE ALL ON FUNCTION qf_jarvis_knowledge.guard_vendor_active_release() FROM PUBLIC;
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='qf_jarvis_runtime')
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='qf_jarvis_knowledge_ingestor') THEN
    RAISE EXCEPTION 'existing knowledge roles required';
  END IF;
  GRANT SELECT ON qf_jarvis_knowledge.vendor_lane_migration,qf_jarvis_knowledge.vendor_active_release TO qf_jarvis_runtime;
  GRANT SELECT ON qf_jarvis_knowledge.vendor_lane_migration TO qf_jarvis_knowledge_ingestor;
  GRANT SELECT, INSERT, UPDATE ON qf_jarvis_knowledge.vendor_active_release TO qf_jarvis_knowledge_ingestor;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='qf_jarvis_knowledge_maintainer') THEN
    GRANT SELECT ON qf_jarvis_knowledge.vendor_active_release TO qf_jarvis_knowledge_maintainer;
  END IF;
END
$roles$;
