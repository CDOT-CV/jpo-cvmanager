"""Regression tests for the OpenAPI contract comparison."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class ContractDiffTest(unittest.TestCase):
    def setUp(self):
        self.spec = {
            "openapi": "3.0.3",
            "info": {"title": "Test API", "version": "1"},
            "servers": [{"url": "http://localhost:8089"}],
            "security": [{"oauth": []}],
            "components": {
                "securitySchemes": {
                    "oauth": {
                        "type": "oauth2",
                        "flows": {
                            "clientCredentials": {
                                "tokenUrl": "https://auth.example.test/token",
                                "scopes": {},
                            }
                        },
                    },
                    "key": {"type": "apiKey", "in": "header", "name": "X-API-Key"},
                }
            },
            "paths": {
                "/inherited": {
                    "get": {"responses": {"200": {"description": "OK"}}}
                },
                "/explicit": {
                    "get": {
                        "security": [{"oauth": []}],
                        "responses": {"200": {"description": "OK"}},
                    }
                },
                "/public": {
                    "get": {
                        "security": [],
                        "responses": {"200": {"description": "OK"}},
                    }
                },
                "/api-key": {
                    "get": {
                        "security": [{"key": []}],
                        "responses": {"200": {"description": "OK"}},
                    }
                },
            },
        }
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.baseline = Path(directory.name) / "baseline.json"
        self.candidate = Path(directory.name) / "candidate.json"
        self.baseline.write_text(json.dumps(self.spec), encoding="utf-8")

    def compare(self):
        self.candidate.write_text(json.dumps(self.spec), encoding="utf-8")
        return subprocess.run(
            [
                sys.executable, str(Path(__file__).with_name("check-diff.py")),
                str(self.baseline), str(self.candidate),
            ],
            capture_output=True, text=True, check=False,
        )

    def test_token_url_change_reports_operations_using_oauth(self):
        oauth = self.spec["components"]["securitySchemes"]["oauth"]
        oauth["flows"]["clientCredentials"]["tokenUrl"] += "-v2"

        result = self.compare()

        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(
            result.stdout.splitlines(),
            ["Modified GET /explicit", "Modified GET /inherited"],
        )

    def test_unused_scheme_change_does_not_report_operations(self):
        schemes = self.spec["components"]["securitySchemes"]
        schemes["unused"] = {"type": "http", "scheme": "bearer"}

        result = self.compare()

        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "")

    def test_deployment_route_prefix_change_is_ignored(self):
        self.spec["servers"][0]["url"] += "/intersection-api"

        result = self.compare()

        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "")

    def test_operation_path_change_is_reported_with_deployment_prefix(self):
        self.spec["servers"][0]["url"] += "/intersection-api"
        paths = self.spec["paths"]
        paths["/published"] = paths.pop("/public")

        result = self.compare()

        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(result.stdout.splitlines(), ["Removed GET /public", "Added GET /published"])


if __name__ == "__main__":
    unittest.main()
