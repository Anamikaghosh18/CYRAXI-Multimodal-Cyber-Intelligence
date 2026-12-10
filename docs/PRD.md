# CYRAXI Product Requirements Document

**Status:** Research prototype plan  
**Audience:** Project team, capstone reviewers, and future contributors  
**Product:** CYRAXI Multimodal Phishing Detection and Campaign Discovery  
**Last updated:** 2026-12-09

## 1. Purpose

This document is the shared product and research reference for CYRAXI. It defines the problem, intended users, system behavior, data boundaries, graph model, evaluation protocol, delivery phases, and acceptance criteria. Implementation choices should support these requirements; changes to scope or claims should be reflected here.

CYRAXI is a research prototype that analyzes captured webpages using multiple evidence modalities and stores explainable relationships in a knowledge graph. It aims to help an analyst assess phishing risk and find observations that may be related. It does not establish attacker identity or replace human investigation.

## 2. Problem and motivation

Phishing observations contain different kinds of evidence: URL structure, page markup, rendered text, screenshots, brand indicators, and time or infrastructure context. A single detector can miss attacks when one evidence source is unavailable or misleading. Separately, repeated page templates and infrastructure can help analysts find related activity, but weak similarities can also join unrelated observations.

The product therefore treats **phishing detection** and **campaign discovery** as separate tasks. A phishing verdict does not imply campaign membership. A similarity edge is a candidate relationship, not attribution.

## 3. Research questions

1. Does combining validated modality outputs improve phishing detection over the strongest individual modality on held-out observations?
2. Can label-blind graph candidate retrieval and pair scoring find related observations beyond exact-match and near-duplicate baselines?
3. Can the system explain its decisions and proposed links well enough for an analyst to review them?

The project will report results only for tasks supported by the data and evaluation labels. In particular, brand annotations are not campaign-family ground truth.

## 4. Goals and non-goals

### Goals

- Analyze URL, HTML, OCR, and screenshot evidence under one canonical observation ID.
- Represent missing, skipped, and failed modality runs explicitly.
- Produce an explainable phishing risk assessment with provenance and calibrated probabilities where supported.
- Retrieve and rank possible observation-to-observation links without using ground-truth labels as model inputs.
- Store evidence, run provenance, and review status in Neo4j.
- Evaluate detection, retrieval, pair ranking, and clustering separately using leakage-resistant splits.
- Provide investigators with readable evidence and limitations in the dashboard.

### Non-goals

- Confirming threat actors or making legal attribution claims.
- Treating every connected graph component as a confirmed campaign.
- Building a production-scale live crawler or blocklist service for the capstone.
- Training a large vision-language model or graph neural network before simple baselines are measured.
- Claiming that OCR evidence is a phishing probability without calibration and validation.

## 5. Users and primary workflows

### Analyst

1. Submits or selects an observation.
2. Reviews the phishing risk, modality statuses, supporting evidence, and warnings.
3. Opens related-observation suggestions and sees which features support each link.
4. Confirms, rejects, or leaves the suggestion unreviewed.
5. Views a candidate cluster with timeline, domains, artifacts, and model provenance.

### Researcher / evaluator

1. Creates a versioned experiment configuration and data split.
2. Runs modality and graph baselines.
3. Produces reproducible metrics and error analyses.
4. Compares model versions without changing the locked test set.

## 6. Product requirements

### 6.1 Observation ingestion

- Every sample MUST have a stable `observation_id`, source record, dataset/version, observation or capture time when known, and provenance.
- The system MUST retain source labels separately from model outputs.
- Artifact availability MUST be recorded per modality; unavailable data MUST NOT be represented as a negative prediction.
- Raw evidence MUST be referenced by path or content hash and MUST NOT be silently replaced by derived features.
- Dataset, split, and label provenance MUST be queryable for audit.

### 6.2 Modality analysis

- Each modality MUST emit the common model-output envelope in `schemas/model-output.schema.json`.
- Every output MUST include observation ID, run ID, model name/version, modality, status, timestamp, result, warnings, and latency when available.
- Probability outputs MUST be finite values in `[0,1]`, with a documented positive class and calibration method.
- OCR text, perceptual similarity, and extracted indicators MUST remain evidence fields unless independently calibrated as probabilities.
- Analyzer failures MUST be isolated so other modalities can complete.

### 6.3 Phishing assessment and fusion

- Fusion MUST use only modalities with validated probability outputs.
- Fusion MUST renormalize over eligible modalities actually available for the observation.
- The response MUST include the overall score/verdict, active modalities, per-modality outputs, evidence summary, warnings, and model/config versions.
- Thresholds MUST be selected on validation data and frozen before final test evaluation.
- If evidence conflicts, the system MUST expose the conflict rather than hide it in a single score.

### 6.4 Graph candidate discovery

- Candidate generation and pair scoring MUST NOT use `family_id`, target-brand ground truth, dataset split, or any label-derived proxy.
- Retrieval SHOULD use multiple independent evidence families: normalized HTML/text, screenshot signatures or embeddings, URL-template features, rare-token overlap, time proximity, and cautiously weighted infrastructure context.
- Common infrastructure, popular brands, or country/ASN matches alone MUST NOT support a high-confidence campaign link.
- Every proposed link MUST include its score, evidence/contributions, algorithm/model version, run ID, time, and review status.
- Candidate campaigns MUST be explicitly marked as candidates until reviewed or otherwise supported by independent ground truth.
- Clustering MUST account for bridge errors; connected components MUST NOT automatically be presented as confirmed campaigns.

### 6.5 Analyst experience

- Analysts MUST be able to inspect per-modality evidence and artifact availability.
- A proposed link MUST explain why the pair was retrieved and scored.
- Analysts MUST be able to confirm or reject a proposed link, with reviewer and timestamp recorded.
- Campaign views MUST show uncertainty and provenance.

## 7. Data and label policy

### Primary dataset

Use the existing Phishpedia archive as the initial multimodal benchmark. It includes URLs, HTML, screenshots, and target-brand annotations. The project MUST verify the archive contents and its applicable use terms before redistribution or adding derived artifacts to a public release. Phishpedia brand labels may be used to evaluate brand identification; they MUST NOT be treated as campaign membership labels.

### Complementary data

Optional future extensions may add dated, verified phishing URL feeds and benign captures. Each source requires recorded collection date, label provenance, deduplication policy, and terms. A popular-domain ranking is a sampling frame, not ground truth for benign status. Malware URL feeds MUST NOT be relabeled as phishing positives.

### Label boundary

The evaluator may access phishing/benign labels, target brand, and campaign-family labels if available. The inference and graph-discovery paths may not access those fields. This boundary MUST be enforced in code interfaces and reviewed in experiments.

## 8. Canonical data contracts

The current contracts are the starting point:

- Observation: `schemas/observation.schema.json`
- Model output: `schemas/model-output.schema.json`
- Investigation report: `schemas/investigation-report.schema.json`

The observation contract should carry source identity, dataset/version, timestamps, URL/network metadata, artifact references, availability, and provenance. If a schema change is needed, version it and add a migration or compatibility note.

### Required graph concepts

| Entity | Purpose | Key fields |
|---|---|---|
| `Observation` | One captured page or event | `observation_id`, `observed_at`, `dataset_id`, `source_record_id` |
| `Artifact` / `WebPageCapture` | Raw or derived evidence reference | `artifact_id`, `modality`, `content_hash`, `availability`, `captured_at`, `provenance` |
| `ModelRun` | Reproducible execution | `run_id`, `model_name`, `version`, `config_hash`, `created_at` |
| `Prediction` | Task-specific result for an observation | `prediction_id`, `task`, `score`, `verdict`, `status`, `calibration_version` |
| `EvidenceItem` | Explainable signal supporting a result | `evidence_id`, `modality`, `signal`, `value`, `confidence`, `artifact_ref` |
| `CampaignCandidate` | Proposed group for review | `candidate_id`, `created_at`, `algorithm_version`, `review_status` |

### Required graph relationships

```text
(Observation)-[:HAS_ARTIFACT]->(Artifact)
(Observation)-[:HAS_PREDICTION]->(Prediction)
(Prediction)-[:SUPPORTED_BY]->(EvidenceItem)
(Observation)-[:POSSIBLE_CAMPAIGN_LINK {score, run_id, method, created_at}]->(Observation)
(Observation)-[:MEMBER_OF {confidence, review_status}]->(CampaignCandidate)
```

Source-provided family labels, where present, should be stored separately as evaluation metadata or explicitly marked ground truth. They must not be conflated with model-generated candidate groups.

## 9. Algorithm plan and decision gates

The system will prefer the simplest method that passes the evaluation gate. Complexity is added only when it addresses a measured failure.

### Detection

1. Preserve and evaluate existing URL and HTML analyzers.
2. Record OCR and computer-vision results as structured evidence.
3. Establish per-modality baselines and artifact coverage.
4. Calibrate probability-producing models using validation data.
5. Compare a transparent weighted/linear fusion baseline with the strongest individual modality.
6. Add more complex fusion only if it improves held-out performance and calibration.

### Campaign discovery

1. Baselines: exact URL/hash and near-duplicate HTML/screenshot matching.
2. Candidate retrieval: blocking/indexes over multiple label-blind feature families.
3. Baseline ranking: explainable fixed-weight similarity with missingness handled explicitly.
4. Learned pair scoring: logistic regression or gradient-boosted trees only if trustworthy pair labels exist.
5. Clustering: thresholded weighted graph with a temporal window; compare a conservative clustering method against connected components.
6. Human review: record confirmation/rejection as feedback, but do not treat unreviewed suggestions as ground truth.

A graph neural network is outside the initial scope. Reconsider only after pair labels, splits, and simple baselines are stable and it has a testable expected benefit.

## 10. Evaluation and reporting requirements

### Split protocol

- Prefer chronological train/validation/test partitions when trustworthy timestamps exist.
- Group by registered domain and, where available, campaign family to prevent near-duplicate leakage.
- Keep the final test set locked until feature, threshold, and model decisions are complete.
- Fit preprocessing, feature selection, calibration, and thresholds using training/validation data only.
- Record the split manifest, random seeds, source versions, and configuration hashes.
- If timestamps or reliable campaign labels are unavailable, state that limitation and do not imply temporal or campaign-level generalization.

### Required metrics

| Stage | Primary metrics | Additional diagnostics |
|---|---|---|
| Phishing detection | Precision, recall, F1, PR-AUC | ROC-AUC, confusion matrix, false-positive rate, prevalence, confidence intervals |
| Probability quality | Brier score, reliability/calibration plot | ECE with documented bins; calibration method |
| Candidate retrieval | Recall of known positive pairs | Candidates per observation, reduction from all-pairs, artifact coverage |
| Pair ranking | Average precision, precision@k, recall@k | Score calibration, error slices by modality availability/time/brand frequency |
| Clustering | Pairwise precision/recall/F1; B-cubed precision/recall/F1 where labels support it | Cluster size distribution, fragmentation, merge errors, singleton rate |
| Operations | Median/P95 latency, throughput | Per-modality failure/skipped rates, storage and run reproducibility |

Metrics MUST be reported with sample counts and confidence intervals where feasible. Accuracy alone is insufficient. Report at realistic prevalence if known; if using a balanced benchmark, label it as such and do not interpret its precision as production precision.

The graph similarity runner writes retrieval, pair-ranking, and clustering metrics into `outputs/<run_id>_similarity_summary.json`. Campaign metrics are marked unavailable when no source family labels exist; unlabeled observations are excluded rather than treated as negative examples. The evaluation threshold is fixed by `--evaluation-threshold` and must be selected on validation data before final test evaluation.

Saved multimodal inference runs can be evaluated against archive labels with `scripts/evaluate_multimodal_run.py`. The evaluator reports modality coverage and decision metrics; it marks ROC-AUC, PR-AUC, and overall calibration unavailable for a single-class slice.

### Baselines and ablations

Every main result MUST compare to relevant baselines:

- URL-only and HTML-only detection
- Best single modality vs fusion
- Fusion without each modality (ablation)
- Exact/near-duplicate matching vs graph candidate retrieval
- Fixed-weight similarity vs learned pair scorer, if trained
- Graph discovery with and without infrastructure context

## 11. Security, safety, and privacy requirements

- Initial experiments SHOULD operate on archived artifacts, not fetch live malicious pages.
- Any future crawler requires an isolated environment, strict egress controls, resource limits, and a documented authorization/safety review.
- Do not execute page scripts or submit forms as part of this capstone pipeline.
- Avoid storing credentials or secrets; sanitize analyst-visible output and logs.
- Preserve dataset provenance and respect source terms and redistribution constraints.

## 12. Implementation phases and deliverables

### Phase 0 — Research specification

Deliver: research questions, dataset inventory, label policy, threat model, evaluation split manifest, and baseline plan.

**Exit gate:** team can state which labels are inference inputs and which are evaluation-only; final claims are scoped to available data.

### Phase 1 — Data and contracts

Deliver: validated observation manifest, artifact availability audit, schema/version notes, duplicate analysis, and reproducible split assignment.

**Exit gate:** every observation and artifact has provenance; splits are reproducible and leakage checks are recorded.

### Phase 2 — Modality baselines

Deliver: per-modality outputs, status handling, baseline metrics, error analysis, and calibration evaluation where probabilities exist.

**Exit gate:** each modality’s score semantics and failure behavior are documented.

### Phase 3 — Fusion

Deliver: calibrated fusion baseline, conflict/missingness reporting, ablation results, and frozen threshold selection.

**Exit gate:** fusion is compared to the strongest single modality on locked test data.

### Phase 4 — Graph retrieval and scoring

Deliver: label-blind candidate generation, exact/near-duplicate baselines, pair scoring, candidate-recall and ranking metrics, explainable edges.

**Exit gate:** leakage audit passes; each edge is reproducible and carries evidence provenance.

### Phase 5 — Temporal clustering and analyst review

Deliver: candidate campaign view, review actions, cluster evaluation, timeline and evidence pivots.

**Exit gate:** the UI marks candidates as uncertain and preserves confirmation/rejection history.

### Phase 6 — Final evaluation and capstone report

Deliver: locked-test report, confidence intervals, ablations, limitations, reproducibility instructions, and demo scenario.

**Exit gate:** every headline claim maps to a metric, split, and script/configuration version.

## 13. Acceptance criteria

The capstone is ready for review when:

- A fresh run can reproduce the data split and headline tables from recorded configurations.
- No ground-truth family or target-brand field is used in graph retrieval or pair scoring.
- Missing/failed modality outputs are distinguishable from negative evidence.
- Fusion reports which modalities contributed and how the output was derived.
- Every campaign link includes provenance, score, evidence, and review state.
- Detection, retrieval, pair ranking, and clustering are evaluated separately against stated baselines.
- The report describes dataset limitations and avoids unsupported actor-attribution claims.

## 14. Current repository mapping

| Concern | Current location | PRD direction |
|---|---|---|
| Observation/model contracts | `schemas/` | Extend with versions and explicit provenance/status where needed |
| URL/HTML/OCR modules | `modules/url_analyzer/`, `modules/html_analyzer/`, `modules/ocr_extractor/` | Preserve evidence boundaries; OCR is supporting text evidence, not a calibrated classifier |
| Fusion | `modules/fusion_engine/fusion.py`, `configs/fusion_weights.yaml` | Calibrate eligible probability inputs; expose evidence and missingness |
| Candidate generation | `modules/graph_ai/candidate_generation/` | Enforce label-blind retrieval; evaluate recall |
| Pair features/scoring | `modules/graph_ai/feature_extraction/`, `modules/graph_ai/similarity/` | Baseline first; remove labels from feature path |
| Graph ingestion | `modules/graph_enrichment_mapper/` | Store versioned runs, evidence, candidate links, review state |
| Evaluation | `modules/evaluator/`, `scripts/`, `docs/evaluation/` | Lock split and connect all reported metrics to reproducible runs |
| User interface | `frontend/src/pages/`, `frontend/src/components/` | Show evidence, uncertainty, and review controls |

## 15. Open research decisions

These decisions must be documented before the corresponding phase begins:

1. Which dataset version and artifacts are actually available and redistributable?
2. Are reliable capture timestamps available, or only archive/record dates?
3. Is there independent campaign-family ground truth? What does that label represent?
4. What operating point is appropriate for the detection use case, and what false-positive cost is acceptable?
5. What analyst review sample can be annotated consistently if campaign labels are absent?
6. What is the minimum evidence required to surface a campaign candidate in the UI?

Until these are answered, campaign outputs should be presented as similarity-based candidate groups and performance claims should be limited to the available benchmark.

## References

- Phishpedia official repository and dataset: <https://github.com/lindsey98/Phishpedia>
- Le Pochat et al., *Towards Benchmark Datasets for Machine Learning Based Website Phishing Detection: An Experimental Study*: <https://doi.org/10.1016/j.engappai.2021.104347>
- Dalton et al., *PhreshPhish: A Real-World, High-Quality, Large-Scale Phishing Website Dataset and Benchmark*: <https://arxiv.org/abs/2507.10854>
- CYRAXI project overview: [`CYRAXI_PROJECT_OVERVIEW.md`](CYRAXI_PROJECT_OVERVIEW.md)
- CYRAXI evaluation report: [`evaluation/CYRAXI_MULTIMODAL_METRICS_REPORT.md`](evaluation/CYRAXI_MULTIMODAL_METRICS_REPORT.md)
