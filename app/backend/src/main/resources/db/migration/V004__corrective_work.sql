CREATE TABLE audit_anomaly (
  id uuid PRIMARY KEY,
  mission_id uuid NOT NULL REFERENCES audit_approved_snapshot(mission_id),
  item_code varchar(64) NOT NULL,
  severity varchar(16) NOT NULL CHECK (severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  description varchar(3000) NOT NULL CHECK (btrim(description) <> ''),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (mission_id,item_code) REFERENCES audit_observation(mission_id,item_code)
);
CREATE INDEX audit_anomaly_mission_idx ON audit_anomaly(mission_id);
CREATE TABLE audit_work_order (
  id uuid PRIMARY KEY,
  anomaly_id uuid NOT NULL REFERENCES audit_anomaly(id),
  technician_id uuid NOT NULL,
  instruction varchar(3000) NOT NULL CHECK (btrim(instruction) <> ''),
  priority varchar(16) NOT NULL CHECK (priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  status varchar(18) NOT NULL DEFAULT 'ASSIGNED'
    CHECK (status IN ('ASSIGNED','IN_PROGRESS','READY_FOR_REVIEW','CLOSED')),
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX audit_work_assignee_idx ON audit_work_order(technician_id,status);
CREATE TABLE audit_work_evidence (
  work_id uuid NOT NULL REFERENCES audit_work_order(id),
  id uuid NOT NULL,
  media_type varchar(16) NOT NULL CHECK (media_type IN ('image/jpeg','image/png')),
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 8388608),
  sha256 char(64) NOT NULL,
  received_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (work_id,id)
);
CREATE TABLE audit_work_event (
  work_id uuid NOT NULL REFERENCES audit_work_order(id),
  operation_id uuid NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  actor_id uuid NOT NULL,
  status varchar(18) NOT NULL,
  note varchar(3000),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (work_id, operation_id),
  UNIQUE (work_id,revision)
);
