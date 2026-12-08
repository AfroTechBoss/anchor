"""Write-once evidence storage.

Files live outside the application code under EVIDENCE_STORAGE_PATH. Storage keys are generated
server-side only (never derived from a client filename), files are opened with mode "xb" so an
existing file can never be overwritten, and the SHA-256 is computed while the upload streams in.
"""

import hashlib
import os
import uuid
from dataclasses import dataclass
from pathlib import Path

from fastapi import UploadFile

from app.core.config import get_settings
from app.core.errors import AppError
from app.models import EvidenceType

CHUNK = 1024 * 1024

# Allowed MIME types per evidence type, with the file extension used for storage.
ALLOWED_MIME: dict[EvidenceType, dict[str, str]] = {
    EvidenceType.AUDIO: {
        "audio/webm": "webm",
        "audio/ogg": "ogg",
        "audio/mp4": "m4a",
        "audio/mpeg": "mp3",
        "audio/wav": "wav",
        "audio/x-wav": "wav",
    },
    EvidenceType.IMAGE: {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"},
    EvidenceType.VIDEO: {"video/webm": "webm", "video/mp4": "mp4", "video/quicktime": "mov"},
    EvidenceType.DOCUMENT: {"application/pdf": "pdf", "text/plain": "txt"},
}


def _sniff_ok(ext: str, head: bytes) -> bool:
    """Check magic bytes so a renamed executable can't pass as media."""
    if ext == "webm":
        return head.startswith(b"\x1a\x45\xdf\xa3")
    if ext == "ogg":
        return head.startswith(b"OggS")
    if ext in ("mp4", "m4a", "mov"):
        return len(head) >= 12 and head[4:8] in (b"ftyp", b"moov", b"mdat", b"wide", b"free")
    if ext == "mp3":
        return head.startswith(b"ID3") or (len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0)
    if ext == "wav":
        return head.startswith(b"RIFF") and head[8:12] == b"WAVE"
    if ext == "jpg":
        return head.startswith(b"\xff\xd8\xff")
    if ext == "png":
        return head.startswith(b"\x89PNG\r\n\x1a\n")
    if ext == "webp":
        return head.startswith(b"RIFF") and head[8:12] == b"WEBP"
    if ext == "pdf":
        return head.startswith(b"%PDF-")
    if ext == "txt":
        return b"\x00" not in head
    return False


def normalize_mime(content_type: str | None) -> str:
    # MediaRecorder reports e.g. "audio/webm;codecs=opus"; the codec suffix isn't part of the type.
    return (content_type or "").split(";", 1)[0].strip().lower()


def extension_for(evidence_type: EvidenceType, mime: str) -> str:
    ext = ALLOWED_MIME[evidence_type].get(mime)
    if ext is None:
        raise AppError(415, f"MIME type '{mime or 'unknown'}' is not allowed for {evidence_type.value} evidence")
    return ext


def root() -> Path:
    path = Path(get_settings().EVIDENCE_STORAGE_PATH).resolve()
    path.mkdir(parents=True, exist_ok=True)
    return path


def resolve_key(storage_key: str) -> Path:
    base = root()
    path = (base / storage_key).resolve()
    if base not in path.parents:
        raise AppError(400, "Invalid storage key")
    return path


@dataclass
class StoredFile:
    storage_key: str
    size: int
    sha256: str


async def store_upload(upload: UploadFile, investigation_id: uuid.UUID, ext: str) -> StoredFile:
    max_bytes = get_settings().max_upload_bytes
    storage_key = f"{investigation_id}/{uuid.uuid4().hex}.{ext}"
    path = resolve_key(storage_key)
    path.parent.mkdir(parents=True, exist_ok=True)

    digest = hashlib.sha256()
    size = 0
    first = True
    try:
        with open(path, "xb") as out:  # "x": fail rather than overwrite
            while chunk := await upload.read(CHUNK):
                if first:
                    if not _sniff_ok(ext, chunk[:64]):
                        raise AppError(415, "File content does not match its declared type")
                    first = False
                size += len(chunk)
                if size > max_bytes:
                    raise AppError(413, f"File exceeds the {get_settings().MAX_UPLOAD_SIZE_MB} MB limit")
                digest.update(chunk)
                out.write(chunk)
            if size == 0:
                raise AppError(400, "Uploaded file is empty")
        os.chmod(path, 0o440)
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    return StoredFile(storage_key=storage_key, size=size, sha256=digest.hexdigest())


def calculate_sha256(storage_key: str) -> str | None:
    """Recompute a stored file's hash. None if the file is missing."""
    path = resolve_key(storage_key)
    if not path.is_file():
        return None
    sha = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(CHUNK), b""):
            sha.update(chunk)
    return sha.hexdigest()
