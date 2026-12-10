"""
Community Detection using Python Graph Libraries
Implements Louvain clustering for observation similarity graphs.
"""

from typing import Dict, List
import networkx as nx


class CommunityDetector:
    """
    Detects communities in observation similarity graphs using Louvain algorithm.

    Uses NetworkX's deterministic Louvain implementation, with greedy modularity
    as a fallback. Ground-truth campaign labels are never used to build clusters.
    """

    def __init__(self, use_louvain: bool = True, seed: int = 0):
        """
        Initialize community detector.

        Args:
            use_louvain: Use Louvain algorithm (requires python-louvain)
        """
        self.use_louvain = use_louvain
        self.seed = seed
        self.graph = nx.Graph()
        self.modularity = 0.0
        self.algorithm = "not_run"

    def build_similarity_graph(
        self,
        similarities: List[Dict],
        min_weight: float = 0.3,
    ) -> nx.Graph:
        """
        Build a NetworkX graph from similarity results.

        Args:
            similarities: List of similarity result dictionaries
            min_weight: Minimum similarity score to include as edge

        Returns:
            NetworkX graph
        """
        self.graph = nx.Graph()

        for sim in similarities:
            obs1 = sim["observation_id_1"]
            obs2 = sim["observation_id_2"]
            try:
                weight = float(sim["similarity_score"])
            except (KeyError, TypeError, ValueError):
                continue

            if obs1 and obs2 and obs1 != obs2 and weight >= min_weight:
                self.graph.add_edge(obs1, obs2, weight=weight)

        return self.graph

    def detect_communities(self, resolution: float = 1.0) -> Dict[str, int]:
        """
        Detect communities using Louvain algorithm.

        Args:
            resolution: Louvain resolution parameter (higher tends to split communities)

        Returns:
            Dictionary mapping observation_id to community_id
        """
        if self.graph.number_of_nodes() == 0:
            self.algorithm = "not_run"
            return {}
        if self.graph.number_of_edges() == 0:
            self.modularity = 0.0
            self.algorithm = "singleton_partition"
            return {node: index for index, node in enumerate(sorted(self.graph.nodes, key=str))}

        if self.use_louvain and hasattr(nx.community, "louvain_communities"):
            communities = nx.community.louvain_communities(
                self.graph, weight="weight", resolution=resolution, seed=self.seed
            )
            self.algorithm = "networkx_louvain"
        else:
            communities = list(nx.community.greedy_modularity_communities(
                self.graph, weight="weight", resolution=resolution
            ))
            self.algorithm = "greedy_modularity"
        # Canonical IDs make output repeatable even if the library returns a
        # different community-list order.
        ordered = sorted((sorted(group, key=str) for group in communities),
                         key=lambda group: (-len(group), str(group[0])))
        partition = {node: index for index, group in enumerate(ordered) for node in group}
        if self.graph.number_of_edges():
            self.modularity = nx.community.modularity(
                self.graph, [set(group) for group in ordered], weight="weight", resolution=resolution
            )
        else:
            self.modularity = 0.0
        return partition

    def analyze_cluster(
        self,
        community_id: int,
        partition: Dict[str, int],
        observation_data: Dict[str, Dict],
    ) -> Dict:
        """
        Analyze a community cluster.

        Args:
            community_id: Community ID to analyze
            partition: Full partition mapping
            observation_data: Observation metadata

        Returns:
            Cluster analysis dictionary
        """
        members = [obs_id for obs_id, cid in partition.items() if cid == community_id]

        if not members:
            return {}

        # Extract cluster statistics
        domains = set()
        brands = set()
        ips = set()

        for obs_id in members:
            obs = observation_data.get(obs_id, {})
            domains.add(obs.get("domain") or obs.get("host", ""))
            brands.add(obs.get("brand", ""))
            ips.add(obs.get("ip", ""))

        # Find internal edges
        internal_edges = 0
        total_edge_weight = 0.0

        member_set = set(members)
        for left, right, edge in self.graph.subgraph(member_set).edges(data=True):
            internal_edges += 1
            total_edge_weight += float(edge.get("weight", 0.0))
        possible_edges = len(members) * (len(members) - 1) / 2

        return {
            "cluster_id": community_id,
            "member_count": len(members),
            "member_ids": members,
            "unique_domains": len([d for d in domains if d]),
            "unique_brands": len([b for b in brands if b]),
            "unique_ips": len([ip for ip in ips if ip]),
            "internal_edges": internal_edges,
            "density": internal_edges / possible_edges if possible_edges else 0.0,
            "modularity": self.modularity,
            "avg_edge_weight": total_edge_weight / internal_edges if internal_edges > 0 else 0.0,
            "top_domains": list(domains)[:5],
            "top_brands": list(brands)[:5],
            "representative_observation": members[0] if members else None,
        }

    def get_all_clusters(
        self,
        partition: Dict[str, int],
        observation_data: Dict[str, Dict],
        min_cluster_size: int = 2,
    ) -> List[Dict]:
        """Get analysis for all clusters above minimum size."""
        unique_communities = set(partition.values())
        clusters = []

        for comm_id in unique_communities:
            analysis = self.analyze_cluster(comm_id, partition, observation_data)
            if analysis and analysis["member_count"] >= min_cluster_size:
                clusters.append(analysis)

        # Sort by member count descending
        clusters.sort(key=lambda x: x["member_count"], reverse=True)
        return clusters
