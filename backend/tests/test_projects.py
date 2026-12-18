
from tests.conftest import sign_in


DOC = {"id": "p1", "name": "test", "version": 1, "nodes": {}, "rootOrder": []}


async def auth(client, username="john"):
    return {"Authorization": f"Bearer {await sign_in(client, username)}"}


async def test_requires_auth(client):
    assert (await client.get("/api/v1/projects")).status_code in (401, 403)


async def test_crud_roundtrip(client):
    h = await auth(client)
    r = await client.post("/api/v1/projects", json={"name": "boat", "data": DOC}, headers=h)
    assert r.status_code == 201
    pid = r.json()["id"]

    r = await client.get(f"/api/v1/projects/{pid}", headers=h)
    assert r.status_code == 200
    assert r.json()["data"] == DOC

    r = await client.put(
        f"/api/v1/projects/{pid}", json={"name": "boat2", "data": DOC}, headers=h
    )
    assert r.status_code == 200
    assert r.json()["name"] == "boat2"

    assert (await client.delete(f"/api/v1/projects/{pid}", headers=h)).status_code == 204
    assert (await client.get(f"/api/v1/projects/{pid}", headers=h)).status_code == 404


async def test_cross_user_isolation(client):
    h1 = await auth(client, "john")
    h2 = await auth(client, "other")

    pid = (
        await client.post("/api/v1/projects", json={"name": "mine", "data": DOC}, headers=h1)
    ).json()["id"]

    # Another user's id reads as missing — get, update, and delete alike.
    assert (await client.get(f"/api/v1/projects/{pid}", headers=h2)).status_code == 404
    assert (
        await client.put(f"/api/v1/projects/{pid}", json={"name": "x", "data": DOC}, headers=h2)
    ).status_code == 404
    assert (await client.delete(f"/api/v1/projects/{pid}", headers=h2)).status_code == 404
    # And the owner's list is untouched by the other user.
    assert len((await client.get("/api/v1/projects", headers=h2)).json()) == 0


async def test_oversized_project_rejected(client, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "max_project_bytes", 500)
    h = await auth(client)
    big = {**DOC, "blob": "x" * 1000}
    r = await client.post("/api/v1/projects", json={"name": "big", "data": big}, headers=h)
    assert r.status_code == 413


async def test_revision_counts_saves_and_refuses_stale_ones(client):
    """Two devices open the same design at revision 1. The first to save
    wins and moves it to 2; the second, still on 1, is refused with the
    current revision so it can keep its work as a copy rather than
    overwriting the first device's."""
    h = await auth(client)
    r = await client.post("/api/v1/projects", json={"name": "boat", "data": DOC}, headers=h)
    pid = r.json()["id"]
    assert r.json()["revision"] == 1

    first = await client.put(
        f"/api/v1/projects/{pid}",
        json={"name": "boat", "data": {**DOC, "from": "A"}, "expected_revision": 1},
        headers=h,
    )
    assert first.status_code == 200
    assert first.json()["revision"] == 2

    second = await client.put(
        f"/api/v1/projects/{pid}",
        json={"name": "boat", "data": {**DOC, "from": "B"}, "expected_revision": 1},
        headers=h,
    )
    assert second.status_code == 409
    assert second.json()["detail"]["revision"] == 2
    # The first device's work is what is stored.
    assert (await client.get(f"/api/v1/projects/{pid}", headers=h)).json()["data"]["from"] == "A"

    # A save that names no revision still replaces (older clients), and
    # still counts.
    third = await client.put(
        f"/api/v1/projects/{pid}", json={"name": "boat", "data": DOC}, headers=h
    )
    assert third.status_code == 200
    assert third.json()["revision"] == 3
    listed = (await client.get("/api/v1/projects", headers=h)).json()
    assert listed[0]["revision"] == 3


async def test_stale_save_on_foreign_project_is_still_404(client):
    """The conflict branch must not leak whether a foreign id exists."""
    h1 = await auth(client, "john")
    h2 = await auth(client, "other")
    pid = (
        await client.post("/api/v1/projects", json={"name": "mine", "data": DOC}, headers=h1)
    ).json()["id"]
    r = await client.put(
        f"/api/v1/projects/{pid}",
        json={"name": "x", "data": DOC, "expected_revision": 99},
        headers=h2,
    )
    assert r.status_code == 404


async def test_a_save_is_committed_before_the_client_is_told(client):
    """The response must not start until the transaction has ended: a client
    told "saved" drops its own copy of the edit."""
    from httpx import ASGITransport, AsyncClient
    from sqlalchemy import event

    from app.database import engine
    from app.main import app

    h = await auth(client)
    order: list[str] = []

    async def recording(scope, receive, send):
        async def tap(message):
            if message["type"] == "http.response.start":
                order.append("response")
            await send(message)

        await app(scope, receive, tap)

    def on_commit(_conn):
        order.append("commit")

    event.listen(engine.sync_engine, "commit", on_commit)
    try:
        async with AsyncClient(transport=ASGITransport(app=recording), base_url="http://test") as c:
            r = await c.post("/api/v1/projects", json={"name": "boat", "data": DOC}, headers=h)
            assert r.status_code == 201
            pid = r.json()["id"]
            r = await c.put(
                f"/api/v1/projects/{pid}",
                json={"name": "boat", "data": DOC, "expected_revision": 1},
                headers=h,
            )
            assert r.status_code == 200
    finally:
        event.remove(engine.sync_engine, "commit", on_commit)
    assert order == ["commit", "response", "commit", "response"]


async def test_a_save_that_fails_to_commit_is_not_reported_as_saved(client, monkeypatch):
    from httpx import ASGITransport, AsyncClient
    from sqlalchemy.ext.asyncio import AsyncSession

    from app.main import app

    h = await auth(client)

    async def refuse(self):
        raise RuntimeError("the database went away")

    monkeypatch.setattr(AsyncSession, "commit", refuse)
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        r = await c.post("/api/v1/projects", json={"name": "boat", "data": DOC}, headers=h)
    assert r.status_code == 500
    monkeypatch.undo()
    assert (await client.get("/api/v1/projects", headers=h)).json() == []


def test_every_route_ends_its_transaction_before_responding():
    """A route that injects the session with the default scope would commit
    after its response has gone out."""
    import pathlib

    app_dir = pathlib.Path(__file__).resolve().parent.parent / "app"
    late = [
        f"{path.relative_to(app_dir)}:{n}"
        for path in app_dir.rglob("*.py")
        for n, line in enumerate(path.read_text().splitlines(), 1)
        if "Depends(get_db" in line and 'scope="function"' not in line
    ]
    assert late == []
