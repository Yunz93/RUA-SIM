import { maxRounds } from "../../planning/loop.js";
import { plannerTimeoutMs } from "../../planning/transport.js";
import { g2Source } from "../../simulation/g2.js";

export default {
  start: [
    "Run a task",
    "play",
    `
    <h4>Model-guided tasks</h4>
    <p>Connect a model and select Enter instruction. Try “Look down and count the blocks” or “Move the orange cube 6 cm along the negative X axis”. The model chooses each step from fresh observations. G2 can turn its head, dock, change posture and switch arms after parking the active arm.</p>
    <h4>Offline pick and place</h4>
    <p>Type “Put the blue cube in the gray tray” and press Enter. You can also select the object and tray chips. Use #IDs to distinguish similar objects. Preview checks the local path before starting.</p>
    <p>Join up to four steps with “then”. You can also enter “Lift the blue cube 8 cm, hold for 2 seconds, then put it back”.</p>
    <h4>Swap two objects</h4>
    <p>Start with an empty tray in the G2 workcell. Enter “Swap the two objects”. A and B mark the original positions. P and Q mark temporary positions on the tray. The arms take turns. The simulator verifies both positions after the robot returns home.</p>
    <h4>Shortcuts</h4><dl><dt>Submit</dt><dd><kbd>Enter</kbd></dd><dt>New line</dt><dd><kbd>Shift</kbd> + <kbd>Enter</kbd></dd><dt>Pause or resume</dt><dd><kbd>Space</kbd></dd><dt>Close a dialog or stop a task</dt><dd><kbd>Esc</kbd></dd></dl>`,
  ],
  service: [
    "Planner connection",
    "brain",
    `
    <h4>Choose a provider</h4>
    <p>For DeepSeek, Anthropic Messages or Gemini generateContent, enter the model ID and key. Each provider saves settings separately. Check the POST URL after switching.</p>
    <p>OpenAI compatible accepts a base URL or a full Chat Completions endpoint. HTTP JSON expects a full URL and one JSON action following the v4 instructions. Direct connections require cross-origin access.</p>
    <h4>Perception</h4>
    <p>Vision only uses camera images, calibration and robot feedback. RGB-D adds depth samples and image regions. Both require image input and exclude scene ground truth. Ground truth shares object identities, poses, dimensions and physical properties. Offline tasks run locally.</p>
    <h4>DeepSeek Flash</h4>
    <p>The default uses a fast first response and low reasoning on later rounds. For visual tasks you can also choose low reasoning or fast responses throughout.</p>
    <h4>Privacy and costs</h4>
    <p>On the hosted site, refreshing or closing the page clears service settings and keys. The desktop app can store keys in the system credential store. Projects and logs exclude keys. External services receive observations and feedback for up to ${maxRounds} rounds per task and may charge per request.</p>`,
  ],
  scene: [
    "Scenes and cameras",
    "layers",
    `
    <h4>View the scene</h4><p>Drag the background to orbit and scroll to zoom. Choose Head camera to see what G2 sees. The viewport does not affect the camera feed sent to the planner.</p>
    <h4>Place objects</h4><p>Add objects from Assets and drag with Move, or set X and Y in Properties. Coordinates are measured in millimeters from the table center.</p>
    <h4>Save a layout</h4><p>Changing scenes replaces the layout. Select Save project to export a JSON file. Use Open project to restore it. Both actions are also in Settings.</p>`,
  ],
  robot: [
    "Robots and URDF",
    "bot",
    `
    <h4>G2 dual-arm control</h4><p>After docking, drag both sticks or use WASD, E/Q and F for left-arm motion, height and grip. Use IJKL, O/U and H for the right arm. Directions follow the robot.</p>
    <p>Follow the arrows toward the nearest object and lower the gripper when Z is negative. Hold Shift for precision. Grip and check for contact on both pads before lifting. Space pauses and Esc restores the previous workbench. The controls use a copy of the initial layout.</p>
    <h4>Jog the robot</h4><p>Use the Robot tab to move the wheels, torso, head and arms. Starting a jog resets your run. Exiting returns the robot home. Both arms share the same torso and base. The head camera follows its joints.</p>
    <p>Rotate the left wrist with Z/C and the right wrist with N/M.</p>
    <h4>Record and replay</h4>
    <p>After docking, select Record for up to 60 seconds of simulation time. Enable Head camera first to include 10 frames per second. Stop recording and select Physics to simulate the inputs again or Trajectory to review measured poses. Reset interrupts a recording.</p>
    <p>Completed recordings are saved on this device. In the Demo library, select a recording to replay or check several to export an archive. Import individual or archived JSON files. Export demo saves a labeled recording at 20, 50 or 100 Hz.</p>
    <h4>Import URDF</h4><p>Select Robot and Import URDF. Include external STL or OBJ files. Jog the joints, then select Configure motion group and choose an end link and gripper. Joint positions seed inverse kinematics. Virtual pads can substitute for fingers. Parallel prismatic fingers along the tool X axis can use mimic. Select the end link before the fingers.</p>
    <h4>G2 and export</h4><p>The model uses ${g2Source.visual_meshes} simplified DAE meshes from AgibotTech / GenieSim. The source includes the originals. The MuJoCo XML includes the initial layout and collision meshes. Use the start keyframe to reset. Task controllers are separate.</p>
    <p>The simulation uses URDF colliders, adjusted inertia and simulated tire and servo parameters. The gripper uses mimic ratios. The model does not solve ${g2Source.loops} closed kinematic loops. Self-collision checks cover selected links. Verify motions independently before using hardware.</p>`,
  ],
  physics: [
    "Skills and physics",
    "activity",
    `
    <h4>Closed-loop control</h4><p><b>S2 Planning</b> decides what to do, when to retry and when to finish.</p><p><b>S1 Execution</b> checks paths and manages docking and arm changes. It slows segments only when the planner allows it. Rejected paths return to the planner.</p><p><b>S0 Control</b> advances physics every 2 ms, reporting joint and contact feedback. Controller faults stop execution.</p>
    <h4>Grasping</h4><p>The gripper holds objects by friction. Try reducing pad friction or increasing mass to see slipping. Height measures the change in the object center from its initial position. Gravity is 9.81 m/s².</p>
    <h4>Completion</h4><p>The robot releases its grip and returns home. Model reports completion reflects the model’s assessment. When the model supplies positions and tolerances, the simulator also checks placement after returning home. Offline placement requires one stable second in the tray.</p>`,
  ],
  logs: [
    "Logs and troubleshooting",
    "monitor",
    `
    <h4>Inspect a run</h4><p>Expand Sent and Reply in the run log to see each request and response. Export the record with the download button. Runs lists recent results stored locally.</p>
    <h4>Response time</h4><p>Frame capture is timed separately. The app waits for the response body after receiving headers. Visual requests time out after ${plannerTimeoutMs(true) / 1000} seconds. Select Resume to observe again.</p>
    <h4>Motion errors</h4><p>The planner receives feedback on unreachable paths and speed limits. If the planner asks for help, move the target and select Resume. Nudge the target before contact to test recovery. If it slips, check contact on both fingers, friction and mass.</p>`,
  ],
};
