"""
Tests for Investigation Workflow
"""

import unittest
import json
from pathlib import Path
from unittest.mock import Mock, patch

from modules.investigation.service import InvestigationService
from modules.investigation.persistence import InvestigationPersistence


class TestInvestigationService(unittest.TestCase):
    def setUp(self):
        self.service = InvestigationService(
            archive_path="data/phish_sample_30k.zip",
            neo4j_driver=Mock(),
        )

    def test_validate_observation_id_valid(self):
        self.assertTrue(self.service._validate_observation_id("obs_5defe88b6365fae970616012cf8ef3a2"))

    def test_validate_observation_id_invalid(self):
        self.assertFalse(self.service._validate_observation_id("invalid_id"))
        self.assertFalse(self.service._validate_observation_id("obs_123"))

    def test_validate_url_valid(self):
        self.assertTrue(self.service._validate_url("http://example.com"))
        self.assertTrue(self.service._validate_url("https://example.com/path"))

    def test_validate_url_invalid(self):
        self.assertFalse(self.service._validate_url("not a url"))
        self.assertFalse(self.service._validate_url(""))

    def test_generate_investigation_id(self):
        obs_id = "obs_5defe88b6365fae970616012cf8ef3a2"
        inv_id = self.service._generate_investigation_id(obs_id)
        self.assertTrue(inv_id.startswith("inv_"))
        self.assertEqual(len(inv_id), 36)  # inv_ + 32 hex chars

    def test_generate_similarity_explanation(self):
        features = {"url_similarity": 0.8, "html_similarity": 0.6}
        explanation = self.service._generate_similarity_explanation(features)
        self.assertIn("url_similarity", explanation)
        self.assertIn("html_similarity", explanation)

    def test_generate_similarity_explanation_empty(self):
        explanation = self.service._generate_similarity_explanation({})
        self.assertEqual(explanation, "Similarity based on graph connectivity")

    def test_investigation_persists_similarity_for_shared_graph_entities(self):
        candidate_id = "obs_11111111111111111111111111111111"
        observation_id = "obs_22222222222222222222222222222222"
        self.service.neo4j_driver.run_read.return_value = [{
            "observation_id": candidate_id,
            "url": "https://example.com/account/verify",
            "domain": "example.com",
            "ip": "192.0.2.10",
            "country_code": "US",
            "asn": "AS64500",
            "brand": "Example Bank",
            "family_id": "campaign_a",
        }]
        self.service.similarity_persistence = Mock()
        self.service.similarity_persistence.batch_persist_similarities.return_value = 1
        observation = {
            "observation_id": observation_id,
            "url": {
                "raw": "https://example.com/account/login",
                "host": "example.com",
                "domain": "example.com",
            },
            "network": {"ip": "192.0.2.10", "country_code": "US", "asn": "AS64500"},
            "label": {"ground_truth": {"target_brand": "Example Bank"}},
            "source": {"family_id": "campaign_a"},
        }

        count = self.service._persist_candidate_similarities(observation)

        self.assertEqual(count, 1)
        similarities = self.service.similarity_persistence.batch_persist_similarities.call_args.args[0]
        self.assertEqual(len(similarities), 1)
        self.assertEqual(
            (similarities[0]["observation_id_1"], similarities[0]["observation_id_2"]),
            tuple(sorted((observation_id, candidate_id))),
        )
        self.assertGreaterEqual(similarities[0]["similarity_score"], 0.3)

    def test_related_query_reads_json_encoded_contributing_features(self):
        features = [{"feature": "network_ip_match", "value": 1.0, "contribution": 0.7}]
        self.service.neo4j_driver.run_read.return_value = [{
            "obs_id": "obs_11111111111111111111111111111111",
            "score": 0.7,
            "explanation": "Shared network IP",
            "features": json.dumps(features),
        }]

        related = self.service._retrieve_related_observations(
            "obs_22222222222222222222222222222222"
        )

        self.assertEqual(related[0]["feature_contributions"]["network_ip_match"], 0.7)
        query = self.service.neo4j_driver.run_read.call_args.args[0]
        self.assertIn("properties(r).contributing_features", query)

    def test_graph_intelligence_computes_community_and_pagerank(self):
        related = [
            {"observation_id": "obs_11111111111111111111111111111111", "similarity_score": 1.0},
            {"observation_id": "obs_33333333333333333333333333333333", "similarity_score": 0.8},
        ]
        observation_id = "obs_22222222222222222222222222222222"

        community = self.service._retrieve_community_info(observation_id, related)
        ranking = self.service._retrieve_entity_ranking(observation_id, related)

        self.assertEqual(community["cluster_size"], 3)
        self.assertEqual(community["edge_count"], 2)
        self.assertGreater(ranking["observation_rank"], 0)
        self.assertEqual(ranking["population_size"], 3)

    def test_temporal_analysis_uses_capture_timestamps(self):
        observation_id = "obs_22222222222222222222222222222222"
        self.service.neo4j_driver.run_read.return_value = [
            {"observation_id": observation_id, "captured_at": "2020-06-18T07:57:00Z"},
            {"observation_id": "obs_11111111111111111111111111111111", "captured_at": "2020-06-17T07:57:00Z"},
        ]

        temporal = self.service._retrieve_temporal_info(observation_id)

        self.assertEqual(temporal["observations_in_window"], 2)
        self.assertEqual(temporal["window_days"], 7)
        self.assertIn("2020-", temporal["time_bucket"])

    def test_investigation_deduplicates_propagated_cv_warning(self):
        observation_id = "obs_22222222222222222222222222222222"
        warning = {
            "code": "W_CV_BRAND_MATCH_UNAVAILABLE",
            "message": "Candidate crops are available; brand matching is unavailable",
            "artifact_ref": "data/reference_brands",
        }
        module_results = {
            "url": {"status": "success", "warnings": []},
            "html_nlp": {"status": "success", "warnings": []},
            "ocr": {"status": "success", "warnings": []},
            "computer_vision": {"status": "partial", "warnings": [warning]},
            "multimodal_fusion": {
                "status": "partial",
                "warnings": [{**warning, "message": f"computer_vision: {warning['message']}"}],
            },
        }
        observation = {
            "observation_id": observation_id,
            "url": {"raw": "https://example.com"},
        }

        with (
            patch.object(self.service, "_run_observation_analysis", return_value=module_results),
            patch.object(self.service, "_retrieve_related_observations", return_value=[]),
            patch.object(self.service, "_retrieve_near_duplicates", return_value=[]),
            patch.object(self.service, "_retrieve_community_info", return_value=None),
            patch.object(self.service, "_retrieve_entity_ranking", return_value=None),
            patch.object(self.service, "_retrieve_temporal_info", return_value=None),
        ):
            report = self.service.investigate(
                observation_id,
                observation_data=observation,
            )

        cv_warnings = [
            item for item in report["warnings"]
            if item["code"] == "W_CV_BRAND_MATCH_UNAVAILABLE"
        ]
        self.assertEqual(len(cv_warnings), 1)

    def test_archive_search_uses_scalar_url_properties(self):
        self.service.neo4j_driver.run_read.side_effect = [[{"total": 0}], []]

        result = self.service.list_database_observations(search="example.com")

        search_query = self.service.neo4j_driver.run_read.call_args_list[0].args[0]
        self.assertIn("u.raw_url, u.url", search_query)
        self.assertNotIn("toString(properties(u))", search_query)
        self.assertEqual(result["matched_count"], 0)

    @patch.object(InvestigationService, '_get_observation_by_id')
    def test_investigate_invalid_observation_id(self, mock_get):
        mock_get.return_value = None
        report = self.service.investigate("invalid_id", input_type="observation_id")
        self.assertEqual(report["status"], "error")
        self.assertTrue(any(w["code"] == "INVALID_OBSERVATION_ID" for w in report["warnings"]))

    @patch.object(InvestigationService, '_get_observation_by_id')
    def test_investigate_observation_not_found(self, mock_get):
        mock_get.return_value = None
        report = self.service.investigate("obs_1234567890abcdef1234567890abcdef", input_type="observation_id")
        self.assertEqual(report["status"], "error")
        self.assertTrue(any(w["code"] == "OBSERVATION_NOT_FOUND" for w in report["warnings"]))


class TestInvestigationPersistence(unittest.TestCase):
    def setUp(self):
        self.output_dir = Path("output/test_investigations")
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.persistence = InvestigationPersistence(
            neo4j_driver=None,
            output_dir=str(self.output_dir),
        )

    def tearDown(self):
        # Clean up test files
        import shutil
        if self.output_dir.exists():
            shutil.rmtree(self.output_dir)

    def test_persist_to_filesystem(self):
        report = {
            "investigation_id": "inv_test1234567890abcdef1234567890ab",
            "observation_id": "obs_test1234567890abcdef1234567890ab",
            "status": "success",
            "created_at": "2024-01-01T00:00:00Z",
        }

        filepath = self.persistence.persist_to_filesystem(report)

        self.assertTrue(Path(filepath).exists())

        with open(filepath, "r") as f:
            loaded_report = json.load(f)

        self.assertEqual(loaded_report["investigation_id"], report["investigation_id"])

    def test_persist_both_backends(self):
        report = {
            "investigation_id": "inv_test1234567890abcdef1234567890ab",
            "observation_id": "obs_test1234567890abcdef1234567890ab",
            "status": "success",
            "created_at": "2024-01-01T00:00:00Z",
        }

        result = self.persistence.persist(report, neo4j=False, filesystem=True)

        self.assertIsNotNone(result["filesystem"])
        self.assertEqual(result["neo4j"], None)


if __name__ == "__main__":
    unittest.main()
