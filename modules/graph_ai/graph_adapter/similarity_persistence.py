"""
Similarity Persistence
Persists computed similarity results to Neo4j.
"""

from typing import Dict, List
import hashlib
import json
from modules.graph_enrichment_mapper.infra.neo4j_driver import Neo4jDriver


class SimilarityPersistence:
    """Persists similarity relationships to Neo4j."""

    _UPSERT_QUERY = """
    UNWIND $rows AS row
    MERGE (o1:Observation {observation_id: row.obs_id_1})
    MERGE (o2:Observation {observation_id: row.obs_id_2})
    MERGE (o1)-[r:CANDIDATE_SIMILAR_TO]->(o2)
    ON CREATE SET
        r.similarity_id = row.sim_id,
        r.algorithm_version = row.version,
        r.run_id = row.run_id
    SET
        r.similarity_score = row.score,
        r.category = row.category,
        r.contributing_features = row.features,
        r.explanation = row.explanation,
        r.computed_at = row.computed_at
    """

    def __init__(self, driver: Neo4jDriver):
        self.driver = driver
        self._apply_schema()

    def _apply_schema(self) -> None:
        """Create constraints and indexes for similarity relationships."""
        statements = [
            # Constraint for similarity result ID
            "CREATE CONSTRAINT c_sim_id IF NOT EXISTS FOR (s:SimilarityResult) REQUIRE s.similarity_id IS UNIQUE",
            # Indexes for query performance
            "CREATE INDEX idx_sim_obs1 IF NOT EXISTS FOR ()-[r:CANDIDATE_SIMILAR_TO]->() ON (r.observation_id_1)",
            "CREATE INDEX idx_sim_obs2 IF NOT EXISTS FOR ()-[r:CANDIDATE_SIMILAR_TO]->() ON (r.observation_id_2)",
            "CREATE INDEX idx_sim_score IF NOT EXISTS FOR ()-[r:CANDIDATE_SIMILAR_TO]->() ON (r.similarity_score)",
        ]
        for stmt in statements:
            try:
                self.driver.run_write(stmt)
            except Exception:
                pass

    def persist_similarity(
        self,
        obs_id_1: str,
        obs_id_2: str,
        similarity_result: Dict,
        run_id: str,
    ) -> None:
        """
        Persist a similarity result to Neo4j.

        Creates a CANDIDATE_SIMILAR_TO relationship between observations
        with all supporting metadata.
        """
        row = self._similarity_row(obs_id_1, obs_id_2, similarity_result, run_id)
        self.driver.run_write(self._UPSERT_QUERY, {"rows": [row]})

    @staticmethod
    def _similarity_row(
        obs_id_1: str,
        obs_id_2: str,
        similarity_result: Dict,
        run_id: str,
    ) -> Dict:
        sim_id = f"sim_{hashlib.md5(f'{obs_id_1}_{obs_id_2}_{run_id}'.encode()).hexdigest()}"
        return {
            "obs_id_1": obs_id_1,
            "obs_id_2": obs_id_2,
            "sim_id": sim_id,
            "score": similarity_result["similarity_score"],
            "category": similarity_result["category"],
            "features": json.dumps(similarity_result["contributing_features"]),
            "explanation": similarity_result["explanation"],
            "version": similarity_result["algorithm_version"],
            "run_id": run_id,
            "computed_at": similarity_result["computed_at"],
        }

    def batch_persist_similarities(
        self,
        similarities: List[Dict],
        run_id: str,
    ) -> int:
        """Persist multiple similarity results in batch."""
        rows = [
            self._similarity_row(
                sim["observation_id_1"],
                sim["observation_id_2"],
                sim,
                run_id,
            )
            for sim in similarities
        ]
        if rows:
            self.driver.run_write(self._UPSERT_QUERY, {"rows": rows})
        return len(rows)

    def get_similar_observations(
        self,
        obs_id: str,
        min_score: float = 0.0,
        limit: int = 50,
    ) -> List[Dict]:
        """Retrieve observations similar to a given observation."""
        rows = self.driver.run_query(
            """
                        MATCH (observation:Observation {observation_id: $obs_id})
                                    -[r:CANDIDATE_SIMILAR_TO]-(related:Observation)
            WHERE r.similarity_score >= $min_score
            RETURN
                                related.observation_id AS observation_id,
                r.similarity_score AS similarity_score,
                r.category AS category,
                r.explanation AS explanation,
                r.contributing_features AS features
            ORDER BY r.similarity_score DESC
            LIMIT $limit
            """,
            {"obs_id": obs_id, "min_score": min_score, "limit": limit},
        )
        for row in rows:
            try:
                row["features"] = json.loads(row["features"])
            except (TypeError, ValueError, KeyError):
                row["features"] = []
        return rows
