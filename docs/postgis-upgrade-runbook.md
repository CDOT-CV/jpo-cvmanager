# PostGIS & PostgreSQL Client Image Upgrade Runbook

This runbook documents the vulnerability scan results, compatibility checks, and tested backup/restore procedure for upgrading CV Manager's PostGIS database images and pinning the `wait-for-migrations` PostgreSQL 15 client image.

## 1. Image Scan Matrix (Trivy `v0.75.0`, `linux/amd64`)

All scans were run with `aquasec/trivy:0.75.0 --platform linux/amd64 --scanners vuln`.

| Role / Env | Image & Digest | OS / Runtime | Critical (Fixable) | High (Fixable) | Notes |
| --- | --- | --- | --- | --- | --- |
| Dev/Test PostGIS (current) | `postgis/postgis:15-3.4@sha256:3f4a5d48e0be9580ed70ed618cd039ce57bbb2dd113053d3836e28513f1f87cd` | Debian 11.11 (glibc 2.31), PG 15.8, PostGIS 3.4.3 | 29 (8) | 396 (149) | Includes `CVE-2023-24538` (CRIT) and `CVE-2025-22871` (MED) in `usr/local/bin/gosu` (Go `v1.18.2`), plus fixable OS CRITs (`libgnutls30`, `libnss3`, `libxml2`). |
| Prod PostGIS (current) | `postgis/postgis:16-3.4@sha256:44126d872ac91993766c341e369c539e8196614321765d36a6f1bab0419a5fa5` | Debian 11.11 (glibc 2.31), PG 16, PostGIS 3.4 | 29 (8) | 396 (149) | Same Debian 11 / Go `v1.18.2` `gosu` CVE profile (`CVE-2023-24538`, `CVE-2025-22871`). |
| Dev/Test PostGIS (intermediate) | `postgis/postgis:15-3.6@sha256:91098df530c92202d69193ded45dd47e6d0b6a3117a6398b0abe2be365f23550` | Debian 13.7 | 6 (5) | 251 (135) | Superseded by `15-3.7`. |
| Prod PostGIS (intermediate) | `postgis/postgis:16-3.6@sha256:d07ce3f06f657b6516c7511412232e97174d7e9dcf4c9fe520109b682b44a201` | Debian 13.7 | 6 (5) | 251 (135) | Superseded by `16-3.7`. |
| **Dev/Test PostGIS (target)** | `postgis/postgis:15-3.7@sha256:d502e894101e8b0283ce7add27db965d15afd487414ed6ff52d59a7ee8fe5150` | Debian 13.8 (glibc 2.41), PG 15.20, PostGIS 3.7.0 | 2 (1) | 153 (35) | **0 fixable OS CRITs**. Eliminates `CVE-2023-24538` and `CVE-2025-22871`. Only fixable CRIT is upstream `usr/local/bin/gosu` (`CVE-2025-68121`, Go `v1.24.6`). |
| **Prod PostGIS (target)** | `postgis/postgis:16-3.7@sha256:7c8b8ae51a120441fc62a8ff5a3109dd9d8f5f118394092b43d35615bc42bfbf` | Debian 13.8 (glibc 2.41), PG 16.16, PostGIS 3.7.0 | 2 (1) | 153 (35) | **0 fixable OS CRITs**. Eliminates `CVE-2023-24538` and `CVE-2025-22871`. Only fixable CRIT is upstream `usr/local/bin/gosu` (`CVE-2025-68121`, Go `v1.24.6`). |
| Testcontainers PostGIS (target) | `postgis/postgis:15-3.7-alpine@sha256:c217861d2d86ee28f713e011d4b67708e8b8bd99192fcc0cb1b70cb3ff6aeeee` | Alpine 3.24.4, PG 15.20, PostGIS 3.7.0 | 1 (1) | 38 (38) | Ephemeral test DB only; do not use Alpine musl for persistent production DBs (glibc collation mismatch). |
| `wait-for-migrations` (current live) | `postgres:15-alpine@sha256:54e0dd8e8cddcdbb9156c2486eed5a43eccb7214d7c6828097d41ce049fb3984` | Alpine 3.24.3 (`15.19-alpine3.24`) | 1 (1) | 70 (70) | Critical Go finding `CVE-2025-68121` in `usr/local/bin/gosu` (Go `v1.24.6`). |
| `wait-for-migrations` (official upstream `15.20-alpine3.25`) | `postgres:15.20-alpine3.25@sha256:9b8a3e9df409af98166c2faa940273f65a7a09fe4d5639c12027106aaaf3f8c1` | Alpine 3.25.1 | 1 (1) | 32 (32) | All official `postgres:15.20-*` variants (`alpine3.24`, `alpine3.25`, `trixie`, `bookworm`) still ship `gosu` built with Go `v1.24.6` (`CVE-2025-68121`). |
| **`wait-for-migrations` (target)** | `resources/db/Dockerfile.psql-client` (`ghcr.io/<org>/cvmanager-psql-client:sha-<short-sha>`) | Alpine 3.22.8 (`alpine:3.22@sha256:49340b34...`) + `postgresql15-client-15.20-r0` | **0 (0)** | **0 (0)** | Minimal non-root `psql 15.20` client image; no server binaries or `gosu`. |

## 2. Pre-Upgrade Compatibility Findings

Two breaking changes occur when moving from `postgis/postgis:*-3.4` (Debian 11 / glibc 2.31) to `postgis/postgis:*-3.7` (Debian 13 / glibc 2.41):

1. **`postgis_tiger_geocoder` removed in PostGIS 3.7 images:**
   `postgis/postgis:15-3.4` pre-installed `fuzzystrmatch`, `postgis`, `postgis_tiger_geocoder`, and `postgis_topology`. CV Manager uses `postgis` and `uuid-ossp` (not `postgis_tiger_geocoder`). Because `postgis/postgis:*-3.7` no longer bundles `postgis_tiger_geocoder`, a raw `pg_restore` fails with `ERROR: extension "postgis_tiger_geocoder" is not available`. Filter out `tiger` / `tiger_data` / `postgis_tiger_geocoder` / `fuzzystrmatch` entries from the restore TOC (step 4 below).
2. **glibc collation version bump (`2.31` to `2.41`):**
   Moving from Debian 11 to Debian 13 changes the OS `en_US.utf8` collation version (`datcollversion` changes from `2.31` to `2.41`). CV Manager has ~27 B-tree indexes on `character varying`/`text` columns (including unique constraints on `users.email`, `rsus.serial_number`, `rsus.iss_scms_id`, `intersections.intersection_number`, `organizations.name`, and firmware tables).
   - **Recommended path (zero collation-corruption risk):** Perform a logical `pg_dump -Fc` and restore into a freshly initialized `TEMPLATE template0` database on the new `*-3.7` PVC. All indexes are built cleanly under glibc `2.41`.
   - **If reusing an existing PGDATA volume in place (same major PG version only):** Before switching images, drop unused `postgis_tiger_geocoder` / `fuzzystrmatch` if present; after starting the new image, run `SELECT PostGIS_Extensions_Upgrade();`, `REINDEX DATABASE <db>;`, and `ALTER DATABASE <db> REFRESH COLLATION VERSION;`.

## 3. Pre-Upgrade Inspection Commands

Run against the live database before maintenance:

```sql
-- 1. Verify PostgreSQL and PostGIS versions and collation version
SELECT version(), PostGIS_Full_Version();
SELECT datname, datcollate, datctype, datcollversion
FROM pg_database
WHERE datname = current_database();

-- 2. Inspect installed extensions
SELECT extname, extversion FROM pg_extension ORDER BY extname;

-- 3. List text/varchar B-tree indexes affected by glibc collation changes
SELECT idx.indexrelid::regclass AS index_name,
       tbl.relname AS table_name,
       pg_get_indexdef(idx.indexrelid) AS definition
FROM pg_index idx
JOIN pg_class tbl ON tbl.oid = idx.indrelid
JOIN pg_attribute att ON att.attrelid = tbl.oid AND att.attnum = ANY(idx.indkey)
JOIN pg_type typ ON typ.oid = att.atttypid
WHERE tbl.relnamespace = 'public'::regnamespace
  AND typ.typname IN ('text', 'varchar', 'bpchar', 'name')
ORDER BY tbl.relname, index_name;
```

## 4. Tested Backup and Restore Procedure

Tested end-to-end from `postgis/postgis:15-3.4@sha256:3f4a5d48...` (all 16 Flyway migrations + `R__sample_data.sql`) to both `postgis/postgis:15-3.7@sha256:d502e894...` and `postgis/postgis:16-3.7@sha256:7c8b8ae5...`:

1. **Quiesce writers** (scale down `cv-manager-api` and addon deployments that write to Postgres).
2. **Take a verified custom-format logical dump** from the running `*-3.4` pod:
   ```sh
   pg_dump -h <old-host> -U <user> -d <db> -Fc -Z 6 --no-owner --no-acl -f cvmanager.dump
   pg_restore -l cvmanager.dump > full.list
   ```
3. **Provision the new `*-3.7` instance** on a fresh PVC/PGDATA directory and create a clean database from `template0` (avoids `schema "topology" already exists` collisions with the image's default `template_postgis` database):
   ```sql
   CREATE DATABASE cvmanager
     TEMPLATE template0
     ENCODING 'UTF8'
     LC_COLLATE 'en_US.utf8'
     LC_CTYPE 'en_US.utf8';
   ```
4. **Filter removed Tiger geocoder objects and restore with `--exit-on-error`:**
   ```sh
   pg_restore -l cvmanager.dump \
     | grep -Ev 'SCHEMA - (tiger|tiger_data)|EXTENSION - (postgis_tiger_geocoder|fuzzystrmatch)|COMMENT - EXTENSION (postgis_tiger_geocoder|fuzzystrmatch)|TABLE DATA (tiger|tiger_data) ' \
     > restore.list

   pg_restore -h <new-host> -U <user> -d cvmanager \
     --no-owner --no-acl --exit-on-error \
     -L restore.list cvmanager.dump
   ```
5. **Validate Flyway history** (must report all applied migrations valid with zero checksum mismatches):
   ```sh
   flyway -url=jdbc:postgresql://<new-host>:5432/cvmanager -user=<user> -password=<pass> validate
   ```
6. **Verify `wait-for-migrations`, SQL connectivity, and PostGIS spatial queries** using the pinned `cvmanager-psql-client` image:
   ```sql
   -- wait-for-migrations readiness query
   SELECT 1 FROM flyway_schema_history WHERE success = true LIMIT 1;

   -- Version, collation, and extensions check
   SELECT version(), PostGIS_Version(),
          (SELECT datcollversion FROM pg_database WHERE datname = current_database()) AS coll_ver;
   SELECT extname, extversion FROM pg_extension ORDER BY extname;

   -- Spatial geography queries (SRID 4326)
   SELECT COUNT(*) AS rsu_rows, COUNT(geography) AS rsu_geog, MIN(ST_SRID(geography::geometry)) AS srid
   FROM rsus;

   SELECT r.rsu_id, i.intersection_id, ROUND(ST_Distance(r.geography, i.ref_pt)::numeric, 2) AS dist_m
   FROM rsus r
   JOIN intersections i ON ST_DWithin(r.geography, i.ref_pt, 50000)
   ORDER BY dist_m
   LIMIT 5;
   ```
7. **Cut over application traffic** and keep the previous PVC/snapshot until post-upgrade verification is complete.

## 5. Companion GKE Helm Updates (`cdot-cv-gcp`)

After this PR merges to `develop` and CI publishes `ghcr.io/cdot-cv/cvmanager-psql-client:sha-<short-sha>`, update the companion Helm configuration in `cdot-cv-gcp`:

- `GKE/values-dev.yaml` and `GKE/values-test.yaml`: pin `postgres.image` to `postgis/postgis:15-3.7@sha256:d502e894101e8b0283ce7add27db965d15afd487414ed6ff52d59a7ee8fe5150`.
- `GKE/values-prod.yaml`: pin `postgres.image` to `postgis/postgis:16-3.7@sha256:7c8b8ae51a120441fc62a8ff5a3109dd9d8f5f118394092b43d35615bc42bfbf`.
- `GKE/cv-manager/templates/cv-manager-api.yaml` (and `values-{dev,test,prod}.yaml`): replace floating `postgres:15-alpine` in `wait-for-migrations` with the published `ghcr.io/cdot-cv/cvmanager-psql-client:sha-<short-sha>` image (or pin by digest).
