"""The `tracking:` section of launch.yaml: what `launch report` and `launch track` measure.

    tracking:
      launched: 2026-11-07          # day 0: the verdict waits until the product is 28 days old
      activation: cta_click         # the GA4 event that means a visitor got value (default: conversions.activation.event)
      geo:                          # is the product cited when people ask AI assistants?
        every: week                 # week (default) or day
        budget_usd: 0.30            # hard cap per run: calls stop before the next one would pass it
        engines: [perplexity, chatgpt]
        prompts:
          - what is the best app for tracking rocket skate practice

Search Console and GA4 need nothing here: the domain and the GA4 property are already in the manifest.
"""

from __future__ import annotations

import datetime as dt
import re
from dataclasses import dataclass
from typing import Any

ENGINES = ("perplexity", "chatgpt")
EVERY = ("day", "week")
MAX_PROMPTS = 20
MAX_PROMPT_CHARS = 500  # DataForSEO's limit on user_prompt
_EVENT = re.compile(r"^[A-Za-z][A-Za-z0-9_]{0,39}$")


@dataclass(frozen=True)
class Geo:
    prompts: tuple[str, ...]
    engines: tuple[str, ...] = ENGINES
    every: str = "week"
    budget_usd: float = 0.30


@dataclass(frozen=True)
class Tracking:
    launched: dt.date
    activation: str | None = None
    geo: Geo | None = None


def _date(v: Any) -> dt.date | None:
    if isinstance(v, dt.datetime):
        return v.date()
    if isinstance(v, dt.date):
        return v
    try:
        return dt.date.fromisoformat(str(v))
    except ValueError:
        return None


def parse(section: Any, default_activation: str | None, problems: list[str]) -> Tracking | None:
    if section is None:
        return None
    if not isinstance(section, dict):
        problems.append("tracking is a mapping (launched, activation, geo)")
        return None
    unknown = sorted(set(section) - {"launched", "activation", "geo"})
    if unknown:
        problems.append(f"tracking: unknown keys {', '.join(unknown)} (allowed: launched, activation, geo)")
    launched = _date(section.get("launched"))
    if launched is None:
        problems.append("tracking.launched is the launch date, YYYY-MM-DD")
    activation = section.get("activation", default_activation)
    if activation is not None and not _EVENT.match(str(activation)):
        problems.append("tracking.activation must be a GA4 event name (snake_case, <= 40 chars)")
    geo = _geo(section.get("geo"), problems)
    if launched is None:
        return None
    return Tracking(launched=launched, activation=None if activation is None else str(activation), geo=geo)


def _geo(g: Any, problems: list[str]) -> Geo | None:
    if g is None:
        return None
    if not isinstance(g, dict):
        problems.append("tracking.geo is a mapping (prompts, engines, every, budget_usd)")
        return None
    unknown = sorted(set(g) - {"prompts", "engines", "every", "budget_usd"})
    if unknown:
        problems.append(f"tracking.geo: unknown keys {', '.join(unknown)}")
    prompts = g.get("prompts") or []
    if (not isinstance(prompts, list) or not prompts or len(prompts) > MAX_PROMPTS
            or not all(isinstance(p, str) and p.strip() and len(p) <= MAX_PROMPT_CHARS for p in prompts)):
        problems.append(f"tracking.geo.prompts: 1 to {MAX_PROMPTS} questions, each at most {MAX_PROMPT_CHARS} characters")
        prompts = []
    engines = g.get("engines", list(ENGINES))
    if not isinstance(engines, list) or not engines or any(e not in ENGINES for e in engines):
        problems.append(f"tracking.geo.engines: a list of {', '.join(ENGINES)}")
        engines = list(ENGINES)
    every = g.get("every", "week")
    if every not in EVERY:
        problems.append(f"tracking.geo.every is {' or '.join(EVERY)}")
    budget = g.get("budget_usd", 0.30)
    if isinstance(budget, bool) or not isinstance(budget, (int, float)) or not 0 < budget <= 5:
        problems.append("tracking.geo.budget_usd is a positive amount in USD, at most 5")
        budget = 0.30
    return Geo(prompts=tuple(p.strip() for p in prompts), engines=tuple(dict.fromkeys(engines)),
               every=str(every), budget_usd=float(budget))
