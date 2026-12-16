# Development

Use Node.js 22.18 or later, Python 3.10 or later, and stable Rust with rustup. Node runs the TypeScript modules directly. Run commands from the project root.

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm run build:desktop
npm start
```

Open the loopback address printed by the server. The default port is 8787. The server starts offline unless an upstream is configured. Set `PYTHON` if Python is installed under a different command name.

## Project layout

| Directory | Contents |
| --- | --- |
| `src/` | Workbench entry point, HTML and styles |
| `core/` | Rust inverse kinematics, joint and velocity checks, actuator mapping and RGB-D measurements |
| `src/runtime/` | Typed WASM bindings, solver clock, telemetry, worker and native command transport |
| `src/planning/` | Planner protocol, perception, closed-loop state and model settings |
| `src/robots/` | Robot profiles, controllers and analytic inverse kinematics |
| `src/simulation/` | MuJoCo physics, robot kinematics, motion and resource binding |
| `src/ui/` | Three.js scene, robot views, URDF inspector and help |
| `src-tauri/` | Desktop shell, native file dialogs and credential storage |
| `assets/` | Example URDF files and the [G2 model with attribution](assets/g2/NOTICE.md) |
| `server/` | Optional local gateway |
| `scripts/` | Web builds and distribution packaging |
| `tests/` | Offline tests, UI checks and opt-in live model tests |
| `tools/field/` | Optional Python evaluation and replay tools |

## Closed-loop execution

| Layer | Responsibility | Output |
| --- | --- | --- |
| System 2 · [Mission](src/planning/mission.js) | Interpret observations, maintain the task plan, landmarks and checks, decide when to retry or finish | One validated intent and permitted references |
| System 1 · [MotionExecutor](src/simulation/executor.js) | Bind a robot group, compile waypoints and IK, manage docking, parking, handoff and return | A bounded trajectory or a rejection before any motion |
| System 0 · [Plant](src/simulation/plant.js) and [servo](src/simulation/servo.js) | Validate setpoints, step MuJoCo every 2 ms and sample contacts every 10 ms | Measurements, accumulated contact time and latched controller faults |

System 1 accepts one segment at a time. The planner can set `allow_slowdown: true` on `move_tcp`, `retry` or `set_gripper` to extend individual segments that exceed a speed limit. The next observation reports changes in `last_path.timings`. On G2, `avoid_obstacles: true` also allows a lower intermediate arc if it passes inverse kinematics and collision checks with the original endpoints. A controller fault stops execution.

The [offline demo](src/simulation/offline-motion.js) owns the fixed pick sequence. [Local scoring](src/simulation/scoring.js) can audit the final scene independently. Keep both out of visual observations. The [policy adapters](src/planning/policies.js) provide protocol previews only. Run `node tests/unit/layers-test.mjs` to exercise the three layers without a browser or an API key.

System 2 receives recent completed motions with measured duration, contact time and the resulting pose. Only truth mode includes initial object positions and support heights. The shared IK samples describe robot kinematics. Each sample passes a continuous approach and descent check for both arms in the standard posture. A sample provides no occupancy or collision guarantee.

## Motion runtime

The [control loop](src/planning/control-loop.ts) owns decision deadlines, cancellation and retries. The [executor](src/simulation/executor.js) binds one action to a motion plan. Rust computes the serial-chain inverse kinematics and checks velocity and position limits. The controller still owns path selection and decides whether an action permits retiming.

The [solver clock](src/runtime/clock.ts) requests at most one batch at a time. The render loop only refreshes the scene. A batch covers at most 150 steps of 2 ms each. Pause, reset and a changed plan invalidate outstanding work before it can change the scene. Contact checks run every five steps and telemetry samples every 25 steps. The worker receives actuator commands and simulation state. Model requests and camera frames stay outside the physics worker.

Tauri expands G2 actuator commands in native Rust through one binary IPC call per batch. Browser builds run the same operation in the worker using the Rust WASM module. Both use the same MuJoCo WASM build. Manual jogging, direct single steps and Node tools use the synchronous solver. If the worker is unavailable the workbench logs a warning and continues locally. A new plant with actuator activation or history state must extend the snapshot contract before using background integration.

RGB-D processing uses the rendered RGBA and packed depth buffers. The camera calibration and the original image remain in the frontend. Pure RGB mode skips depth decoding.

Run these checks after building the workbench.

- `npm run test:core` runs native Rust unit tests, TypeScript checks and a 5,250-step solver comparison. It checks feedback at 50 ms intervals and tests cancellation and synchronous handoff.
- `npm run bench:motion` measures 150 G2 inverse-kinematics probes, path compilation, synthetic RGB-D processing and a synchronous grasp. Set `CHROMIUM` and add `-- --browser` to measure frame intervals during a separate offline 2× playback. Append `--software` to force SwiftShader. Compare medians on the same host. These timings exclude model calls.
- `npm run test:desktop` checks the background worker, paused and discarded batches, desktop CSP and workbench controls using Chromium.
- `cargo run --release --locked --manifest-path src-tauri/Cargo.toml --features custom-protocol --example servo_smoke` opens a temporary native test window and checks that the G2 task completes through native IPC and the worker. It uses a private webview and exposes no keychain commands.

## Live Flash benchmark

Run `npm run build:desktop`, set `CHROMIUM` and supply `EL_API_KEY` through the process environment. This test sends scene observations and, in the visual modes, camera frames to the official DeepSeek API. It incurs charges for up to 24 requests per case. Start with one or two cases.

```sh
npm run test:flash:live -- scan pick
```

Run `npm run test:flash:live -- --reliability` to repeat fixed pick, shifted-layout, hold, occlusion and blocked-destination cases. The default is two runs per case. Set `EL_RUNS=1` for a shorter run or `EL_RUNS=3` for a larger sample. The output includes `summary.json` with planned cases, upstream status codes and the physical success rate for scored cases. An authentication failure stops scheduling new cases.

| Cases | Mode | Evidence |
| --- | --- | --- |
| `scan`, `orange`, `missing` | RGB | Head movement, reported colors and count, tray placement or safe refusal |
| `blue` | RGB-D | Tray placement and untouched orange block |
| `wait`, `dock` | Truth | Simulation time, head angle and base posture sequence |
| `pick`, `bench` | Truth | Contact and final placement on G2 and the fixed arm |
| `hold`, `clear`, `shift`, `swap` | Truth | Sustained lift, 6 cm translation, 10 cm translation at the tray rim and a two-object swap |

The runner uses the bundled workbench with 2× playback and up to three concurrent cases. The browser handles planning and simulation. A Node relay adds credentials only for the fixed official endpoint. Review the per-case JSON under `artifacts/live/` or set `EL_OUT`. Compare builds using the recorded SHA-256. Wall time includes rendering and local contention. API time measures the upstream request through the complete response. Simulation time follows the physics clock. Position checks use the exported run, independent of the model's completion claim.

## Extending the workbench

- Define fixed arms in [the catalog](src/robots/catalog.js). The renderer and controller share the same geometry and camera definition. For a new mechanism, register a driver in [controller.js](src/robots/controller.js) and provide its physics and view implementations. Keep device-specific joint names in the profile or driver. A fixed-base run binds one arm. G2 can change arms after parking and select a new posture after returning home.
- Add a model adapter alongside [openai.js](src/planning/providers/openai.js) and register it in [index.js](src/planning/providers/index.js). Implement URL resolution, request headers and body, and response extraction. Add a distinct credential account to `planner_entry` in the desktop shell. Keep retry, cancellation and redaction in the shared transport.
- All cloud instructions use [the v4 task protocol](src/planning/task.js). Keep [sensor filtering](src/planning/visual-observation.js) and [image measurements](src/planning/tasks/locate.js) independent of simulator scoring. New instructions should exercise the same [action schema](src/planning/actions.js). Add scenario fixtures to [the task tests](tests/ui/tasks.mjs).
- Run `node tests/unit/compatibility-test.mjs` for the offline combination checks and `npm run test:vision:native` for the Messages and generateContent browser fixtures. These tests use simulated responses and require no credentials.

## Builds and tests

- `npm run build` compiles the robot model and produces `dist/RUA-SIM.html`. The desktop build also creates the split HTML and JavaScript files used by Tauri.
- Vercel builds each push to `main` with `scripts/build-vercel.sh` and publishes only `dist/web/index.html` at [rua-sim.vercel.app](https://rua-sim.vercel.app). The hosted workbench keeps planner settings and keys in page memory. No provider secrets are needed for deployment.
- For native development, install stable Rust and the platform dependencies used in the [build workflow](.github/workflows/build.yml). Run `npm run desktop:dev` or `npm run desktop:build`.
- After `npm run build:desktop`, set `CHROMIUM` to a Chromium executable. Run `npm test`, `npm run test:desktop` and `npm run test:vision`. Run `cargo test --locked --manifest-path src-tauri/Cargo.toml` for the native shell.
- The live tests under `tests/live/` call an external provider and can incur charges. Keep API keys in the local environment. Review exported messages before sharing them.
- For the optional evaluation tools, run `npm run field:export` after building, then install the dependencies listed in `tools/field/requirements.txt` in a separate Python environment. Replay tests use local data under `tools/field/rua-results/`.

Keep credentials, generated builds, screenshots from test runs and experiment records out of source control. The build workflow collects only the files under the relevant platform directory in `artifacts/release/`.
