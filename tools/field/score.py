"""Post-run evaluator. Read-only wrt the plant, no imports from robot or planner."""

import argparse
import json
import math
from pathlib import Path


def evaluate(folder, criterion):
    plant = json.loads((folder / "plant.json").read_text())
    if plant["source"] != "simulation":
        raise ValueError("physics scoring requires simulator records")
    events = [
        json.loads(line) for line in (folder / "events.jsonl").read_text().splitlines()
    ]
    events_by = lambda name: [x["data"] for x in events if x["event"] == name]
    calls = events_by("response")
    res = dict(
        seed=plant["seed"],
        task=events_by("task")[0]["task"],
        criterion=criterion,
        passed=False,
        requests=len(events_by("request")),
        responses=len(calls),
        error=plant.get("error"),
    )

    def check(cond, reason):
        if not cond:
            raise ValueError(reason)

    try:
        check(plant["status"] == "model_done", "no model completion")
        actions = events_by("action")
        check(
            len(calls) == len(actions) == len(events_by("request"))
            and actions[-1]["op"] == "done",
            "missing decisions",
        )
        for req, reply, a in zip(events_by("request"), calls, actions):
            opts = json.loads(req["messages"][1]["content"])["可选动作"]
            check(
                json.loads(reply["content"]) == {"choice": a["choice"]}
                and opts[a["choice"]] == a["description"],
                "decision mismatch",
            )
        layout = plant["layout"]
        xy = layout["cubes"]
        trays = layout["trays"]
        dist = {k: math.dist([0, layout["start"]], xy[k]) for k in ("10", "11")}
        target = {
            "far": max(dist, key=dist.get),
            "near": min(dist, key=dist.get),
            "blue": "10",
            "orange": "11",
        }[criterion]
        res.update(target=target, initial_distance_m=dist)
        keep = "11" if target == "10" else "10"
        samples = [
            json.loads(l) for l in (folder / "telemetry.jsonl").read_text().splitlines()
        ]
        check(len(samples) > 20, "no motion")
        check(
            all(
                abs(x["t"] - (i + 1) * 0.05) < 0.0001
                and x["wheels"] >= 3
                and len(x["pose"]) == 53
                for i, x in enumerate(samples)
            ),
            "telemetry gap / wheel contact",
        )
        coords = lambda x, k: [x["truth"][k][0], -x["truth"][k][2]]
        h = lambda x, k: x["truth"][k][1]
        # Settled trajectory, selected body lifted with contact. Check untouched cube throughout.
        results = {}
        for obj, dest in [(target, "20"), ("12", "21")]:
            end = samples[-20:]
            check(
                all(
                    math.dist(coords(s, obj), trays[dest]) < 0.03
                    and abs(h(s, obj) - 0.0537) < 0.003
                    and s["pads"] == 0
                    for s in end
                ),
                "wrong final placement " + obj,
            )
            check(
                max(math.dist(coords(s, obj), coords(end[0], obj)) for s in end)
                < 0.001,
                "unstable placement",
            )
            if math.dist(xy[obj], trays[dest]) > 0.03:
                check(
                    any(s["pads"] == 2 and h(s, obj) > 0.13 for s in samples),
                    "no bilateral lift",
                )
            results[obj] = dict(
                final_xy_m=coords(end[-1], obj),
                peak_center_m=max(h(s, obj) for s in samples),
            )
        start = next((s for s in samples if s["phase"] != "external_push"), samples[0])
        drift = max(
            math.dist(coords(s, keep), coords(start, keep))
            for s in samples
            if s["phase"] != "external_push"
        )
        check(drift < 0.001, "other cube disturbed")
        res.update(items=results, untouched_drift_m=drift)
        if plant.get("miss"):
            check(
                any(m.get("status") == "no_grip" for m in plant["motions"]),
                "no observed miss",
            )
        if plant.get("shift"):
            check(
                any(isinstance(s, str) and "撤销" in s for s in events_by("feedback")),
                "stale action not cancelled",
            )
        res.update(
            passed=True,
            duration_s=samples[-1]["t"],
            samples=len(samples),
            moves=len(plant["motions"]),
        )
    except (KeyError, ValueError, IndexError) as ex:
        res["error"] = res["error"] or str(ex)
    return res


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("folder", type=Path)
    p.add_argument("criterion", choices=["blue", "orange", "near", "far"])
    a = p.parse_args()
    result = evaluate(a.folder, a.criterion)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    raise SystemExit(0 if result["passed"] else 1)
