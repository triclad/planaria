"""The site's own configuration: the GTM container id the pages load (google.gtm.site_config).

launch apply creates the container and records its id in launch.yaml; the site still has to load
it. With google.gtm.site_config: {file: _config.yml, key: analytics.gtm_id}, apply also writes the
id into that YAML file of the site (comments kept). Committing and deploying it stays the repo's job.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from ..plan import Change, Plan

SECTION = "Site configuration (launchkit)"


def _yaml(text: str):
    """A round-trip loader that writes the file back in its own style (indentation, quotes)."""
    from ruamel.yaml import YAML

    from ..spec import _indentation

    y = YAML()
    y.preserve_quotes = True
    y.width = 4096
    y.indent(**_indentation(text))
    return y


def _lookup(data: Any, key: str) -> Any:
    node = data
    for part in key.split("."):
        if not isinstance(node, dict) or part not in node:
            return None
        node = node[part]
    return node


def plan(spec, raw: dict[str, Any], base: Path) -> Plan:
    p = Plan(SECTION)
    target = spec.google.gtm_site_config
    if not target:
        return p
    file, key = target
    path = base / file
    resource = f"site.gtm_id[{file}: {key}]"
    if not path.exists():
        p.add(Change("conflict", resource, f"{path} does not exist; fix google.gtm.site_config"))
        return p
    public = ((raw.get("google") or {}).get("gtm") or {}).get("web_container")
    if not public:
        p.add(Change("create", resource, "the new container's id, once it is created"))
        return p
    data = _yaml(path.read_text(encoding="utf-8")).load(path.read_text(encoding="utf-8"))
    current = _lookup(data, key)
    if current == public:
        p.add(Change("ok", resource, public))
        return p

    def write() -> None:
        text = path.read_text(encoding="utf-8")
        yaml = _yaml(text)
        doc = yaml.load(text)
        node = doc
        *parents, leaf = key.split(".")
        for part in parents:
            if part not in node or node[part] is None:
                node[part] = {}
            node = node[part]
        node[leaf] = public
        with path.open("w", encoding="utf-8") as fh:
            yaml.dump(doc, fh)

    p.add(Change("update", resource, f"{current or '(empty)'} -> {public}; commit and deploy it", apply=write))
    return p
