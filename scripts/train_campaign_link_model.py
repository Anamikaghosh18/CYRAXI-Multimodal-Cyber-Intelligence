"""Train and evaluate a label-blind campaign pair ranker from cleaned data.

Family IDs are used only to create pair labels and group-separated splits.
They are never included in model features. This is a campaign-link model, not a
binary phishing detector.
"""
from __future__ import annotations

import argparse
import json
import random
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def _load(path: Path):
    groups = defaultdict(list)
    for line in path.open(encoding="utf-8"):
        row = json.loads(line)
        family = row.get("campaign_family_id")
        if family:
            groups[str(family)].append(row)
    return groups


def _feature(left, right):
    a, b = left["url"], right["url"]
    host_a, host_b = (a.get("host") or "").lower(), (b.get("host") or "").lower()
    domain_a = (a.get("registered_domain") or host_a).lower()
    domain_b = (b.get("registered_domain") or host_b).lower()
    ip_a, ip_b = left.get("network", {}).get("ip"), right.get("network", {}).get("ip")
    asn_a, asn_b = left.get("network", {}).get("asn"), right.get("network", {}).get("asn")
    path_a, path_b = a.get("path") or "/", b.get("path") or "/"
    token_a, token_b = set(path_a.lower().split("/")) - {""}, set(path_b.lower().split("/")) - {""}
    return [
        float(host_a == host_b and bool(host_a)),
        float(domain_a == domain_b and bool(domain_a)),
        float(ip_a == ip_b and bool(ip_a)),
        float(asn_a == asn_b and bool(asn_a)),
        len(token_a & token_b) / len(token_a | token_b) if token_a | token_b else 0.0,
        float((a.get("scheme") or "") == (b.get("scheme") or "")),
        float((left.get("network", {}).get("country_code") or "") == (right.get("network", {}).get("country_code") or "") and bool(left.get("network", {}).get("country_code"))),
        float(left.get("artifact_availability", {}).get("html", False) and right.get("artifact_availability", {}).get("html", False)),
        float(left.get("artifact_availability", {}).get("screenshot", False) and right.get("artifact_availability", {}).get("screenshot", False)),
    ]


def _pairs(families, seed, max_per_class=100000):
    rng = random.Random(seed)
    rows = [row for members in families.values() for row in members]
    positive = []
    for members in families.values():
        if len(members) < 2:
            continue
        candidates = [(members[i], members[j]) for i in range(len(members)) for j in range(i + 1, len(members))]
        positive.extend((a, b, 1) for a, b in candidates)
    if len(positive) > max_per_class:
        positive = rng.sample(positive, max_per_class)
    family_by_id = {row["observation_id"]: fam for fam, members in families.items() for row in members}
    negative = []
    seen = set()
    attempts = 0
    target = min(max_per_class, max(1, len(positive)))
    # Prefer difficult negatives that the real candidate generator can return.
    # This avoids an inflated test score from arbitrary unrelated pairs.
    buckets = defaultdict(list)
    for row in rows:
        url, net = row["url"], row.get("network", {})
        for key in (("domain", url.get("registered_domain") or url.get("host")),
                    ("ip", net.get("ip")), ("asn", net.get("asn"))):
            if key[1]:
                buckets[key].append(row)
    hard_pool = []
    for members in buckets.values():
        if len(members) < 2:
            continue
        for _ in range(min(50, len(members) * 2)):
            a, b = rng.sample(members, 2)
            if family_by_id[a["observation_id"]] != family_by_id[b["observation_id"]]:
                hard_pool.append((a, b))
    rng.shuffle(hard_pool)
    for a, b in hard_pool:
        key = tuple(sorted((a["observation_id"], b["observation_id"])))
        if key not in seen:
            seen.add(key)
            negative.append((a, b, 0))
            if len(negative) >= target:
                break
    while len(negative) < target and attempts < target * 30 and len(rows) > 1:
        attempts += 1
        a, b = rng.sample(rows, 2)
        key = tuple(sorted((a["observation_id"], b["observation_id"])))
        if key in seen or family_by_id[a["observation_id"]] == family_by_id[b["observation_id"]]:
            continue
        seen.add(key)
        negative.append((a, b, 0))
    return positive + negative


def train(manifest: Path, output: Path, seed: int = 42):
    from sklearn.ensemble import HistGradientBoostingClassifier
    from sklearn.metrics import (average_precision_score, precision_recall_curve,
                                 roc_auc_score, precision_score, recall_score, f1_score)
    from sklearn.model_selection import GroupShuffleSplit
    import joblib
    import numpy as np

    families = _load(manifest)
    families = {key: val for key, val in families.items() if len(val) >= 2}
    if len(families) < 10:
        raise ValueError(f"Need at least 10 multi-record campaign families; found {len(families)}")
    keys = list(families)
    groups = np.asarray(keys)
    splitter = GroupShuffleSplit(n_splits=1, test_size=0.30, random_state=seed)
    train_idx, hold_idx = next(splitter.split(groups, groups=groups))
    train_keys, hold_keys = [keys[i] for i in train_idx], [keys[i] for i in hold_idx]
    splitter2 = GroupShuffleSplit(n_splits=1, test_size=0.5, random_state=seed + 1)
    val_idx, test_idx = next(splitter2.split(hold_keys, groups=hold_keys))
    split_families = {
        "train": {k: families[k] for k in train_keys},
        "validation": {hold_keys[i]: families[hold_keys[i]] for i in val_idx},
        "test": {hold_keys[i]: families[hold_keys[i]] for i in test_idx},
    }
    pairsets = {name: _pairs(group, seed + i) for i, (name, group) in enumerate(split_families.items())}
    if any(not pairsets[n] or len({p[2] for p in pairsets[n]}) < 2 for n in pairsets):
        raise ValueError("Each split needs positive and negative pairs; inspect family distribution/split seed")
    X = {n: np.asarray([_feature(a, b) for a, b, _ in pairs], dtype=float) for n, pairs in pairsets.items()}
    y = {n: np.asarray([label for _, _, label in pairs], dtype=int) for n, pairs in pairsets.items()}
    model = HistGradientBoostingClassifier(max_iter=150, learning_rate=0.08, max_leaf_nodes=15, l2_regularization=1.0, random_state=seed)
    model.fit(X["train"], y["train"])
    val_score = model.predict_proba(X["validation"])[:, 1]
    precision, recall, thresholds = precision_recall_curve(y["validation"], val_score)
    f1 = 2 * precision * recall / np.maximum(precision + recall, 1e-12)
    best = int(np.argmax(f1[:-1])) if len(thresholds) else 0
    threshold = float(thresholds[best]) if len(thresholds) else 0.5
    test_score = model.predict_proba(X["test"])[:, 1]
    test_pred = test_score >= threshold
    test_positive_count = int(y["test"].sum())
    top_indices = np.argsort(-test_score)[:min(10, len(test_score))]
    candidate_mask = np.any(X["test"][:, :4] > 0, axis=1)
    metrics = {
        "task": "campaign_pair_link_prediction",
        "created_at": datetime.now(timezone.utc).isoformat(),
        "source_manifest": str(manifest),
        "split": "campaign-family group holdout 70/15/15; no campaign family crosses splits",
        "threshold_selected_on": "validation F1",
        "threshold": threshold,
        "feature_names": ["same_host", "same_registered_domain", "same_ip", "same_asn", "path_token_jaccard", "same_scheme", "same_country", "both_have_html", "both_have_screenshot"],
        "campaign_families": {n: len(v) for n, v in split_families.items()},
        "pair_counts": {n: {"total": len(y[n]), "positive": int(y[n].sum()), "negative": int((1-y[n]).sum())} for n in y},
        "test_metrics": {
            "average_precision": float(average_precision_score(y["test"], test_score)),
            "roc_auc": float(roc_auc_score(y["test"], test_score)),
            "precision": float(precision_score(y["test"], test_pred, zero_division=0)),
            "recall": float(recall_score(y["test"], test_pred, zero_division=0)),
            "f1": float(f1_score(y["test"], test_pred, zero_division=0)),
            "precision_at_10": float(y["test"][top_indices].mean()) if len(top_indices) else 0.0,
            "recall_at_10": float(y["test"][top_indices].sum() / test_positive_count) if test_positive_count else 0.0,
            "candidate_recall": float(candidate_mask[y["test"] == 1].mean()) if test_positive_count else 0.0,
        },
        "pair_sampling": "balanced positive pairs and hard negatives sharing domain/IP/ASN, with random negatives as needed",
        "limitations": ["Pair metrics and global P@10/R@10 are computed on a balanced sampled pair pool; deployed query-level ranking may differ.", "candidate_recall is an unbounded feature-overlap proxy; evaluate the deployed top-100 candidate generator separately.", "Features use URL/network metadata and HTML/screenshot availability only, not HTML/OCR/image content embeddings.", "Family labels may be noisy or represent brand groups rather than operational campaigns.", "This is not binary phishing classification."],
    }
    output.mkdir(parents=True, exist_ok=True)
    payload = {"model": model, "feature_names": metrics["feature_names"], "threshold": threshold}
    joblib.dump(payload, output / "campaign_link_model.joblib")
    (output / "campaign_link_metrics.json").write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")
    packaged = ROOT / "modules/graph_ai/models"
    packaged.mkdir(parents=True, exist_ok=True)
    joblib.dump(payload, packaged / "campaign_link_model.joblib")
    (packaged / "campaign_link_metrics.json").write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")
    return metrics


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", type=Path, default=ROOT / "outputs/cleaned_dataset/cleaned_observations.jsonl")
    parser.add_argument("--output-dir", type=Path, default=ROOT / "outputs/campaign_model")
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    print(json.dumps(train(args.manifest, args.output_dir, args.seed), indent=2))


if __name__ == "__main__":
    main()
