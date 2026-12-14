"""Compare the solver's model with the original XML, independent of the JS exporter."""

from pathlib import Path
import hashlib
import json
import xml.etree.ElementTree as ET
import unittest

import numpy as np
import mujoco as mj

ROOT = Path(__file__).resolve().parents[2]
G = json.loads((ROOT / "tools/field/g2.json").read_bytes())
MODEL = mj.MjModel.from_xml_string(f"""<mujoco><compiler angle="radian" balanceinertia="true"/>
<asset>{G["assets"]}</asset><worldbody>{G["bodies"]}</worldbody>
<actuator>{G["actuators"]}</actuator></mujoco>""")
XML = (ROOT / "assets/g2/G2.urdf").read_bytes()
ROBOT = ET.fromstring(XML)


def xyz(node):
    return np.fromstring(node.attrib["xyz"], sep=" ")


class SourceModel(unittest.TestCase):
    def test_sources(self):
        manifest = json.loads((ROOT / "assets/g2/manifest.json").read_bytes())
        self.assertEqual(manifest["source"], G["source"])
        self.assertEqual(hashlib.sha256(XML).hexdigest(), G["source"]["sha256"])
        paths = {
            m.attrib["filename"].removeprefix("package://")
            for m in ROBOT.findall(".//mesh")
        }
        self.assertEqual(paths, set(manifest["files"]))
        for path in paths:
            self.assertEqual(
                hashlib.sha256((ROOT / "assets/g2" / path).read_bytes()).hexdigest(),
                manifest["files"][path],
            )

    def test_link_mass_and_collision(self):
        m = MODEL
        self.assertEqual(
            (m.nbody - 1, m.ngeom, m.nmesh, m.nu, m.nq), (56, 74, 17, 46, 53)
        )
        self.assertAlmostEqual(m.body_mass.sum(), 165.28881412419508)
        for link in ROBOT.findall("link"):
            body = m.body(link.attrib["name"])
            mass = link.find("inertial/mass")
            self.assertAlmostEqual(
                float(body.mass[0]),
                float(mass.attrib["value"]) if mass is not None else 0,
            )
            if mass is not None:
                np.testing.assert_allclose(
                    body.ipos, xyz(link.find("inertial/origin")), atol=1e-10
                )
            shapes = link.findall("collision")
            ids = np.flatnonzero(m.geom_bodyid == body.id)
            self.assertEqual(len(shapes), len(ids))
            for c, k in zip(shapes, ids):
                (shape,) = c.find("geometry")
                self.assertEqual(
                    m.geom_type[k], getattr(mj.mjtGeom, "mjGEOM_" + shape.tag.upper())
                )
                if shape.tag == "mesh":
                    self.assertGreaterEqual(m.geom_dataid[k], 0)
                    continue
                if shape.tag == "box":
                    size = np.fromstring(shape.attrib["size"], sep=" ") / 2
                else:
                    size = [float(shape.attrib["radius"])]
                    if shape.tag == "cylinder":
                        size.append(float(shape.attrib["length"]) / 2)
                np.testing.assert_allclose(m.geom_size[k, : len(size)], size)
                np.testing.assert_allclose(
                    m.geom_pos[k], xyz(c.find("origin")), atol=1e-10
                )

    def test_tree_and_servos(self):
        m = MODEL
        for joint in ROBOT.findall("joint"):
            child = m.body(joint.find("child").attrib["link"])
            self.assertEqual(
                m.body_parentid[child.id],
                m.body(joint.find("parent").attrib["link"]).id,
            )
            np.testing.assert_allclose(child.pos, xyz(joint.find("origin")), atol=1e-10)
            if joint.attrib["type"] == "fixed":
                self.assertEqual(m.body_jntnum[child.id], 0)
                continue
            j = m.joint(joint.attrib["name"])
            axis = xyz(joint.find("axis"))
            np.testing.assert_allclose(j.axis, axis / np.linalg.norm(axis), atol=1e-10)
            limit = joint.find("limit").attrib
            if joint.attrib["type"] == "revolute":
                np.testing.assert_allclose(
                    j.range, [float(limit["lower"]), float(limit["upper"])]
                )
            idx = G["names"].index(joint.attrib["name"])
            self.assertEqual(m.actuator_trnid[idx, 0], j.id)
            self.assertAlmostEqual(
                m.actuator_forcerange[idx, 1], float(limit["effort"])
            )
            self.assertAlmostEqual(G["speed"][idx], float(limit["velocity"]))


if __name__ == "__main__":
    unittest.main()
