#!/usr/bin/env bash
# Description: Verify one Linux Tauri scenario using an already built candidate.
# shellcheck disable=SC2016 # Embedded JavaScript template literals are intentionally single-quoted.

set -Eeuo pipefail

readonly invocation_root=$PWD
script_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
readonly script_root
repo_root=$(cd -- "$script_root/.." && pwd -P)
readonly repo_root


scenario=
formula_epub=
formula_metadata=
dictionary_fixtures=
minimum_formulas=1000
minimum_pages=10
gesture_warmups=5
gesture_measurements=20
application=
fixture_tools=
formula_options=0
gesture_options=0
software_compositing=0
cpu_painting=0

usage() {
  printf '%s\n' \
    'Usage: scripts/check-reader-linux.sh SCENARIO --application PATH [options]' \
    '' \
    'Scenarios (choose one):' \
    '  shelf          Import, search, sort, open and restore shelf state and focus.' \
    '  library        Drop entry, list/grid layout, organization and local removal.' \
    '  settings       Initial library commands and application settings.' \
    '  dictionary     Private dictionary compatibility and native selection lookup.' \
    '  workspace      Native navigation, CSP, facing pages and reader chrome.' \
    '  themes         Day/night defaults, manual switching, and reopen in the reader.' \
    '  memory         Seeded reading memory, history and return to search results.' \
    '  long-chapter   Measure shelf startup, long chapter opening, return and driver memory.' \
    '  memory-scale   Return to a note outside the latest 1,000 roots and sort its chapter.' \
    '  source-return  Author an EPUB note and resolve its exact visible source.' \
    '  clipboard      Trusted Linux X11 selection copy in a private Xvfb session.' \
    '  highlights     Styled existing annotation, reopen, and same visible source.' \
    '  translation   Open and dismiss the selection translation panel without moving the source.' \
    '  gestures       Public fixture: pagination, previous boundary and mouse motion.' \
    '  formula        Private EPUB: formula loading, pagination and mouse motion.' \
    '  association    Cold and repeated multi-file launch, followed by plain launch.' \
    '' \
    'Options:' \
    '  --application PATH          Required executable. Build with linux:run --build-only.' \
    '  --fixtures DIR               Prepared fixture tools (default: fixtures beside the application).' \
    '  --shelf                      Alias for shelf; --association-launch aliases association.' \
    '  --private-fixtures DIR       Required for dictionary: ignored directory with the schema-1 output manifest.' \
    '                              Prepare its test tools with linux:run --build-only --dictionary-fixtures.' \
    '  --formula-epub PATH          Required for formula (treated as private).' \
    '  --formula-metadata PATH      Required for formula: sidecar with source_sha256 and entry.' \
    '  --minimum-formulas N         Required formula count (default: 1000).' \
    '  --minimum-pages N            Required formula-section pages (default: 10).' \
    '  --gesture-warmups N          Warmups per scenario for gestures or formula (default: 5).' \
    '  --gesture-measurements N     Measurements per scenario (default: 20).' \
    '  --software-compositing       Disable acceleration for this isolated run.' \
    '  --cpu-painting               Request CPU Skia painting for this isolated run.' \
    '  -h, --help                   Show this help.'
}

die() {
  printf 'check-reader-linux: %s\n' "$1" >&2
  exit 1
}

say() {
  printf '[reader-linux] %s\n' "$1" >&2
}

need_value() {
  [[ -n ${2-} && $2 != --* ]] || die "missing value for $1"
}

select_scenario() {
  [[ -z $scenario ]] || die 'select exactly one scenario'
  scenario=$1
}

while (($#)); do
  case "$1" in
    shelf|library|settings|dictionary|workspace|themes|memory|memory-scale|long-chapter|source-return|clipboard|highlights|translation|gestures|formula|association)
      select_scenario "$1"; shift ;;
    --shelf) select_scenario shelf; shift ;;
    --association-launch) select_scenario association; shift ;;
    --application) need_value "$@"; application=$2; shift 2 ;;
    --fixtures) need_value "$@"; fixture_tools=$2; shift 2 ;;
    --private-fixtures) need_value "$@"; dictionary_fixtures=$2; shift 2 ;;
    --formula-epub) need_value "$@"; formula_epub=$2; formula_options=1; shift 2 ;;
    --formula-metadata) need_value "$@"; formula_metadata=$2; formula_options=1; shift 2 ;;
    --minimum-formulas) need_value "$@"; minimum_formulas=$2; formula_options=1; shift 2 ;;
    --minimum-pages) need_value "$@"; minimum_pages=$2; formula_options=1; shift 2 ;;
    --gesture-warmups) need_value "$@"; gesture_warmups=$2; gesture_options=1; shift 2 ;;
    --gesture-measurements) need_value "$@"; gesture_measurements=$2; gesture_options=1; shift 2 ;;
    --software-compositing) software_compositing=1; shift ;;
    --cpu-painting) cpu_painting=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown option or scenario: $1" ;;
  esac
done

validate_integer() {
  local name=$1 value=$2 minimum=$3 maximum=$4
  [[ $value =~ ^(0|[1-9][0-9]{0,5})$ ]] || die "$name must be a decimal integer"
  ((value >= minimum && value <= maximum)) || die "$name must be between $minimum and $maximum"
}

[[ -n $scenario ]] || { usage >&2; die 'select a scenario'; }
[[ -n $application ]] || die 'provide --application PATH from linux:run --build-only'
[[ -f $application && -s $application && -x $application ]] || die 'candidate application is not an executable file'
application=$(realpath -e -- "$application")
fixture_tools=${fixture_tools:-$(dirname -- "$application")/fixtures}
fixture_tools=$(realpath -e -- "$fixture_tools" 2>/dev/null) || die 'prepared fixtures are missing; use linux:run --build-only or --fixtures DIR'

case "$scenario" in
  formula)
    [[ -n $formula_epub && -n $formula_metadata ]] || die 'formula requires --formula-epub and --formula-metadata'
    validate_integer minimum-formulas "$minimum_formulas" 1 100000
    validate_integer minimum-pages "$minimum_pages" 1 10000
    ;;
  *) ((formula_options == 0)) || die 'formula options require the formula scenario' ;;
esac
case "$scenario" in
  gestures|formula)
    validate_integer gesture-warmups "$gesture_warmups" 0 20
    validate_integer gesture-measurements "$gesture_measurements" 1 100
    [[ -s $fixture_tools/kernel-payload.json ]] || die 'candidate kernel fixture is missing'
    ;;
  *) ((gesture_options == 0)) || die 'sampling options require gestures or formula' ;;
esac

fixture_executables=(fb2_import)
case "$scenario" in
  memory|memory-scale|workspace) fixture_executables+=(message_reading) ;;
  formula) fixture_executables+=(epub_import) ;;
  dictionary) fixture_executables+=(dictionary_unit dictionary_lookup) ;;
esac
for executable in "${fixture_executables[@]}"; do
  [[ -f $fixture_tools/$executable && -x $fixture_tools/$executable ]] ||
    die "candidate fixture tool is missing: $executable"
done

if [[ $scenario == dictionary ]]; then
  [[ -n $dictionary_fixtures ]] || die 'dictionary requires --private-fixtures'
  dictionary_fixtures=$(realpath -e -- "$dictionary_fixtures" 2>/dev/null) ||
    die 'private dictionary fixtures are unavailable'
  dictionary_manifest=$dictionary_fixtures/dictionary-english-output.json
  [[ -f $dictionary_manifest ]] || die 'private dictionary output manifest is missing'
elif [[ -n $dictionary_fixtures ]]; then
  die '--private-fixtures requires the dictionary scenario'
fi

dependencies=(base64 curl jq sha256sum ss systemctl systemd-run WebKitWebDriver)
case "$scenario" in
  source-return|highlights|translation) dependencies+=(python3) ;;
  clipboard) dependencies+=(python3 xvfb-run xauth Xvfb xclip timeout cmp) ;;
esac
for command in "${dependencies[@]}"; do
  command -v "$command" >/dev/null || die "$command is required"
done
[[ $(uname -s) == Linux ]] || die 'this gate requires Linux'

formula_entry=
formula_source_sha=
if [[ $scenario == formula ]]; then
  [[ -f $formula_epub ]] || die 'formula EPUB does not exist'
  [[ -f $formula_metadata ]] || die 'formula metadata does not exist'
  formula_epub=$(realpath -e -- "$formula_epub")
  formula_metadata=$(realpath -e -- "$formula_metadata")
  jq -e '
    (.source_sha256 | type == "string" and test("^[0-9a-f]{64}$")) and
    (.entry | type == "string" and length > 0)
  ' "$formula_metadata" >/dev/null 2>&1 || die 'formula metadata is invalid'
  formula_source_sha=$(jq -er '.source_sha256' "$formula_metadata")
  formula_entry=$(jq -er '.entry' "$formula_metadata")
  [[ $(sha256sum -- "$formula_epub" | awk '{print $1}') == "$formula_source_sha" ]] ||
    die 'formula EPUB does not match its metadata'
fi

# Fail before fixture writes or graphical sessions.
source "$script_root/lib/reader-linux-preflight.sh"
driver=$(atha_reader_driver "$repo_root" "$invocation_root") || exit 1
graphics_environment=()
compositing_mode=system-default
painting_mode=system-default
if ((software_compositing)); then
  graphics_environment+=(--setenv=WEBKIT_DISABLE_COMPOSITING_MODE=1)
  compositing_mode=software
fi
if ((cpu_painting)); then
  graphics_environment+=(--setenv=WEBKIT_SKIA_ENABLE_CPU_RENDERING=1)
  painting_mode=cpu
fi

user_environment=$(systemctl --user show-environment) || die 'systemd user manager is unavailable'
grep -q '^XDG_RUNTIME_DIR=' <<<"$user_environment" || die 'systemd user manager lacks XDG_RUNTIME_DIR'
grep -q '^DBUS_SESSION_BUS_ADDRESS=' <<<"$user_environment" ||
  die 'systemd user manager lacks DBUS_SESSION_BUS_ADDRESS'
gdk_backend=${ATHA_GDK_BACKEND:-}
if [[ $scenario == clipboard ]]; then
  gdk_backend=x11
elif [[ -n $gdk_backend ]]; then
  [[ $gdk_backend == wayland || $gdk_backend == x11 ]] || die 'ATHA_GDK_BACKEND must be wayland or x11'
  [[ $gdk_backend == wayland ]] && display_variable=WAYLAND_DISPLAY || display_variable=DISPLAY
  grep -q "^$display_variable=" <<<"$user_environment" || die "$gdk_backend display is unavailable"
elif grep -q '^WAYLAND_DISPLAY=' <<<"$user_environment"; then
  gdk_backend=wayland
elif grep -q '^DISPLAY=' <<<"$user_environment"; then
  gdk_backend=x11
else
  die 'systemd user manager has no graphical display'
fi


cd -- "$repo_root"
mkdir -p .tmp
run_root=$(mktemp -d -p "$repo_root/.tmp" reader-linux.XXXXXXXX)
public_fixture=$run_root/fb2-gate.fb2
data_home=$run_root/data
library_root=$data_home/com.atha.reader
metrics_file=$run_root/gesture-metrics.jsonl
privacy_file=$run_root/private-tokens.txt
unit="atha-reader-linux-${BASHPID}-${RANDOM}"
session_id=
base_url=
unit_started=0
gesture_active=0
current_book_kind=
diagnostics_enabled=0
native_action_timed_out=0

webdriver_request() {
  local method=$1 path=$2 body=${3-}
  local arguments=(
    --silent --show-error --fail --max-time 30
    --request "$method"
    --header 'Accept: application/json'
  )
  if [[ -n $body ]]; then
    arguments+=(--header 'Content-Type: application/json' --data-binary @-)
  fi
  curl "${arguments[@]}" "$base_url$path" <<<"$body"
}

webdriver_value() {
  local method=$1 path=$2 body=${3-} response
  response=$(webdriver_request "$method" "$path" "$body") || return "$?"
  if jq -e '
    (.value | type == "object") and
    (.value.error? != null) and
    (.value.message? != null)
  ' <<<"$response" >/dev/null; then
    return 1
  fi
  jq -c '.value' <<<"$response"
}

webdriver_native_action() {
  local endpoint=$1 payload=$2 result=0
  webdriver_value POST "/session/$session_id/$endpoint" "$payload" >/dev/null || result=$?
  ((result != 28)) || native_action_timed_out=1
  return "$result"
}

execute_script() {
  local endpoint=$1 script=$2 script_args=${3:-[]} payload
  payload=$(jq -cn --arg script "$script" --argjson args "$script_args" '{script: $script, args: $args}')
  webdriver_value POST "/session/$session_id/execute/$endpoint" "$payload"
}

execute_sync() {
  execute_script sync "$1" "${2:-[]}"
}

execute_async() {
  execute_script async "$1" "${2:-[]}"
}

webdriver_element_id() {
  local selector=$1 payload response
  payload=$(jq -cn --arg selector "$selector" '{using: "css selector", value: $selector}')
  response=$(webdriver_request POST "/session/$session_id/element" "$payload") || return 1
  jq -er '.value["element-6066-11e4-a52e-4f735466cecf"]' <<<"$response"
}

webdriver_click_element_ref() {
  local element_id=$1
  webdriver_native_action "element/$element_id/click" '{}'
}

webdriver_click_element() {
  local element_id
  element_id=$(webdriver_element_id "$1") || return 1
  webdriver_click_element_ref "$element_id"
}

webdriver_send_keys() {
  local selector=$1 text=$2 element_id payload
  element_id=$(webdriver_element_id "$selector") || return 1
  payload=$(jq -cn --arg text "$text" '{text: $text, value: ($text | explode | map([.] | implode))}')
  webdriver_native_action "element/$element_id/value" "$payload"
}

capture_public_ui() {
  [[ -z $formula_epub ]] || return 0
  local dimensions image_dir="$repo_root/artifacts/local/reader-linux-ui/$unit"
  wait_for_script \
    'const controls = document.querySelector(".reader-controls"); const style = controls && getComputedStyle(controls); return { settled: (!style || style.visibility === "hidden" || style.opacity === "1") && document.getAnimations().every(animation => animation.playState !== "running" || animation.effect.getTiming().iterations === Infinity) };' \
    '.settled == true' 'reader controls did not finish appearing before screenshot' >/dev/null
  dimensions=$(execute_sync 'return `${innerWidth}x${innerHeight}`;' | jq -r .)
  mkdir -p -- "$image_dir"
  webdriver_value GET "/session/$session_id/screenshot" | jq -r . | base64 --decode >"$image_dir/$1-$dimensions.png"
}

cleanup_gesture() {
  [[ -n $session_id && $gesture_active == 1 ]] || return 0
  local script result
  read -r -d '' script <<'JS' || true
const done = arguments[arguments.length - 1];
globalThis.__athaReaderDiagnostics.cleanupGestureProbe()
  .then((value) => done({ ok: true, value }))
  .catch(() => done({ ok: false }));
JS
  result=$(execute_async "$script" 2>/dev/null) || true
  gesture_active=0
  [[ -n $result ]] && jq -e '.ok == true' <<<"$result" >/dev/null
}

cleanup() {
  local status=$?
  trap - EXIT INT TERM
  set +e
  # A pending native input command can crash WebKitWebDriver when cancelled.
  # Stop this run's unit directly after a transport timeout instead.
  if ((native_action_timed_out == 0)); then
    cleanup_gesture >/dev/null 2>&1
    if [[ -n $session_id ]]; then
      webdriver_request DELETE "/session/$session_id" >/dev/null 2>&1
    fi
  fi
  if ((unit_started)); then
    systemctl --user stop "$unit.service" >/dev/null 2>&1
  fi
  systemctl --user reset-failed "$unit.service" >/dev/null 2>&1
  rm -rf -- "$run_root"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

safe_wait_state() {
  case "$scenario" in
    formula|dictionary) printf '%s' 'withheld for private fixture privacy' ;;
    *) jq -c . <<<"$1" ;;
  esac
}

wait_for_script() {
  local script=$1 predicate=$2 label=$3 script_args=${4:-[]}
  local deadline=$((SECONDS + 30)) value last_value=
  while ((SECONDS < deadline)); do
    if value=$(execute_sync "$script" "$script_args" 2>/dev/null); then
      last_value=$value
      if jq -e "$predicate" <<<"$value" >/dev/null; then
        printf '%s\n' "$value"
        return 0
      fi
      if jq -e '.status == "fail"' <<<"$value" >/dev/null; then
        die "$label (state: $(safe_wait_state "$value"))"
      fi
    fi
    sleep 0.1
  done
  if [[ -n $last_value ]]; then
    die "$label (state: $(safe_wait_state "$last_value"))"
  fi
  die "$label (WebDriver script unavailable)"
}

pick_free_port() {
  local attempt port
  for ((attempt = 0; attempt < 100; attempt += 1)); do
    port=$((20000 + (RANDOM * 2 + BASHPID + attempt) % 40000))
    if ! ss -H -ltn "sport = :$port" | grep -q .; then
      printf '%s\n' "$port"
      return 0
    fi
  done
  die 'could not reserve a WebDriver port'
}

start_reader_session() {
  local -a driver_command
  local launch_attempt driver_port native_port attempt driver_ready=0 payload session_response
  session_id=
  for ((launch_attempt = 1; launch_attempt <= 3; launch_attempt += 1)); do
    driver_port=$(pick_free_port)
    native_port=$(pick_free_port)
    while [[ $native_port == "$driver_port" ]]; do native_port=$(pick_free_port); done
    base_url=http://127.0.0.1:$driver_port
    unit="atha-reader-linux-${BASHPID}-${RANDOM}-${launch_attempt}"

    driver_command=("$driver" --port "$driver_port" --native-port "$native_port")
    if [[ $scenario == clipboard ]]; then
      driver_command=(xvfb-run -a -f "$run_root/clipboard.xauth" \
        -s '-screen 0 1280x1024x24 -nolisten tcp' bash -c \
        'printf "%s\n" "$DISPLAY" >"$1"; shift; exec "$@"' \
        clipboard-display "$run_root/clipboard.display" "${driver_command[@]}")
    fi
    if systemd-run --user --quiet --collect --unit="$unit" --working-directory="$repo_root" \
      --setenv="XDG_DATA_HOME=$data_home" --setenv="GDK_BACKEND=$gdk_backend" \
      --setenv="XDG_CACHE_HOME=$run_root/cache" --setenv="XDG_CONFIG_HOME=$run_root/config" \
      --setenv="XDG_STATE_HOME=$run_root/state" \
      --setenv=ATHA_READER_GUI_GATE=1 \
      "${graphics_environment[@]}" \
      "${driver_command[@]}"; then
      unit_started=1
      for ((attempt = 0; attempt < 100; attempt += 1)); do
        if curl --silent --fail --max-time 1 "$base_url/status" >/dev/null; then
          driver_ready=1
          break
        fi
        sleep 0.1
      done
    fi
    ((driver_ready)) && break
    systemctl --user stop "$unit.service" >/dev/null 2>&1 || true
    systemctl --user reset-failed "$unit.service" >/dev/null 2>&1 || true
    unit_started=0
  done
  ((driver_ready)) || die 'tauri-driver did not become ready'

  payload=$(jq -cn --arg application "$session_application" '{
    capabilities: {alwaysMatch: {"tauri:options": {application: $application}}}
  }')
  session_response=$(webdriver_request POST /session "$payload") ||
    die 'tauri-driver could not create a session'
  session_id=$(jq -er '.value.sessionId' <<<"$session_response") ||
    die 'tauri-driver returned no session'
  browser_version=$(jq -r '.value.capabilities.browserVersion // "unknown"' <<<"$session_response")
  webdriver_value POST "/session/$session_id/window/rect" '{"width":800,"height":600}' >/dev/null ||
    die 'could not initialize the trusted-input window'
  wait_for_script \
    'return { visibility: document.visibilityState, width: innerWidth, height: innerHeight };' \
    '.visibility == "visible" and .width > 0 and .height > 0' \
    'Linux GUI target did not expose a usable viewport' >/dev/null
}

viewport_width_predicate() {
  local width=$1
  if [[ $gdk_backend == wayland && $width == 1600 ]]; then
    # GNOME may maximize a 1600x900 minimum when decorations do not fit the
    # work area. Accept only the measured work-area width in the wide layout.
    printf '%s' '((.width >= 1598 and .width <= 1602) or (.width >= 1600 and .width == .availableWidth))'
  else
    printf '(.width >= %d and .width <= %d)' "$((width - 2))" "$((width + 2))"
  fi
}

set_window_size() {
  local width=$1 height=$2 state width_check was_reader saved_book saved_diagnostics viewport_application payload response
  width_check=$(viewport_width_predicate "$width")
  state=$(execute_sync 'return { width: innerWidth, height: innerHeight, availableWidth: screen.availWidth, reader: new URL(location.href).searchParams.has("manifest") };') ||
    die 'could not inspect the current reader viewport'
  if jq -e "$width_check and .height >= $((height - 64)) and .height <= $((height + 2))" \
    <<<"$state" >/dev/null; then
    return 0
  fi

  was_reader=$(jq -r '.reader' <<<"$state")
  saved_book=$current_book_kind
  saved_diagnostics=$diagnostics_enabled
  [[ $was_reader != true || -n $saved_book ]] || die 'cannot restore an unidentified reader session'

  webdriver_request DELETE "/session/$session_id" >/dev/null || die 'could not close the Tauri session'
  session_id=
  viewport_application=$(mktemp -p "$run_root" reader-viewport.XXXXXXXX)
  printf '#!/usr/bin/env bash\nexport ATHA_READER_GUI_VIEWPORT=%q\nexec %q "$@"\n' \
    "${width}x${height}" "$application" >"$viewport_application"
  chmod 700 "$viewport_application"
  payload=$(jq -cn --arg application "$viewport_application" '{
    capabilities: {alwaysMatch: {"tauri:options": {application: $application}}}
  }')
  response=$(webdriver_request POST /session "$payload") ||
    die "tauri-driver could not create the ${width}x${height} session"
  session_id=$(jq -er '.value.sessionId' <<<"$response") ||
    die "tauri-driver returned no ${width}x${height} session"

  local cards='.shelf-catalog [data-shelf-open]'
  wait_for_script \
    "return { width: innerWidth, height: innerHeight, availableWidth: screen.availWidth, ready: document.readyState, library: Boolean(document.querySelector('.library-shell')), cards: document.querySelectorAll('$cards').length };" \
    "$width_check and .height >= $((height - 64)) and .height <= $((height + 2)) and .ready == \"complete\" and .library == true and .cards == $expected_books" \
    "reader window did not reach ${width}x${height}" >/dev/null
  if [[ $was_reader == true ]]; then
    open_book "$saved_book"
    ((saved_diagnostics == 0)) || enable_diagnostics
    execute_sync 'window.dispatchEvent(new Event("resize")); return true;' >/dev/null ||
      die 'could not exercise the restored reader resize path'
  fi
}

open_library() {
  local expected_books=$1
  execute_sync "location.assign('tauri://localhost'); return true;" >/dev/null ||
    die 'could not return to the library'
  wait_for_script \
    'return { ready: document.readyState, cards: document.querySelectorAll(".shelf-catalog [data-shelf-open]").length, enabled: [...document.querySelectorAll(".shelf-catalog [data-shelf-open]")].filter((button) => !button.disabled).length };' \
    ".ready == \"complete\" and .cards == $expected_books and .enabled == $expected_books" \
    'seeded library did not become ready' >/dev/null
  current_book_kind=
  diagnostics_enabled=0
}

association_library_snapshot() {
  local arguments
  arguments=$(jq -cn --arg public "$public_id" --arg title "$association_extra_title" \
    '[$public, $title]')
  execute_async '
const publicId = arguments[0];
const extraTitle = arguments[1];
const done = arguments[arguments.length - 1];
window.__TAURI_INTERNALS__.invoke("list_library_books")
  .then((books) => done({
    ids: books.map((book) => book.id).sort(),
    count: books.length,
    publicPresent: books.some((book) => book.id === publicId),
    extraMatches: books.filter((book) => book.title === extraTitle).length,
  }))
  .catch(() => done({ ids: [], count: -1, publicPresent: false, extraMatches: 0 }));
' "$arguments"
}

repeat_association_launch() {
  local expected_ids=$1 payload response snapshot
  webdriver_request DELETE "/session/$session_id" >/dev/null ||
    die 'could not close the initial association session'
  session_id=
  sleep 0.5
  payload=$(jq -cn --arg application "$association_wrapper" '{
    capabilities: {alwaysMatch: {"tauri:options": {application: $application}}}
  }')
  response=$(webdriver_request POST /session "$payload") ||
    die 'tauri-driver could not create the repeated association session'
  session_id=$(jq -er '.value.sessionId' <<<"$response") ||
    die 'tauri-driver returned no repeated association session'
  wait_for_script \
    'const state = new URL(location.href).searchParams.get("state"); return { status: document.documentElement.dataset.status || null, error: document.documentElement.dataset.error || null, screenReady: document.querySelector(".reader-root")?.dataset.screenReady, reader: new URL(location.href).searchParams.has("manifest"), ready: document.documentElement.hasAttribute("data-reader-ready"), state };' \
    ".reader == true and .ready == true and .screenReady == \"true\" and .state == \"$public_book_key\"" \
    'repeated associated launch did not reopen the first public book' >/dev/null
  open_library "$association_book_count"
  snapshot=$(association_library_snapshot) || die 'could not inspect the repeated association library'
  jq -e --argjson count "$association_book_count" --argjson expected "$expected_ids" '
    .count == $count and .publicPresent == true and .extraMatches == 1 and .ids == $expected
  ' <<<"$snapshot" >/dev/null ||
    die 'repeated association launch changed the imported book set'
  association_evidence=$(jq '. + {repeatCountStable: true}' <<<"$association_evidence")
}

verify_ordinary_launch() {
  local payload response
  sleep 0.5
  payload=$(jq -cn --arg application "$application" '{
    capabilities: {alwaysMatch: {"tauri:options": {application: $application}}}
  }')
  response=$(webdriver_request POST /session "$payload") ||
    die 'tauri-driver could not create the ordinary launch session'
  session_id=$(jq -er '.value.sessionId' <<<"$response") ||
    die 'tauri-driver returned no ordinary launch session'
  wait_for_script \
    'return { ready: document.readyState, library: Boolean(document.querySelector(".library-shell")), cards: document.querySelectorAll(".shelf-catalog [data-shelf-open]").length, reader: new URL(location.href).searchParams.has("manifest") };' \
    ".ready == \"complete\" and .library == true and .cards == $expected_books and .reader == false" \
    'ordinary candidate launch did not enter the library' >/dev/null
  webdriver_request DELETE "/session/$session_id" >/dev/null ||
    die 'could not close the ordinary launch session'
  session_id=
  association_evidence=$(jq '. + {ordinaryLaunchLibrary: true}' <<<"$association_evidence")
}

fire_tauri_drag_event() {
  local event=$1 path=${2-} arguments
  arguments=$(jq -cn --arg event "$event" --arg path "$path" '[$event, $path]')
  execute_sync '
const event = arguments[0];
const path = arguments[1];
const listeners = globalThis.__internal_unstable_listeners_object_id__?.[event] || {};
const ids = Object.getOwnPropertyNames(listeners).map(Number);
const emit = globalThis.__internal_unstable_listeners_function_id__;
if (typeof emit !== "function") return { listeners: ids.length, emitted: false };
const payload = event === "tauri://drag-leave"
  ? null
  : { paths: path ? [path] : [], position: { x: 12, y: 12 } };
emit({ event, payload }, ids);
return { listeners: ids.length, emitted: true };
' "$arguments"
}

verify_library_entry() {
  local unsupported_file state removal boundary
  unsupported_file=$run_root/unsupported.pdf
  printf 'not a supported book\n' >"$unsupported_file"
  printf '%s\n' "$unsupported_file" 'unsupported.pdf' >>"$privacy_file"
  wait_for_script \
    'const events = ["tauri://drag-enter", "tauri://drag-over", "tauri://drag-drop", "tauri://drag-leave"]; const listeners = globalThis.__internal_unstable_listeners_object_id__ || {}; return { listeners: events.map((event) => Object.getOwnPropertyNames(listeners[event] || {}).length) };' \
    '.listeners == [1,1,1,1]' \
    'native drop listeners did not become ready' >/dev/null
  state=$(fire_tauri_drag_event 'tauri://drag-enter' "$public_fixture") ||
    die 'could not synthesize drag enter'
  jq -e '.listeners == 1 and .emitted == true' <<<"$state" >/dev/null ||
    die "drag enter listener is unavailable (state: $(jq -c . <<<"$state"))"
  wait_for_script \
    'return { overlay: Boolean(document.querySelector(".drop-scrim")), busy: document.querySelector(".library-shell")?.getAttribute("aria-busy") };' \
    '.overlay == true and .busy == "false"' \
    'drag enter did not reveal the drop state' >/dev/null
  state=$(fire_tauri_drag_event 'tauri://drag-leave') || die 'could not synthesize drag leave'
  jq -e '.listeners == 1 and .emitted == true' <<<"$state" >/dev/null ||
    die 'drag leave listener is unavailable'
  wait_for_script \
    'return { overlay: Boolean(document.querySelector(".drop-scrim")) };' \
    '.overlay == false' \
    'drag leave did not clear the drop state' >/dev/null

  state=$(fire_tauri_drag_event 'tauri://drag-drop' "$public_fixture") ||
    die 'could not synthesize duplicate drop'
  jq -e '.listeners == 1 and .emitted == true' <<<"$state" >/dev/null ||
    die 'drag drop listener is unavailable'
  wait_for_script \
    'return { cards: document.querySelectorAll(".shelf-catalog [data-shelf-open]").length, overlay: Boolean(document.querySelector(".drop-scrim")), working: Boolean(document.querySelector(".library-shell[aria-busy=true]")), status: document.querySelector(".toast-banner")?.textContent || "" };' \
    ".cards == $expected_books and .overlay == false and .working == false and .status == \"已导入拖放的书籍\"" \
    'duplicate drop did not preserve the library' >/dev/null

  boundary=$(execute_async '
const done = arguments[arguments.length - 1];
const paths = Array.from({ length: 33 }, (_, index) => "/tmp/atha-boundary-" + index + ".epub");
window.__TAURI_INTERNALS__.invoke("import_library_paths", { paths })
  .then(() => done({ rejected: false }))
  .catch((error) => done({ rejected: true, code: String(error) }));
') || die 'could not probe the dropped-path boundary'
  jq -e '.rejected == true and .code == "invalid-library-import"' <<<"$boundary" >/dev/null ||
    die "dropped-path boundary was not enforced (state: $(jq -c . <<<"$boundary"))"

  if ((expected_books == 1)); then
    removal=$(execute_async "
const done = arguments[arguments.length - 1];
window.__TAURI_INTERNALS__.invoke('delete_library_book_data', { id: '$public_id' })
  .then(() => window.__TAURI_INTERNALS__.invoke('finish_library_book_deletion', { id: '$public_id' }))
  .then((books) => done({ ok: true, count: books.length }))
  .catch(() => done({ ok: false }));
") || die 'could not clear the isolated library'
    jq -e '.ok == true and .count == 0' <<<"$removal" >/dev/null ||
      die 'isolated library did not become empty'
    execute_sync 'location.reload(); return true;' >/dev/null || die 'could not reload the empty library'
    wait_for_script \
      'return { ready: document.readyState, empty: document.querySelector(".empty-shelf p")?.textContent === "书架还没有藏书。", cards: document.querySelectorAll(".shelf-catalog [data-shelf-open]").length };' \
      '.ready == "complete" and .empty == true and .cards == 0' \
      'empty library did not become ready' >/dev/null

    fire_tauri_drag_event 'tauri://drag-enter' "$public_fixture" >/dev/null ||
      die 'could not enter the empty-library drop state'
    wait_for_script \
      'return { overlay: Boolean(document.querySelector(".drop-scrim")) };' \
      '.overlay == true' \
      'empty-library drag enter did not reveal the drop state' >/dev/null
    fire_tauri_drag_event 'tauri://drag-leave' >/dev/null ||
      die 'could not leave the empty-library drop state'
    wait_for_script \
      'return { overlay: Boolean(document.querySelector(".drop-scrim")) };' \
      '.overlay == false' \
      'empty-library drag leave did not clear the drop state' >/dev/null
    fire_tauri_drag_event 'tauri://drag-enter' "$public_fixture" >/dev/null ||
      die 'could not re-enter the empty-library drop state'
    fire_tauri_drag_event 'tauri://drag-drop' "$public_fixture" >/dev/null ||
      die 'could not drop into the empty library'
    wait_for_script \
      'const image = document.querySelector(".shelf-catalog .cover-art img"); const bounds = image?.getBoundingClientRect(); const cover = image?.parentElement.getBoundingClientRect(); return { cards: document.querySelectorAll(".shelf-catalog [data-shelf-open]").length, cover: Boolean(image?.complete && image.naturalWidth > 0), framed: Boolean(image?.classList.contains("loaded") && bounds.width > 0 && bounds.height > 0 && Math.abs(bounds.width - cover.width) < 1 && Math.abs(bounds.height - cover.height) < 1 && Math.abs(bounds.height - bounds.width * image.naturalHeight / image.naturalWidth) < 1), overlay: Boolean(document.querySelector(".drop-scrim")), working: Boolean(document.querySelector(".library-shell[aria-busy=true]")), status: document.querySelector(".toast-banner")?.textContent || "" };' \
      '.cards == 1 and .cover == true and .framed == true and .overlay == false and .working == false and .status == "已导入拖放的书籍"' \
      'drop did not add a prepared book with its cover to the empty library' >/dev/null
    execute_sync 'document.querySelector(".shelf-catalog .cover-art img")?.dispatchEvent(new Event("error")); return true;' >/dev/null ||
      die 'could not probe cover load failure'
    wait_for_script \
      'return { images: document.querySelectorAll(".shelf-catalog .cover-art img").length, fallback: document.querySelector(".shelf-catalog .cover-glyph")?.textContent || "", title: document.querySelector(".shelf-catalog [data-shelf-open]")?.title || "" };' \
      '.images == 0 and .title != "" and .fallback == (.title | .[0:1] | ascii_upcase)' \
      'cover load failure did not reveal the generated title-glyph fallback' >/dev/null
  fi

  fire_tauri_drag_event 'tauri://drag-drop' "$unsupported_file" >/dev/null ||
    die 'could not synthesize an unsupported drop'
  wait_for_script \
    'const status = document.querySelector(".toast-banner")?.textContent || ""; return { cards: document.querySelectorAll(".shelf-catalog [data-shelf-open]").length, overlay: Boolean(document.querySelector(".drop-scrim")), working: Boolean(document.querySelector(".library-shell[aria-busy=true]")), status, privateName: status.includes("unsupported.pdf") || status.includes("unsupported") || status.includes("/") };' \
    ".cards == $expected_books and .overlay == false and .working == false and .status == \"无法读取所选文件\" and .privateName == false" \
    'unsupported drop did not fail without changing the library' >/dev/null

  wait_for_script 'const report = document.querySelector(".import-report")?.textContent;
return {identified: report?.includes("unsupported.pdf") && report.includes("无法读取所选文件"),
  privatePath: report?.includes("/")};' '.identified and (.privatePath | not)' 'file and reason missing from private import details' >/dev/null
  execute_sync 'location.reload(); return true;' >/dev/null || die 'could not reset the library after drop checks'
  wait_for_script \
    'const events = ["tauri://drag-enter", "tauri://drag-over", "tauri://drag-drop", "tauri://drag-leave"]; const listeners = globalThis.__internal_unstable_listeners_object_id__ || {}; return { ready: document.readyState, cards: document.querySelectorAll(".shelf-catalog [data-shelf-open]").length, listeners: events.map((event) => Object.getOwnPropertyNames(listeners[event] || {}).length), pathInUrl: location.href.includes("fb2-gate") };' \
    ".ready == \"complete\" and .cards == $expected_books and .listeners == [1,1,1,1] and .pathInUrl == false" \
    'drop listeners leaked or the library URL exposed a path' >/dev/null

  library_entry_evidence=$(jq -n \
    --argjson emptyShelf "$([[ $expected_books == 1 ]] && printf true || printf false)" \
    '{events: ["enter", "leave", "drop"], duplicateStable: true, unsupportedRejected: true, pathBoundary: 32, emptyShelf: $emptyShelf, firstImportCover: $emptyShelf, syntheticTauriEvents: true}')
}

verify_current_shelf() {
  local book='.shelf-catalog [data-shelf-open][title="Atha FB2 Gate"]'
  local point fixture="$run_root/ShelfCheckSecond.txt"
  set_window_size 360 760
  wait_for_script '
return { cards: document.querySelectorAll(".shelf-catalog [data-shelf-open]").length,
  title: document.querySelector(".shelf-catalog [data-shelf-open]")?.title };' \
    '.cards == 1 and .title == "Atha FB2 Gate"' 'current shelf did not load the public book' >/dev/null

  printf '%s\n' 'Synthetic native bookshelf check.' >"$fixture"
  printf '%s\n' "$fixture" 'ShelfCheckSecond' >>"$privacy_file"
  fire_tauri_drag_event 'tauri://drag-drop' "$fixture" >/dev/null || die 'could not submit the isolated import'
  wait_for_script '
return { titles: [...document.querySelectorAll(".shelf-catalog [data-shelf-open]")].map(book => book.title).sort() };
' '.titles == ["Atha FB2 Gate","ShelfCheckSecond"]' 'current shelf did not display the imported book' >/dev/null

  local control='.shelf-catalog [data-shelf-open][title="ShelfCheckSecond"]'
  webdriver_click_element '.bar-controls .select-trigger' || die 'could not enter selection'
  webdriver_click_element "$control" || die 'could not select the imported book'
  click_label '.selection-options button' '收藏'
  wait_for_script '
return {saved: document.querySelector(".toast-banner")?.textContent === "已收藏 1 册"};' \
    '.saved' 'the favorite did not save' >/dev/null
  choose_shelf_range '收藏'
  wait_for_script '
return {titles: [...document.querySelectorAll(".shelf-catalog [data-shelf-open]")].map(book => book.title)};' \
    '.titles == ["ShelfCheckSecond"]' 'favorite range did not isolate the favorited book' >/dev/null
  set_shelf_query 'Atha FB2 Gate'
  wait_for_script '
return {count: document.querySelectorAll(".shelf-catalog [data-shelf-open]").length};' \
    '.count == 0' 'favorite search showed a non-favorite book' >/dev/null
  choose_shelf_range '全部藏书'
  wait_for_script '
return {titles: [...document.querySelectorAll(".shelf-catalog [data-shelf-open]")].map(book => book.title)};' \
    '.titles == ["Atha FB2 Gate"]' 'all books did not retain the search' >/dev/null
  set_shelf_query ''
  choose_shelf_sort '最近添加'
  webdriver_click_element 'button[aria-label="清单列表"]' || die 'could not switch to the shelf list'
  choose_shelf_sort '书名' 'Z–A'
  wait_for_script '
return { titles: [...document.querySelectorAll(".book-list [data-shelf-open]")].map(book => book.title),
  overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };' \
    '.titles == ["ShelfCheckSecond","Atha FB2 Gate"] and .overflow == false' \
    'current shelf list did not sort both books at the narrow width' >/dev/null
  set_shelf_query 'Atha FB2 Gate'
  wait_for_script '
return { titles: [...document.querySelectorAll(".book-list [data-shelf-open]")].map(book => book.title) };
' '.titles == ["Atha FB2 Gate"]' 'shelf search did not isolate the public book' >/dev/null
  execute_sync '
window.shelfToolbarGeometry = () => {
  const rects = [".shelf-header",".shelf-sort-row",".range-tabs",".search-pill input",".import-btn",".book-list-row"]
    .map(selector => document.querySelector(selector).getBoundingClientRect());
  return { rects: rects.map(({x, y, width, height}) => [x, y, width, height]), scroll: scrollY };
};
window.shelfToolbarBefore = JSON.stringify(shelfToolbarGeometry());
return true;' >/dev/null
  webdriver_click_element 'button[aria-label="选择"]' || die 'could not enter selection on a searched list'
  wait_for_script '
const input = document.querySelector(".search-pill input");
const importer = document.querySelector(".import-btn");
return { unchanged: JSON.stringify(shelfToolbarGeometry()) === shelfToolbarBefore,
  query: input.value,
  editable: !(input.disabled || input.closest("[inert]")),
  importEnabled: !importer.disabled,
  contextual: !document.querySelector(".shelf-layout-toggle, .sort-menu-trigger") };' \
    '.unchanged and .query == "Atha FB2 Gate" and .editable and .importEnabled and .contextual' \
    'selection changed the searched list or its first-row tools' >/dev/null
  click_label '.selection-scope button' '全选'
  wait_for_script '
return { count: document.querySelector(".selection-count")?.textContent.trim(),
  selected: Array.from(document.querySelectorAll(".shelf-catalog [aria-pressed=true]"), el => el.title) };' \
    '.count == "已选 1 册" and .selected == ["Atha FB2 Gate"]' 'select all exceeded the search results' >/dev/null
  webdriver_click_element 'button[aria-label="退出选择"]' || die 'could not leave selection from a searched list'
  wait_for_script '
return { unchanged: JSON.stringify(shelfToolbarGeometry()) === shelfToolbarBefore,
  query: document.querySelector(".search-pill input").value,
  cleared: !document.querySelector(".shelf-catalog [aria-pressed]") && Boolean(document.querySelector(".import-btn")) };' \
    '.unchanged and .query == "Atha FB2 Gate" and .cleared' 'leaving selection did not preserve layout and query' >/dev/null

  webdriver_click_element "$book" || die 'could not open the search result'
  wait_for_script '
return { ready: document.querySelector(".reader-root")?.dataset.screenReady === "true",
  opening: Boolean(document.querySelector(".opening-art, .opening-veil, .opening-back")),
  error: Boolean(document.querySelector(".reader-route [role=alert]")) };' \
    '.ready == true and .opening == false and .error == false' 'book did not reach its first reading screen' >/dev/null
  point=$(execute_sync '
const rect = document.querySelector(".reader").getBoundingClientRect();
return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };') ||
    die 'could not locate the reading surface'
  perform_pointer_action "$point" tap || die 'could not reveal reader controls'
  wait_for_script '
return { visible: Boolean(document.querySelector("#reader-back")?.getClientRects().length),
  book: document.querySelector(".island-book")?.textContent?.trim() };' \
    '.visible == true and .book == "Atha FB2 Gate"' 'reader controls did not identify the selected book' >/dev/null
  webdriver_click_element '#reader-back' || die 'could not return using the reader control'
  wait_for_script '
const result = document.querySelector(".book-list [data-shelf-open]");
const order = document.querySelector(".sort-menu-trigger");
const retry = document.querySelector(".empty-shelf button");
return { status: retry?.textContent.trim() === "重新加载" ? "fail" : undefined,
  visible: Boolean(result?.getClientRects().length), title: result?.title,
  query: document.querySelector("main[aria-label=书架] input[type=search]")?.value,
  range: document.querySelector("[aria-label=藏书范围] [aria-selected=true]")?.getAttribute("aria-label"),
  sort: order?.querySelector(".sort-field").textContent.trim(), direction: order?.querySelector(".sort-direction").textContent.trim(),
  view: document.querySelector(".shelf-layout-toggle")?.getAttribute("aria-label"),
  cards: document.querySelectorAll(".shelf-catalog [data-shelf-open]").length,
  empty: document.querySelector(".empty-shelf")?.textContent.trim(),
  saved: JSON.parse(sessionStorage.getItem("atha.app.shelf.session.v1") || "null")?.layout,
  focus: document.activeElement === result };' \
    '.visible == true and .title == "Atha FB2 Gate" and .query == .title and .range == "全部藏书" and .sort == "书名" and .direction == "Z–A" and .focus == true' \
    'return did not restore range, search, sort, list, and focus' >/dev/null

  set_shelf_query 'ShelfCheckSecond'
  choose_shelf_range '收藏'
  webdriver_click_element "$control" || die 'could not open the searched favorite'
  reader_ready
  reader_back
  wait_for_script '
const rows = [...document.querySelectorAll(".book-list [data-shelf-open]")];
const order = document.querySelector(".sort-menu-trigger");
return { titles: rows.map(row => row.title),
  query: document.querySelector("main[aria-label=书架] input[type=search]")?.value,
  range: document.querySelector("[aria-label=藏书范围] [aria-selected=true]")?.getAttribute("aria-label"),
  sort: order?.querySelector(".sort-field").textContent.trim(), direction: order?.querySelector(".sort-direction").textContent.trim(),
  focus: document.activeElement === rows[0] };' \
    '.titles == ["ShelfCheckSecond"] and .query == "ShelfCheckSecond" and .range == "收藏" and
      .sort == "书名" and .direction == "Z–A" and .focus' \
    'favorite return did not restore range, search, sort, list, and focus' >/dev/null
}

source "$script_root/lib/reader-linux-ui.sh"

verify_reader_runtime_errors() {
  local errors sentinel
  sentinel=$(execute_sync '
const before = globalThis.__athaReaderRuntimeErrors?.length ?? -1;
console.error("atha-reader-console-probe");
const after = globalThis.__athaReaderRuntimeErrors?.length ?? -1;
globalThis.__athaReaderRuntimeErrors?.pop();
return {before, after};') || die 'could not probe reader console error collection'
  jq -e '.before >= 0 and .after == .before + 1' <<<"$sentinel" >/dev/null ||
    die "reader console errors are not observable (state: $(jq -c . <<<"$sentinel"))"
  errors=$(execute_sync 'return globalThis.__athaReaderRuntimeErrors || null;') ||
    die 'could not inspect reader runtime errors'
  jq -e 'type == "array" and length == 0' <<<"$errors" >/dev/null ||
    die "reader emitted runtime errors (state: $(safe_wait_state "$errors"))"
}

open_book() {
  local kind=$1 id
  case "$kind" in
    public) id=$public_id ;;
    formula) id=$(jq -er '.id' "$formula_record") ;;
    *) die 'unknown seeded book kind' ;;
  esac
  webdriver_click_element ".shelf-catalog [data-shelf-open=\"$id\"]" ||
    die 'could not open the seeded book'
  wait_for_script \
    'return { status: document.documentElement.dataset.status || null, error: document.documentElement.dataset.error || null, reader: new URL(location.href).searchParams.has("manifest"), ready: document.documentElement.hasAttribute("data-reader-ready"), busy: document.querySelector(".reader-shell")?.getAttribute("aria-busy"), screenReady: document.querySelector(".reader-root")?.dataset.screenReady, opening: Boolean(document.querySelector(".opening-art, .opening-veil, .opening-back")), failed: Boolean(document.querySelector(".reader-root [role=alert]")) };' \
    '.reader == true and .ready == true and .busy == "false" and .screenReady == "true" and .opening == false and .failed == false' \
    'reader did not become ready' >/dev/null
  current_book_kind=$kind
  diagnostics_enabled=0
}

enable_diagnostics() {
  local response
  response=$(curl --silent --show-error --fail --max-time 30 \
    --header 'Content-Type: application/json' --data-binary @"$fixture_tools/kernel-payload.json" \
    "$base_url/session/$session_id/execute/sync") || die 'could not mount the kernel diagnostics in the candidate WebView'
  jq -e '.value == true' <<<"$response" >/dev/null || die 'kernel diagnostics setup did not execute'
  wait_for_script \
    'const diagnostics = globalThis.__athaReaderDiagnostics; const snapshot = diagnostics?.snapshot(); return { status: document.documentElement.dataset.status || null, error: document.documentElement.dataset.error || null, available: Boolean(diagnostics?.previousBoundaryProbe && diagnostics?.beginGestureProbe && diagnostics?.pendingFormulaQueueProbe), fontStatus: document.fonts.status, pages: snapshot?.pages ?? null, ordinaryImages: snapshot?.ordinaryCount ?? null, session: snapshot ? { state: snapshot.session.state, section: snapshot.session.currentIndex, contentLoads: snapshot.session.contentLoads, stableLayouts: snapshot.session.stableLayouts, releasedSections: snapshot.session.releasedSections } : null, resources: snapshot ? { pending: snapshot.resources.pending, currentPending: snapshot.resources.currentPending, warming: snapshot.resources.warming, warmDurationMs: snapshot.resources.warmDurationMs } : null };' \
    '.status == "pass" and .available == true' \
    'reader verify diagnostics failed' >/dev/null
  diagnostics_enabled=1
}

pending_formula_queue_probe() {
  local script result
  read -r -d '' script <<'JS' || true
const done = arguments[arguments.length - 1];
globalThis.__athaReaderDiagnostics.pendingFormulaQueueProbe()
  .then((value) => done({ ok: true, value }))
  .catch(() => done({ ok: false }));
JS
  result=$(execute_async "$script") || die 'pending-formula queue diagnostic failed'
  jq -e '
    .ok == true and
    .value.formulas == 8 and
    .value.maxInFlight == 3 and
    .value.startedBeforeClose == 3 and
    .value.notStartedAfterClose == 5 and
    .value.abortedInFlight == 3 and
    .value.lateDetachedWrites == 0 and
    .value.reopenedImages == 8 and
    .value.reopenedPending == 0
  ' <<<"$result" >/dev/null ||
    die "pending-formula queue invariant failed (state: $(safe_wait_state "$(jq -c '.value' <<<"$result")"))"
  jq -c '.value' <<<"$result"
}

open_gesture_section() {
  local href=$1 warm=${2:-true} script arguments result
  [[ $warm == true || $warm == false ]] || die 'gesture warm flag must be true or false'
  arguments=$(jq -cn --arg href "$href" --argjson warm "$warm" '[$href, $warm]')
  read -r -d '' script <<'JS' || true
const done = arguments[arguments.length - 1];
globalThis.__athaReaderDiagnostics.openGestureSection(arguments[0], arguments[1])
  .then((value) => done({ ok: true, value }))
  .catch(() => done({ ok: false }));
JS
  result=$(execute_async "$script" "$arguments") || die 'could not open the diagnostic section'
  jq -e '.ok == true and (.value.section | type == "number") and .value.section > 0' <<<"$result" >/dev/null ||
    die 'diagnostic section is not eligible for a previous-boundary probe'
  printf '%s\n' "$result"
}

scroll_resource_probe() {
  local script result
  read -r -d '' script <<'JS' || true
const done = arguments[arguments.length - 1];
globalThis.__athaReaderDiagnostics.scrollResourceProbe()
  .then((value) => done({ ok: true, value }))
  .catch(() => done({ ok: false }));
JS
  result=$(execute_async "$script") || die 'scroll-resource diagnostic failed'
  jq -e '
    .ok == true and .value.candidate == true and .value.loaded == true and
    .value.pendingAfter < .value.pendingBefore and .value.offsetPreserved == true and
    .value.relayoutPreserved == true
  ' <<<"$result" >/dev/null ||
    die "scroll-resource invariant failed (state: $(safe_wait_state "$(jq -c '.value' <<<"$result")"))"
  jq -c '.value' <<<"$result"
}

previous_boundary_probe() {
  local script result
  read -r -d '' script <<'JS' || true
const done = arguments[arguments.length - 1];
globalThis.__athaReaderDiagnostics.previousBoundaryProbe()
  .then((value) => done({ ok: true, value }))
  .catch(() => done({ ok: false }));
JS
  result=$(execute_async "$script") || die 'previous-boundary diagnostic failed'
  jq -e '
    .ok == true and .value.moved == true and
    .value.sectionDelta == -1 and
    .value.page == .value.lastContentPage and
    .value.page == (.value.pages - 1) and
    .value.emptyTail.scrollPages > .value.emptyTail.expectedPages and
    .value.emptyTail.pages == .value.emptyTail.expectedPages and
    ((.value.settling // false) == false)
  ' <<<"$result" >/dev/null ||
    die "previous-boundary page invariant failed (state: $(jq -c '.value | {sectionDelta, page, pages, lastContentPage, emptyTail}' <<<"$result"))"
  jq -c '.value | {sectionDelta, page, pages, lastContentPage, emptyTail}' <<<"$result"
}

perform_pointer_action() {
  local point=$1 action=$2 action_id payload result=0
  wait_for_script \
    'return { visibility: document.visibilityState };' \
    '.visibility == "visible"' \
    'Linux GUI target is not visible for trusted pointer input' >/dev/null
  action_id="atha-pointer-${BASHPID}-${RANDOM}"
  if [[ $action == tap || $action == context ]]; then
    local button=0
    [[ $action != context ]] || button=2
    payload=$(jq -cn --argjson button "$button" --arg id "$action_id" --argjson point "$point" '{
      actions: [{
        type: "pointer", id: $id, parameters: {pointerType: "mouse"},
        actions: [
          {type: "pointerMove", duration: 0, origin: "viewport", x: ($point.x | round), y: ($point.y | round)},
          {type: "pointerDown", button: $button},
          {type: "pause", duration: 40},
          {type: "pointerUp", button: $button}
        ]
      }]
    }')
  else
    payload=$(jq -cn --arg id "$action_id" --argjson point "$point" '{
      actions: [{
        type: "pointer", id: $id, parameters: {pointerType: "mouse"},
        actions: (
          [
            {type: "pointerMove", duration: 0, origin: "viewport", x: ($point.x | round), y: ($point.y | round)},
            {type: "pointerDown", button: 0}
          ] +
          [range(1; 11) as $step | {
            type: "pointerMove", duration: 16, origin: "viewport",
            x: ($point.x + (($point.endX - $point.x) * $step / 10) | round),
            y: ($point.y + (($point.endY - $point.y) * $step / 10) | round)
          }] +
          [{type: "pointerUp", button: 0}]
        )
      }]
    }')
  fi
  webdriver_native_action actions "$payload" || result=$?
  if ((result != 0)); then
    pointer_action_failure_diagnostic "$action" "$result"
  else
    webdriver_value DELETE "/session/$session_id/actions" >/dev/null 2>&1 || true
  fi
  return "$result"
}

pointer_action_failure_diagnostic() {
  local action=$1 exit_code=$2 payload response probe='{"probeResponded":false}'
  payload=$(jq -cn '{script: "const dialog = document.querySelector(\"#content-dialog\"); return { readyState: document.readyState, visibility: document.visibilityState, dialogOpen: Boolean(dialog?.open), mediaPreview: Boolean(dialog?.classList.contains(\"media-preview\")), readerReady: document.documentElement.hasAttribute(\"data-reader-ready\"), runtimeErrorCount: Array.isArray(globalThis.__athaReaderRuntimeErrors) ? globalThis.__athaReaderRuntimeErrors.length : null };", args: []}')
  if ((exit_code != 28)) && [[ -n $session_id ]] && response=$(curl --silent --show-error --max-time 2 \
    --request POST --header 'Accept: application/json' --header 'Content-Type: application/json' \
    --data "$payload" "$base_url/session/$session_id/execute/sync" 2>/dev/null); then
    probe=$(jq -c '
      if (.value | type == "object") and (.value.error? == null) then
        .value as $value |
        {
          probeResponded: true,
          readyState: (if ["loading", "interactive", "complete"] | index($value.readyState) then $value.readyState else "unknown" end),
          visibility: (if ["visible", "hidden", "prerender"] | index($value.visibility) then $value.visibility else "unknown" end),
          dialogOpen: ($value.dialogOpen == true),
          mediaPreview: ($value.mediaPreview == true),
          readerReady: ($value.readerReady == true),
          runtimeErrorCount: (if ($value.runtimeErrorCount | type) == "number" and $value.runtimeErrorCount >= 0 and $value.runtimeErrorCount <= 100000 then ($value.runtimeErrorCount | floor) else null end)
        }
      else {probeResponded: false} end
    ' <<<"$response" 2>/dev/null) || probe='{"probeResponded":false}'
  fi
  jq -cn --arg unit "$unit" --arg backend "$gdk_backend" --arg action "$action" \
    --argjson exitCode "$exit_code" --argjson probe "$probe" \
    '{event: "webdriver-actions-failed", unit: $unit, backend: $backend, action: $action, exitCode: $exitCode, probe: $probe}' >&2
}

run_gesture_gate() {
  local book_kind=$1 begin_script finish_script
  local scenario target action mode direction expectation sample total arguments begin finished
  read -r -d '' begin_script <<'JS' || true
const done = arguments[arguments.length - 1];
globalThis.__athaReaderDiagnostics
  .beginGestureProbe(arguments[0], arguments[1], arguments[2], arguments[3])
  .then((value) => done({ ok: true, value }))
  .catch((error) => done({ ok: false, code: error instanceof Error ? error.message : "gesture-setup" }));
JS
  read -r -d '' finish_script <<'JS' || true
const done = arguments[arguments.length - 1];
globalThis.__athaReaderDiagnostics.finishGestureProbe(arguments[0])
  .then((value) => done({ ok: true, value }))
  .catch(() => done({ ok: false }));
JS

  total=$((gesture_warmups + gesture_measurements))
  while IFS=$'\t' read -r scenario target action mode direction expectation; do
    for ((sample = 0; sample < total; sample += 1)); do
      arguments=$(jq -cn \
        --arg target "$target" --arg action "$action" --arg mode "$mode" \
        --argjson direction "$direction" \
        '[$target, $action, $mode, $direction]')
      begin=$(execute_async "$begin_script" "$arguments") || die "gesture setup failed for $scenario"
      if ! jq -e '.ok == true and (.value.id | type == "number")' <<<"$begin" >/dev/null; then
        die "gesture setup failed for $scenario (state: $(safe_wait_state "$begin"))"
      fi
      gesture_active=1
      perform_pointer_action "$(jq -c '.value' <<<"$begin")" "$action" ||
        die "trusted pointer action failed for $scenario"
      arguments=$(jq -cn --argjson id "$(jq '.value.id' <<<"$begin")" '[$id]')
      finished=$(execute_async "$finish_script" "$arguments") || die "gesture result failed for $scenario"
      if ! jq -e --arg action "$action" --arg expectation "$expectation" '
        .ok == true and
        (.value |
          .targetHit == true and .trusted == true and .settled == true and
          .preview == false and .compatibilityEvents == 0 and
          (if $action == "drag" then .pointerMoves >= 10 else true end) and
          (.timing.releaseToStableMs | type == "number") and
          (if $expectation == "protected" then
            .samePage == true and .scrollDelta > -1 and .scrollDelta < 1 and
            .visualUpdateSamples == 0
          else
            (.timing.inputToFirstVisualMs | type == "number") and
            (if $action == "tap" then
              (.timing.releaseToFirstVisualMs | type == "number")
            else
              .visualUpdateSamples >= ([3, ((.pointerMoves + 1) / 2 | floor)] | max) and
              (.timing.frameP95Ms | type == "number") and
              (.timing.maxFrameMs | type == "number")
            end) and
            (if $expectation == "page" then
              .singlePage == true and
              (if $action == "drag" then .rafTransformSamples >= 6 else true end)
            elif $expectation == "pan" then
              .samePage == true and (.scrollDelta >= 24 or .scrollDelta <= -24)
            else
              false
            end)
          end)
        )
      ' <<<"$finished" >/dev/null; then
        printf 'gesture_result=%s\n' "$(safe_wait_state "$finished")" >&2
        if [[ -z $formula_epub ]]; then
          printf 'gesture_snapshot=%s\n' "$(execute_sync 'return globalThis.__athaReaderDiagnostics.snapshot();' | jq -c '{pages, swipeDragging, resources, session, navigation}')" >&2
        fi
        die "gesture semantics failed for $scenario"
      fi
      if ((sample >= gesture_warmups)); then
        jq -c \
          --arg book "$book_kind" --arg scenario "$scenario" --arg action "$action" \
          --arg expectation "$expectation" \
          '.value | {
            book: $book,
            scenario: $scenario,
            action: $action,
            expectation: $expectation,
            trusted,
            touch,
            pointerTypes,
            timing
          }' \
          <<<"$finished" >>"$metrics_file"
      fi
    done
  done <<'SCENARIOS'
ordinary-tap	ordinary	tap	edge	1	page
ordinary-drag	ordinary	drag	edge	1	page
formula-tap	formula	tap	edge	1	page
formula-drag	formula	drag	edge	1	page
formula-vertical	formula	drag	vertical	1	protected
table-tap	table	tap	edge	1	page
table-drag	table	drag	edge	1	page
table-vertical	table	drag	vertical	1	protected
overflow-table-tap	overflow-table	tap	edge	1	page
overflow-table-pan-next	overflow-table	drag	pan	1	pan
overflow-table-pan-previous	overflow-table	drag	pan	-1	pan
overflow-table-edge-next	overflow-table	drag	edge	1	page
overflow-table-edge-previous	overflow-table	drag	edge	-1	page
SCENARIOS
  cleanup_gesture || die 'gesture diagnostic cleanup failed'
}

verify_gesture_performance() {
  jq -s -e '
    map(select(.expectation != "protected")) as $samples |
    ($samples | length > 0) and
    ($samples | all(.[];
      .timing.releaseToStableMs >= 0 and
      (if .action == "drag" then
        .timing.inputToFirstVisualMs >= 0 and .timing.maxFrameMs <= 50
      else
        .timing.releaseToFirstVisualMs >= 0
      end)
    ))
  ' "$metrics_file" >/dev/null || die 'gesture maximum-frame threshold failed'

  if ((gesture_measurements >= 20)); then
    if ! jq -s -e '
      def p95($values):
        ($values | sort) as $ordered |
        $ordered[((($ordered | length) * 0.95 | ceil) - 1)];
      map(select(.expectation != "protected")) |
      sort_by([.book, .scenario]) | group_by([.book, .scenario]) |
      all(.[];
        . as $samples |
        p95([$samples[].timing.releaseToStableMs]) <= 400 and
        (if $samples[0].action == "drag"
          then p95([$samples[].timing.inputToFirstVisualMs]) <= 33.4 and
            p95([$samples[].timing.frameP95Ms]) <= 25
          else p95([$samples[].timing.releaseToFirstVisualMs]) <= 50
        end)
      )
    ' "$metrics_file" >/dev/null; then
      jq -s -c '
        def p95($values):
          ($values | sort) as $ordered |
          $ordered[((($ordered | length) * 0.95 | ceil) - 1)];
        map(select(.expectation != "protected")) |
        sort_by([.book, .scenario]) | group_by([.book, .scenario]) |
        map(. as $samples | {
          book: $samples[0].book,
          scenario: $samples[0].scenario,
          input: (if $samples[0].action == "drag" then p95([$samples[].timing.inputToFirstVisualMs]) else null end),
          tap: (if $samples[0].action == "tap" then p95([$samples[].timing.releaseToFirstVisualMs]) else null end),
          frame: (if $samples[0].action == "drag" then p95([$samples[].timing.frameP95Ms]) else null end),
          settle: p95([$samples[].timing.releaseToStableMs]),
          frameSamples: (if $samples[0].action == "drag" then [$samples[].timing.frameP95Ms] | sort else [] end)
        }) |
        map(select(.settle > 400 or .input > 33.4 or .frame > 25 or .tap > 50))
      ' "$metrics_file" >&2
      die 'gesture P95 threshold failed'
    fi
  fi
}

gesture_summary() {
  jq -s --argjson warmups "$gesture_warmups" --argjson measurements "$gesture_measurements" '
    def p95($values):
      ($values | sort) as $ordered |
      if ($ordered | length) == 0 then null
      else $ordered[((($ordered | length) * 0.95 | ceil) - 1)] end;
    . as $all |
    [$all[] | select(.expectation != "protected")] as $measured |
    ($measured | sort_by([.book, .scenario]) | group_by([.book, .scenario]) |
      map(. as $samples | {
        action: $samples[0].action,
        input: (if $samples[0].action == "drag"
          then p95([$samples[].timing.inputToFirstVisualMs]) else null end),
        tap: (if $samples[0].action == "tap"
          then p95([$samples[].timing.releaseToFirstVisualMs]) else null end),
        frame: (if $samples[0].action == "drag"
          then p95([$samples[].timing.frameP95Ms]) else null end),
        settle: p95([$samples[].timing.releaseToStableMs])
      })) as $scenarioMetrics |
    {
      scenarios: ([$all[].scenario] | unique | length),
      warmupsPerScenario: $warmups,
      measurementsPerScenario: $measurements,
      measurements: ($measured | length),
      p95GateApplied: ($measurements >= 20),
      requestedPointerType: "mouse",
      trustedPointerEvents: all($all[]; .trusted == true),
      nativeTouchObserved: any($all[]; .touch == true),
      observedPointerTypes: ([$all[].pointerTypes[]?] | unique),
      inputToFirstVisualP95Ms: ([$scenarioMetrics[].input | select(. != null)] | max),
      tapToFirstVisualP95Ms: ([$scenarioMetrics[].tap | select(. != null)] | max),
      dragFrameP95Ms: ([$scenarioMetrics[].frame | select(. != null)] | max),
      maximumFrameMs: ([$measured[] | select(.action == "drag") | .timing.maxFrameMs] | max),
      releaseToStableP95Ms: ([$scenarioMetrics[].settle] | max)
    }
  ' "$metrics_file"
}

add_record_privacy_tokens() {
  local record=$1
  jq -r '.id, .title, .authors[]?' "$record" >>"$privacy_file"
}

check_app_log_privacy() {
  local logs_root=${1:-$library_root}/logs log_count=0 log
  awk 'length >= 8' "$privacy_file" | sort -u >"$privacy_file.filtered"
  if [[ $scenario == dictionary ]]; then
    # Short terms must match a word, not a letter sequence in a fixed log event.
    awk 'NF && length < 8' "$privacy_file" | sort -u >"$privacy_file.short"
  fi
  while IFS= read -r -d '' log; do
    log_count=$((log_count + 1))
    if grep -Fq -f "$privacy_file.filtered" -- "$log" ||
      { [[ $scenario == dictionary ]] && grep -Fwq -f "$privacy_file.short" -- "$log"; }; then
      die 'AppLog privacy check found private fixture data'
    fi
  done < <(find "$logs_root" -maxdepth 1 -type f -print0 2>/dev/null)
  ((log_count > 0)) || die 'AppLog privacy check found no log output'
}

verify_association() {
  local association_snapshot association_ids
  wait_for_script \
    'const state = new URL(location.href).searchParams.get("state"); return { status: document.documentElement.dataset.status || null, error: document.documentElement.dataset.error || null, screenReady: document.querySelector(".reader-root")?.dataset.screenReady, reader: new URL(location.href).searchParams.has("manifest"), ready: document.documentElement.hasAttribute("data-reader-ready"), state };' \
    ".reader == true and .ready == true and .screenReady == \"true\" and .state == \"$public_book_key\"" \
    'associated cold start did not import and open the public book' >/dev/null
  association_evidence=$(jq -n \
    '{coldStart: true, validImported: 2, invalidSkipped: true, openedFirst: true}')
  open_library "$association_book_count"
  association_snapshot=$(association_library_snapshot) ||
    die 'could not inspect the initial association library'
  jq -e --argjson count "$association_book_count" '
    .count == $count and .publicPresent == true and .extraMatches == 1
  ' <<<"$association_snapshot" >/dev/null ||
    die 'multi-file association launch did not import every valid book'
  association_ids=$(jq -c '.ids' <<<"$association_snapshot")
  repeat_association_launch "$association_ids"
  webdriver_request DELETE "/session/$session_id" >/dev/null || die 'could not close the repeated association session'
  session_id=
  expected_books=$association_book_count
  verify_ordinary_launch
}

verify_initial_library_commands() {
  local initial_library_commands initial_commands
  read -r -d '' initial_library_commands <<'JS' || true
  const done = arguments[arguments.length - 1];
  (async () => {
    try {
      const pending = await window.__TAURI_INTERNALS__.invoke("pending_local_data_restore");
      const deletions = await window.__TAURI_INTERNALS__.invoke("pending_library_book_deletions");
      const books = await window.__TAURI_INTERNALS__.invoke("list_library_books");
      done({
        pending: { ok: true, value: pending },
        deletions: { ok: true, count: deletions.length },
        books: { ok: true, count: books.length },
      });
    } catch (error) {
      done({ pending: { ok: false, code: String(error) } });
    }
  })();
JS
  initial_commands=$(execute_async "$initial_library_commands") || die 'could not probe library commands'
  jq -e --argjson books "$expected_books" '
    .pending.ok == true and .pending.value == null and
    .deletions.ok == true and .deletions.count == 0 and
    .books.ok == true and .books.count == $books
  ' <<<"$initial_commands" >/dev/null ||
    die "initial library commands failed (state: $(jq -c . <<<"$initial_commands"))"
}

verify_workspace_origin() {
  local origin_rejection
  origin_rejection=$(execute_async '
  const done = arguments[arguments.length - 1];
  window.__TAURI_INTERNALS__.invoke("import_library_paths", { paths: ["/tmp/atha-origin.epub"] })
    .then(() => done({ rejected: false }))
    .catch((error) => done({ rejected: true, code: String(error) }));
  ') || die 'could not probe reader-origin drop rejection'
  jq -e '.rejected == true and .code == "invalid-origin"' <<<"$origin_rejection" >/dev/null ||
    die "reader page accepted a library path import (state: $(jq -c . <<<"$origin_rejection"))"
}

say 'seeding the isolated public FB2 library'
mkdir -p -- "$data_home"
ATHA_FB2_GATE_OUTPUT=$run_root ATHA_FB2_GATE_LIBRARY_ROOT=$library_root \
  "$fixture_tools/fb2_import" writes_fb2_gate_fixture --ignored --exact >&2

readonly expected_fixture_sha=155225e7aa977574c5f75559f58ad121004bf714b91e10caeacd774da5550186
[[ $(sha256sum -- "$public_fixture" | awk '{print $1}') == "$expected_fixture_sha" ]] ||
  die 'public FB2 fixture identity changed'
shopt -s nullglob
public_records=("$library_root/Library"/*.json)
(( ${#public_records[@]} == 1 )) || die 'public FB2 seed produced an invalid library'
public_record=${public_records[0]}
public_id=$(jq -er '.id' "$public_record") || die 'public FB2 library record is invalid'
public_source_name=$(jq -r '.sourcePath // empty' "$public_record")
public_manifest=$library_root/ImportedBooks/$public_id/.atha-reader.json
jq -e '.schema == 1 and (.sections | length) == 4 and (.resources | length) == 1 and (.toc | length) == 3' \
  "$public_manifest" >/dev/null || die 'public FB2 manifest shape is invalid'
public_boundary_entry=$(jq -er '.sections[1].href' "$public_manifest") ||
  die 'public FB2 manifest has no boundary section'
if [[ $scenario == memory || $scenario == memory-scale || $scenario == workspace ]]; then
  memory_section=$(jq -er '.sections[2].id' "$public_manifest") ||
    die 'public FB2 manifest has no reading memory section'
  memory_picker=0
  if [[ $scenario == memory ]]; then memory_picker=1; fi
  if [[ $scenario == memory-scale ]]; then
    export ATHA_READING_MEMORY_GATE_BULK_SECTION
    ATHA_READING_MEMORY_GATE_BULK_SECTION=$(jq -er '.sections[1].id' "$public_manifest")
  fi
  ATHA_READING_MEMORY_GATE_ROOT=$library_root \
  ATHA_READING_MEMORY_GATE_EDITION=$public_id \
  ATHA_READING_MEMORY_GATE_SECTION=$memory_section \
  ATHA_READING_MEMORY_GATE_PICKER=$memory_picker \
    "$fixture_tools/message_reading" seeds_reading_memory_gui_fixture --ignored --exact >&2
fi
printf '%s\n' "$public_fixture" 'fb2-gate.fb2' >>"$privacy_file"
printf '%s\n' \
  '公共记忆中的可跳转笔记' '公共记忆中的缺书笔记' \
  '这条最近回应应出现在笔记索引中' '这条回复用于验证消息之间的回应关系' \
  '正文重点' '第二节正文' '缺失原书引用' \
  '已移出的公共书籍' 'Zebra Shelf Sample' 'Untouched shelf sample for the memory picker.' '公共作者' >>"$privacy_file"
add_record_privacy_tokens "$public_record"

expected_books=1
if [[ $scenario == memory ]]; then expected_books=2; fi
if [[ $scenario == formula ]]; then
  say 'seeding the formula benchmark'
  if ! ATHA_EPUB_GATE_LIBRARY_ROOT=$library_root ATHA_EPUB_GATE_SOURCE=$formula_epub \
    "$fixture_tools/epub_import" seeds_private_formula_gui_benchmark --ignored --exact \
      >"$run_root/formula-seed.log" 2>&1; then
    die 'private formula seed failed'
  fi
  all_records=("$library_root/Library"/*.json)
  (( ${#all_records[@]} == 2 )) || die 'private formula seed produced an invalid library'
  formula_record=
  for record in "${all_records[@]}"; do
    if [[ $(jq -er '.id' "$record") != "$public_id" ]]; then
      formula_record=$record
      break
    fi
  done
  [[ -n $formula_record ]] || die 'private formula library record is missing'
  printf '%s\n' "$formula_epub" "$(basename -- "$formula_epub")" \
    "$formula_metadata" "$(basename -- "$formula_metadata")" \
    "$formula_source_sha" "$formula_entry" >>"$privacy_file"
  add_record_privacy_tokens "$formula_record"
  expected_books=2
fi

if [[ $scenario == dictionary ]]; then
  source "$script_root/lib/reader-linux-dictionary.sh"
  prepare_dictionary_gate
fi

session_application=$application
if [[ $scenario == association ]]; then
  say 'preparing a cold-start file-association launch'
  rm -f -- "$public_record"
  if [[ -n $public_source_name ]]; then
    rm -f -- "$library_root/SourceBooks/$public_source_name"
  fi
  rm -rf -- "$library_root/ImportedBooks/$public_id"
  public_book_key=${public_id:0:16}
  association_extra=$run_root/association-extra.md
  association_extra_title=association-extra
  association_invalid=$run_root/association-invalid.md
  printf 'Public multi-file association content.\n' >"$association_extra"
  mkdir -- "$association_invalid"
  printf '%s\n' \
    "$association_extra" "$association_extra_title" 'Public multi-file association content.' \
    "$association_invalid" 'association-invalid.md' >>"$privacy_file"
  association_book_count=2
  association_wrapper=$run_root/launch-associated.sh
  printf '#!/usr/bin/env bash\nexec %q %q %q %q\n' \
    "$application" "$public_fixture" "$association_extra" \
    "$association_invalid" >"$association_wrapper"
  chmod 700 "$association_wrapper"
  session_application=$association_wrapper
fi

say "starting isolated tauri-driver session: $scenario"
session_started=$(date +%s%3N)
start_reader_session

details='{}'
case "$scenario" in
  shelf)
    verify_current_shelf
    details='{"gate":"shelf","import":"pass","favoriteRange":"pass","listSort":"pass","search":"pass","openFirstScreen":"pass","returnState":"pass","returnFocus":"pass","favoriteReturnState":"pass"}'
    ;;
  library)
    verify_library_entry
    open_book public
    open_library "$expected_books"
    for width in 360 1000 1280; do
      height=760
      ((width != 1280)) || height=800
      set_window_size "$width" "$height"
      verify_library_layout "$width" "$height"
    done
    verify_continuous_shelf
    details=$(jq -cn --argjson entry "$library_entry_evidence" --argjson shelf "$continuous_shelf_evidence" \
      '{libraryEntry:$entry,continuousShelf:$shelf}')
    ;;
  settings)
    verify_initial_library_commands
    for width in 360 1000; do
      set_window_size "$width" 760
      verify_library_settings
    done
    verify_typography_reader_roundtrip
    details='{"librarySettings":"pass","initialCommands":"pass","typographyReaderRoundtrip":"pass","backupFailure":"pass"}'
    ;;
  dictionary)
    verify_dictionary_gate
    details=$(jq -cn --argjson benchmark "$dictionary_benchmark" \
      '{dictionary:{mdict:"pass",kindle:"pass",mdd:"pass",privateOutputManifest:"pass",
        selectionLookup:"pass",contained:true,close:"pass",benchmark:$benchmark}}')
    ;;
  workspace)
    set_window_size 1280 800
    open_book public
    verify_workspace_origin
    interface_navigation=$(verify_reader_interface_navigation)
    verify_desktop_workspace
    verify_reader_redesign
    details=$(jq -cn --argjson navigation "$interface_navigation" --argjson workspace "$desktop_workspace_evidence" \
      '{interfaceNavigation:$navigation,desktopWorkspace:$workspace,readerOriginRejection:true,readerChrome:true}')
    ;;
  themes)
    verify_reader_themes
    details='{"readerThemes":{"dayDefault":"paper","nightDefault":"warm-dark","manualAndReopen":"pass"}}'
    ;;
  memory)
    for width in 360 1000; do
      set_window_size "$width" 760
      verify_reading_memory
    done
    details='{"readingMemory":"pass","reviews":"pass","backlinks":"pass","linkedReply":"pass","sourceFilter":"pass","bookPicker":"pass","sameTitleEditionScope":"pass","history":"pass","returnToResults":"pass"}'
    ;;
  long-chapter)
    verify_long_chapter
    ;;
  memory-scale)
    set_window_size 1000 760
    verify_large_reading_memory
    details='{"roots":1003,"olderSource":"pass","visibleHighlight":"pass","positionSort":"pass","overlapPriority":"pass","pagination":"pass","trashRestore":"pass"}'
    ;;
  source-return)
    verify_authoring_cycle
    details=$(jq -cn --argjson authoring "$authoring_cycle_evidence" '{authoringCycle:$authoring}')
    ;;
  clipboard)
    verify_native_clipboard
    details='{"clipboard":{"trustedMouseSelection":true,"nativeTextMatched":true,"display":"isolated Xvfb"}}'
    ;;
  highlights)
    verify_annotation_highlight_style
    details=$(jq -cn --argjson evidence "$annotation_highlight_evidence" '{annotationHighlight:$evidence}')
    ;;
  translation)
    verify_selection_translation
    details='{"translationShell":{"trustedMouseSelection":true,"status":"not-connected","closeButton":true,"escape":true,"positionUnchanged":true}}'
    ;;
  gestures)
    set_window_size 600 760
    open_book public
    enable_diagnostics
    open_gesture_section "$public_boundary_entry" >/dev/null
    pending_formula_queue=$(pending_formula_queue_probe)
    public_boundary=$(previous_boundary_probe)
    open_gesture_section "$public_boundary_entry" >/dev/null
    run_gesture_gate public
    verify_reader_runtime_errors
    verify_gesture_performance
    details=$(jq -cn --argjson queue "$pending_formula_queue" --argjson boundary "$public_boundary" \
      --argjson gestures "$(gesture_summary)" \
      '{diagnosticsSurface:"standalone reader kernel",pendingFormulaQueue:$queue,publicBoundary:$boundary,gestures:$gestures}')
    ;;
  formula)
    say 'running private formula verify, boundary, and gesture diagnostics'
    set_window_size 600 760
    open_book formula
    enable_diagnostics
    open_gesture_section "$formula_entry" false >/dev/null
    scroll_resource=$(scroll_resource_probe)
    formula_opened=$(open_gesture_section "$formula_entry")
    jq -e --argjson formulas "$minimum_formulas" --argjson pages "$minimum_pages" '
      .value.formulas >= $formulas and .value.settledFormulas >= $formulas and
      .value.pages >= $pages and .value.nativePagedScroll == true
    ' <<<"$formula_opened" >/dev/null ||
      die "formula section did not meet count/pagination thresholds (state: $(jq -c '.value | {formulas, settledFormulas, pages, nativePagedScroll}' <<<"$formula_opened"))"
    formula_shape=$(jq -c '.value | {formulas, settledFormulas, pages, nativePagedScroll}' <<<"$formula_opened")
    formula_boundary=$(previous_boundary_probe)
    open_gesture_section "$formula_entry" >/dev/null
    run_gesture_gate private
    verify_reader_runtime_errors
    verify_gesture_performance
    details=$(jq -cn --argjson shape "$formula_shape" --argjson boundary "$formula_boundary" \
      --argjson scroll "$scroll_resource" --argjson gestures "$(gesture_summary)" \
      '{diagnosticsSurface:"standalone reader kernel",formulaShape:$shape,formulaBoundary:$boundary,scrollResource:$scroll,gestures:$gestures}')
    ;;
  association)
    verify_association
    details=$(jq -cn --argjson association "$association_evidence" '{fileAssociation:$association}')
    ;;
esac

if [[ -n $session_id ]]; then
  webdriver_request DELETE "/session/$session_id" >/dev/null || die 'could not close the Tauri session'
  session_id=
fi
systemctl --user stop "$unit.service" >/dev/null || die 'could not stop tauri-driver'
unit_started=0
check_app_log_privacy

jq -n \
  --arg scenario "$scenario" --arg candidate "$application" --arg browserVersion "$browser_version" \
  --arg backend "$gdk_backend" --arg compositing "$compositing_mode" --arg painting "$painting_mode" \
  --argjson details "$details" \
  '{
    evidence: "Linux Tauri GUI", scenario: $scenario, candidate: $candidate,
    webview: "WebKitGTK", driverBrowserVersion: $browserVersion,
    graphics: {backend: $backend, compositing: $compositing, painting: $painting},
    appLogPrivacy: "pass"
  } + $details'
