# The private dictionary scenario uses only the caller's fixture tools and owned WebDriver session.
# shellcheck shell=bash disable=SC2016

dictionary_test() {
  local failure=$1 executable=$2 filter=$3
  shift 3
  if ! ATHA_PRIVATE_DICTIONARY_ROOT=$dictionary_fixtures TMPDIR=$run_root \
    "$fixture_tools/$executable" "$filter" --exact --color never "$@" \
    >"$run_root/dictionary-test.log" 2>&1 ||
    ! grep -q '^test result: ok\. 1 passed;' "$run_root/dictionary-test.log"; then
    die "$failure"
  fi
}

prepare_dictionary_gate() {
  local ns=reader::dictionary::tests benchmark record paths choice
  dictionary_test 'private MDict and MDD compatibility failed' dictionary_lookup \
    private_mdict_sample_imports_and_looks_up_without_content_artifacts
  dictionary_test 'private Kindle compatibility failed' dictionary_unit "$ns::private_kindle_sample_supports_sparse_exact_lookup"
  dictionary_test 'private English output manifest did not match the dictionaries' dictionary_unit \
    "$ns::private_english_dictionary_outputs_are_substantive"
  ATHA_DICTIONARY_BENCHMARK_ROOT=$run_root/dictionary-benchmark \
    dictionary_test 'private dictionary benchmark failed' dictionary_unit "$ns::private_dictionary_benchmark" --ignored --nocapture
  benchmark=$(sed -n 's/^dictionary_benchmark=//p' "$run_root/dictionary-test.log")
  # Whitelist public measurements instead of echoing the fixture log or arbitrary fields.
  dictionary_benchmark=$(jq -cse '
    select(length == 1) | .[0]
    | {peak_rss_kib,kindle_cold_lookup_p95_us,mdict_cold_lookup_p95_us,mdd_cold_lookup_p95_us,
      kindle_hot_lookup_p95_us,mdict_hot_lookup_p95_us,mdd_hot_lookup_p95_us}
    | select(all(.[]; type == "number" and . >= 0))
  ' <<<"$benchmark" 2>/dev/null) &&
    jq -ef "$script_root/lib/dictionary-benchmark.jq" <<<"$dictionary_benchmark" >/dev/null ||
    die 'private dictionary benchmark did not meet the budget'

  ATHA_DICTIONARY_GATE_DATA_ROOT=$library_root ATHA_DICTIONARY_GATE_QUERY_PATH=$run_root/legacy-dictionary-query.json \
    dictionary_test 'private dictionary GUI seed failed' dictionary_unit "$ns::seed_private_dictionary_gui_gate" --ignored
  paths=("$library_root"/Dictionaries/*/dictionary.json)
  ((${#paths[@]} == 1)) || die 'isolated dictionary fixture did not contain one imported record'
  record=${paths[0]}
  dictionary_id=$(jq -er '
    select(.format == "mdict" and .entryCount > 0 and .resourceCount > 0)
    | .id | select(test("^[0-9a-f]{64}$"))
  ' "$record" 2>/dev/null) || die 'isolated dictionary fixture has no MDict with MDD'
  # Use an already verified manifest query that fits the product selection limit.
  choice=$(jq -ce '
    [.mdict[] | .query |= (gsub("[[:space:]]+"; " ") | sub("^ "; "") | sub(" $"; ""))
      | select((.query | length) > 0 and (.query | length) <= 64)][0] // empty
  ' "$dictionary_manifest" 2>/dev/null) || die 'no manifest MDict query fits a reader selection'
  dictionary_query=$(jq -er '.query' <<<"$choice")
  dictionary_manifest_digest=$(jq -er '.definitionSha256' <<<"$choice")

  {
    printf '%s\n' "$dictionary_fixtures" "$dictionary_manifest" 'dictionary-english-output.json' "$dictionary_query"
    jq -r '.id, .title' "$record" 2>/dev/null
    jq -r '.mdict[], .kindle[] | .query, .definitionSha256' "$dictionary_manifest" 2>/dev/null
    while IFS= read -r -d '' file; do printf '%s\n' "$file" "${file##*/}"; done < <(
      find "$dictionary_fixtures" -type f \( -iname '*.mdx' -o -iname '*.mdd' -o -iname '*.mobi' -o -iname '*.azw' -o -iname '*.azw3' \) -print0
    )
  } >>"$privacy_file"
}

verify_dictionary_gate() {
  local book="$run_root/AthaDictionaryGate.txt" point search_args lookup_args expected id digest
  set_window_size 1000 760
  printf '%s\n' "$dictionary_query" >"$book"
  printf '%s\n' "$book" 'AthaDictionaryGate.txt' 'AthaDictionaryGate' >>"$privacy_file"
  fire_tauri_drag_event 'tauri://drag-drop' "$book" >/dev/null || die 'could not import the dictionary-selection document'
  wait_for_script 'return { ready: Boolean(document.querySelector("[data-shelf-open][title=AthaDictionaryGate]")) };' \
    '.ready' 'dictionary-selection document did not import' >/dev/null
  id=$(execute_sync 'return document.querySelector("[data-shelf-open][title=AthaDictionaryGate]")?.dataset.shelfOpen;' |
    jq -er 'strings | select(test("^[0-9a-f]{64}$"))') || die 'dictionary-selection document has no content identity'
  printf '%s\n' "$id" >>"$privacy_file"
  webdriver_click_element '[data-shelf-open][title=AthaDictionaryGate]' || die 'could not open the dictionary-selection document'
  reader_ready

  lookup_args=$(jq -cn --arg id "$dictionary_id" --arg query "$dictionary_query" '[$id,$query]')
  expected=$(execute_async '
const [dictionaryId, query, done] = arguments;
(async () => {
  try {
    const invoke = (command, args) => window.__TAURI_INTERNALS__.invoke(command, args);
    const records = await invoke("list_local_dictionaries");
    const result = await invoke("lookup_local_dictionary", {dictionaryId, query});
    const normalize = text => text.replace(/\p{White_Space}+/gu, " ").replace(/^ | $/g, "");
    const body = result && new DOMParser().parseFromString(result.definitionHtml || result.definition, "text/html").body;
    body?.querySelectorAll("script, iframe, object, embed, style, link").forEach(node => node.remove());
    if (!body || records.length !== 1 || records[0].id !== dictionaryId || records[0].resourceCount < 1 ||
        result.dictionaryId !== dictionaryId || normalize(result.headword).toLowerCase() !== query.toLowerCase() ||
        !normalize(body.textContent) || document.querySelector(".dict-card")) return done({ok:false});
    globalThis.__athaDictionaryGateExpected = normalize(body.textContent);
    done({ok:true, definition:normalize(result.definition),
      privateTokens:[result.headword, result.definition, result.definitionHtml, normalize(body.textContent)]});
  } catch {
    done({ok:false});
  }
})();' "$lookup_args") || die 'could not inspect the native dictionary command'
  jq -er 'select(.ok == true) | .privateTokens[]' <<<"$expected" >>"$privacy_file" 2>/dev/null ||
    die 'isolated candidate did not return the expected MDict lookup'
  digest=$(jq -jer '.definition | strings | select(length > 0)' <<<"$expected" 2>/dev/null | sha256sum | awk '{print $1}') ||
    die 'isolated candidate returned no plain MDict definition'
  [[ $digest == "$dictionary_manifest_digest" ]] || die 'candidate MDict definition did not match the private output manifest'
  reader_chrome
  webdriver_click_element 'button[aria-label="目录与全书搜索"]' || die 'could not open tools for dictionary selection'
  click_label '.dir-tabs button' '全书搜索'
  set_text_input '.directory-dialog input[type=search]' "$dictionary_query"
  webdriver_click_element '.directory-dialog button[type=submit]' || die 'could not find the private selection in the fixture'
  wait_for_script 'return { hits: document.querySelectorAll(".directory-dialog .search-hit-row").length };' \
    '.hits == 1' 'private selection did not produce one book-search hit' >/dev/null
  webdriver_click_element '.directory-dialog .search-hit-row' || die 'could not open the private search hit'
  search_args=$(jq -cn --arg query "$dictionary_query" '[["atha-search"],$query]')
  point=$(wait_for_script "$reader_highlight_script" "($visible_source_highlight) and .point != null" \
    'the exact dictionary query was not selectable in the reader' "$search_args" | jq -ce .point)
  perform_pointer_action "$point" drag || die 'trusted drag did not select the dictionary query'
  webdriver_click_element '.selection-capsule button[aria-label="查词"]' || die 'could not click selection lookup'
  wait_for_script '
const card = document.querySelector(".dict-card");
const html = card?.querySelector(".dict-html");
const rect = card?.getBoundingClientRect();
return {
  matches: Boolean(html && html.textContent.replace(/\p{White_Space}+/gu, " ").replace(/^ | $/g, "") === globalThis.__athaDictionaryGateExpected),
  contained: Boolean(rect && rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth &&
    rect.top >= 0 && rect.bottom <= innerHeight && card.getAnimations().every(a => a.playState !== "running")),
  loadingOrEmpty: Boolean(card?.querySelector(".dict-loading"))
};' '.matches and .contained and (.loadingOrEmpty | not)' 'selection lookup did not render the native definition inside the viewport' >/dev/null
  webdriver_click_element 'button[aria-label="关闭词典"]' || die 'could not close the dictionary card'
  wait_for_script 'return { closed: !document.querySelector(".dict-card") };' \
    '.closed' 'the dictionary card did not close' >/dev/null
}
