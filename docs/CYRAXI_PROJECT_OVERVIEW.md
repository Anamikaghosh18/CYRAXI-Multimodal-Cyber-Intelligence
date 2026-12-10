# CYRAXI — Multimodal Cybercrime Intelligence Platform

> **Academic / Research Overview**  
> A multimodal AI pipeline for phishing detection and digital forensics, backed by a knowledge graph.

---

## Table of Contents

0. [Product Requirements Document](PRD.md)
1. [Project Summary](#1-project-summary)
2. [System Architecture](#2-system-architecture)
3. [Module Pipeline](#3-module-pipeline)
4. [URL Analysis — Benchmark Results](#4-url-analysis--benchmark-results)
5. [Knowledge Graph Data Model](#5-knowledge-graph-data-model)
6. [Evaluation Metrics & Scientific Figures](#6-evaluation-metrics--scientific-figures)
7. [API Reference](#7-api-reference)

---

The current product and research direction is defined in the [CYRAXI Product Requirements Document](PRD.md). It distinguishes phishing detection from campaign discovery and specifies the data boundaries and evaluation protocol for future work.

## 1. Project Summary

CYRAXI is a multimodal cybercrime intelligence platform. Its implemented evidence modalities are URL, HTML/NLP, and OCR; graph analysis links observations into reviewable campaign candidates:

| Modality | Module | Description |
|---|---|---|
| **URL Analysis** | `modules/url_analyzer/` | Lexical + statistical feature extraction with ensemble classification |
| **HTML / NLP** | `modules/html_analyzer/` | DOM parsing, form action detection, and semantic text analysis |
| **OCR Extraction** | `modules/ocr_extractor/` | Screenshot text and credential keyword extraction |
| **Campaign graph** | `modules/graph_ai/` | Candidate generation, label-blind pair features, community detection |
| **Multimodal Fusion** | `modules/fusion_engine/` | URL/HTML baseline score with OCR as supporting evidence |

All modules produce a canonical `ModelOutputEnvelope` (defined in `schemas/model-output.schema.json`) and results are ingested into a **knowledge graph** for campaign clustering and graph-based reasoning.

---

## 2. System Architecture

```mermaid
flowchart TD
    ZIP["phish_sample_30k.zip\n(29,496 observations)"]
    M1["Module 1\nDataset Adapter &\nManifest Generator"]
    M2["Module 2\nURL Analysis Pipeline"]
    M3["Module 3\nHTML / NLP Analysis"]
    M4["Module 4\nOCR Extraction"]
    M5["Module 5\nMultimodal Fusion Engine"]
    M6["Module 6\nCampaign Graph AI"]
    M7["Module 7\nKnowledge Graph"]
    M8["Module 8\nEvaluation & Dashboard"]

    ZIP --> M1
    M1 --> M2
    M1 --> M3
    M1 --> M4
    M2 --> M6
    M3 --> M6
    M4 --> M5
    M1 --> M7
    M6 --> M7
    M6 --> M8
    M7 --> M8
```

**Key architectural principles:**
- **Modular isolation** — each module has a single responsibility; new models plug in via abstract interfaces
- **Contract-driven** — all inter-module data is validated against JSON Schema contracts
- **Test-driven** — every module ships with a `tests/` suite

---

## 3. Module Pipeline

### Module 1 — URL Analysis Pipeline
- **Input:** `Observation.url`
- **Output:** `ModelOutputEnvelope` (`modality: "url"`)
- **Models:** Heuristic baseline and saved URL models; reported quality must come from a reproducible held-out evaluation.

### Module 2 — HTML / NLP Analysis
- **Input:** `artifacts.html` byte stream
- **Output:** `ModelOutputEnvelope` (`modality: "html_nlp"`)
- **Missing-data handling:** Returns `status: "skipped"` with code `W_HTML_MISSING`

### Module 3 — OCR Extraction
- **Input:** `artifacts.screenshot` (`shot.png`)
- **Output:** `ModelOutputEnvelope` (`modality: "ocr"`)

### Module 4 — Multimodal Fusion Engine
- **Input:** All upstream `ModelOutputEnvelope` records for one `observation_id`
- **Output:** Unified `ModelOutputEnvelope` (`modality: "multimodal_fusion"`)
- **Logic:** URL/HTML baseline score with missing-evidence reporting; scores are uncalibrated heuristics.

### Module 5 — Campaign graph and Knowledge Graph
- **Input:** Canonical observations + fusion envelopes
- **Output:** Populated knowledge graph (idempotent MERGE operations)
- **Scripts:** `modules/graph_ingestion/`, batch migration scripts

### Module 7 — Evaluation & Reporting Dashboard
- **Input:** Ground truth + model predictions
- **Output:** Scientific metric plots, benchmark reports, web dashboard
- **Scripts:** `scripts/evaluate_multimodal_run.py`, `scripts/run_graph_similarity.py`, `scripts/train_campaign_link_model.py`

---

## 4. Evaluation status

Earlier benchmark tables in this overview were fixed snapshot values without a reproducible evaluation artifact; they have been withdrawn. The current URL and HTML outputs are baseline scores, not validated/calibrated probabilities. Campaign pair-ranking results are saved under `outputs/campaign_model/` after the training workflow and have sampling limitations described in the evaluation report.

---

## 5. Knowledge Graph Data Model

### Node Entities

| Node Label | Key ID | Primary Properties |
|---|---|---|
| `Observation` | `observation_id` | `source_record_id`, `dataset_id`, `label` |
| `URL` | `url_hash` (sha256) | `raw_url`, `scheme`, `path`, `query` |
| `Domain` | `name` (FQDN) | `tld`, `subdomain_count`, `registered_domain` |
| `IPAddress` | `ip` | `country_code`, `country_name` |
| `AutonomousSystem` | `asn` | `name` (ISP / routing authority) |
| `WebPageCapture` | `capture_id` | `screenshot_hash`, `html_hash` |
| `Brand` | `brand_id` (slug) | `name`, `sector`, `official_domain` |
| `EvidenceItem` | `evidence_id` | `modality`, `metric_name`, `score` |
| `ModelRun` | `run_id` | `model_name`, `version`, `hardware` |
| `Prediction` | `prediction_id` | `verdict`, `confidence`, `status` |
| `CampaignCandidate` | `campaign_id` | `family_id`, `first_seen`, `confidence` |

### Key Relationships

| Source → Relationship → Target | Properties |
|---|---|
| `Observation` → `CAPTURED_URL` → `URL` | `timestamp` |
| `URL` → `HOSTED_ON` → `Domain` | — |
| `Domain` → `RESOLVED_TO` → `IPAddress` | `resolved_at` |
| `IPAddress` → `ANNOUNCED_BY` → `AutonomousSystem` | — |
| `Observation` → `TARGETS_BRAND` → `Brand` | `confidence`, `is_ground_truth` |
| `ModelRun` → `PRODUCED` → `Prediction` | `created_at` |
| `Prediction` → `SUPPORTED_BY` → `EvidenceItem` | `weight_contribution` |
| `Observation` → `SUSPECTED_CAMPAIGN_MEMBER` → `CampaignCandidate` | `similarity_score`, `method` |

> [!IMPORTANT]
> Visual similarity or shared brand targeting is **not** definitive attacker attribution. `SUSPECTED_CAMPAIGN_MEMBER` edges are tagged with algorithm provenance, similarity metrics, and confidence scores to avoid false grouping.

```mermaid
flowchart LR
    ZIP["phish_sample_30k.zip"]
    READER["PhishpediaDatasetReader"]
    URL["URLAnalysisService"]
    BRIDGE["run_pipeline.py"]
    MAPPER["GraphEnrichmentMapper"]
    NEO4J[("Knowledge Graph\nDatabase")]
    API["Graph API :8001"]
    DASH["Dashboard :3000"]

    ZIP --> READER --> BRIDGE
    BRIDGE --> URL --> BRIDGE
    BRIDGE --> MAPPER --> NEO4J
    NEO4J --> API --> DASH
```

---

## 6. Evaluation Metrics

Use run-specific held-out evaluations and the documented data/split limitations in [`docs/evaluation/CYRAXI_MULTIMODAL_METRICS_REPORT.md`](evaluation/CYRAXI_MULTIMODAL_METRICS_REPORT.md). Dashboard operational measurements are separate from model quality metrics.

---

## 7. API Reference

### URL Analysis
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/v1/url/analyze` | Analyze a single URL |
| `POST` | `/api/v1/url/batch-analyze` | High-throughput batch analysis |

### Investigation / Metrics
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/v1/investigation/metrics` | Aggregated platform metrics (phishing rate, latency, brand distribution) |
| `GET` | `/api/v1/investigation/model-metrics` | Latest persisted detection, campaign-link, and graph-discovery evaluations |
| `POST` | `/api/v1/investigation/` | Submit new investigation |
| `GET` | `/api/v1/investigation/{id}` | Retrieve investigation result |

### Graph API (port 8001)
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/v1/graph/domain/{domain}` | Domain subgraph |
| `GET` | `/api/v1/graph/campaign/{id}` | Campaign cluster details |

---



