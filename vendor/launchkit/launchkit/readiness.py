"""`launch ready`: is the product launched? Five criteria, each green, red or not yet known.

A product counts as launched only when all five hold:

  accessible    the public can reach it: the site answers over valid HTTPS, search engines may index it,
                Search Console has its sitemaps, a released app is in its store
  observable    we see what happens: the analytics tag is live and events arrive, errors are captured,
                an uptime check watches the site
  maintainable  someone can look after it: the code is in a repository, CI passes, an alert reaches a person
  upgradable    a new version ships safely: pushes deploy, previews exist, an earlier deployment can be restored
  monetizable   it earns: a revenue model is declared, it is wired up, and real money has come in once

Every check is read-only. Each one fills a *slot* of its criterion; a criterion is green when every slot is
filled and none failed, red when any check failed, and unknown when a slot could not be checked. Red checks
carry a fix.

Checks come from three places: launchkit's own live checks (`launch verify`), GitHub (the product's
repository, CI and hosting check runs) and the product's own source (its affiliate links). Facts that live
behind another service's sign-in (Sentry, RevenueCat, Stripe, an affiliate dashboard) come in as *evidence*:
a JSON file an agent writes from its connectors (`--evidence`). Evidence only fills slots launchkit could not
check itself; it never overrides a direct result.
"""

from __future__ import annotations

import json
import re
import socket
import ssl
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Iterable

import certifi

from . import verify
from .api import DATA, ApiError
from .spec import Spec

CRITERIA: tuple[tuple[str, str], ...] = (
    ("accessible", "可被公眾訪問"),
    ("observable", "可觀測"),
    ("maintainable", "可維護"),
    ("upgradable", "可升級"),
    ("monetizable", "可變現"),
)
LABEL = dict(CRITERIA)
STATUSES = ("ok", "warn", "fail", "unknown")
SYMBOLS = {"ok": "✓", "warn": "!", "fail": "✗", "unknown": "?"}
STATE_SYMBOLS = {"green": "🟢", "red": "🔴", "unknown": "⚪"}
MODELS = ("subscription", "one_time", "ads", "affiliate", "none")

# Hosting services that report a deployment as a GitHub check run on the commit they built.
HOSTING_APPS = {"cloudflare-workers-and-pages": "Cloudflare Pages", "vercel": "Vercel",
                "netlify": "Netlify", "firebase": "Firebase Hosting"}
# Affiliate links launchkit can read in a site's source: merchant -> (URL pattern, the query key of the tag).
AFFILIATE = {"amazon": (re.compile(r"https?://(?:www\.)?amazon\.[a-z.]{2,6}/[^\s\"'<>)\]]*"), "tag")}
SOURCE_SUFFIXES = {".yml", ".yaml", ".md", ".html", ".json", ".js", ".liquid"}
SKIP_DIRS = {".git", "_site", "node_modules", "vendor", ".launch", ".jekyll-cache"}

Fetch = Callable[[str], "str | None"]
CertDays = Callable[[str], "int | None"]


@dataclass(frozen=True)
class Item:
    """One check of one criterion."""

    criterion: str
    slot: str  # what it proves, e.g. "site.tls"; a criterion needs each of its required slots
    status: str  # ok | warn | fail | unknown
    name: str  # what was checked, e.g. "site.tls[example.com]"
    detail: str = ""
    fix: str = ""  # what to do when it is red (or unknown)
    source: str = "launchkit"  # launchkit | github | site-source | evidence:<who>

    def line(self) -> str:
        text = f"  {SYMBOLS[self.status]} {self.name}" + (f"  ({self.detail})" if self.detail else "")
        if self.fix and self.status in ("fail", "unknown"):
            text += f"\n      → {self.fix}"
        return text


@dataclass
class Readiness:
    product: str
    domain: str | None
    checked_at: str
    items: list[Item] = field(default_factory=list)
    required: dict[str, tuple[str, ...]] = field(default_factory=dict)

    def state(self, criterion: str) -> str:
        items = [i for i in self.items if i.criterion == criterion]
        if any(i.status == "fail" for i in items):
            return "red"
        filled = {i.slot for i in items if i.status in ("ok", "warn")}
        if set(self.required.get(criterion, ())) - filled:
            return "unknown"
        return "green"

    def missing(self, criterion: str) -> list[str]:
        filled = {i.slot for i in self.items if i.criterion == criterion and i.status in ("ok", "warn", "fail")}
        return [s for s in self.required.get(criterion, ()) if s not in filled]

    @property
    def launched(self) -> bool:
        return all(self.state(c) == "green" for c, _ in CRITERIA)

    def to_json(self) -> dict[str, Any]:
        return {
            "kind": "launch-readiness", "version": 1, "product": self.product, "domain": self.domain,
            "checked_at": self.checked_at, "launched": self.launched,
            "criteria": {c: {"label": LABEL[c], "state": self.state(c), "missing": self.missing(c)} for c, _ in CRITERIA},
            "items": [asdict(i) for i in self.items],
        }

    def markdown(self) -> str:
        green = sum(self.state(c) == "green" for c, _ in CRITERIA)
        head = "launched" if self.launched else f"not launched yet: {green} of 5 green"
        out = [f"## Launch readiness · {self.product}" + (f" · {self.domain}" if self.domain else ""),
               "", f"{self.checked_at} · {head}", "", "| Criterion | State | What is missing or red |", "| --- | --- | --- |"]
        for c, label in CRITERIA:
            state = self.state(c)
            problems = [i.name for i in self.items if i.criterion == c and i.status == "fail"]
            problems += [f"{s} not checked" for s in self.missing(c)]
            out.append(f"| {label} ({c}) | {STATE_SYMBOLS[state]} {state} | {'; '.join(problems) or '—'} |")
        fixes = [i for i in self.items if i.status in ("fail", "unknown") and i.fix]
        if fixes:
            out += ["", "### How to fix", ""]
            for c, label in CRITERIA:
                for i in (i for i in fixes if i.criterion == c):
                    out.append(f"- **{label} · {i.name}**: {i.fix}" + (f" ({i.detail})" if i.detail else ""))
        out += ["", "<details><summary>Every check</summary>", ""]
        for c, label in CRITERIA:
            out.append(f"**{label} ({c})**")
            out += [f"- {SYMBOLS[i.status]} `{i.name}` {i.detail}" + (f" · source: {i.source}" if i.source != "launchkit" else "")
                    for i in self.items if i.criterion == c] or ["- (none)"]
            out.append("")
        out.append("</details>")
        return "\n".join(out) + "\n"


# --- what each criterion needs ------------------------------------------------------------------------

def required_slots(spec: Spec, raw: dict[str, Any]) -> dict[str, tuple[str, ...]]:
    accessible = ["site.home", "site.tls", "site.indexable"]
    if spec.google.search_console:
        accessible.append("search.sitemaps")
    accessible += [f"store.{s}" for s in released_apps(raw)]
    observable = ["analytics.tag", "analytics.events", "errors.capture", "uptime.monitor"]
    maintainable = ["repo.ci", "alerts.route"]
    upgradable = ["deploy.pipeline", "deploy.preview", "deploy.rollback"]
    monetizable = ["monetization.model", "monetization.wired", "monetization.first_revenue"]
    if (_get(raw, "monetization.model") or infer_model(raw)) == "none":
        monetizable = ["monetization.model"]  # a free product is launched without revenue
    return {"accessible": tuple(accessible), "observable": tuple(observable), "maintainable": tuple(maintainable),
            "upgradable": tuple(upgradable), "monetizable": tuple(monetizable)}


def released_apps(raw: dict[str, Any]) -> list[str]:
    """App surfaces that should be in a store now: `released: true`, or an App Store id for iOS."""
    out = []
    if _get(raw, "surfaces.ios.released") or (_get(raw, "surfaces.ios.asc_app_id") and _get(raw, "surfaces.ios.released") is not False):
        out.append("ios")
    if _get(raw, "surfaces.android.released"):
        out.append("android")
    return out


# --- launchkit's own live checks, sorted into criteria -------------------------------------------------

VERIFY_SLOTS: tuple[tuple[str, str, str | None], ...] = (
    # verify check name prefix, criterion, slot it fills (None: supporting check, fills nothing)
    ("site[", "accessible", "site.home"),
    ("sitemap[", "accessible", None),
    ("gsc.property[", "accessible", None),
    ("gsc.sitemaps[", "accessible", "search.sitemaps"),
    ("gsc.ga4_link[", "observable", None),
    ("gtm.on_page[", "observable", None),
    ("gtm.published[", "observable", "analytics.tag"),
    ("ga4.tag[", "observable", "analytics.tag"),
    ("ga4.enhanced_measurement[", "observable", None),
    ("ga4.page_parameters", "observable", None),
    ("ga4.realtime[", "observable", None),
    ("email.routing[", "maintainable", None),
)


VERIFY_FIXES = {
    "site[": "check the host: the custom domain is attached and the latest deployment succeeded",
    "sitemap[": "build the sitemap (jekyll-sitemap) and redeploy",
}


def from_verify(checks: Iterable[verify.Check]) -> list[Item]:
    out = []
    for c in checks:
        criterion, slot = "observable", None
        for prefix, crit, s in VERIFY_SLOTS:
            if c.name.startswith(prefix):
                criterion, slot = crit, s
                break
        # verify writes its remedy into the detail ("...: run launch apply"); a fail repeats it as the fix
        fix = c.detail.split(": ", 1)[1] if c.status == "fail" and ": " in c.detail else ""
        if c.status == "fail" and not fix:
            fix = next((f for p, f in VERIFY_FIXES.items() if c.name.startswith(p)), "")
        out.append(Item(criterion, slot or f"verify.{c.name}", c.status, c.name, c.detail, fix))
    return out


# --- accessible ----------------------------------------------------------------------------------------

def _trust() -> ssl.SSLContext:
    """The computer's own certificate authorities plus certifi's: a packed Python looks for the first in the folders of the
    computer that built it, finds none on most others, and would call every site's certificate invalid."""
    ctx = ssl.create_default_context()
    ctx.load_verify_locations(certifi.where())
    return ctx


def cert_days(host: str) -> int | None:
    """Days until the TLS certificate the host serves expires, or None when no valid certificate is served."""
    ctx = _trust()
    try:
        with socket.create_connection((host, 443), timeout=15) as sock, ctx.wrap_socket(sock, server_hostname=host) as tls:
            not_after = tls.getpeercert()["notAfter"]
    except (OSError, ssl.SSLError, KeyError):
        return None
    expires = datetime.fromtimestamp(ssl.cert_time_to_seconds(not_after), tz=timezone.utc)
    return (expires - datetime.now(timezone.utc)).days


_NOINDEX_META = re.compile(r"<meta[^>]+name=[\"']robots[\"'][^>]*content=[\"'][^\"']*noindex", re.I)


def blocks_everyone(robots: str) -> bool:
    """True when robots.txt disallows the whole site for every crawler (User-agent: * / Disallow: /)."""
    agents: list[str] = []
    in_rules = False
    for raw_line in robots.splitlines():
        line = raw_line.split("#", 1)[0].strip()
        if not line or ":" not in line:
            continue
        key, value = (p.strip() for p in line.split(":", 1))
        key = key.lower()
        if key == "user-agent":
            if in_rules:
                agents, in_rules = [], False
            agents.append(value)
        elif key in ("disallow", "allow"):
            in_rules = True
            if key == "disallow" and value == "/" and "*" in agents:
                return True
    return False


def accessible(spec: Spec, raw: dict[str, Any], home: str | None, fetch: Fetch, days: CertDays) -> list[Item]:
    out: list[Item] = []
    domain = spec.domain
    if not domain:
        return out
    left = days(domain)
    if left is None:
        out.append(Item("accessible", "site.tls", "fail", f"site.tls[{domain}]", "no valid HTTPS certificate",
                        "attach the domain to the hosting project (Cloudflare Pages → Custom domains) and wait for the certificate"))
    else:
        out.append(Item("accessible", "site.tls", "ok" if left >= 14 else "warn", f"site.tls[{domain}]",
                        f"certificate valid for {left} more days" + ("" if left >= 14 else ": it should renew by itself; check the host")))
    reasons = []
    if spec.cloudflare.pages_noindex:
        reasons.append("cloudflare.pages.noindex is true (every page sends X-Robots-Tag: noindex)")
    if home is not None and _NOINDEX_META.search(home):
        reasons.append("the home page has <meta name=robots content=noindex>")
    robots = fetch(f"https://{domain}/robots.txt")
    if robots and blocks_everyone(robots):
        reasons.append("robots.txt disallows / for every crawler")
    if home is None and not reasons:
        out.append(Item("accessible", "site.indexable", "unknown", f"site.indexable[{domain}]",
                        "the home page did not answer, so its robots tags could not be read"))
    else:
        out.append(Item("accessible", "site.indexable", "fail" if reasons else "ok", f"site.indexable[{domain}]",
                        "; ".join(reasons) if reasons else "no noindex on the home page, robots.txt lets crawlers in",
                        "set cloudflare.pages.noindex: false, remove the noindex tag and the Disallow: / rule, redeploy" if reasons else ""))
    out += stores(spec, raw, fetch)
    return out


def stores(spec: Spec, raw: dict[str, Any], fetch: Fetch) -> list[Item]:
    out = []
    apps = released_apps(raw)
    if "ios" in apps:
        app_id = _get(raw, "surfaces.ios.asc_app_id")
        bundle = spec.ios_bundle_id
        url = (f"https://itunes.apple.com/lookup?id={app_id}" if app_id else f"https://itunes.apple.com/lookup?bundleId={bundle}")
        body = fetch(url)
        try:
            found = bool(body) and json.loads(body).get("resultCount", 0) > 0
        except ValueError:
            found = False
        out.append(Item("accessible", "store.ios", "ok" if found else "fail", f"store.ios[{app_id or bundle}]",
                        "on the App Store" if found else "the App Store has no public listing",
                        "" if found else "release the build in App Store Connect (Distribution → submit for review, then release)"))
    if "android" in apps:
        package = spec.android_package
        page = fetch(f"https://play.google.com/store/apps/details?id={package}&hl=en")
        out.append(Item("accessible", "store.android", "ok" if page else "fail", f"store.android[{package}]",
                        "on Google Play" if page else "Google Play has no public listing",
                        "" if page else "roll the release out to production in Play Console (Release → Production)"))
    return out


# --- observable ----------------------------------------------------------------------------------------

ERROR_SDKS = {"sentry": ("sentry-cdn.com", "browser.sentry", "@sentry/", "Sentry.init"),
              "bugsnag": ("bugsnag",), "rollbar": ("rollbar",), "cloudflare-browser-insights": ("cloudflareinsights",)}


def observable(spec: Spec, raw: dict[str, Any], home: str | None, client: Any) -> list[Item]:
    out: list[Item] = []
    prop = _get(raw, "google.ga4.property")
    if client and prop:
        try:
            body = {"dateRanges": [{"startDate": "7daysAgo", "endDate": "today"}],
                    "dimensions": [{"name": "eventName"}], "metrics": [{"name": "eventCount"}], "limit": 50}
            rows = client.post(f"{DATA}/{prop}:runReport", body).get("rows", [])
            counts = {r["dimensionValues"][0]["value"]: int(r["metricValues"][0]["value"]) for r in rows}
            total = sum(counts.values())
            top = ", ".join(f"{e} {n}" for e, n in sorted(counts.items(), key=lambda kv: -kv[1])[:4])
            out.append(Item("observable", "analytics.events", "ok" if total else "fail", f"ga4.events_7d[{prop}]",
                            f"{total} events in 7 days ({top})" if total else "no events in 7 days",
                            "" if total else "open the site, accept analytics, and check GTM preview; then run launch verify"))
        except ApiError as e:
            out.append(Item("observable", "analytics.events", "unknown", f"ga4.events_7d[{prop}]",
                            f"cannot read the GA4 Data API ({e.status})",
                            "give the read-only service account Viewer on the GA4 property and the analytics.readonly scope"))
    elif prop:
        out.append(Item("observable", "analytics.events", "unknown", f"ga4.events_7d[{prop}]", "no Google credentials",
                        "run with LAUNCH_GCP_SA_JSON set to a read-only key (Viewer on the property)"))
    errors = _get(raw, "ops.errors") or {}
    if home is not None:
        seen = [name for name, marks in ERROR_SDKS.items() if any(m in home for m in marks)]
        if seen:
            out.append(Item("observable", "errors.capture", "ok", "errors.sdk_on_page", f"{', '.join(seen)} script on the home page"))
        elif errors:
            out.append(Item("observable", "errors.capture", "fail", "errors.sdk_on_page",
                            f"ops.errors names {errors.get('provider', '?')}, but its script is not on the home page",
                            "add the error SDK's loader script to the site's head and redeploy"))
    if not errors and not (home and any(m in home for marks in ERROR_SDKS.values() for m in marks)):
        out.append(Item("observable", "errors.capture", "fail", "ops.errors", "no error monitoring is declared",
                        "create a Sentry project for the product, add its loader script to the site, and record it under "
                        "ops.errors in launch.yaml (provider, org, project)"))
    uptime = _get(raw, "ops.uptime")
    if not uptime:
        out.append(Item("observable", "uptime.monitor", "fail", "ops.uptime", "no uptime check is declared",
                        f"add an uptime monitor for https://{spec.domain}/ (Sentry Uptime, free tier: one per project) "
                        "and record it under ops.uptime in launch.yaml"))
    return out


# --- maintainable and upgradable: GitHub ---------------------------------------------------------------

def repo_of(raw: dict[str, Any]) -> str | None:
    repo = _get(raw, "surfaces.web.repo") or _get(raw, "cloudflare.pages.git.repo")
    return str(repo) if repo else None


def github(spec: Spec, raw: dict[str, Any], gh: Any) -> list[Item]:
    repo = repo_of(raw)
    if not repo:
        return [Item("maintainable", "repo.ci", "fail", "repo", "no repository is named",
                     "set surfaces.web.repo (owner/name) in launch.yaml")]
    if gh is None:
        return [Item("maintainable", "repo.ci", "unknown", f"repo[{repo}]", "no GitHub token",
                     "run with GH_TOKEN set (read access to the repository is enough)")]
    try:
        meta = gh.get(f"/repos/{repo}")
    except ApiError as e:
        return [Item("maintainable", "repo.ci", "unknown", f"repo[{repo}]", f"cannot read the repository ({e.status})",
                     "give the token read access to the repository")]
    out: list[Item] = []
    branch = meta.get("default_branch", "main")
    if meta.get("archived"):
        out.append(Item("maintainable", "repo.ci", "fail", f"repo[{repo}]", "the repository is archived", "unarchive it"))
    head = gh.get(f"/repos/{repo}/branches/{branch}")
    protected = bool(head.get("protected"))
    out.append(Item("maintainable", "repo.protection", "ok" if protected else "warn", f"repo.protection[{repo}@{branch}]",
                    "protected" if protected else
                    "not protected: pushes go straight to production (private repositories need GitHub Team for protection)"))
    runs = (gh.get(f"/repos/{repo}/actions/runs?branch={branch}&per_page=20") or {}).get("workflow_runs", [])
    done = [r for r in runs if r.get("status") == "completed"]
    if not runs:
        out.append(Item("maintainable", "repo.ci", "fail", f"ci[{repo}]", "no GitHub Actions workflow runs on " + branch,
                        "add a CI workflow that builds and tests the site on every push and pull request "
                        "(launchkit's site starter has one: .github/workflows/site.yml)"))
    elif done:
        last = done[0]
        good = last.get("conclusion") == "success"
        out.append(Item("maintainable", "repo.ci", "ok" if good else "fail", f"ci[{repo}]",
                        f"{last.get('name')} {last.get('conclusion')} on {last.get('head_sha', '')[:7]}",
                        "" if good else f"fix the failing run: {last.get('html_url', '')}"))
    out += deploys(spec, raw, gh, repo, branch, head.get("commit", {}).get("sha"))
    return out


def _hosting_runs(gh: Any, repo: str, sha: str) -> list[dict]:
    runs = (gh.get(f"/repos/{repo}/commits/{sha}/check-runs?per_page=100") or {}).get("check_runs", [])
    return [r for r in runs if (r.get("app") or {}).get("slug") in HOSTING_APPS]


def deploys(spec: Spec, raw: dict[str, Any], gh: Any, repo: str, branch: str, head: str | None) -> list[Item]:
    out: list[Item] = []
    hosting = _hosting_runs(gh, repo, head) if head else []
    ok = [r for r in hosting if r.get("conclusion") == "success"]
    if not hosting:
        out.append(Item("upgradable", "deploy.pipeline", "fail", f"deploy[{repo}@{branch}]",
                        f"no hosting service built the latest commit {head[:7] if head else ''}",
                        "connect the repository to the host (cloudflare.pages.git in launch.yaml, then launch apply) "
                        "so every push to main deploys"))
    elif not ok:
        out.append(Item("upgradable", "deploy.pipeline", "fail", f"deploy[{repo}@{branch}]",
                        f"the latest build failed ({', '.join(r.get('name', '') for r in hosting)})",
                        "open the failed build log on the host and fix the build"))
    else:
        names = sorted({r.get("name", "") for r in ok})
        many = len(names) > 1
        out.append(Item("upgradable", "deploy.pipeline", "warn" if many else "ok", f"deploy[{repo}@{branch}]",
                        f"{head[:7]} deployed by {', '.join(names)}" +
                        (": more than one hosting project builds this repository; delete the one the domain does not use" if many else "")))
    pages = spec.cloudflare.pages_git
    if pages or ok:
        out.append(Item("upgradable", "deploy.preview", "ok", "deploy.preview",
                        "the host builds a preview for every branch and pull request" if pages else "the host builds pushes"))
    else:
        out.append(Item("upgradable", "deploy.preview", "fail", "deploy.preview", "no preview builds",
                        "use Git builds on the host (cloudflare.pages.git) so each pull request gets a preview URL"))
    # Rollback: the host keeps every deployment; there must be an earlier good one to go back to.
    commits = gh.get(f"/repos/{repo}/commits?sha={branch}&per_page=6") or []
    earlier = next((c["sha"] for c in commits[1:] if any(r.get("conclusion") == "success" for r in _hosting_runs(gh, repo, c["sha"]))), None)
    if earlier:
        out.append(Item("upgradable", "deploy.rollback", "ok", f"deploy.rollback[{repo}]",
                        f"an earlier good deployment exists ({earlier[:7]}); Cloudflare Pages → Deployments → Rollback restores it in seconds"))
    else:
        out.append(Item("upgradable", "deploy.rollback", "fail" if len(commits) > 1 else "unknown", f"deploy.rollback[{repo}]",
                        "no earlier successful deployment in the last commits",
                        "deploy through the host's Git builds so each release is kept and can be restored"))
    return out


# --- monetizable ---------------------------------------------------------------------------------------

def infer_model(raw: dict[str, Any]) -> str | None:
    events = set((_get(raw, "analytics.events") or {}).keys()) | set((_get(raw, "google.gtm.events") or {}).keys())
    if _get(raw, "monetization.products"):
        return "subscription"
    if _get(raw, "ads.live") or _get(raw, "ads.adsense"):
        return "ads"
    if "affiliate_click" in events:
        return "affiliate"
    return None


def affiliate_links(root: Path) -> dict[str, tuple[int, int]]:
    """merchant -> (links found in the site's source, links that carry the merchant's tag)."""
    out: dict[str, list[int]] = {}
    for path in _source_files(root):
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        for merchant, (pattern, key) in AFFILIATE.items():
            for url in pattern.findall(text):
                counts = out.setdefault(merchant, [0, 0])
                counts[0] += 1
                if re.search(rf"[?&]{key}=[^&\s]+", url):
                    counts[1] += 1
    return {m: (n, t) for m, (n, t) in out.items()}


def _source_files(root: Path) -> Iterable[Path]:
    stack = [root]
    while stack:
        d = stack.pop()
        try:
            entries = sorted(d.iterdir())
        except OSError:
            continue
        for p in entries:
            if p.is_dir():
                if p.name not in SKIP_DIRS and not p.name.startswith("."):
                    stack.append(p)
            elif p.suffix in SOURCE_SUFFIXES and p.name != "launch.yaml":
                yield p


def monetizable(spec: Spec, raw: dict[str, Any], root: Path | None, client: Any) -> list[Item]:
    out: list[Item] = []
    declared = _get(raw, "monetization.model")
    model = declared or infer_model(raw)
    if declared and declared not in MODELS:
        return [Item("monetizable", "monetization.model", "fail", "monetization.model", f"unknown model {declared!r}",
                     f"set monetization.model to one of {', '.join(MODELS)}")]
    if not model:
        return [Item("monetizable", "monetization.model", "fail", "monetization.model", "no revenue model",
                     "decide how the product earns and set monetization.model in launch.yaml "
                     f"({', '.join(MODELS)}; none for a free product)")]
    out.append(Item("monetizable", "monetization.model", "ok" if declared else "warn", f"monetization.model[{model}]",
                    "declared" if declared else "inferred from the event contract: declare it as monetization.model"))
    if model == "none":
        return out
    if model == "affiliate":
        links = affiliate_links(root) if root else {}
        tags = _get(raw, "monetization.affiliate") or {}
        for merchant, (found, tagged) in sorted(links.items()):
            configured = tags.get(f"{merchant}_tag") or tags.get(merchant)
            if tagged == found or (configured and _tag_in_source(root, str(configured))):
                out.append(Item("monetizable", "monetization.wired", "ok", f"affiliate.{merchant}",
                                f"{found} links, the {merchant} tag is on them"))
            else:
                out.append(Item("monetizable", "monetization.wired", "fail", f"affiliate.{merchant}",
                                f"{found - tagged} of {found} {merchant} links carry no affiliate tag: clicks earn nothing",
                                f"add your {merchant} affiliate tag to every link (or have the site add it when it renders them; "
                                f"join the programme first if you have no tag), and record it as monetization.affiliate.{merchant}_tag"))
        if not links:
            out.append(Item("monetizable", "monetization.wired", "fail", "affiliate.links", "no affiliate links found in the site's source",
                            "add tagged affiliate links where the guides recommend products"))
    elif model == "ads":
        pub = _get(raw, "ads.adsense.publisher") or _get(raw, "monetization.ads.publisher")
        if not pub:
            out.append(Item("monetizable", "monetization.wired", "fail", "ads.publisher", "no ad publisher id",
                            "set ads.adsense.publisher (pub-…) and serve ads.txt at the site root"))
    if model in ("subscription", "one_time"):
        pass  # wired + first revenue come from RevenueCat or Stripe as evidence (the agent reads them through connectors)
    # First real revenue: a purchase with value in GA4 for apps and checkouts; everything else is evidence.
    prop = _get(raw, "google.ga4.property")
    if client and prop and model in ("subscription", "one_time"):
        try:
            body = {"dateRanges": [{"startDate": "90daysAgo", "endDate": "today"}], "metrics": [{"name": "purchaseRevenue"}]}
            rows = client.post(f"{DATA}/{prop}:runReport", body).get("rows", [])
            revenue = sum(float(r["metricValues"][0]["value"]) for r in rows)
            if revenue > 0:
                out.append(Item("monetizable", "monetization.first_revenue", "ok", f"ga4.purchase_revenue[{prop}]",
                                f"{revenue:.2f} {spec.currency} of purchases in 90 days"))
        except ApiError:
            pass
    return out


def _tag_in_source(root: Path | None, tag: str) -> bool:
    if not root or not tag:
        return False
    return any(tag in p.read_text(encoding="utf-8", errors="ignore") for p in _source_files(root))


# --- evidence from connectors --------------------------------------------------------------------------

EVIDENCE_FIX = {
    "errors.capture": "create a Sentry project for the product and add its loader script to the site",
    "uptime.monitor": "add an uptime monitor for the home page (Sentry Uptime or the host's health checks)",
    "alerts.route": "add an alert rule that emails or messages a person when errors spike or the site is down",
    "monetization.wired": "connect the store products or the checkout to the revenue service",
    "monetization.first_revenue": "make one real purchase end to end (a small real transaction, refunded after) "
                                  "and confirm it shows in the revenue service and as a GA4 purchase event",
}


def read_evidence(path: str | None) -> list[Item]:
    """Evidence an agent gathered through its connectors: {"items": [{criterion, slot, status, name, detail, fix?, source}]}."""
    if not path:
        return []
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    return read_evidence_items(data if isinstance(data, list) else data.get("items", []))


def read_evidence_items(entries: list[dict[str, Any]]) -> list[Item]:
    out = []
    for e in entries:
        criterion, status = e.get("criterion"), e.get("status")
        if criterion not in LABEL or status not in STATUSES or not e.get("slot"):
            raise ValueError(f"evidence item needs criterion ({', '.join(LABEL)}), slot and status ({', '.join(STATUSES)}): {e}")
        source = str(e.get("source") or "agent")
        out.append(Item(criterion, e["slot"], status, e.get("name") or e["slot"], e.get("detail", ""),
                        e.get("fix") or (EVIDENCE_FIX.get(e["slot"], "") if status != "ok" else ""),
                        source if source.startswith("evidence:") else f"evidence:{source}"))
    return out


def merge(direct: list[Item], evidence: list[Item]) -> list[Item]:
    """Evidence fills slots the direct checks left empty or unknown; it never replaces a direct result."""
    known = {(i.criterion, i.slot) for i in direct if i.status != "unknown"}
    taken = {(e.criterion, e.slot) for e in evidence if (e.criterion, e.slot) not in known}
    kept = [i for i in direct if not (i.status == "unknown" and (i.criterion, i.slot) in taken)]
    # A declared-nothing fail (no ops.errors) yields to evidence that the service is in fact set up.
    kept = [i for i in kept if not (i.name.startswith("ops.") and (i.criterion, i.slot) in
                                    {(e.criterion, e.slot) for e in evidence if e.status == "ok"})]
    known = {(i.criterion, i.slot) for i in kept if i.status != "unknown"}
    return kept + [e for e in evidence if (e.criterion, e.slot) not in known]


def unchecked(readiness: Readiness) -> list[Item]:
    """An 'unknown' line for every required slot nothing filled, so the table says what is left to check."""
    out = []
    for c, _ in CRITERIA:
        for slot in readiness.missing(c):
            if not any(i.criterion == c and i.slot == slot for i in readiness.items):
                out.append(Item(c, slot, "unknown", slot, "not checked", EVIDENCE_FIX.get(slot, "")))
    return out


# --- the whole run -------------------------------------------------------------------------------------

def run(spec: Spec, raw: dict[str, Any], *, client: Any = None, gh: Any = None, cf: Any = None,
        fetch: Fetch | None = None, days: CertDays | None = None, root: Path | None = None,
        evidence: list[Item] | None = None, now: datetime | None = None, web: bool = True) -> Readiness:
    """web=False: this machine cannot reach the public web (a sandbox with an allow-listed proxy). The checks
    that read the live site are left to evidence instead of failing for the wrong reason."""
    from .resources import gsc

    fetch = fetch or gsc.fetch
    days = days or cert_days
    now = now or datetime.now(timezone.utc)
    items: list[Item] = []
    if web:
        home = fetch(gsc.site_url(spec.domain)) if spec.domain else None
        cached = {gsc.site_url(spec.domain): home} if spec.domain else {}

        def once(url: str) -> str | None:  # the home page is read once
            return cached[url] if url in cached else fetch(url)

        items += from_verify(verify.run(spec, raw, client, fetch=once, cf=cf))
        items += accessible(spec, raw, home, once, days)
    else:
        home = None
        for criterion, slot in (("accessible", "site.home"), ("accessible", "site.tls"), ("accessible", "site.indexable"),
                                ("observable", "analytics.tag")):
            items.append(Item(criterion, slot, "unknown", slot, "the live site was not read from this machine",
                              "run launch ready where the site is reachable, or pass what an agent saw as --evidence"))
    items += observable(spec, raw, home, client)
    items += github(spec, raw, gh)
    items += monetizable(spec, raw, root, client)
    items = merge(items, evidence or [])
    r = Readiness(spec.name, spec.domain, now.strftime("%Y-%m-%d %H:%M UTC"), items, required_slots(spec, raw))
    r.items += unchecked(r)
    return r


def _get(data: Any, path: str) -> Any:
    cur = data
    for part in path.split("."):
        if not isinstance(cur, dict) or part not in cur:
            return None
        cur = cur[part]
    return cur
