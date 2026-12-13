#!/usr/bin/env bash
set -euo pipefail

package=com.atha.reader

die() {
  printf '%s\n' "$*" >&2
  exit 1
}

load_tools() {
  local sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
  [[ -n "$sdk" && -d "$sdk" ]] || die 'ANDROID_HOME or ANDROID_SDK_ROOT must name the Android SDK.'

  local build_tools="$sdk/build-tools/${ATHA_ANDROID_BUILD_TOOLS_VERSION:-35.0.0}"
  aapt2="$build_tools/aapt2"
  zipalign="$build_tools/zipalign"
  apksigner="$build_tools/apksigner"
  readelf="$sdk/ndk/28.2.13676358/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-readelf"

  local tool
  for tool in "$aapt2" "$zipalign" "$apksigner" "$readelf"; do
    [[ -x "$tool" ]] || die "Missing Android tool: $tool"
  done
  command -v unzip >/dev/null || die 'unzip is required.'
}

certificate_digest() {
  "$apksigner" verify --print-certs "$1" |
    sed -n 's/^Signer #1 certificate SHA-256 digest: //p' |
    head -n 1
}

verify_apk() {
  local apk=$1
  [[ -f "$apk" ]] || die "APK not found: $apk"

  local badging launch_activity signatures manifest_tree
  badging=$("$aapt2" dump badging "$apk")
  grep -q "^package: name='$package'" <<<"$badging" || die 'Unexpected Android package id.'
  launch_activity=$(sed -n "s/^launchable-activity: name='\([^']*\)'.*/\1/p" <<<"$badging" | head -n 1)
  [[ "$launch_activity" == "$package."* ]] || die 'Unexpected Android launch activity.'
  manifest_tree=$("$aapt2" dump xmltree --file AndroidManifest.xml "$apk")
  # badging expands shorthand class names, but xmltree keeps the declared name.
  # Every element boundary ends the preceding element's own attributes.
  awk -v package="$package" -v activity="$launch_activity" '
    function record_activity() {
      if (is_activity && name == activity) {
        matches++
        launch_resize = resize
      }
    }
    /^[[:space:]]*E:/ {
      record_activity()
      is_activity = ($2 == "activity")
      name = ""
      resize = 0
    }
    is_activity && /:name\(0x01010003\)="/ {
      split($0, quoted, "\"")
      name = quoted[2]
      if (name ~ /^\./) name = package name
      else if (name !~ /\./) name = package "." name
    }
    is_activity && /:windowSoftInputMode\(0x0101022b\)=0x0*10[[:space:]]*$/ { resize = 1 }
    END { record_activity(); exit(matches == 1 && launch_resize ? 0 : 1) }
  ' <<<"$manifest_tree" || die 'Launch activity must use adjustResize for the Android keyboard.'
  grep -qx "minSdkVersion:'26'" <<<"$badging" || die 'Unexpected Android minSdkVersion.'
  grep -qx "targetSdkVersion:'36'" <<<"$badging" || die 'Unexpected Android targetSdkVersion.'
  grep -qx "native-code: 'arm64-v8a'" <<<"$badging" || die 'APK is not arm64-v8a-only.'

  local permission
  for permission in READ_EXTERNAL_STORAGE WRITE_EXTERNAL_STORAGE MANAGE_EXTERNAL_STORAGE \
    MANAGE_MEDIA ACCESS_MEDIA_LOCATION READ_MEDIA_AUDIO READ_MEDIA_IMAGES READ_MEDIA_VIDEO; do
    if grep -q "android.permission.$permission" <<<"$badging"; then
      die "APK requests broad storage permission android.permission.$permission."
    fi
  done

  "$zipalign" -c -P 16 4 "$apk" >/dev/null || die 'APK is not 16 KiB ZIP aligned.'
  signatures=$($apksigner verify --verbose --print-certs "$apk")
  grep -qx 'Verified using v2 scheme (APK Signature Scheme v2): true' <<<"$signatures" ||
    die 'APK v2 signature verification failed.'
  grep -qx 'Verified using v3 scheme (APK Signature Scheme v3): true' <<<"$signatures" ||
    die 'APK v3 signature verification failed.'

  local libraries=()
  mapfile -t libraries < <(unzip -Z1 "$apk" | awk '/^lib\/arm64-v8a\/[^/]+\.so$/')
  ((${#libraries[@]} > 0)) || die 'APK contains no arm64-v8a shared libraries.'
  local library
  for library in "${libraries[@]}"; do
    if ! unzip -p "$apk" "$library" |
      "$readelf" -lW - |
      awk '
        /^[[:space:]]*LOAD[[:space:]]/ { seen = 1; if ($NF != "0x4000") bad = 1 }
        END { exit (!seen || bad) ? 1 : 0 }
      '; then
      die "ELF LOAD alignment is not 0x4000: $library"
    fi
  done

  printf 'verified=true\n'
  printf 'apk_sha256=%s\n' "$(sha256sum "$apk" | cut -d' ' -f1)"
  printf 'certificate_sha256=%s\n' "$(certificate_digest "$apk")"
  printf 'zipaligned_16k=true\nelf_aligned_16k=true\n'
}

if [[ ${1:-} == -h || ${1:-} == --help ]]; then
  printf 'Usage: scripts/check-pct-reader.sh verify [--apk PATH]\n'
  exit 0
fi
[[ ${1:-} == verify ]] || die 'Only offline APK verification is available.'
case $# in
  1) repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
     apk="$repo_root/reader/app/src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-local-test.apk" ;;
  3) [[ $2 == --apk ]] || die 'Expected --apk PATH.'
     apk=$(realpath -e -- "$3") ;;
  *) die 'Expected verify [--apk PATH].' ;;
esac
load_tools
verify_apk "$apk"
