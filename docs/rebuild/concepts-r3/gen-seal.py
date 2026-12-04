"""Generates seal.json: a carton whose flaps fold shut and are taped (Lottie, shape layers only).

Motion grammar: the flaps *stack* (set down, ease-out quint, no bounce); the tape *rolls* across
at a steady speed (ease-in-out). 60 fps, 0.9 s.
"""
import json

INK = [0.082, 0.075, 0.059, 1]      # #15130f carton ink
KRAFT = [0.776, 0.627, 0.427, 1]    # #c6a06d
KRAFT_D = [0.667, 0.525, 0.341, 1]  # flap undersides
TAPE = [1, 0.831, 0, 1]             # #ffd400

SET = {"x": [0.23], "y": [1]}       # ease-out quint, approximately
LIFT = {"x": [0.64], "y": [0]}
ROLL_O = {"x": [0.65], "y": [0]}
ROLL_I = {"x": [0.35], "y": [1]}


def static(v):
    return {"a": 0, "k": v}


def keys(*frames, o=LIFT, i=SET):
    out = []
    for n, (t, v) in enumerate(frames):
        k = {"t": t, "s": v if isinstance(v, list) else [v]}
        if n < len(frames) - 1:
            k["o"], k["i"] = o, i
        out.append(k)
    return {"a": 1, "k": out}


def rect(w, h, x, y, fill, stroke=True, r=0):
    items = [{"ty": "rc", "d": 1, "s": static([w, h]), "p": static([x, y]), "r": static(r)},
             {"ty": "fl", "c": static(fill), "o": static(100)}]
    if stroke:
        items.append({"ty": "st", "c": static(INK), "o": static(100), "w": static(4), "lc": 2, "lj": 2})
    items.append({"ty": "tr", "p": static([0, 0]), "a": static([0, 0]), "s": static([100, 100]),
                  "r": static(0), "o": static(100)})
    return {"ty": "gr", "it": items}


def layer(ind, name, shapes, anchor, pos, rot=static(0), scale=static([100, 100, 100]), ip=0):
    return {"ddd": 0, "ind": ind, "ty": 4, "nm": name, "sr": 1, "ip": ip, "op": 54, "st": 0,
            "ks": {"o": static(100), "r": rot, "p": static(pos + [0]), "a": static(anchor + [0]), "s": scale},
            "ao": 0, "shapes": shapes, "bm": 0}


# Box body from x 20..76, y 40..80 (96 x 96 comp). Flaps hinge on the top corners.
body = layer(4, "body", [rect(56, 40, 48, 60, KRAFT)], [0, 0], [0, 0])
flap_l = layer(3, "flap-left", [rect(28, 8, 34, 36, KRAFT_D)], [20, 40], [20, 40],
               rot=keys((0, -128), (18, 0)))
flap_r = layer(2, "flap-right", [rect(28, 8, 62, 36, KRAFT_D)], [76, 40], [76, 40],
               rot=keys((4, 128), (22, 0)))
# Tape runs from the left edge of the lid over to the right: scale X from 0 at the left.
tape = layer(1, "tape", [rect(60, 10, 48, 36, TAPE)], [18, 36], [18, 36],
             scale=keys((24, [0, 100, 100]), (44, [100, 100, 100]), o=ROLL_O, i=ROLL_I))

anim = {"v": "5.12.2", "fr": 60, "ip": 0, "op": 54, "w": 96, "h": 96, "nm": "seal", "ddd": 0,
        "assets": [], "layers": [tape, flap_l, flap_r, body]}

with open("seal.json", "w") as f:
    json.dump(anim, f, separators=(",", ":"))
print("seal.json", len(json.dumps(anim)), "bytes")
