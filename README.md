# RUA SIM

**English** · [简体中文](README.zh-CN.md)

[**Download RUA SIM**](https://github.com/Yunz93/RUA-SIM/releases/latest) · [Watch the demo](docs/media/pick-and-place.mp4) · [Connect a model](#connect-a-model-optional)

Give a simulated robot one instruction, then watch it work from the head camera or a free camera. Try a pick-and-place task or swap two blocks offline with the built-in AgiBot G2. Connect a model to let it choose the next action from camera images, gripper contact and motion feedback.

[![G2 picks up a blue cube and places it in the tray](docs/media/preview.gif)](docs/media/pick-and-place.mp4)

[Watch the full demo · MP4 · 25 seconds](docs/media/pick-and-place.mp4)

Recorded in RUA SIM using the offline planner. The video shows the instruction, grasp, placement, return to the starting pose, head camera and collision view.

## Open RUA SIM

Open [Releases](https://github.com/Yunz93/RUA-SIM/releases/latest) and choose a file under **Assets**. For the quickest start, download `RUA-SIM-web.zip`. The source archives contain the project files for developers.

| Platform | Download | How to start |
| --- | --- | --- |
| Browser | `RUA-SIM-web.zip` | Extract the ZIP and open `RUA-SIM.html` in a desktop browser with WebGL 2 and WebAssembly enabled. |
| macOS | `aarch64.dmg` for Apple Silicon or `x64.dmg` for Intel | Open the disk image and drag RUA SIM to Applications. |
| Windows | x64 `.exe` | Run the installer and open RUA SIM from the Start menu. |
| Linux | x64 `.deb` or `.AppImage` | Install the Debian package or make the AppImage executable and open it. |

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

1. Open **配置服务** (Configure service). Select **DeepSeek**, **Anthropic Messages** or **Gemini generateContent** to fill in the service address. For the official DeepSeek Flash connection, use `https://api.deepseek.com` and model ID `deepseek-flash`.
2. Enter the model ID and API key. Check the request address and choose a perception mode. The app saves each provider’s settings separately. On desktop, the option to remember a key uses the system credential store.
3. Select **应用并编辑指令** (Apply and edit), enter one instruction and select **开始闭环** (Start). After each action the model receives a fresh observation and decides whether to continue, retry or finish.

**OpenAI 兼容** accepts a base URL or a full Chat Completions endpoint. **HTTP JSON** takes a full POST URL for a service that returns one action following the instructions in each v4 request.

| Mode | What the model receives |
| --- | --- |
| 纯视觉自主 · RGB | Camera images, calibration and robot feedback. This is the default for external models. |
| 视觉辅助 · RGB-D | RGB observations plus depth and image-region cues |
| 仿真真值 · Ground truth | Simulated object identities, poses, dimensions and physical properties for comparison |

Both camera modes require image input. An external service receives the instruction and observations and may charge for each request. A task can use up to 24 rounds. Choose **离线规则** to keep the task local.

## Try a closed-loop task

Start each example in the original G2 layout. Try RGB for observation and ground truth for precise distances.

| Goal | Instruction |
| --- | --- |
| Observe | `Look down and count the blocks. Report their colors without moving them.` |
| Move one block | `Put the blue block in the gray tray. Leave the orange block where it is.` |
| Move a precise distance | `Move the orange block 6 cm along the negative world X axis. Leave everything else in place.` |
| Test timing | `Lift the blue block 8 cm, hold it still for 2 seconds, then put it back.` |

## Follow the run

- **执行进度** shows the total path duration. Scroll through the steps to inspect earlier motions. In **运行日志**, expand **发送** and **接收** to compare each request and reply. Model response time is separate from simulation time.
- **S2** plans the next action. **S1** checks and executes the path, including docking and arm changes. **S0** reports joint motion and contact. An unreachable path goes back to the planner for adjustment.
- If a request times out, select **继续** to observe again. If the target overlaps an obstacle, check the requested distance and the available space before retrying. To change the instruction, stop the run and start a new one.
- On completion the robot releases its grip and returns home. **模型确认完成** reports the model’s assessment. **位置验收通过** means the simulator also checked the final positions against the model’s tolerances.

RUA SIM is a simulator. Verify motions independently before using physical hardware.
