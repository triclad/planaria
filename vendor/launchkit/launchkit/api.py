"""Credentials and a small JSON client for Google APIs.

Credentials, in order:
  1. LAUNCH_GCP_SA_JSON      the launch-agent service-account key (JSON text)
  2. LAUNCH_GCP_SA_JSON_B64  the same, base64-encoded
  3. Application Default Credentials (Cloud Shell, `gcloud auth application-default login`)

Key material is never printed; only the identity's email is.
"""

from __future__ import annotations

import base64
import json
import os
import time
from dataclasses import dataclass
from typing import Any

SCOPES = (
    "https://www.googleapis.com/auth/cloud-platform",
    "https://www.googleapis.com/auth/firebase",
    "https://www.googleapis.com/auth/analytics.edit",
    "https://www.googleapis.com/auth/analytics.manage.users",
    "https://www.googleapis.com/auth/analytics.readonly",  # GA4 Data API: verify's realtime report, the Search Console link check
    "https://www.googleapis.com/auth/tagmanager.edit.containers",
    "https://www.googleapis.com/auth/tagmanager.edit.containerversions",
    "https://www.googleapis.com/auth/tagmanager.publish",
    "https://www.googleapis.com/auth/tagmanager.manage.users",  # read-only use: doctor checks publish rights
    "https://www.googleapis.com/auth/androidpublisher",
    "https://www.googleapis.com/auth/siteverification",
    "https://www.googleapis.com/auth/webmasters",
)

# `launch ready` reads only: a read-only service account (Viewer on the GA4 property, Search Console user) is enough.
READONLY_SCOPES = (
    "https://www.googleapis.com/auth/analytics.readonly",
    "https://www.googleapis.com/auth/webmasters.readonly",
    "https://www.googleapis.com/auth/tagmanager.readonly",
)

FIREBASE = "https://firebase.googleapis.com/v1beta1"
GA4 = "https://analyticsadmin.googleapis.com/v1beta"
GA4_ALPHA = "https://analyticsadmin.googleapis.com/v1alpha"
DATA = "https://analyticsdata.googleapis.com/v1beta"  # GA4 Data API: reports, read-only
CRM = "https://cloudresourcemanager.googleapis.com/v3"
STORAGE = "https://storage.googleapis.com/storage/v1"
GTM = "https://tagmanager.googleapis.com/tagmanager/v2"


class ApiError(RuntimeError):
    def __init__(self, method: str, url: str, status: int, body: str):
        super().__init__(f"{method} {url} -> {status}: {body[:600]}")
        self.status = status
        self.body = body


@dataclass(frozen=True)
class Identity:
    email: str
    kind: str  # "service_account" | "adc"
    sa_json: str | None  # handed to Terraform as GOOGLE_CREDENTIALS; never logged


def service_account_json() -> str | None:
    raw = os.environ.get("LAUNCH_GCP_SA_JSON")
    if raw and raw.strip():
        return raw
    b64 = os.environ.get("LAUNCH_GCP_SA_JSON_B64")
    if b64 and b64.strip():
        return base64.b64decode(b64).decode("utf-8")
    return None


def load_credentials(scopes: tuple[str, ...] = SCOPES):
    """Returns (google.auth credentials, Identity)."""
    raw = service_account_json()
    if raw:
        from google.oauth2 import service_account

        info = json.loads(raw)
        creds = service_account.Credentials.from_service_account_info(info, scopes=list(scopes))
        return creds, Identity(email=info.get("client_email", "?"), kind="service_account", sa_json=raw)
    import google.auth

    creds, _ = google.auth.default(scopes=list(scopes))
    email = getattr(creds, "service_account_email", None) or getattr(creds, "account", None) or "application-default"
    return creds, Identity(email=str(email), kind="adc", sa_json=None)


def _retry_delay(resp: Any, attempt: int) -> float:
    """Seconds to wait before retrying a rate-limited call: Retry-After, else 5, 10, 20, 40, 60."""
    after = (getattr(resp, "headers", None) or {}).get("Retry-After")
    try:
        return min(float(after), 120.0)
    except (TypeError, ValueError):
        return float(min(5 * 2 ** attempt, 60))


class Client:
    """JSON over HTTPS with quota billed to the ops project (x-goog-user-project)."""

    # Rate limits are per minute (Firebase allows 9 provision requests per minute per project,
    # which a Terraform run that just made the apps uses up), so back off across about a minute.
    RETRY_STATUS = (429, 503)
    MAX_RETRIES = 5

    def __init__(self, session: Any, quota_project: str | None, max_polls: int = 10, sleep=time.sleep):
        self.session = session
        self.quota_project = quota_project
        self.max_polls = max_polls
        self._sleep = sleep

    @classmethod
    def from_credentials(cls, creds: Any, quota_project: str | None) -> "Client":
        from google.auth.transport.requests import AuthorizedSession

        return cls(AuthorizedSession(creds), quota_project)

    def request(self, method: str, url: str, body: Any = None, params: dict | None = None) -> dict:
        headers = {"Content-Type": "application/json"}
        if self.quota_project:
            headers["x-goog-user-project"] = self.quota_project
        for attempt in range(self.MAX_RETRIES + 1):
            resp = self.session.request(method, url, json=body, params=params, headers=headers, timeout=60)
            if resp.status_code not in self.RETRY_STATUS or attempt == self.MAX_RETRIES:
                break
            self._sleep(_retry_delay(resp, attempt))
        if resp.status_code >= 300:
            raise ApiError(method, url, resp.status_code, resp.text)
        return resp.json() if resp.content else {}

    def get(self, url: str, params: dict | None = None) -> dict:
        return self.request("GET", url, params=params)

    def get_or_none(self, url: str, params: dict | None = None) -> dict | None:
        """GET that reads 404 (and Firebase's 403 for "not a Firebase project") as absent."""
        try:
            return self.get(url, params)
        except ApiError as e:
            if e.status == 404:
                return None
            raise

    def post(self, url: str, body: Any = None, params: dict | None = None) -> dict:
        return self.request("POST", url, body=body, params=params)

    def patch(self, url: str, body: Any, params: dict | None = None) -> dict:
        return self.request("PATCH", url, body=body, params=params)

    def list_all(self, url: str, key: str, params: dict | None = None, page_size: int | None = 200) -> list[dict]:
        """All pages of a list call. page_size=None for APIs that reject pageSize (Tag Manager)."""
        out: list[dict] = []
        p = dict(params or {})
        if page_size:
            p.setdefault("pageSize", page_size)
        while True:
            page = self.get(url, p)
            out.extend(page.get(key, []))
            token = page.get("nextPageToken")
            if not token:
                return out
            p["pageToken"] = token

    def wait(self, base: str, operation: dict) -> dict:
        """Waits for a long-running operation, at most max_polls polls with backoff."""
        op = operation
        for i in range(self.max_polls):
            if op.get("done"):
                if "error" in op:
                    raise ApiError("OPERATION", op.get("name", "?"), 500, json.dumps(op["error"]))
                return op.get("response", {})
            self._sleep(min(2 * (i + 1), 15))
            op = self.get(f"{base}/{op['name']}")
        raise ApiError("OPERATION", op.get("name", "?"), 504, f"still running after {self.max_polls} polls; re-run later")
