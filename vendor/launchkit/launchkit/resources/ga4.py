"""GA4 and the Firebase ↔ GA4 link: the part Terraform's Google provider cannot manage.

plan() only reads. Every change carries an apply step; steps that depend on an id
created earlier in the same run read it from the shared `state` dict.
"""

from __future__ import annotations

from typing import Any

from ..api import CRM, FIREBASE, GA4, GA4_ALPHA, ApiError, Client, Identity
from ..plan import Change, Plan
from ..spec import Spec
from ..tf import project_display_name

SECTION = "GA4 and Firebase link (launchkit)"


def _web_match(stream: dict, domain: str) -> bool:
    uri = (stream.get("webStreamData") or {}).get("defaultUri", "").rstrip("/").lower()
    host = uri.split("://", 1)[-1]
    return host in (domain.lower(), f"www.{domain.lower()}")


def _analytics_link(client: Client, project: str) -> str | None:
    """The GA4 property id the Firebase project is linked to, or None."""
    try:
        details = client.get(f"{FIREBASE}/projects/{project}/analyticsDetails")
    except ApiError as e:
        if e.status in (403, 404):  # not a Firebase project yet, or not linked
            return None
        raise
    prop = (details.get("analyticsProperty") or {}).get("id")
    return str(prop).split("/")[-1] if prop else None


def plan(client: Client, spec: Spec, identity: Identity, firebase_exists: bool, raw: dict[str, Any]) -> Plan:
    p = Plan(SECTION)
    g = spec.google
    state: dict[str, Any] = {"property": g.ga4_property, "account": g.ga4_account}

    # --- 1. Property -------------------------------------------------------------------
    linked = _analytics_link(client, g.project) if (g.project and firebase_exists) else None
    if not state["property"] and linked:
        state["property"] = linked
        p.add(Change("adopt", f"ga4.property[{linked}]", "already linked to Firebase", record={"google.ga4.property": f"properties/{linked}"}))

    if state["property"]:
        try:
            info = client.get(f"{GA4}/properties/{state['property']}")
        except ApiError as e:
            if e.status not in (403, 404):
                raise
            # GA4 answers 403 for both "no access" and "no such property": nothing below can be planned.
            who = g.agent or identity.email
            p.add(Change("manual", f"ga4.property[{state['property']}]",
                         f"not visible to {identity.email}: GA4 Admin -> Account access management on the "
                         f"account that owns it -> add {who} as Administrator; then re-run plan"))
            return p
        state["account"] = info["parent"].split("/")[-1]
        rec = {"google.ga4.property": f"properties/{state['property']}", "google.ga4.account": f"accounts/{state['account']}"}
        p.add(Change("adopt" if not g.ga4_account or not g.ga4_property else "ok", f"ga4.property[{state['property']}]", info.get("displayName", ""), record=rec))
        if info.get("displayName") != spec.name:  # product.name changed: the property follows it

            def rename(pid: str = state["property"]) -> None:
                client.patch(f"{GA4}/properties/{pid}", {"displayName": spec.name}, params={"updateMask": "displayName"})

            p.add(Change("update", f"ga4.property[{state['property']}].name", f"{info.get('displayName', '')} -> {spec.name}", apply=rename))
    elif state["account"]:
        found = [
            x for x in client.list_all(f"{GA4}/properties", "properties", {"filter": f"parent:accounts/{state['account']}"})
            if x.get("displayName") == spec.name
        ]
        if found:
            state["property"] = found[0]["name"].split("/")[-1]
            p.add(Change("adopt", f"ga4.property[{state['property']}]", f"named {spec.name}", record={"google.ga4.property": found[0]["name"]}))
        else:

            def create_property() -> dict[str, str]:
                made = client.post(f"{GA4}/properties", {
                    "parent": f"accounts/{state['account']}", "displayName": spec.name,
                    "timeZone": spec.timezone, "currencyCode": spec.currency,
                })
                state["property"] = made["name"].split("/")[-1]
                return {"google.ga4.property": made["name"]}

            p.add(Change("create", f"ga4.property[{spec.name}]", f"{spec.timezone}, {spec.currency}", apply=create_property))
    else:
        p.add(Change("manual", "ga4.property", "set google.ga4.property (existing) or google.ga4.account (to create one)"))
        return p

    known = bool(state["property"])
    after = "" if known else "after the property is created"

    # --- 2. Firebase link (one property per product) -------------------------------------
    if g.project and firebase_exists:
        _plan_firebase_name(p, client, spec)
    if not g.project:
        p.add(Change("manual", "firebase.analytics_link", "set google.gcp_project"))
    elif linked and known and linked != state["property"]:
        p.add(Change("conflict", "firebase.analytics_link", f"{g.project} is linked to {linked}, manifest says {state['property']}"))
    elif linked:
        p.add(Change("ok", "firebase.analytics_link", f"{g.project} -> {linked}"))
    else:

        def link() -> None:
            op = client.post(f"{FIREBASE}/projects/{g.project}:addGoogleAnalytics", {"analyticsPropertyId": state["property"]})
            client.wait(FIREBASE, op)

        detail = f"{g.project} -> {state['property'] or 'new property'}" + ("" if firebase_exists else ", after Terraform adds Firebase")
        p.add(Change("create", "firebase.analytics_link", detail, apply=link))

    # --- 3. Streams ------------------------------------------------------------------------
    streams = client.list_all(f"{GA4}/properties/{state['property']}/dataStreams", "dataStreams") if known else []
    if spec.domain:
        web = next((s for s in streams if s.get("type") == "WEB_DATA_STREAM" and _web_match(s, spec.domain)), None)
        recorded = _get(raw, "google.ga4.streams.web")
        moved = None if web else next((s for s in streams if s.get("type") == "WEB_DATA_STREAM"
                                       and (s.get("webStreamData") or {}).get("measurementId") == recorded), None)
        if moved:
            # The product moved to another domain (pages.dev -> its own): keep the stream and its history.
            state["web_stream"] = moved.get("name")
            old_uri = (moved.get("webStreamData") or {}).get("defaultUri", "")

            def move_web(stream=moved) -> None:
                client.patch(f"{GA4}/{stream['name']}", {"displayName": spec.domain,
                                                         "webStreamData": {"defaultUri": f"https://{spec.domain}"}},
                             params={"updateMask": "displayName,webStreamData.defaultUri"})

            p.add(Change("update", f"ga4.stream.web[{spec.domain}]", f"{recorded}: {old_uri} -> https://{spec.domain}",
                         apply=move_web))
        elif web:
            state["web_stream"] = web.get("name")
            mid = web["webStreamData"]["measurementId"]
            p.add(Change("adopt" if _get(raw, "google.ga4.streams.web") != mid else "ok", f"ga4.stream.web[{spec.domain}]", mid, record={"google.ga4.streams.web": mid}))
        else:

            def create_web() -> dict[str, str]:
                made = client.post(f"{GA4}/properties/{state['property']}/dataStreams", {
                    "type": "WEB_DATA_STREAM", "displayName": spec.domain,
                    "webStreamData": {"defaultUri": f"https://{spec.domain}"},
                })
                state["web_stream"] = made.get("name")
                return {"google.ga4.streams.web": made["webStreamData"]["measurementId"]}

            p.add(Change("create", f"ga4.stream.web[{spec.domain}]", after, apply=create_web))
        _plan_enhanced_measurement(p, client, spec, state, raw)
    for kind, key in (("IOS_APP_DATA_STREAM", "ios"), ("ANDROID_APP_DATA_STREAM", "android")):
        app = next((s for s in streams if s.get("type") == kind), None)
        if app and _get(raw, f"google.ga4.streams.{key}") != app["name"]:
            p.add(Change("adopt", f"ga4.stream.{key}", app["name"], record={f"google.ga4.streams.{key}": app["name"]}))

    # --- 4. Retention ------------------------------------------------------------------------
    current = client.get(f"{GA4}/properties/{state['property']}/dataRetentionSettings").get("eventDataRetention") if known else None
    if current != g.retention:

        def set_retention() -> None:
            client.patch(f"{GA4}/properties/{state['property']}/dataRetentionSettings",
                         {"eventDataRetention": g.retention}, {"updateMask": "eventDataRetention"})

        p.add(Change("update" if current else "create", "ga4.retention", f"{current or 'default'} -> {g.retention}", apply=set_retention))
    else:
        p.add(Change("ok", "ga4.retention", g.retention))

    # --- 5. Key events -----------------------------------------------------------------------
    have = {k["eventName"] for k in client.list_all(f"{GA4}/properties/{state['property']}/keyEvents", "keyEvents")} if known else set()
    for event in spec.key_events:
        if event in have:
            p.add(Change("ok", f"ga4.key_event[{event}]"))
            continue

        def add_key(event: str = event) -> None:
            _create(client, f"{GA4}/properties/{state['property']}/keyEvents", {"eventName": event, "countingMethod": "ONCE_PER_EVENT"})

        p.add(Change("create", f"ga4.key_event[{event}]", after, apply=add_key))
    if not spec.activation_event:
        p.add(Change("manual", "ga4.key_event[activation]", "set conversions.activation.event"))

    # --- 6. Custom dimensions ----------------------------------------------------------------------
    dims = {(d["scope"], d["parameterName"]) for d in client.list_all(f"{GA4}/properties/{state['property']}/customDimensions", "customDimensions")} if known else set()
    for dim in g.dimensions:
        if (dim.scope, dim.parameter) in dims:
            p.add(Change("ok", f"ga4.dimension[{dim.scope.lower()}:{dim.parameter}]"))
            continue

        def add_dim(d=dim) -> None:
            _create(client, f"{GA4}/properties/{state['property']}/customDimensions",
                    {"parameterName": d.parameter, "displayName": d.parameter, "scope": d.scope})

        p.add(Change("create", f"ga4.dimension[{dim.scope.lower()}:{dim.parameter}]", after, apply=add_dim))

    # --- 7. Agent access ------------------------------------------------------------------------
    if g.agent and identity.email != g.agent and state["account"]:
        url = f"{GA4_ALPHA}/accounts/{state['account']}/accessBindings"
        try:
            bindings = client.list_all(url, "accessBindings")
        except ApiError:
            p.add(Change("manual", f"ga4.access[{g.agent}]", "GA4 Admin -> Account access management -> add as Administrator"))
        else:
            if any(b.get("user") == g.agent for b in bindings):
                p.add(Change("ok", f"ga4.access[{g.agent}]"))
            else:
                p.add(Change("create", f"ga4.access[{g.agent}]", "Administrator on the GA4 account",
                             apply=lambda: client.post(url, {"user": g.agent, "roles": ["predefinedRoles/admin"]}) and None))

    # --- 8. BigQuery export (GA4 Admin v1alpha bigQueryLinks) ------------------------------------------
    _plan_bigquery(p, client, g, state, raw, known, after)

    # --- 9. Links with no write API ------------------------------------------------------------------
    # AdMob has no link endpoint (and its API does not accept service accounts).
    if (_get(raw, "ads.admob.ios_app") or _get(raw, "ads.admob.android_app")) and _get(raw, "ads.admob.firebase_linked") is not True:
        p.add(Change("manual", "admob.firebase_link", f"AdMob -> each app -> App settings -> link Firebase {g.project}; then set ads.admob.firebase_linked: true"))
    return p


# google.ga4.enhanced_measurement key -> GA4 EnhancedMeasurementSettings field
ENHANCED_MEASUREMENT = {
    "scrolls": "scrollsEnabled", "outbound_clicks": "outboundClicksEnabled", "site_search": "siteSearchEnabled",
    "video_engagement": "videoEngagementEnabled", "file_downloads": "fileDownloadsEnabled",
    "page_changes": "pageChangesEnabled", "form_interactions": "formInteractionsEnabled",
}


STREAM_ENABLED = "streamEnabled"  # the stream's master switch for enhanced measurement


def _plan_enhanced_measurement(p: Plan, client: Client, spec: Spec, state: dict[str, Any], raw: dict[str, Any]) -> None:
    """google.ga4.enhanced_measurement sets the web stream's automatic events. A stream made through
    the Admin API has every event on but the master switch (streamEnabled) off, so nothing is
    collected (live); events left on can collect raw URLs and form input a site may promise not to.
    The switch is on when any event is asked for, off when none is."""
    wanted = {ENHANCED_MEASUREMENT[k]: bool(v) for k, v in (_get(raw, "google.ga4.enhanced_measurement") or {}).items()}
    if not wanted:
        return
    wanted[STREAM_ENABLED] = any(wanted.values())
    if state.get("web_stream"):
        current = client.get(f"{GA4_ALPHA}/{state['web_stream']}/enhancedMeasurementSettings")
        # The JSON leaves out a field that is off (proto3 default), so absent means false.
        diff = {f: v for f, v in wanted.items() if bool(current.get(f, False)) is not v}
    else:
        diff = dict(wanted)  # a new stream starts with GA4's defaults; set everything asked for
    label = f"ga4.enhanced_measurement[{spec.domain}]"
    if not diff:
        p.add(Change("ok", label))
        return
    names = {v: k for k, v in ENHANCED_MEASUREMENT.items()} | {STREAM_ENABLED: "enhanced measurement"}
    order = sorted(diff, key=lambda f: (f != STREAM_ENABLED, f))  # the switch first
    detail = ", ".join(f"{names[f]} {'on' if diff[f] else 'off'}" for f in order)

    def apply() -> None:
        if not state.get("web_stream"):
            raise ApiError("PATCH", "enhancedMeasurementSettings", 400, f"no web stream for {spec.domain} to configure")
        client.patch(f"{GA4_ALPHA}/{state['web_stream']}/enhancedMeasurementSettings", diff, {"updateMask": ",".join(sorted(diff))})

    p.add(Change("update", label, detail + ("" if state.get("web_stream") else ", after the web stream is created"), apply=apply))


def _plan_firebase_name(p: Plan, client: Client, spec: Spec) -> None:
    """The Firebase project's display name follows product.name, as the GCP project's does
    (Terraform). Firebase keeps its own copy, taken from the GCP name when Firebase was added."""
    project = spec.google.project
    try:
        current = client.get(f"{FIREBASE}/projects/{project}").get("displayName", "")
    except ApiError as e:
        if e.status in (403, 404):  # Firebase is added later in this apply
            return
        raise
    wanted = project_display_name(spec.name, spec.slug)
    if current == wanted:
        return

    def rename() -> None:
        client.patch(f"{FIREBASE}/projects/{project}", {"displayName": wanted}, params={"updateMask": "displayName"})

    p.add(Change("update", f"firebase.project[{project}].name", f"{current} -> {wanted}", apply=rename))


def _create(client: Client, url: str, body: dict) -> None:
    """POST that reads 409 ALREADY_EXISTS as done: linking Firebase makes GA4 add default key
    events (first_open, purchase, ...) between plan and apply."""
    try:
        client.post(url, body)
    except ApiError as e:
        if e.status != 409:
            raise


def _plan_bigquery(p: Plan, client: Client, g, state: dict[str, Any], raw: dict[str, Any], known: bool, after: str) -> None:
    """google.ga4.bigquery_export: true keeps a daily export to the product's own project.

    GA4 then grants firebase-measurement@system.gserviceaccount.com on that project, which an
    organisation's domain-restricted sharing policy can refuse; apply surfaces that error.
    """
    if _get(raw, "google.ga4.bigquery_export") is not True or not g.project:
        return
    url = f"{GA4_ALPHA}/properties/{state['property']}/bigQueryLinks"
    links = client.list_all(url, "bigqueryLinks") if known else []
    if links:
        # Links name the project by number; the product project may not exist yet.
        names = {f"projects/{g.project}"}
        try:
            names.add(client.get(f"{CRM}/projects/{g.project}")["name"])
        except ApiError as e:
            if e.status not in (403, 404):
                raise
        mine = next((x for x in links if x.get("project") in names), None)
        if mine:
            p.add(Change("ok", "ga4.bigquery_link", f"{mine['project']}, daily={mine.get('dailyExportEnabled')}"))
        else:
            p.add(Change("conflict", "ga4.bigquery_link",
                         f"property exports to {links[0].get('project')}, manifest wants {g.project}"))
        return
    location = str(_get(raw, "google.ga4.bigquery_location") or "US")

    def link() -> None:
        client.post(f"{GA4_ALPHA}/properties/{state['property']}/bigQueryLinks", {
            "project": f"projects/{g.project}", "datasetLocation": location,
            "dailyExportEnabled": True, "streamingExportEnabled": False,
            "freshDailyExportEnabled": False, "includeAdvertisingId": False,
        })

    detail = f"daily export to {g.project} ({location})" + (f", {after}" if after else "")
    p.add(Change("create", "ga4.bigquery_link", detail, apply=link))


def _get(data: Any, path: str) -> Any:
    node = data
    for part in path.split("."):
        if not isinstance(node, dict) or part not in node:
            return None
        node = node[part]
    return node
