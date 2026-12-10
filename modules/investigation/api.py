"""
Investigation API Server
Exposes investigation workflow endpoints for the frontend.
"""

import os
import logging
import subprocess
import sys
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Literal
from pydantic import BaseModel, Field
from fastapi import FastAPI, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware

from modules.investigation.service import InvestigationService
from modules.investigation.persistence import InvestigationPersistence
from modules.graph_enrichment_mapper.infra.neo4j_driver import Neo4jDriver, GraphConnectionError
from modules.dataset_adapter.s3_artifacts import load_project_env

logger = logging.getLogger(__name__)


class ArchiveExperimentRequest(BaseModel):
    mode: Literal["random", "selected"] = "selected"
    observation_ids: List[str] = Field(default_factory=list, max_length=20)
    count: int = Field(default=3, ge=1, le=20)
    limit_related: int = Field(default=10, ge=1, le=50)


class EvaluationRunRequest(BaseModel):
    kind: Literal["multimodal", "graph_ai"]
    sample_size: int = Field(default=100, ge=10, le=5000)


ROOT = Path(__file__).resolve().parents[2]
_evaluation_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="cyraxi-evaluation")
_evaluation_jobs = {}
_evaluation_jobs_lock = threading.Lock()


def _run_evaluation_job(run_id: str, kind: str, sample_size: int, archive_path: Path) -> None:
    output_dir = ROOT / "outputs" / "evaluation_runs" / run_id
    output_dir.mkdir(parents=True, exist_ok=True)
    with _evaluation_jobs_lock:
        _evaluation_jobs[run_id].update({"status": "running", "started_at": datetime.now(timezone.utc).isoformat()})

    try:
        if kind == "multimodal":
            command = [
                sys.executable, "scripts/run_multimodal.py",
                "--archive", str(archive_path),
                "--output-dir", str(output_dir),
                "--limit", str(sample_size),
                "--offset", "0",
            ]
            inference = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, timeout=21600)
            if inference.returncode:
                raise RuntimeError((inference.stderr or inference.stdout or "Multimodal inference failed")[-4000:])
            evaluation = subprocess.run([
                sys.executable, "scripts/evaluate_multimodal_run.py",
                "--archive", str(archive_path),
                "--outputs", str(output_dir / "model_outputs.jsonl"),
                "--output", str(output_dir / "evaluation.json"),
            ], cwd=ROOT, capture_output=True, text=True, timeout=21600)
            if evaluation.returncode:
                raise RuntimeError((evaluation.stderr or evaluation.stdout or "Multimodal evaluation failed")[-4000:])
            result_path = output_dir / "evaluation.json"
            artifacts = {"evaluation": str(result_path.relative_to(ROOT))}
        else:
            graph_run_id = f"graph_eval_{run_id}"
            command = [
                sys.executable, "scripts/run_graph_similarity.py",
                "--archive", str(archive_path),
                "--limit", str(sample_size),
                "--offset", "0",
                "--run-id", graph_run_id,
            ]
            run = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, timeout=21600)
            if run.returncode:
                raise RuntimeError((run.stderr or run.stdout or "Graph AI evaluation failed")[-4000:])
            result_path = ROOT / "outputs" / f"{graph_run_id}_similarity_summary.json"
            artifacts = {"graph_summary": str(result_path.relative_to(ROOT))}

        with _evaluation_jobs_lock:
            _evaluation_jobs[run_id].update({
                "status": "completed",
                "completed_at": datetime.now(timezone.utc).isoformat(),
                "artifacts": artifacts,
            })
    except Exception as exc:
        logger.exception("Evaluation run %s failed", run_id)
        with _evaluation_jobs_lock:
            _evaluation_jobs[run_id].update({
                "status": "failed",
                "completed_at": datetime.now(timezone.utc).isoformat(),
                "error": f"{type(exc).__name__}: {exc}",
            })


def create_app() -> FastAPI:
    """Application factory for the Investigation API service."""

    app = FastAPI(
        title="CYRAXI Investigation API",
        version="1.0.0",
        description="End-to-end cybercrime investigation workflow API",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[o.strip() for o in os.getenv("CORS_ALLOWED_ORIGINS", "*").split(",") if o.strip()],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Lazy initialization
    _state = {"service": None, "persistence": None, "error": None}

    def _get_service():
        load_project_env()
        if _state["service"] is not None:
            return _state["service"]
        neo4j_driver = Neo4jDriver()
        graph_error = None
        try:
            neo4j_driver.connect()
        except Exception as exc:
            # Keep the driver so archive requests can retry connection instead
            # of silently creating a second, uninitialized driver in the service.
            graph_error = f"{type(exc).__name__}: {exc}"
            logger.exception("Could not connect the investigation API to Neo4j")

        service = InvestigationService(
            archive_path=os.getenv("PHISHPEDIA_ARCHIVE_PATH", "data/phish_sample_30k.zip"),
            neo4j_driver=neo4j_driver,
        )
        persistence = InvestigationPersistence(
            neo4j_driver=neo4j_driver,
            output_dir="outputs/investigations",
        )
        _state["service"] = service
        _state["persistence"] = persistence
        _state["error"] = graph_error
        return _state["service"]

    def _ensure_graph_available(service):
        """Connect or return a useful dependency error for graph-backed routes."""
        try:
            service.neo4j_driver.connect()
            _state["error"] = None
        except Exception as exc:
            _state["error"] = f"{type(exc).__name__}: {exc}"
            logger.exception("Graph database unavailable for an archive request")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"The archive database is unavailable. Check that Neo4j is running and the NEO4J_URI, NEO4J_USERNAME, and NEO4J_PASSWORD settings are correct. ({type(exc).__name__}: {exc})",
            ) from exc

    @app.on_event("shutdown")
    def close_services():
        if _state.get("service") is not None:
            if _state["service"]._artifact_archive is not None:
                _state["service"]._artifact_archive.close()
            artifact_source = _state["service"]._artifact_source
            storage_client = getattr(artifact_source, "client", None)
            if storage_client is not None:
                storage_client.close()
            _state["service"].neo4j_driver.close()

    @app.get("/health", tags=["Health"])
    def health():
        error = _state.get("error")
        return {
            "status": "degraded" if error else "healthy",
            "module": "investigation_api",
            "detail": error or (
                "ready" if _state["service"] else
                "API ready; investigation dependencies initialize on first analysis"
            ),
        }

    @app.post(
        "/api/v1/investigation/analyze",
        tags=["Investigation"],
    )
    def investigate(
        input_value: str,
        input_type: str = "observation_id",
        limit_related: int = 10,
    ):
        """Run investigation on observation ID or URL."""
        service = _get_service()

        report = service.investigate(
            input_value=input_value,
            input_type=input_type,
            limit_related=limit_related,
        )

        # Persist to filesystem
        if _state["persistence"]:
            _state["persistence"].persist(report, neo4j=False, filesystem=True)

        return report

    @app.get("/api/v1/investigation/archive/observations", tags=["Archive Experiments"])
    def list_archive_observations(
        limit: int = Query(default=50, ge=1, le=100),
        offset: int = Query(default=0, ge=0),
        search: str = Query(default="", max_length=200),
    ):
        """Browse the indexed attack records stored in Neo4j."""
        try:
            service = _get_service()
            _ensure_graph_available(service)
            return service.list_database_observations(limit=limit, offset=offset, search=search)
        except HTTPException:
            raise
        except Exception as exc:
            logger.exception("Could not list archive observations")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"Attack database unavailable: {type(exc).__name__}: {exc}",
            )

    @app.post("/api/v1/investigation/archive/run", tags=["Archive Experiments"])
    def run_archive_experiment(request: ArchiveExperimentRequest):
        """Run analysis for a random archive sample or explicitly selected records."""
        try:
            service = _get_service()
        except Exception as exc:
            logger.exception("Could not initialize the investigation service")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"The investigation service could not start: {type(exc).__name__}: {exc}",
            ) from exc
        _ensure_graph_available(service)
        try:
            if request.mode == "random":
                observations = service.sample_database_observations(request.count)
                requested_ids = [obs.get("observation_id") for obs in observations]
            else:
                requested_ids = list(dict.fromkeys(request.observation_ids))
                if not requested_ids:
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                        detail="Select at least one archive record or choose random sampling.",
                    )
                if len(requested_ids) > 20:
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                        detail="A single archive experiment can include at most 20 records.",
                    )
                found = service.get_database_observations(requested_ids)
                observations = [found[obs_id] for obs_id in requested_ids if obs_id in found]
        except HTTPException:
            raise
        except Exception as exc:
            logger.exception("Could not load archive records for an investigation run")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"Could not read archive records from Neo4j: {type(exc).__name__}: {exc}",
            ) from exc

        reports = []
        found_ids = {observation["observation_id"] for observation in observations}
        persistence = _state["persistence"]
        for observation in observations:
            observation_id = observation["observation_id"]
            try:
                report = service.investigate(
                    input_value=observation_id,
                    input_type="observation_id",
                    limit_related=request.limit_related,
                    observation_data=observation,
                )
                if persistence:
                    persistence.persist(report, neo4j=False, filesystem=True)
                reports.append({
                    "investigation_id": report["investigation_id"],
                    "observation_id": observation_id,
                    "input_value": report["input_value"],
                    "status": report["status"],
                    "created_at": report["created_at"],
                    "runtime_ms": report.get("execution_metadata", {}).get("total_runtime_ms"),
                    "target_brand": (observation.get("label") or {}).get("ground_truth", {}).get("target_brand"),
                    "domain": (observation.get("url") or {}).get("domain"),
                    "related_count": len(report.get("related_observations", [])),
                    "module_statuses": {
                        name: (result or {}).get("status")
                        for name, result in report.get("module_results", {}).items()
                        if name != "graph_persistence"
                    },
                    "graph_status": (report.get("module_results", {}).get("graph_persistence") or {}).get("status"),
                    "warning_count": len(report.get("warnings", [])),
                })
            except Exception as exc:
                reports.append({
                    "observation_id": observation_id,
                    "target_brand": (observation.get("label") or {}).get("ground_truth", {}).get("target_brand"),
                    "domain": (observation.get("url") or {}).get("domain"),
                    "status": "error",
                    "error": f"{type(exc).__name__}: {exc}",
                    "module_statuses": {},
                    "warning_count": 1,
                })

        missing_ids = [obs_id for obs_id in requested_ids if obs_id not in found_ids]
        return {
            "mode": request.mode,
            "requested_count": request.count if request.mode == "random" else len(requested_ids),
            "completed_count": sum(result.get("status") != "error" for result in reports),
            "failed_count": sum(result.get("status") == "error" for result in reports),
            "limit_related": request.limit_related,
            "results": reports,
            "missing_observation_ids": missing_ids,
        }

    @app.get(
        "/api/v1/investigation/metrics",
        tags=["Investigation"],
    )
    def get_investigation_metrics():
        """Retrieve aggregated workspace intelligence & performance metrics across saved investigations."""
        from pathlib import Path
        import json
        from modules.evaluator.metrics import aggregate_investigation_metrics

        output_dir = Path("outputs/investigations")
        if not output_dir.exists():
            return aggregate_investigation_metrics([])

        reports = []
        for filepath in output_dir.glob("*.json"):
            try:
                with open(filepath, "r", encoding="utf-8") as f:
                    reports.append(json.load(f))
            except Exception:
                continue

        return aggregate_investigation_metrics(reports)

    @app.post("/api/v1/investigation/evaluation-runs", tags=["Evaluation Runs"])
    def start_evaluation_run(request: EvaluationRunRequest):
        """Queue a reproducible multimodal or graph AI evaluation on a dataset prefix."""
        load_project_env()
        configured_archive = Path(os.getenv("PHISHPEDIA_ARCHIVE_PATH", "data/phish_sample_30k.zip"))
        archive_path = configured_archive if configured_archive.is_absolute() else ROOT / configured_archive
        if not archive_path.is_file():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Configured dataset archive was not found: {configured_archive}",
            )

        run_id = f"eval_{uuid.uuid4().hex[:12]}"
        job = {
            "run_id": run_id,
            "kind": request.kind,
            "sample_size": request.sample_size,
            "status": "queued",
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        with _evaluation_jobs_lock:
            _evaluation_jobs[run_id] = job
        _evaluation_executor.submit(_run_evaluation_job, run_id, request.kind, request.sample_size, archive_path)
        return job

    @app.get("/api/v1/investigation/evaluation-runs/{run_id}", tags=["Evaluation Runs"])
    def get_evaluation_run(run_id: str):
        """Return current queue/run status for a launched evaluation."""
        with _evaluation_jobs_lock:
            job = _evaluation_jobs.get(run_id)
            if job is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evaluation run not found.")
            return dict(job)

    @app.get("/api/v1/investigation/model-metrics", tags=["Investigation"])
    def get_model_metrics():
        """Return persisted held-out model evaluations, separate from run telemetry."""
        from pathlib import Path
        import json

        root = Path("outputs")
        result = {"campaign_link": None, "multimodal_detection": None, "graph_discovery": None, "cleaning_summary": None}
        cleaning = root / "cleaned_dataset" / "cleaning_summary.json"
        if cleaning.is_file():
            try:
                result["cleaning_summary"] = json.loads(cleaning.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                pass
        campaign = root / "campaign_model" / "campaign_link_metrics.json"
        if not campaign.is_file():
            campaign = Path("modules/graph_ai/models/campaign_link_metrics.json")
        if campaign.is_file():
            try:
                result["campaign_link"] = json.loads(campaign.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                pass
        evaluation_files = sorted(root.glob("evaluation_runs/*/evaluation.json"), key=lambda p: p.stat().st_mtime, reverse=True)
        if evaluation_files:
            try:
                result["multimodal_detection"] = json.loads(evaluation_files[0].read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                pass
        graph_files = sorted(root.glob("*_similarity_summary.json"), key=lambda p: p.stat().st_mtime, reverse=True)
        if graph_files:
            try:
                result["graph_discovery"] = json.loads(graph_files[0].read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                pass
        return result

    @app.get(
        "/api/v1/investigation/{investigation_id}",
        tags=["Investigation"],
    )
    def get_investigation(investigation_id: str):
        """Retrieve a saved investigation report, enriched with live graph intelligence if available."""
        from pathlib import Path
        import json

        report_path = Path("outputs/investigations") / f"{investigation_id}.json"

        if not report_path.exists():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Investigation {investigation_id} not found",
            )

        with open(report_path, "r", encoding="utf-8") as f:
            report = json.load(f)

        # Enrich report if related observations or community are missing in older saved files
        obs_id = report.get("observation_id")
        if obs_id:
            try:
                service = _get_service()
                if service and getattr(service, "neo4j_driver", None):
                    updated = False
                    related = report.get("related_observations") or []
                    if not report.get("related_observations"):
                        related = service._retrieve_related_observations(obs_id)
                        if related:
                            report["related_observations"] = related
                            updated = True

                    gi = report.get("graph_intelligence") or {}
                    if not gi.get("community") or not gi["community"].get("cluster_id"):
                        comm = service._retrieve_community_info(obs_id, related)
                        if comm:
                            gi["community"] = comm
                            updated = True

                    if not gi.get("entity_ranking") or not gi["entity_ranking"].get("observation_rank"):
                        ranking = service._retrieve_entity_ranking(obs_id, related)
                        if ranking:
                            gi["entity_ranking"] = ranking
                            updated = True

                    if not gi.get("temporal_analysis") or not gi["temporal_analysis"].get("time_bucket"):
                        temporal = service._retrieve_temporal_info(obs_id)
                        if temporal:
                            gi["temporal_analysis"] = temporal
                            updated = True

                    if updated:
                        report["graph_intelligence"] = gi
                        try:
                            with open(report_path, "w", encoding="utf-8") as f:
                                json.dump(report, f, indent=2)
                        except Exception:
                            pass
            except Exception:
                pass

        return report

    @app.get(
        "/api/v1/investigation",
        tags=["Investigation"],
    )
    def list_investigations(limit: int = 50):
        """List recent investigations."""
        from pathlib import Path
        import json

        output_dir = Path("outputs/investigations")
        if not output_dir.exists():
            return {"investigations": []}

        investigations = []
        for filepath in sorted(output_dir.glob("*.json"), reverse=True)[:limit]:
            try:
                with open(filepath, "r") as f:
                    report = json.load(f)
                    investigations.append({
                        "investigation_id": report["investigation_id"],
                        "observation_id": report["observation_id"],
                        "input_type": report["input_type"],
                        "input_value": report["input_value"],
                        "status": report["status"],
                        "created_at": report["created_at"],
                        "related_count": len(report.get("related_observations", [])),
                        "runtime_ms": report.get("execution_metadata", {}).get("total_runtime_ms"),
                    })
            except Exception:
                continue

        return {"investigations": investigations}

    return app


app = create_app()
