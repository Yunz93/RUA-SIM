import argparse
import json
import secrets
from pathlib import Path

from loop import run


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--seed", type=int, default=secrets.randbits(32))
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--task", required=True)
    p.add_argument("--empty", action="store_true")
    p.add_argument("--miss", action="store_true")
    p.add_argument("--shift", action="store_true")
    args = p.parse_args()
    args.out.mkdir(parents=True, exist_ok=False)
    from sim import G, Plant

    robot = Plant(args.seed, not args.empty)
    robot.configure(args.out, args.miss)
    robot.disturb = args.shift
    report = dict(
        seed=args.seed,
        source="simulation",
        urdf=G["source"],
        layout=robot.layout,
        shift=args.shift,
        miss=args.miss,
        status="incomplete",
    )
    try:
        report["status"] = run(robot, args.task, args.out)
    except Exception as ex:
        report["error"] = str(ex)
        raise
    finally:
        robot.log.close()
        robot.close()
        report["motions"] = robot.evidence
        (args.out / "plant.json").write_text(
            json.dumps(report, ensure_ascii=False, indent=2)
        )


if __name__ == "__main__":
    main()
