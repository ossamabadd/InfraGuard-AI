CREATE TABLE audit_upload (
    mission_id uuid NOT NULL REFERENCES audit_mission_plan(mission_id),
    photo_id uuid NOT NULL,
    item_code varchar(64) NOT NULL,
    operation_id uuid NOT NULL,
    base_revision bigint NOT NULL CHECK (base_revision>=0),
    part_count integer NOT NULL CHECK (part_count BETWEEN 1 AND 16),
    marks jsonb NOT NULL CHECK (jsonb_typeof(marks)='array'),
    expected_digest varchar(64) NOT NULL,
    completed_revision bigint,
    PRIMARY KEY(mission_id,photo_id),
    UNIQUE(mission_id,operation_id)
);
CREATE TABLE audit_upload_part (
    mission_id uuid NOT NULL,
    photo_id uuid NOT NULL,
    part_no integer NOT NULL CHECK (part_no BETWEEN 0 AND 15),
    content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 196608),
    PRIMARY KEY (mission_id,photo_id,part_no),
    FOREIGN KEY (mission_id,photo_id) REFERENCES audit_upload(mission_id,photo_id) ON DELETE CASCADE
);
