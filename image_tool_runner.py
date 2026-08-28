#!/usr/bin/env python3
"""Invoke Hermes image generation without running an agent/chat turn."""

from __future__ import annotations

import importlib
import json
import os
import sys
from pathlib import Path

EXPECTED_TOOL = "image_generate"


def configure_import_path() -> None:
    """Add the explicitly selected Hermes checkout to Python's module path."""
    root_text = os.getenv("HERMES_ROOT", "")
    hermes_root = Path(root_text).expanduser().resolve() if root_text else None
    if hermes_root is None or not (hermes_root / "model_tools.py").is_file():
        raise RuntimeError("HERMES_ROOT must point to a Hermes Agent checkout.")
    sys.path.insert(0, str(hermes_root))


def image_tool_is_registered() -> bool:
    """Return whether this Hermes installation exposes image generation."""
    model_tools = importlib.import_module("model_tools")

    definitions = model_tools.get_tool_definitions(quiet_mode=True) or []
    names = {
        definition.get("function", {}).get("name")
        for definition in definitions
        if isinstance(definition, dict)
    }
    return EXPECTED_TOOL in names


def configured_image_model() -> str:
    """Return the image model selected in the active Hermes profile."""
    config_module = importlib.import_module("hermes_cli.config")
    config = config_module.load_config()
    image_config = config.get("image_gen", {}) if isinstance(config, dict) else {}
    model = image_config.get("model", "") if isinstance(image_config, dict) else ""
    return model if isinstance(model, str) else ""


def invoke_image_tool(arguments: dict[str, object]) -> dict[str, object]:
    """Dispatch one image-generation request through Hermes' tool registry."""
    model_tools = importlib.import_module("model_tools")

    raw_result = model_tools.handle_function_call(EXPECTED_TOOL, arguments)
    if not isinstance(raw_result, str):
        raise RuntimeError("Hermes image generation returned an unexpected result type.")
    parsed_result = json.loads(raw_result)
    if not isinstance(parsed_result, dict):
        raise RuntimeError("Hermes image generation returned an unexpected payload.")
    return parsed_result


def main() -> int:
    """Read one JSON request from stdin and write one JSON response to stdout."""
    configure_import_path()
    if len(sys.argv) == 2 and sys.argv[1] == "--check":
        registered = image_tool_is_registered()
        print(json.dumps({"imageGenerate": registered, "model": configured_image_model()}))
        return 0 if registered else 1

    try:
        payload = json.load(sys.stdin)
        if not isinstance(payload, dict):
            raise ValueError("The image tool request must be a JSON object.")
        if not image_tool_is_registered():
            raise RuntimeError("This Hermes installation does not expose image_generate.")
        result = invoke_image_tool(payload)
        print(json.dumps(result, ensure_ascii=True))
        return 0 if result.get("success") is True else 1
    except Exception as error:
        print(
            json.dumps(
                {
                    "success": False,
                    "image": None,
                    "error": str(error),
                    "error_type": type(error).__name__,
                },
                ensure_ascii=True,
            )
        )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
