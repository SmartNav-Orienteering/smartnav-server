from datetime import timedelta

from smartnav_sdk import Override
from smartnav_sdk.testing import course, walk
from smartnav_plugins.line import LineEvent
from smartnav_plugins.scatter import ScatterEvent
from smartnav_plugins.score import ScoreEvent

START = (-35.231020, 149.082310)
CONTROLS = {
    "31": (-35.228810, 149.085120),
    "32": (-35.226470, 149.083400),
    "33": (-35.229900, 149.079870),
}


def line_course():
    return course("line", CONTROLS, START, (-35.231450, 149.081990), ordered=True)


def test_line_clean_run():
    c = line_course()
    run = walk(c, ["S", "31", "32", "33", "F"])
    r = LineEvent().evaluate(run, c, {}, [])
    assert r.status == "ok"
    assert [x.status for x in r.controls] == ["ok", "ok", "ok"]
    assert r.elapsed_s == (run.ended_at - run.started_at).total_seconds()
    assert LineEvent().rank_key(r) == (r.elapsed_s,)


def test_line_missed_control_is_mispunch():
    c = line_course()
    run = walk(c, ["S", "31", "33", "F"])
    r = LineEvent().evaluate(run, c, {}, [])
    assert r.status == "mp"
    assert {x.code: x.status for x in r.controls}["32"] == "missed"
    assert LineEvent().rank_key(r) is None


def test_line_out_of_order():
    c = line_course()
    run = walk(c, ["S", "32", "31", "33", "F"])
    r = LineEvent().evaluate(run, c, {}, [])
    assert r.status == "mp"


def test_organiser_accepts_missed_control():
    c = line_course()
    run = walk(c, ["S", "31", "33", "F"])
    r = LineEvent().evaluate(run, c, {}, [Override("32", "accepted")])
    # 32 was never near the track, accepted at closest approach - but that is
    # after 31 and before 33 only if the route passed nearer; check status set.
    assert {x.code: x.status for x in r.controls}["32"] == "accepted"


def test_organiser_denies_control():
    c = line_course()
    run = walk(c, ["S", "31", "32", "33", "F"])
    r = LineEvent().evaluate(run, c, {}, [Override("32", "denied")])
    assert r.status == "mp"
    assert {x.code: x.status for x in r.controls}["32"] == "denied"


def test_phone_only_flagged_for_review():
    c = line_course()
    run = walk(c, ["S", "31", "33", "F"])
    from smartnav_sdk import PhonePunch

    run.phone_punches.append(PhonePunch("32", run.started_at + timedelta(minutes=3)))
    r = LineEvent().evaluate(run, c, {}, [])
    assert {x.code: x.status for x in r.controls}["32"] == "phone_only"
    assert any("32" in reason for reason in r.review_reasons)


def score_course(limit=60):
    return course("score", CONTROLS, START, time_limit_min=limit)


PARAMS = {
    "points": {"31": 10, "32": 20, "33": 30},
    "default_points": 10,
    "late_penalty_per_minute": 10,
    "disqualify_after_min": 30,
    "finish_required": True,
}


def test_score_on_time():
    c = score_course()
    run = walk(c, ["S", "31", "32", "S"], speed_mps=3)
    r = ScoreEvent().evaluate(run, c, PARAMS, [])
    assert r.status == "ok"
    assert r.score == 30
    assert r.extra["penalty"] == 0


def test_score_late_penalty_per_started_minute():
    c = score_course(limit=5)  # runner takes ~8.6 minutes at 2 m/s
    run = walk(c, ["S", "31", "32", "33", "S"], speed_mps=2)
    r = ScoreEvent().evaluate(run, c, PARAMS, [])
    over_s = r.elapsed_s - 300
    import math

    assert r.extra["minutes_late"] == math.ceil(over_s / 60)
    assert r.score == max(0, 60 - 10 * r.extra["minutes_late"])


def test_score_ranks_by_points_then_time():
    ev = ScoreEvent()
    c = score_course()
    fast = ev.evaluate(walk(c, ["S", "33", "S"], speed_mps=4), c, PARAMS, [])
    slow = ev.evaluate(walk(c, ["S", "33", "S"], speed_mps=2), c, PARAMS, [])
    more = ev.evaluate(walk(c, ["S", "31", "33", "S"], speed_mps=2), c, PARAMS, [])
    ranked = sorted([fast, slow, more], key=ev.rank_key)
    assert ranked == [more, fast, slow]


def test_score_validate_unknown_control():
    c = score_course()
    problems = ScoreEvent().validate(c, {"points": {"99": 10}})
    assert any("99" in p for p in problems)


def scatter_course():
    return course("scatter", CONTROLS, START)


def test_scatter_complete():
    c = scatter_course()
    run = walk(c, ["S", "33", "31", "S"])
    r = ScatterEvent().evaluate(run, c, {"controls_required": 2}, [])
    assert r.status == "ok"


def test_scatter_too_few_is_dnf():
    c = scatter_course()
    run = walk(c, ["S", "33", "S"])
    r = ScatterEvent().evaluate(run, c, {"controls_required": 2}, [])
    assert r.status == "dnf"


def test_scatter_validate_range():
    c = scatter_course()
    assert ScatterEvent().validate(c, {"controls_required": 4})
    assert not ScatterEvent().validate(c, {"controls_required": 3})


def test_gpx_style_finish_detection():
    c = scatter_course()
    run = walk(c, ["S", "33", "31", "S"], end_reason="max_duration")
    r = ScatterEvent().evaluate(run, c, {"controls_required": 2}, [])
    assert r.status == "ok"
    assert r.finish_t is not None


# ---------------------------------------------------------------- start anywhere
def sa_course():
    c = course("score", CONTROLS, START, time_limit_min=60)
    c.start_anywhere = True
    return c


def test_start_anywhere_start_site_takes_the_start_controls_number():
    c = sa_course()
    # Start at 32; the start site now counts as control 32; finish back at 32.
    run = walk(c, ["32", "31", "S", "33", "32"], phone_punches=False)
    params = {"points": {"31": 10, "32": 30, "33": 20}}
    r = ScoreEvent().evaluate(run, c, params, [])
    assert r.status == "ok", r.lines
    assert r.extra["start_control"] == "32"
    assert r.lines[0] == "Started at control 32"
    assert r.score == 60  # 31, start site as 32, and 33
    assert not r.review_reasons


def test_start_anywhere_trusts_the_phone_only_when_the_track_agrees():
    c = sa_course()
    run = walk(c, ["33", "31", "S", "33"], phone_punches=False)
    run.start_control = "31"  # wrong claim: the track starts at 33
    r = ScoreEvent().evaluate(run, c, {"default_points": 10}, [])
    assert r.extra["start_control"] == "33"


def test_start_anywhere_from_the_start_site_is_a_normal_run():
    c = sa_course()
    run = walk(c, ["S", "31", "32", "33", "S"], phone_punches=False)
    r = ScoreEvent().evaluate(run, c, {"default_points": 10}, [])
    assert r.extra["start_control"] == "S"
    assert r.score == 30


def test_start_anywhere_not_allowed_on_line_courses():
    c = line_course()
    c.start_anywhere = True
    assert any("Start anywhere" in p for p in LineEvent().validate(c, {}))


# ---------------------------------------------------------------- partial runs
def test_score_partial_run_needs_no_review():
    c = course("score", CONTROLS, START, time_limit_min=60)
    run = walk(c, ["S", "31", "S"])
    r = ScoreEvent().evaluate(run, c, {"default_points": 10}, [])
    assert r.status == "ok" and r.score == 10
    assert not r.review_reasons


def test_scatter_too_few_controls_is_dnf_without_review():
    c = course("scatter", CONTROLS, START)
    run = walk(c, ["S", "31", "S"])
    r = ScatterEvent().evaluate(run, c, {"controls_required": 2}, [])
    assert r.status == "dnf" and r.display == "DNF"
    assert any("1 more control" in line for line in r.lines)
    assert not r.review_reasons


# ---------------------------------------------------------------- boundaries
def test_negative_points_are_a_boundary_penalty():
    c = course("score", CONTROLS, START, time_limit_min=60)
    params = {"points": {"31": 10, "32": -50, "33": 20}}
    assert ScoreEvent().validate(c, params) == []
    clean = ScoreEvent().evaluate(walk(c, ["S", "31", "33", "F"]), c, params, [])
    assert clean.score == 30
    assert all(x.code != "32" for x in clean.controls)  # an unvisited boundary is not "missed"
    crossed = ScoreEvent().evaluate(walk(c, ["S", "31", "32", "33", "F"]), c, params, [])
    assert crossed.status == "ok" and crossed.score == 0  # 30 - 50, floored at zero
    assert "Out of bounds at 32: −50 points" in crossed.lines
    assert [x.status for x in crossed.controls if x.code == "32"] == ["penalty"]
    assert not crossed.review_reasons


def test_boundary_penalty_can_be_removed_on_review():
    from smartnav_sdk import Override

    c = course("score", CONTROLS, START, time_limit_min=60)
    params = {"points": {"31": 10, "32": -5, "33": 20}}
    run = walk(c, ["S", "31", "32", "33", "F"])
    assert ScoreEvent().evaluate(run, c, params, []).score == 25
    assert ScoreEvent().evaluate(run, c, params, [Override("32", "denied")]).score == 30


def test_boundary_is_never_a_start_anywhere_start():
    c = course("score", CONTROLS, START, time_limit_min=60)
    c.start_anywhere = True
    c.penalty_codes = frozenset({"32"})
    from smartnav_sdk import detect

    run = walk(c, ["32", "31", "S", "33", "32"], phone_punches=False)
    assert detect.detect_start_control(run, c) != "32"
