-- Explicit admin-only additive schema for owner-approved RAG lanes.
-- No changes to the existing Riya singleton or legacy Anisha FAQ lane.
BEGIN;
CREATE TABLE qf_jarvis_knowledge.owner_rag_release (
  agent text NOT NULL CHECK (agent IN ('ANISHA','AAROHI')),
  revision text NOT NULL REFERENCES qf_jarvis_knowledge.knowledge_release(revision),
  source_sha text NOT NULL CHECK (source_sha ~ '^[0-9a-f]{40}$'),
  corpus_sha256 text NOT NULL CHECK (corpus_sha256 ~ '^[0-9a-f]{64}$'),
  acceptance_sha256 text NOT NULL CHECK (acceptance_sha256 ~ '^[0-9a-f]{64}$'),
  approved_at timestamptz NOT NULL,
  record_count integer NOT NULL CHECK (record_count BETWEEN 1 AND 100),
  PRIMARY KEY (agent,revision),
  CHECK (revision ~ ('^knowledge[.]quickfurno[.]' || lower(agent) || '[.]rag[.]owner[.]v[1-9][0-9]{0,5}[.][0-9]{8}$'))
);
CREATE TABLE qf_jarvis_knowledge.owner_rag_pointer (
  agent text PRIMARY KEY CHECK (agent IN ('ANISHA','AAROHI')),
  current_revision text,
  previous_revision text,
  quality_sha256 text CHECK (quality_sha256 ~ '^[0-9a-f]{64}$'),
  previous_quality_sha256 text CHECK (previous_quality_sha256 ~ '^[0-9a-f]{64}$'),
  FOREIGN KEY (agent,current_revision) REFERENCES qf_jarvis_knowledge.owner_rag_release(agent,revision),
  FOREIGN KEY (agent,previous_revision) REFERENCES qf_jarvis_knowledge.owner_rag_release(agent,revision),
  CHECK ((current_revision IS NULL)=(quality_sha256 IS NULL)),
  CHECK ((previous_revision IS NULL)=(previous_quality_sha256 IS NULL)),
  CHECK (current_revision IS DISTINCT FROM previous_revision OR current_revision IS NULL)
);
ALTER TABLE qf_jarvis_knowledge.owner_rag_release ENABLE ROW LEVEL SECURITY;
ALTER TABLE qf_jarvis_knowledge.owner_rag_pointer ENABLE ROW LEVEL SECURITY;
CREATE POLICY owner_rag_release_read ON qf_jarvis_knowledge.owner_rag_release
  FOR SELECT USING (current_user IN ('qf_jarvis_runtime','qf_jarvis_knowledge_ingestor'));
CREATE POLICY owner_rag_release_insert ON qf_jarvis_knowledge.owner_rag_release
  FOR INSERT WITH CHECK (current_user='qf_jarvis_knowledge_ingestor');
CREATE POLICY owner_rag_pointer_read ON qf_jarvis_knowledge.owner_rag_pointer
  FOR SELECT USING (current_user IN ('qf_jarvis_runtime','qf_jarvis_knowledge_ingestor'));
CREATE POLICY owner_rag_pointer_insert ON qf_jarvis_knowledge.owner_rag_pointer
  FOR INSERT WITH CHECK (current_user='qf_jarvis_knowledge_ingestor');
CREATE POLICY owner_rag_pointer_update ON qf_jarvis_knowledge.owner_rag_pointer
  FOR UPDATE USING (current_user='qf_jarvis_knowledge_ingestor')
  WITH CHECK (current_user='qf_jarvis_knowledge_ingestor');
REVOKE ALL ON qf_jarvis_knowledge.owner_rag_release,qf_jarvis_knowledge.owner_rag_pointer FROM PUBLIC;
GRANT SELECT ON qf_jarvis_knowledge.owner_rag_release,qf_jarvis_knowledge.owner_rag_pointer TO qf_jarvis_runtime;
GRANT SELECT,INSERT ON qf_jarvis_knowledge.owner_rag_release TO qf_jarvis_knowledge_ingestor;
GRANT SELECT,INSERT,UPDATE ON qf_jarvis_knowledge.owner_rag_pointer TO qf_jarvis_knowledge_ingestor;
COMMIT;
