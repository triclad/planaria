"""The launch manifest (launch.yaml): the product's desired state and its recorded ids.

The manifest plays the role of both Terraform's configuration and its outputs:
people edit the desired parts (identity, conversions, dimensions) and launchkit
writes the ids it creates or adopts back into the same file, keeping comments.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from ruamel.yaml import YAML

SCHEMA_VERSION = 1

# Parameters every product with an app registers as GA4 custom dimensions (the apps'
# launch-analytics events send them). A web-only product gets none of them by default.
# Products add their own under google.ga4.custom_dimensions.
DEFAULT_EVENT_DIMENSIONS = ("method", "trigger", "feature", "error_class", "placement", "source")
DEFAULT_USER_DIMENSIONS = ("plan",)

RETENTION_VALUES = ("TWO_MONTHS", "FOURTEEN_MONTHS", "TWENTY_SIX_MONTHS", "THIRTY_EIGHT_MONTHS", "FIFTY_MONTHS")
CONVERSION_KEYS = ("first_open", "activation", "purchase", "ad_revenue")
IMPORTABLE = ("first_open", "activation", "purchase")

_SLUG = re.compile(r"^[a-z][a-z0-9-]{1,28}[a-z0-9]$")
_PROJECT_ID = re.compile(r"^[a-z][a-z0-9-]{4,28}[a-z0-9]$")
_REVERSE_DNS = re.compile(r"^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$")
_EVENT = re.compile(r"^[A-Za-z][A-Za-z0-9_]{0,39}$")
_TODO = "TODO("

# Organisation-level settings live on the machine that runs launchkit (the configured
# Claude Code cloud environment), not in each product's manifest. A manifest value wins.
MACHINE_DEFAULTS = {
    "google.ops_project": "LAUNCH_OPS_PROJECT",
    "google.agent": "LAUNCH_AGENT",
    "google.project_parent": "LAUNCH_PROJECT_PARENT",
    "google.ga4.account": "LAUNCH_GA4_ACCOUNT",
    "google.gtm.account": "LAUNCH_GTM_ACCOUNT",
    "google.search_console.owners": "LAUNCH_GSC_OWNERS",  # comma-separated emails
    "cloudflare.account": "LAUNCH_CLOUDFLARE_ACCOUNT_ID",
}


class SpecError(ValueError):
    """The manifest is invalid; the message lists every problem found."""


@dataclass(frozen=True)
class Dimension:
    parameter: str
    scope: str  # EVENT | USER


@dataclass(frozen=True)
class GoogleSpec:
    ops_project: str | None
    agent: str | None
    project: str | None
    create_project: bool
    project_parent: str | None
    billing_account: str | None
    ga4_account: str | None
    ga4_property: str | None
    gtm_account: str | None
    retention: str
    dimensions: tuple[Dimension, ...]
    search_console: bool = False  # verify https://<domain>/ and add it to Search Console
    search_console_sitemaps: tuple[str, ...] = ()  # paths on the site, submitted for crawling
    search_console_owners: tuple[str, ...] = ()  # emails added as verified owners next to the agent
    gtm_site_config: tuple[str, str] | None = None  # (YAML file in the site, dotted key) that holds the GTM id
    access: tuple[tuple[str, str], ...] = ()  # (IAM member, role) granted on the product project


@dataclass(frozen=True)
class PagesGit:
    """Cloudflare Pages builds the site from a GitHub repository on every push to branch."""

    owner: str
    repo: str
    branch: str = "main"
    build_command: str = ""
    destination_dir: str = ""
    root_dir: str = ""
    env: tuple[tuple[str, str], ...] = ()  # build environment variables, plain text


@dataclass(frozen=True)
class CloudflareSpec:
    enabled: bool  # the manifest has a cloudflare section
    account: str | None
    register_domain: bool
    max_registration_usd: float
    max_renewal_usd: float
    auto_renew: bool = True  # cloudflare.register_domain.auto_renew: false lets the domain lapse at expiry
    pages_project: str | None = None  # Cloudflare Pages project serving the site
    pages_noindex: bool = False       # serve every page with X-Robots-Tag: noindex (rehearsals, previews)
    pages_git: PagesGit | None = None  # build from GitHub instead of `launch deploy --dir` uploads
    email: tuple[tuple[str, str], ...] = ()  # (local part at product.domain, inbox it forwards to)


@dataclass(frozen=True)
class Spec:
    """A typed, validated view of launch.yaml. Mutations go through Manifest.record()."""

    slug: str
    name: str
    domain: str | None
    timezone: str
    currency: str
    ios_bundle_id: str | None
    ios_app_store_id: str | None
    ios_team_id: str | None
    android_package: str | None
    google: GoogleSpec
    cloudflare: CloudflareSpec
    activation_event: str | None
    imported_conversions: tuple[str, ...]
    ids: dict[str, Any] = field(default_factory=dict)
    analytics_events: tuple = ()  # analytics.Event: the contract every surface follows
    extra_key_events: tuple[str, ...] = ()  # google.ga4.key_events: more GA4 key events, beyond the conversions
    analytics_codegen: tuple = ()  # analytics.Codegen: typed tracking code written into the repository
    ios_config_file: str | None = None  # where apply writes GoogleService-Info.plist (relative to launch.yaml)
    android_config_file: str | None = None  # where apply writes google-services.json
    tracking: Any = None  # tracking.Tracking: what `launch report` measures; None without a tracking section

    @property
    def key_events(self) -> tuple[str, ...]:
        """GA4 key events: the imported conversions that are plain events."""
        out: list[str] = []
        for key in self.imported_conversions:
            event = self.activation_event if key == "activation" else key
            if event and event not in out:
                out.append(event)
        out += [e for e in self.extra_key_events if e not in out]
        return tuple(out)


def _get(data: Any, path: str, default: Any = None) -> Any:
    node = data
    for part in path.split("."):
        if not isinstance(node, dict) or part not in node:
            return default
        node = node[part]
    return node


def _value(data: Any, path: str) -> Any:
    """A field's value, with TODO markers and empty strings read as unset."""
    v = _get(data, path)
    if isinstance(v, str) and (not v.strip() or v.startswith(_TODO)):
        return None
    return v


def _setting(data: Any, path: str, inferred: dict[str, str] | None = None) -> Any:
    """A manifest value, else the machine default from the environment (MACHINE_DEFAULTS),
    else what launchkit worked out from the agent's own access (infer.py)."""
    v = _value(data, path)
    if v is None and path in MACHINE_DEFAULTS:
        env = os.environ.get(MACHINE_DEFAULTS[path], "").strip()
        return env or (inferred or {}).get(path)
    return v


def _str(v: Any) -> str | None:
    return None if v is None else str(v)


class Manifest:
    """launch.yaml on disk: load, validate, record ids, save (comments preserved)."""

    def __init__(self, path: Path, data: Any, yaml: YAML):
        self.path = path
        self.data = data
        self._yaml = yaml
        self.dirty = False
        self.inferred: dict[str, str] = {}  # machine settings worked out at run time; never written back
        self.inference: list[str] = []  # what was inferred, for the run's output

    @classmethod
    def load(cls, path: str | Path) -> "Manifest":
        p = Path(path)
        text = p.read_text(encoding="utf-8")
        yaml = YAML()
        yaml.preserve_quotes = True
        yaml.width = 4096
        yaml.indent(**_indentation(text))  # write ids back in the file's own style
        data = yaml.load(text)
        if not isinstance(data, dict):
            raise SpecError(f"{p}: expected a mapping at the top level")
        return cls(p, data, yaml)

    def spec(self) -> Spec:
        d = self.data
        problems: list[str] = []

        if _get(d, "version") != SCHEMA_VERSION:
            problems.append(f"version must be {SCHEMA_VERSION}")
        slug = _value(d, "product.slug")
        if not slug or not _SLUG.match(str(slug)):
            problems.append("product.slug must be lowercase [a-z0-9-], 3-30 characters")
        name = _value(d, "product.name") or slug
        domain = _value(d, "product.domain")
        if domain and ("/" in str(domain) or ":" in str(domain)):
            problems.append("product.domain is a bare host (no scheme, no path)")

        bundle = _value(d, "surfaces.ios.bundle_id")
        if bundle and not _REVERSE_DNS.match(str(bundle)):
            problems.append("surfaces.ios.bundle_id must be reverse-DNS")
        package = _value(d, "surfaces.android.package")
        if package and not _REVERSE_DNS.match(str(package)):
            problems.append("surfaces.android.package must be reverse-DNS")

        project = _value(d, "google.gcp_project")
        if project and not _PROJECT_ID.match(str(project)):
            problems.append("google.gcp_project is not a valid project id")
        parent = _setting(d, "google.project_parent", self.inferred)
        # Default: create the project when the machine (or manifest) names a parent for it.
        create_project = bool(_get(d, "google.create_project", parent is not None))
        if create_project and not (parent and re.match(r"^(organizations|folders)/\d+$", str(parent))):
            problems.append("google.create_project needs google.project_parent: folders/<id> or organizations/<id>")
        retention = _value(d, "google.ga4.retention") or "FOURTEEN_MONTHS"
        if retention not in RETENTION_VALUES:
            problems.append(f"google.ga4.retention must be one of {', '.join(RETENTION_VALUES)}")

        dims: list[Dimension] = []
        if bundle or package:
            dims += [Dimension(p, "EVENT") for p in DEFAULT_EVENT_DIMENSIONS]
            dims += [Dimension(p, "USER") for p in DEFAULT_USER_DIMENSIONS]
        from . import analytics  # noqa: PLC0415 - analytics imports nothing from here at load time

        contract, codegen = analytics.parse(_get(d, "analytics"), problems)
        for param in analytics.parameters(contract):
            if Dimension(param, "EVENT") not in dims:
                dims.append(Dimension(param, "EVENT"))
        config_files = {}
        for key, suffix in (("ios", ".plist"), ("android", ".json")):
            path = _get(d, f"surfaces.{key}.config_file")
            if path is not None and not (isinstance(path, str) and path.endswith(suffix) and not path.startswith("/")
                                         and ".." not in path.split("/")):
                problems.append(f"surfaces.{key}.config_file is a {suffix} path inside the repository")
                path = None
            config_files[key] = path
        for extra in _get(d, "google.ga4.custom_dimensions", []) or []:
            param = _value(extra, "parameter") if isinstance(extra, dict) else extra
            scope = (_value(extra, "scope") if isinstance(extra, dict) else None) or "EVENT"
            if not param or not _EVENT.match(str(param)) or scope not in ("EVENT", "USER"):
                problems.append(f"google.ga4.custom_dimensions: invalid entry {extra!r}")
                continue
            if Dimension(str(param), str(scope)) not in dims:
                dims.append(Dimension(str(param), str(scope)))

        if sum(1 for x in dims if x.scope == "EVENT") > analytics.MAX_EVENT_DIMENSIONS:
            problems.append(f"GA4 allows {analytics.MAX_EVENT_DIMENSIONS} event-scoped custom dimensions; the analytics "
                            "parameters and google.ga4.custom_dimensions ask for more")
        measurement = _get(d, "google.ga4.enhanced_measurement")
        if measurement is not None:
            from .resources.ga4 import ENHANCED_MEASUREMENT  # noqa: PLC0415 - avoid an import cycle
            if not isinstance(measurement, dict) or any(
                    k not in ENHANCED_MEASUREMENT or not isinstance(v, bool) for k, v in measurement.items()):
                problems.append("google.ga4.enhanced_measurement maps "
                                f"{', '.join(ENHANCED_MEASUREMENT)} to true or false")
        user_data = _get(d, "google.gtm.user_provided_data")
        if user_data is not None and not isinstance(user_data, bool):
            problems.append("google.gtm.user_provided_data is true or false")
        container = _get(d, "google.gtm.container_name")
        if container is not None and (not isinstance(container, str) or not container.strip() or len(container) > 100):
            problems.append("google.gtm.container_name must be a non-empty name (at most 100 characters)")
        events = _get(d, "google.gtm.events") or {}
        if not isinstance(events, dict):
            problems.append("google.gtm.events maps a dataLayer event to its parameter list")
            events = {}
        for event, params in events.items():
            if not _EVENT.match(str(event)):
                problems.append(f"google.gtm.events: {event!r} is not a GA4 event name")
            params = params or []
            if not isinstance(params, list) or len(params) > 25 or not all(_EVENT.match(str(x)) for x in params):
                problems.append(f"google.gtm.events.{event}: a list of at most 25 parameter names")
        for ga4_param, dl_key in (_get(d, "google.gtm.page_parameters") or {}).items():
            if not _EVENT.match(str(ga4_param)) or not _EVENT.match(str(dl_key)):
                problems.append(f"google.gtm.page_parameters: {ga4_param}: {dl_key} must be GA4 parameter: dataLayer key")

        conversions = _get(d, "conversions", {}) or {}
        unknown = sorted(set(conversions) - set(CONVERSION_KEYS))
        if unknown:
            problems.append(f"conversions: unknown keys {', '.join(unknown)} (allowed: {', '.join(CONVERSION_KEYS)})")
        imported = tuple(k for k in CONVERSION_KEYS if _get(conversions, f"{k}.import") is True)
        bad_import = [k for k in imported if k not in IMPORTABLE]
        if bad_import:
            problems.append(f"conversions: only {', '.join(IMPORTABLE)} may be imported, not {', '.join(bad_import)}")
        activation = _value(conversions, "activation.event")
        if activation and not _EVENT.match(str(activation)):
            problems.append("conversions.activation.event must be a GA4 event name (snake_case, <= 40 chars)")

        extra_keys = _get(d, "google.ga4.key_events") or []
        if not isinstance(extra_keys, list) or not all(_EVENT.match(str(e)) for e in extra_keys):
            problems.append("google.ga4.key_events: a list of GA4 event names (snake_case, <= 40 chars)")
            extra_keys = []

        cf = _get(d, "cloudflare")
        register = _get(d, "cloudflare.register_domain")
        ceilings = (0.0, 0.0)
        if cf is not None and not isinstance(cf, dict):
            problems.append("cloudflare is a mapping")
        if register is not None:
            try:
                ceilings = (float(register["max_registration_usd"]), float(register["max_renewal_usd"]))
                if min(ceilings) <= 0:
                    raise ValueError
            except (TypeError, KeyError, ValueError):
                problems.append("cloudflare.register_domain needs max_registration_usd and max_renewal_usd, positive numbers (USD)")
            if isinstance(register, dict) and not isinstance(register.get("auto_renew", True), bool):
                problems.append("cloudflare.register_domain.auto_renew is true or false")
            if not domain:
                problems.append("cloudflare.register_domain needs product.domain (the domain to register)")
            elif str(domain).endswith((".pages.dev", ".workers.dev")):
                problems.append("cloudflare.register_domain: product.domain is a Cloudflare subdomain, there is nothing to register")

        email = _email_routes(_get(d, "cloudflare.email"), domain, problems)

        pages = _get(d, "cloudflare.pages")
        pages_project = _get(d, "cloudflare.pages.project") if isinstance(pages, dict) else None
        if pages is not None and (not isinstance(pages, dict) or not isinstance(pages_project, str)
                                  or not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,56}[a-z0-9]", pages_project)):
            problems.append("cloudflare.pages.project is a Pages project name: lowercase letters, digits and dashes")
        noindex = _get(d, "cloudflare.pages.noindex")
        if noindex is not None and not isinstance(noindex, bool):
            problems.append("cloudflare.pages.noindex is true or false")

        pages_git = _pages_git(_get(d, "cloudflare.pages.git") if isinstance(pages, dict) else None, problems)
        gsc, gsc_sitemaps, gsc_owners = _search_console(d, problems, self.inferred)
        site_config = _gtm_site_config(_get(d, "google.gtm.site_config"), problems)
        access = _access(_get(d, "google.access"), problems)
        from . import tracking as tracking_section  # noqa: PLC0415

        tracking = tracking_section.parse(_get(d, "tracking"), _str(activation), problems)

        if problems:
            raise SpecError(f"{self.path}:\n  - " + "\n  - ".join(problems))

        google = GoogleSpec(
            ops_project=_str(_setting(d, "google.ops_project", self.inferred)),
            agent=_str(_setting(d, "google.agent", self.inferred)),
            project=_str(project),
            create_project=create_project,
            project_parent=_str(parent),
            billing_account=_str(_value(d, "google.billing_account")),
            ga4_account=_strip(_setting(d, "google.ga4.account", self.inferred), "accounts/"),
            ga4_property=_strip(_value(d, "google.ga4.property"), "properties/"),
            gtm_account=_strip(_setting(d, "google.gtm.account", self.inferred), "accounts/"),
            retention=str(retention),
            dimensions=tuple(dims),
            search_console=gsc,
            search_console_sitemaps=gsc_sitemaps,
            search_console_owners=gsc_owners,
            gtm_site_config=site_config,
            access=access,
        )
        return Spec(
            slug=str(slug),
            name=str(name),
            domain=_str(domain),
            timezone=str(_value(d, "product.timezone") or "Etc/UTC"),
            currency=str(_value(d, "product.currency") or "USD"),
            ios_bundle_id=_str(bundle),
            ios_app_store_id=_str(_value(d, "surfaces.ios.asc_app_id")),
            ios_team_id=_str(_value(d, "surfaces.ios.team_id")),
            android_package=_str(package),
            google=google,
            activation_event=_str(activation),
            imported_conversions=imported,
            analytics_events=contract,
            extra_key_events=tuple(str(e) for e in extra_keys),
            analytics_codegen=codegen,
            ios_config_file=config_files["ios"],
            android_config_file=config_files["android"],
            tracking=tracking,
            cloudflare=CloudflareSpec(
                enabled=isinstance(cf, dict),
                account=_str(_setting(d, "cloudflare.account", self.inferred)),
                register_domain=register is not None,
                max_registration_usd=ceilings[0],
                max_renewal_usd=ceilings[1],
                email=email,
                auto_renew=not (isinstance(register, dict) and register.get("auto_renew") is False),
                pages_project=pages_project if isinstance(pages_project, str) else None,
                pages_noindex=noindex is True,
                pages_git=pages_git,
            ),
        )

    def record(self, path: str, value: Any) -> bool:
        """Write an id the tool created or adopted. Never overwrite a different id.

        Returns True when the file changed. Raises SpecError when the manifest
        already holds another value: two ids means a duplicate resource exists.
        """
        parts = path.split(".")
        node = self.data
        for part in parts[:-1]:
            if part not in node or node[part] is None:
                node[part] = {}
            node = node[part]
        leaf = parts[-1]
        current = node.get(leaf)
        if isinstance(current, str) and current.startswith(_TODO):
            current = None
        if current == value:
            return False
        if current not in (None, "", False) and current != value:
            raise SpecError(f"{path}: manifest has {current!r} but found {value!r}; resolve the duplicate by hand")
        node[leaf] = value
        self.dirty = True
        return True

    def save(self) -> None:
        if not self.dirty:
            return
        with self.path.open("w", encoding="utf-8") as fh:
            self._yaml.dump(self.data, fh)
        self.dirty = False


def _indentation(text: str) -> dict[str, int]:
    """The mapping and block-sequence indentation the file already uses."""
    from ruamel.yaml.util import load_yaml_guess_indent

    mapping = next((len(m.group(1)) for m in re.finditer(r"^( +)[A-Za-z_][\w-]*:", text, re.M)), 2)
    try:
        _, sequence, offset = load_yaml_guess_indent(text)
    except Exception:  # noqa: BLE001 - guessing is best effort; the load below reports real errors
        sequence, offset = None, None
    if offset is None or not sequence:
        return {"mapping": mapping, "sequence": mapping, "offset": 0}
    return {"mapping": mapping, "sequence": sequence, "offset": offset}


def _strip(v: Any, prefix: str) -> str | None:
    if v is None:
        return None
    s = str(v)
    return s[len(prefix):] if s.startswith(prefix) else s


def _gtm_site_config(cfg: Any, problems: list[str]) -> tuple[str, str] | None:
    """google.gtm.site_config: {file: a YAML file in the site, key: dotted path to the GTM id}."""
    if cfg is None:
        return None
    ok = (isinstance(cfg, dict) and set(cfg) == {"file", "key"} and isinstance(cfg["file"], str)
          and isinstance(cfg["key"], str) and re.fullmatch(r"[\w-]+(\.[\w-]+)*", cfg["key"])
          and cfg["file"].endswith((".yml", ".yaml")) and not cfg["file"].startswith("/")
          and ".." not in cfg["file"].split("/"))
    if not ok:
        problems.append("google.gtm.site_config is {file: a .yml file inside the repository, key: dotted.path}")
        return None
    return cfg["file"], cfg["key"]


def _search_console(d: dict, problems: list[str], inferred: dict[str, str]) -> tuple[bool, tuple[str, ...], tuple[str, ...]]:
    """google.search_console: true, or {sitemaps: [paths], owners: [emails]}."""
    gsc = _get(d, "google.search_console")
    if gsc is None or gsc is False:
        return False, (), ()
    if gsc is True:
        gsc = {}
    if not isinstance(gsc, dict) or set(gsc) - {"sitemaps", "owners"}:
        problems.append("google.search_console is true or a mapping with sitemaps and owners")
        return False, (), ()
    sitemaps = gsc.get("sitemaps", ["sitemap.xml"])
    if not isinstance(sitemaps, list) or not all(isinstance(x, str) and x and "://" not in x for x in sitemaps):
        problems.append("google.search_console.sitemaps lists paths on the site, e.g. sitemap.xml")
        sitemaps = []
    owners = _setting(d, "google.search_console.owners", inferred) or []
    if isinstance(owners, str):
        owners = [o.strip() for o in owners.split(",") if o.strip()]
    if not isinstance(owners, list) or not all(isinstance(o, str) and re.fullmatch(r"[^@\s]+@[^@\s]+", o) for o in owners):
        problems.append("google.search_console.owners lists email addresses")
        owners = []
    return True, tuple(sitemaps), tuple(owners)


def _email_routes(routes: Any, domain: Any, problems: list[str]) -> tuple[tuple[str, str], ...]:
    """cloudflare.email: {local part: inbox}, e.g. {hello: owner@example.com}: Email Routing forwards
    hello@<product.domain> to the inbox."""
    if routes is None:
        return ()
    if not isinstance(routes, dict) or not routes:
        problems.append("cloudflare.email maps addresses at product.domain to inboxes: {hello: you@example.com}")
        return ()
    if not domain or str(domain).endswith((".pages.dev", ".workers.dev")):
        problems.append("cloudflare.email needs product.domain to be the product's own domain (not pages.dev)")
        return ()
    out = []
    for local, inbox in routes.items():
        if not re.fullmatch(r"[a-z0-9][a-z0-9._+-]{0,63}", str(local)):
            problems.append(f"cloudflare.email: {local!r} is the part before @, in lowercase (hello, support)")
        elif not isinstance(inbox, str) or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", inbox):
            problems.append(f"cloudflare.email.{local}: {inbox!r} is an email address to forward to")
        else:
            out.append((str(local), inbox))
    return tuple(out)


ACCESS_ROLES = {
    "firebase.admin": "roles/firebase.admin",    # the Firebase console: apps, config files, Analytics links
    "firebase.viewer": "roles/firebase.viewer",
    "editor": "roles/editor",
    "viewer": "roles/viewer",
}


def _access(entries: Any, problems: list[str]) -> tuple[tuple[str, str], ...]:
    """google.access: [{email, role}] -> ((member, role), ...). Owner is not offered: Google grants it to
    people only through an invitation they accept in the console, never through setIamPolicy."""
    if entries is None:
        return ()
    if not isinstance(entries, list):
        problems.append("google.access lists people: [{email: you@example.com, role: firebase.admin}]")
        return ()
    out: list[tuple[str, str]] = []
    for e in entries:
        email = e.get("email") if isinstance(e, dict) else None
        role = (e.get("role") or "firebase.admin") if isinstance(e, dict) else None
        if not isinstance(email, str) or not re.fullmatch(r"domain:[^@\s:]+\.[^@\s:]+|(?:(?:user|group):)?[^@\s:]+@[^@\s:]+\.[^@\s:]+", email):
            problems.append(f"google.access: {e!r} needs an email (user, or group:/domain: prefixed)")
            continue
        if role not in ACCESS_ROLES:
            hint = " (owner is granted only by invitation in the Cloud console)" if role == "owner" else ""
            problems.append(f"google.access: role {role!r} for {email} is one of {', '.join(ACCESS_ROLES)}{hint}")
            continue
        member = email if ":" in email else f"user:{email}"
        out.append((member, ACCESS_ROLES[role]))
    return tuple(out)


def _pages_git(git: Any, problems: list[str]) -> PagesGit | None:
    """cloudflare.pages.git: {repo: owner/name, branch, build_command, destination_dir, root_dir, env}."""
    if git is None:
        return None
    if not isinstance(git, dict):
        problems.append("cloudflare.pages.git is a mapping (repo, branch, build_command, destination_dir, env)")
        return None
    bad = []
    repo = git.get("repo")
    if not isinstance(repo, str) or not re.fullmatch(r"[A-Za-z0-9-]+/[A-Za-z0-9._-]+", repo):
        bad.append("repo is owner/name")
    unknown = sorted(set(git) - {"repo", "branch", "build_command", "destination_dir", "root_dir", "env"})
    if unknown:
        bad.append(f"unknown keys {', '.join(unknown)}")
    for key in ("branch", "build_command", "destination_dir", "root_dir"):
        if git.get(key) is not None and not isinstance(git.get(key), str):
            bad.append(f"{key} is text")
    for key in ("destination_dir", "root_dir"):
        value = git.get(key) or ""
        if isinstance(value, str) and (value.startswith("/") or ".." in value.split("/")):
            bad.append(f"{key} is a path inside the repository")
    env = git.get("env") or {}
    if not isinstance(env, dict) or not all(
            isinstance(k, str) and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", k) and isinstance(v, (str, int, float, bool))
            for k, v in env.items()):
        bad.append("env maps NAME: value")
        env = {}
    if bad:
        problems.append("cloudflare.pages.git: " + "; ".join(bad))
        return None
    owner, name = repo.split("/")
    return PagesGit(owner=owner, repo=name, branch=git.get("branch") or "main",
                    build_command=git.get("build_command") or "", destination_dir=git.get("destination_dir") or "",
                    root_dir=git.get("root_dir") or "",
                    env=tuple((k, str(v).lower() if isinstance(v, bool) else str(v)) for k, v in env.items()))
