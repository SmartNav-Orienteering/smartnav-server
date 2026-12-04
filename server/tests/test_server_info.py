"""GET /v1/server and the phone-connection checks."""
from smartnav_server.config import base_url_problems, server_link


def test_server_info(client):
    r = client.get("/v1/server")
    assert r.status_code == 200
    d = r.json()
    assert d["format"] == "smartnav.server" and d["api_versions"] == [1]
    assert d["base_url"] == "http://testserver"
    assert d["base_url_problems"] == ["It uses http, not https. Phones need a secure (https) address."]
    assert d["add_link"] == "smartnav://server?url=http://testserver"
    import re

    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z", d["time"]), d["time"]
    assert isinstance(d["open_events"], int)


def test_base_url_problems():
    assert base_url_problems("https://smartnav-test.synology.me:8443") == []
    p = base_url_problems("http://192.168.1.103:8000")
    assert any("http, not https" in x for x in p) and any("home or club network" in x for x in p)
    assert any("only works" in x for x in base_url_problems("http://localhost:8000"))
    assert any("bare IP" in x for x in base_url_problems("https://118.211.45.68"))


def test_server_link_and_pages(client, admin):
    assert server_link("https://a.org:8443") == "smartnav://server?url=https://a.org:8443"
    home = client.get("/").text
    assert "to the SmartNav app" in home and "<svg" in home and "http://testserver" in home
    settings = admin.get("/admin/settings").text
    assert "Phone connection" in settings and "may not be able to reach" in settings
    assert "How to fix" in admin.get("/admin").text
