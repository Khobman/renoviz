import os
import tempfile

os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL", "postgresql+psycopg://postgres@localhost:5432/renoviz_test")
os.environ["STORAGE_LOCAL_ROOT"] = tempfile.mkdtemp(prefix="renoviz-test-")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import app.models  # noqa: E402,F401
from app.core.db import Base, engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(autouse=True)
def _db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield


def signup(client: TestClient, email="owner@acme-reno.com", company="Acme Renovations") -> TestClient:
    r = client.post("/api/auth/signup", json={"company_name": company, "full_name": "Olivia Owner", "email": email, "password": "correct-horse-battery"})
    assert r.status_code == 201, r.text
    return client


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield signup(c)


@pytest.fixture
def other_client():
    with TestClient(app) as c:
        yield signup(c, email="rival@other-reno.com", company="Other Co")
