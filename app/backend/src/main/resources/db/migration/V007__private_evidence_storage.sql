ALTER TABLE audit_photo
    ALTER COLUMN content DROP NOT NULL,
    ADD COLUMN object_key text,
    ADD COLUMN storage_attempted_at timestamptz,
    ADD CONSTRAINT audit_photo_storage_location CHECK ((content IS NULL) <> (object_key IS NULL));
CREATE INDEX audit_photo_pending_archive ON audit_photo(received_at,id) WHERE object_key IS NULL;

ALTER TABLE audit_work_evidence
    ALTER COLUMN content DROP NOT NULL,
    ADD COLUMN object_key text,
    ADD COLUMN storage_attempted_at timestamptz,
    ADD CONSTRAINT audit_work_storage_location CHECK ((content IS NULL) <> (object_key IS NULL));
CREATE INDEX audit_work_pending_archive ON audit_work_evidence(received_at,id) WHERE object_key IS NULL;