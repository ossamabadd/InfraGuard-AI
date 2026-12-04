\set ON_ERROR_STOP on
\getenv app_password INFRAGUARD_SETUP_DB_PASSWORD

SELECT format(
    'CREATE ROLE infraguard LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD %L',
    :'app_password'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'infraguard')
\gexec

SELECT 'CREATE DATABASE infraguard_db OWNER infraguard'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'infraguard_db')
\gexec
