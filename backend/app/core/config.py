"""Environment-based configuration. Secrets come from the environment / .env, never source."""

import re
from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    APP_NAME: str = "Anchor"
    APP_ENV: str = "development"

    DATABASE_URL: str = "postgresql+psycopg://anchor_user:CHANGE_ME@localhost:5432/anchor_db"

    JWT_SECRET: str = "CHANGE_ME"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30

    # Participant session links stay valid this long unless terminated first.
    PARTICIPANT_SESSION_TTL_HOURS: int = 24

    # Comma-separated list of origins allowed by CORS (localhost + approved ngrok URLs).
    FRONTEND_URL: str = "http://localhost:5173"
    CORS_ORIGINS: str = ""

    ALLOW_REGISTRATION: bool = False

    # Version of the participant disclosure text; consent must be recorded against this version.
    CONSENT_VERSION: str = "1.0"

    MAX_UPLOAD_SIZE_MB: int = 100
    MAX_AUDIO_SECONDS: int = 300

    EVIDENCE_STORAGE_PATH: Path = Path("./storage/evidence")

    # Login throttling: after this many failures, each further attempt is delayed/locked.
    LOGIN_MAX_FAILURES: int = 5
    LOGIN_LOCKOUT_SECONDS: int = 300

    # Minimum interval the server accepts between automatic acquisitions.
    MIN_LOCATION_INTERVAL_SECONDS: int = Field(default=10, ge=1)

    @field_validator("DATABASE_URL")
    @classmethod
    def _use_psycopg_driver(cls, v: str) -> str:
        # Neon (and most hosts) hand out postgres:// or postgresql:// URLs; pin the psycopg 3 driver.
        return re.sub(r"^postgres(ql)?://", "postgresql+psycopg://", v.strip())

    @property
    def is_production(self) -> bool:
        return self.APP_ENV.lower() == "production"

    @property
    def cors_origins(self) -> list[str]:
        origins = {self.FRONTEND_URL.rstrip("/")}
        origins.update(o.strip().rstrip("/") for o in self.CORS_ORIGINS.split(",") if o.strip())
        return sorted(origins)

    @property
    def max_upload_bytes(self) -> int:
        return self.MAX_UPLOAD_SIZE_MB * 1024 * 1024


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    if settings.is_production and (settings.JWT_SECRET == "CHANGE_ME" or len(settings.JWT_SECRET) < 32):
        raise RuntimeError("JWT_SECRET must be set to a strong value (32+ chars) in production")
    return settings
