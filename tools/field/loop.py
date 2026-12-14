"""No ground truth or expected answers. Same RGB observation loop for both backends."""

import hashlib
import json
import random
import time

import cv2 as cv
import numpy as np

from brain import decide
from vision import TAGS, TRAYS, Vision

NAMES = {10: "蓝色方块", 11: "橙色方块", 12: "绿色方块", 20: "灰色托盘", 21: "周转盘"}


class Infeasible(Exception):
    pass


def scene(o, t, labels, dist):
    names = {k: NAMES[k] + " " + labels[k] for k in labels}
    loc = {k: names[v["tray"]] if v["tray"] else "桌面" for k, v in o.items()}
    obs = [
        names[k]
        + " 在"
        + loc[k]
        + ("，初始距离" + str(dist[k]) + "毫米" if k in dist else "")
        for k in sorted(o, key=labels.get)
    ]
    actions = [("结束任务", ("done",)), ("停止并上报无法完成", ("stop",))]
    for d in t:
        holder = [k for k, v in o.items() if v["tray"] == d]
        if holder:
            continue
        obs.append(names[d] + " 空闲")
        for k in o:
            actions.append(
                (
                    "将"
                    + loc[k]
                    + "上的"
                    + names[k]
                    + ("（初始距离" + str(dist[k]) + "毫米）" if k in dist else "")
                    + "移入"
                    + names[d],
                    ("move", k, d),
                )
            )
    actions.sort(key=lambda item: hashlib.sha256(item[0].encode()).digest())

    def key(op):
        return TAGS[op[1]] + "_to_" + TRAYS[op[2]] if op[0] == "move" else op[0]

    return (
        obs,
        {key(op): text for text, op in actions},
        {key(op): op for _, op in actions},
    )


def guard(target, action, observed):
    """Check consistency with the model's own declared goal, not the scoring oracle."""
    item, dest = target
    if action[0] == "done":
        return (
            ""
            if observed[item]["tray"] == dest
            else "相机未确认目标物在目标盘，不能宣布完成"
        )
    _, picked, requested = action
    if observed[item]["tray"] == dest:
        return "目标已经到位，拒绝额外搬运"
    if picked == item and requested != dest:
        return "拒绝将目标物放入与任务目标不一致的托盘"
    if picked != item and observed[picked]["tray"] != dest:
        return "拒绝移动与任务无关的工件"
    return ""


def run(robot, task, out, max_calls=8):
    reader = Vision(robot.K, getattr(robot, "dist", None))
    labels = dict(
        zip(
            [*TAGS, *TRAYS],
            random.SystemRandom().sample([f"{x:02X}" for x in range(16, 256)], 5),
        )
    )
    last = "无"
    dist = None
    retries = {}
    frame_id = 0

    def log(tag, data):
        rec = {"event": tag, "time": time.time(), "data": data}
        with (out / "events.jsonl").open("a") as fp:
            fp.write(json.dumps(rec, ensure_ascii=False) + "\n")
        if tag in ["action", "response", "feedback", "error"]:
            print(tag, data, flush=True)

    def read():
        nonlocal frame_id
        im = robot.frame()
        name = f"frame-{frame_id:02}.png"
        frame_id += 1
        if not cv.imwrite(str(out / name), im[:, :, ::-1]):
            raise IOError(name)
        a, b = reader.read(im)
        log(
            "observation",
            dict(
                frame=name,
                objects={
                    labels[k]: [NAMES[k], *v["xy"], v["z"], labels.get(v["tray"])]
                    for k, v in a.items()
                },
                trays={labels[k]: [NAMES[k], *v] for k, v in b.items()},
            ),
        )
        return a, b

    if not task.strip() or len(task) > 500:
        raise ValueError("task length")
    log("task", dict(task=task, ids=labels))
    goal = None
    blocked = set()
    for n in range(max_calls):
        o, t = read()
        base = robot.base()
        if dist is None:
            dist = {
                k: round(1000 * np.linalg.norm(v["xy"] - [0, base]))
                for k, v in o.items()
                if not v["tray"]
            }
        if goal is None:
            obs, _, _ = scene(o, t, labels, dist)
            goals = {
                TAGS[k] + "_to_" + TRAYS[d]: (
                    "最终目标："
                    + NAMES[k]
                    + " "
                    + labels[k]
                    + " 在"
                    + NAMES[d]
                    + " "
                    + labels[d]
                )
                for k in o
                for d in t
            }
            goals["stop"] = "无法确定或任务不支持"
            target = decide(task, obs, last, goals, log, intent=True)
            goal = goals[target]
            if target != "stop":
                goal_ids = next(
                    (k, d)
                    for k in o
                    for d in t
                    if TAGS[k] + "_to_" + TRAYS[d] == target
                )
            log("action", dict(choice=target, description=goal, op="goal"))
            if target == "stop":
                raise RuntimeError("unsupported intent")
            continue
        obs, options, mapping = scene(o, t, labels, {})
        for item in blocked:
            options.pop(item, None)
        choice = decide(goal, obs, last, options, log)
        action = mapping[choice]
        op = action[0]
        log(
            "action",
            dict(
                choice=choice,
                description=options[choice],
                op=op,
                ids=[labels[k] for k in action[1:]],
            ),
        )
        if op == "stop":
            raise RuntimeError("model stopped")
        fresh, trays = read()
        if (
            abs(robot.base() - base) > 0.003
            or any(
                np.linalg.norm(o[k]["xy"] - v["xy"]) > 0.003
                or o[k]["tray"] != v["tray"]
                for k, v in fresh.items()
            )
            or any(np.linalg.norm(t[k] - v) > 0.003 for k, v in trays.items())
        ):
            blocked.clear()
            last = "观测已变化，撤销旧动作，重新决策"
            log("feedback", last)
            continue
        violation = guard(goal_ids, action, fresh)
        if violation:
            last = options[choice] + "，" + violation + "。未执行，请重新决策"
            log("feedback", last)
            if op != "done":
                blocked.add(choice)
            continue
        if op == "done":
            return "model_done"
        _, k, d = action
        if fresh[k]["tray"] == d or any(v["tray"] == d for v in fresh.values()):
            raise RuntimeError("occupied tray")
        retries[k, d] = retries.get((k, d), 0) + 1
        if retries[k, d] > 2:
            raise RuntimeError("attempt limit")
        try:
            result = robot.transfer(fresh[k], trays[d])
        except Infeasible:
            blocked.add(choice)
            last = options[choice] + "，路径不可达，未执行"
            log("feedback", last)
            continue
        blocked.clear()
        after, _ = read()
        ok = after[k]["tray"] == d
        last = options[choice] + (
            "，已成功"
            if ok
            else "，未夹住，物品仍在原处"
            if result == "no_grip"
            else "，相机未确认到位"
        )
        log("feedback", dict(message=last, controller=result, visual_success=ok))
        if result == "transported" and not ok:
            raise RuntimeError("controller and vision disagree")
    raise RuntimeError("decision limit")
