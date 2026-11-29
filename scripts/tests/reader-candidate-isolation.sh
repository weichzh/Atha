#!/usr/bin/env bash
# Exercise packaging and file-association routing without building or launching an AppImage.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
mkdir -p "$fixture"/{bin,scripts,fixtures,target/release/bundle/appimage,reader/app/src-tauri}
cp -- "$root/scripts/check-reader-candidate.sh" "$fixture/scripts/"
cp -- "$root"/reader/app/src-tauri/tauri.{windows,android}.conf.json "$fixture/reader/app/src-tauri/"
cat > "$fixture/bin/mise" <<'MOCK'
#!/usr/bin/env bash
set -eu
[[ $* == 'exec -- pnpm --dir reader/app tauri bundle --bundles appimage --ci' ]]
[[ $CARGO_TARGET_DIR == "$CANDIDATE_FIXTURE"/.tmp/reader-candidate.*/target ]]
[[ -x $CARGO_TARGET_DIR/release/atha-reader-app ]]
cmp "$CANDIDATE_FIXTURE/release app" "$CARGO_TARGET_DIR/release/atha-reader-app"
mkdir -p "$CARGO_TARGET_DIR/release/bundle/appimage"
cp -p "$CANDIDATE_FIXTURE/staged.AppImage" "$CARGO_TARGET_DIR/release/bundle/appimage/Atha.AppImage"
printf 'bundle\n' >>"$CANDIDATE_FIXTURE/calls"
exit "${BUNDLE_EXIT:-0}"
MOCK
cat > "$fixture/staged.AppImage" <<'MOCK'
#!/usr/bin/env bash
set -eu
[[ $# == 1 && $1 == --appimage-extract ]]
printf 'extract\n' >>"$CANDIDATE_FIXTURE/calls"
mkdir -p squashfs-root/usr/share/applications squashfs-root/usr/bin
printf '#!/bin/sh\nexit 0\n' >squashfs-root/AppRun
chmod +x squashfs-root/AppRun
cp -p squashfs-root/AppRun squashfs-root/usr/bin/atha-reader-app
cat >squashfs-root/usr/share/applications/Atha.desktop <<DESKTOP
Exec=${DESKTOP_EXEC:-atha-reader-app %F}
MimeType=application/epub+zip;application/vnd.comicbook+zip;application/x-fictionbook+xml;application/x-fictionbook+zip;application/x-mobipocket-ebook;application/vnd.amazon.mobi8-ebook;text/markdown;text/plain;
DESKTOP
MOCK
cat > "$fixture/scripts/check-reader-linux.sh" <<'MOCK'
#!/usr/bin/env bash
set -eu
[[ $# == 5 && $1 == association && $2 == --application && $3 == */squashfs-root/AppRun && -x $3 ]]
[[ $4 == --fixtures && $5 == "$CANDIDATE_FIXTURE/fixtures" ]]
printf 'association\n' >>"$CANDIDATE_FIXTURE/calls"
jq -cn --arg privacy "${PRIVACY:-pass}" --arg candidate "${RECEIPT_CANDIDATE:-$3}" '{
  evidence: "Linux Tauri GUI", scenario: "association", candidate: $candidate,
  fileAssociation: {coldStart:true,validImported:2,invalidSkipped:true,openedFirst:true,repeatCountStable:true,ordinaryLaunchLibrary:true},
  appLogPrivacy: $privacy
}'
MOCK
printf '#!/bin/sh\nexit 0\n' > "$fixture/bin/patchelf"
printf '#!/bin/sh\nexit 99\n' > "$fixture/fixtures/fb2_import"
cp -- "$fixture/fixtures/fb2_import" "$fixture/release app"
chmod +x "$fixture/bin/"* "$fixture/staged.AppImage" "$fixture/fixtures/fb2_import" "$fixture/release app"
old_package="$fixture/target/release/bundle/appimage/Atha.AppImage"
printf 'previous candidate\n' > "$old_package"
export CANDIDATE_FIXTURE="$fixture" PATH="$fixture/bin:$PATH"
runner="$fixture/scripts/check-reader-candidate.sh"

status=0
bash "$runner" >"$fixture/reject" 2>&1 || status=$?
[[ $status != 0 && ! -e $fixture/.tmp && ! -e $fixture/calls ]]
status=0
BUNDLE_EXIT=23 bash "$runner" --build-only --application "$fixture/release app" || status=$?
[[ $status == 23 && $(cat "$old_package") == 'previous candidate' ]]
[[ $(cat "$fixture/calls") == bundle && ! -e $fixture/artifacts ]]

built=$(bash "$runner" --build-only --application "$fixture/release app")
[[ -x $built && $(cat "$old_package") == 'previous candidate' ]]
[[ $(cat "$fixture/calls") == $'bundle\nbundle' ]]
receipt=$(bash "$runner" --appimage "$built" --fixtures "$fixture/fixtures")
jq -e '
  .fileAssociations == "pass" and .reader.scenario == "association" and
  .reader.fileAssociation.ordinaryLaunchLibrary == true and
  (.reader | has("gestures") or has("candidate") | not)
' <<<"$receipt" >/dev/null
[[ $(cat "$fixture/calls") == $'bundle\nbundle\nextract\nassociation' ]]
status=0
DESKTOP_EXEC='missing-program %F' bash "$runner" --appimage "$built" --fixtures "$fixture/fixtures" >"$fixture/reject" 2>&1 || status=$?
if [[ $status == 0 ]]; then
  printf '%s\n' 'invalid desktop executable passed the package check' >&2
  exit 1
fi
grep -q 'desktop entry must launch the packaged atha-reader-app' "$fixture/reject"
[[ $(tail -1 "$fixture/calls") == extract ]]
status=0
RECEIPT_CANDIDATE=/unrelated/AppRun bash "$runner" --appimage "$built" --fixtures "$fixture/fixtures" >"$fixture/reject" 2>&1 || status=$?
if [[ $status == 0 ]]; then
  printf '%s\n' 'unrelated AppRun receipt passed the package check' >&2
  exit 1
fi
grep -q 'reader evidence does not refer to this AppRun' "$fixture/reject"
status=0
PRIVACY=fail bash "$runner" --appimage "$built" --fixtures "$fixture/fixtures" >"$fixture/reject" 2>&1 || status=$?
[[ $status != 0 ]]
grep -q 'candidate reader evidence is incomplete' "$fixture/reject"
[[ $(cat "$old_package") == 'previous candidate' && -x $built ]]
printf '%s\n' 'AppImage isolation, no-build association routing, and incomplete receipt rejection passed.'
