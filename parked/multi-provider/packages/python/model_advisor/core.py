"""Model suggestion algorithm. Mirrors packages/ts/src/index.ts."""

from __future__ import annotations

import functools
import json
import math
import os
import re
from importlib import resources
from typing import Any, Callable, Iterable

PLATFORMS: tuple[str, ...] = ("anthropic", "openai", "bedrock")
CAPABILITIES: tuple[str, ...] = ("vision", "tools", "structuredOutput", "extendedReasoning")
PREFERENCES: tuple[str, ...] = ("cost", "quality", "balanced")
#: Name of the per-project calibration file.
CONFIG_FILE = ".model-advisor.json"


class InvalidRequestError(ValueError):
    """The request itself is malformed (unknown task type, platform and so on)."""


class NoModelError(Exception):
    """The request is valid but no catalog model satisfies it."""

    def __init__(self, stage: str, message: str) -> None:
        super().__init__(message)
        self.stage = stage


def _read_data(name: str) -> dict[str, Any]:
    text = (resources.files("model_advisor") / "data" / name).read_text(encoding="utf-8")
    return json.loads(text)


@functools.cache
def load_catalog() -> dict[str, Any]:
    return _read_data("catalog.json")


@functools.cache
def load_rules() -> dict[str, Any]:
    return _read_data("rules.json")


def format_number(value: float | int) -> str:
    """Format a number the way JavaScript does: 2 -> "2", 0.1 -> "0.1"."""
    if isinstance(value, float) and value.is_integer() and abs(value) < 1e21:
        return str(int(value))
    if isinstance(value, float):
        return repr(value)
    return str(value)


def _assert_one_of(label: str, value: Any, allowed: Iterable[str]) -> None:
    allowed = list(allowed)
    if not isinstance(value, str) or value not in allowed:
        raise InvalidRequestError(
            f'Unknown {label} "{value}". Expected one of: {", ".join(allowed)}.'
        )


def _is_non_negative_number(value: Any) -> bool:
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        return False
    try:
        return math.isfinite(value) and value >= 0
    except OverflowError:
        return False


_ARRAY_INDEX = re.compile(r"0|[1-9][0-9]*")


def js_keys(value: dict[str, Any]) -> list[str]:
    """Keys in the order JavaScript's Object.keys gives: array indices first, ascending."""
    indices = [k for k in value if _ARRAY_INDEX.fullmatch(k) and int(k) < 2**32 - 1]
    indices.sort(key=int)
    index_set = set(indices)
    return indices + [k for k in value if k not in index_set]


def _is_string_list(value: Any) -> bool:
    return isinstance(value, list) and all(isinstance(item, str) for item in value)


_CONSTRAINT_KEYS = ("minContext", "needs", "maxInputPricePerMTok")


def _check_constraints(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise InvalidRequestError("constraints must be an object.")
    for key in js_keys(raw):
        if key not in _CONSTRAINT_KEYS:
            raise InvalidRequestError(f'Unknown constraint "{key}".')
    if "needs" in raw:
        if not _is_string_list(raw["needs"]):
            raise InvalidRequestError("needs must be a list.")
        for need in raw["needs"]:
            _assert_one_of("capability", need, CAPABILITIES)
    if "minContext" in raw and not _is_non_negative_number(raw["minContext"]):
        raise InvalidRequestError("minContext must be a non-negative number.")
    if "maxInputPricePerMTok" in raw and not _is_non_negative_number(
        raw["maxInputPricePerMTok"]
    ):
        raise InvalidRequestError("maxInputPricePerMTok must be a non-negative number.")
    return raw


_CONFIG_KEYS = (
    "$schema",
    "version",
    "platforms",
    "prefer",
    "constraints",
    "exclude",
    "overrides",
    "classificationHints",
    "aliases",
)
_CONFIG_ERROR_PREFIX = "Invalid project config: "


def _validate_config_body(raw: Any, rules: dict[str, Any]) -> None:
    if not isinstance(raw, dict):
        raise InvalidRequestError("expected a JSON object.")
    for key in js_keys(raw):
        if key not in _CONFIG_KEYS:
            raise InvalidRequestError(f'unknown key "{key}".')
    if "platforms" in raw:
        platforms = raw["platforms"]
        if not _is_string_list(platforms) or len(platforms) == 0:
            raise InvalidRequestError("platforms must be a non-empty list.")
        for platform in platforms:
            _assert_one_of("platform", platform, PLATFORMS)
    if "prefer" in raw:
        prefer = raw["prefer"]
        if not isinstance(prefer, str):
            raise InvalidRequestError("prefer must be a string.")
        _assert_one_of("preference", prefer, PREFERENCES)
    if "constraints" in raw:
        _check_constraints(raw["constraints"])
    if "exclude" in raw and not _is_string_list(raw["exclude"]):
        raise InvalidRequestError("exclude must be a list of model ids.")
    if "classificationHints" in raw and not _is_string_list(raw["classificationHints"]):
        raise InvalidRequestError("classificationHints must be a list of strings.")
    if "aliases" in raw:
        aliases = raw["aliases"]
        if not (
            isinstance(aliases, dict) and all(isinstance(v, str) for v in aliases.values())
        ):
            raise InvalidRequestError("aliases must map model ids to strings.")
    if "overrides" in raw:
        overrides = raw["overrides"]
        if not isinstance(overrides, dict):
            raise InvalidRequestError("overrides must be an object.")
        for task in js_keys(overrides):
            levels = overrides[task]
            _assert_one_of("task type", task, rules["taskTypes"].keys())
            if not isinstance(levels, dict):
                raise InvalidRequestError(f"overrides.{task} must be an object.")
            for level in js_keys(levels):
                cell = levels[level]
                _assert_one_of("complexity", level, rules["complexityLevels"])
                where = f"overrides.{task}.{level}"
                if not isinstance(cell, dict):
                    raise InvalidRequestError(f"{where} must be an object.")
                for key in js_keys(cell):
                    if key != "minTier" and key != "needs":
                        raise InvalidRequestError(f'{where} has unknown key "{key}".')
                if "minTier" in cell:
                    min_tier = cell["minTier"]
                    if not isinstance(min_tier, str):
                        raise InvalidRequestError(f"{where}.minTier must be a string.")
                    _assert_one_of("tier", min_tier, rules["tierOrder"])
                if "needs" in cell:
                    if not _is_string_list(cell["needs"]):
                        raise InvalidRequestError(f"{where}.needs must be a list.")
                    for need in cell["needs"]:
                        _assert_one_of("capability", need, CAPABILITIES)


def validate_project_config(
    raw: Any, rules: dict[str, Any] | None = None
) -> dict[str, Any]:
    """Check a parsed project config and return it. Raises InvalidRequestError when malformed."""
    rules = rules if rules is not None else load_rules()
    try:
        _validate_config_body(raw, rules)
    except InvalidRequestError as error:
        raise InvalidRequestError(_CONFIG_ERROR_PREFIX + str(error)) from None
    return raw


def _reject_constant(name: str) -> Any:
    raise ValueError(f"invalid JSON constant {name}")


def load_project_config(path: str, rules: dict[str, Any] | None = None) -> dict[str, Any]:
    """Read and validate a project config file."""
    rules = rules if rules is not None else load_rules()
    with open(path, encoding="utf-8", errors="replace") as handle:
        text = handle.read()
    try:
        raw = json.loads(text, parse_constant=_reject_constant)
    except ValueError:
        raise InvalidRequestError(f"{_CONFIG_ERROR_PREFIX}{path} is not valid JSON.") from None
    return validate_project_config(raw, rules)


def _node_dirname(path: str) -> str:
    stripped = path.rstrip("/") if path.strip("/") else path
    parent = os.path.dirname(stripped)
    return parent if parent else "."


def _node_join(directory: str, name: str) -> str:
    joined = os.path.normpath(os.path.join(directory, name)) if directory else name
    if joined.startswith("//"):
        joined = "/" + joined.lstrip("/")
    return joined


def find_project_config(start_dir: str | None = None) -> str | None:
    """Look for the config file in start_dir and each parent directory. Returns its path, if any."""
    directory = start_dir if start_dir is not None else os.getcwd()
    while True:
        candidate = _node_join(directory, CONFIG_FILE)
        if os.path.exists(candidate):
            return candidate
        parent = _node_dirname(directory)
        if parent == directory:
            return None
        directory = parent


def project_config_warnings(
    config: dict[str, Any], catalog: dict[str, Any] | None = None
) -> list[str]:
    """Non-fatal problems in a project config, such as ids that are not in the catalog."""
    catalog = catalog if catalog is not None else load_catalog()
    known = {model["id"] for model in catalog["models"]}
    warnings: list[str] = []
    for model_id in config.get("exclude") or []:
        if model_id not in known:
            warnings.append(f'exclude lists unknown model id "{model_id}".')
    for model_id in js_keys(config.get("aliases") or {}):
        if model_id not in known:
            warnings.append(f'aliases lists unknown model id "{model_id}".')
    return warnings


def suggest_model(
    task_type: str,
    complexity: str,
    platforms: list[str] | None = None,
    constraints: dict[str, Any] | None = None,
    prefer: str | None = None,
    *,
    catalog: dict[str, Any] | None = None,
    rules: dict[str, Any] | None = None,
    config: dict[str, Any] | None = None,
) -> dict[str, Any]:
    catalog = catalog if catalog is not None else load_catalog()
    rules = rules if rules is not None else load_rules()
    if config is not None:
        config = validate_project_config(config, rules)

    _assert_one_of("task type", task_type, rules["taskTypes"].keys())
    _assert_one_of("complexity", complexity, rules["complexityLevels"])

    if prefer is None:
        prefer = config.get("prefer") if config is not None else None
    if prefer is None:
        prefer = "balanced"
    _assert_one_of("preference", prefer, PREFERENCES)

    if platforms is None and config is not None:
        platforms = config.get("platforms")
    enabled: list[str] = []
    for platform in platforms if platforms is not None else PLATFORMS:
        _assert_one_of("platform", platform, PLATFORMS)
        if platform not in enabled:
            enabled.append(platform)
    if not enabled:
        raise InvalidRequestError("At least one platform is required.")

    if constraints is None:
        requested: dict[str, Any] = {}
    elif isinstance(constraints, dict):
        requested = _check_constraints(
            {k: v for k, v in constraints.items() if v is not None}
        )
    else:
        requested = _check_constraints(constraints)
    defaults: dict[str, Any] = (config.get("constraints") or {}) if config is not None else {}
    extra_needs = requested.get("needs", [])
    min_context = requested.get("minContext")
    if min_context is None:
        min_context = defaults.get("minContext")
    max_price = requested.get("maxInputPricePerMTok")
    if max_price is None:
        max_price = defaults.get("maxInputPricePerMTok")

    cell = dict(rules["taskTypes"][task_type][complexity])
    if config is not None:
        cell.update(((config.get("overrides") or {}).get(task_type) or {}).get(complexity) or {})
    needs: list[str] = []
    for need in [*cell["needs"], *defaults.get("needs", []), *extra_needs]:
        if need not in needs:
            needs.append(need)

    tier_order = rules["tierOrder"]

    def tier_index(tier: str) -> int:
        return tier_order.index(tier) if tier in tier_order else -1

    min_tier_index = tier_index(cell["minTier"])

    stages: list[tuple[str, str, Callable[[dict[str, Any]], bool]]] = []
    excluded = config.get("exclude", []) if config is not None else []
    if excluded:
        stages.append(
            (
                "excluded",
                "the project config excludes every catalog model",
                lambda m: m["id"] not in excluded,
            )
        )
    stages += [
        (
            "platforms",
            f"no catalog model is offered on {', '.join(enabled)}",
            lambda m: any(p in m["platforms"] for p in enabled),
        ),
        (
            "capabilities",
            f"no remaining model supports {', '.join(needs)}",
            lambda m: all(n in m["capabilities"] for n in needs),
        ),
        (
            "tier",
            f"no remaining model is {cell['minTier']} tier or above",
            lambda m: tier_index(m["tier"]) >= min_tier_index,
        ),
    ]
    if min_context is not None:
        stages.append(
            (
                "minContext",
                "no remaining model has a context window of at least "
                f"{format_number(min_context)} tokens",
                lambda m: m["contextWindow"] >= min_context,
            )
        )
    if max_price is not None:
        stages.append(
            (
                "maxInputPrice",
                f"no remaining model costs ${format_number(max_price)} or less "
                "per million input tokens",
                lambda m: m["inputPricePerMTok"] <= max_price,
            )
        )

    candidates: list[dict[str, Any]] = list(catalog["models"])
    for stage, detail, keep in stages:
        candidates = [m for m in candidates if keep(m)]
        if not candidates:
            raise NoModelError(
                stage,
                f"No model qualifies for {task_type} at {complexity} complexity: {detail}.",
            )

    sort_keys: dict[str, Callable[[dict[str, Any]], tuple]] = {
        "cost": lambda m: (m["inputPricePerMTok"], m["outputPricePerMTok"], m["id"]),
        "balanced": lambda m: (
            tier_index(m["tier"]),
            m["inputPricePerMTok"],
            m["outputPricePerMTok"],
            m["id"],
        ),
        "quality": lambda m: (
            -tier_index(m["tier"]),
            -m["inputPricePerMTok"],
            -m["outputPricePerMTok"],
            m["id"],
        ),
    }
    ranked = sorted(candidates, key=sort_keys[prefer])

    def to_suggestion(model: dict[str, Any]) -> dict[str, Any]:
        offered = {p: model["platforms"][p] for p in enabled if p in model["platforms"]}
        platform = next(p for p in enabled if p in offered)
        suggestion: dict[str, Any] = {
            "id": model["id"],
            "name": model["name"],
            "vendor": model["vendor"],
            "tier": model["tier"],
            "platform": platform,
            "modelId": offered[platform],
            "platforms": offered,
            "inputPricePerMTok": model["inputPricePerMTok"],
            "outputPricePerMTok": model["outputPricePerMTok"],
            "contextWindow": model["contextWindow"],
        }
        if "notes" in model:
            suggestion["notes"] = model["notes"]
        return suggestion

    pick = to_suggestion(ranked[0])
    preference_text = {
        "cost": "cheapest qualifying model",
        "balanced": "lowest qualifying tier, then lowest price",
        "quality": "highest tier, then highest price",
    }
    needs_text = f" with {', '.join(needs)}." if needs else "."
    reasons = [
        f"{task_type} at {complexity} complexity needs at least a {cell['minTier']}-tier model"
        + needs_text,
        f"{len(candidates)} of {len(catalog['models'])} catalog models qualify on "
        f"{', '.join(enabled)}.",
        f'Preference "{prefer}": {preference_text[prefer]}.',
    ]
    if config is not None:
        reasons.append("Project config applied.")
    reasons.append(
        f"Picked {pick['name']} ({pick['tier']} tier, "
        f"${format_number(pick['inputPricePerMTok'])} in / "
        f"${format_number(pick['outputPricePerMTok'])} out per million tokens)."
    )

    return {
        "pick": pick,
        "alternatives": [to_suggestion(m) for m in ranked[1:3]],
        "requirement": {"minTier": cell["minTier"], "needs": needs},
        "reasons": reasons,
    }
