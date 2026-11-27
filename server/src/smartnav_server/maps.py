"""Configuration for the Leaflet map shown on admin and results pages."""
from __future__ import annotations

import math

from .db import Event, Submission

COLOURS = ["#d7263d", "#1b6ca8", "#2e933c", "#f49d37", "#7b2cbf", "#00a6a6", "#c2185b", "#5d4037"]


def overlay_corners(bounds: dict | None) -> dict | None:
    """Top-left, top-right and bottom-left corners of a KMZ map image as
    [lat, lon], allowing for rotation.

    KML LatLonBox: the box is defined unrotated, then turned anticlockwise by
    `rotation` degrees about its centre. gx:LatLonQuad gives the four corners
    directly (lower-left, lower-right, upper-right, upper-left).
    """
    if not bounds:
        return None
    quad = bounds.get("quad")
    if quad and len(quad) >= 4:
        return {"tl": quad[3], "tr": quad[2], "bl": quad[0]}
    n, s, e, w = bounds["north"], bounds["south"], bounds["east"], bounds["west"]
    rot = math.radians(float(bounds.get("rotation") or 0))
    clat, clon = (n + s) / 2, (e + w) / 2
    k = math.cos(math.radians(clat))  # metres per degree of longitude shrink with latitude

    def turn(lat, lon):
        x, y = (lon - clon) * k, lat - clat
        xr = x * math.cos(rot) - y * math.sin(rot)
        yr = x * math.sin(rot) + y * math.cos(rot)
        return [clat + yr, clon + xr / k]

    return {"tl": turn(n, w), "tr": turn(n, e), "bl": turn(s, w)}


def map_config(ev: Event, subs: list[Submission] | None = None, show_points: dict | None = None) -> dict:
    cfg = {
        "radius": ev.punch_radius_m,
        "controls": [{"code": c["code"], "lat": c["lat"], "lon": c["lon"],
                      **({"points": show_points.get(c["code"])} if show_points else {})} for c in ev.controls],
        "start": ev.start,
        "finish": ev.finish or ev.start,
        "ordered": ev.event_type == "line",
        "image": f"/maps/{ev.id}?v={int(ev.updated_at.timestamp())}" if ev.map_image else None,
        "bounds": ev.map_bounds,
        "corners": overlay_corners(ev.map_bounds) if ev.map_image else None,
        "tracks": [],
    }
    for i, s in enumerate(subs or []):
        cfg["tracks"].append(
            {"id": s.id, "name": s.participant_name, "colour": COLOURS[i % len(COLOURS)],
             "url": f"/v1/submissions/{s.id}/track"}
        )
    return cfg
