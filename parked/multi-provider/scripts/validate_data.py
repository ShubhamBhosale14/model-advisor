#!/usr/bin/env python3
"""Validate data/catalog.json and data/rules.json against their schemas and routing rules.

Run from the repo root or any other directory:
    uv run --with jsonschema python scripts/validate_data.py
"""

import json
import os
import sys
from datetime import date
from pathlib import Path

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
CATALOG_LABEL = "data/catalog.json"
RULES_LABEL = "data/rules.json"
PLATFORMS = ("anthropic", "openai", "bedrock")
MAX_AGE_DAYS = 60


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def json_path(error):
    text = "$"
    for part in error.absolute_path:
        text += f"[{part}]" if isinstance(part, int) else f".{part}"
    return text


def check_schema(label, data_file, schema_file, data, errors):
    validator = Draft202012Validator(
        load(schema_file), format_checker=Draft202012Validator.FORMAT_CHECKER
    )
    for error in validator.iter_errors(data):
        errors.append(f"{label}: {json_path(error)}: {error.message}")


def check_catalog_ids(raw_models, errors):
    seen = set()
    for index, model in enumerate(raw_models):
        if not isinstance(model, dict) or model.get("id") is None:
            continue
        model_id = model["id"]
        if model_id in seen:
            errors.append(f"{CATALOG_LABEL}: $.models[{index}].id: duplicate model id {model_id!r}")
        seen.add(model_id)


def check_coverage(rules, models, errors):
    tiers = rules.get("tierOrder", [])

    def rank(tier):
        return tiers.index(tier) if tier in tiers else -1

    for task, spec in rules.get("taskTypes", {}).items():
        for level in rules.get("complexityLevels", []):
            where = f"{RULES_LABEL}: $.taskTypes.{task}.{level}"
            cell = spec.get(level) if isinstance(spec, dict) else None
            if not isinstance(cell, dict):
                errors.append(f"{where}: missing cell")
                continue
            min_tier = cell.get("minTier")
            if rank(min_tier) < 0:
                errors.append(f"{where}.minTier: {min_tier!r} is not in tierOrder")
                continue
            needs = set(cell.get("needs", []))
            for platform in PLATFORMS:
                covered = any(
                    platform in m.get("platforms", {})
                    and rank(m.get("tier")) >= rank(min_tier)
                    and needs <= set(m.get("capabilities", []))
                    for m in models
                )
                if not covered:
                    errors.append(
                        f"{where}: no catalog model on {platform} with tier of at least "
                        f"{min_tier} and capabilities {sorted(needs)}"
                    )


def main():
    errors = []
    try:
        catalog = load(DATA / "catalog.json")
        rules = load(DATA / "rules.json")
    except (OSError, ValueError) as exc:
        print(f"ERROR: could not read data files: {exc}")
        return 1

    check_schema(CATALOG_LABEL, DATA / "catalog.json", DATA / "schema" / "catalog.schema.json", catalog, errors)
    check_schema(RULES_LABEL, DATA / "rules.json", DATA / "schema" / "rules.schema.json", rules, errors)

    raw_models = catalog.get("models", []) if isinstance(catalog, dict) else []
    models = [m for m in raw_models if isinstance(m, dict)]
    tasks = rules.get("taskTypes", {}) if isinstance(rules, dict) else {}
    check_catalog_ids(raw_models, errors)
    if isinstance(rules, dict):
        check_coverage(rules, models, errors)

    today = date.today()
    warnings = []
    for model in models:
        try:
            verified = date.fromisoformat(model["lastVerified"])
        except (KeyError, TypeError, ValueError):
            continue
        age = (today - verified).days
        if age > MAX_AGE_DAYS:
            warnings.append(
                f"model {model.get('id')} lastVerified {verified.isoformat()} is {age} days old "
                f"(limit {MAX_AGE_DAYS})"
            )

    for error in errors:
        print(f"ERROR: {error}")
    github = os.environ.get("GITHUB_ACTIONS") == "true"
    for message in warnings:
        if github:
            print(f"::warning file={CATALOG_LABEL}::{message}")
        else:
            print(f"WARNING: {message}")

    if errors:
        print(f"FAILED: {len(errors)} error(s)")
        return 1
    print(f"OK: {len(models)} models, {len(tasks)} task types")
    return 0


if __name__ == "__main__":
    sys.exit(main())
