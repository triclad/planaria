"""`launch verify`: read-only checks that the live product works, after apply.

`plan` compares settings; verify looks at what visitors and Google actually get: the site and
its sitemaps answer, the published GTM container is the one launchkit configured, Google's
served tag collects what the manifest asks for, GA4 receives events, Search Console has the
sitemaps, and Email Routing forwards. Each check is ok, warn (works, with a known limit) or
fail; any fail makes the command exit 1.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Callable
from urllib.parse import quote

from .api import DATA, ApiError, Client
from .resources import gsc, gtm
from .spec import Spec

TAG = "https://www.googletagmanager.com"
SYMBOLS = {"ok": "✓", "warn": "!", "fail": "✗"}

Fetch = Callable[[str], "str | None"]


@dataclass(frozen=True)
class Check:
    status: str  # ok | warn | fail
    name: str
    detail: str = ""

    def line(self) -> str:
        return f"  {SYMBOLS[self.status]} {self.name}" + (f"  ({self.detail})" if self.detail else "")


def served_tag(source: str) -> dict[str, Any] | None:
    """The "resource" block (tags, predicates, rules) of a served gtag.js, or None."""
    start = source.find('"resource":')
    brace = source.find("{", start) if start >= 0 else -1
    if brace < 0:
        return None
    try:
        return json.JSONDecoder().raw_decode(source[brace:])[0]
    except ValueError:
        return None


def destination_at_load(resource: dict[str, Any]) -> bool:
    """True when the served tag adds its GA4 destination on gtm.init with no other condition: it
    sends page_view with its own settings before the page's (or GTM's) configuration arrives,
    which is then dropped as a duplicate. Seen live on web streams made through the Admin API; a
    normal tag adds the destination on gtag.config."""
    tags, predicates = resource.get("tags", []), resource.get("predicates", [])
    dest = {i for i, t in enumerate(tags) if t.get("function") == "__dest_ga"}
    init = {i for i, p in enumerate(predicates) if p.get("function") == "_eq" and p.get("arg1") == "gtm.init"}
    for rule in resource.get("rules", []):
        conds = [c for c in rule if c and c[0] == "if"]
        adds = {i for c in rule if c and c[0] == "add" for i in c[1:]}
        ifs = {i for c in conds for i in c[1:]}
        if adds & dest and ifs and ifs <= init:
            return True
    return False


def _get(data: Any, path: str) -> Any:
    return gtm._get(data, path)


def run(spec: Spec, raw: dict[str, Any], client: Client | None, fetch: Fetch | None = None,
        cf: Any = None) -> list[Check]:
    fetch = fetch or gsc.fetch
    out: list[Check] = []
    domain = spec.domain
    if not domain:
        return [Check("fail", "site", "product.domain is not set")]

    # --- the site -----------------------------------------------------------------------------------
    home = fetch(gsc.site_url(domain))
    out.append(Check("ok" if home is not None else "fail", f"site[https://{domain}/]",
                     "answers 200" if home is not None else "does not answer 200"))
    for sitemap in _get(raw, "google.search_console.sitemaps") or []:
        url = gsc.site_url(domain) + str(sitemap).lstrip("/")
        body = fetch(url)
        out.append(Check("ok" if body is not None else "fail", f"sitemap[{url}]",
                         "answers 200" if body is not None else "does not answer 200"))

    # --- GTM: on the page, and the published version is launchkit's ---------------------------------
    container = _get(raw, "google.gtm.web_container")
    measurement = _get(raw, "google.ga4.streams.web")
    if container and home is not None:
        out.append(Check("ok" if container in home else "fail", f"gtm.on_page[{container}]",
                         "in the home page" if container in home else
                         "not in the home page: check the site's config (google.gtm.site_config) and redeploy"))
    if container:
        events, _page = gtm.desired_forwarding(raw)
        source = fetch(f"{TAG}/gtm.js?id={container}")
        if source is None:
            out.append(Check("fail", f"gtm.published[{container}]", "gtm.js is not served: publish the container"))
        else:
            missing = [e for e in events if f'"{e}"' not in source]
            if measurement and measurement not in source:
                missing.insert(0, measurement)
            out.append(Check("fail" if missing else "ok", f"gtm.published[{container}]",
                             f"the live version lacks {', '.join(missing)}: run launch apply" if missing
                             else f"{measurement or 'no GA4 stream'}, {len(events)} forwarded events"))

    # --- Google's served tag for the GA4 web stream --------------------------------------------------
    if measurement:
        source = fetch(f"{TAG}/gtag/js?id={measurement}")
        resource = served_tag(source) if source else None
        if resource is None:
            out.append(Check("fail", f"ga4.tag[{measurement}]", "Google serves no tag for this measurement id"))
        else:
            asked = {k: bool(v) for k, v in (_get(raw, "google.ga4.enhanced_measurement") or {}).items()}
            collecting = any(str(t.get("function", "")).startswith("__ccd_em_") for t in resource.get("tags", []))
            if any(asked.values()) and not collecting:
                out.append(Check("fail", f"ga4.enhanced_measurement[{measurement}]",
                                 "the stream collects no automatic events: run launch apply (turns its switch on)"))
            elif asked:
                out.append(Check("ok", f"ga4.enhanced_measurement[{measurement}]",
                                 "collecting" if collecting else "off, as asked"))
            page = _get(raw, "google.gtm.page_parameters") or {}
            if page:
                names = ", ".join(page)
                if destination_at_load(resource):
                    out.append(Check("warn", "ga4.page_parameters",
                                     f"page_view carries no {names}: Google's tag sends it before GTM's settings; "
                                     "forwarded events carry them. Report page views by URL path"))
                else:
                    out.append(Check("ok", "ga4.page_parameters", f"{names} on page_view and forwarded events"))

    # --- GA4 receives events ----------------------------------------------------------------------------
    prop = _get(raw, "google.ga4.property")
    if client and prop:
        try:
            report = client.post(f"{DATA}/{prop}:runRealtimeReport",
                                 {"dimensions": [{"name": "eventName"}], "metrics": [{"name": "eventCount"}]})
            counts = {r["dimensionValues"][0]["value"]: int(r["metricValues"][0]["value"]) for r in report.get("rows", [])}
            total = sum(counts.values())
            out.append(Check("ok" if total else "warn", f"ga4.realtime[{prop}]",
                             f"{total} events in the last 30 minutes ({', '.join(sorted(counts))})" if total
                             else "no events in the last 30 minutes: open the site in a browser and accept analytics"))
        except ApiError as e:
            out.append(Check("warn", f"ga4.realtime[{prop}]",
                             f"cannot read the GA4 Data API ({e.status}): it must be enabled in the ops project, "
                             "and the credentials need the analytics.readonly scope"))

    # --- Search Console --------------------------------------------------------------------------------
    sitemaps = list(spec.google.search_console_sitemaps) if spec.google.search_console else []
    if client and sitemaps:
        url = gsc.site_url(domain)
        sites = {e.get("siteUrl") for e in client.get(f"{gsc.WEBMASTERS}/sites").get("siteEntry", [])}
        if url not in sites:
            out.append(Check("fail", f"gsc.property[{url}]", "not in Search Console: run launch apply"))
        else:
            submitted = {s.get("path") for s in
                         client.get(f"{gsc.WEBMASTERS}/sites/{quote(url, safe='')}/sitemaps").get("sitemap", [])}
            missing = [s for s in sitemaps if url + s.lstrip("/") not in submitted]
            out.append(Check("fail" if missing else "ok", f"gsc.sitemaps[{url}]",
                             f"not submitted: {', '.join(missing)}" if missing else ", ".join(sitemaps)))
        if prop:
            pid = str(prop).split("/")[-1]
            try:
                linked = gsc.ga4_linked(client, pid)
                out.append(Check("ok" if linked else "fail", f"gsc.ga4_link[{prop}]",
                                 "GA4 shows Search Console data" if linked
                                 else gsc.link_steps(url, pid, spec.google.search_console_owners)))
            except ApiError as e:
                out.append(Check("warn", f"gsc.ga4_link[{prop}]", f"cannot read the GA4 Data API ({e.status})"))

    # --- Email Routing ---------------------------------------------------------------------------------
    c = spec.cloudflare
    if cf is not None and c.enabled and c.email:
        account = cf.account_id(c.account)
        zone = _get(raw, "cloudflare.zone") or next((z.get("id") for z in cf.list_all("/zones", {"name": domain})), None)
        routing = cf.get_or_none(f"/zones/{zone}/email/routing") if zone else None
        if not routing or not routing.get("enabled"):
            out.append(Check("fail", f"email.routing[{domain}]", "Email Routing is off: run launch apply"))
        else:
            verified = {a.get("email", "").lower() for a in cf.list_all(f"/accounts/{account}/email/routing/addresses")
                        if a.get("verified")}
            waiting = sorted({i.lower() for _, i in c.email} - verified)
            out.append(Check("fail" if waiting else "ok", f"email.routing[{domain}]",
                             f"not verified yet: {', '.join(waiting)} (click the link Cloudflare emailed)" if waiting
                             else f"{len(c.email)} address(es) forward to verified inboxes"))
    return out
