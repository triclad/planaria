"""The product's GTM web container: find or create it, point its Google tag at the GA4
web stream, forward the site's dataLayer events to GA4, and publish when the workspace
changed. No Terraform provider covers GTM.

Desired state, from launch.yaml:

    google:
      gtm:
        account: accounts/<id>          # made once by a person; the agent is Administrator
        container_name: Acme            # optional: the web container to find or create (default: domain)
        page_parameters:                # sent by the Google tag and with every forwarded event
          content_group: page_section   # GA4 parameter: dataLayer key
        events:                         # dataLayer event: parameters forwarded to GA4
          cta_click: [target, location]

Each forwarded event becomes a Custom Event trigger "CE - <event>" and a GA4 event tag
"GA4 Event - <event>"; each dataLayer key a variable "DLV - <key>". Entities are matched
by these names, so a re-run updates them in place. Tags and triggers that are not in the
manifest are left alone (never deleted).
"""

from __future__ import annotations

import datetime as _dt
from typing import Any

from ..api import GTM, ApiError, Client
from ..plan import Change, Plan
from ..spec import Spec

SECTION = "GTM web container (launchkit)"
INIT_ALL_PAGES = "2147479573"  # built-in trigger "Initialization - All Pages"
GOOGLE_TAG = "googtag"
GA4_EVENT = "gaawe"
DESTINATION = "dest_ga"  # GTM adds one when a GA4 event tag names a measurement id

# GTM adds these Google tag settings (gtag_config) when a Google tag is created.
AUTO_EVENTS = "ogt_auto_events"   # automatic events; mirrors google.ga4.enhanced_measurement
USER_DATA = "ogt_1p_data_v2"      # user-provided data: auto-detects emails, phones and addresses on pages
AUTO_EVENT_KEYS = {"scrolls": "enableScroll", "outbound_clicks": "enableOutboundClick", "file_downloads": "enableDownload",
                   "page_changes": "enableHistoryEvents", "form_interactions": "enableForm", "video_engagement": "enableVideo"}


def desired_tag_settings(raw: dict[str, Any]) -> dict[str, dict[str, str]]:
    """gtag_config type -> {parameter key: "true"/"false"} the manifest asks for."""
    out: dict[str, dict[str, str]] = {}
    measurement = _get(raw, "google.ga4.enhanced_measurement") or {}
    auto = {AUTO_EVENT_KEYS[k]: str(bool(v)).lower() for k, v in measurement.items() if k in AUTO_EVENT_KEYS}
    if auto:
        out[AUTO_EVENTS] = auto
    user_data = _get(raw, "google.gtm.user_provided_data")
    if user_data is False:
        # The switch alone: with it off, GTM keeps no other key (live, it drops them on save).
        out[USER_DATA] = {"isEnabled": "false"}
    elif user_data is True:
        out[USER_DATA] = {"isEnabled": "true"}
    return out


def _with_values(config: dict, values: dict[str, str]) -> list[dict]:
    """The config's parameters with values set; keys it lacks are added as booleans."""
    params = [dict(p) for p in config.get("parameter", [])]
    seen = set()
    for p in params:
        if p.get("key") in values:
            p["value"] = values[p["key"]]
            seen.add(p["key"])
    params += [{"type": "boolean", "key": k, "value": v} for k, v in values.items() if k not in seen]
    return params

def _duplicate_destinations(tags: list[dict], measurement: str) -> list[dict]:
    """GTM creates a dest_ga for the measurement id of each new GA4 event tag. Beside the Google
    tag for the same id it is a second config of that id, and create_version fails with a
    compiler error. Only these duplicates are removed; other tags are never deleted."""
    if not any(t.get("type") == GOOGLE_TAG and _tag_id(t) == measurement for t in tags):
        return []
    return [t for t in tags if t.get("type") == DESTINATION and _param(t, "destinationId") == measurement]


def _get(data: Any, path: str) -> Any:
    node = data
    for part in path.split("."):
        if not isinstance(node, dict) or part not in node:
            return None
        node = node[part]
    return node


def _param(tag: dict, key: str) -> Any:
    for p in tag.get("parameter", []):
        if p.get("key") == key:
            return p.get("value") if "value" in p else p.get("list")
    return None


def _tag_id(tag: dict) -> str | None:
    return _param(tag, "tagId")


def _table(rows: list[tuple[str, str]]) -> list[dict]:
    """A GTM settings table: one map per (GA4 parameter, value) row."""
    return [{"type": "map", "map": [
        {"type": "template", "key": "parameter", "value": name},
        {"type": "template", "key": "parameterValue", "value": value},
    ]} for name, value in rows]


def _table_rows(value: Any) -> list[tuple[str, str]]:
    rows = []
    for m in value or []:
        kv = {x.get("key"): x.get("value") for x in m.get("map", [])}
        rows.append((kv.get("parameter"), kv.get("parameterValue")))
    return rows


def dlv(key: str) -> str:
    return f"DLV - {key}"


def _google_tag_body(measurement_id: str, page_parameters: dict[str, str] | None = None) -> dict:
    params = [{"type": "template", "key": "tagId", "value": measurement_id}]
    if page_parameters:
        params.append({"type": "list", "key": "configSettingsTable",
                       "list": _table([(k, f"{{{{{dlv(v)}}}}}") for k, v in page_parameters.items()])})
    return {"name": "Google tag (launchkit)", "type": GOOGLE_TAG, "parameter": params, "firingTriggerId": [INIT_ALL_PAGES]}


def _trigger_body(event: str) -> dict:
    return {"name": f"CE - {event}", "type": "customEvent", "customEventFilter": [{
        "type": "equals", "parameter": [
            {"type": "template", "key": "arg0", "value": "{{_event}}"},
            {"type": "template", "key": "arg1", "value": event},
        ]}]}


def _event_tag_body(event: str, params: list[str], measurement_id: str, trigger_id: str,
                    page_parameters: dict[str, str] | None = None) -> dict:
    """A GA4 event tag. Page parameters ride along: live, Google's tag for a web stream can send
    page_view with its own settings and drop the Google tag's configuration, so content_group set
    there only reaches events that carry it themselves."""
    rows = [(p, f"{{{{{dlv(p)}}}}}") for p in params]
    rows += [(k, f"{{{{{dlv(v)}}}}}") for k, v in (page_parameters or {}).items() if k not in params]
    parameter = [
        {"type": "template", "key": "eventName", "value": event},
        {"type": "template", "key": "measurementIdOverride", "value": measurement_id},
        {"type": "boolean", "key": "sendEcommerceData", "value": "false"},
    ]
    if rows:
        parameter.append({"type": "list", "key": "eventSettingsTable", "list": _table(rows)})
    return {"name": f"GA4 Event - {event}", "type": GA4_EVENT, "parameter": parameter, "firingTriggerId": [trigger_id]}


def _variable_body(key: str) -> dict:
    return {"name": dlv(key), "type": "v", "parameter": [
        {"type": "integer", "key": "dataLayerVersion", "value": "2"},
        {"type": "boolean", "key": "setDefaultValue", "value": "false"},
        {"type": "template", "key": "name", "value": key},
    ]}


def _create_version(client: Client, ws: str) -> dict:
    """Creates a container version from the workspace. When someone published another version
    meanwhile, GTM answers syncStatus.syncError: sync the workspace once and retry; a merge
    conflict is for a person to resolve in the GTM workspace."""
    body = {"name": f"launchkit {_dt.date.today().isoformat()}", "notes": "Published by launch apply"}
    for attempt in range(2):
        made = client.post(f"{GTM}/{ws}:create_version", body)
        if made.get("compilerError"):
            raise ApiError("POST", f"{ws}:create_version", 400, "GTM compiler error; open the workspace to see it")
        sync = made.get("syncStatus") or {}
        if made.get("containerVersion", {}).get("path") and not sync:
            return made["containerVersion"]
        if sync.get("mergeConflict"):
            break
        if attempt == 0:
            synced = client.post(f"{GTM}/{ws}:sync", {})
            if synced.get("mergeConflict") or (synced.get("syncStatus") or {}).get("mergeConflict"):
                break
    raise ApiError("POST", f"{ws}:create_version", 409,
                   "GTM workspace is out of sync with a newer container version and could not be merged; "
                   "open the workspace in Tag Manager, resolve the conflicts, then re-run launch apply")


def container_name(spec: Spec, raw: dict[str, Any]) -> str | None:
    """The web container's name: google.gtm.container_name, else the product's domain."""
    name = _get(raw, "google.gtm.container_name")
    return str(name) if name else spec.domain


def desired_forwarding(raw: dict[str, Any]) -> tuple[dict[str, list[str]], dict[str, str]]:
    """(events -> parameters, page parameter -> dataLayer key) from the manifest."""
    events = {str(k): [str(p) for p in (v or [])] for k, v in (_get(raw, "google.gtm.events") or {}).items()}
    from .. import analytics  # noqa: PLC0415

    contract, _ = analytics.parse(_get(raw, "analytics"), [])  # validated by Manifest.spec()
    for e in contract:
        if "web" in e.on and e.name not in events:
            events[e.name] = [p for p, _ in e.params]
    page = {str(k): str(v) for k, v in (_get(raw, "google.gtm.page_parameters") or {}).items()}
    return events, page


def plan(client: Client, spec: Spec, raw: dict[str, Any], web_stream_pending: bool = False) -> Plan:
    p = Plan(SECTION)
    if not spec.domain:
        return p
    account = spec.google.gtm_account
    if not account:
        p.add(Change("manual", "gtm.account", "create a GTM account once (tagmanager.google.com), add the launch agent "
                     "as Administrator, then set LAUNCH_GTM_ACCOUNT on the machine (or google.gtm.account)"))
        return p
    try:
        containers = client.list_all(f"{GTM}/accounts/{account}/containers", "container", page_size=None)
    except ApiError as e:
        if e.status in (403, 404):
            p.add(Change("manual", f"gtm.account[{account}]", "not visible to the launch agent: Tag Manager -> Admin -> "
                         "User Management -> add it with account permission Administrator"))
            return p
        raise

    wanted = _get(raw, "google.gtm.web_container")
    wanted = None if (not wanted or str(wanted).startswith("TODO(")) else str(wanted)
    by_id = next((c for c in containers if c.get("publicId") == wanted), None) if wanted else None
    name = container_name(spec, raw)
    by_name = next((c for c in containers if c.get("name") == name and "web" in c.get("usageContext", [])), None)
    if wanted and not by_id:
        target = by_name["publicId"] if by_name else "a new container"
        p.add(Change("manual", f"gtm.container[{wanted}]", f"not in account {account}; to move the site to {target}, "
                     "remove google.gtm.web_container (launch apply records the new id) and update the site's GTM id"))
        return p
    state: dict[str, Any] = {"container": by_id or by_name, "triggers": {}}

    if state["container"]:
        public = state["container"]["publicId"]
        p.add(Change("adopt" if wanted != public else "ok", f"gtm.container[{name}]", public,
                     record={"google.gtm.web_container": public}))
        if by_id and by_id.get("name") != name:  # the domain or container_name changed: rename, keep the id

            def rename(container: dict = by_id) -> None:
                renamed = client.request("PUT", f"{GTM}/{container['path']}", {**container, "name": name})
                state["container"] = {**container, **renamed}

            p.add(Change("update", f"gtm.container[{public}].name", f"{by_id.get('name')} -> {name}", apply=rename))
    else:

        def create_container() -> dict[str, str]:
            made = client.post(f"{GTM}/accounts/{account}/containers", {"name": name, "usageContext": ["web"]})
            state["container"] = made
            return {"google.gtm.web_container": made["publicId"]}

        p.add(Change("create", f"gtm.container[{name}]", "web", apply=create_container))

    measurement = _get(raw, "google.ga4.streams.web")
    preview = False
    if not measurement:
        if not web_stream_pending:
            p.add(Change("manual", "gtm.google_tag", "needs google.ga4.streams.web (the GA4 web stream)"))
            return p
        # The web stream is created earlier in this apply, and apply plans GTM again once its
        # measurement id is recorded. Plan the rest now so `launch plan` shows every change.
        measurement, preview = "<GA4 web stream>", True

    def workspace() -> str:
        if "workspace" not in state:
            spaces = client.list_all(f"{GTM}/{state['container']['path']}/workspaces", "workspace", page_size=None)
            chosen = next((w for w in spaces if w.get("name") == "Default Workspace"), spaces[0] if spaces else None)
            if not chosen:
                raise ApiError("GET", f"{state['container']['path']}/workspaces", 404, "no workspace")
            state["workspace"] = chosen["path"]
        return state["workspace"]

    def listing(kind: str) -> list[dict]:
        return client.list_all(f"{GTM}/{workspace()}/{kind}s", kind, page_size=None) if state["container"] else []

    events, page = desired_forwarding(raw)
    tags = listing("tag")
    triggers = {t["name"]: t for t in listing("trigger")}
    variables = {v["name"] for v in listing("variable")}
    changed = False

    # --- dataLayer variables ----------------------------------------------------------------
    keys = sorted({k for ps in events.values() for k in ps} | set(page.values()))
    for key in keys:
        if dlv(key) in variables:
            continue
        changed = True
        p.add(Change("create", f"gtm.variable[{dlv(key)}]",
                     apply=lambda key=key: client.post(f"{GTM}/{workspace()}/variables", _variable_body(key)) and None))

    # --- Google tag ---------------------------------------------------------------------------
    google_tags = [t for t in tags if t.get("type") == GOOGLE_TAG]
    body = _google_tag_body(measurement, page)
    wanted_config = _table_rows(_param(body, "configSettingsTable"))
    current = next((t for t in google_tags if _tag_id(t) == measurement), None)
    if current and _table_rows(_param(current, "configSettingsTable")) == wanted_config:
        p.add(Change("ok", "gtm.google_tag", measurement))
    elif current or google_tags:
        stale = current or google_tags[0]
        changed = True
        what = "page parameters" if current else f"{_tag_id(stale)} -> {measurement}"
        p.add(Change("update", "gtm.google_tag", what,
                     apply=lambda: client.request("PUT", f"{GTM}/{stale['path']}", body={**stale, **body}) and None))
    else:
        changed = True
        p.add(Change("create", "gtm.google_tag", f"{measurement}, Initialization - All Pages",
                     apply=lambda: client.post(f"{GTM}/{workspace()}/tags", body) and None))

    # --- Google tag settings (automatic events, user-provided data) -------------------------------------
    settings = desired_tag_settings(raw)
    if settings:
        configs = client.list_all(f"{GTM}/{workspace()}/gtag_config", "gtagConfig", page_size=None) if state["container"] else []
        by_type = {c.get("type"): c for c in configs}
        drift = {t: v for t, v in settings.items()
                 if t not in by_type or _with_values(by_type[t], v) != by_type[t].get("parameter", [])}
        if drift:
            changed = True

            def set_settings(drift=drift) -> None:
                # Re-read: GTM may have added these settings with the Google tag earlier in this apply,
                # or not at all (live, it does either); the missing ones are created.
                current = {c.get("type"): c for c in
                           client.list_all(f"{GTM}/{workspace()}/gtag_config", "gtagConfig", page_size=None)}
                for kind, values in drift.items():
                    config = current.get(kind)
                    if config is None:
                        client.post(f"{GTM}/{workspace()}/gtag_config", {"type": kind, "parameter": _with_values({}, values)})
                    elif _with_values(config, values) != config.get("parameter", []):
                        client.request("PUT", f"{GTM}/{config['path']}", body={**config, "parameter": _with_values(config, values)})

            what = ", ".join(("automatic events" if t == AUTO_EVENTS else "user-provided data off" if settings[t].get("isEnabled") == "false"
                              else "user-provided data on") for t in sorted(drift))
            p.add(Change("update", "gtm.google_tag_settings", what, apply=set_settings))
        else:
            p.add(Change("ok", "gtm.google_tag_settings"))

    # --- Forwarded events ------------------------------------------------------------------------
    by_tag_name = {t["name"]: t for t in tags}
    for event, params in events.items():
        trigger = triggers.get(f"CE - {event}")
        if trigger:
            state["triggers"][event] = trigger["triggerId"]
        else:
            changed = True

            def make_trigger(event=event) -> None:
                state["triggers"][event] = client.post(f"{GTM}/{workspace()}/triggers", _trigger_body(event))["triggerId"]

            p.add(Change("create", f"gtm.trigger[CE - {event}]", apply=make_trigger))

        tag = by_tag_name.get(f"GA4 Event - {event}")
        if tag and trigger:
            want = _event_tag_body(event, params, measurement, trigger["triggerId"], page)
            same = (_param(tag, "measurementIdOverride") == measurement
                    and _table_rows(_param(tag, "eventSettingsTable")) == _table_rows(_param(want, "eventSettingsTable"))
                    and tag.get("firingTriggerId") == want["firingTriggerId"])
            if same:
                p.add(Change("ok", f"gtm.tag[GA4 Event - {event}]"))
                continue
            changed = True
            p.add(Change("update", f"gtm.tag[GA4 Event - {event}]", ", ".join(params) or "no parameters",
                         apply=lambda tag=tag, want=want: client.request("PUT", f"{GTM}/{tag['path']}", body={**tag, **want}) and None))
        else:
            changed = True

            def make_tag(event=event, params=params, tag=tag) -> None:
                want = _event_tag_body(event, params, measurement, state["triggers"][event], page)
                if tag:  # tag existed without its trigger: repoint it
                    client.request("PUT", f"{GTM}/{tag['path']}", body={**tag, **want})
                else:
                    client.post(f"{GTM}/{workspace()}/tags", want)

            p.add(Change("create", f"gtm.tag[GA4 Event - {event}]", ", ".join(params) or "no parameters", apply=make_tag))

    # --- Duplicate destinations GTM added earlier (publishing removes them too) --------------------
    dupes = _duplicate_destinations(tags, measurement)
    if dupes:
        changed = True
        p.add(Change("update", "gtm.destination", f"remove {len(dupes)} auto-created duplicate of the Google tag {measurement}"))

    # --- Publish ------------------------------------------------------------------------------------
    pending_ws = bool(state["container"]) and bool(client.get(f"{GTM}/{workspace()}/status").get("workspaceChange"))
    if changed or pending_ws:

        def publish() -> None:
            for dupe in _duplicate_destinations(listing("tag"), measurement):
                client.request("DELETE", f"{GTM}/{dupe['path']}")
            version = _create_version(client, workspace())
            client.post(f"{GTM}/{version['path']}:publish", {})

        p.add(Change("update", "gtm.publish", "new container version", apply=publish))
    if preview:
        for c in p.changes:
            if c.resource != f"gtm.container[{name}]":
                c.apply = None  # display only: apply re-plans with the real measurement id
    return p
