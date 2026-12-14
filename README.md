# RUA SIM

**English** · [简体中文](README.zh-CN.md)

Run a pick-and-place task in a simulated robot workcell. Watch the gripper make contact, follow the object into the tray, and inspect what happened from the robot’s head camera. The built-in AgiBot G2 scene runs offline without an API key.

[![G2 picks up a blue cube and places it in the tray](docs/media/preview.gif)](docs/media/pick-and-place.mp4)

[Watch the full demo · MP4 · 25 seconds](docs/media/pick-and-place.mp4)

Recorded in RUA SIM using the offline planner. The video shows the instruction, grasp, placement, return to the starting pose, head camera and collision view.

## Open RUA SIM

| Platform | How to start |
| --- | --- |
| Browser | Extract the web package and open `RUA-SIM.html` in a desktop browser with WebGL 2 and WebAssembly enabled. |
| macOS | Open the DMG for Apple Silicon or Intel, then drag RUA SIM to Applications. |
| Windows | Run the x64 installer and open RUA SIM from the Start menu. |
| Linux | Install the Debian package or make the AppImage executable and open it. |

The interface is in Simplified Chinese. The control names below match the labels on screen.

## Run your first task

1. Open **G2 整机工位** and select **运行** (Run) to put the orange cube in the tray.
2. To try the blue cube shown in the video, select **输入指令** (Enter instruction). Replace the text with `Move #c into tray #b` and press **Enter**. In the initial G2 scene, `#c` is the blue cube and `#b` is the gray tray. You can also click the object and tray chips to compose the instruction.
3. Follow **执行进度** (Progress) on the right. A successful run leaves the cube in the tray and returns the robot to its starting pose.

In offline mode, to swap the two cubes, leave the tray empty and enter `Swap the two objects` in the default G2 scene. The arms use the tray to pass the cubes between them. The workbench checks both final positions after the robot returns home.

![G2 workbench with the scene tree, task controls and run log](docs/media/workbench.png)

| To | Use |
| --- | --- |
| Pause or resume | **Space** or the top playback button |
| Stop a closed-loop run | **终止** or **Esc** with no dialog open |
| Inspect the workcell | Drag the background to orbit, scroll to zoom, or use the camera menu in the upper left of the viewport |
| Move an object | Select the move tool and drag the object, or edit its coordinates in **属性** |
| Keep a layout | Choose **保存项目** before switching scenes. Use **打开项目** to restore the JSON file. |
| Get help | Select **?** in the toolbar or an open dialog |

## Inspect a grasp

| [Transfer](docs/media/transfer.png) | [Head camera](docs/media/camera.png) | [Collision geometry](docs/media/collision.png) |
| --- | --- | --- |
| ![G2 carrying the blue cube](docs/media/transfer.png) | ![The tray from the robot’s head camera](docs/media/camera.png) | ![G2 collision shapes highlighted in orange](docs/media/collision.png) |

- Open **整机** (Robot) to switch to **头部相机** (Head camera) or **显示碰撞体** (Show collision geometry). Changing the viewport does not change the camera feed sent to the planner.
- Try **物理 → 低摩擦** (Physics → Low friction) to see how slipping affects a grasp. Changing the preset resets the run.
- Check **运行日志** (Run log) and **物理数据** (Physics data) below the viewport. The download button exports the run record.
- To try your own robot, open **机器人 → 导入 URDF**. Select the URDF and any external STL or OBJ files together, then use **配置执行组** to assign the end link and gripper.

## Connect a model (optional)

Open **配置服务** (Configure service). Choose **DeepSeek**, **Anthropic Messages** or **Gemini generateContent** to prefill the service address. Enter the model ID and API key. For **OpenAI 兼容**, enter a base URL or the full Chat Completions endpoint. Existing DeepSeek connections work under this option. For **HTTP JSON**, use a POST endpoint that returns one action following the instructions in each v4 request. Each option saves its settings separately. Check the displayed request address, choose a perception mode, then select **应用并编辑指令**. Start a run with **开始闭环**. The model receives feedback after each step and can revise the next motion.

Try `Describe the table without moving anything` or `Move the block 10 cm toward the center and hold it in the air for 3 seconds on the way`. The model chooses actions from the capabilities of the current robot. G2 can dock, withdraw, adjust its posture and switch arms after parking the active arm.

When the model finishes, the robot releases its grip and returns home. **模型确认完成** shows the model’s assessment. **位置验收通过** means the simulator also checked the final positions against tolerances supplied by the model.

| Mode | What the model receives |
| --- | --- |
| 纯视觉自主 · RGB | Camera images, calibration and robot feedback. This is the default for external models. |
| 视觉辅助 · RGB-D | RGB observations plus depth and image-region cues |
| 仿真真值 · Ground truth | Simulated object identities, poses, dimensions and physical properties for comparison |

Both camera modes require image input. External services receive your instruction and observations and may charge per request. Choose **离线规则** to keep the task local. If a visual request times out, select **继续** to observe again and retry.

RUA SIM is a simulator. A successful run does not establish that the same motion is safe on physical hardware.
