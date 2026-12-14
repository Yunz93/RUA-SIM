# Development

Use Node.js 22.12 or later and Python 3.10 or later. Run commands from the project root.

```sh
npm ci
npm run build:desktop
npm start
```

Open the loopback address printed by the server. The default port is 8787. The server starts offline unless an upstream is configured. Set `PYTHON` if Python is installed under a different command name.

## Project layout

| Directory | Contents |
| --- | --- |
| `src/` | Workbench entry point, HTML and styles |
| `src/planning/` | Planner protocol, perception, closed-loop state and model settings |
| `src/simulation/` | MuJoCo physics, robot kinematics, motion and resource binding |
| `src/ui/` | Three.js scene, robot views, URDF inspector and help |
| `src-tauri/` | Desktop shell, native file dialogs and credential storage |
| `assets/` | Example URDF files and the [G2 model with attribution](assets/g2/NOTICE.md) |
| `server/` | Optional local gateway |
| `scripts/` | Web builds and distribution packaging |
| `tests/` | Offline tests, UI checks and opt-in live model tests |
| `tools/field/` | Optional Python evaluation and replay tools |

## Builds and tests

- `npm run build` compiles the robot model and produces `dist/RUA-SIM.html`. The desktop build also creates the split HTML and JavaScript files used by Tauri.
- For native development, install stable Rust and the platform dependencies used in the [build workflow](.github/workflows/build.yml). Run `npm run desktop:dev` or `npm run desktop:build`.
- After `npm run build:desktop`, set `CHROMIUM` to a Chromium executable. Run `npm test`, `npm run test:desktop` and `npm run test:vision`. Run `cargo test --locked --manifest-path src-tauri/Cargo.toml` for the native shell.
- The live tests under `tests/live/` call an external provider and can incur charges. Keep API keys in the local environment. Review exported messages before sharing them.
- For the optional evaluation tools, run `npm run field:export` after building, then install the dependencies listed in `tools/field/requirements.txt` in a separate Python environment. Replay tests use local data under `tools/field/rua-results/`.

Keep credentials, generated builds, screenshots from test runs and experiment records out of source control. The build workflow collects only the files under the relevant platform directory in `artifacts/release/`.
