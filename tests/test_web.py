"""The phone app is served from the same origin as the API."""


def test_root_opens_the_app(client):
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307)
    assert r.headers["location"] == "/app/"


def test_the_app_and_its_offline_files_are_served(client):
    page = client.get("/app/")
    assert page.status_code == 200
    assert 'dir="rtl"' in page.text and "js/app.js" in page.text
    for path in ("sw.js", "manifest.webmanifest", "js/api.js", "css/tokens.css"):
        assert client.get(f"/app/{path}").status_code == 200, path


def test_the_app_does_not_shadow_the_api(client):
    assert client.get("/health").json()["status"] == "ok"
    assert client.get("/api/kitchen/dishes").status_code == 200
