"""Initial schema, plus database-level append-only protection for audit and custody records.

Revision ID: 0001_initial
"""
from alembic import op

import app.models  # noqa: F401
from app.core.db import Base

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None

APPEND_ONLY = ("audit_events", "evidence_custody_events")


def upgrade() -> None:
    bind = op.get_bind()
    Base.metadata.create_all(bind)
    if bind.dialect.name == "postgresql":
        op.execute("""
            CREATE OR REPLACE FUNCTION anchor_append_only() RETURNS trigger AS $$
            BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END; $$ LANGUAGE plpgsql;
        """)
        for t in APPEND_ONLY:
            op.execute(f"CREATE TRIGGER {t}_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON {t} "
                       f"FOR EACH STATEMENT EXECUTE FUNCTION anchor_append_only();")


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        for t in APPEND_ONLY:
            op.execute(f"DROP TRIGGER IF EXISTS {t}_append_only ON {t};")
        op.execute("DROP FUNCTION IF EXISTS anchor_append_only();")
    Base.metadata.drop_all(bind)
