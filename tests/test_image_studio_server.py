# Standard Library
import io
import json
import sys
import threading
import urllib.request
from pathlib import Path
from unittest import mock

# PIP3 modules
import pytest
from PIL import Image

# local repo modules
from image_studio_server import (
	EXPECTED_MODEL,
	ImageStudioApplication,
	ImageStudioServer,
	log_server_error,
	parse_multipart,
)


#============================================
def make_runner(path: Path, image_url: str) -> None:
	"""Write a deterministic Hermes-runner stand-in for server integration tests."""
	source = f'''import json
import sys

if len(sys.argv) == 2 and sys.argv[1] == "--check":
	print(json.dumps({{"imageGenerate": True, "model": {EXPECTED_MODEL!r}}}))
	raise SystemExit(0)

request = json.load(sys.stdin)
assert request["prompt"]
print(json.dumps({{"success": True, "image": {image_url!r}}}))
'''
	path.write_text(source, encoding="utf-8")


#============================================
def png_bytes(width: int, height: int) -> bytes:
	"""Return one deterministic RGB PNG for raw-save integration tests."""
	buffer = io.BytesIO()
	Image.new("RGB", (width, height), color=(24, 48, 72)).save(buffer, format="PNG")
	return buffer.getvalue()


#============================================
def test_parse_multipart_separates_fields_and_uploads() -> None:
	"""Parse text and binary fields from one bounded multipart request."""
	boundary = "image-studio-boundary"
	body = (
		f"--{boundary}\r\n"
		'Content-Disposition: form-data; name="prompt"\r\n\r\n'
		"A precise test image\r\n"
		f"--{boundary}\r\n"
		'Content-Disposition: form-data; name="referenceImage"; filename="reference.png"\r\n'
		"Content-Type: image/png\r\n\r\n"
	).encode("utf-8") + b"png-bytes\r\n" + f"--{boundary}--\r\n".encode("utf-8")

	fields, files = parse_multipart(f"multipart/form-data; boundary={boundary}", body)

	assert fields == {"prompt": "A precise test image"}
	assert files["referenceImage"]["filename"] == "reference.png"
	assert files["referenceImage"]["content_type"] == "image/png"
	assert files["referenceImage"]["content"] == b"png-bytes"


#============================================
def test_log_server_error_writes_one_journal_line(capsys: pytest.CaptureFixture[str]) -> None:
	"""Failed requests must leave a searchable error line in the journal."""
	log_server_error("POST", "/api/generate", ValueError("Enter a prompt before generating an image."))
	log_server_error("GET", "/gallery/bad name/index.json", ValueError("The session name is not valid."))
	error = capsys.readouterr().err
	assert "[image-studio] POST /api/generate failed: ValueError: Enter a prompt before generating an image." in error
	assert "[image-studio] GET /gallery/bad name/index.json failed: ValueError: The session name is not valid." in error


#============================================
def test_http_routes_require_no_authorization_header(tmp_path: Path) -> None:
	"""Expose the workspace, history, and paid route directly on the trusted LAN."""
	build_directory = tmp_path / "dist"
	build_directory.mkdir()
	(build_directory / "index.html").write_text("Image Studio", encoding="utf-8")
	application = ImageStudioApplication(
		static_root=build_directory,
		gallery_root=tmp_path / "sessions",
		hermes_python=Path(sys.executable),
		hermes_root=tmp_path,
		runner_path=tmp_path / "runner.py",
	)
	server = ImageStudioServer(("127.0.0.1", 0), application)
	thread = threading.Thread(target=server.serve_forever, daemon=True)
	thread.start()
	base_url = f"http://127.0.0.1:{server.server_port}"
	boundary = "image-studio-http-test"
	body = (
		f"--{boundary}\r\n"
		'Content-Disposition: form-data; name="prompt"\r\n\r\n'
		"A precise test image\r\n"
		f"--{boundary}--\r\n"
	).encode("utf-8")
	request = urllib.request.Request(
		f"{base_url}/api/generate",
		data=body,
		headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
		method="POST",
	)

	try:
		with urllib.request.urlopen(f"{base_url}/", timeout=5) as response:  # nosec B310
			assert response.status == 200
			assert response.read() == b"Image Studio"
		with urllib.request.urlopen(f"{base_url}/gallery/index.json", timeout=5) as response:  # nosec B310
			assert json.load(response) == {"entries": []}
		with mock.patch.object(application, "generation_request", return_value=[]):
			with urllib.request.urlopen(request, timeout=5) as response:  # nosec B310
				assert response.status == 201
				assert json.load(response) == {"images": []}
	finally:
		server.shutdown()
		server.server_close()
		thread.join(timeout=5)


#============================================
def test_application_checks_model_and_persists_generated_records(tmp_path: Path) -> None:
	"""Exercise startup compatibility, generation, sidecar, and gallery indexing."""
	build_directory = tmp_path / "dist"
	gallery_directory = tmp_path / "sessions"
	build_directory.mkdir()
	(build_directory / "index.html").write_text("Image Studio", encoding="utf-8")
	runner = tmp_path / "runner.py"
	make_runner(runner, "https://images.example.invalid/generated.png")

	application = ImageStudioApplication(
		static_root=build_directory,
		gallery_root=gallery_directory,
		hermes_python=Path(sys.executable),
		hermes_root=tmp_path,
		runner_path=runner,
	)
	application.verify_runtime()
	fields = {
		"sessionName": "2026-08-03_server-test",
		"prompt": "An understated studio workspace",
		"negativePrompt": "balloons",
		"composedPrompt": "An understated studio workspace. Avoid balloons.",
		"shape": "square",
		"aspectRatio": "1:1",
		"resolution": "1K",
		"preset": "balanced",
		"outputCount": "1",
	}
	with pytest.raises(ValueError, match="fixed 1K tier"):
		application.validate_generation_fields({**fields, "resolution": "2K"})

	with mock.patch.object(
		application,
		"download_image",
		return_value=(png_bytes(1024, 1024), ".png"),
	):
		records = application.generation_request(fields, {})

	assert len(records) == 1
	record = records[0]
	assert record["prompt"] == "An understated studio workspace"
	assert record["backendId"] == EXPECTED_MODEL
	image_name = Path(record["imageUrl"]).name
	image_file = gallery_directory / "2026-08-03_server-test" / image_name
	with Image.open(image_file) as generated:
		# Raw save: the stored pixels match the provider bytes exactly, with no
		# server-side resize or crop.
		assert generated.size == (1024, 1024)
	with image_file.with_suffix(".json").open("r", encoding="utf-8") as handle:
		sidecar = json.load(handle)
	assert sidecar["backendId"] == EXPECTED_MODEL
	assert sidecar["settings"] == {
		"aspectRatio": "1:1",
		"resolution": "1K",
		"outputCount": 1,
		"preset": "balanced",
	}
	assert application.gallery_index() == {"entries": ["2026-08-03_server-test"]}
	assert application.session_index("2026-08-03_server-test") == {
		"entries": sorted([image_file.name, image_file.with_suffix(".json").name])
	}


#============================================
def test_application_rejects_a_different_active_image_model(tmp_path: Path) -> None:
	"""Fail closed if the shared Hermes profile no longer selects Nano Banana Pro."""
	build_directory = tmp_path / "dist"
	build_directory.mkdir()
	(build_directory / "index.html").write_text("Image Studio", encoding="utf-8")
	runner = tmp_path / "runner.py"
	runner.write_text(
		'import json\nprint(json.dumps({"imageGenerate": True, "model": "another-model"}))\n',
		encoding="utf-8",
	)

	application = ImageStudioApplication(
		static_root=build_directory,
		gallery_root=tmp_path / "sessions",
		hermes_python=Path(sys.executable),
		hermes_root=tmp_path,
		runner_path=runner,
	)
	with pytest.raises(RuntimeError, match="currently selects another-model"):
		application.verify_runtime()
