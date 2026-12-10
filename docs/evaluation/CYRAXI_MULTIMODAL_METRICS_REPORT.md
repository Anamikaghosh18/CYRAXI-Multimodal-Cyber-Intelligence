# Evaluation status

The previously stored modality benchmark tables were generated from fixed snapshot values and are not reproducible evaluation outputs. They have been withdrawn and must not be cited as measured system performance.

## Reproducible workflow

1. Clean metadata without modifying the source archive:

   ```sh
   PYTHONPATH=. .venv/bin/python scripts/clean_phishpedia_dataset.py
   ```

2. Train and evaluate campaign pair ranking with family-disjoint train, validation, and test groups:

   ```sh
   PYTHONPATH=. .venv/bin/python scripts/train_campaign_link_model.py
   ```

3. Run multimodal inference and evaluate the saved outputs against the archive labels:

   ```sh
   PYTHONPATH=. .venv/bin/python scripts/run_multimodal.py --archive data/phish_sample_test.zip --output-dir outputs/evaluation_run --limit 100
   PYTHONPATH=. .venv/bin/python scripts/evaluate_multimodal_run.py --archive data/phish_sample_test.zip --outputs outputs/evaluation_run/model_outputs.jsonl
   ```

Campaign metrics are pair-level and sampled. They do not replace end-to-end candidate recall or cluster metrics on a temporally held-out campaign set. The current Phishpedia archive contains phishing examples only; detection specificity, ROC-AUC, PR-AUC, and calibration require a benign dataset with a compatible capture protocol. URL/HTML heuristic confidence values are not calibrated probabilities. Dashboard operational telemetry is shown separately from held-out model metrics.

## Latest local run (2026-12-10)

The 29,496-record source archive cleaning run retained 25,716 normalized unique URLs, excluded 3,780 exact normalized-URL duplicates, and recorded 238 duplicate-family conflicts. It found 20,753 distinct non-empty family IDs before limiting training to multi-record families. Binary detection model training was not attempted because the archive has zero benign records.

| Evaluation | Scope | Result |
|---|---|---|
| Campaign pair ranker | 70/15/15 campaign-family-disjoint split; 1,976 sampled test pairs | AP 0.894; ROC-AUC 0.902; precision 0.762; recall 0.913; F1 0.831 |
| Campaign pair ranking at 10 | Global ranking over the balanced sampled pair pool | P@10 1.000; R@10 0.010 |
| Graph candidate baseline | 100-record exploratory subset; 141 pairs | candidate recall 1.000; AP 0.706; P@10 1.000; R@10 0.169 |
| Thresholded graph clustering | Same 100-record subset, score threshold 0.6 | pairwise F1 0.641; B-cubed F1 0.888 |
| Louvain community detection | Same subset and threshold | modularity 0.851; ARI 0.635; NMI 0.952 |
| Multimodal phishing pipeline | 100 phishing-only records; URL/OCR 100 outputs, HTML 95, fusion 100 | recall: URL 0.120, HTML 0.768, fusion 0.050 |

These are exploratory measurements, not a final benchmark: graph and detection runs cover only 100 records; campaign pair metrics use balanced sampled pairs and mostly metadata/availability features; family labels may not equal operational campaigns. The fusion baseline performed poorly at its current threshold on the positive-only slice. Tune it only after obtaining a benign-containing validation set, then freeze thresholds and evaluate once on a separate test set.
