"""Precommit all test cases, invoke the workcell in a fresh process, score only after exit."""

import argparse
import hashlib
import json
import random
import secrets
import subprocess
import sys
from pathlib import Path

from score import evaluate


def main():
    p = argparse.ArgumentParser()
    p.add_argument("folder", type=Path)
    p.add_argument("--seed", type=int, default=secrets.randbits(32))
    p.add_argument("--repeat", type=int, default=1)
    a = p.parse_args()
    out = a.folder
    out.mkdir(parents=True, exist_ok=False)
    rng = random.Random(a.seed)
    cases = []
    for _ in range(a.repeat):
        for criterion, task, flags in [
            (
                "far",
                "把初始桌面上距底盘最远的方块放到灰色托盘。如有占用，先把占位方块移入周转盘。",
                [],
            ),
            (
                "blue",
                "把蓝色方块放到灰色托盘。不要移动别的方块。",
                ["--empty", "--miss"],
            ),
            (
                "near",
                "灰色托盘要放初始桌面上离底盘最近的方块。若灰盘已满，先将原物品移到周转盘。",
                ["--shift"],
            ),
            ("orange", "只将橙色方块移入灰色托盘。", ["--empty"]),
        ]:
            cases.append(
                dict(
                    task=task,
                    criterion=criterion,
                    flags=flags,
                    seed=rng.getrandbits(32),
                )
            )
    config = json.dumps(dict(seed=a.seed, cases=cases), ensure_ascii=False, indent=2)
    (out / "cases.json").write_text(config)
    print("case sha256", hashlib.sha256(config.encode()).hexdigest(), flush=True)
    results = []
    for n, c in enumerate(cases):
        folder = out / str(n)
        print(n, c, flush=True)
        status = subprocess.run(
            [
                sys.executable,
                str(Path(__file__).with_name("trial.py")),
                "--seed",
                str(c["seed"]),
                "--out",
                str(folder),
                "--task",
                c["task"],
                *c["flags"],
            ]
        )
        try:
            r = evaluate(folder, c["criterion"])
        except Exception as ex:
            r = dict(passed=False, error=str(ex))
        if status.returncode:
            r["passed"] = False
        results.append(r)
        print(r, flush=True)
        (out / "scores.json").write_text(
            json.dumps(results, ensure_ascii=False, indent=2)
        )
    print(sum(x["passed"] for x in results), "/", len(results))
    return int(not all(x["passed"] for x in results))


if __name__ == "__main__":
    sys.exit(main())
