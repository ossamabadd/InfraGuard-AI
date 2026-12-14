-- PostgreSQL; apply to a fresh InfraGuard database in a transaction.
CREATE TABLE audit_mission (
  id uuid PRIMARY KEY,
  inspector_id uuid NOT NULL,
  status varchar(32) NOT NULL DEFAULT 'ASSIGNED'
    CHECK (status IN ('ASSIGNED','IN_PROGRESS','PENDING_REVIEW','CORRECTION_REQUIRED','APPROVED','CANCELLED')),
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0)
);

CREATE TABLE audit_decision (
  mission_id uuid NOT NULL REFERENCES audit_mission(id),
  operation_id uuid NOT NULL,
  base_revision bigint NOT NULL CHECK (base_revision >= 0),
  revision bigint NOT NULL CHECK (revision = base_revision + 1),
  actor_id uuid NOT NULL,
  inspector_id uuid NOT NULL,
  action varchar(32) NOT NULL CHECK (action IN ('START','SUBMIT','REQUEST_CORRECTION','APPROVE','CANCEL')),
  resulting_status varchar(32) NOT NULL,
  decided_at timestamptz NOT NULL,
  reason text,
  PRIMARY KEY (mission_id, operation_id),
  UNIQUE (mission_id, revision),
  CHECK (action <> 'REQUEST_CORRECTION' OR (reason IS NOT NULL AND btrim(reason) <> ''))
);
