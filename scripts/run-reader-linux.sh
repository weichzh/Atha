#!/usr/bin/env bash
# Build a reusable Linux candidate; never start a verification session.
set -Eeuo pipefail

usage() {
  printf '%s\n' 'Usage: scripts/run-reader-linux.sh [--build-only [--dictionary-fixtures]] [--release]' \
    '  Build and launch Atha normally. With --build-only, do not open a window;' \
    '  print the preserved application path and prepare its verification fixtures.' \
    '  Add --dictionary-fixtures to prepare release runners for the private dictionary scenario.'
}

build_only=0
dictionary_fixtures=0
profile=debug
while (($#)); do
  case "$1" in
    --build-only) build_only=1 ;;
    --dictionary-fixtures) dictionary_fixtures=1 ;;
    --release) profile=release ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
  shift
done

((!dictionary_fixtures || build_only)) || { usage >&2; exit 2; }
[[ $(uname -s) == Linux ]] || { printf 'This build requires Linux.\n' >&2; exit 1; }
script_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
cd -- "$script_root/.."
cargo_bin=${CARGO_HOME:-$HOME/.cargo}/bin
[[ ! -x $cargo_bin/rustup ]] || export PATH="$cargo_bin:$PATH"

if [[ $profile == release ]]; then
  mise exec -- pnpm --dir reader/app tauri build --no-bundle --ci -- --locked >&2
else
  mise exec -- pnpm --dir reader/app build >&2
  mise exec -- cargo build --locked -p atha-reader-app >&2
fi
cargo_target=$(mise exec -- cargo metadata --locked --no-deps --format-version 1 | jq -er .target_directory)
application=$cargo_target/$profile/atha-reader-app
[[ -s $application && -x $application ]] || { printf 'Linux application was not built.\n' >&2; exit 1; }
((build_only)) || exec "$application"

# Build just the existing fixture generators; run none of their tests here.
# Cargo provides executable paths even if its target directory is overridden.
fixture_paths=$(mise exec -- cargo test --locked -p atha-backend --no-run --message-format=json \
  --test fb2_import --test message_reading --test epub_import)
mkdir -p -- artifacts/local/reader-candidates
candidate=$(mktemp -d -p "$PWD/artifacts/local/reader-candidates" "linux-$profile.XXXXXXXX")
trap 'rm -rf -- "$candidate"' EXIT
mkdir -- "$candidate/fixtures"
cp --reflink=auto -p -- "$application" "$candidate/atha-reader-app"
copy_fixture_executable() {
  local target=$1 name=$2 artifacts=$3 executable
  executable=$(jq -ser --arg target "$target" '
    [.[] | select(.reason == "compiler-artifact" and .target.name == $target and .executable != null) | .executable]
    | select(length == 1) | .[0]
  ' <<<"$artifacts")
  cp --reflink=auto -p -- "$executable" "$candidate/fixtures/$name"
}

for target in fb2_import message_reading epub_import; do
  copy_fixture_executable "$target" "$target" "$fixture_paths"
done
if ((dictionary_fixtures)); then
  dictionary_paths=$(mise exec -- cargo test --locked --release -p atha-backend --no-run \
    --message-format=json --lib --test dictionary_lookup)
  copy_fixture_executable dictionary_lookup dictionary_lookup "$dictionary_paths"
  copy_fixture_executable atha_backend dictionary_unit "$dictionary_paths"
fi

# Preserve the diagnostic kernel from the same source as this candidate. Its
# storage must remain separate from the embedded product's reading state.
{
  cat "$script_root/lib/reader-linux-kernel.js"
  for module in content locator style-module-package reader-themes preferences pagination session navigation \
    interaction content-actions structured-actions reader-state bookmarks search annotation-store \
    annotations message-store conversations diagnostics app; do
    if [[ $module == app ]]; then
      sed 's/^const keyPrefix = .*/const keyPrefix = "atha.reader.probe";/' reader/web/app.mjs
    else
      sed 's/^export //' "reader/web/$module.mjs"
    fi
    printf '\n'
  done
  printf '\nreturn true;\n'
} | jq -Rs --rawfile html reader/atha-reader.html --rawfile theme reader/theme.css \
  --rawfile css reader/atha-reader.css '{script:.,args:[$html,$theme,$css]}' \
  >"$candidate/fixtures/kernel-payload.json"
trap - EXIT
printf '%s\n' "$candidate/atha-reader-app"
