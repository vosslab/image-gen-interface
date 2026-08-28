#!/usr/bin/env python3
"""Trusted-LAN server for the Nano Banana Image Studio frontend."""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import subprocess
import tempfile
import threading
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from email import policy
from email.parser import BytesParser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

SESSION_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}_[a-z0-9]+(?:-[a-z0-9]+)*$")
IMAGE_PATTERN = re.compile(r"^[0-9]{3}_[a-z0-9-]+\.(?:png|jpe?g|webp)$", re.IGNORECASE)
EXPECTED_MODEL = "fal-ai/nano-banana-pro"

MAX_REQUEST_BYTES = 12 * 1024 * 1024
MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_PROMPT_LENGTH = 5000
MAX_OUTPUT_COUNT = 4
# The Hermes image_generate tool maps shapes to exactly these FAL aspect
# ratios, so these are the only ratios this pipeline can deliver unmodified.
SHAPE_BY_ASPECT_RATIO = {
    "1:1": "square",
    "9:16": "portrait",
    "16:9": "landscape",
}
DOWNLOAD_TIMEOUT_SECONDS = 120
RUNNER_TIMEOUT_SECONDS = 300
CONTENT_TYPE_EXTENSIONS = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}


def log_server_error(method: str, path: str, error: Exception) -> None:
    """Write one structured error line to stderr for the systemd journal."""
    print(
        f"[image-studio] {method} {path} failed: {type(error).__name__}: {error}",
        file=sys.stderr,
        flush=True,
    )


def utc_now() -> str:
    """Return an ISO-8601 timestamp in UTC."""
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def safe_stem(prompt: str) -> str:
    """Create a short ASCII filename stem from a prompt."""
    words = re.findall(r"[a-z0-9]+", prompt.lower())[:7]
    return "-".join(words)[:72] or "generated-image"


def parse_multipart(content_type: str, body: bytes) -> tuple[dict[str, str], dict]:
    """Parse bounded multipart form data with the standard email parser."""
    if not content_type.lower().startswith("multipart/form-data"):
        raise ValueError("Generation requests must use multipart form data.")
    message = BytesParser(policy=policy.default).parsebytes(
        f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("ascii") + body
    )
    if not message.is_multipart():
        raise ValueError("The multipart request could not be parsed.")

    fields: dict[str, str] = {}
    files = {}
    for part in message.iter_parts():
        name = part.get_param("name", header="content-disposition")
        if not isinstance(name, str) or not name:
            continue
        raw_payload = part.get_payload(decode=True)
        payload = raw_payload if isinstance(raw_payload, bytes) else b""
        filename = part.get_filename()
        if filename is None:
            try:
                fields[name] = payload.decode(part.get_content_charset() or "utf-8")
            except UnicodeDecodeError as error:
                raise ValueError(f"Field {name} is not valid UTF-8.") from error
            continue
        files[name] = {
            "filename": Path(filename).name,
            "content_type": part.get_content_type(),
            "content": payload,
        }
    return fields, files


class ImageStudioApplication:
    """Owns generation, filesystem persistence, and Hermes compatibility checks."""

    def __init__(
        self,
        static_root: Path,
        gallery_root: Path,
        hermes_python: Path,
        hermes_root: Path,
        runner_path: Path,
    ) -> None:
        self.static_root = static_root.resolve()
        self.gallery_root = gallery_root.resolve()
        # Keep the virtualenv entry point: resolving its symlink selects the
        # bare uv interpreter and silently drops Hermes' site-packages.
        self.hermes_python = hermes_python.expanduser().absolute()
        self.hermes_root = hermes_root.resolve()
        self.runner_path = runner_path.resolve()
        self.generation_lock = threading.Lock()
        self.gallery_root.mkdir(parents=True, exist_ok=True)

    def verify_runtime(self) -> None:
        """Fail startup unless the built UI and expected Hermes tool are available."""
        required = [self.static_root / "index.html", self.runner_path, self.hermes_python]
        missing = [str(path) for path in required if not path.exists()]
        if missing:
            raise RuntimeError(f"Image Studio startup is missing: {', '.join(missing)}")
        completed = subprocess.run(
            [str(self.hermes_python), str(self.runner_path), "--check"],
            cwd=self.hermes_root,
            env=self.runner_environment(),
            check=False,
            capture_output=True,
            text=True,
            timeout=60,
        )
        if completed.returncode != 0:
            detail = completed.stderr.strip() or completed.stdout.strip()
            raise RuntimeError(f"Hermes image-tool compatibility check failed: {detail}")
        try:
            compatibility = json.loads(completed.stdout)
        except json.JSONDecodeError as error:
            raise RuntimeError(
                "Hermes image-tool compatibility check returned invalid JSON."
            ) from error
        if compatibility.get("model") != EXPECTED_MODEL:
            selected_model = compatibility.get("model") or "no image model"
            raise RuntimeError(
                f"Image Studio requires {EXPECTED_MODEL}; Hermes currently selects "
                f"{selected_model}."
            )

    def gallery_index(self) -> dict[str, list[str]]:
        """List valid session directories newest first."""
        entries = sorted(
            (
                path.name
                for path in self.gallery_root.iterdir()
                if path.is_dir() and SESSION_PATTERN.fullmatch(path.name)
            ),
            reverse=True,
        )
        return {"entries": entries}

    def session_index(self, session_name: str) -> dict[str, list[str]]:
        """List generated images and sidecars for one valid session."""
        session_path = self.session_path(session_name)
        if not session_path.is_dir():
            return {"entries": []}
        entries = sorted(
            path.name
            for path in session_path.iterdir()
            if path.is_file() and (IMAGE_PATTERN.fullmatch(path.name) or path.suffix == ".json")
        )
        return {"entries": entries}

    def session_path(self, session_name: str) -> Path:
        """Resolve a validated session directory below the gallery root."""
        if SESSION_PATTERN.fullmatch(session_name) is None:
            raise ValueError("The session name is not valid.")
        return self.gallery_root / session_name

    def generation_request(
        self,
        fields: dict[str, str],
        files: dict,
    ) -> list[dict]:
        """Generate requested images and persist them before returning records."""
        if not self.generation_lock.acquire(blocking=False):
            raise RuntimeError("Image Studio is already generating. Wait for it to finish.")
        try:
            return self._generate_locked(fields, files)
        finally:
            self.generation_lock.release()

    def _generate_locked(
        self,
        fields: dict[str, str],
        files: dict,
    ) -> list[dict]:
        request = self.validate_generation_fields(fields)
        session_path = self.session_path(request["sessionName"])
        session_path.mkdir(parents=True, exist_ok=True)
        reference_file = files.get("referenceFile")
        with tempfile.TemporaryDirectory(prefix="image-studio-") as temporary_directory:
            reference_path = self.resolve_reference(
                request.get("referenceImageUrl"),
                reference_file,
                Path(temporary_directory),
            )
            records = []
            for _index in range(request["outputCount"]):
                records.append(self.generate_one(request, session_path, reference_path))
        return records

    def validate_generation_fields(self, fields: dict[str, str]) -> dict:
        """Validate the browser-to-server generation contract."""
        session_name = fields.get("sessionName", "")
        if SESSION_PATTERN.fullmatch(session_name) is None:
            raise ValueError("Start or open a valid session first.")
        prompt = fields.get("prompt", "").strip()
        composed_prompt = fields.get("composedPrompt", "").strip()
        if not prompt or not composed_prompt:
            raise ValueError("Enter a prompt before generating an image.")
        if len(prompt) > MAX_PROMPT_LENGTH or len(composed_prompt) > MAX_PROMPT_LENGTH * 2:
            raise ValueError("The prompt is too long.")
        # shape is the Hermes tool's vocabulary (passed to the runner); aspectRatio is
        # the sidecar/display vocabulary. Require both and reject mismatched clients.
        shape = fields.get("shape", "")
        if shape not in {"square", "portrait", "landscape"}:
            raise ValueError("Choose square, portrait, or landscape.")
        aspect_ratio = fields.get("aspectRatio", "")
        if aspect_ratio not in SHAPE_BY_ASPECT_RATIO:
            raise ValueError("Choose a supported aspect ratio.")
        if shape != SHAPE_BY_ASPECT_RATIO[aspect_ratio]:
            raise ValueError("The image shape does not match its aspect ratio.")
        if fields.get("resolution", "1K") != "1K":
            raise ValueError("Nano Banana generation uses the fixed 1K tier.")
        try:
            output_count = int(fields.get("outputCount", ""))
        except ValueError as error:
            raise ValueError("Choose a valid output count.") from error
        if output_count < 1 or output_count > MAX_OUTPUT_COUNT:
            raise ValueError(f"Choose between 1 and {MAX_OUTPUT_COUNT} outputs.")
        return {
            "sessionName": session_name,
            "prompt": prompt,
            "negativePrompt": fields.get("negativePrompt", "").strip(),
            "composedPrompt": composed_prompt,
            "shape": shape,
            "resolution": "1K",
            "outputCount": output_count,
            "preset": fields.get("preset", "balanced"),
            "aspectRatio": aspect_ratio,
            "referenceImageUrl": fields.get("referenceImageUrl", "").strip() or None,
        }

    def resolve_reference(
        self,
        gallery_url: str | None,
        uploaded_file: dict | None,
        temporary_directory: Path,
    ) -> Path | None:
        """Resolve one upload or same-origin gallery image to a local path."""
        if gallery_url and uploaded_file:
            raise ValueError("Choose either an upload or a gallery reference, not both.")
        if gallery_url:
            parsed = urllib.parse.urlsplit(gallery_url)
            if parsed.scheme or parsed.netloc or not parsed.path.startswith("/gallery/"):
                raise ValueError("Gallery references must come from this Image Studio.")
            candidate = (self.gallery_root / parsed.path.removeprefix("/gallery/")).resolve()
            if self.gallery_root not in candidate.parents or not candidate.is_file():
                raise ValueError("The selected gallery reference is unavailable.")
            return candidate
        if uploaded_file:
            content = uploaded_file["content"]
            content_type = uploaded_file["content_type"]
            if content_type not in CONTENT_TYPE_EXTENSIONS:
                raise ValueError("Reference images must be PNG, JPEG, or WebP.")
            if len(content) > MAX_IMAGE_BYTES:
                raise ValueError("Reference images must be 10 MB or smaller.")
            destination = temporary_directory / f"reference{CONTENT_TYPE_EXTENSIONS[content_type]}"
            destination.write_bytes(content)
            return destination
        return None

    def generate_one(
        self,
        request: dict,
        session_path: Path,
        reference_path: Path | None,
    ) -> dict:
        """Run Hermes once, copy the hosted result, and write its sidecar."""
        arguments = {
            "prompt": request["composedPrompt"],
            "aspect_ratio": request["shape"],
        }
        if reference_path is not None:
            arguments["image_url"] = str(reference_path)
        result = self.run_hermes(arguments)
        image_url = result.get("image")
        if result.get("success") is not True or not isinstance(image_url, str):
            raise RuntimeError(str(result.get("error") or "Hermes did not return an image."))

        image_bytes, extension = self.download_image(image_url)
        sequence = self.next_sequence(session_path)
        base_name = f"{sequence:03d}_{safe_stem(request['prompt'])}"
        image_name = f"{base_name}{extension}"
        sidecar_name = f"{base_name}.json"
        image_path = session_path / image_name
        sidecar_path = session_path / sidecar_name
        created_at = utc_now()
        image_path.write_bytes(image_bytes)
        sidecar = {
            "prompt": request["prompt"],
            "negativePrompt": request["negativePrompt"] or None,
            "settings": {
                "aspectRatio": request["aspectRatio"],
                "resolution": request["resolution"],
                "outputCount": request["outputCount"],
                "preset": request["preset"],
            },
            "createdAt": created_at,
            "backendId": EXPECTED_MODEL,
            "sourceImageUrl": None if reference_path is None else "local-reference",
        }
        sidecar_path.write_text(json.dumps(sidecar, indent=2) + "\n", encoding="utf-8")
        session_name = request["sessionName"]
        return {
            "imageUrl": f"/gallery/{session_name}/{image_name}",
            "sidecarUrl": f"/gallery/{session_name}/{sidecar_name}",
            **sidecar,
        }

    def run_hermes(self, arguments: dict[str, object]) -> dict:
        """Invoke the narrow Hermes runner with a bounded timeout."""
        completed = subprocess.run(
            [str(self.hermes_python), str(self.runner_path)],
            cwd=self.hermes_root,
            env=self.runner_environment(),
            input=json.dumps(arguments),
            check=False,
            capture_output=True,
            text=True,
            timeout=RUNNER_TIMEOUT_SECONDS,
        )
        stdout = completed.stdout.strip()
        try:
            payload = json.loads(stdout)
        except json.JSONDecodeError as error:
            detail = completed.stderr.strip() or "Hermes returned no JSON response."
            raise RuntimeError(detail) from error
        if not isinstance(payload, dict):
            raise RuntimeError("Hermes returned an unexpected image payload.")
        return payload

    def runner_environment(self) -> dict[str, str]:
        """Build a subprocess environment with an explicit Hermes import root."""
        environment = os.environ.copy()
        environment["HERMES_ROOT"] = str(self.hermes_root)
        return environment

    def download_image(self, image_url: str) -> tuple[bytes, str]:
        """Download one bounded HTTPS image returned by Hermes."""
        parsed = urllib.parse.urlsplit(image_url)
        if parsed.scheme != "https" or not parsed.netloc:
            raise RuntimeError("Hermes returned an invalid hosted image URL.")
        request = urllib.request.Request(image_url, headers={"User-Agent": "ImageStudio/1.0"})
        try:
            # nosec B310: https scheme enforced above; this is a server-side
            # download of the provider-hosted result, never user-supplied input.
            with urllib.request.urlopen(request, timeout=DOWNLOAD_TIMEOUT_SECONDS) as response:  # nosec B310
                content_type = response.headers.get_content_type()
                extension = CONTENT_TYPE_EXTENSIONS.get(content_type)
                if extension is None:
                    raise RuntimeError("The hosted result was not a supported image type.")
                content = response.read(MAX_IMAGE_BYTES + 1)
        except urllib.error.URLError as error:
            raise RuntimeError(f"Could not save the hosted image: {error.reason}") from error
        if len(content) > MAX_IMAGE_BYTES:
            raise RuntimeError("The hosted image exceeded the 10 MB storage limit.")
        return content, extension

    @staticmethod
    def next_sequence(session_path: Path) -> int:
        """Return the next monotonic three-digit filename sequence."""
        existing = [
            int(match.group(1))
            for path in session_path.iterdir()
            if (match := re.match(r"^(\d{3})_", path.name)) is not None
        ]
        return max(existing, default=0) + 1


class ImageStudioHandler(BaseHTTPRequestHandler):
    """HTTP boundary for the Image Studio application."""

    server_version = "ImageStudio/1.0"

    @property
    def application(self) -> ImageStudioApplication:
        return self.server.application  # type: ignore[attr-defined,no-any-return]

    def do_GET(self) -> None:
        """Serve health, indexes, gallery files, and the built frontend."""
        path = urllib.parse.urlsplit(self.path).path
        if path == "/health":
            self.send_json({"status": "ok", "model": EXPECTED_MODEL})
            return
        try:
            if path == "/gallery/index.json":
                self.send_json(self.application.gallery_index())
                return
            session_match = re.fullmatch(r"/gallery/([^/]+)/index\.json", path)
            if session_match:
                self.send_json(self.application.session_index(session_match.group(1)))
                return
            if path.startswith("/gallery/"):
                self.serve_gallery_file(path)
                return
            self.serve_static_file(path)
        except ValueError as error:
            log_server_error(self.command, path, error)
            self.send_error_json(HTTPStatus.BAD_REQUEST, str(error))

    def do_POST(self) -> None:
        """Handle one trusted-LAN generation submission."""
        path = urllib.parse.urlsplit(self.path).path
        if path != "/api/generate":
            self.send_error_json(HTTPStatus.NOT_FOUND, "Not found.")
            return
        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_error_json(HTTPStatus.BAD_REQUEST, "Invalid Content-Length.")
            return
        if content_length <= 0 or content_length > MAX_REQUEST_BYTES:
            self.send_error_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "The request is too large.")
            return
        body = self.rfile.read(content_length)
        try:
            fields, files = parse_multipart(self.headers.get("Content-Type", ""), body)
            images = self.application.generation_request(fields, files)
            self.send_json({"images": images}, status=HTTPStatus.CREATED)
        except ValueError as error:
            log_server_error(self.command, path, error)
            self.send_error_json(HTTPStatus.BAD_REQUEST, str(error))
        except RuntimeError as error:
            status = HTTPStatus.TOO_MANY_REQUESTS if "already generating" in str(error) else HTTPStatus.BAD_GATEWAY
            log_server_error(self.command, path, error)
            self.send_error_json(status, str(error))
        except subprocess.TimeoutExpired as error:
            log_server_error(self.command, path, error)
            self.send_error_json(HTTPStatus.GATEWAY_TIMEOUT, "Nano Banana timed out. Try again.")

    def serve_gallery_file(self, request_path: str) -> None:
        """Serve a validated image or JSON sidecar below gallery_root."""
        relative = urllib.parse.unquote(request_path.removeprefix("/gallery/"))
        candidate = (self.application.gallery_root / relative).resolve()
        if self.application.gallery_root not in candidate.parents or not candidate.is_file():
            self.send_error_json(HTTPStatus.NOT_FOUND, "Gallery file not found.")
            return
        content_types = {
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".png": "image/png",
            ".webp": "image/webp",
            ".json": "application/json; charset=utf-8",
        }
        content_type = content_types.get(candidate.suffix.lower())
        if content_type is None:
            self.send_error_json(HTTPStatus.NOT_FOUND, "Gallery file not found.")
            return
        self.send_bytes(candidate.read_bytes(), content_type, cache_control="private, max-age=86400")

    def serve_static_file(self, request_path: str) -> None:
        """Serve the built frontend with an index fallback at root only."""
        relative = "index.html" if request_path == "/" else urllib.parse.unquote(request_path.lstrip("/"))
        candidate = (self.application.static_root / relative).resolve()
        if self.application.static_root not in candidate.parents and candidate != self.application.static_root:
            self.send_error_json(HTTPStatus.NOT_FOUND, "Not found.")
            return
        if not candidate.is_file():
            self.send_error_json(HTTPStatus.NOT_FOUND, "Not found.")
            return
        content_types = {
            ".html": "text/html; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".js": "text/javascript; charset=utf-8",
            ".svg": "image/svg+xml",
            ".png": "image/png",
            ".ico": "image/x-icon",
        }
        content_type = content_types.get(candidate.suffix.lower(), "application/octet-stream")
        self.send_bytes(candidate.read_bytes(), content_type, cache_control="no-cache")

    def send_json(self, payload: object, status: HTTPStatus = HTTPStatus.OK) -> None:
        """Send one JSON response with security headers."""
        body = json.dumps(payload, ensure_ascii=True).encode("utf-8")
        self.send_bytes(body, "application/json; charset=utf-8", status=status, cache_control="no-store")

    def send_error_json(self, status: HTTPStatus, message: str) -> None:
        """Send a stable JSON error shape without an HTML error page."""
        self.send_json({"error": message}, status=status)

    def send_bytes(
        self,
        body: bytes,
        content_type: str,
        status: HTTPStatus = HTTPStatus.OK,
        cache_control: str = "no-store",
    ) -> None:
        """Send bytes with common browser security headers."""
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache_control)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        )
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format: str, *arguments: object) -> None:
        """Use the default safe request log without authorization headers."""
        super().log_message(format, *arguments)


class ImageStudioServer(ThreadingHTTPServer):
    """Typed server state shared with request handlers."""

    daemon_threads = True

    def __init__(
        self,
        address: tuple[str, int],
        application: ImageStudioApplication,
    ) -> None:
        super().__init__(address, ImageStudioHandler)
        self.application = application


def parse_arguments() -> argparse.Namespace:
    """Parse deployment paths and listener settings."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default=os.getenv("IMAGE_STUDIO_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.getenv("IMAGE_STUDIO_PORT", "8083")))
    parser.add_argument("--static-root", type=Path, default=Path("dist"))
    parser.add_argument(
        "--gallery-root",
        type=Path,
        default=Path.home() / ".local/share/image-studio/gallery",
    )
    parser.add_argument(
        "--hermes-python",
        type=Path,
        default=Path.home() / ".hermes/hermes-agent/venv/bin/python",
    )
    parser.add_argument(
        "--hermes-root",
        type=Path,
        default=Path.home() / ".hermes/hermes-agent",
    )
    parser.add_argument("--runner", type=Path, default=Path("image_tool_runner.py"))
    return parser.parse_args()


def main() -> int:
    """Verify prerequisites, bind the server, and serve until interrupted."""
    arguments = parse_arguments()
    application = ImageStudioApplication(
        arguments.static_root,
        arguments.gallery_root,
        arguments.hermes_python,
        arguments.hermes_root,
        arguments.runner,
    )
    application.verify_runtime()
    server = ImageStudioServer((arguments.host, arguments.port), application)
    print(f"Image Studio listening on http://{arguments.host}:{arguments.port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
