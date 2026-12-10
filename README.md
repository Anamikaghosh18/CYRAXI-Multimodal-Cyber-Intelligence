# CYRAXI — Multimodal Cybercrime Intelligence Platform

CYRAXI is a phishing investigation and campaign discovery platform. URL and HTML/NLP produce baseline scores; OCR provides supporting evidence; label-blind graph features connect observations into reviewable campaign candidates. Current Phishpedia data is phishing-only, so it cannot establish binary detection specificity or ROC-AUC without a benign holdout set.

---

## Dataset

The Phishpedia dataset is hosted on Google Drive. Download it before running the pipeline:

```
python scripts/download_dataset.py
```

The archive is saved to `data/phish_sample_30k.zip` by default. The pipeline also auto-downloads it on first run if the file is missing.

To use a custom path, set `PHISHPEDIA_ARCHIVE_PATH` in your `.env` file.

---

## Modules

| Module | Description |
|---|---|
| **Dataset Adapter** | Streams and indexes the phishing dataset into a canonical observation manifest |
| **URL Analysis** | Extracts lexical and statistical indicators from raw URLs to classify phishing intent |
| **HTML / NLP Analysis** | Parses page structure, form actions, and text semantics to detect credential harvesting |
| **OCR Extraction** | Reads rendered text from page screenshots to surface hidden phishing indicators |
| **Multimodal Fusion** | Combines available URL and HTML baseline scores; OCR is supporting evidence |
| **Campaign Graph AI** | Generates label-blind candidate links, scores pairs, and detects weighted Louvain communities |
| **Knowledge Graph** | Maps observations, predictions, domains, brands, and campaigns into a graph for relational reasoning |
| **Evaluation & Dashboard** | Benchmarks each modality and presents results through a web dashboard |

---

## Documentation

- [Product Requirements Document](docs/PRD.md) — shared research goals, system requirements, data contracts, evaluation protocol, and implementation phases
- [Project Overview](docs/CYRAXI_PROJECT_OVERVIEW.md) — architecture, module pipeline, benchmark results, graph schema, and API reference
- [Evaluation notes](docs/evaluation/CYRAXI_MULTIMODAL_METRICS_REPORT.md) — dataset limits and commands for reproducible metrics
- [Showcase guide](docs/SHOWCASE_GUIDE.md) — demo route, five-minute walkthrough, and supportable metric interpretations
- Graph discovery metrics are produced by `python scripts/run_graph_similarity.py --dry-run` and saved under `outputs/`; see the [PRD](docs/PRD.md#10-evaluation-and-reporting-requirements) for definitions and label-use limits.
- Evaluate saved multimodal outputs with `python scripts/evaluate_multimodal_run.py --archive <archive.zip> --outputs <run_dir>/model_outputs.jsonl`.
- Clean the complete source metadata and train the campaign pair ranker with `python scripts/clean_phishpedia_dataset.py` followed by `python scripts/train_campaign_link_model.py`. These steps never modify the source ZIP.

