#!/usr/bin/env python3
"""Restore a stopped CV Manager Compose PostgreSQL volume into a new volume."""

import argparse
import json
import os
from pathlib import Path
import subprocess
import time
import uuid


ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = "/var/lib/postgresql/data"
TIGER = "postgis_tiger_geocoder"


def docker(*args, **kwargs):
    return subprocess.run(["docker", *args], cwd=ROOT, check=True, **kwargs)


def output(*args):
    return docker(*args, stdout=subprocess.PIPE, encoding="utf-8").stdout.strip()


def conninfo(database):
    escaped = database.replace("\\", "\\\\").replace("'", "\\'")
    return f"dbname='{escaped}'"


def query(container, user, database, sql):
    return output(
        "exec", "-e", "PGCLIENTENCODING=UTF8", container, "psql", "-XAt", "-v", "ON_ERROR_STOP=1",
        "-U", user, "-d", conninfo(database), "-c", sql,
    )


def wait_for_postgres(container, user):
    for _ in range(120):
        probe = subprocess.run(
            ["docker", "exec", container, "pg_isready", "-h", "127.0.0.1", "-U", user],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        if probe.returncode == 0:
            return
        if output("inspect", "-f", "{{.State.Running}}", container) != "true":
            break
        time.sleep(1)
    raise RuntimeError(f"Database {container} did not start. Inspect the source image and volume configuration.")


def inventory(container, user, database):
    print(f"Inspecting database {database!r}")
    details = query(container, user, database, """
        SELECT json_build_object(
            'locale', json_build_array(
                pg_encoding_to_char(encoding), datlocprovider, datcollate, datctype,
                coalesce(to_jsonb(d)->>'datlocale', to_jsonb(d)->>'daticulocale')
            ),
            'collation_version', datcollversion,
            'extensions', (SELECT json_object_agg(extname, extversion) FROM pg_extension)
        )
        FROM pg_database d WHERE datname = current_database()
    """)
    return json.loads(details)


def database_checks(container, user, database):
    checks = {}
    for table in ("public.flyway_schema_history", "public.rsus", "public.intersections", "keycloak.realm"):
        if not query(container, user, database, f"SELECT to_regclass('{table}')"):
            continue
        sql = f"SELECT count(*) FROM {table}"
        if table == "public.flyway_schema_history":
            sql = f"SELECT md5(string_agg(row_to_json(h)::text, ',' ORDER BY installed_rank)) FROM {table} h"
        checks[table] = query(container, user, database, sql)
    return checks


def dump_database(container, user, database, archive):
    with archive.open("xb") as stream:
        docker("exec", container, "pg_dump", "-Fc", "-U", user,
               "-d", conninfo(database), stdout=stream)


def restore_database(container, user, maintenance, database, archive):
    if database == "template1":
        query(container, user, maintenance, "ALTER DATABASE template1 IS_TEMPLATE false")
    flags = ["--clean", "--if-exists"] if database in ("template1", "postgres") else []
    with archive.open("rb") as stream:
        docker("exec", "-i", container, "pg_restore", "--exit-on-error", "--create",
               *flags, "-U", user, "-d", conninfo(maintenance), stdin=stream)
    if database == "template1":
        query(container, user, maintenance, "ALTER DATABASE template1 IS_TEMPLATE true")


def ensure_stopped(project, volume):
    if output("ps", "-q", "--filter", f"label=com.docker.compose.project={project}"):
        raise RuntimeError(f"Stop Compose project {project!r} before upgrading.")
    if output("ps", "-q", "--filter", f"volume={volume}"):
        raise RuntimeError(f"Stop all containers using {volume!r} before upgrading.")


def upgrade(args):
    compose = ["compose"]
    if args.project_name:
        compose += ["--project-name", args.project_name]
    config = json.loads(output(*compose, "--profile", "cvmanager_postgres", "config", "--format", "json"))
    project = config["name"]
    service = config["services"]["cvmanager_postgres"]
    source_volume = config["volumes"]["pgdb"]["name"]
    user = service["environment"]["POSTGRES_USER"]
    password = service["environment"]["POSTGRES_PASSWORD"]
    target_image = service["image"]

    ensure_stopped(project, source_volume)
    docker("volume", "inspect", source_volume, stdout=subprocess.DEVNULL)
    source_image = args.source_image
    if not source_image:
        containers = output(*compose, "ps", "--all", "--quiet", "cvmanager_postgres").splitlines()
        if len(containers) != 1:
            raise RuntimeError("Provide --source-image with the original volume's upstream PostGIS image.")
        source_image = output("inspect", "-f", "{{.Image}}", containers[0])

    tag = uuid.uuid4().hex[:12]
    source = f"cv-postgres-source-{tag}"
    target = f"cv-postgres-target-{tag}"
    target_volume = f"{project}_pgdb_upgrade_{tag}"
    maintenance = f"cv_upgrade_{tag}"
    backup = args.backup_dir.resolve()
    backup.mkdir(mode=0o700, parents=True)
    print(f"Writing database backups to {backup}", flush=True)
    env = {**os.environ, "POSTGRES_PASSWORD": password}
    created_volumes = []
    containers = []
    ready = False

    def start(name, image, volume, database, extra=()):
        containers.append(name)
        docker(
            "run", "-d", "--name", name, "--network", "none",
            "-e", f"POSTGRES_USER={user}", "-e", "POSTGRES_PASSWORD",
            "-e", f"POSTGRES_DB={database}", "-e", f"PGDATA={DATA_DIR}",
            "--mount", f"type=volume,src={volume},dst={DATA_DIR}",
            *extra, image, env=env, stdout=subprocess.DEVNULL,
        )
        wait_for_postgres(name, user)

    try:
        docker("volume", "create", source, stdout=subprocess.DEVNULL)
        created_volumes.append(source)
        # PostgreSQL starts on a private copy. Even crash recovery cannot change the original.
        source_major = int(output(
            "run", "--rm", "--network", "none", "--entrypoint", "sh",
            "--mount", f"type=volume,src={source_volume},dst=/source,readonly",
            "--mount", f"type=volume,src={source},dst=/copy",
            target_image, "-ec",
            'major=$(cat /source/PG_VERSION); '
            'case "$major" in 15|16) ;; *) echo "Expected a PostgreSQL 15 or 16 volume" >&2; exit 1 ;; esac; '
            'test -z "$(find /source -type l -print -quit)" || { echo "Volumes with symlinks require a manual upgrade" >&2; exit 1; }; '
            'cp -a /source/. /copy/; printf "%s" "$major"',
        ))
        ensure_stopped(project, source_volume)
        start(source, source_image, source, "postgres")
        if int(query(source, user, "template1", "SHOW server_version_num")) // 10_000 != source_major:
            raise RuntimeError(f"The source image does not match PostgreSQL {source_major} on disk.")
        if query(source, user, "template1", "SELECT count(*) FROM pg_database WHERE NOT datallowconn AND datname <> 'template0'") != "0":
            raise RuntimeError("The source contains a database that disallows connections. Upgrade it manually.")
        databases = json.loads(query(source, user, "template1", """
            SELECT json_agg(datname ORDER BY (datname = 'template1') DESC, datname)
            FROM pg_database WHERE datallowconn
        """))

        roles = backup / "roles.sql"
        with roles.open("xb") as stream:
            docker("exec", "-e", "PGCLIENTENCODING=UTF8", source, "pg_dumpall", "--roles-only", "--quote-all-identifiers",
                   "-U", user, "-l", "template1", stdout=stream)
        details = {}
        archives = {}
        for index, database in enumerate(databases):
            details[database] = inventory(source, user, database)
            archives[database] = backup / f"database-{index}.dump"
            dump_database(source, user, database, archives[database])
        (backup / "databases.json").write_text(
            json.dumps({db: {"archive": archives[db].name, **details[db]} for db in databases}, indent=2),
            encoding="utf-8",
        )

        docker("volume", "create", "--label", f"com.docker.compose.project={project}",
               "--label", "com.docker.compose.volume=pgdb", target_volume, stdout=subprocess.DEVNULL)
        created_volumes.append(target_volume)
        # Restore into an empty cluster. The source dumps provide the PostGIS objects.
        start(target, target_image, target_volume, maintenance,
              extra=("--tmpfs", "/docker-entrypoint-initdb.d"))
        target_major = int(query(target, user, maintenance, "SHOW server_version_num")) // 10_000
        if target_major < source_major:
            raise RuntimeError(f"Target PostgreSQL {target_major} is older than source PostgreSQL {source_major}.")
        print(f"Restoring PostgreSQL {source_major} into PostgreSQL {target_major}", flush=True)
        available = set(json.loads(query(target, user, maintenance, "SELECT json_agg(name) FROM pg_available_extensions")))
        for database, detail in details.items():
            missing = detail["extensions"].keys() - available
            if missing == {TIGER} and args.omit_tiger_geocoder:
                query(source, user, database, "DROP EXTENSION postgis_tiger_geocoder RESTRICT")
                archive = archives[database].with_suffix(".without-tiger.dump")
                dump_database(source, user, database, archive)
                archives[database] = archive
                del detail["extensions"][TIGER]
            elif missing:
                raise RuntimeError(f"{database!r} requires extensions missing from the target: {', '.join(sorted(missing))}.")

        # Both clusters already have this bootstrap role. Keep all of its attributes and grants.
        bootstrap = ('CREATE ROLE "' + user.replace('"', '""') + '";').encode()
        lines = roles.read_bytes().splitlines(keepends=True)
        if sum(line.rstrip(b"\r\n") == bootstrap for line in lines) != 1:
            raise RuntimeError("Could not identify the existing bootstrap role in the roles backup.")
        roles_sql = b"".join(line for line in lines if line.rstrip(b"\r\n") != bootstrap)
        docker("exec", "-i", target, "psql", "-X", "-q", "-v", "ON_ERROR_STOP=1",
               "-U", user, "-d", maintenance, input=roles_sql)
        for database, archive in archives.items():
            restore_database(target, user, maintenance, database, archive)
            actual = inventory(target, user, database)
            if actual["locale"] != details[database]["locale"]:
                raise RuntimeError(f"Restored database locale differs for {database!r}.")
            if actual["extensions"].keys() != details[database]["extensions"].keys():
                raise RuntimeError(f"Restored extension inventory differs for {database!r}.")
            if database_checks(source, user, database) != database_checks(target, user, database):
                raise RuntimeError(f"Restored CV Manager data differs for {database!r}.")
            if "postgis" in actual["extensions"] and query(
                target, user, database,
                "SELECT ST_DWithin(ST_Point(0, 0), ST_Point(1, 0), 2)",
            ) != "t":
                raise RuntimeError(f"Spatial query failed for {database!r}.")
            if query(target, user, database, """
                SELECT EXISTS (SELECT FROM pg_index WHERE NOT indisvalid)
                    OR EXISTS (SELECT FROM pg_collation
                               WHERE collversion <> pg_collation_actual_version(oid))
                    OR EXISTS (SELECT FROM pg_database WHERE datname = current_database()
                               AND datcollversion <> pg_database_collation_actual_version(oid))
            """) != "f":
                raise RuntimeError(f"Invalid indexes or a collation version mismatch in {database!r}.")
        docker(
            "exec", "-e", "PGPASSWORD", target, "psql", "-XAt", "-v", "ON_ERROR_STOP=1",
            "-h", "127.0.0.1", "-U", user, "-d", maintenance, "-c", "SELECT 1",
            env={**os.environ, "PGPASSWORD": password}, stdout=subprocess.DEVNULL,
        )
        docker("exec", target, "dropdb", "-U", user, maintenance)
        docker("exec", target, "vacuumdb", "-U", user, "--all", "--analyze-in-stages", "--quiet")
        ensure_stopped(project, source_volume)
        docker("stop", target, stdout=subprocess.DEVNULL)
        ready = True
    finally:
        for name in reversed(containers):
            subprocess.run(["docker", "rm", "-fv", name], stdout=subprocess.DEVNULL, check=False)
        for volume in reversed(created_volumes):
            if volume != target_volume or not ready:
                subprocess.run(["docker", "volume", "rm", volume], stdout=subprocess.DEVNULL, check=False)

    print(f"Verified target volume: {target_volume}")
    print(f"Set CV_MANAGER_PG_VOLUME={target_volume} in the Compose environment before starting the project.")
    print(f"Original volume retained: {source_volume}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project-name", help="Compose project name, if started with -p")
    parser.add_argument("--backup-dir", type=Path, required=True, help="New private directory for database and role backups")
    parser.add_argument("--source-image", help="Original PostGIS image, when the stopped Compose container is unavailable")
    parser.add_argument("--omit-tiger-geocoder", action="store_true",
                        help="Omit unsupported Tiger geocoder data after backing it up. Use only if confirmed unused.")
    try:
        upgrade(parser.parse_args())
    except subprocess.CalledProcessError as exc:
        parser.exit(1, f"Upgrade failed (Docker exit status {exc.returncode}). The original volume was retained.\n")
    except (OSError, RuntimeError) as exc:
        parser.exit(1, f"Upgrade failed: {exc}\n")


if __name__ == "__main__":
    main()
