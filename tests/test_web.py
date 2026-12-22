"""The two phone apps are served from the same origin as the API."""

import pytest


def test_root_opens_the_money_app(client):
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307)
    assert r.headers["location"] == "/app/money/"


@pytest.mark.parametrize("app, script, name", [("money", "js/money.js", "مصروفي"), ("kitchen", "js/kitchen.js", "مطبخي")])
def test_each_app_and_its_offline_files_are_served(client, app, script, name):
    page = client.get(f"/app/{app}/")
    assert page.status_code == 200
    assert 'dir="rtl"' in page.text and script in page.text and name in page.text
    for path in ("sw.js", "manifest.webmanifest", "icon.svg", script):
        assert client.get(f"/app/{app}/{path}").status_code == 200, path
    assert client.get(f"/app/{app}/manifest.webmanifest").json()["name"] == name


def test_the_shared_files_are_served(client):
    for path in ("js/ui.js", "js/api.js", "js/fmt.js", "css/tokens.css", "css/components.css", "css/app.css", "sw-core.js"):
        assert client.get(f"/app/shared/{path}").status_code == 200, path


def test_the_old_address_still_leads_somewhere(client):
    # Phones that installed the single app open /app/; it forwards them on.
    page = client.get("/app/")
    assert page.status_code == 200 and "kitchen/" in page.text and "money/" in page.text
    assert client.get("/app/sw.js").status_code == 200


def test_the_apps_do_not_shadow_the_api(client):
    assert client.get("/health").json()["status"] == "ok"
    assert client.get("/api/kitchen/dishes").status_code == 200
