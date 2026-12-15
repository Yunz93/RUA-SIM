# RUA SIM credits and third-party notices

The [Apache License 2.0](LICENSE) covers the original RUA SIM code and documentation. See [NOTICE](NOTICE) for credits. Third-party works retain their own copyrights and licenses.

## Names and logos

RUA SIM reserves its name and logo as brand identifiers, including the artwork in `src-tauri/logo.svg` and its icon variants. You may keep these identifiers in copies of the software, documentation and screenshots and use them to describe the origin of a fork. No permission is granted to brand a different product as RUA SIM or imply endorsement. This does not limit the software rights granted by the Apache License. Third-party names and marks belong to their respective owners.

## Simulator and robot assets

- [MuJoCo](https://github.com/google-deepmind/mujoco/releases/tag/4.1.0) 4.1.0, Google DeepMind, Apache-2.0. RUA SIM uses the JavaScript bindings and WASM binary from `@mujoco/mujoco`. The [upstream notices](licenses/mujoco-4.1.0.txt) cover the broader MuJoCo distribution, including components that may be absent from WASM. They come from `THIRD_PARTY_NOTICES` in the upstream Linux x86-64 release archive (SHA-256 `37ccefc17bbd880239337c1a51622140b19287769130acb619ceccf921eae8a7`).
- [Genie G2](https://github.com/AgibotTech/genie_sim_robot_model/tree/fb6de335f6a293605204a17608cf0b22b1fef6de/robots/genie/g2), AgiBot Inc. The bundled Omnipicker configuration, original meshes and converted assets are described in the [G2 modification notice](assets/g2/NOTICE.md). See AgiBot's [license](assets/g2/LICENSE) and [third-party notices](assets/g2/THIRD_PARTY_NOTICES). The latter cover the upstream catalog, including models outside this distribution.
- [three.js](https://github.com/mrdoob/three.js/blob/r180/LICENSE) 0.180.0, including the rendering helpers, MIT.
- [Lucide](https://github.com/lucide-icons/lucide/blob/0.468.0/LICENSE) 0.468.0, ISC, including portions of [Feather](licenses/feather.txt) by Cole Bemis, MIT.

The offline workbench includes these texts under **Help → About & licenses**. The JavaScript package versions come from [package-lock.json](package-lock.json). The standalone field review includes three.js and the G2 asset notices.

## Desktop and Rust

The Rust standard library is distributed under MIT or Apache-2.0. The desktop app uses Tauri, its single-instance plugin, keyring and tempfile (MIT or Apache-2.0) and rfd (MIT). See [Cargo.lock](src-tauri/Cargo.lock) for the locked dependency graph.

Desktop builds include a target-specific inventory and license texts in `licenses/THIRD_PARTY_NOTICES.txt` and in Help. The inventory includes build dependencies, so a listing does not imply that every crate is linked. Unmodified MPL-2.0 components have version-specific source download links in the inventory. The following upstream files supplement crates that omit license texts from their packages.

| Component | Local copy | Source |
| --- | --- | --- |
| alloc-stdlib | [BSD-3-Clause](licenses/alloc-stdlib.txt) | [Dropbox](https://github.com/dropbox/rust-alloc-no-stdlib/blob/ae42d22078b98549e987d2f03d12df7b984fde47/LICENSE) |
| dlopen2 and dlopen2_derive | [MIT](licenses/dlopen2.txt) | [OpenByteDev](https://github.com/OpenByteDev/dlopen2/blob/cc80e4a0a90d499b677fdf7743699b4b3a43a989/LICENSE) |
| webview2-com and related crates | [MIT](licenses/webview2-com.txt) | [webview2-rs](https://github.com/wravery/webview2-rs/blob/b74dc5e2b394044bea5191052868ce7a106c202c/LICENSE) |
| objc2 and block2 | [Terms](licenses/objc2.md) and [MIT](licenses/objc2-MIT.txt) | [objc2](https://github.com/madsmtm/objc2/blob/8852b424193ca41602281b3d7540d7c8ed51e49a/LICENSE.md) |

## Separate tools and services

Build, test and conversion tools have their own terms. See [package.json](package.json), the [G2 conversion notes](assets/g2/NOTICE.md) and the [field tool requirements](tools/field/requirements.txt). The desktop crate inventory does not cover OS libraries, platform webviews or additional libraries supplied by packaging tools. Check those separately when repackaging. User-supplied assets, models and external API services remain subject to their respective terms.
