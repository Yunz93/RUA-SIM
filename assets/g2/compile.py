"""Compile the bundled G2 URDF and collision STLs. Python 3, standard library only."""

from collections import Counter
from hashlib import sha256
from pathlib import Path
from math import sin, cos, isfinite
import json
import re
import struct
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent


def require(condition, message):
    if not condition:
        raise ValueError(message)


def vec(value):
    v = list(map(float, value.split()))
    require(len(v) == 3 and all(map(isfinite, v)), value)
    return v


def origin(node):
    a = node.find("origin")
    if a is None:
        return [0, 0, 0], [0, 0, 0, 1]
    angles = vec(a.get("rpy", "0 0 0"))
    x, y, z = [sin(t / 2) for t in angles]
    u, v, w = [cos(t / 2) for t in angles]
    return vec(a.get("xyz", "0 0 0")), [
        x * v * w - u * y * z,
        u * y * w + x * v * z,
        u * v * z - x * y * w,
        u * v * w + x * y * z,
    ]


def inertia(node):
    pos, (x, y, z, w) = origin(node)
    rotation = [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ]
    a, b, c, d, e, f = [
        float(node.find("inertia").get("i" + k))
        for k in ("xx", "yy", "zz", "xy", "xz", "yz")
    ]
    tensor = [[a, d, e], [d, b, f], [e, f, c]]
    values = [
        sum(
            rotation[i][k] * tensor[k][l] * rotation[j][l]
            for k in range(3)
            for l in range(3)
        )
        for i, j in ((0, 0), (1, 1), (2, 2), (0, 1), (0, 2), (1, 2))
    ]
    mass = float(node.find("mass").get("value"))
    require(mass > 0, "invalid link mass")
    return dict(mass=mass, com=pos, inertia=values)


def resource(mesh):
    path = mesh.attrib["filename"]
    require(
        path.startswith("package://genie_sim_robot_model/")
        and ".." not in path
        and mesh.get("scale") is None,
        path,
    )
    return path[len("package://") :]


def vertices(data):
    count = struct.unpack_from("<I", data, 80)[0]
    require(len(data) == 84 + count * 50, "invalid binary STL")
    points = {}
    for i in range(count):
        for k in range(3):
            points[struct.unpack_from("<3f", data, 96 + 50 * i + 12 * k)] = None
    return [v for p in points for v in p]


def compile_model(xml):
    robot = ET.fromstring(xml)
    visual = json.loads((ROOT / "visual-map.json").read_bytes())
    require(
        sha256((ROOT / "meshes.json").read_bytes()).hexdigest() == visual["meshes"],
        "invalid visual cache",
    )
    links, meshes, files, joints, counts = {}, {}, {}, [], Counter()
    for node in robot.findall("link"):
        name = node.attrib["name"]
        require(re.fullmatch(r"\w+", name) and name not in links, name)
        link = links[name] = dict(collisions=[])
        if node.find("inertial") is not None:
            link.update(inertia(node.find("inertial")))
        for v in node.findall("visual"):
            path = resource(v.find("geometry/mesh"))
            cached = visual["files"][path]
            require(
                "mesh" not in link and origin(v) == ([0, 0, 0], [0, 0, 0, 1]),
                name + " visual transform unsupported",
            )
            files[path] = sha256((ROOT / path).read_bytes()).hexdigest()
            require(files[path] == cached["sha256"], "rebuild visual cache for " + path)
            link["mesh"] = cached["index"]
        for collider in node.findall("collision"):
            pos, quat = origin(collider)
            (shape,) = collider.find("geometry")
            kind = shape.tag
            c = dict(type=kind, pos=pos, quat=quat)
            counts[kind] += 1
            if kind == "mesh":
                path = resource(shape)
                if path not in meshes:
                    data = (ROOT / path).read_bytes()
                    files[path] = sha256(data).hexdigest()
                    meshes[path] = dict(
                        id="g2mesh" + str(len(meshes)), vertices=vertices(data)
                    )
                c["mesh"] = meshes[path]["id"]
            elif kind == "box":
                c["size"] = [v / 2 for v in vec(shape.attrib["size"])]
            elif kind in ("sphere", "cylinder"):
                c["size"] = [float(shape.attrib["radius"])]
                if kind == "cylinder":
                    c["size"].append(float(shape.attrib["length"]) / 2)
            else:
                raise ValueError(kind)
            require(all(v > 0 for v in c.get("size", [])), name)
            link["collisions"].append(c)
    ids = set()
    for j in robot.findall("joint"):
        pos, quat = origin(j)
        name = j.attrib["name"]
        require(re.fullmatch(r"\w+", name) and name not in ids, name)
        ids.add(name)
        joint = dict(
            name=name,
            parent=j.find("parent").attrib["link"],
            child=j.find("child").attrib["link"],
            type=j.attrib["type"],
            pos=pos,
            quat=quat,
        )
        require(joint["type"] in ("fixed", "continuous", "revolute"), name)
        if joint["type"] != "fixed":
            joint["axis"] = vec(j.find("axis").attrib["xyz"])
            for key in ("lower", "upper", "effort", "velocity"):
                joint[key] = float(j.find("limit").attrib[key])
            require(
                joint["effort"] > 0
                and joint["velocity"] > 0
                and (joint["type"] == "continuous" or joint["upper"] > joint["lower"]),
                name,
            )
        m = j.find("mimic")
        if m is not None:
            joint.update(
                mimic=m.attrib["joint"],
                ratio=float(m.get("multiplier", "1")),
                mimicOffset=float(m.get("offset", "0")),
            )
        joints.append(joint)
    parents = {j["child"]: j["parent"] for j in joints}
    require(
        len(parents) == len(joints)
        and links.keys() - parents.keys() == {"base_link"}
        and parents.keys() <= links.keys(),
        "invalid tree",
    )
    for j in joints:
        require("mimic" not in j or j["mimic"] in ids, j["name"])
        seen = set()
        n = j["child"]
        while n != "base_link":
            require(n not in seen, n)
            seen.add(n)
            n = parents[n]
    source = dict(
        name=robot.attrib["name"],
        sha256=sha256(xml).hexdigest(),
        links=len(links),
        joints=len(joints),
        moving=sum(j["type"] != "fixed" for j in joints),
        mimic=sum("mimic" in j for j in joints),
        loops=len(robot.findall("loop_joint")),
        mass_kg=sum(l.get("mass", 0) for l in links.values()),
        collision_count=counts.total(),
        collisions=counts,
        collision_meshes=len(meshes),
        visual_meshes=len(visual["files"]),
        assets_sha256=sha256(json.dumps(files, sort_keys=True).encode()).hexdigest(),
    )
    return dict(
        source=source, links=links, joints=joints, meshes=list(meshes.values())
    ), files


if __name__ == "__main__":
    model, files = compile_model((ROOT / "G2.urdf").read_bytes())
    (ROOT / "model.json").write_text(
        json.dumps(model, separators=(",", ":"), allow_nan=False)
    )
    (ROOT / "manifest.json").write_text(
        json.dumps(dict(source=model["source"], files=files), indent=2)
    )
    print("RUA SIM · G2.urdf", model["source"])
