import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from modules.graph_enrichment_mapper.api.server import create_app


class TestGraphApiHealth(unittest.TestCase):
    @patch("modules.graph_enrichment_mapper.api.server.Neo4jDriver")
    def test_health_connects_lazily_and_reports_neo4j_status(self, driver_class):
        driver = driver_class.return_value
        driver.run_query.return_value = [{"ping": 1}]

        with TestClient(create_app()) as client:
            response = client.get("/health")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "healthy")
        self.assertEqual(response.json()["neo4j"], "connected")
        driver.connect.assert_called_once()
        driver.apply_schema_constraints.assert_called_once()

    @patch("modules.graph_enrichment_mapper.api.server.Neo4jDriver")
    def test_health_reports_connection_failure(self, driver_class):
        driver_class.return_value.connect.side_effect = RuntimeError("connection refused")

        with TestClient(create_app()) as client:
            response = client.get("/health")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "degraded")
        self.assertIn("connection refused", response.json()["neo4j"])