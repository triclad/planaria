"""Read-only discovery of what already exists, so Terraform imports it instead of creating it."""

from __future__ import annotations

from dataclasses import dataclass

from .api import CRM, FIREBASE, ApiError, Client
from .spec import Spec
from .tf import Adopt


@dataclass(frozen=True)
class Found:
    project_reachable: bool
    adopt: Adopt


def discover(client: Client, spec: Spec) -> Found:
    g = spec.google
    try:
        client.get(f"{CRM}/projects/{g.project}")
        reachable = True
    except ApiError as e:
        if e.status not in (403, 404):  # CRM answers 403 for both "missing" and "no access"
            raise
        reachable = False
    if not reachable:
        return Found(False, Adopt())

    try:
        firebase = client.get_or_none(f"{FIREBASE}/projects/{g.project}") is not None
    except ApiError as e:
        if e.status != 403:  # Firebase answers 403 for a project that is not a Firebase project yet
            raise
        firebase = False
    ios_id = android_id = ""
    if firebase and spec.ios_bundle_id:
        apps = client.list_all(f"{FIREBASE}/projects/{g.project}/iosApps", "apps")
        ios_id = next((a["appId"] for a in apps if a.get("bundleId") == spec.ios_bundle_id), "")
    if firebase and spec.android_package:
        apps = client.list_all(f"{FIREBASE}/projects/{g.project}/androidApps", "apps")
        android_id = next((a["appId"] for a in apps if a.get("packageName") == spec.android_package), "")
    return Found(True, Adopt(project=True, firebase=firebase, ios_app_id=ios_id, android_app_id=android_id))
