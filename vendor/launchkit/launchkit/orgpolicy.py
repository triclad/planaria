"""Read-only check of google.access against the organisation's domain restriction, so plan
stops before apply spends money on something Terraform will then fail on.

Seen live: the organisation policy iam.allowedPolicyMemberDomains rejected a personal Gmail
account in google.access with HTTP 400, after apply had already bought the domain. The
effective policy is read with Resource Manager v1 getEffectiveOrgPolicy (enabled wherever
launchkit runs; the Org Policy v2 API often is not).
"""

from __future__ import annotations

from .api import ApiError, Client
from .plan import Change
from .spec import Spec

CRM_V1 = "https://cloudresourcemanager.googleapis.com/v1"
CONSTRAINT = "constraints/iam.allowedPolicyMemberDomains"
# Consumer Google accounts belong to no Google Workspace or Cloud Identity customer, so any
# allowedPolicyMemberDomains restriction rejects them.
CONSUMER_DOMAINS = frozenset({"gmail.com", "googlemail.com"})


def _resource(spec: Spec, project_reachable: bool) -> str | None:
    """Where the policy applies: the product project, or its parent while it does not exist yet."""
    if project_reachable:
        return f"projects/{spec.google.project}"
    return spec.google.project_parent or None


def _restricted(policy: dict) -> bool:
    lst = policy.get("listPolicy") or {}
    if lst.get("allValues") == "ALLOW":
        return False
    return bool(lst.get("allowedValues")) or lst.get("allValues") == "DENY"


def access_conflicts(client: Client, spec: Spec, project_reachable: bool) -> list[Change]:
    """A conflict for each google.access member the domain restriction certainly rejects.
    Members of other domains may belong to an allowed customer; they are not judged. A policy
    the agent cannot read is no reason to stop: nothing is reported."""
    members = [(m, r) for m, r in spec.google.access
               if m.split(":", 1)[0] in ("user", "group") and m.rsplit("@", 1)[-1].lower() in CONSUMER_DOMAINS]
    resource = _resource(spec, project_reachable)
    if not members or not resource:
        return []
    try:
        policy = client.post(f"{CRM_V1}/{resource}:getEffectiveOrgPolicy", {"constraint": CONSTRAINT})
    except ApiError as e:
        if e.status in (403, 404):
            return []
        raise
    if not _restricted(policy):
        return []
    return [Change("conflict", f"google.access[{m.split(':', 1)[1]}]",
                   f"{CONSTRAINT.split('/')[1]} on {resource} only allows members of the organisation; "
                   "use an account in the organisation, or add a project-level policy exception "
                   "(needs roles/orgpolicy.policyAdmin)")
            for m, _ in members]
