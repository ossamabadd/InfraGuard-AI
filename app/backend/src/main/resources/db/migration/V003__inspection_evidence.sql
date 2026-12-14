CREATE TABLE audit_observation (
    mission_id uuid NOT NULL REFERENCES audit_mission_plan(mission_id),
    item_code varchar(64) NOT NULL,
    answer varchar(22) NOT NULL CHECK (answer IN ('PASS','FAIL','NOT_APPLICABLE')),
    note varchar(3000) NOT NULL,
    latitude numeric,
    longitude numeric,
    accuracy_m numeric,
    measured_at timestamptz,
    PRIMARY KEY (mission_id,item_code),
    CHECK ((latitude IS NULL) = (longitude IS NULL)),
    CHECK ((latitude IS NULL) = (measured_at IS NULL)),
    CHECK (latitude BETWEEN -90 AND 90),
    CHECK (longitude BETWEEN -180 AND 180),
    CHECK (accuracy_m >= 0)
);
CREATE TABLE audit_photo (
    mission_id uuid NOT NULL REFERENCES audit_mission_plan(mission_id),
    id uuid NOT NULL,
    item_code varchar(64) NOT NULL,
    media_type varchar(16) NOT NULL CHECK (media_type IN ('image/jpeg','image/png')),
    sha256 char(64) NOT NULL,
    content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 8388608),
    marks jsonb NOT NULL CHECK (jsonb_typeof(marks)='array'),
    received_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (mission_id,id)
);
CREATE INDEX audit_photo_item ON audit_photo(mission_id,item_code);
CREATE TABLE audit_evidence_receipt (
    mission_id uuid NOT NULL REFERENCES audit_mission_plan(mission_id),
    operation_id uuid NOT NULL,
    fingerprint varchar(64) NOT NULL,
    revision bigint NOT NULL,
    PRIMARY KEY (mission_id,operation_id)
);
CREATE TABLE audit_approved_snapshot (
    mission_id uuid PRIMARY KEY REFERENCES audit_mission_plan(mission_id),
    revision bigint NOT NULL,
    approved_at timestamptz NOT NULL,
    approved_by uuid NOT NULL,
    snapshot jsonb NOT NULL
);
