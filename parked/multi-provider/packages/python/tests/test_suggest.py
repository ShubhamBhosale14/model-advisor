import json
import os
from pathlib import Path

import pytest

from model_advisor import (
    CONFIG_FILE,
    InvalidRequestError,
    NoModelError,
    PLATFORMS,
    find_project_config,
    load_catalog,
    load_project_config,
    load_rules,
    project_config_warnings,
    suggest_model,
    validate_project_config,
)

FIXTURES = Path(__file__).resolve().parents[3] / "fixtures"


def fixture(name):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


CATALOG = fixture("catalog.json")
RULES = fixture("rules.json")
GOLDEN = fixture("cases.json")


def run_request(request, **options):
    return suggest_model(
        request["taskType"],
        request["complexity"],
        request.get("platforms"),
        request.get("constraints"),
        request.get("prefer"),
        **options,
    )


@pytest.mark.parametrize("golden", GOLDEN, ids=[g["name"] for g in GOLDEN])
def test_golden(golden):
    expect = golden["expect"]
    options = {"catalog": CATALOG, "rules": RULES}
    if "config" in golden:
        options["config"] = golden["config"]
    if "errorStage" in expect:
        with pytest.raises(NoModelError) as info:
            run_request(golden["request"], **options)
        assert info.value.stage == expect["errorStage"]
        return
    result = run_request(golden["request"], **options)
    assert result["pick"]["id"] == expect["pick"]
    assert result["pick"]["platform"] == expect["platform"]
    assert result["pick"]["modelId"] == expect["modelId"]
    assert [a["id"] for a in result["alternatives"]] == expect["alternatives"]
    if "alternativePlatforms" in expect:
        assert [a["platform"] for a in result["alternatives"]] == expect["alternativePlatforms"]


def test_bundled_data_resolves_every_task_type_and_complexity_on_every_platform():
    bundled_rules = load_rules()
    for task_type in bundled_rules["taskTypes"]:
        for complexity in bundled_rules["complexityLevels"]:
            for platform in PLATFORMS:
                label = f"{task_type}/{complexity}/{platform}"
                result = suggest_model(task_type, complexity, [platform])
                assert result["pick"]["platform"] == platform, label
                assert len(result["pick"]["modelId"]) > 0
                assert len(result["reasons"]) == 4


def test_bundled_catalog_ids_are_unique():
    ids = [model["id"] for model in load_catalog()["models"]]
    assert len(set(ids)) == len(ids)


def test_returned_platforms_map_only_contains_enabled_platforms():
    result = suggest_model("coding", "medium", ["bedrock"], catalog=CATALOG, rules=RULES)
    assert list(result["pick"]["platforms"].keys()) == ["bedrock"]


def test_reports_the_platform_and_capability_stages():
    anthropic_only = {
        "version": 1,
        "models": [m for m in CATALOG["models"] if "openai" not in m["platforms"]],
    }
    with pytest.raises(NoModelError) as info:
        suggest_model("coding", "low", ["openai"], catalog=anthropic_only, rules=RULES)
    assert info.value.stage == "platforms"

    no_vision = {
        "version": 1,
        "models": [m for m in CATALOG["models"] if "vision" not in m["capabilities"]],
    }
    with pytest.raises(NoModelError) as info:
        suggest_model("vision", "low", catalog=no_vision, rules=RULES)
    assert info.value.stage == "capabilities"
    assert "vision" in str(info.value)


@pytest.mark.parametrize(
    "kwargs",
    [
        {"task_type": "poetry", "complexity": "low"},
        {"task_type": "coding", "complexity": "extreme"},
        {"task_type": "coding", "complexity": "low", "platforms": []},
        {"task_type": "coding", "complexity": "low", "platforms": ["azure"]},
        {"task_type": "coding", "complexity": "low", "prefer": "fastest"},
        {"task_type": "coding", "complexity": "low", "constraints": {"needs": ["audio"]}},
        {"task_type": "coding", "complexity": "low", "constraints": {"minContext": -1}},
        {"task_type": "coding", "complexity": "low", "constraints": {"minContext": True}},
        {"task_type": "coding", "complexity": "low", "constraints": {"maxInputPricePerMTok": True}},
        {"task_type": "coding", "complexity": "low", "constraints": {"maxTokens": 5}},
    ],
)
def test_rejects_malformed_requests(kwargs):
    with pytest.raises(InvalidRequestError):
        suggest_model(catalog=CATALOG, rules=RULES, **kwargs)


def test_a_project_config_adds_a_reason_line():
    result = suggest_model(
        "coding", "low", catalog=CATALOG, rules=RULES, config={"prefer": "cost"}
    )
    assert len(result["reasons"]) == 5
    assert result["reasons"][3] == "Project config applied."


BAD_CONFIGS = [
    [],
    "bedrock",
    {"platform": ["bedrock"]},
    {"platforms": []},
    {"platforms": ["azure"]},
    {"platforms": "bedrock"},
    {"prefer": "fastest"},
    {"prefer": 1},
    {"constraints": {"minContext": "big"}},
    {"constraints": {"budget": 1}},
    {"constraints": {"needs": ["audio"]}},
    {"exclude": "alpha-small"},
    {"classificationHints": [1]},
    {"aliases": {"alpha-small": 1}},
    {"overrides": {"poetry": {"low": {"minTier": "small"}}}},
    {"overrides": {"coding": {"extreme": {"minTier": "small"}}}},
    {"overrides": {"coding": {"low": {"minTier": "huge"}}}},
    {"overrides": {"coding": {"low": {"needs": ["audio"]}}}},
    {"overrides": {"coding": {"low": {"tier": "small"}}}},
    {"overrides": {"coding": {"low": "large"}}},
]


@pytest.mark.parametrize("config", BAD_CONFIGS, ids=[json.dumps(c) for c in BAD_CONFIGS])
def test_rejects_malformed_project_configs(config):
    with pytest.raises(InvalidRequestError) as info:
        validate_project_config(config, RULES)
    assert str(info.value).startswith("Invalid project config: ")


def test_suggest_model_validates_the_config():
    with pytest.raises(InvalidRequestError):
        suggest_model("coding", "low", catalog=CATALOG, rules=RULES, config={"prefer": "x"})


def test_accepts_a_full_project_config():
    config = {
        "$schema": "../data/schema/project-config.schema.json",
        "version": 1,
        "platforms": ["bedrock", "anthropic"],
        "prefer": "balanced",
        "constraints": {"minContext": 100000, "maxInputPricePerMTok": 5, "needs": ["tools"]},
        "exclude": ["alpha-big"],
        "overrides": {"coding": {"medium": {"minTier": "large", "needs": []}}},
        "classificationHints": ["Anything under billing/ is high complexity."],
        "aliases": {"alpha-small": "small"},
    }
    assert validate_project_config(config, RULES) is config


def test_warns_about_ids_that_are_not_in_the_catalog():
    assert project_config_warnings(
        {
            "exclude": ["alpha-small", "ghost"],
            "aliases": {"beta-mid": "mid", "phantom": "x"},
        },
        CATALOG,
    ) == [
        'exclude lists unknown model id "ghost".',
        'aliases lists unknown model id "phantom".',
    ]


def test_finds_and_loads_the_nearest_project_config(tmp_path):
    root = Path(os.path.realpath(tmp_path))
    nested = root / "a" / "b"
    nested.mkdir(parents=True)
    assert find_project_config(str(nested)) is None
    path = str(root / CONFIG_FILE)
    (root / CONFIG_FILE).write_text(json.dumps({"platforms": ["openai"]}), encoding="utf-8")
    assert find_project_config(str(nested)) == path
    assert load_project_config(path) == {"platforms": ["openai"]}
    (root / CONFIG_FILE).write_text("{ not json", encoding="utf-8")
    with pytest.raises(InvalidRequestError, match="is not valid JSON"):
        load_project_config(path)
