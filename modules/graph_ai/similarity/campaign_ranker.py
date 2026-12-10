"""Optional learned campaign pair ranker trained by the project pipeline."""
from pathlib import Path


class CampaignLinkRanker:
    FEATURE_NAMES = ["same_host", "same_registered_domain", "same_ip", "same_asn",
                     "path_token_jaccard", "same_scheme", "same_country",
                     "both_have_html", "both_have_screenshot"]

    def __init__(self, model_path=None):
        self.path = Path(model_path) if model_path else Path(__file__).resolve().parents[1] / "models/campaign_link_model.joblib"
        self.payload = None
        try:
            import joblib
            if self.path.is_file():
                self.payload = joblib.load(self.path)
        except Exception:
            self.payload = None

    @property
    def available(self):
        return self.payload is not None

    def score(self, left, right):
        if not self.available:
            return None
        from urllib.parse import urlsplit
        import numpy as np
        a, b = left.get("url", ""), right.get("url", "")
        ua, ub = urlsplit(a), urlsplit(b)
        domain_a = (left.get("domain") or ua.hostname or "").lower()
        domain_b = (right.get("domain") or ub.hostname or "").lower()
        ta, tb = set(ua.path.lower().split("/")) - {""}, set(ub.path.lower().split("/")) - {""}
        country_a, country_b = left.get("country_code"), right.get("country_code")
        vector = [[
            float(bool(ua.hostname and ua.hostname == ub.hostname)),
            float(bool(domain_a and domain_a == domain_b)),
            float(bool(left.get("ip") and left.get("ip") == right.get("ip"))),
            float(bool(left.get("asn") and left.get("asn") == right.get("asn"))),
            len(ta & tb) / len(ta | tb) if ta | tb else 0.0,
            float(ua.scheme == ub.scheme),
            float(bool(country_a and country_a == country_b)),
            0.0,
            0.0,
        ]]
        return float(self.payload["model"].predict_proba(np.asarray(vector, dtype=float))[0, 1])

