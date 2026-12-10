import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from modules.dataset_adapter.artifacts import read_artifact
from modules.dataset_adapter.reader import (
    PhishpediaDatasetReader,
    assign_dataset_split,
    generate_observation_id,
)


class TestArtifactReader(unittest.TestCase):

    def test_assign_dataset_split_is_deterministic_and_grouped_by_domain(self):
        first = assign_dataset_split(
            "phishpedia_primary", "record_a",
            {"url": "https://login.example.com/a"},
        )
        repeated = assign_dataset_split(
            "phishpedia_primary", "record_b",
            {"url": "https://login.example.com/b"},
        )
        self.assertIn(first, {"train", "validation", "test"})
        self.assertEqual(first, repeated)

    def test_stream_observations_include_dataset_split(self):
        with tempfile.TemporaryDirectory() as temp:
            archive_path = Path(temp) / "sample.zip"
            with zipfile.ZipFile(archive_path, "w") as archive:
                archive.writestr("record_a/info.txt", "{'url': 'https://example.com/a'}")

            reader = PhishpediaDatasetReader(str(archive_path))
            observation = next(reader.stream_observations(limit=1))

            self.assertIn(observation["dataset"]["split"], {"train", "validation", "test"})

    def test_direct_observation_lookups_use_cached_indexes(self):
        with tempfile.TemporaryDirectory() as temp:
            archive_path = Path(temp) / "sample.zip"
            with zipfile.ZipFile(archive_path, "w") as archive:
                archive.writestr(
                    "record_a/info.txt",
                    "{'url': 'https://example.com/a', 'brand': 'Example'}",
                )
                archive.writestr(
                    "record_b/info.txt",
                    "{'url': 'https://example.net/b', 'brand': 'Other'}",
                )

            reader = PhishpediaDatasetReader(str(archive_path))
            observation_id = reader.get_observation_by_id(
                generate_observation_id("phishpedia_primary", "record_a")
            )
            observation = reader.get_observation_by_url("https://example.net/b")
            repeated = reader.get_observation_by_url("https://example.net/b")

            self.assertEqual(observation_id["source_record_id"], "record_a")
            self.assertEqual(observation["source_record_id"], "record_b")
            self.assertEqual(repeated["observation_id"], observation["observation_id"])
            self.assertIsNotNone(reader._record_by_url)

    def test_stream_reuses_zip_directory_index(self):
        with tempfile.TemporaryDirectory() as temp:
            archive_path = Path(temp) / "sample.zip"
            with zipfile.ZipFile(archive_path, "w") as archive:
                archive.writestr("record_a/info.txt", "{}")
                archive.writestr("record_b/info.txt", "{}")

            reader = PhishpediaDatasetReader(str(archive_path))
            original_namelist = zipfile.ZipFile.namelist
            calls = 0

            def counted_namelist(archive):
                nonlocal calls
                calls += 1
                return original_namelist(archive)

            with patch.object(zipfile.ZipFile, "namelist", counted_namelist):
                first = list(reader.stream_observations(limit=1))
                second = list(reader.stream_observations(limit=1))

            self.assertEqual(len(first), 1)
            self.assertEqual(len(second), 1)
            self.assertEqual(calls, 1)

    def test_reads_text_from_zip(self):
        with tempfile.TemporaryDirectory() as temp:
            archive_path = Path(temp) / "sample.zip"

            with zipfile.ZipFile(archive_path, "w") as archive:
                archive.writestr("record_a/html.txt", "<html>hello</html>")

            observation = {
                "artifacts": {
                    "html": {
                        "relative_path": "record_a/html.txt",
                        "storage_medium": "zip_entry",
                    }
                }
            }

            result = read_artifact(
                archive_path, observation, "html"
            )
            self.assertEqual(result, "<html>hello</html>")

    def test_missing_artifact_returns_none(self):
        observation = {
            "artifacts": {
                "html": {
                    "relative_path": "record_a/missing.html",
                    "storage_medium": "zip_entry",
                }
            }
        }

        with tempfile.TemporaryDirectory() as temp:
            archive_path = Path(temp) / "sample.zip"

            with zipfile.ZipFile(archive_path, "w"):
                pass

            result = read_artifact(
                archive_path, observation, "html"
            )
            self.assertIsNone(result)

    def test_absent_artifact_reference_returns_none(self):
        result = read_artifact(
            "not_needed.zip", {"artifacts": {}}, "html"
        )
        self.assertIsNone(result)
    def test_reads_binary_screenshot(self):
        from modules.dataset_adapter.artifacts import read_artifact_bytes

        image_bytes = b"\x89PNG\r\n\x1a\nFAKE"

        with tempfile.TemporaryDirectory() as temp:
            archive_path = Path(temp) / "sample.zip"

            with zipfile.ZipFile(archive_path, "w") as archive:
                archive.writestr("record_a/shot.png", image_bytes)

            observation = {
                "artifacts": {
                    "screenshot": {
                        "relative_path": "record_a/shot.png",
                        "format": "png",
                    }
                }
            }

            result = read_artifact_bytes(
                archive_path, observation, "screenshot"
            )
            self.assertEqual(result, image_bytes)

    def test_reads_nested_yolo_coordinates(self):
        with tempfile.TemporaryDirectory() as temp:
            archive_path = Path(temp) / "sample.zip"

            with zipfile.ZipFile(archive_path, "w") as archive:
                archive.writestr(
                    "record_a/yolo_coords.txt", "10 20 100 120"
                )

            observation = {
                "artifacts": {
                    "auxiliary": {
                        "yolo_coords_path": "record_a/yolo_coords.txt"
                    }
                }
            }

            result = read_artifact(
                archive_path, observation, "yolo_coords"
            )
            self.assertEqual(result, "10 20 100 120")



if __name__ == "__main__":
    unittest.main()
