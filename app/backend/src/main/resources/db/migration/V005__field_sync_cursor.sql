-- A row lock makes cursor allocation follow commit order; SQL sequences alone do not.
CREATE TABLE audit_sync_clock (singleton boolean PRIMARY KEY CHECK (singleton), value bigint NOT NULL);
INSERT INTO audit_sync_clock VALUES (true,0);
ALTER TABLE audit_mission_plan ADD COLUMN sync_seq bigint;
CREATE FUNCTION audit_stamp_plan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE audit_sync_clock SET value=value+1 WHERE singleton RETURNING value INTO NEW.sync_seq;
    RETURN NEW;
END;
$$;
CREATE TRIGGER audit_stamp_plan BEFORE INSERT OR UPDATE ON audit_mission_plan
FOR EACH ROW EXECUTE FUNCTION audit_stamp_plan();
UPDATE audit_mission_plan SET sync_seq=0;
ALTER TABLE audit_mission_plan ALTER COLUMN sync_seq SET NOT NULL;
CREATE UNIQUE INDEX audit_mission_plan_sync_seq ON audit_mission_plan(sync_seq);
CREATE FUNCTION audit_stamp_changed_mission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE audit_mission_plan SET sync_seq=0 WHERE mission_id=NEW.id;
    RETURN NEW;
END;
$$;
CREATE TRIGGER audit_stamp_changed_mission AFTER UPDATE OF status, revision, inspector_id ON audit_mission
FOR EACH ROW WHEN (
    OLD.status IS DISTINCT FROM NEW.status OR OLD.revision IS DISTINCT FROM NEW.revision
    OR OLD.inspector_id IS DISTINCT FROM NEW.inspector_id
) EXECUTE FUNCTION audit_stamp_changed_mission();
