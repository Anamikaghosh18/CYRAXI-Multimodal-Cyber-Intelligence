"""
Tests for Graph AI Modules
"""

import unittest
import json
from io import BytesIO

from modules.graph_ai.candidate_generation.strategy import CandidateGenerator
from modules.graph_ai.feature_extraction.pairwise_features import (
    PairwiseFeatureExtractor,
    compute_perceptual_hash,
)
from modules.graph_ai.similarity.scorer import SimilarityScorer
from modules.graph_ai.graph_adapter.similarity_persistence import SimilarityPersistence


class FakeSimilarityDriver:
    def __init__(self):
        self.write_calls = []
        self.query_rows = []
        self.query_calls = []

    def run_write(self, query, params=None):
        self.write_calls.append((query, params))

    def run_query(self, query, params=None):
        self.query_calls.append((query, params))
        return self.query_rows


class TestSimilarityPersistence(unittest.TestCase):
    def setUp(self):
        self.driver = FakeSimilarityDriver()
        self.persistence = SimilarityPersistence.__new__(SimilarityPersistence)
        self.persistence.driver = self.driver

    def test_batch_uses_one_write_and_json_encodes_features(self):
        feature_rows = [{"feature": "url_exact_match", "value": 1.0}]
        similarities = [
            {
                "observation_id_1": "obs_1",
                "observation_id_2": "obs_2",
                "similarity_score": 0.9,
                "category": "high",
                "contributing_features": feature_rows,
                "explanation": "URL match",
                "algorithm_version": "1.0.0",
                "computed_at": "2026-12-07T00:00:00+00:00",
            },
            {
                "observation_id_1": "obs_3",
                "observation_id_2": "obs_4",
                "similarity_score": 0.8,
                "category": "high",
                "contributing_features": feature_rows,
                "explanation": "URL match",
                "algorithm_version": "1.0.0",
                "computed_at": "2026-12-07T00:00:00+00:00",
            },
        ]

        count = self.persistence.batch_persist_similarities(similarities, "run_1")

        self.assertEqual(count, 2)
        self.assertEqual(len(self.driver.write_calls), 1)
        query, params = self.driver.write_calls[0]
        self.assertIn("UNWIND $rows", query)
        self.assertEqual(json.loads(params["rows"][0]["features"]), feature_rows)

    def test_get_similar_observations_decodes_features(self):
        feature_rows = [{"feature": "url_exact_match", "value": 1.0}]
        self.driver.query_rows = [{"features": json.dumps(feature_rows)}]

        results = self.persistence.get_similar_observations("obs_1")

        self.assertEqual(results[0]["features"], feature_rows)
        self.assertIn("-[r:CANDIDATE_SIMILAR_TO]-", self.driver.query_calls[0][0])


class TestCandidateGenerator(unittest.TestCase):
    def setUp(self):
        self.gen = CandidateGenerator(
            max_candidates_per_obs=10,
            use_domain_index=True,
            use_ip_index=True,
            use_brand_index=True,
        )

    def test_add_observation(self):
        self.gen.add_observation("obs_1", {
            "url": "http://example.com",
            "domain": "example.com",
            "ip": "1.2.3.4",
            "brand": "TestBrand",
        })
        self.assertEqual(len(self.gen.observation_data), 1)
        self.assertIn("example.com", self.gen.domain_index)
        self.assertIn("1.2.3.4", self.gen.ip_index)
        self.assertIn("TestBrand", self.gen.brand_index)

    def test_generate_candidates_shared_domain(self):
        self.gen.add_observation("obs_1", {"domain": "example.com", "ip": "1.2.3.4"})
        self.gen.add_observation("obs_2", {"domain": "example.com", "ip": "5.6.7.8"})

        candidates = list(self.gen.generate_candidates("obs_1"))
        self.assertGreater(len(candidates), 0)

        methods = [c[2] for c in candidates]
        self.assertIn("shared_domain", methods)

    def test_candidate_pairs_are_unique_and_limited(self):
        gen = CandidateGenerator(max_candidates_per_obs=1)
        gen.add_observation("obs_1", {"domain": "example.com", "ip": "1.2.3.4"})
        gen.add_observation("obs_2", {"domain": "example.com", "ip": "1.2.3.4"})
        gen.add_observation("obs_3", {"domain": "example.com", "ip": "1.2.3.4"})

        candidates = list(gen.generate_candidates("obs_1"))

        self.assertEqual(len(candidates), 1)
        self.assertEqual(candidates[0][2], "shared_domain")

    def test_all_candidates_do_not_repeat_reverse_pairs(self):
        gen = CandidateGenerator(max_candidates_per_obs=10)
        gen.add_observation("obs_1", {"domain": "example.com", "ip": "1.2.3.4"})
        gen.add_observation("obs_2", {"domain": "example.com", "ip": "1.2.3.4"})

        candidates = list(gen.generate_candidates())

        self.assertEqual(len(candidates), 1)

    def test_statistics(self):
        self.gen.add_observation("obs_1", {"domain": "example.com", "ip": "1.2.3.4", "brand": "BrandA"})
        self.gen.add_observation("obs_2", {"domain": "example.com", "ip": "5.6.7.8", "brand": "BrandB"})

        stats = self.gen.get_statistics()
        self.assertEqual(stats["total_observations"], 2)
        self.assertEqual(stats["unique_domains"], 1)
        self.assertEqual(stats["unique_ips"], 2)
        self.assertEqual(stats["unique_brands"], 2)


class TestPairwiseFeatureExtractor(unittest.TestCase):
    def setUp(self):
        self.extractor = PairwiseFeatureExtractor()
        self.extractor.cache_observation("obs_1", {
            "url": "http://example.com/login",
            "domain": "example.com",
            "ip": "1.2.3.4",
            "brand": "TestBrand",
        })
        self.extractor.cache_observation("obs_2", {
            "url": "http://example.com/login",
            "domain": "example.com",
            "ip": "1.2.3.4",
            "brand": "TestBrand",
        })

    def test_extract_url_features(self):
        features = self.extractor.extract_features("obs_1", "obs_2")
        self.assertIn("url_exact_match", features)
        self.assertEqual(features["url_exact_match"], 1.0)
        self.assertIn("url_domain_match", features)
        self.assertEqual(features["url_domain_match"], 1.0)

    def test_extract_different_urls(self):
        self.extractor.cache_observation("obs_3", {
            "url": "http://different.com",
            "domain": "different.com",
        })
        features = self.extractor.extract_features("obs_1", "obs_3")
        self.assertEqual(features["url_exact_match"], 0.0)
        self.assertEqual(features["url_domain_match"], 0.0)

    def test_cache_precomputes_and_reuses_url_and_ocr_tokens(self):
        self.extractor.cache_observation("obs_3", {
            "url": "https://example.com/account/login",
            "ocr_text": "Sign in to your account",
        })
        self.extractor.cache_observation("obs_4", {
            "url": "https://example.net/account/verify",
            "ocr_text": "Sign in to verify account",
        })

        features = self.extractor.extract_features("obs_3", "obs_4")
        cached = self.extractor.observation_cache["obs_3"]

        self.assertNotIn("ocr_text", cached)
        self.assertEqual(cached["_url_path_tokens"], {"", "account", "login"})
        self.assertEqual(features["ocr_text_jaccard"], 4 / 6)

    def test_registered_domain_does_not_match_shared_public_suffix(self):
        self.extractor.cache_observation("obs_3", {
            "url": "https://brand.co.uk/login",
            "domain": "brand.co.uk",
            "host": "login.brand.co.uk",
        })
        self.extractor.cache_observation("obs_4", {
            "url": "https://other.co.uk/login",
            "domain": "other.co.uk",
            "host": "login.other.co.uk",
        })

        features = self.extractor.extract_features("obs_3", "obs_4")

        self.assertEqual(features["url_registered_domain_match"], 0.0)

    def test_screenshot_hash_similarity_uses_hamming_distance(self):
        self.extractor.cache_observation("obs_3", {
            "url": "https://example.com/a",
            "screenshot_phash": "0000000000000000",
        })
        self.extractor.cache_observation("obs_4", {
            "url": "https://example.com/b",
            "screenshot_phash": "0000000000000001",
        })

        features = self.extractor.extract_features("obs_3", "obs_4")

        self.assertEqual(features["screenshot_phash_match"], 63 / 64)

    def test_perceptual_hash_is_stable_for_image_bytes(self):
        try:
            from PIL import Image, ImageDraw
        except ImportError:
            self.skipTest("Pillow is required to create the screenshot fixture")

        image = Image.new("RGB", (32, 32), "white")
        ImageDraw.Draw(image).rectangle((0, 0, 15, 31), fill="black")
        buffer = BytesIO()
        image.save(buffer, format="PNG")
        image_bytes = buffer.getvalue()

        try:
            image_hash = compute_perceptual_hash(image_bytes)
        except ImportError:
            self.skipTest("NumPy is required for screenshot hashing")

        self.assertEqual(len(image_hash), 16)
        self.assertEqual(image_hash, compute_perceptual_hash(image_bytes))


class TestSimilarityScorer(unittest.TestCase):
    def setUp(self):
        self.scorer = SimilarityScorer()

    def test_compute_similarity_high_score(self):
        features = {
            "url_exact_match": 1.0,
            "url_domain_match": 1.0,
            "network_ip_match": 1.0,
        }
        result = self.scorer.compute_similarity("obs_1", "obs_2", features)
        self.assertGreater(result["similarity_score"], 0.5)
        self.assertIn("contributing_features", result)
        self.assertIn("explanation", result)

    def test_compute_similarity_low_score(self):
        features = {
            "url_exact_match": 0.0,
            "url_domain_match": 0.0,
        }
        result = self.scorer.compute_similarity("obs_1", "obs_2", features)
        self.assertLess(result["similarity_score"], 0.5)
        self.assertEqual(result["category"], "low")

    def test_zero_match_features_reduce_score(self):
        with_mismatch = self.scorer.compute_similarity("obs_1", "obs_2", {
            "url_exact_match": 1.0,
            "url_domain_match": 0.0,
        })
        without_mismatch = self.scorer.compute_similarity("obs_1", "obs_2", {
            "url_exact_match": 1.0,
        })

        self.assertLess(with_mismatch["similarity_score"], without_mismatch["similarity_score"])

    def test_hard_constraint_different_brands(self):
        obs_data_1 = {"brand": "BrandA"}
        obs_data_2 = {"brand": "BrandB"}
        features = {"url_exact_match": 1.0}

        result = self.scorer.compute_similarity(
            "obs_1", "obs_2", features, obs_data_1, obs_data_2
        )
        self.assertTrue(result["constraint_applied"])
        self.assertLessEqual(result["similarity_score"], 0.5)


if __name__ == "__main__":
    unittest.main()
