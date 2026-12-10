"""Evaluate saved multimodal inference outputs against archive labels.

Example:
  PYTHONPATH=. .venv/bin/python scripts/evaluate_multimodal_run.py \
    --archive data/phish_sample_test.zip \
    --outputs outputs/eval_smoke_multimodal/model_outputs.jsonl
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from modules.dataset_adapter.reader import PhishpediaDatasetReader
from modules.evaluator.metrics import compute_classification_metrics


def _load_outputs(path: Path) -> Dict[str, Dict[str, Dict[str, Any]]]:
    rows: Dict[str, Dict[str, Dict[str, Any]]] = defaultdict(dict)
    with path.open("r", encoding="utf-8") as stream:
        for line_number, line in enumerate(stream, start=1):
            if not line.strip():
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError as exc:
                raise ValueError(f"Invalid JSON on line {line_number}: {exc}") from exc
            observation_id = row.get("observation_id")
            modality = (row.get("model") or {}).get("modality")
            if not observation_id or not modality:
                raise ValueError(f"Missing observation_id/modality on line {line_number}")
            if modality in rows[observation_id]:
                raise ValueError(f"Duplicate output for {observation_id}/{modality}")
            rows[observation_id][modality] = row
    return rows


def _decision_metrics(y_true: List[int], y_pred: List[int]) -> Dict[str, Any]:
    tp = sum(t == 1 and p == 1 for t, p in zip(y_true, y_pred))
    fp = sum(t == 0 and p == 1 for t, p in zip(y_true, y_pred))
    tn = sum(t == 0 and p == 0 for t, p in zip(y_true, y_pred))
    fn = sum(t == 1 and p == 0 for t, p in zip(y_true, y_pred))
    positives = tp + fn
    negatives = tn + fp
    result: Dict[str, Any] = {
        "true_positives": tp,
        "false_positives": fp,
        "true_negatives": tn,
        "false_negatives": fn,
        "phishing_recall": round(tp / positives, 6) if positives else None,
        "benign_specificity": round(tn / negatives, 6) if negatives else None,
        "precision": None,
        "f1": None,
        "accuracy": None,
    }
    if positives and negatives:
        precision = tp / (tp + fp) if tp + fp else 0.0
        recall = tp / positives
        result["precision"] = round(precision, 6)
        result["f1"] = round(2 * precision * recall / (precision + recall), 6) if precision + recall else 0.0
        result["accuracy"] = round((tp + tn) / len(y_true), 6)
    return result


def evaluate(archive_path: Path, outputs_path: Path, threshold: float) -> Dict[str, Any]:
    outputs = _load_outputs(outputs_path)
    reader = PhishpediaDatasetReader(str(archive_path))
    truth: Dict[str, int] = {}
    for observation in reader.stream_observations(limit=max(len(outputs), 1)):
        label = (observation.get("label") or {}).get("ground_truth", {}).get("normalized_label")
        if label in ("phishing", "benign"):
            truth[observation["observation_id"]] = int(label == "phishing")

    modalities = sorted({
        modality for observation_outputs in outputs.values()
        for modality in observation_outputs
    })
    results: Dict[str, Any] = {}
    for modality in modalities:
        status_counts = Counter()
        y_true: List[int] = []
        y_pred: List[int] = []
        y_score: List[float] = []
        scored_true: List[int] = []
        scored_pred: List[int] = []
        score_issues = 0
        for observation_id in truth:
            row = outputs.get(observation_id, {}).get(modality)
            if row is None:
                status_counts["missing_output"] += 1
                continue
            status = row.get("status", "unknown")
            status_counts[status] += 1
            if status not in ("success", "partial"):
                continue
            classification = (row.get("result") or {}).get("classification") or {}
            prediction = classification.get("is_phishing_predicted")
            if not isinstance(prediction, bool):
                continue
            y_true.append(truth[observation_id])
            y_pred.append(int(prediction))
            score = classification.get("confidence_score")
            if isinstance(score, (int, float)) and not isinstance(score, bool) and 0 <= score <= 1:
                y_score.append(float(score))
                scored_true.append(truth[observation_id])
                scored_pred.append(int(prediction))
            else:
                score_issues += 1

        class_counts = Counter(y_true)
        entry: Dict[str, Any] = {
            "status_counts": dict(status_counts),
            "decision_samples": len(y_true),
            "score_samples": len(y_score),
            "score_missing_or_invalid": score_issues,
            "class_counts_in_evaluated_outputs": {
                "phishing": class_counts.get(1, 0),
                "benign": class_counts.get(0, 0),
            },
        }
        if y_true:
            entry["reported_decision_metrics"] = _decision_metrics(y_true, y_pred)
            if len(class_counts) < 2:
                entry["probability_metrics"] = {
                    "status": "not_computable_single_class_test_set",
                    "note": "ROC-AUC, PR-AUC, and overall calibration require both classes.",
                }
            elif len(y_score) == len(y_true):
                score_metrics = compute_classification_metrics(
                    y_true=y_true,
                    y_pred=y_pred,
                    y_prob=y_score,
                    threshold=threshold,
                ).to_dict()
                entry["score_metrics_at_configured_threshold"] = {
                    "threshold": threshold,
                    "roc_auc": score_metrics["roc_auc"],
                    "pr_auc": score_metrics["pr_auc"],
                    "brier_score": score_metrics["brier_score"],
                    "expected_calibration_error": score_metrics["expected_calibration_error"],
                }
                entry["probability_metrics_note"] = (
                    "Scores are evaluated as probabilities only if the model contract supports that interpretation; "
                    "uncalibrated heuristic confidence scores are not calibrated probabilities."
                )
            else:
                entry["probability_metrics"] = {
                    "status": "not_computable_incomplete_scores",
                    "note": "Only rows with valid classification scores are used for score metrics.",
                }
        else:
            entry["reported_decision_metrics"] = {"status": "no_usable_predictions"}
        results[modality] = entry

    all_labels = Counter(truth.values())
    return {
        "evaluation_metadata": {
            "created_at": datetime.now(timezone.utc).isoformat(),
            "archive": str(archive_path),
            "model_outputs": str(outputs_path),
            "threshold_for_score_metrics": threshold,
            "labeled_observations_in_archive_slice": len(truth),
            "archive_class_counts": {
                "phishing": all_labels.get(1, 0),
                "benign": all_labels.get(0, 0),
            },
        },
        "modalities": results,
        "limitations": [
            "Metrics reflect only observations with usable model outputs.",
            "Single-class test slices cannot establish precision, specificity, ROC-AUC, or full detection quality.",
            "A modality without a phishing classification output is reported for coverage, not binary classification.",
        ],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate a saved CYRAXI multimodal inference run.")
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--outputs", type=Path, required=True, help="model_outputs.jsonl from run_multimodal.py")
    parser.add_argument("--output", type=Path, default=None, help="Optional JSON result path")
    parser.add_argument("--threshold", type=float, default=0.5)
    args = parser.parse_args()
    report = evaluate(args.archive, args.outputs, args.threshold)
    rendered = json.dumps(report, indent=2, ensure_ascii=False)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(rendered + "\n", encoding="utf-8")
    else:
        created = report["evaluation_metadata"]["created_at"].replace(":", "-")
        default_path = ROOT / "outputs" / "evaluation_runs" / created / "evaluation.json"
        default_path.parent.mkdir(parents=True, exist_ok=True)
        default_path.write_text(rendered + "\n", encoding="utf-8")
    print(rendered)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
