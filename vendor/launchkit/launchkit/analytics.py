"""The product's analytics contract (launch.yaml `analytics`): one list of events for every surface.

    analytics:
      events:
        cta_click: {params: [target, location], on: [web]}       # names only: string parameters
        row_count: {params: {project_id: string, row: number}}   # on: web and app by default
      codegen:
        - {lang: typescript, file: app/src/analytics/events.ts}

From it launchkit derives the GTM forwarding of the web events, a GA4 custom dimension for every
parameter, and typed tracking code for the apps, so an event or a parameter cannot be misspelt in
one place and right in another.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

SURFACES = ("web", "app")
TYPES = ("string", "number", "boolean")
LANGS = ("typescript",)
_NAME = re.compile(r"^[a-z][a-z0-9_]{0,39}$")
# Events GA4 collects by itself or reserves; an app must not log them (Firebase rejects or drops them).
RESERVED_EVENTS = frozenset({
    "ad_activeview", "ad_click", "ad_exposure", "ad_impression", "ad_query", "ad_reward", "adunit_exposure",
    "app_background", "app_clear_data", "app_exception", "app_remove", "app_store_refund",
    "app_store_subscription_cancel", "app_store_subscription_convert", "app_store_subscription_renew",
    "app_update", "app_upgrade", "dynamic_link_app_open", "dynamic_link_app_update", "dynamic_link_first_open",
    "error", "first_open", "first_visit", "in_app_purchase", "notification_dismiss", "notification_foreground",
    "notification_open", "notification_receive", "os_update", "session_start", "session_start_with_rollout",
    "user_engagement",
})
MAX_PARAMS = 25            # GA4: parameters per event
MAX_EVENT_DIMENSIONS = 50  # GA4 standard property: event-scoped custom dimensions


@dataclass(frozen=True)
class Event:
    name: str
    params: tuple[tuple[str, str], ...]  # (parameter, type)
    on: tuple[str, ...]


@dataclass(frozen=True)
class Codegen:
    lang: str
    file: str  # relative to the manifest's directory


def parse(section: Any, problems: list[str]) -> tuple[tuple[Event, ...], tuple[Codegen, ...]]:
    if section is None:
        return (), ()
    if not isinstance(section, dict) or set(section) - {"events", "codegen"}:
        problems.append("analytics is a mapping with events and codegen")
        return (), ()
    events: list[Event] = []
    for name, body in (section.get("events") or {}).items():
        where = f"analytics.events.{name}"
        if not isinstance(name, str) or not _NAME.match(name):
            problems.append(f"{where}: an event name is snake_case, at most 40 characters, starting with a letter")
            continue
        if name in RESERVED_EVENTS:
            problems.append(f"{where}: GA4 reserves this event name (it collects it itself)")
            continue
        body = body or {}
        if not isinstance(body, dict) or set(body) - {"params", "on"}:
            problems.append(f"{where} is a mapping with params and on")
            continue
        params = body.get("params") or []
        if isinstance(params, list):
            params = {p: "string" for p in params} if all(isinstance(p, str) for p in params) else None
        if not isinstance(params, dict) or not all(isinstance(k, str) and _NAME.match(k) and v in TYPES
                                                   for k, v in params.items()):
            problems.append(f"{where}.params lists snake_case names, or maps each to one of {', '.join(TYPES)}")
            continue
        if len(params) > MAX_PARAMS:
            problems.append(f"{where}: at most {MAX_PARAMS} parameters per event")
            continue
        on = body.get("on") or list(SURFACES)
        if not isinstance(on, list) or not on or any(s not in SURFACES for s in on):
            problems.append(f"{where}.on lists surfaces: {', '.join(SURFACES)}")
            continue
        events.append(Event(name, tuple(params.items()), tuple(dict.fromkeys(on))))
    types: dict[str, str] = {}
    for e in events:
        for p, t in e.params:
            if types.setdefault(p, t) != t:
                problems.append(f"analytics: parameter {p} is {types[p]} in one event and {t} in another; "
                                "GA4 keeps one dimension per parameter")
    targets: list[Codegen] = []
    for i, item in enumerate(section.get("codegen") or []):
        ok = (isinstance(item, dict) and set(item) == {"lang", "file"} and item["lang"] in LANGS
              and isinstance(item["file"], str) and item["file"] and not item["file"].startswith("/")
              and ".." not in item["file"].split("/"))
        if not ok:
            problems.append(f"analytics.codegen[{i}] is {{lang: {'|'.join(LANGS)}, file: a path inside the repository}}")
            continue
        targets.append(Codegen(item["lang"], item["file"]))
    return tuple(events), tuple(targets)


def parameters(events: tuple[Event, ...]) -> list[str]:
    """Every parameter of every event, once, in the order they first appear."""
    return list(dict.fromkeys(p for e in events for p, _ in e.params))


def _camel(name: str) -> str:
    head, *rest = name.split("_")
    return head + "".join(w.capitalize() for w in rest)


def _pascal(name: str) -> str:
    return "".join(w.capitalize() for w in name.split("_"))


def typescript(events: tuple[Event, ...], product: str) -> str:
    """Typed wrappers over @react-native-firebase/analytics (modular API) for the events an app sends."""
    app = [e for e in events if "app" in e.on]
    lines = [
        f"// Generated by launchkit from {product}'s launch.yaml (analytics.events). Do not edit:",
        "// change launch.yaml and run `launch apply`, which rewrites this file.",
        "import { getAnalytics, logEvent } from '@react-native-firebase/analytics';",
        "",
        "export type Params = Record<string, string | number | boolean>;",
        "export type Logger = (name: string, params?: Params) => unknown;",
        "",
        "// React Native Firebase's modular API (the namespaced analytics() API is removed from v22).",
        "let logger: Logger = (name, params) => logEvent(getAnalytics(), name, params);",
        "",
        "/** Replace where events go (tests, or a debug overlay). */",
        "export function setAnalyticsLogger(next: Logger): void {",
        "  logger = next;",
        "}",
        "",
    ]
    for e in app:
        if e.params:
            lines.append(f"export type {_pascal(e.name)}Params = {{")
            lines += [f"  {p}: {t};" for p, t in e.params]
            lines += ["};", ""]
    lines.append("export const track = {")
    for e in app:
        if e.params:
            lines.append(f"  {_camel(e.name)}: (params: {_pascal(e.name)}Params) => logger('{e.name}', params),")
        else:
            lines.append(f"  {_camel(e.name)}: () => logger('{e.name}'),")
    lines += ["} as const;", "", f"export const EVENT_NAMES = [{', '.join(repr(e.name) for e in app)}] as const;", ""]
    return "\n".join(lines)


RENDERERS = {"typescript": typescript}
