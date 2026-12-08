"""Hand-authored sample apartment (about 10 x 7 m). Labelled `sample` everywhere:
it is demo geometry for exercising the 3D engine, NOT a reconstruction of any blueprint."""

SAMPLE_PLAN = {
    "version": 1,
    "units": "m",
    "default_wall_height": 2.7,
    "default_wall_height_provenance": "sample",
    "walls": [
        {"id": "w_n", "start": [0, 0], "end": [10, 0], "thickness": 0.2},
        {"id": "w_e", "start": [10, 0], "end": [10, 7], "thickness": 0.2},
        {"id": "w_s", "start": [10, 7], "end": [0, 7], "thickness": 0.2},
        {"id": "w_w", "start": [0, 7], "end": [0, 0], "thickness": 0.2},
        {"id": "w_mid", "start": [6, 0], "end": [6, 7], "thickness": 0.12},
        {"id": "w_bath", "start": [6, 4.2], "end": [10, 4.2], "thickness": 0.12},
    ],
    "openings": [
        {"id": "d_entry", "wall_id": "w_s", "type": "door", "offset": 8.6, "width": 0.95, "height": 2.1},
        {"id": "d_bed", "wall_id": "w_mid", "type": "door", "offset": 1.6, "width": 0.85, "height": 2.05},
        {"id": "d_bath", "wall_id": "w_bath", "type": "door", "offset": 1.2, "width": 0.8, "height": 2.05},
        {"id": "o_kitchen", "wall_id": "w_mid", "type": "opening", "offset": 5.3, "width": 1.6, "height": 2.2},
        {"id": "win_living1", "wall_id": "w_n", "type": "window", "offset": 1.8, "width": 1.8, "height": 1.5, "sill_height": 0.8},
        {"id": "win_living2", "wall_id": "w_n", "type": "window", "offset": 4.3, "width": 1.8, "height": 1.5, "sill_height": 0.8},
        {"id": "win_west", "wall_id": "w_w", "type": "window", "offset": 3.5, "width": 2.4, "height": 1.6, "sill_height": 0.7},
        {"id": "win_bed", "wall_id": "w_e", "type": "window", "offset": 2.1, "width": 1.6, "height": 1.4, "sill_height": 0.9},
        {"id": "win_bath", "wall_id": "w_e", "type": "window", "offset": 5.6, "width": 0.8, "height": 0.6, "sill_height": 1.5},
    ],
    "rooms": [
        {"id": "r_living", "name": "Living / Kitchen", "polygon": [[0, 0], [6, 0], [6, 7], [0, 7]]},
        {"id": "r_bed", "name": "Bedroom", "polygon": [[6, 0], [10, 0], [10, 4.2], [6, 4.2]]},
        {"id": "r_bath", "name": "Bathroom", "polygon": [[6, 4.2], [10, 4.2], [10, 7], [6, 7]]},
    ],
}


def sample_plan() -> dict:
    import copy

    plan = copy.deepcopy(SAMPLE_PLAN)
    for group in ("walls", "openings", "rooms"):
        for el in plan[group]:
            el["provenance"] = "sample"
            el["verified"] = False
    return plan
