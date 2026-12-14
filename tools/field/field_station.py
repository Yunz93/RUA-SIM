"""Real camera + optional GDK ROS2 telemetry. No writes to the G2 control bus."""

import argparse
import json
import threading
import time
from pathlib import Path

import cv2 as cv
import numpy as np

from loop import run
from vision import Vision


def state(msg):
    names = list(msg.name)
    pos = np.asarray(msg.position, float)
    if (
        not names
        or len(set(names)) != len(names)
        or len(names) != len(pos)
        or len(msg.error_code) != len(pos)
        or any(msg.error_code)
        or not np.isfinite(pos).all()
    ):
        raise RuntimeError("invalid or faulted GDK joint state")
    return dict(zip(names, pos.tolist()))


class GdkMonitor:
    def __init__(self, config, out):
        import rclpy
        from genie_msgs.msg import JointState
        from rclpy.qos import qos_profile_sensor_data

        rclpy.init()
        self.node = rclpy.create_node("rua_sim_observer")
        self.ros = rclpy
        self.file = (out / "gdk.jsonl").open("w")
        self.error = ""
        self.latest = None
        self.samples = []
        self.required = config["arm_joint_names"]
        if not isinstance(self.required, list) or len(set(self.required)) < 7:
            raise ValueError("configure measured arm joint names")
        self.node.create_subscription(
            JointState,
            config.get("joint_topic", "/hal/joint_state"),
            self.receive,
            qos_profile_sensor_data,
        )
        self.thread = threading.Thread(
            target=rclpy.spin, args=(self.node,), daemon=True
        )
        self.thread.start()

    def receive(self, msg):
        try:
            stamp = msg.header.stamp.sec + msg.header.stamp.nanosec * 1e-9
            if abs(time.time() - stamp) > 0.4:
                raise ValueError("check clock sync")
            q = state(msg)
            values = np.array([q[n] for n in self.required])
            now = time.monotonic()
            if self.latest and (stamp <= self.latest[1] or now - self.latest[0] > 0.5):
                raise ValueError("telemetry gap")
            if not self.latest or now - self.latest[0] >= 0.02:
                self.file.write(json.dumps(dict(t=stamp, position=q)) + "\n")
                self.samples.append((now, values))
                self.latest = (now, stamp)
        except Exception as e:
            self.error = str(e)

    def check(self):
        if self.error or not self.latest or time.monotonic() - self.latest[0] > 0.4:
            raise RuntimeError("GDK unavailable: " + self.error)

    def close(self):
        self.ros.shutdown()
        self.thread.join(3)
        self.node.destroy_node()
        self.file.close()


class Camera:
    def __init__(self, cfg, out, mode):
        self.out = out
        self.mode = mode
        self.cfg = cfg
        self.K = np.array(cfg["K"], float)
        self.dist = np.array(cfg["distortion"], float)
        if (
            self.K.shape != (3, 3)
            or not np.isfinite(self.K).all()
            or not np.isfinite(self.dist).all()
        ):
            raise ValueError("camera calibration")
        if type(cfg["device"]) != int or cfg["device"] < 0:
            raise ValueError("require a local camera index")
        self.cam = cv.VideoCapture(cfg["device"])
        self.cam.set(cv.CAP_PROP_FRAME_WIDTH, cfg["resolution"][0])
        self.cam.set(cv.CAP_PROP_FRAME_HEIGHT, cfg["resolution"][1])
        self.cam.set(cv.CAP_PROP_BUFFERSIZE, 1)
        if not self.cam.isOpened():
            raise RuntimeError("cannot open camera")
        self.monitor = GdkMonitor(cfg, out) if mode == "gdk" else None
        self.evidence = []
        if self.monitor:
            time.sleep(2)

    def frame(self):
        if self.monitor:
            self.monitor.check()
        for _ in range(5):
            if not self.cam.grab():
                raise RuntimeError("no new camera frame")
        ok, image = self.cam.retrieve()
        if not ok or list(image.shape[1::-1]) != self.cfg["resolution"]:
            raise RuntimeError("invalid camera size")
        if self.monitor:
            self.monitor.check()
        return cv.cvtColor(image, cv.COLOR_BGR2RGB)

    def base(self):
        v = float(self.cfg["fixed_base_y_m"])
        if not 0.5 < v < 1.8:
            raise ValueError("calibrate the stationary base position")
        return v

    def transfer(self, src, dest):
        if self.mode == "observe":
            raise RuntimeError("observe only")
        # No trajectory or low-level joint command is generated on this path.
        req = dict(
            source_xy_m=src["xy"].tolist(),
            source_bottom_m=src["z"],
            tray_xy_m=dest.tolist(),
            frame="table_z_up",
        )
        with (self.out / "proposals.jsonl").open("a") as f:
            f.write(
                json.dumps(
                    dict(
                        version="el.proposal/1",
                        time=time.time(),
                        mode=self.mode,
                        proposal=req,
                    )
                )
                + "\n"
            )
        print("仅显示本次提案，程序不下发运动", json.dumps(req, ensure_ascii=False))
        start = time.monotonic()
        req["start"] = time.time()
        if self.monitor:
            self.monitor.check()
        answer = input(
            "现场人员检查工位后，用经确认的本机技能完成单次搬运并退出视野。输入 recorded 或 miss 记录结果，其他输入立即终止："
        ).strip()
        if answer not in ("recorded", "miss") or time.monotonic() - start > 180:
            raise RuntimeError("operator abort / timeout")
        if self.monitor:
            self.monitor.check()
            samples = np.array([x for t, x in self.monitor.samples if t > start])
            if len(samples) < 10 or np.max(np.ptp(samples, axis=0)) < 0.025:
                raise RuntimeError("no G2 arm motion measured")
            req["arm_motion_rad"] = float(np.max(np.ptp(samples, axis=0)))
        req["end"] = time.time()
        req["operator"] = answer
        self.evidence.append(req)
        return "no_grip" if answer == "miss" else "operator_report"

    def close(self):
        self.cam.release()
        if self.monitor:
            self.monitor.close()


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--config", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--task")
    p.add_argument("--mode", choices=["observe", "assisted", "gdk"], default="observe")
    a = p.parse_args()
    cfg = json.loads(a.config.read_text())
    a.out.mkdir(parents=True)
    if a.mode != "observe" and not a.task:
        p.error("task required")
    keys = ["K", "distortion", "resolution", "fixed_base_y_m", "arm_joint_names"]
    (a.out / "calibration.json").write_text(
        json.dumps({k: cfg.get(k) for k in keys}, indent=2)
    )
    robot = Camera(cfg, a.out, a.mode)
    status = "incomplete"
    try:
        if a.mode == "observe":
            rgb = robot.frame()
            cv.imwrite(str(a.out / "scene.png"), rgb[:, :, ::-1])
            print(Vision(robot.K, robot.dist).read(rgb))
            status = "observed"
        else:
            status = run(robot, a.task, a.out)
    finally:
        robot.close()
        (a.out / "station.json").write_text(
            json.dumps(
                dict(
                    source=a.mode,
                    status=status,
                    automatic_motion=False,
                    operations=robot.evidence,
                ),
                ensure_ascii=False,
                indent=2,
            )
        )


if __name__ == "__main__":
    main()
