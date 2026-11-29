#!/usr/bin/env bash
# Package a release binary or verify an existing Linux AppImage.

set -Eeuo pipefail

script_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
readonly script_root
repo_root=$(cd -- "$script_root/.." && pwd -P)
readonly repo_root

die() {
  printf 'check-reader-candidate: %s\n' "$1" >&2
  exit 1
}

say() {
  printf '[reader-candidate] %s\n' "$1" >&2
}

usage() {
  printf '%s\n' \
    'Usage: scripts/check-reader-candidate.sh --appimage PATH --fixtures DIR' \
    '       scripts/check-reader-candidate.sh --build-only --application RELEASE_PATH' \
    '  Verify package metadata and real file-association launch, or just package' \
    '  a preserved linux:run --build-only --release application in isolation.'
}

mode=
application=
artifact=
fixtures=
while (($#)); do
  case "$1" in
    --build-only) mode=build; shift ;;
    --application|--appimage|--fixtures)
      [[ -n ${2-} && $2 != --* ]] || die "missing path for $1"
      case "$1" in
        --application) application=$2 ;;
        --appimage) artifact=$2 ;;
        --fixtures) fixtures=$2 ;;
      esac
      shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown option: $1" ;;
  esac
done

if [[ $mode == build ]]; then
  [[ -n $application && -z $artifact && -z $fixtures ]] ||
    die '--build-only requires --application RELEASE_PATH only'
  [[ -f $application && -s $application && -x $application ]] || die 'release application is not an executable file'
  application=$(realpath -e -- "$application")
  command -v mise >/dev/null || die 'mise is required for bundling'
else
  [[ -n $artifact && -n $fixtures && -z $application ]] || { usage >&2; die 'select an existing AppImage and its fixtures'; }
  [[ -f $artifact && -s $artifact && -x $artifact ]] || die 'candidate AppImage is not an executable file'
  artifact=$(realpath -e -- "$artifact")
  [[ -f $fixtures/fb2_import && -x $fixtures/fb2_import ]] || die 'candidate FB2 fixture tool is missing'
  fixtures=$(realpath -e -- "$fixtures")
fi

for command in awk find jq realpath sha256sum stat; do
  command -v "$command" >/dev/null || die "$command is required"
done
[[ $(uname -s) == Linux ]] || die 'this gate requires Linux'

cd -- "$repo_root"
mkdir -p .tmp
run_root=$(mktemp -d -p "$repo_root/.tmp" reader-candidate.XXXXXXXX)
cleanup() {
  local status=$?
  trap - EXIT INT TERM
  rm -rf -- "$run_root"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if [[ $mode == build ]]; then
  if ! command -v patchelf >/dev/null; then
    linuxdeploy=${TAURI_LINUXDEPLOY:-$HOME/.cache/tauri/linuxdeploy-x86_64.AppImage}
    [[ -x $linuxdeploy ]] || die 'patchelf or a cached linuxdeploy AppImage is required'
    tooling_root=$run_root/linuxdeploy-tooling
    mkdir -p -- "$tooling_root"
    (
      cd -- "$tooling_root"
      "$linuxdeploy" --appimage-extract >/dev/null
    )
    [[ -x $tooling_root/squashfs-root/usr/bin/patchelf ]] || die 'cached linuxdeploy has no patchelf'
    export PATH="$tooling_root/squashfs-root/usr/bin:$PATH"
  fi
  [[ -x /usr/lib/gstreamer-1.0/gst-plugin-scanner ]] &&
    export GSTREAMER_HELPERS_DIR=/usr/lib/gstreamer-1.0
  if [[ -f /usr/lib/gstreamer-1.0/libgstpython.so ]]; then
    filtered_plugins=$run_root/gstreamer-plugins
    mkdir -p -- "$filtered_plugins"
    for plugin in /usr/lib/gstreamer-1.0/*; do
      [[ $plugin == */libgstpython.so ]] || ln -s -- "$plugin" "$filtered_plugins/"
    done
    export GSTREAMER_PLUGINS_DIR=$filtered_plugins
  fi
  # Tauri bundle resolves its output via Cargo metadata. Stage only the completed
  # release binary in a fresh target directory; no previous bundle can be reused
  # or overwritten, including when linuxdeploy fails.
  bundle_target=$run_root/target
  mkdir -p -- "$bundle_target/release"
  cp --reflink=auto -p -- "$application" "$bundle_target/release/atha-reader-app"
  say 'packaging the release application in an isolated target directory'
  # linuxdeploy's bundled strip predates the RELR sections used by rolling-release system libraries.
  CARGO_TARGET_DIR="$bundle_target" NO_STRIP=1 \
    mise exec -- pnpm --dir reader/app tauri bundle --bundles appimage --ci >&2
  bundle_root=$bundle_target/release/bundle/appimage

  shopt -s nullglob
  artifacts=("$bundle_root"/*.AppImage)
  (( ${#artifacts[@]} == 1 )) || die 'the build did not produce exactly one AppImage'
  artifact=${artifacts[0]}
  [[ -s $artifact && -x $artifact ]] || die 'the AppImage is empty or not executable'
  mkdir -p artifacts/local/reader-candidates
  candidate_root=$(mktemp -d -p "$repo_root/artifacts/local/reader-candidates" candidate.XXXXXXXX)
  mv -- "$artifact" "$candidate_root/"
  artifact=$candidate_root/$(basename -- "$artifact")
  say "retained the newly built candidate: $artifact"
  printf '%s\n' "$artifact"
  exit 0
fi

artifact_sha=$(sha256sum -- "$artifact" | awk '{print $1}')
artifact_size=$(stat -c '%s' -- "$artifact")
artifact_relative=$(realpath --relative-to="$repo_root" -- "$artifact")

say 'extracting and checking candidate metadata'
(
  cd -- "$run_root"
  "$artifact" --appimage-extract >/dev/null
)
app_dir=$run_root/squashfs-root
launcher=$app_dir/AppRun
[[ -x $launcher ]] || die 'the extracted candidate has no executable AppRun'
mapfile -d '' desktop_files < <(find "$app_dir/usr/share/applications" -maxdepth 1 -type f -name '*.desktop' -print0)
(( ${#desktop_files[@]} == 1 )) || die 'the candidate does not contain exactly one desktop entry'
desktop_file=${desktop_files[0]}
exec_line=$(awk -F= '$1 == "Exec" {sub(/^Exec=/, ""); print; exit}' "$desktop_file")
case "$exec_line" in
  'atha-reader-app %F'|'atha-reader-app %U') ;;
  *) die 'the desktop entry must launch the packaged atha-reader-app with a multi-file placeholder' ;;
esac
[[ -f $app_dir/usr/bin/atha-reader-app && -x $app_dir/usr/bin/atha-reader-app ]] ||
  die 'the desktop executable is missing from the package'
mime_line=$(awk -F= '$1 == "MimeType" {sub(/^MimeType=/, ""); print; exit}' "$desktop_file")
[[ -n $mime_line ]] || die 'the desktop entry has no MIME associations'
for mime in \
  application/epub+zip \
  application/vnd.comicbook+zip \
  application/x-fictionbook+xml \
  application/x-fictionbook+zip \
  application/x-mobipocket-ebook \
  application/vnd.amazon.mobi8-ebook \
  text/markdown \
  text/plain; do
  [[ ";$mime_line;" == *";$mime;"* ]] || die "desktop entry is missing $mime"
done

jq -e '
  ([.bundle.fileAssociations[].ext[]] | sort) ==
  (["azw", "azw3", "cbz", "epub", "fb2", "fbz", "markdown", "md", "mobi", "txt"] | sort)
' reader/app/src-tauri/tauri.windows.conf.json >/dev/null ||
  die 'Windows packaging does not declare all supported extensions'
jq -e '.bundle.fileAssociations? == null' reader/app/src-tauri/tauri.android.conf.json >/dev/null ||
  die 'Android must not inherit desktop file associations'

say 'verifying cold, repeated and ordinary launch against the extracted AppRun'
reader_evidence=$(bash scripts/check-reader-linux.sh association --application "$launcher" --fixtures "$fixtures")
jq -e --arg launcher "$(realpath -e -- "$launcher")" '.candidate == $launcher' \
  <<<"$reader_evidence" >/dev/null || die 'reader evidence does not refer to this AppRun'
jq -e '
  .evidence == "Linux Tauri GUI" and .scenario == "association" and
  .fileAssociation.coldStart == true and
  .fileAssociation.validImported == 2 and
  .fileAssociation.invalidSkipped == true and
  .fileAssociation.repeatCountStable == true and
  .fileAssociation.ordinaryLaunchLibrary == true and
  .fileAssociation.openedFirst == true and
  .appLogPrivacy == "pass"
' <<<"$reader_evidence" >/dev/null || die 'candidate reader evidence is incomplete'

jq -n \
  --arg artifact "$artifact_relative" \
  --arg sha256 "$artifact_sha" \
  --argjson sizeBytes "$artifact_size" \
  --arg desktopEntry "$(basename -- "$desktop_file")" \
  --arg launcher 'AppRun' \
  --argjson reader "$(jq 'del(.candidate)' <<<"$reader_evidence")" \
  '{
    evidence: "Linux AppImage candidate",
    artifact: $artifact,
    sha256: $sha256,
    sizeBytes: $sizeBytes,
    desktopEntry: $desktopEntry,
    launcher: $launcher,
    fileAssociations: "pass",
    windowsConfig: "static-pass",
    androidAssociationIsolation: "pass",
    reader: $reader
  }'
