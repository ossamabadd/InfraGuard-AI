-- The existing mission is one inspectable stop. Its revision, operation IDs and
-- media references survive unchanged when a tour is added to the schedule.
CREATE TABLE audit_round (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES catalog_site(id),
    description varchar(180) NOT NULL CHECK (btrim(description) <> ''),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (id, site_id)
);
ALTER TABLE audit_mission_plan
    ADD COLUMN round_id uuid,
    ADD COLUMN stop_number integer,
    ADD CONSTRAINT round_site_fk FOREIGN KEY (round_id,site_id) REFERENCES audit_round(id,site_id),
    ADD CONSTRAINT round_stop_number CHECK ((round_id IS NULL AND stop_number IS NULL)
        OR (round_id IS NOT NULL AND stop_number IS NOT NULL AND stop_number > 0)),
    ADD CONSTRAINT round_stop_unique UNIQUE (round_id,stop_number),
    ADD CONSTRAINT round_equipment_unique UNIQUE (round_id,equipment_id);

-- Pre-existing missions remain accessible as single-stop rounds.
INSERT INTO audit_round(id,site_id,description,created_by,created_at)
SELECT p.mission_id,p.site_id,e.name,p.created_by,p.created_at
FROM audit_mission_plan p JOIN catalog_equipment e ON e.id=p.equipment_id;
UPDATE audit_mission_plan SET round_id=mission_id,stop_number=1;
