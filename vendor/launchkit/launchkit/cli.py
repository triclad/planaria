"""launch: the part of Launchkit that Planaria carries (see ../README.md).

  launch ready   is it launched? five criteria (accessible, observable, maintainable, upgradable,
                 monetizable), each green or red with a fix; reads only
  launch plan    show what would change on Google (Terraform + launchkit), change nothing
  launch apply   make it so, then record the ids back into launch.yaml

Exit codes: 0 nothing to do or all green, 2 changes pending (plan) or something not green (ready),
1 error or conflict.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import sys
from pathlib import Path

from . import __version__
from .api import READONLY_SCOPES, ApiError, Client, load_credentials
from .discover import discover
from .plan import Change, Plan
from . import infer
from . import orgpolicy
from .resources import codegen, ga4, gsc, gtm, site
from .spec import Manifest, SpecError
from .tf import Terraform, TerraformError, ensure_state_bucket, state_bucket, state_bucket_exists


def _out(msg: str = "") -> None:
    print(msg, flush=True)


def _context(args):
    manifest = Manifest.load(args.file)
    manifest.spec()  # the manifest is valid before anything is looked up
    creds, identity = load_credentials()
    found, missing = infer.infer(manifest.data, identity, lambda ops: Client.from_credentials(creds, ops))
    manifest.inferred = found
    manifest.inference = infer.describe(found, missing)
    spec = manifest.spec()
    if not spec.google.ops_project:
        raise SpecError("google.ops_project is required for plan/apply: set LAUNCH_OPS_PROJECT on the machine")
    if not spec.google.project:
        raise SpecError("google.gcp_project is required for plan/apply")
    client = Client.from_credentials(creds, spec.google.ops_project)
    workdir = Path(args.workdir or (manifest.path.parent / ".launch")) / spec.slug
    return manifest, spec, identity, client, workdir


def _inferred(manifest) -> None:
    """The machine settings launchkit worked out (or could not), so a run shows what it used."""
    if manifest.inference:
        _out("machine settings:")
        for line in manifest.inference:
            _out(line)


def cmd_validate(args) -> int:
    spec = Manifest.load(args.file).spec()
    _out(f"✓ {args.file}: {spec.name} ({spec.slug})")
    _out(f"  project {spec.google.project or '-'} · GA4 {spec.google.ga4_property or spec.google.ga4_account or '-'}")
    _out(f"  key events: {', '.join(spec.key_events) or '-'}")
    return 0


def _plans(spec, identity, client, workdir, manifest, write: bool):
    """Builds the Terraform plan and the launchkit plan. Returns (tf, tfplan|None, infra Plan, launch Plan).

    write=False (launch plan) makes no changes anywhere: a missing state bucket is
    reported as a pending create and Terraform plans against an empty local state.
    """
    found = discover(client, spec)
    infra = Plan("Google Cloud and Firebase (Terraform)")
    for change in orgpolicy.access_conflicts(client, spec, found.project_reachable):
        infra.add(change)  # before anything that costs money: Terraform would fail on these
    tf = tfplan = None
    if not found.project_reachable and not spec.google.create_project:
        infra.add(Change("manual", f"project[{spec.google.project}]",
                         "create it in console.cloud.google.com and grant the launch agent Owner, "
                         "or set google.create_project: true with an org/folder grant"))
    else:
        local = False
        if write and not infra.has_conflicts:  # a conflict stops apply: change nothing, not even the bucket
            ensure_state_bucket(client, spec.google.ops_project)
        elif not state_bucket_exists(client, spec.google.ops_project):
            local = True
            infra.add(Change("create", f"gcs.bucket[{state_bucket(spec.google.ops_project)}]",
                             "Terraform state, versioned; apply creates it first"))
        tf = Terraform(spec, identity, workdir, local_state=local)
        tf.init()
        tfplan = tf.plan(found.adopt)
        for line in tfplan.lines:
            action = "update"
            if "will be created" in line:
                action = "create"
            elif "will be imported" in line:
                action = "adopt"
            elif "will be read" in line:
                action = "ok"  # a data source read, not a change; `<=` means adopt in launchkit
            # Split before the verb, not at the first space: an address can hold a for_each key with spaces.
            parts = re.split(r" (?=(?:will be|must be|is tainted|has moved) )", line, maxsplit=1)
            infra.add(Change(action, parts[0], parts[1] if len(parts) > 1 else ""))
    analytics = ga4.plan(client, spec, identity, firebase_exists=found.adopt.firebase, raw=manifest.data)
    tags = gtm.plan(client, spec, manifest.data, web_stream_pending=_web_stream_pending(analytics))
    wiring = site.plan(spec, manifest.data, manifest.path.parent)
    search = gsc.plan(client, spec, _site_dir(manifest, spec))
    generated = codegen.plan(spec, manifest.path.parent)
    return tf, tfplan, infra, [analytics, tags, wiring, search, generated]


def _site_dir(manifest, spec) -> Path:
    """Where the site's source is: the manifest's directory, or the Pages build root inside it."""
    git = spec.cloudflare.pages_git
    return manifest.path.parent / (git.root_dir if git else "")


def _web_stream_pending(analytics: Plan) -> bool:
    return any(c.resource.startswith("ga4.stream.web") and c.action == "create" for c in analytics.changes)


def _print(infra: Plan, sections: list[Plan], tfplan, verbose: bool) -> None:
    _out(infra.render(verbose))
    if tfplan:
        _out(f"     terraform: {tfplan.summary}")
    _out()
    for section in sections:
        _out(section.render(verbose))
        _out()
    manual = [c for c in (infra.changes + [c for sec in sections for c in sec.changes]) if c.action == "manual"]
    if manual:
        _out("Owner to do (no API, or no permission):")
        for c in manual:
            _out(f"  - {c.resource}: {c.detail}")
        _out()


def _approved(args) -> bool:
    if args.auto_approve:
        return True
    if not sys.stdin.isatty():
        _out("✗ refusing to apply without --auto-approve when not interactive")
        return False
    if input("Apply these changes? Only 'yes' is accepted: ").strip() != "yes":
        _out("Apply cancelled.")
        return False
    return True


def cmd_plan(args) -> int:
    manifest, spec, identity, client, workdir = _context(args)
    _out(f"launch plan · {spec.name} · as {identity.email}")
    _inferred(manifest)
    _out()
    _, tfplan, infra, sections = _plans(spec, identity, client, workdir, manifest, write=False)
    _print(infra, sections, tfplan, args.verbose)
    for section in sections:
        _out(f"{section.section}: {section.summary()}")
    if tfplan:
        _out(f"terraform: {tfplan.summary}")
    if infra.has_conflicts or any(sec.has_conflicts for sec in sections):
        return 1
    return 2 if (any(sec.pending for sec in sections) or infra.pending or (tfplan and tfplan.changed)) else 0


def _write_configs(manifest: Manifest, outputs: dict, out_dir: Path, spec=None) -> list[Path]:
    """The Firebase app config files: where the app reads them (surfaces.*.config_file), else out_dir."""
    written = []
    for key, name, attr in (("ios_config_b64", "GoogleService-Info.plist", "ios_config_file"),
                            ("android_config_b64", "google-services.json", "android_config_file")):
        if outputs.get(key):
            wanted = getattr(spec, attr, None) if spec else None
            path = manifest.path.parent / wanted if wanted else out_dir / name
            path.parent.mkdir(parents=True, exist_ok=True)
            content = base64.b64decode(outputs[key])
            if not path.exists() or path.read_bytes() != content:
                path.write_bytes(content)
            written.append(path)
    return written


def cmd_apply(args) -> int:
    manifest, spec, identity, client, workdir = _context(args)
    _out(f"launch apply · {spec.name} · as {identity.email}")
    _inferred(manifest)
    _out()
    tf, tfplan, infra, sections = _plans(spec, identity, client, workdir, manifest, write=True)
    analytics = sections[0]
    _print(infra, sections, tfplan, args.verbose)
    if infra.has_conflicts or any(sec.has_conflicts for sec in sections):
        _out("✗ conflicts: nothing applied")
        return 1
    if not _approved(args):
        return 1
    # Order: Terraform, GA4, GTM, the site's config, then Search Console.
    if tf and tfplan and tfplan.changed:
        _out("terraform apply …")
        tf.apply(tfplan)
    if tf:
        outputs = tf.outputs()
        for path, key in (("google.firebase.project", "firebase_project"),
                          ("google.firebase.ios_app", "ios_app_id"),
                          ("google.firebase.android_app", "android_app_id")):
            if outputs.get(key):
                manifest.record(path, outputs[key])
        out_dir = Path(args.config_out) if args.config_out else workdir / "config"
        for p in _write_configs(manifest, outputs, out_dir, spec):
            _out(f"  wrote {p}")
        # Firebase now exists: re-plan analytics so the link and app streams are seen.
        analytics = ga4.plan(client, spec, identity, firebase_exists=bool(outputs.get("firebase_project")), raw=manifest.data)

    for change in analytics.changes:
        for path, value in change.record.items():
            manifest.record(path, value)
        if change.apply and change.action in ("create", "update"):
            _out(f"  {change.line().strip()}")
            for path, value in (change.apply() or {}).items():
                manifest.record(path, value)
            manifest.save()  # record as we go: a failure later keeps what was made
    # App streams appear once the Firebase link exists; record them.
    final = ga4.plan(client, spec, identity, firebase_exists=True, raw=manifest.data)
    for change in final.changes:
        if change.action == "adopt":
            for path, value in change.record.items():
                manifest.record(path, value)
    manifest.save()
    # GTM last: its Google tag points at the GA4 web stream recorded above.
    tags = gtm.plan(client, spec, manifest.data)
    _apply_changes(tags, manifest)
    wiring = site.plan(spec, manifest.data, manifest.path.parent)  # the container id is recorded by now
    _apply_changes(wiring, manifest)
    _apply_changes(codegen.plan(spec, manifest.path.parent), manifest)
    search = gsc.plan(client, spec, _site_dir(manifest, spec))
    _apply_changes(search, manifest)
    _out(f"\n✓ applied; ids recorded in {manifest.path}")
    left = [c for c in final.changes + tags.changes + wiring.changes + search.changes if c.action == "manual"]
    if left:
        _out(f"  {len(left)} owner step(s) remain: run `launch plan` to list them")
    return 0


def cmd_ready(args) -> int:
    """Read-only launch checklist. Exit 0 when all five criteria are green, 2 when something is red or unchecked."""
    from . import readiness
    from .github import GitHub

    manifest = Manifest.load(args.file)
    spec = manifest.spec()
    client, who = None, "no Google credentials: GA4 and Search Console checks are skipped"
    if not args.no_google:
        try:
            creds, identity = load_credentials(READONLY_SCOPES)
            ops = spec.google.ops_project or infer.from_key(identity).get("google.ops_project")
            client, who = Client.from_credentials(creds, ops), f"as {identity.email} (read-only scopes)"
        except Exception as e:  # no key and no Application Default Credentials: run the rest
            who = f"no Google credentials ({type(e).__name__}): GA4 and Search Console checks are skipped"
    token = (os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN") or "").strip()
    gh = GitHub(token=token) if token else None
    try:
        evidence = readiness.read_evidence(args.evidence)
    except (OSError, ValueError) as e:
        raise SpecError(f"--evidence: {e}")
    result = readiness.run(spec, manifest.data, client=client, gh=gh, root=manifest.path.parent, evidence=evidence,
                           web=not args.no_web)
    if args.json:
        Path(args.json).write_text(json.dumps(result.to_json(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if args.markdown:
        _out(result.markdown())
    else:
        _out(f"launch ready · {spec.name} · {who}\n")
        for c, label in readiness.CRITERIA:
            state = result.state(c)
            _out(f"{readiness.STATE_SYMBOLS[state]} {label} ({c}): {state}")
            for item in (i for i in result.items if i.criterion == c):
                _out(item.line())
            _out()
        green = sum(result.state(c) == "green" for c, _ in readiness.CRITERIA)
        _out("launched: all five green" if result.launched else f"not launched yet: {green} of 5 green")
    return 0 if result.launched else 2


def _apply_changes(plan: Plan, manifest: Manifest) -> None:
    for change in plan.changes:
        for path, value in change.record.items():
            manifest.record(path, value)
        if change.apply and change.action in ("create", "update"):
            _out(f"  {change.line().strip()}")
            for path, value in (change.apply() or {}).items():
                manifest.record(path, value)
            manifest.save()


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="launch", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--version", action="version", version=f"launchkit {__version__} (in Planaria)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name, fn in (("plan", cmd_plan), ("apply", cmd_apply)):
        sp = sub.add_parser(name)
        sp.add_argument("-f", "--file", default="launch.yaml", help="the manifest (default: ./launch.yaml)")
        sp.add_argument("--workdir", help="Terraform working data (default: <manifest dir>/.launch)")
        sp.add_argument("-v", "--verbose", action="store_true", help="also list resources with no changes")
        sp.add_argument("--only", choices=("google",), default="google", help="the one provider this copy handles")
        if name == "apply":
            sp.add_argument("--config-out", help="where to write the Firebase config files")
        sp.set_defaults(fn=fn, auto_approve=False)
    sp = sub.add_parser("ready", help="is the product launched? five criteria, each green or red with a fix (read-only)")
    sp.add_argument("-f", "--file", default="launch.yaml", help="the manifest (default: ./launch.yaml)")
    sp.add_argument("--evidence", metavar="FILE", help="facts an agent read elsewhere: JSON {items: [{criterion, slot, status}]}")
    sp.add_argument("--json", metavar="FILE", help="also write the result as JSON")
    sp.add_argument("--markdown", action="store_true", help="print the result as a Markdown table")
    sp.add_argument("--no-google", action="store_true", help="skip GA4 and Search Console (no Google credentials)")
    sp.add_argument("--no-cloudflare", action="store_true", help="accepted for full Launchkit's sake; this copy never asks Cloudflare")
    sp.add_argument("--no-web", action="store_true", help="read nothing from the network")
    sp.set_defaults(fn=cmd_ready)
    args = ap.parse_args(argv)
    try:
        return args.fn(args)
    except (SpecError, ApiError, TerraformError) as e:
        print(f"✗ {e}", file=sys.stderr)
        return 1
    except Exception as e:  # Planaria: the two everyday failures end in a sentence, not in a traceback
        from google.auth.exceptions import GoogleAuthError, TransportError
        from requests import RequestException

        if isinstance(e, (TransportError, RequestException)):  # TransportError is a GoogleAuthError too, and signing in again would not help
            print("✗ No connection. Check the network and try again.", file=sys.stderr)
        elif isinstance(e, GoogleAuthError):
            print("✗ Google did not accept this profile's sign-in. Sign in again in Planaria, then repeat the plan.", file=sys.stderr)
        else:
            raise
        return 1


if __name__ == "__main__":
    sys.exit(main())
