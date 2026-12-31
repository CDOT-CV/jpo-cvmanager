"""Docker integration tests for supported local PostgreSQL upgrades."""

import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest
import uuid

from upgrade_compose_postgres import DATA_DIR, ROOT, docker, output, query, wait_for_postgres


LEGACY_IMAGES = {
    15: "postgis/postgis:15-3.4@sha256:3f4a5d48e0be9580ed70ed618cd039ce57bbb2dd113053d3836e28513f1f87cd",
    16: "postgis/postgis:16-3.4@sha256:44126d872ac91993766c341e369c539e8196614321765d36a6f1bab0419a5fa5",
}
USER = "upgrade_admin"


def test_environment(project):
    return {
        **os.environ, "DOCKER_HOST_IP": "localhost", "CV_MANAGER_PG_VOLUME": f"{project}_pgdb",
        "PG_DB_USER": USER, "PG_DB_PASS": "upgrade-test-only", "PG_DB_NAME": "postgres",
    }


class ComposePostgresUpgradeTest(unittest.TestCase):
    def test_fresh_compose_install(self):
        project = f"cv-fresh-test-{uuid.uuid4().hex[:10]}"
        postgres = f"{project}-postgres"
        compose = ["compose", "--project-name", project, "--profile", "cvmanager_postgres"]
        env = test_environment(project)
        env["CV_MANAGER_PG_VOLUME"] = ""
        self.addCleanup(docker, *compose, "down", "--volumes", env=env)
        # Remove only the one-off container created by this test.
        self.addCleanup(subprocess.run, ["docker", "rm", "-fv", postgres], check=False)
        docker(*compose, "run", "-d", "--no-deps", "--name", postgres, "cvmanager_postgres", env=env)
        wait_for_postgres(postgres, USER)
        self.assertEqual(output("inspect", "-f", "{{range .Mounts}}{{if eq .Destination \"/var/lib/postgresql/data\"}}{{.Name}}{{end}}{{end}}", postgres),
                         f"{project}_pgdb")
        self.flyway(f"{project}_default", postgres, "migrate")
        self.assertEqual(query(postgres, USER, "postgres",
                               "SELECT count(*) FROM flyway_schema_history WHERE success"), "16")

    def test_upgrade_from_postgresql_15(self):
        self.restore_and_cutover(15)

    def test_upgrade_from_postgresql_16(self):
        self.restore_and_cutover(16)

    def restore_and_cutover(self, source_major):
        source_image = LEGACY_IMAGES[source_major]
        project = f"cv-upgrade-test-{uuid.uuid4().hex[:10]}"
        source_volume = f"{project}_pgdb"
        postgres = f"{project}-postgres"
        test_env = test_environment(project)
        compose = ["compose", "--project-name", project, "--profile", "cvmanager_postgres"]
        config = json.loads(docker(*compose, "config", "--format", "json",
                                   env=test_env, stdout=subprocess.PIPE, text=True).stdout)
        self.assertEqual(config["services"]["cvmanager_postgres"]["environment"]["PGDATA"], DATA_DIR)
        self.addCleanup(subprocess.run, ["docker", "volume", "rm", source_volume], check=False)
        self.addCleanup(subprocess.run, ["docker", "network", "rm", project], check=False)
        self.addCleanup(subprocess.run, ["docker", "rm", "-fv", postgres], check=False)
        docker("volume", "create", source_volume)
        docker("network", "create", project)
        docker(
            "run", "-d", "--name", postgres, "--network", project,
            "--label", f"com.docker.compose.project={project}",
            "--label", "com.docker.compose.service=cvmanager_postgres",
            "--label", "com.docker.compose.oneoff=False",
            "--label", "com.docker.compose.config-hash=upgrade-test",
            "-e", "POSTGRES_USER=upgrade_admin", "-e", "POSTGRES_PASSWORD=upgrade-test-only",
            "-e", "POSTGRES_DB=postgres", "-v", f"{source_volume}:{DATA_DIR}", source_image,
        )
        wait_for_postgres(postgres, "upgrade_admin")
        self.flyway(project, postgres, "migrate")
        query(postgres, "upgrade_admin", "postgres", """
            CREATE ROLE cv_reader LOGIN PASSWORD 'reader-test-only';
            CREATE SCHEMA IF NOT EXISTS keycloak;
            CREATE TABLE keycloak.realm (id text PRIMARY KEY);
            INSERT INTO keycloak.realm VALUES ('test-realm');
            GRANT USAGE ON SCHEMA keycloak TO cv_reader;
            GRANT SELECT ON keycloak.realm TO cv_reader;
        """)
        query(postgres, "upgrade_admin", "postgres", "CREATE DATABASE extra_db")
        query(postgres, "upgrade_admin", "extra_db",
              "CREATE TABLE extra_data AS SELECT 'preserved'::text AS value")
        query(postgres, "upgrade_admin", "postgres",
              "CREATE TABLE tiger.upgrade_test_data AS SELECT 'preserved'::text AS value")

        with tempfile.TemporaryDirectory(prefix="cv-postgres-test-") as temp:
            def upgrade(directory, *flags):
                return subprocess.run(
                    [sys.executable, str(Path(__file__).with_name("upgrade_compose_postgres.py")),
                     "--project-name", project,
                     "--backup-dir", str(Path(temp) / directory), *flags],
                    cwd=ROOT, env=test_env, capture_output=True, text=True,
                )

            running = upgrade("running")
            self.assertNotEqual(running.returncode, 0)
            self.assertIn("Stop Compose project", running.stderr)
            self.assertFalse((Path(temp) / "running").exists())

            docker("stop", postgres)
            wrong_version = subprocess.run(
                ["docker", *compose, "run", "--rm", "--no-deps", "cvmanager_postgres"],
                cwd=ROOT, env=test_env, capture_output=True, text=True,
            )
            self.assertNotEqual(wrong_version.returncode, 0)
            self.assertIn("database files are incompatible with server", wrong_version.stderr)
            self.addCleanup(subprocess.run, ["docker", "network", "rm", f"{project}_default"], check=False)

            blocked = upgrade("blocked", "--source-image", source_image)
            self.assertNotEqual(blocked.returncode, 0)
            self.assertIn("requires extensions missing", blocked.stderr)
            self.assertIn("postgis_tiger_geocoder", blocked.stderr)
            self.assertTrue((Path(temp) / "blocked" / "roles.sql").is_file())
            self.assertTrue(list((Path(temp) / "blocked").glob("database-*.dump")))
            self.assertFalse(output("volume", "ls", "-q", "--filter", f"name={project}_pgdb_upgrade_"))

            restored = upgrade("retry", "--omit-tiger-geocoder")
            match = re.search(r"^Verified target volume: (\S+)", restored.stdout, re.MULTILINE)
            self.assertEqual(restored.returncode, 0, restored.stdout + restored.stderr)
            self.assertIn(f"Restoring PostgreSQL {source_major} into PostgreSQL 18", restored.stdout)
            self.assertIsNotNone(match, restored.stdout)
            target_volume = match.group(1)
            cutover_env = {**test_env, "CV_MANAGER_PG_VOLUME": target_volume}
            upgraded = f"{project}-upgraded"
            try:
                docker(*compose, "run", "-d", "--no-deps", "--name", upgraded,
                       "cvmanager_postgres", env=cutover_env)
                wait_for_postgres(upgraded, "upgrade_admin")
                self.assertEqual(query(upgraded, "upgrade_admin", "postgres",
                                       "SELECT current_setting('server_version_num')::int / 10000"), "18")
                self.assertEqual(query(upgraded, "upgrade_admin", "postgres",
                                       "SELECT count(*) FROM flyway_schema_history WHERE success"), "16")
                self.assertEqual(query(upgraded, "upgrade_admin", "extra_db",
                                       "SELECT value FROM extra_data"), "preserved")
                self.assertEqual(query(upgraded, "cv_reader", "postgres",
                                       "SELECT id FROM keycloak.realm"), "test-realm")
                self.assertEqual(query(upgraded, "upgrade_admin", "postgres",
                                       "SELECT value FROM tiger.upgrade_test_data"), "preserved")
                network = f"{project}_default"
                self.flyway(network, upgraded, "validate")
            finally:
                subprocess.run(["docker", "rm", "-fv", upgraded], check=False)
                subprocess.run(["docker", "volume", "rm", target_volume], check=False)

        docker("start", postgres)
        wait_for_postgres(postgres, "upgrade_admin")
        self.assertEqual(query(postgres, "upgrade_admin", "postgres",
                               "SELECT extname FROM pg_extension WHERE extname = 'postgis_tiger_geocoder'"),
                         "postgis_tiger_geocoder")
        self.assertEqual(query(postgres, "upgrade_admin", "postgres",
                               "SELECT count(*) FROM flyway_schema_history WHERE success"), "16")

    def flyway(self, network, postgres, command):
        docker(
            "run", "--rm", "--network", network,
            "-v", f"{ROOT / 'resources/db/migration'}:/flyway/sql:ro",
            "-v", f"{ROOT / 'resources/db/flyway.toml'}:/flyway/conf/flyway.toml:ro",
            "flyway/flyway:13.15.0-alpine", f"-url=jdbc:postgresql://{postgres}:5432/postgres",
            "-user=upgrade_admin", "-password=upgrade-test-only", command,
        )


if __name__ == "__main__":
    unittest.main()
