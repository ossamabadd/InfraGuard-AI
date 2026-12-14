CREATE TABLE catalog_site (
    id uuid PRIMARY KEY,
    name varchar(140) NOT NULL CHECK (btrim(name) <> ''),
    region varchar(140) NOT NULL CHECK (btrim(region) <> '')
);
CREATE TABLE catalog_zone (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES catalog_site(id),
    name varchar(140) NOT NULL CHECK (btrim(name) <> ''),
    UNIQUE (id, site_id),
    UNIQUE (site_id, name)
);
CREATE TABLE catalog_equipment (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES catalog_site(id),
    zone_id uuid NOT NULL,
    parent_id uuid,
    code varchar(64) NOT NULL CHECK (btrim(code) <> ''),
    name varchar(160) NOT NULL CHECK (btrim(name) <> ''),
    equipment_type varchar(80) NOT NULL CHECK (btrim(equipment_type) <> ''),
    latitude double precision CHECK (latitude BETWEEN -90 AND 90),
    longitude double precision CHECK (longitude BETWEEN -180 AND 180),
    UNIQUE (id, site_id),
    UNIQUE (id, site_id, zone_id),
    UNIQUE (site_id, code),
    FOREIGN KEY (zone_id, site_id) REFERENCES catalog_zone(id, site_id),
    FOREIGN KEY (parent_id, site_id, zone_id) REFERENCES catalog_equipment(id, site_id, zone_id),
    CHECK (parent_id IS NULL OR parent_id <> id),
    CHECK ((latitude IS NULL) = (longitude IS NULL))
);
CREATE TABLE catalog_site_access (
    site_id uuid NOT NULL REFERENCES catalog_site(id),
    principal_id uuid NOT NULL,
    site_role varchar(18) NOT NULL CHECK (site_role IN ('INSPECTOR','SUPERVISOR','ADMIN','TECHNICIAN')),
    PRIMARY KEY (site_id, principal_id, site_role)
);
CREATE INDEX catalog_site_access_principal ON catalog_site_access(principal_id, site_role);
CREATE TABLE catalog_checklist (
    id uuid PRIMARY KEY,
    name varchar(160) NOT NULL CHECK (btrim(name) <> '')
);
CREATE TABLE catalog_checklist_version (
    checklist_id uuid NOT NULL REFERENCES catalog_checklist(id),
    version integer NOT NULL CHECK (version > 0),
    published_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (checklist_id, version)
);
CREATE TABLE catalog_checklist_item (
    checklist_id uuid NOT NULL,
    version integer NOT NULL,
    code varchar(64) NOT NULL CHECK (btrim(code) <> ''),
    label varchar(300) NOT NULL CHECK (btrim(label) <> ''),
    required boolean NOT NULL,
    photo_required boolean NOT NULL DEFAULT false,
    display_order integer NOT NULL CHECK (display_order >= 0),
    PRIMARY KEY (checklist_id, version, code),
    UNIQUE (checklist_id, version, display_order),
    FOREIGN KEY (checklist_id, version) REFERENCES catalog_checklist_version(checklist_id, version)
);
CREATE TABLE audit_mission_plan (
    mission_id uuid PRIMARY KEY REFERENCES audit_mission(id),
    site_id uuid NOT NULL REFERENCES catalog_site(id),
    equipment_id uuid NOT NULL,
    checklist_id uuid NOT NULL,
    checklist_version integer NOT NULL,
    due_at timestamptz NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (equipment_id, site_id) REFERENCES catalog_equipment(id, site_id),
    FOREIGN KEY (checklist_id, checklist_version) REFERENCES catalog_checklist_version(checklist_id, version)
);
CREATE INDEX audit_mission_plan_site_due ON audit_mission_plan(site_id, due_at DESC);
CREATE INDEX audit_mission_inspector ON audit_mission(inspector_id);
