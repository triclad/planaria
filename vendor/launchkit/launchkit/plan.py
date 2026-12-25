"""A Terraform-style plan: a list of changes, each with an optional apply step."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable

# What a change does, and the symbol `launch plan` prints for it (Terraform's own where one exists).
SYMBOLS = {
    "create": "+",
    "update": "~",
    "adopt": "<=",  # exists already; only its id is recorded in launch.yaml
    "manual": "!",  # needs the owner (no API, or no permission); never applied by the tool
    "conflict": "x",  # the live state contradicts the manifest; stop and resolve by hand
    "ok": " ",
}

# An apply step returns the manifest paths to record, e.g. {"google.ga4.streams.web": "G-123"}.
ApplyFn = Callable[[], dict[str, str] | None]


@dataclass
class Change:
    action: str
    resource: str
    detail: str = ""
    apply: ApplyFn | None = None
    record: dict[str, str] = field(default_factory=dict)  # ids known at plan time (adopt)

    def __post_init__(self) -> None:
        if self.action not in SYMBOLS:
            raise ValueError(f"unknown action {self.action}")

    def line(self) -> str:
        detail = f"  ({self.detail})" if self.detail else ""
        return f"  {SYMBOLS[self.action]:>2} {self.resource}{detail}"


@dataclass
class Plan:
    section: str
    changes: list[Change] = field(default_factory=list)

    def add(self, change: Change) -> Change:
        self.changes.append(change)
        return change

    def count(self, action: str) -> int:
        return sum(1 for c in self.changes if c.action == action)

    @property
    def has_conflicts(self) -> bool:
        return self.count("conflict") > 0

    @property
    def pending(self) -> list[Change]:
        return [c for c in self.changes if c.action in ("create", "update", "adopt")]

    def render(self, verbose: bool = False) -> str:
        shown = [c for c in self.changes if verbose or c.action != "ok"]
        head = f"{self.section}:"
        if not shown:
            return f"{head}\n     no changes"
        return "\n".join([head, *(c.line() for c in shown)])

    def summary(self) -> str:
        return (
            f"{self.count('create')} to create, {self.count('update')} to update, "
            f"{self.count('adopt')} to adopt, {self.count('manual')} for the owner, "
            f"{self.count('conflict')} conflicts"
        )
