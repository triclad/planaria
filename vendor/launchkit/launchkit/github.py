"""A small JSON client for the GitHub REST API, used by `launch ready`. Reads only in this copy.

Credentials: GH_TOKEN, then GITHUB_TOKEN.
"""

from __future__ import annotations

import json
import os
import time
from typing import Any

from .api import ApiError, _retry_delay

GITHUB = "https://api.github.com"


class GitHub:
    RETRY_STATUS = (429, 502, 503)
    MAX_RETRIES = 4

    def __init__(self, session: Any = None, token: str | None = None, sleep=time.sleep):
        if session is None:
            import requests

            session = requests.Session()
        self.session = session
        self._sleep = sleep
        if token is None:
            token = (os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN") or "").strip()
        self.headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
        if token:
            self.headers["Authorization"] = f"Bearer {token}"

    def request(self, method: str, path: str, body: Any = None) -> Any:
        """Returns the decoded body (None when empty). Raises ApiError on any status >= 300."""
        url = f"{GITHUB}{path}"
        for attempt in range(self.MAX_RETRIES + 1):
            resp = self.session.request(method, url, json=body, headers=self.headers, timeout=60)
            if resp.status_code not in self.RETRY_STATUS or attempt == self.MAX_RETRIES:
                break
            self._sleep(_retry_delay(resp, attempt))
        if resp.status_code >= 300:
            try:
                detail = json.dumps(resp.json())
            except ValueError:
                detail = resp.text
            raise ApiError(method, url, resp.status_code, detail[:600])
        if not resp.content:
            return None
        return resp.json()

    def get(self, path: str) -> Any:
        return self.request("GET", path)

    def get_or_none(self, path: str) -> Any:
        try:
            return self.get(path)
        except ApiError as e:
            if e.status == 404:
                return None
            raise
