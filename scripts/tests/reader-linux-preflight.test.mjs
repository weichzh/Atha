import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const helper = fileURLToPath(new URL('../lib/reader-linux-preflight.sh', import.meta.url));
const runner = fileURLToPath(new URL('../check-reader-linux.sh', import.meta.url));
const ui = fileURLToPath(new URL('../lib/reader-linux-ui.sh', import.meta.url));
const linux = { skip: process.platform !== 'linux' };
function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'atha-driver-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, 'home'), bin = join(root, 'bin'), repo = join(root, 'repo with spaces');
  for (const path of [home, bin, repo]) mkdirSync(path);
  symlinkSync('/usr/bin/realpath', join(bin, 'realpath'));
  const env = { ...process.env, PATH: bin, HOME: home };
  delete env.ATHA_TAURI_DRIVER; delete env.CARGO_HOME;
  function executable(path, body = 'exit 0') {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '#!/bin/sh\n' + body + '\n', { mode: 0o700 });
    return path;
  }
  function resolveDriver() {
    return spawnSync('/bin/bash', ['--noprofile', '--norc', '-c', 'readonly repo_root="$2" invocation_root="$3"; source "$1"; atha_reader_driver "$2" "$3"', 'driver-test', helper, repo, root], { env, encoding: 'utf8' });
  }
  return { root, home, bin, repo, env, executable, resolveDriver };
}
test('Driver preflight finds user Cargo installation outside PATH', linux, t => {
  const f = setup(t), expected = f.executable(join(f.home, '.cargo/bin/tauri-driver'));
  const result = f.resolveDriver(); assert.equal(result.status, 0, result.stderr); assert.equal(result.stderr, '', 'must coexist with readonly caller variables'); assert.equal(result.stdout.trim(), expected);
});
test('Driver preflight honors explicit relative path and rejects invalid overrides', linux, t => {
  const f = setup(t), expected = f.executable(join(f.root, 'explicit driver'));
  f.executable(join(f.bin, 'tauri-driver'));
  f.env.ATHA_TAURI_DRIVER = 'explicit driver'; assert.equal(f.resolveDriver().stdout.trim(), expected);
  for (const override of ['missing', f.repo]) {
    f.env.ATHA_TAURI_DRIVER = override;
    const result = f.resolveDriver(); assert.notEqual(result.status, 0); assert.match(result.stderr, /not an executable file/);
  }
});
test('Driver preflight prefers PATH and supports custom CARGO_HOME and legacy cache', linux, t => {
  const f = setup(t), legacy = f.executable(join(f.repo, '.tmp/tauri-driver/bin/tauri-driver'));
  assert.equal(f.resolveDriver().stdout.trim(), legacy);
  f.env.CARGO_HOME = join(f.root, 'custom cargo');
  const cargo = f.executable(join(f.env.CARGO_HOME, 'bin/tauri-driver'));
  assert.equal(f.resolveDriver().stdout.trim(), cargo);
  const path = f.executable(join(f.bin, 'tauri-driver'));
  assert.equal(f.resolveDriver().stdout.trim(), path);
});
function stubPrerequisites(f, touched) {
  for (const command of ['dirname', 'uname']) symlinkSync('/usr/bin/' + command, join(f.bin, command));
  for (const command of ['base64', 'curl', 'jq', 'sha256sum', 'ss', 'systemctl', 'systemd-run', 'WebKitWebDriver', 'mise', 'cargo', 'pnpm', 'python3', 'mkdir']) {
    f.executable(join(f.bin, command), `echo touched > '${touched}'; exit 99`);
  }
}

test('Invalid choices, missing candidates and missing fixtures stop before any side effects', linux, t => {
  const f = setup(t), touched = join(f.root, 'unexpected-side-effect');
  stubPrerequisites(f, touched);
  const application = f.executable(join(f.repo, 'candidate binary'));
  const run = (...args) => spawnSync('/bin/bash', [runner, ...args], { cwd: f.root, env: f.env, encoding: 'utf8' });
  assert.match(run('--help').stdout, /Scenarios/);
  for (const [args, error] of [
    [[], /select a scenario/],
    [['all', '--application', application], /unknown option or scenario/],
    [['gestures', '--shelf', '--application', application], /exactly one scenario/],
    [['shelf'], /provide --application/],
    [['--shelf', '--application', 'missing'], /candidate application is not an executable file/],
    [['shelf', '--application', application], /prepared fixtures are missing/],
    [['--shelf', '--application', '--cpu-painting'], /missing value for --application/],
  ]) {
    const result = run(...args);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, error);
    assert.equal(existsSync(touched), false, result.stderr);
  }
});

test('Missing driver fails a valid selected scenario before fixture writes or GUI startup', linux, t => {
  const f = setup(t), touched = join(f.root, 'unexpected-side-effect');
  stubPrerequisites(f, touched);
  f.env.ATHA_TAURI_DRIVER = join(f.root, 'missing-driver');
  const application = f.executable(join(f.repo, 'candidate binary'));
  f.executable(join(f.repo, 'fixtures/fb2_import'), `echo touched > '${touched}'; exit 99`);
  for (const flags of [[], ['--software-compositing'], ['--cpu-painting'], ['--cpu-painting', '--software-compositing']]) {
    const result = spawnSync('/bin/bash', [runner, 'shelf', '--application', application, ...flags], { cwd: f.root, env: f.env, encoding: 'utf8' });
    assert.notEqual(result.status, 0); assert.match(result.stderr, /ATHA_TAURI_DRIVER is not an executable file/);
    assert.equal(existsSync(touched), false, result.stderr);
  }
});

test('Reading-memory scenario re-seeds the exact recent-reading assertion in each viewport', linux, () => {
  const main = readFileSync(runner, 'utf8');
  assert.match(main, /memory\|workspace\) fixture_executables\+=\(message_reading\)/);
  assert.match(main, /if \[\[ \$scenario == memory \|\| \$scenario == workspace \]\]; then[\s\S]+?seeds_reading_memory_gui_fixture --ignored --exact/);
  assert.match(main, /  memory\)\n    for width in 360 1000; do\n      set_window_size "\$width" 760\n      verify_reading_memory/);
  const source = readFileSync(ui, 'utf8');
  const start = source.indexOf('  statistics=$(jq -cn', source.indexOf('verify_reading_memory()'));
  const end = source.indexOf("  nav_tab '记忆'", start);
  assert(start > 0 && end > start, 'seed the isolated fixture before opening memory');
  const memory = source.slice(start, source.indexOf('\nreader_progress()', end));
  assert(memory.includes('.recent == ["Atha FB2 Gate"]'), 'do not relax the one-book memory contract');
  const seed = source.slice(start, end);
  const result = spawnSync('/bin/bash', ['-c', `set -euo pipefail
public_id=${'1'.repeat(64)}
execute_sync() { printf '%s' "$2" >&2; printf true; }
seed_fixture() {
${seed}}
seed_fixture`], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const [record] = JSON.parse(result.stderr);
  const statistics = JSON.parse(record);
  assert.equal(statistics.schema, 1);
  assert.equal(statistics.books.length, 1);
  assert.equal(statistics.books[0].contentVersion, '1'.repeat(64));
  assert.equal(statistics.books[0].durationMs, 90000);
});

test('Focus reading checks the reading measure and the two insets independently', linux, () => {
  const check = (record, requested = record.width) => {
    const main = readFileSync(runner, 'utf8');
    const viewport = main.slice(main.indexOf('viewport_width_predicate()'), main.indexOf('set_window_size()'));
    return spawnSync('/bin/bash', ['-ec', `
source "$1"
${viewport}
gdk_backend=wayland
jq -e "$(viewport_width_predicate "$2") and ($focus_geometry_predicate)" >/dev/null
`, 'focus-geometry', ui, String(requested)], { input: JSON.stringify(record), encoding: 'utf8' }).status;
  };
  const desktop = { width: 1280, height: 1040, page: 760, spread: false, paddingLeft: 32, paddingRight: 32, filled: true, centered: true, overflow: false };
  assert.equal(check(desktop), 0);
  assert.equal(check({ ...desktop, page: 500 }), 1, 'centering an overly narrow desktop column is not sufficient');
  assert.equal(check({ ...desktop, paddingLeft: 16 }), 1, 'a desktop outer gutter cannot substitute for the left inset');
  assert.equal(check({ ...desktop, paddingRight: 48 }), 1, 'a centered page still needs the default right inset');
  assert.equal(check({ ...desktop, width: 360, page: 296 }), 0);
  assert.equal(check({ ...desktop, width: 360, page: 270 }), 1);
  const spread = { ...desktop, height: 800, page: 1172, spread: true, spine: true };
  assert.equal(check(spread), 0);
  assert.equal(check({ ...spread, page: 760 }), 1, 'wide landscape must not silently show one column');
  assert.equal(check({ ...spread, spine: false }), 1, 'a spread needs a visible gutter');
  assert.equal(check({ ...spread, width: 1707, availableWidth: 1707 }, 1600), 0);
  assert.equal(check({ ...spread, width: 1706, availableWidth: 1707 }, 1600), 1);
});

test('Switching workspace tools rejects a missing or moved position within one chapter', linux, () => {
  const check = (before, after) => spawnSync('/bin/bash', [
    '-ec', 'source "$1"; same_reader_position "$2" "$3"', 'reader-position', ui,
    JSON.stringify(before), JSON.stringify(after)
  ], { encoding: 'utf8' }).status;
  const book = 'a'.repeat(64), start = { section: 'ch1', offset: 221 };
  const state = { book, page: 2, pages: 4, locator: { schema: 1, contentVersion: book, start } };
  assert.equal(check(state, state), 0);
  assert.equal(check(state, { ...state, locator: { ...state.locator, start: { ...start, offset: 422 } } }), 1);
  assert.equal(check(state, { ...state, page: 3 }), 1, 'unchanged stored progress does not excuse a rendered page move');
  assert.equal(check({ locator: null }, { locator: null }), 1, 'two absent locators are not a stable reading position');
});

test('Original-source probe rejects a same-chapter off-page highlight even with the right quote', linux, () => {
  const loaded = spawnSync('/bin/bash', ['-ec', 'source "$1"; printf "%s" "$reader_highlight_script"', 'reader-highlight', ui], { encoding: 'utf8' });
  assert.equal(loaded.status, 0, loaded.stderr);
  const text = '青铜钟下的一只白鹭';
  const domRect = (left, top, width, height) => {
    const bounds = { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height };
    return { ...bounds, toJSON: () => bounds };
  };
  const page = domRect(32, 46, 296, 668);
  const host = { closest: () => ({ getBoundingClientRect: () => page }) };
  const probe = (left, covered = false) => {
    const range = {
      startContainer: { getRootNode: () => ({ host }) }, toString: () => text,
      getClientRects: () => [domRect(left, 74, 133, 22)]
    };
    const document = { querySelector: () => host, elementFromPoint: () => covered ? {} : host };
    return new Function('document', 'CSS', 'innerWidth', 'innerHeight', `
      return function () { ${loaded.stdout} }(['atha-active-annotation'], ${JSON.stringify(text)});
    `)(document, { highlights: new Map([['atha-active-annotation', [range]]]) }, 360, 760);
  };
  assert.equal(probe(51).visible, true);
  const wrongPage = probe(395);
  assert.equal(wrongPage.matches, 1);
  assert.equal(wrongPage.rectCount, 1);
  assert.equal(wrongPage.visible, false);
  assert.equal(probe(51, true).visible, false, 'a covered range is not visible either');
});

for (const caseName of ['pointer', 'formal gesture gate', 'key', 'text', 'click']) test(`Native action timeout stops only its unit without cancellation: ${caseName}`, linux, t => {
  const root = mkdtempSync(join(tmpdir(), 'atha-input-timeout-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const calls = join(root, 'calls');
  mkdirSync(join(root, '.tmp'));
  mkdirSync(join(root, 'run'));
  mkdirSync(join(root, 'other-run'));
  writeFileSync(join(root, 'run', 'isolated-fixture'), 'owned');
  writeFileSync(join(root, 'other-run', 'isolated-fixture'), 'unrelated');
  const source = readFileSync(runner, 'utf8');
  const body = (name, next) => source.slice(source.indexOf(`${name}() {`), source.indexOf(`${next}() {`));
  const publicGate = source.match(/^    run_gesture_gate public$/m)?.[0];
  assert(publicGate, 'the formal public gesture gate must run in the current shell');
  const input = {
    pointer: `perform_pointer_action '{"x":10,"y":20}' tap`,
    key: 'webdriver_key n',
    text: 'webdriver_send_keys .editor draft',
    click: 'webdriver_click_element_ref owned-element',
  };
  const invoke = caseName === 'formal gesture gate' ? `
run_gesture_gate() {
  perform_pointer_action '{"x":10,"y":20}' tap || exit 1
}
${publicGate}` : `
status=0
${input[caseName]} || status=$?
exit "$status"`;
  const result = spawnSync('/bin/bash', ['-c', `set -Eeuo pipefail
repo_root=$ATHA_TIMEOUT_TEST_ROOT
run_root=$repo_root/run
unit=atha-timeout-owned
session_id=owned-session
base_url=http://127.0.0.1:1
unit_started=1
native_action_timed_out=0
gdk_backend=wayland
curl() {
  for request_arg in "$@"; do audit_last_request=$request_arg; done
  local payload
  IFS= read -r payload
  printf 'curl:%s:%s\\n' "$audit_last_request" "$(jq -c '.actions[0].actions[1] // .text // null' <<<"$payload")" >> "$repo_root/calls"
  return 28
}
systemctl() { printf 'systemctl:%s\\n' "$*" >> "$repo_root/calls"; }
cleanup_gesture() { printf 'gesture-cancel\\n' >> "$repo_root/calls"; }
wait_for_script() { printf true; }
webdriver_element_id() { printf owned-element; }
${body('webdriver_request', 'webdriver_value')}
${body('webdriver_value', 'webdriver_native_action')}
${body('webdriver_native_action', 'execute_script')}
${body('webdriver_click_element_ref', 'capture_public_ui')}
${body('perform_pointer_action', 'pointer_action_failure_diagnostic')}
${body('pointer_action_failure_diagnostic', 'run_gesture_gate')}
${body('cleanup', 'wait_for_script')}
source "$1"
trap cleanup EXIT
${invoke}
`, 'native-timeout', ui], { env: { ...process.env, ATHA_TIMEOUT_TEST_ROOT: root }, encoding: 'utf8' });
  assert.equal(result.status, caseName === 'formal gesture gate' ? 1 : 28, result.stderr);
  if (caseName === 'pointer' || caseName === 'formal gesture gate') {
    const diagnosis = JSON.parse(result.stderr);
    assert.equal(diagnosis.exitCode, 28);
    assert.equal(diagnosis.probe.probeResponded, false);
  }
  const requests = readFileSync(calls, 'utf8').trim().split('\n');
  const endpoint = { text: 'element/owned-element/value', click: 'element/owned-element/click' }[caseName] ?? 'actions';
  const lastAction = { key: '{"type":"keyUp","value":"n"}', text: '"draft"', click: 'null' }[caseName] ?? '{"type":"pointerDown","button":0}';
  assert.deepEqual(requests, [
    `curl:http://127.0.0.1:1/session/owned-session/${endpoint}:${lastAction}`,
    'systemctl:--user stop atha-timeout-owned.service',
    'systemctl:--user reset-failed atha-timeout-owned.service'
  ], 'do not send cancellation or touch other units after the stalled action');
  assert.equal(existsSync(join(root, 'run')), false, 'isolated run data must still be cleaned');
  assert.equal(readFileSync(join(root, 'other-run', 'isolated-fixture'), 'utf8'), 'unrelated');
});

test('Formula wrapper selects only formula and forwards explicit candidate, samples and graphics options', linux, t => {
  const f = setup(t);
  const dir = join(f.repo, 'scripts');
  const wrapper = join(dir, 'check-reader-formula-performance.sh');
  mkdirSync(dir);
  writeFileSync(wrapper, readFileSync(new URL('../check-reader-formula-performance.sh', import.meta.url)));
  f.executable(join(dir, 'check-reader-linux.sh'), 'printf "%s\\n" "$@"; exit 23');
  for (const command of ['bash', 'dirname']) symlinkSync('/usr/bin/' + command, join(f.bin, command));
  const args = ['--epub', 'private book.epub', '--metadata', 'private sidecar.json',
    '--application', 'candidate A', '--gesture-measurements', '2', '--software-compositing'];
  const result = spawnSync('/bin/bash', [wrapper, ...args], { cwd: f.root, env: f.env, encoding: 'utf8' });
  assert.equal(result.status, 23);
  assert.deepEqual(result.stdout.trim().split('\n'), [
    'formula', '--formula-epub', 'private book.epub', '--formula-metadata', 'private sidecar.json',
    '--application', 'candidate A', '--gesture-measurements', '2', '--software-compositing',
  ]);
});

test('Scoped local checks use only named files, and stop before type check when the tests fail', linux, t => {
  const f = setup(t);
  const scope = fileURLToPath(new URL('../check-reader-scope.sh', import.meta.url));
  symlinkSync('/usr/bin/dirname', join(f.bin, 'dirname'));
  f.executable(join(f.bin, 'mise'), 'printf "%s\\n" "$*"; if [ "$3" = node ]; then exit "${TEST_RESULT:-0}"; fi');
  const run = (...args) => spawnSync('/bin/bash', [scope, ...args], { cwd: f.root, env: f.env, encoding: 'utf8' });
  assert.equal(run().status, 2);
  assert.equal(run('all').status, 2);
  const result = run('interaction');
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.trim().split('\n');
  assert.deepEqual(lines, [
    'exec -- node --test reader/web/interaction.test.mjs reader/web/navigation.test.mjs reader/web/selection.test.mjs',
    'exec -- pnpm --dir reader/app check',
  ]);
  f.env.TEST_RESULT = '23';
  const failed = run('interaction');
  assert.equal(failed.status, 23);
  assert.equal(failed.stdout.trim(), lines[0]);
});

test('Formula identity mismatch stays private and fails before profile or driver preflight', linux, t => {
  const f = setup(t), touched = join(f.root, 'unexpected-side-effect');
  stubPrerequisites(f, touched);
  f.executable(join(f.bin, 'sha256sum'), 'printf "%064d  -\\n" 1');
  symlinkSync('/usr/bin/awk', join(f.bin, 'awk'));
  rmSync(join(f.bin, 'jq'));
  symlinkSync('/usr/bin/jq', join(f.bin, 'jq'));
  const app = f.executable(join(f.repo, 'candidate'));
  f.executable(join(f.repo, 'fixtures/fb2_import'));
  f.executable(join(f.repo, 'fixtures/epub_import'));
  writeFileSync(join(f.repo, 'fixtures/kernel-payload.json'), '{}');
  const epub = join(f.root, 'PRIVATE-SAMPLE.epub'), metadata = join(f.root, 'PRIVATE-SIDECAR.json');
  writeFileSync(epub, 'PRIVATE-CONTENT');
  writeFileSync(metadata, JSON.stringify({ source_sha256: '0'.repeat(64), entry: 'PRIVATE-ENTRY' }));
  const result = spawnSync('/bin/bash', [runner, 'formula', '--application', app,
    '--formula-epub', epub, '--formula-metadata', metadata], { cwd: f.root, env: f.env, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /formula EPUB does not match its metadata/);
  assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE|0{64}/);
  assert.equal(existsSync(touched), false);
});

test('Dictionary candidate tools and private manifest are explicit and checked before GUI startup', linux, t => {
  const f = setup(t), touched = join(f.root, 'unexpected-side-effect');
  stubPrerequisites(f, touched);
  const app = f.executable(join(f.repo, 'candidate'));
  f.executable(join(f.repo, 'fixtures/fb2_import'));
  const privateDir = join(f.root, 'PRIVATE-FIXTURE');
  mkdirSync(privateDir);
  const run = (scenario, ...args) => spawnSync('/bin/bash', [runner, scenario, '--application', app, ...args], {
    cwd: f.root, env: f.env, encoding: 'utf8'
  });
  const missingTools = run('dictionary', '--private-fixtures', privateDir);
  assert.notEqual(missingTools.status, 0);
  assert.match(missingTools.stderr, /candidate fixture tool is missing: dictionary_unit/);
  f.executable(join(f.repo, 'fixtures/dictionary_unit'));
  f.executable(join(f.repo, 'fixtures/dictionary_lookup'));
  for (const [result, error] of [
    [run('dictionary'), /requires --private-fixtures/],
    [run('dictionary', '--private-fixtures', privateDir), /output manifest is missing/],
    [run('shelf', '--private-fixtures', privateDir), /requires the dictionary scenario/],
  ]) {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, error);
    assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE-FIXTURE/);
  }
  assert.equal(existsSync(touched), false);
});

test('Private dictionary setup runs each real test name, checks MDD and budgets, and emits no fixture details', linux, t => {
  const f = setup(t);
  const runRoot = join(f.repo, 'stub-run'), fixtures = join(f.root, 'tools'), privateDir = join(f.root, 'PRIVATE-FIXTURE');
  for (const path of [runRoot, fixtures, privateDir]) mkdirSync(path);
  const meta = join(privateDir, 'dictionary-english-output.json');
  writeFileSync(meta, JSON.stringify({ mdict: [{ query: 'sample term', definitionSha256: 'PRIVATE-HASH' }], kindle: [] }));
  writeFileSync(join(privateDir, 'PRIVATE-MDICT.mdx'), '');
  const tool = `
set -eu
[ "$ATHA_PRIVATE_DICTIONARY_ROOT" = "$TEST_PRIVATE" ] && [ "$TMPDIR" = "$TEST_RUN" ]
[ "$2" = --exact ] || exit 99
printf '%s\\n' "$1" >>"$TEST_RUN/calls"
printf 'PRIVATE-PANIC-OR-DEBUG-OUTPUT\\n'
case "$1" in
  *private_dictionary_benchmark)
    [ "$ATHA_DICTIONARY_BENCHMARK_ROOT" = "$TEST_RUN/dictionary-benchmark" ]
    [ "$*" = "$1 --exact --color never --ignored --nocapture" ]
    printf 'dictionary_benchmark={"peak_rss_kib":9000,"mdict_cold_lookup_p95_us":1,"kindle_cold_lookup_p95_us":2,"mdd_cold_lookup_p95_us":3,"mdict_hot_lookup_p95_us":4,"kindle_hot_lookup_p95_us":5,"mdd_hot_lookup_p95_us":%s,"unexpected":"PRIVATE-JSON"}\\n' "\${HOT_MDD:-6}"
    ;;
  *seed_private_dictionary_gui_gate)
    [ "$ATHA_DICTIONARY_GATE_DATA_ROOT" = "$TEST_RUN/data/com.atha.reader" ]
    [ "$ATHA_DICTIONARY_GATE_QUERY_PATH" = "$TEST_RUN/legacy-dictionary-query.json" ]
    dir="$ATHA_DICTIONARY_GATE_DATA_ROOT/Dictionaries/only-test-record"
    mkdir -p "$dir"
    printf '{"id":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","format":"mdict","title":"PRIVATE-DICTIONARY-TITLE","entryCount":10,"resourceCount":%s}\\n' "\${MDD_COUNT:-1}" >"$dir/dictionary.json"
    ;;
  *private_english_dictionary_outputs_are_substantive)
    [ "\${FAIL_MANIFEST:-0}" = 0 ] || exit 31
    ;;
esac
if [ "\${EMPTY_TEST:-0}" = 1 ]; then
  printf 'test result: ok. 0 passed;\\n'
else
  printf 'test result: ok. 1 passed;\\n'
fi`;
  for (const name of ['dictionary_lookup', 'dictionary_unit']) f.executable(join(fixtures, name), tool);
  const helper = fileURLToPath(new URL('../lib/reader-linux-dictionary.sh', import.meta.url));
  function run(options = {}) {
    const calls = join(runRoot, 'calls');
    rmSync(calls, { force: true });
    const result = spawnSync('/bin/bash', ['-ec', `
set -Eeuo pipefail
shopt -s nullglob
run_root=$TEST_RUN
library_root=$run_root/data/com.atha.reader
privacy_file=$run_root/privacy.txt
fixture_tools=$2
dictionary_fixtures=$TEST_PRIVATE
dictionary_manifest=$dictionary_fixtures/dictionary-english-output.json
script_root=$(dirname "$1")/..
die() { printf '%s\\n' "$*" >&2; exit 1; }
source "$1"
prepare_dictionary_gate
printf '%s\\n' "$dictionary_benchmark"
`, 'dictionary-setup-test', helper, fixtures], {
      cwd: f.root, env: { ...process.env, TEST_PRIVATE: privateDir, TEST_RUN: runRoot, ...options }, encoding: 'utf8'
    });
    assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE|sample term/);
    return { result, calls: readFileSync(calls, 'utf8').trim().split('\n') };
  }
  const good = run();
  assert.equal(good.result.status, 0, good.result.stderr);
  assert.equal(JSON.parse(good.result.stdout).mdd_hot_lookup_p95_us, 6);
  assert.deepEqual(good.calls, [
    'private_mdict_sample_imports_and_looks_up_without_content_artifacts',
    'reader::dictionary::tests::private_kindle_sample_supports_sparse_exact_lookup',
    'reader::dictionary::tests::private_english_dictionary_outputs_are_substantive',
    'reader::dictionary::tests::private_dictionary_benchmark',
    'reader::dictionary::tests::seed_private_dictionary_gui_gate'
  ]);
  for (const [options, pattern, count] of [
    [{ FAIL_MANIFEST: '1' }, /manifest did not match/, 3],
    [{ HOT_MDD: '100001' }, /did not meet the budget/, 4],
    [{ MDD_COUNT: '0' }, /has no MDict with MDD/, 5],
    [{ EMPTY_TEST: '1' }, /MDict and MDD compatibility failed/, 1],
  ]) {
    const failed = run(options);
    assert.notEqual(failed.result.status, 0);
    assert.match(failed.result.stderr, pattern);
    assert.equal(failed.calls.length, count);
  }
});

test('Dictionary GUI route requires the manifest-backed candidate response before driving selection', linux, t => {
  const f = setup(t);
  const helper = fileURLToPath(new URL('../lib/reader-linux-dictionary.sh', import.meta.url));
  const command = `
set -Eeuo pipefail
run_root=$PWD
privacy_file=$run_root/private-tokens
dictionary_id=9999999999999999999999999999999999999999999999999999999999999999
dictionary_query='fixture keyword'
dictionary_manifest_digest=$TEST_DIGEST
reader_highlight_script=fixture-probe
visible_source_highlight=.visible
die() { printf '%s\\n' "$*" >&2; exit 1; }
set_window_size() { [[ $* == '1000 760' ]]; }
fire_tauri_drag_event() { [[ $1 == tauri://drag-drop && $(<"$2") == "$dictionary_query" ]]; }
wait_for_script() { printf '{"point":{"x":12,"y":20,"endX":42,"endY":20}}\\n'; }
webdriver_click_element() { printf 'click:%s\\n' "$1"; }
reader_ready() { :; }
execute_sync() { printf '"%s"\\n' "$dictionary_id"; }
execute_async() {
  printf '%s\\n' "$1" >"$run_root/native-lookup.js"
  printf '%s\\n' '{"ok":true,"definition":"hello","privateTokens":["SECRET-FIXTURE-CONTENT"]}'
}
reader_chrome() { :; }
click_label() { printf 'label:%s\\n' "$2"; }
set_text_input() { [[ $2 == "$dictionary_query" ]]; }
perform_pointer_action() { [[ $2 == drag ]] && printf 'trusted-drag-route\\n'; }
source "$1"
verify_dictionary_gate`;
  const run = TEST_DIGEST => spawnSync('/bin/bash', ['-ec', command, 'dictionary-gui-stub', helper], {
    cwd: f.root, env: { ...process.env, TEST_DIGEST }, encoding: 'utf8'
  });
  // SHA-256 of the deliberately tiny synthetic candidate definition "hello".
  const good = run('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  assert.equal(good.status, 0, good.stderr);
  assert.match(good.stdout, /trusted-drag-route\nclick:\.selection-capsule button\[aria-label="查词"\]\nclick:.*关闭词典/);
  const script = readFileSync(join(f.root, 'native-lookup.js'), 'utf8');
  assert.doesNotThrow(() => new Function(script));
  assert.match(script, /invoke\("lookup_local_dictionary", \{dictionaryId, query\}\)/);
  const bad = run('0'.repeat(64));
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /candidate MDict definition did not match/);
  assert.doesNotMatch(bad.stdout + bad.stderr, /trusted-drag-route|SECRET|fixture keyword|hello|0{64}/);
});
