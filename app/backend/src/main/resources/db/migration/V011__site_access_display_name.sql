-- Local label for the site roster. The Keycloak subject remains the sole identity.
ALTER TABLE catalog_site_access ADD COLUMN display_name varchar(120);
