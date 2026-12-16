#!/usr/bin/env bash
set -euo pipefail

# The Vercel build image may not include Rust or the WebAssembly target.
export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"
if ! command -v rustup >/dev/null; then
  curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs |
    sh -s -- -y --profile minimal --no-modify-path --default-toolchain none
fi
export RUSTUP_TOOLCHAIN=1.93.0
rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal --target wasm32-unknown-unknown

npm run build
mkdir -p dist/web
cp dist/RUA-SIM.html dist/web/index.html
