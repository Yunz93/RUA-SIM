"""Convert the specified Apache-2.0 GenieSim G2 Xacro to offline kinematic and display data."""

from pathlib import Path
import sys, tempfile, xacro, xml.etree.ElementTree as ET, json
import numpy as np, trimesh

repo = Path(sys.argv[1]).resolve()
out = Path(__file__).parent
g2 = Path("robots/genie/g2")
with tempfile.TemporaryDirectory() as tmp:
    for f in (repo / g2).rglob("*.xacro"):
        p = Path(tmp) / f.relative_to(repo)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(f.read_text().replace("$(find genie_sim_robot_model)", tmp))
    doc = xacro.process_file(str(Path(tmp) / g2 / "g2_crs_omnipicker.urdf.xacro"))
    xml = doc.toxml().replace(Path(tmp).as_posix() + "/", "").replace(tmp + "/", "")
    robot = ET.fromstring(xml)
    (out / "G2.urdf").write_text(xml)
from hashlib import sha256
import shutil

files, geos = {}, {}
for m in robot.findall(".//mesh"):
    path = Path(m.attrib["filename"].split("://")[1])
    assert path.parts[0] == "genie_sim_robot_model" and ".." not in path.parts
    target = out / path
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(repo / Path(*path.parts[1:]), target)
for m in robot.findall("link/visual/geometry/mesh"):
    path = out / m.attrib["filename"].split("://")[1]
    files.setdefault(path, len(files))
import base64


def encode(a, dtype):
    return base64.b64encode(np.asarray(a, dtype=dtype).tobytes()).decode()


for path, mid in files.items():
    parts = geos[mid] = []
    scene = trimesh.load_scene(path)
    for mesh in scene.dump():
        color = mesh.visual.material.main_color[:3]
        if "arm/" in path.as_posix():
            tone = (
                "white"
                if path.stem not in ["arm_link2", "arm_link4", "arm_link6"]
                else "gray"
            )
        elif "gripper/" in path.as_posix():
            tone = "dark" if "link4" in path.stem or "camera" in path.stem else "gray"
        elif color[0] > color[2] + 50.0:
            tone = "orange"
        else:
            tone = "white" if color[0] >= 100 else "dark"
        mesh.merge_vertices(merge_norm=True, merge_tex=True)
        if len(mesh.faces) > 2400:
            mesh = mesh.simplify_quadric_decimation(face_count=2400)
        assert len(mesh.vertices) < 65536 and abs(mesh.vertices).max() < 1.6
        parts.append(
            [
                tone,
                encode(np.round(mesh.vertices * 20000), "<i2"),
                encode(mesh.faces, "<u2"),
            ]
        )
(out / "meshes.json").write_text(json.dumps(geos, separators=(",", ":")))

cache = dict(
    meshes=sha256((out / "meshes.json").read_bytes()).hexdigest(),
    files={
        p.relative_to(out).as_posix(): dict(
            index=n, sha256=sha256(p.read_bytes()).hexdigest()
        )
        for p, n in files.items()
    },
)
(out / "visual-map.json").write_text(json.dumps(cache, indent=2))
print("Run npm run build to compile G2.urdf and its collision meshes.")
