"""Search Console: verify the site, add it as a property, submit its sitemaps (google.search_console).

The property is the URL prefix https://<product.domain>/, verified with an HTML file: that works on
any host the product deploys, a pages.dev subdomain included, where a DNS record cannot be added.
Verification takes two applies: the first writes the file into the site's source (commit and deploy
it), the next one sees it served and verifies. The launch agent becomes a verified owner; the
owners listed in google.search_console.owners are added next to it so they see the property too.

The Search Console ↔ GA4 link (GA4's Search Console reports) has no API: the GA4 Admin API, v1alpha
included, and Terraform's provider manage Google Ads, Firebase, BigQuery and other links but not
this one. Plan detects it read-only through the GA4 Data API and, while it is missing, lists the
owner step that makes it.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Callable
from urllib.parse import quote

from ..api import DATA, ApiError, Client
from ..plan import Change, Plan

SECTION = "Search Console (launchkit)"
VERIFICATION = "https://www.googleapis.com/siteVerification/v1"
WEBMASTERS = "https://www.googleapis.com/webmasters/v3"

Fetch = Callable[[str], str | None]  # body of a public URL, None when it is not served


def site_url(domain: str) -> str:
    return f"https://{domain}/"


def file_body(token: str) -> str:
    return f"google-site-verification: {token}"


def fetch(url: str) -> str | None:
    import requests

    try:
        r = requests.get(url, timeout=20, allow_redirects=True)
    except requests.RequestException:
        return None
    return r.text if r.status_code == 200 else None


def plan(client: Client, spec, site_dir: Path, served: Fetch = fetch) -> Plan:
    p = Plan(SECTION)
    g = spec.google
    if not g.search_console:
        return p
    if not spec.domain:
        p.add(Change("manual", "gsc.site", "set product.domain: Search Console verifies the site served there"))
        return p
    url = site_url(spec.domain)
    site = {"type": "SITE", "identifier": url}
    resource = next((r for r in client.get(f"{VERIFICATION}/webResource").get("items", [])
                     if (r.get("site") or {}).get("identifier") == url), None)
    verified = resource is not None

    if not verified:
        token = client.post(f"{VERIFICATION}/token", {"site": site, "verificationMethod": "FILE"})["token"]
        path = site_dir / token
        expected = file_body(token)
        if not path.exists() or path.read_text().strip() != expected:

            def write() -> None:
                path.write_text(expected + "\n")

            p.add(Change("create", f"gsc.verification_file[{token}]",
                         f"writes {path}; commit and deploy it, then apply again to verify", apply=write))
            p.add(Change("manual", f"gsc.verify[{url}]", f"deploy the site with {token}, then run apply again"))
            return p
        if (served(url + token) or "").strip() != expected:
            p.add(Change("manual", f"gsc.verify[{url}]", f"{token} is in the source but not served at {url} yet: "
                         "commit and deploy it, then run apply again"))
            return p

        def verify() -> None:
            client.post(f"{VERIFICATION}/webResource", {"site": site}, params={"verificationMethod": "FILE"})

        p.add(Change("create", f"gsc.verify[{url}]", f"verifies ownership with {token}", apply=verify))
    else:
        p.add(Change("ok", f"gsc.verify[{url}]", "verified"))

    owners = list((resource or {}).get("owners") or [])
    missing = [o for o in g.search_console_owners if o.lower() not in {x.lower() for x in owners}]
    if missing:

        def add_owners() -> None:
            current = _resource(client, url)
            have = list(current.get("owners") or [])
            current["owners"] = have + [o for o in missing if o.lower() not in {x.lower() for x in have}]
            client.request("PUT", f"{VERIFICATION}/webResource/{quote(current['id'], safe='')}", body=current)

        p.add(Change("create" if not verified else "update", "gsc.owners",
                     f"adds {', '.join(missing)} as verified owner(s)", apply=add_owners))

    encoded = quote(url, safe="")
    entries = client.get(f"{WEBMASTERS}/sites").get("siteEntry", [])
    if any(e.get("siteUrl") == url for e in entries):
        p.add(Change("ok", f"gsc.property[{url}]"))
        submitted = {s.get("path") for s in client.get(f"{WEBMASTERS}/sites/{encoded}/sitemaps").get("sitemap", [])}
    else:

        def add_property() -> None:
            client.request("PUT", f"{WEBMASTERS}/sites/{encoded}")

        p.add(Change("create", f"gsc.property[{url}]", "" if verified else "after verification", apply=add_property))
        submitted = set()
    for sitemap in g.search_console_sitemaps:
        feed = url + sitemap.lstrip("/")
        if feed in submitted:
            p.add(Change("ok", f"gsc.sitemap[{feed}]"))
            continue
        p.add(Change("create", f"gsc.sitemap[{feed}]", "submitted for crawling",
                     apply=_submitter(client, encoded, feed)))
    if spec.cloudflare.pages_noindex:
        p.add(Change("ok", "gsc.indexing", "cloudflare.pages.noindex is true: Google will crawl but not index"))
    _plan_ga4_link(p, client, spec, url, has_property=any(e.get("siteUrl") == url for e in entries))
    return p


def ga4_linked(client: Client, prop: str) -> bool:
    """Whether GA4 property `prop` (bare id) has an active Search Console link. Read-only: the Data
    API refuses Search Console metrics on an unlinked property with 400 "Search Console fields
    require an active link to be used." (seen live), and answers with a report once linked."""
    try:
        client.post(f"{DATA}/properties/{prop}:runReport", {
            "dateRanges": [{"startDate": "7daysAgo", "endDate": "today"}],
            "dimensions": [{"name": "date"}], "metrics": [{"name": "organicGoogleSearchClicks"}], "limit": 1,
        })
    except ApiError as e:
        if e.status == 400 and "active link" in e.body:
            return False
        raise
    return True


def link_steps(url: str, prop: str | None, owners: tuple[str, ...]) -> str:
    who = f" ({', '.join(owners)})" if owners else ""
    # Seen live: an owner added through the Site Verification API is verified but the site is not in
    # their Search Console list, and GA4's link picker only offers sites in that list.
    return (f"no API makes this link: signed in as a verified owner of {url}{who} with Editor on the GA4 "
            f"property, first Search Console -> Add property -> URL prefix -> {url} (verifies at once; the site "
            f"is not in an owner's list until added), then GA4 Admin -> Property{f' {prop}' if prop else ''} -> "
            f"Product links -> Search Console links -> Link -> choose {url}, then the web stream -> Submit")


def _plan_ga4_link(p: Plan, client: Client, spec, url: str, has_property: bool) -> None:
    g = spec.google
    resource = f"gsc.ga4_link[{url}]"
    if not g.ga4_property:
        if g.ga4_account:
            p.add(Change("manual", resource, "once apply has created the GA4 property: " + link_steps(url, None, g.search_console_owners)))
        return
    try:
        linked = ga4_linked(client, g.ga4_property)
    except ApiError as e:
        p.add(Change("manual", resource, f"cannot check it (GA4 Data API answered {e.status}: enable it in the ops "
                     "project); if it is not linked yet, " + link_steps(url, g.ga4_property, g.search_console_owners)))
        return
    if linked:
        p.add(Change("ok", resource, f"properties/{g.ga4_property} has a Search Console link"))
        return
    after = "" if has_property else "once apply has added the Search Console property: "
    p.add(Change("manual", resource, after + link_steps(url, g.ga4_property, g.search_console_owners)))


def _submitter(client: Client, encoded: str, feed: str):
    def submit() -> None:
        client.request("PUT", f"{WEBMASTERS}/sites/{encoded}/sitemaps/{quote(feed, safe='')}")

    return submit


def _resource(client: Client, url: str) -> dict[str, Any]:
    for r in client.get(f"{VERIFICATION}/webResource").get("items", []):
        if (r.get("site") or {}).get("identifier") == url:
            return r
    raise ApiError("GET", f"{VERIFICATION}/webResource", 404, f"{url} is not verified")
