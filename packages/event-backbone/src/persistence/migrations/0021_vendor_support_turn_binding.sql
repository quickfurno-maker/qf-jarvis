-- Additive, JARVIS-owned opaque admission binding. No Core table or message content.
ALTER TABLE qf_jarvis.quickfurno_turn_spool
  ADD COLUMN support_vendor_id uuid,
  ADD COLUMN support_channel varchar(32),
  ADD COLUMN support_deadline_at timestamptz,
  ADD CONSTRAINT quickfurno_turn_spool_support_shape CHECK (
    (support_vendor_id IS NULL AND support_channel IS NULL AND support_deadline_at IS NULL)
    OR (support_vendor_id IS NOT NULL AND support_channel IS NOT NULL
        AND support_deadline_at IS NOT NULL AND request_id IS NOT NULL
        AND assigned_actor = 'ANISHA' AND subject_type = 'vendor' AND turn_purpose IS NULL
        AND support_channel IN ('WHATSAPP', 'VENDOR_DASHBOARD')
        AND support_deadline_at > received_at
        AND (support_channel <> 'VENDOR_DASHBOARD'
          OR support_deadline_at <= received_at + interval '20 seconds'))
  );

CREATE UNIQUE INDEX quickfurno_support_request_id_unique
  ON qf_jarvis.quickfurno_turn_spool(request_id)
  WHERE support_vendor_id IS NOT NULL;

CREATE FUNCTION qf_jarvis.quickfurno_support_binding_immutable()
  RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $guard$
BEGIN
  IF NEW.support_vendor_id IS DISTINCT FROM OLD.support_vendor_id
     OR NEW.support_channel IS DISTINCT FROM OLD.support_channel
     OR NEW.support_deadline_at IS DISTINCT FROM OLD.support_deadline_at THEN
    RAISE EXCEPTION 'vendor support turn binding is immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$guard$;

CREATE TRIGGER quickfurno_support_binding_immutable_trigger
  BEFORE UPDATE ON qf_jarvis.quickfurno_turn_spool
  FOR EACH ROW EXECUTE FUNCTION qf_jarvis.quickfurno_support_binding_immutable();

REVOKE ALL ON FUNCTION qf_jarvis.quickfurno_support_binding_immutable() FROM PUBLIC;
