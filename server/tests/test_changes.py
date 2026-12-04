"""Start anywhere, the 12-month window, closing dates, status overrides,
moving a control, visit order in results, and the database upgrade."""
import re
from datetime import timedelta

from smartnav_sdk.testing import T0, walk

from smartnav_server.packages import course_from_package

from .conftest import csrf, post_json, run_to_submission
from .test_flow import make_event, publish


def submit(c, eid, route, name="Alex Citizen", start_control=None, shift=None, **kw):
    pkg = c.get(f"/v1/events/{eid}/package").json()
    course = course_from_package(pkg)
    if shift:  # pretend a control is really somewhere else: walk to the real spot
        code, dlat = shift
        course.controls = [type(x)(x.code, x.lat + dlat, x.lon) if x.code == code else x for x in course.controls]
    run = walk(course, route, speed_mps=3, start=T0 + timedelta(days=3), **kw)
    doc = run_to_submission(run, eid, pkg["package_hash"], name=name)
    if start_control:
        doc["activity"]["start_control"] = start_control
    r = post_json(c, f"/v1/events/{eid}/submissions", doc)
    assert r.status_code == 201, r.text
    return r.json()


def test_new_event_is_open_for_12_months(admin):
    tok = csrf(admin, "/admin/events/new")
    r = admin.post("/admin/events/new", data={"csrf": tok, "name": "Year long", "event_type": "line"})
    html = r.text
    opens = re.search(r'name="opens_at" type="datetime-local" required value="(\d{4})-(\d\d)-(\d\d)', html)
    closes = re.search(r'name="closes_at" type="datetime-local" required value="(\d{4})-(\d\d)-(\d\d)', html)
    assert int(closes.group(1)) == int(opens.group(1)) + 1
    assert closes.group(2) == opens.group(2)


def test_start_anywhere_score_event(admin):
    c = admin
    eid = make_event(c, "Start anywhere", "score", {"time_limit_min": "60", "start_anywhere": "true"})
    tok = csrf(c, f"/admin/events/{eid}")
    c.post(f"/admin/events/{eid}/scoring", data={"csrf": tok, "points_31": "10", "points_32": "30",
                                                   "points_33": "20", "default_points": "10",
                                                   "late_penalty_per_minute": "10", "finish_required": "on"})
    publish(c, eid)
    pkg = c.get(f"/v1/events/{eid}/package").json()
    assert pkg["course"]["start_anywhere"] is True
    assert pkg["course"]["start"]["mode"] == "punch"

    res = submit(c, eid, ["32", "31", "S", "33", "32"], start_control="32", phone_punches=False)
    assert res["status"] == "scored", res
    assert res["summary"]["start_control"] == "32"
    assert "Started at control 32" in res["summary"]["lines"]
    assert res["summary"]["score"] == 60
    assert res["visited"] == ["31", "32", "33"]
    assert all(x["status"] != "missed" for x in res["controls"])

    html = c.get(f"/events/{eid}/results").text
    assert "From 32: 31 → 32 → 33" in html


def test_start_anywhere_refused_for_line_courses(admin):
    eid = make_event(admin, "Line SA", "line", {"start_anywhere": "true"})
    assert 'name="start_anywhere" value="true" checked' not in admin.get(f"/admin/events/{eid}").text


def test_score_partial_and_scatter_short_need_no_review(admin):
    c = admin
    eid = make_event(c, "Score partial", "score", {"time_limit_min": "60"})
    publish(c, eid)
    res = submit(c, eid, ["S", "31", "F"])
    assert res["status"] == "scored" and not res["provisional"]
    assert [x["code"] for x in res["controls"]] == ["31"]  # missed ones are not listed

    eid2 = make_event(c, "Scatter short", "scatter")
    tok = csrf(c, f"/admin/events/{eid2}")
    c.post(f"/admin/events/{eid2}/scoring", data={"csrf": tok, "controls_required": "2", "finish_required": "on"})
    publish(c, eid2)
    res = submit(c, eid2, ["S", "31", "F"])
    assert res["status"] == "scored"
    assert res["summary"]["headline"].startswith("DNF")
    rows = c.get(f"/v1/events/{eid2}/results").json()["results"]
    assert rows[0]["status"] == "dnf" and rows[0]["visited"] == ["31"]


def test_change_closing_date_does_not_flag_runs(admin):
    c = admin
    eid = make_event(c)
    publish(c, eid)
    res = submit(c, eid, ["S", "31", "32", "33", "F"])
    tok = csrf(c, f"/admin/events/{eid}")
    r = c.post(f"/admin/events/{eid}/closes", data={"csrf": tok, "closes_at": "2031-06-30T18:00"})
    assert "Closing date changed to 30 Jun 2031" in r.text
    assert "Publish changes" not in r.text
    pkg = c.get(f"/v1/events/{eid}/package").json()
    assert pkg["event"]["closes_at"].startswith("2031-06-30")
    again = c.get(f"/v1/submissions/{res['submission_id']}/result").json()
    assert again["status"] == "scored", again


def test_move_control_rescores_every_run(admin):
    c = admin
    eid = make_event(c)
    publish(c, eid)
    old_hash = c.get(f"/v1/events/{eid}/package").json()["package_hash"]
    # Control 32 is really 80 m north of where the KML put it.
    res = submit(c, eid, ["S", "31", "32", "33", "F"], shift=("32", 0.00072))
    assert res["summary"]["headline"].startswith("MP")

    page = c.get(f"/admin/events/{eid}/controls/32/move")
    assert page.status_code == 200 and "Move control 32" in page.text
    tok = csrf(c, f"/admin/events/{eid}/controls/32/move")
    r = c.post(f"/admin/events/{eid}/controls/32/move",
               data={"csrf": tok, "lat": str(-35.226470 + 0.00072), "lon": "149.083400"})
    assert "Moved 32 by 80 m" in r.text and "1 run(s) re-evaluated" in r.text

    after = c.get(f"/v1/submissions/{res['submission_id']}/result").json()
    assert after["status"] == "scored", after  # not flagged as an old course version
    assert after["summary"]["headline"].startswith(("0:", "1:", "2:")) or "1st" in after["summary"]["headline"]
    pkg = c.get(f"/v1/events/{eid}/package").json()
    assert pkg["package_hash"] != old_hash
    assert [x for x in pkg["course"]["controls"] if x["code"] == "32"][0]["lat"] == round(-35.226470 + 0.00072, 6)
    assert "moved" in c.get(f"/admin/events/{eid}").text


def test_status_override_and_review_navigation(admin):
    c = admin
    eid = make_event(c)
    publish(c, eid)
    a = submit(c, eid, ["S", "31", "32", "33", "F"], name="Ann Able")
    submit(c, eid, ["S", "31", "32", "33", "F"], name="Bob Baker")
    page = c.get(f"/admin/runs/{a['submission_id']}").text
    assert "Run 1 of 2" in page and "Next run" in page and "Order visited:" in page

    tok = csrf(c, f"/admin/runs/{a['submission_id']}")
    c.post(f"/admin/runs/{a['submission_id']}/status", data={"csrf": tok, "status": "dnf", "reason": "Cut through private land"})
    res = c.get(f"/v1/submissions/{a['submission_id']}/result").json()
    assert res["summary"]["headline"].startswith("DNF")
    assert any("Cut through private land" in line for line in res["summary"]["lines"])
    rows = c.get(f"/v1/events/{eid}/results").json()["results"]
    assert rows[0]["name"] == "Bob Baker" and rows[0]["position"] == 1

    c.post(f"/admin/runs/{a['submission_id']}/status", data={"csrf": tok, "status": "", "reason": ""})
    res = c.get(f"/v1/submissions/{a['submission_id']}/result").json()
    assert not res["summary"]["headline"].startswith("DNF")


def test_database_upgrade_adds_missing_columns(tmp_path):
    from sqlalchemy import text

    from smartnav_server import db

    eng = db.init_engine(f"sqlite:///{tmp_path / 'old.db'}")
    with eng.begin() as conn:
        conn.execute(text("ALTER TABLE events DROP COLUMN start_anywhere"))
        conn.execute(text("ALTER TABLE submissions DROP COLUMN status_override"))
    assert sorted(db.add_missing_columns(eng)) == ["events.start_anywhere", "submissions.status_override"]
    assert db.add_missing_columns(eng) == []


def test_boundary_control_flag_and_penalty(admin):
    c = admin
    eid = make_event(c, "Boundaries", "score", {"time_limit_min": "60"})
    tok = csrf(c, f"/admin/events/{eid}")
    r = c.post(f"/admin/events/{eid}/scoring", data={"csrf": tok, "points_31": "10", "points_32": "-50",
                                                       "points_33": "20", "default_points": "10",
                                                       "late_penalty_per_minute": "10", "finish_required": "on"})
    assert "boundary" in r.text
    publish(c, eid)
    pkg = c.get(f"/v1/events/{eid}/package").json()
    assert "penalty" not in str(pkg) and "-50" not in str(pkg)  # phones see an ordinary control

    res = submit(c, eid, ["S", "31", "32", "33", "F"])
    assert res["summary"]["score"] == 0
    assert "Out of bounds at 32: −50 points" in res["summary"]["lines"]
    page = c.get(f"/runs/{res['submission_id']}").text
    assert "Out of bounds" in page
    admin_page = c.get(f"/admin/runs/{res['submission_id']}").text
    assert "Remove penalty" in admin_page
