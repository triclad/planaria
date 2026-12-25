"""Runs the bundled Terraform module for one product, with state in the ops project's bucket."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

from .api import STORAGE, Client, Identity
from .spec import Spec

MODULE = Path(__file__).parent / "terraform" / "google"


class TerraformError(RuntimeError):
    pass


def state_bucket(ops_project: str) -> str:
    return f"{ops_project}-launch-tfstate"


def state_bucket_exists(client: Client, ops_project: str) -> bool:
    """Read-only: does the ops project's Terraform state bucket exist yet?"""
    return client.get_or_none(f"{STORAGE}/b/{state_bucket(ops_project)}") is not None


def ensure_state_bucket(client: Client, ops_project: str) -> bool:
    """Creates the versioned state bucket in the ops project if missing. Returns True if created."""
    name = state_bucket(ops_project)
    if state_bucket_exists(client, ops_project):
        return False
    client.post(f"{STORAGE}/b", {
        "name": name,
        "location": "US",
        "versioning": {"enabled": True},
        "iamConfiguration": {"uniformBucketLevelAccess": {"enabled": True}, "publicAccessPrevention": "enforced"},
    }, params={"project": ops_project})
    return True


@dataclass(frozen=True)
class Adopt:
    project: bool = False
    firebase: bool = False
    ios_app_id: str = ""
    android_app_id: str = ""


def project_display_name(name: str, slug: str) -> str:
    """product.name as a GCP project name: 4-30 of letters, digits, space, - ' " !; else the slug."""
    cleaned = " ".join(re.sub(r"[^A-Za-z0-9 '\"!-]", " ", name).split())[:30].strip()
    return cleaned if len(cleaned) >= 4 else slug[:30]


def tfvars(spec: Spec, adopt: Adopt) -> dict:
    g = spec.google
    return {
        "project_id": g.project,
        "display_name": project_display_name(spec.name, spec.slug),
        "ops_project": g.ops_project,
        "agent_email": g.agent or "",
        "create_project": g.create_project,
        "project_parent": g.project_parent or "",
        "billing_account": g.billing_account or "",
        "ios_bundle_id": spec.ios_bundle_id or "",
        "ios_app_store_id": spec.ios_app_store_id or "",
        "ios_team_id": spec.ios_team_id or "",
        "android_package": spec.android_package or "",
        "access": [{"member": m, "role": r} for m, r in g.access],
        "adopt": {
            "project": adopt.project,
            "firebase": adopt.firebase,
            "ios_app_id": adopt.ios_app_id,
            "android_app_id": adopt.android_app_id,
        },
    }


# A resource address may carry a for_each key with spaces: aws_x.y["a b"] (google.access keys are "role member").
_RESOURCE_LINE = re.compile(r'^\s+# ((?:[^\s"\[]+|\["[^"]*"\]|\[\d+\])+) (will be|must be|is tainted|has moved|will be read)')


def resource_change(line: str) -> str | None:
    """`  # addr will be created` from terraform plan output -> "addr will be created"; None otherwise."""
    m = _RESOURCE_LINE.match(line)
    if not m:
        return None
    return f"{m.group(1)} {m.group(2)} {line.split(m.group(2), 1)[1].strip()}".strip()


@dataclass
class TfPlan:
    changed: bool
    lines: list[str]
    summary: str
    planfile: Path


class Terraform:
    """The bundled module for one product.

    local_state=True plans against an empty local state in a copy of the module,
    for `launch plan` before the GCS state bucket exists: with no bucket there is
    no state either, so the plan is the same one apply will make, and planning
    creates nothing. Such a plan is for display only and is never applied.
    """

    def __init__(self, spec: Spec, identity: Identity, workdir: Path, binary: str | None = None,
                 local_state: bool = False):
        self.spec = spec
        # Absolute: terraform runs with -chdir=<module>, so relative -var-file/-out paths would miss.
        workdir = Path(workdir).resolve()
        self.workdir = workdir
        self.local_state = local_state
        self.binary = binary or shutil.which("terraform") or "terraform"
        self.env = dict(os.environ)
        self.env["TF_IN_AUTOMATION"] = "1"
        self.env["TF_DATA_DIR"] = str(workdir / ("tf-data-local" if local_state else "tf-data"))
        if identity.sa_json:
            self.env["GOOGLE_CREDENTIALS"] = identity.sa_json
        workdir.mkdir(parents=True, exist_ok=True)
        # Planaria: always work on a copy. MODULE sits inside the installed app, which must not change (terraform init
        # may add this system's hashes to the lock file).
        self.module = workdir / ("module-plan-only" if local_state else "module")
        if self.module.exists():
            shutil.rmtree(self.module)
        shutil.copytree(MODULE, self.module)
        if local_state:
            state = (workdir / "plan-only.tfstate").resolve()
            if state.exists():
                state.unlink()
            (self.module / "backend_override.tf").write_text(
                f'terraform {{\n  backend "local" {{\n    path = {json.dumps(state.as_posix())}\n  }}\n}}\n')

    def _run(self, *args: str, ok=(0,)) -> subprocess.CompletedProcess:
        try:
            proc = subprocess.run([self.binary, f"-chdir={self.module}", *args], env=self.env, capture_output=True, text=True)
        except FileNotFoundError:
            raise TerraformError(f"terraform not found ({self.binary}): run the plan again in "
                                 "Planaria, which fetches it") from None
        if proc.returncode not in ok:
            raise TerraformError(f"terraform {args[0]} failed ({proc.returncode}):\n{proc.stdout[-3000:]}\n{proc.stderr[-3000:]}")
        return proc

    def init(self) -> None:
        if self.local_state:
            self._run("init", "-input=false", "-reconfigure", "-no-color")
            return
        g = self.spec.google
        self._run("init", "-input=false", "-reconfigure", "-no-color",
                  f"-backend-config=bucket={state_bucket(g.ops_project)}",
                  f"-backend-config=prefix=products/{self.spec.slug}")

    def plan(self, adopt: Adopt) -> TfPlan:
        varfile = self.workdir / "launch.tfvars.json"
        varfile.write_text(json.dumps(tfvars(self.spec, adopt), indent=2))
        planfile = self.workdir / "launch.tfplan"
        proc = self._run("plan", "-input=false", "-no-color", "-detailed-exitcode",
                         f"-var-file={varfile}", f"-out={planfile}", ok=(0, 2))
        lines, summary = [], "No changes."
        for line in proc.stdout.splitlines():
            change = resource_change(line)
            if change:
                lines.append(change)
            elif line.startswith("Plan:") or line.startswith("No changes."):
                summary = line.strip()
        return TfPlan(changed=proc.returncode == 2, lines=lines, summary=summary, planfile=planfile)

    def apply(self, plan: TfPlan) -> None:
        if self.local_state:
            raise TerraformError("refusing to apply a plan-only (local state) plan")
        self._run("apply", "-input=false", "-no-color", str(plan.planfile))

    def outputs(self) -> dict:
        proc = self._run("output", "-json", "-no-color")
        return {k: v.get("value") for k, v in json.loads(proc.stdout or "{}").items()}
