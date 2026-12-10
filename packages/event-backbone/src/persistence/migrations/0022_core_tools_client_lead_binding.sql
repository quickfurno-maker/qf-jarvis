-- Additive JARVIS-only durable binding from authenticated Core admission. No Core changes.
ALTER TABLE qf_jarvis.quickfurno_turn_spool
  ADD COLUMN client_lead_id uuid,
  ADD CONSTRAINT quickfurno_turn_spool_client_lead_shape CHECK (
    client_lead_id IS NULL OR (
      request_id IS NOT NULL AND assigned_actor = 'RIYA' AND subject_type = 'client'
    )
  );

CREATE FUNCTION qf_jarvis.quickfurno_client_lead_binding_immutable()
  RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $guard$
BEGIN
  IF NEW.client_lead_id IS DISTINCT FROM OLD.client_lead_id THEN
    RAISE EXCEPTION 'client lead turn binding is immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$guard$;

CREATE TRIGGER quickfurno_client_lead_binding_immutable_trigger
  BEFORE UPDATE ON qf_jarvis.quickfurno_turn_spool
  FOR EACH ROW EXECUTE FUNCTION qf_jarvis.quickfurno_client_lead_binding_immutable();

REVOKE ALL ON FUNCTION qf_jarvis.quickfurno_client_lead_binding_immutable() FROM PUBLIC;
