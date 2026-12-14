CREATE TABLE expo_dossier (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES catalog_site(id),
    imported_by uuid NOT NULL,
    source_id varchar(100) NOT NULL,
    content_digest char(64) NOT NULL,
    title varchar(160) NOT NULL,
    code varchar(100) NOT NULL,
    zone varchar(160) NOT NULL,
    planned_date date,
    imported_at timestamptz NOT NULL DEFAULT now(),
    controls jsonb NOT NULL,
    UNIQUE (site_id, imported_by, source_id)
);

CREATE INDEX expo_dossier_site_date ON expo_dossier (site_id, imported_at DESC, id);

CREATE TABLE expo_dossier_photo (
    id uuid PRIMARY KEY,
    dossier_id uuid NOT NULL REFERENCES expo_dossier(id) ON DELETE CASCADE,
    content_type varchar(32) NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png')),
    content bytea NOT NULL CHECK (octet_length(content) > 0)
);
