ALTER TABLE audit_anomaly
    ALTER COLUMN severity DROP NOT NULL,
    ADD COLUMN source varchar(18) NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('MANUAL','CHECKLIST')),
    ADD COLUMN status varchar(12) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','VALIDATED','REJECTED')),
    ADD COLUMN reviewed_by uuid,
    ADD COLUMN reviewed_at timestamptz,
    ADD COLUMN review_note varchar(1200),
    ADD CONSTRAINT anomaly_review_fields CHECK (
        (status='PENDING' AND reviewed_by IS NULL AND reviewed_at IS NULL)
        OR (status<>'PENDING' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)),
    ADD CONSTRAINT anomaly_rejection_reason CHECK (status <> 'REJECTED' OR nullif(btrim(review_note),'') IS NOT NULL),
    ADD CONSTRAINT anomaly_validated_severity CHECK (status <> 'VALIDATED' OR severity IS NOT NULL);
-- Before the explicit decision step, supervisors already authorised work by
-- assigning a technician. Preserve that decision and its original author.
UPDATE audit_anomaly a SET status='VALIDATED',reviewed_by=w.created_by,reviewed_at=w.created_at
FROM (SELECT DISTINCT ON (anomaly_id) anomaly_id,created_by,created_at FROM audit_work_order
      ORDER BY anomaly_id,created_at,id) w WHERE w.anomaly_id=a.id;
ALTER TABLE audit_work_order ADD COLUMN planned_for timestamptz;
CREATE INDEX audit_anomaly_pending ON audit_anomaly(mission_id) WHERE status='PENDING';
