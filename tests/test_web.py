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


@pytest.mark.parametrize("app", ["money", "kitchen"])
def test_every_script_a_screen_needs_works_offline(client, app):
    """A script missing from the service worker's list breaks the app offline."""
    import re
    from pathlib import Path

    web = Path(__file__).parent.parent / "web"
    files = re.findall(r'"([^"]+\.(?:js|css))"', (web / app / "sw.js").read_text().split("importScripts")[0])
    for path in files:
        assert client.get(f"/app/{app}/{path}").status_code == 200, path
    listed = {(web / app / p).resolve() for p in files}
    for script in (web / app / "js").glob("*.js"):
        assert script.resolve() in listed, script.name


def test_nothing_is_loaded_from_the_internet():
    """The app has to work, and look right, with no connection at all."""
    from pathlib import Path

    web = Path(__file__).parent.parent / "web"
    for path in [p for p in web.rglob("*") if p.suffix in {".css", ".html", ".js"} and "vendor" not in p.parts]:
        text = path.read_text().replace("https://wa.me/", "")
        assert "https://" not in text, path
    for font in ("arabic-400", "latin-400", "arabic-700"):
        assert (web / "shared" / "fonts" / f"ibm-plex-sans-arabic-{font}-normal.woff2").is_file()
