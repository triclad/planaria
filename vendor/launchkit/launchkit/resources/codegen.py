"""Generated code: the typed tracking code each app compiles against (launch.yaml analytics.codegen).

Plan compares what launch.yaml would generate with the file in the repository; apply writes it.
Committing it stays the repository's job, as with every file launchkit writes.
"""

from __future__ import annotations

import difflib
from pathlib import Path

from .. import analytics
from ..plan import Change, Plan

SECTION = "Generated code (launchkit)"


def plan(spec, base: Path) -> Plan:
    p = Plan(SECTION)
    for target in spec.analytics_codegen:
        path = base / target.file
        want = analytics.RENDERERS[target.lang](spec.analytics_events, spec.name)
        have = path.read_text(encoding="utf-8") if path.exists() else None
        resource = f"codegen[{target.file}]"
        app_events = sum(1 for e in spec.analytics_events if "app" in e.on)
        if have == want:
            p.add(Change("ok", resource, f"{app_events} events"))
            continue
        if have is None:
            detail = f"{target.lang}, {app_events} events"
        else:
            diff = list(difflib.unified_diff(have.splitlines(), want.splitlines(), lineterm="", n=0))
            changed = sum(1 for line in diff if line[:1] in "+-" and not line.startswith(("+++", "---")))
            detail = f"{changed} lines change"

        def write(path: Path = path, want: str = want) -> None:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(want, encoding="utf-8")

        p.add(Change("create" if have is None else "update", resource, detail, apply=write))
    return p
