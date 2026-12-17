# RUA SIM

**English** · [简体中文](README.zh-CN.md)

**[Try RUA SIM in your browser](https://sim.yunz93.dev)** · No installation required.

[**Download RUA SIM**](#download-rua-sim) · [Dual-arm teleoperation](#g2-dual-arm-teleoperation) · [Watch the demo](docs/media/pick-and-place.mp4) · [Connect a model](#connect-a-model-optional)

Use the on-screen joysticks or keyboard to control both arms of the AgiBot G2 at once. You can also give the robot an instruction to pick up a cube or swap two objects. Both modes work offline. Connect a model to let it choose each move using camera images, gripper contact and motion feedback.

[![G2 picks up a blue cube and places it in the tray](docs/media/preview.gif)](docs/media/pick-and-place.mp4)

[Watch the full demo · MP4 · 25 seconds](docs/media/pick-and-place.mp4)

Recorded in RUA SIM using the offline planner. The video shows the instruction, grasp, placement, return to the starting pose, head camera and collision view.

## Download RUA SIM

### macOS · v0.4.0

Choose the DMG for your Mac’s chip. Open the disk image and drag RUA SIM into Applications.

[Apple Silicon DMG](https://github.com/Yunz93/RUA-SIM/releases/download/v0.4.0/RUA-SIM_0.4.0_aarch64.dmg) · [Intel DMG](https://github.com/Yunz93/RUA-SIM/releases/download/v0.4.0/RUA-SIM_0.4.0_x64.dmg) · [SHA256SUMS](https://github.com/Yunz93/RUA-SIM/releases/download/v0.4.0/SHA256SUMS)

Both DMGs are signed with Developer ID and notarized by Apple.

### Browser, Windows and Linux

Open the [latest release](https://github.com/Yunz93/RUA-SIM/releases/latest) and choose a file under **Assets**. The source archives contain the project files for developers.

| Platform | Download | How to start |
| --- | --- | --- |
| Browser | `RUA-SIM-web.zip` | Extract the ZIP and open `RUA-SIM.html` in a desktop browser with WebGL 2 and WebAssembly enabled. |
| Windows | x64 `.exe` | Run the installer and open RUA SIM from the Start menu. |
| Linux | x64 `.deb` or `.AppImage` | Install the Debian package or make the AppImage executable and open it. |

The workbench opens in Simplified Chinese by default. Choose **English** from the language menu in the top toolbar or under **Settings → Language**. The app remembers your choice on this device. You can switch languages during a task without changing your instruction or restarting the simulation.

## G2 dual-arm teleoperation

In the **G2 workcell**, open **Task** or **Robot** and select **Dual-arm control** while the robot is idle. Wait for the base to dock. Each arm has its own joystick and gripper. Use two fingers on a touchscreen, press keys for both arms at once, or combine the mouse and keyboard. No model or API key is required.

![G2 lifting two cubes at once, with separate joysticks and contact indicators for each arm](docs/media/teleop-en.png)

| Arm | Forward / left / back / right | Up / down | Grip / release |
| --- | --- | --- | --- |
| Left | W / A / S / D | E / Q | F |
| Right | I / J / K / L | O / U | H |

**Try lifting both cubes together**

1. Drag the joysticks to align each gripper with a cube. Directions are relative to the robot. In the screenshot, its left arm holds the orange cube and its right arm holds the blue one. Follow the arrows below each joystick until both horizontal offsets are close to zero. Hold **Shift** or turn on **Precision** for smaller adjustments.
2. A negative Z offset means the gripper is above the cube’s center. Hold **Q** and **U** to lower both grippers. Release each key as its Z offset approaches zero.
3. Press **F** and **H** to close the grippers. Once both panels show **Both pads in contact**, hold **E** and **O** to lift. Lower the cubes onto the table and press **F** or **H** again to release each one independently.

**Space** pauses or resumes control. Switching away pauses the simulation. **Reset** restarts teleoperation from a copy of the initial layout. Select **Exit controls** or press **Esc** to restore the previous workbench.

Rotate the left wrist with **Z / C** and the right wrist with **N / M**. To practice picking up a rotated block, set **Object yaw** in **Properties** before entering manual control.

### Record and replay a demonstration

1. After docking, select **Record**. Enable **Head camera** first to include 640 × 480 JPEGs at 10 Hz. Recording stops at 60 seconds of simulation time. Pauses do not count.
2. Select **Stop recording**. Choose **Physics** to run the inputs through MuJoCo again or **Trajectory** to view the recorded poses. Select **Replay** and choose 0.5×, 1× or 2× speed. Live arm controls are disabled during replay.
3. Completed demos are saved to this device. Open the **Demo library** to find recordings by label, duration and status. Select one to replay or check several to export an archive. The library can import individual JSON recordings and archives.

Open **Export demo** to edit a task label or download `episode.json` at 20, 50 or 100 Hz. Resetting or leaving during recording marks the demo as interrupted.

The [offline converter](tools/field/convert_episode.py) writes HDF5 with timestamps, actions, measurements and optional camera frames. Install `h5py` in your Python environment and run `python tools/field/convert_episode.py episode.json`. See the [data format](tools/field/episode.md) for units and frame alignment.

## Run your first task

1. Open **G2 workcell** and select **Run** to put the orange cube in the tray.
2. To try the blue cube shown in the video, select **Enter instruction**. Replace the text with `Move #c into tray #b` and press **Enter**. In the initial G2 scene, `#c` is the blue cube and `#b` is the gray tray. You can also click the object and tray chips to compose the instruction.
3. Follow **Progress** on the right. A successful run leaves the cube in the tray and returns the robot to its starting pose.

In offline mode, to swap the two cubes, leave the tray empty and enter `Swap the two objects` in the default G2 scene. The arms use the tray to pass the cubes between them. The workbench checks both final positions after the robot returns home.

Join up to four offline steps with `then`. Try `Put the orange cube in the tray, then put the blue cube in the tray` or `Lift the blue cube 8 cm, hold for 2 seconds, then put it back`. The simulator checks each grasp and placement, then verifies the final positions after returning home.

![G2 workbench with the scene tree, task controls and run log](docs/media/workbench-en.png)

| To | Use |
| --- | --- |
| Pause or resume | **Space** or the top playback button |
| Stop a closed-loop run | **Stop** or **Esc** with no dialog open |
| Inspect the workcell | Drag the background to orbit, scroll to zoom, or use the camera menu in the upper left of the viewport |
| Move an object | Select the move tool and drag the object, or edit its coordinates in **Properties** |
| Keep a layout | Choose **Save project** before switching scenes. Use **Open project** to restore the JSON file. |
| Get help | Select **?** in the toolbar or an open dialog |

## Inspect a grasp

| [Transfer](docs/media/transfer.png) | [Head camera](docs/media/camera.png) | [Collision geometry](docs/media/collision.png) |
| --- | --- | --- |
| ![G2 carrying the blue cube](docs/media/transfer.png) | ![The tray from the robot’s head camera](docs/media/camera.png) | ![G2 collision shapes highlighted in orange](docs/media/collision.png) |

- Open **Robot** to switch to **Head camera** or **Collisions**. Changing the viewport does not change the camera feed sent to the planner.
- Try **Physics → Low friction** to see how slipping affects a grasp. Changing the preset resets the run.
- Check **Run log** and **Physics** below the viewport. The download button exports the run record.
- To try your own robot, open **Robot → Import URDF**. Select the URDF and any external STL or OBJ files together, then use **Configure motion group** to assign the end link and gripper. Parallel prismatic fingers along the tool X axis can use `mimic`. Select the end link before the fingers and check the multiplier, offset and opening.

## Connect a model (optional)

1. Open **Connection**. Select **DeepSeek**, **Anthropic Messages** or **Gemini generateContent** to fill in the service address. For the official DeepSeek Flash connection, use `https://api.deepseek.com` and model ID `deepseek-flash`.
2. Enter the model ID and API key. Check the request address and choose a perception mode. The app saves each provider’s settings separately. On desktop, the option to remember a key uses the system credential store.
3. Select **Apply and edit instruction**, enter one instruction and select **Start task**. After each action the model receives a fresh observation and decides whether to continue, retry or finish.

**OpenAI compatible** accepts a base URL or a full Chat Completions endpoint. **HTTP JSON** takes a full POST URL for a service that returns one action following the instructions in each v4 request.

| Mode | What the model receives |
| --- | --- |
| Vision only · RGB | Camera images, calibration and robot feedback. This is the default for external models. |
| Depth assisted · RGB-D | RGB observations plus depth and image-region cues |
| Ground truth | Simulated object identities, poses, dimensions and physical properties for comparison |

Both camera modes require image input. An external service receives the instruction and observations and may charge for each request. A task can use up to 24 rounds. Choose **Offline** to keep the task local.

## Try a closed-loop task

Start each example in the original G2 layout. Try RGB for observation and ground truth for precise distances.

| Goal | Instruction |
| --- | --- |
| Lift with both arms | `Use both arms at once to lift the orange and blue cubes, then put them back.` |
| Observe | `Look down and count the blocks. Report their colors without moving them.` |
| Move one block | `Put the blue block in the gray tray. Leave the orange block where it is.` |
| Move a precise distance | `Move the orange block 6 cm along the negative world X axis. Leave everything else in place.` |
| Test timing | `Lift the blue block 8 cm, hold it still for 2 seconds, then put it back.` |

## Follow the run

- **Progress** shows the total path duration. Scroll through the steps to inspect earlier motions. In **Run log**, expand **Sent** and **Reply** to compare each request and reply. Model response time is separate from simulation time.
- **S2** plans the next action. **S1** checks and executes the path, including docking and arm changes. **S0** reports joint motion and contact. An unreachable path goes back to the planner for adjustment.
- If a request times out, select **Resume** to observe again. If the target overlaps an obstacle, check the requested distance and the available space before retrying. To change the instruction, stop the run and start a new one.
- On completion the robot releases its grip and returns home. **Model reports completion** reports the model’s assessment. **Position verified** means the simulator also checked the final positions against the model’s tolerances.

RUA SIM is a simulator. Verify motions independently before using physical hardware.

## License

RUA SIM code and documentation are licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for credits and [third-party notices](THIRD_PARTY_NOTICES.md) for the G2 model, libraries and use of the RUA SIM name and logo. You can also read the licenses offline in **Help → About & licenses**.
