"""Command line interface. Mirrors packages/ts/src/cli.ts."""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
from decimal import Decimal
from typing import Any, NoReturn

from .core import (
    CAPABILITIES,
    CONFIG_FILE,
    PLATFORMS,
    PREFERENCES,
    InvalidRequestError,
    NoModelError,
    find_project_config,
    format_number,
    js_keys,
    load_catalog,
    load_project_config,
    load_rules,
    project_config_warnings,
    suggest_model,
)


def usage() -> str:
    rules = load_rules()
    return "\n".join(
        [
            "Usage:",
            "  model-advisor suggest --task <type> --complexity <level> [options]",
            "  model-advisor list [--json]",
            "  model-advisor config [--json]",
            "",
            "Options for suggest:",
            f"  --task <type>            {', '.join(rules['taskTypes'].keys())}",
            f"  --complexity <level>     {', '.join(rules['complexityLevels'])}",
            f"  --platforms <a,b>        {', '.join(PLATFORMS)} (default: project config, then all)",
            f"  --prefer <mode>          {', '.join(PREFERENCES)} (default: project config, then balanced)",
            f"  --needs <a,b>            {', '.join(CAPABILITIES)}",
            "  --min-context <tokens>   minimum context window",
            "  --max-input-price <usd>  maximum input price per million tokens",
            "  --json                   print JSON",
            "",
            "Project config (suggest and config):",
            f"  {CONFIG_FILE} is read from the current directory or the nearest parent.",
            "  --config <path>          use this file instead",
            "  --no-config              ignore any project config",
        ]
    )


class _UsageError(Exception):
    pass


class _Parser(argparse.ArgumentParser):
    def error(self, message: str) -> NoReturn:
        raise _UsageError(message)


def _split_list(value: str | None) -> list[str] | None:
    if value is None:
        return None
    return [item for item in (part.strip() for part in value.split(",")) if item]


_DECIMAL = re.compile(r"[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?")


def _js_number(text: str) -> float | None:
    """Approximate JavaScript's Number(string). Returns None for NaN."""
    stripped = text.strip()
    if stripped == "":
        return 0.0
    lowered = stripped.lower()
    for prefix, base in (("0x", 16), ("0o", 8), ("0b", 2)):
        if lowered.startswith(prefix):
            try:
                return float(int(lowered[2:], base))
            except ValueError:
                return None
    if _DECIMAL.fullmatch(stripped):
        return float(stripped)
    if stripped in ("Infinity", "+Infinity"):
        return math.inf
    if stripped == "-Infinity":
        return -math.inf
    return None


def _parse_number(flag: str, value: str | None) -> float | None:
    if value is None:
        return None
    parsed = _js_number(value)
    if value.strip() == "" or parsed is None or not math.isfinite(parsed):
        raise InvalidRequestError(f'{flag} must be a number, got "{value}".')
    return parsed


def _describe(s: dict[str, Any]) -> str:
    return (
        f"{s['name']} [{s['tier']}] {s['platform']}: {s['modelId']} "
        f"(${format_number(s['inputPricePerMTok'])} in / "
        f"${format_number(s['outputPricePerMTok'])} out per MTok)"
    )


def _dump(value: Any) -> str:
    return json.dumps(value, indent=2, ensure_ascii=False)


def _js_number_text(value: int | float) -> str:
    """Format a number the way JSON.stringify does (null when not finite)."""
    if isinstance(value, int):
        if abs(value) <= 2**53:
            return str(value)
        try:
            value = float(value)
        except OverflowError:
            return "null"
    if not math.isfinite(value):
        return "null"
    if value == 0:
        return "0"
    sign = "-" if value < 0 else ""
    _, digits, exponent = Decimal(repr(abs(value))).as_tuple()
    digit_list = list(digits)
    while len(digit_list) > 1 and digit_list[-1] == 0:
        digit_list.pop()
        exponent += 1
    text = "".join(str(d) for d in digit_list)
    k = len(text)
    n = k + exponent
    if k <= n <= 21:
        body = text + "0" * (n - k)
    elif 0 < n <= 21:
        body = text[:n] + "." + text[n:]
    elif -6 < n <= 0:
        body = "0." + "0" * (-n) + text
    else:
        e = n - 1
        mantissa = text if k == 1 else text[0] + "." + text[1:]
        body = f"{mantissa}e{'+' if e >= 0 else '-'}{abs(e)}"
    return sign + body


def _js_stringify(value: Any, level: int = 0) -> str:
    """JSON.stringify(value, null, 2) for parsed JSON values."""
    if value is None:
        return "null"
    if value is True:
        return "true"
    if value is False:
        return "false"
    if isinstance(value, (int, float)):
        return _js_number_text(value)
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False)
    inner = "  " * (level + 1)
    outer = "  " * level
    if isinstance(value, list):
        if not value:
            return "[]"
        items = [inner + _js_stringify(item, level + 1) for item in value]
        return "[\n" + ",\n".join(items) + "\n" + outer + "]"
    if not value:
        return "{}"
    members = [
        f"{inner}{json.dumps(key, ensure_ascii=False)}: {_js_stringify(value[key], level + 1)}"
        for key in js_keys(value)
    ]
    return "{\n" + ",\n".join(members) + "\n" + outer + "}"


def _resolve_config(args: argparse.Namespace) -> tuple[str, dict[str, Any]] | None:
    if args.no_config:
        return None
    explicit = args.config
    if explicit is not None and not os.path.isfile(explicit):
        raise InvalidRequestError(f"Config file not found: {explicit}")
    path = explicit if explicit is not None else find_project_config()
    if path is None:
        return None
    return path, load_project_config(path)


def _run_suggest(args: argparse.Namespace) -> int:
    task = args.task
    complexity = args.complexity
    if task is None or complexity is None:
        raise InvalidRequestError("--task and --complexity are required.")

    constraints: dict[str, Any] = {}
    needs = _split_list(args.needs)
    if needs is not None:
        constraints["needs"] = needs
    min_context = _parse_number("--min-context", args.min_context)
    if min_context is not None:
        constraints["minContext"] = min_context
    max_price = _parse_number("--max-input-price", args.max_input_price)
    if max_price is not None:
        constraints["maxInputPricePerMTok"] = max_price

    platforms = _split_list(args.platforms)
    kwargs: dict[str, Any] = {}
    if platforms is not None:
        kwargs["platforms"] = platforms
    if args.prefer is not None:
        kwargs["prefer"] = args.prefer

    project = _resolve_config(args)
    if project is not None:
        kwargs["config"] = project[1]

    try:
        result = suggest_model(task, complexity, constraints=constraints, **kwargs)
    except NoModelError as error:
        if args.json:
            print(_dump({"error": {"stage": error.stage, "message": str(error)}}))
        else:
            print(str(error), file=sys.stderr)
        return 1

    if args.json:
        print(_dump(result))
    else:
        print(f"Pick:        {_describe(result['pick'])}")
        for alternative in result["alternatives"]:
            print(f"Alternative: {_describe(alternative)}")
        print("")
        for reason in result["reasons"]:
            print(f"- {reason}")
        if "notes" in result["pick"]:
            print(f"- Note: {result['pick']['notes']}")
    return 0


def _run_list(as_json: bool) -> int:
    catalog = load_catalog()
    if as_json:
        print(_dump(catalog))
        return 0
    for model in catalog["models"]:
        prices = f"${format_number(model['inputPricePerMTok'])} / ${format_number(model['outputPricePerMTok'])}"
        print(
            f"{model['id']:<22} {model['tier']:<7} "
            f"{prices:<16}"
            f" {', '.join(model['platforms'].keys()):<20} {', '.join(model['capabilities'])}"
        )
    return 0


def _run_config(args: argparse.Namespace) -> int:
    project = _resolve_config(args)
    warnings = project_config_warnings(project[1]) if project is not None else []
    if args.json:
        print(
            _js_stringify(
                {
                    "path": project[0] if project is not None else None,
                    "config": project[1] if project is not None else None,
                    "warnings": warnings,
                }
            )
        )
        return 0
    if project is None:
        print(f"No project config found ({CONFIG_FILE}). Built-in defaults apply.")
        return 0
    print(f"Project config: {project[0]}")
    print(_js_stringify(project[1]))
    for warning in warnings:
        print(f"Warning: {warning}")
    return 0


def _build_parser() -> argparse.ArgumentParser:
    parser = _Parser(prog="model-advisor", add_help=False, allow_abbrev=False)
    parser.add_argument("command", nargs="*")
    parser.add_argument("--task")
    parser.add_argument("--complexity")
    parser.add_argument("--platforms")
    parser.add_argument("--prefer")
    parser.add_argument("--needs")
    parser.add_argument("--min-context", dest="min_context")
    parser.add_argument("--max-input-price", dest="max_input_price")
    parser.add_argument("--config")
    parser.add_argument("--no-config", dest="no_config", action="store_true")
    parser.add_argument("--json", action="store_true")
    parser.add_argument("-h", "--help", action="store_true")
    return parser


def main(argv: list[str] | None = None) -> int:
    args_in = sys.argv[1:] if argv is None else argv
    try:
        try:
            args = _build_parser().parse_intermixed_args(args_in)
        except _UsageError as error:
            raise InvalidRequestError(str(error)) from None
        command = args.command[0] if args.command else None
        if args.help or command is None:
            print(usage())
            return 2 if command is None and not args.help else 0
        if command == "suggest":
            return _run_suggest(args)
        if command == "list":
            return _run_list(args.json)
        if command == "config":
            return _run_config(args)
        raise InvalidRequestError(f'Unknown command "{command}".')
    except InvalidRequestError as error:
        print(str(error), file=sys.stderr)
        print("", file=sys.stderr)
        print(usage(), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
