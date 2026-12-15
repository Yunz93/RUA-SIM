# RUA SIM demonstrations

A `rua.episode/1` JSON file contains one G2 simulation. The recorder captures a control input and its resulting measurement every five MuJoCo steps (10 ms). It does not send recordings to a model.

The demo library exports selected recordings as `rua.episode-library/1`, with an `episodes` array of regular `rua.episode/1` entries. The library imports either representation. Pass one episode at a time to the HDF5 converter.

- `meta` identifies the robot, ordered arm joints (left then right), initial layout, friction, instruction, rates and status. Values of `status` are `complete`, `limit` (60 s) or `interrupted`. Check this before training. The layout uses viewport units (0.3 m, Y up). The initial snapshot uses the simulator’s native coordinates and joint order.
- `steps[].t_s` is elapsed simulation time at the end of the sample. `input.left` and `input.right` give normalized motion (right, forward, up), wrist turn and grip state. Lower-rate exports retain all control inputs in `inputs_100hz`. The last sample is always retained, even for a partial interval.
- `action` includes 14 joint targets in radians, gripper commands in metres, wrist yaw in radians and two TCP targets. `obs` contains measured arm joints, pad gaps in metres, contact counts, TCP positions, full MuJoCo robot positions in native order and poses of movable objects. TCP and object coordinates use metres in the Z-up planner frame. Object quaternions use XYZW. Static trays are in the layout.
- `frames_jpeg` contains optional JPEG data URLs, camera calibration and a zero-based `frame_index` into the exported steps. For example, the first image at 0.1 s maps to index 9 at 100 Hz and index 1 at 20 Hz.

## HDF5

Install `h5py` and run `python tools/field/convert_episode.py episode.json demo.h5`. Choose a new output path. The converter does not overwrite files.

The root attributes contain the schema, JSON metadata and object IDs. The first axis of `action/*` and `obs/*` follows `t_s`. The first axis of `inputs_100hz/*` always follows the control clock. Optional `camera/jpeg` rows contain raw JPEG bytes, aligned with `camera/frame_index` and `camera/calibration`.
