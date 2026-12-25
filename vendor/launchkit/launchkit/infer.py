"""Organisation settings the machine left unset, worked out from what the launch agent can see.

The service-account key names the ops project and the agent. The organisation, the GA4 account
and the GTM account are taken when the agent sees exactly one of each; with none or several the
setting stays unset and plan says which variable to set. A manifest value or a LAUNCH_* variable
always wins, and nothing is looked up for a setting that has one.
"""

from __future__ import annotations

import json
from typing import Any

from .api import CRM, GA4, GTM, ApiError, Client, Identity
from .spec import MACHINE_DEFAULTS, _setting

INFERRED = ("google.ops_project", "google.agent", "google.project_parent", "google.ga4.account", "google.gtm.account")


def from_key(identity: Identity) -> dict[str, str]:
    """The ops project and the agent, from the service-account key itself (no API call)."""
    if identity.kind != "service_account" or not identity.sa_json:
        return {}
    info = json.loads(identity.sa_json)
    out = {"google.agent": identity.email}
    if info.get("project_id"):
        out["google.ops_project"] = str(info["project_id"])
    return out


def _only(items: list[Any]) -> Any | None:
    return items[0] if len(items) == 1 else None


def from_apis(client: Client) -> dict[str, str | None]:
    """path -> the one visible value, or None when the agent sees none or several."""
    lookups = {
        "google.project_parent": lambda: [o["name"] for o in client.get(f"{CRM}/organizations:search").get("organizations", [])],
        "google.ga4.account": lambda: [a["account"] for a in client.list_all(f"{GA4}/accountSummaries", "accountSummaries")],
        "google.gtm.account": lambda: [a["path"] for a in client.get(f"{GTM}/accounts").get("account", [])],
    }
    out: dict[str, str | None] = {}
    for path, lookup in lookups.items():
        try:
            out[path] = _only(lookup())
        except ApiError:
            out[path] = None
    return out


def infer(data: dict, identity: Identity, client_for) -> tuple[dict[str, str], list[str]]:
    """(settings worked out, settings still unset) for the paths neither the manifest nor the machine sets.

    client_for(ops_project) returns an API client billed to the ops project."""
    unset = [p for p in INFERRED if _setting(data, p) is None]
    if not unset:
        return {}, []
    found = {p: v for p, v in from_key(identity).items() if p in unset}
    rest = [p for p in unset if p not in found]
    ops = _setting(data, "google.ops_project") or found.get("google.ops_project")
    if rest and ops:
        looked = from_apis(client_for(ops))
        found.update({p: v for p, v in looked.items() if p in rest and v})
    return found, [p for p in unset if p not in found]


def describe(found: dict[str, str], missing: list[str]) -> list[str]:
    lines = [f"  {p}: {v} (inferred; set {MACHINE_DEFAULTS[p]} to choose)" for p, v in found.items()]
    lines += [f"  {p}: not inferred (the agent sees none or several); set {MACHINE_DEFAULTS[p]}" for p in missing]
    return lines
