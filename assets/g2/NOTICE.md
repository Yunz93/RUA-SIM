# RUA SIM · 智元 G2 模型及修改说明

Copyright 2023-2026 AgiBot Inc.

Modified by RUA SIM contributors in 2026. The derived files include `G2.urdf`, `meshes.json` and `visual-map.json`. The original DAE and STL files retain their upstream terms.

Source: AgibotTech / genie_sim_robot_model, Apache License 2.0.
https://github.com/AgibotTech/genie_sim_robot_model/tree/fb6de335f6a293605204a17608cf0b22b1fef6de/robots/genie/g2

RUA SIM expanded g2_crs_omnipicker.urdf.xacro, retained the link and joint tree, compiled the inertial and collision data for MuJoCo, and simplified, quantized and recolored display meshes. The collision meshes are used as convex hulls. Servo gains, contact materials, mimic targets and bias compensation are simulation settings. No endorsement or hardware validation is implied. See LICENSE and THIRD_PARTY_NOTICES.

G2.urdf 保留上游 package:// 路径，genie_sim_robot_model/ 下含 34 个原始 DAE 和 17 个二进制 STL。原始 XML、资产摘要和各文件 SHA-256 记录在 manifest.json。运行 npm run build 会使用 Python 3.10+ 标准库读取 URDF 和碰撞几何，校验 DAE 与离线显示缓存的一致性，更新浏览器仿真模型。运行 npm run field:export 可生成独立验证工具的模型数据。浏览器导出的 XML 仅包含模型描述，原始网格包含在完整压缩包中。

重建显示缓存是可选流程。使用 Python 3.12、xacro 2.2.0、trimesh 5.2.5、fast-simplification 0.2.0、pycollada 0.9.3、NumPy、SciPy 和 PyYAML。在对应提交的本地仓库外执行 python assets/g2/convert.py /path/to/genie_sim_robot_model 后执行 npm run build。转换器会从生成注释中去除本地临时目录。
