"""Planner boundary. Does not import simulator, hardware or scoring."""

import json
import os
import time
from urllib.parse import urlsplit

import requests

INTENT = """根据用户指令和初始观测，选择要求的最终物体与目的地，不考虑中间搬运。最远选初始距离数值最大的桌面物体，最近选最小的。若指令含糊、矛盾或无法表示，选择 stop。只返回 JSON {"choice":"一个可选键名"}。"""
PROMPT = """选择一个操作，输出 JSON {"choice":"一个可选键名"}。你不能修改最终目标。先检查目标托盘当前装了什么。
规则：如果已放好目标方块，选 done。如果目标托盘装着其他方块，将该盘里的原有方块移到空盘，不能将桌面的目标放错盘。如果目标托盘为空，则放入目标方块。根据相机和故障反馈判断是否重试。无法完成时选 stop。"""


def decide(task, scene, last, options, log, intent=False):
    url = os.environ["EL_CHAT_URL"]
    model = os.environ["EL_MODEL"]
    u = urlsplit(url)
    if (
        not (
            u.scheme == "https"
            or u.scheme == "http"
            and u.hostname in ["127.0.0.1", "localhost"]
        )
        or u.username
        or u.password
        or u.query
        or u.fragment
    ):
        raise ValueError("unsafe endpoint")
    headers = {}
    if os.getenv("EL_API_KEY") and u.scheme == "https":
        headers["Authorization"] = "Bearer " + os.environ["EL_API_KEY"]
    user = {"用户任务": task, "当前观测": scene, "上次动作": last, "可选动作": options}
    body = dict(
        model=model,
        messages=[
            dict(role="system", content=INTENT if intent else PROMPT),
            dict(role="user", content=json.dumps(user, ensure_ascii=False)),
        ],
        stream=False,
        temperature=0,
        max_tokens=32,
        response_format={"type": "json_object"},
    )
    start = time.monotonic()
    log("request", body)
    r = requests.post(
        url, json=body, headers=headers, allow_redirects=False, timeout=(5, 65)
    )
    if r.status_code != 200:
        raise RuntimeError("model HTTP " + str(r.status_code))
    packet = r.json()
    content = packet["choices"][0]["message"]["content"]
    log(
        "response",
        dict(
            content=content,
            model=packet.get("model"),
            response_id=packet.get("id"),
            usage=packet.get("usage"),
            latency_s=round(time.monotonic() - start, 3),
        ),
    )
    if content.startswith("```json\n") and content.rstrip().endswith("```"):
        content = content.rstrip()[8:-3]
    act = json.loads(content)
    if (
        type(act) != dict
        or set(act) != {"choice"}
        or type(act["choice"]) != str
        or act["choice"] not in options
    ):
        raise ValueError("invalid action")
    return act["choice"]
