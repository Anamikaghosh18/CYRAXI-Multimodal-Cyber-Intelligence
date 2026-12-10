"""Evaluation metrics for label-blind graph campaign discovery."""

from __future__ import annotations

from typing import Any, Dict, Iterable, Mapping, Sequence, Tuple


Pair = Tuple[str, str]


def _pair(left: str, right: str) -> Pair:
    return tuple(sorted((str(left), str(right))))


def _same_campaign_pair_count(labels: Mapping[str, str]) -> int:
    by_family: Dict[str, list[str]] = {}
    for observation_id, family_id in labels.items():
        if family_id is not None and str(family_id).strip():
            by_family.setdefault(str(family_id), []).append(str(observation_id))
    return sum(len(members) * (len(members) - 1) // 2 for members in by_family.values())


def _pairwise_cluster_metrics(
    observation_ids: Sequence[str],
    labels: Mapping[str, str],
    scored_pairs: Sequence[Mapping[str, Any]],
    threshold: float,
) -> Dict[str, Any]:
    """Compute pairwise and B-cubed metrics on labeled observations only."""
    labeled_ids = [
        str(obs_id) for obs_id in observation_ids
        if labels.get(str(obs_id)) is not None and str(labels.get(str(obs_id))).strip()
    ]
    if not labeled_ids:
        return {"status": "not_available", "labeled_observations": 0}

    parent = {obs_id: obs_id for obs_id in labeled_ids}

    def find(node: str) -> str:
        while parent[node] != node:
            parent[node] = parent[parent[node]]
            node = parent[node]
        return node

    def union(left: str, right: str) -> None:
        root_left, root_right = find(left), find(right)
        if root_left != root_right:
            parent[root_right] = root_left

    for row in scored_pairs:
        left = str(row.get("observation_id_1", ""))
        right = str(row.get("observation_id_2", ""))
        try:
            score = float(row.get("similarity_score"))
        except (TypeError, ValueError):
            continue
        if left in parent and right in parent and score >= threshold:
            union(left, right)

    truth_sizes: Dict[str, int] = {}
    predicted_sizes: Dict[str, int] = {}
    intersections: Dict[Tuple[str, str], int] = {}
    for obs_id in labeled_ids:
        truth_id = str(labels[obs_id])
        predicted_id = find(obs_id)
        truth_sizes[truth_id] = truth_sizes.get(truth_id, 0) + 1
        predicted_sizes[predicted_id] = predicted_sizes.get(predicted_id, 0) + 1
        key = (predicted_id, truth_id)
        intersections[key] = intersections.get(key, 0) + 1

    choose_two = lambda size: size * (size - 1) // 2
    pair_tp = sum(choose_two(size) for size in intersections.values())
    pair_fp = sum(choose_two(size) for size in predicted_sizes.values()) - pair_tp
    pair_fn = sum(choose_two(size) for size in truth_sizes.values()) - pair_tp

    precision = pair_tp / (pair_tp + pair_fp) if pair_tp + pair_fp else None
    recall = pair_tp / (pair_tp + pair_fn) if pair_tp + pair_fn else None
    f1 = (
        2 * precision * recall / (precision + recall)
        if precision is not None and recall is not None and precision + recall else None
    )

    b3_precision = []
    b3_recall = []
    for obs_id in labeled_ids:
        predicted_id = find(obs_id)
        truth_id = str(labels[obs_id])
        overlap = intersections[(predicted_id, truth_id)]
        b3_precision.append(overlap / predicted_sizes[predicted_id])
        b3_recall.append(overlap / truth_sizes[truth_id])
    mean_b3_precision = sum(b3_precision) / len(b3_precision)
    mean_b3_recall = sum(b3_recall) / len(b3_recall)
    b3_f1 = (
        2 * mean_b3_precision * mean_b3_recall / (mean_b3_precision + mean_b3_recall)
        if mean_b3_precision + mean_b3_recall else 0.0
    )

    return {
        "status": "computed",
        "labeled_observations": len(labeled_ids),
        "predicted_cluster_count": len(predicted_sizes),
        "pairwise": {
            "true_positive_pairs": pair_tp,
            "false_positive_pairs": pair_fp,
            "false_negative_pairs": pair_fn,
            "precision": round(precision, 6) if precision is not None else None,
            "recall": round(recall, 6) if recall is not None else None,
            "f1": round(f1, 6) if f1 is not None else None,
        },
        "b_cubed": {
            "precision": round(mean_b3_precision, 6),
            "recall": round(mean_b3_recall, 6),
            "f1": round(b3_f1, 6),
        },
    }


def compute_campaign_discovery_metrics(
    observation_ids: Sequence[str],
    campaign_labels: Mapping[str, str],
    candidate_pairs: Iterable[Sequence[str]],
    scored_pairs: Sequence[Mapping[str, Any]],
    threshold: float = 0.6,
    top_k: int = 10,
) -> Dict[str, Any]:
    """Evaluate retrieval, pair ranking, and thresholded clustering.

    ``campaign_labels`` is evaluation-only ground truth. Callers must not pass it
    to candidate generation, feature extraction, or pair scoring.
    Only observations with non-empty family labels are eligible for campaign
    metrics; unlabeled observations are counted and excluded rather than treated
    as negative examples.
    """
    labels = {
        str(obs_id): str(label)
        for obs_id, label in campaign_labels.items()
        if label is not None and str(label).strip()
    }
    labeled_ids = set(str(obs_id) for obs_id in observation_ids) & set(labels)
    labeled_labels = {obs_id: labels[obs_id] for obs_id in labeled_ids}
    positive_pair_count = _same_campaign_pair_count(labeled_labels)
    candidates = {
        _pair(str(pair[0]), str(pair[1]))
        for pair in candidate_pairs
        if len(pair) >= 2 and str(pair[0]) in labeled_ids and str(pair[1]) in labeled_ids
    }
    retrieved_positive_count = sum(
        1 for left, right in candidates
        if labels[left] == labels[right]
    )

    scored = []
    seen = set()
    for row in scored_pairs:
        left = str(row.get("observation_id_1", ""))
        right = str(row.get("observation_id_2", ""))
        key = _pair(left, right)
        if left not in labeled_ids or right not in labeled_ids or key in seen:
            continue
        seen.add(key)
        try:
            score = float(row.get("similarity_score"))
        except (TypeError, ValueError):
            continue
        scored.append((key, score, labels[left] == labels[right]))
    scored.sort(key=lambda item: item[1], reverse=True)

    if positive_pair_count:
        candidate_recall = retrieved_positive_count / positive_pair_count
    else:
        candidate_recall = None

    if scored:
        tp = fp = fn = 0
        for _, score, relevant in scored:
            predicted = score >= threshold
            tp += int(predicted and relevant)
            fp += int(predicted and not relevant)
            fn += int(not predicted and relevant)
        pair_precision = tp / (tp + fp) if tp + fp else 0.0
        pair_recall = tp / (tp + fn) if tp + fn else None
        pair_f1 = (
            2 * pair_precision * pair_recall / (pair_precision + pair_recall)
            if pair_recall is not None and pair_precision + pair_recall else None
        )
        relevant_total = sum(int(item[2]) for item in scored)
        hits = 0
        precision_sum = 0.0
        for rank, (_, _, relevant) in enumerate(scored, start=1):
            if relevant:
                hits += 1
                precision_sum += hits / rank
        average_precision = precision_sum / relevant_total if relevant_total else None
        k = max(1, int(top_k))
        top_rows = scored[:k]
        top_hits = sum(int(item[2]) for item in top_rows)
        precision_at_k = top_hits / len(top_rows) if top_rows else 0.0
        recall_at_k = top_hits / relevant_total if relevant_total else None
        ranking = {
            "eligible_scored_pairs": len(scored),
            "positive_scored_pairs": relevant_total,
            "average_precision": round(average_precision, 6) if average_precision is not None else None,
            f"precision_at_{k}": round(precision_at_k, 6),
            f"recall_at_{k}": round(recall_at_k, 6) if recall_at_k is not None else None,
            "threshold": float(threshold),
            "precision": round(pair_precision, 6),
            "recall": round(pair_recall, 6) if pair_recall is not None else None,
            "f1": round(pair_f1, 6) if pair_f1 is not None else None,
        }
    else:
        ranking = {"status": "not_available", "eligible_scored_pairs": 0}

    cluster_metrics = _pairwise_cluster_metrics(
        [str(obs_id) for obs_id in observation_ids], labels, scored_pairs, threshold
    )
    return {
        "status": (
            "not_available" if not labeled_ids
            else "computed" if positive_pair_count
            else "no_positive_campaign_pairs"
        ),
        "evaluation_scope": "observations with non-empty source campaign-family labels only",
        "total_observations": len(observation_ids),
        "labeled_observations": len(labeled_ids),
        "unlabeled_observations_excluded": len(observation_ids) - len(labeled_ids),
        "known_positive_campaign_pairs": positive_pair_count,
        "retrieved_labeled_candidate_pairs": len(candidates),
        "candidate_recall": round(candidate_recall, 6) if candidate_recall is not None else None,
        "pair_ranking": ranking,
        "clustering": cluster_metrics,
        "limitations": [
            "Family labels are evaluation-only and must never be candidate or scoring inputs.",
            "Unlabeled observations are excluded, not assumed to be campaign negatives.",
            "Results apply only to the subset and meaning of source family labels available.",
        ],
    }
