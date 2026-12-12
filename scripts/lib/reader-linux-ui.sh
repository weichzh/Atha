#!/usr/bin/env bash
# Current Svelte UI checks. The kernel diagnostic document is never used here.
# shellcheck disable=SC2016

click_label() {
  local selector=$1 label=$2 element
  element=$(wait_for_script '
const [selector, label] = arguments;
const roots = [document];
for (const root of roots) {
  for (const node of root.querySelectorAll("m-navigation-bar,m-navigation-rail,m-radios"))
    if (node.shadowRoot && node.getClientRects().length) roots.push(node.shadowRoot);
}
const button = roots.flatMap(root => [...root.querySelectorAll(selector)]).find(it =>
  (it.getAttribute("aria-label") || it.labels?.[0]?.textContent.trim() || it.textContent.trim()) === label &&
  it.getClientRects().length);
let ready = false;
if (button) {
  const r = button.getBoundingClientRect(), root = button.getRootNode();
  const hit = root.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  ready = Boolean(hit && button.contains(hit) &&
    (!root.host || document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === root.host));
  if (!ready) button.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
}
return {button: button || null, ready};' '.ready' "control not reachable: $label"     "$(jq -cn --arg selector "$selector" --arg label "$label" '[$selector,$label]')" |
    jq -er '.button["element-6066-11e4-a52e-4f735466cecf"]') || die "control not found: $label"
  webdriver_click_element_ref "$element" || die "could not click: $label"
}

set_text_input() {
  local selector=$1 value=$2
  [[ $(execute_sync '
const input = document.querySelector(arguments[0]);
if (!input) return false;
input.value = arguments[1];
input.dispatchEvent(new Event("input", {bubbles: true}));
return true;' "$(jq -cn --arg selector "$selector" --arg value "$value" '[$selector,$value]')") == true ]] ||
    die "could not fill $selector"
}

choose_shelf_sort() {
  local field=$1 direction=${2-}
  webdriver_click_element '.sort-menu-trigger' || die 'could not open shelf sort menu'
  click_label '.shelf-sort-menu [role=menuitemradio]' "$field"
  if [[ -n $direction ]]; then
    webdriver_click_element '.sort-menu-trigger' || die 'could not open shelf sort directions'
    click_label '.shelf-sort-menu [role=menuitemradio]' "$direction"
  fi
  [[ $(execute_sync '
const [field, direction] = arguments;
const trigger = document.querySelector(".sort-menu-trigger");
return trigger?.querySelector(".sort-field").textContent.trim() === field &&
  (!direction || trigger.querySelector(".sort-direction").textContent.trim() === direction);'     "$(jq -cn --arg field "$field" --arg direction "$direction" '[$field,$direction]')") == true ]] ||
    die 'requested shelf sort did not activate'
}

choose_shelf_range() {
  webdriver_click_element "[aria-label=藏书范围] [role=tab][aria-label='$1']" || die 'could not change shelf range'
  [[ $(execute_sync '
return document.querySelector("[aria-label=藏书范围] [aria-selected=true]")?.getAttribute("aria-label") === arguments[0];'     "$(jq -cn --arg label "$1" '[$label]')") == true ]] || die 'requested shelf range did not activate'
}

set_shelf_query() {
  set_text_input 'main[aria-label="书架"] input[type=search]' "$1"
}

verify_library_layout() {
  local width=$1 height=$2
  webdriver_click_element 'button[aria-label="清单列表"]' || die 'could not switch to list view'
  wait_for_script '
const rows = [...document.querySelectorAll(".book-list [data-shelf-open]")];
const valid = rows.every(row => {
  const outer = row.getBoundingClientRect();
  const thumb = row.querySelector(".list-thumb").getBoundingClientRect();
  const title = row.querySelector(".list-title").getBoundingClientRect();
  const author = row.querySelector(".list-sub").getBoundingClientRect();
  return thumb.width > 0 && thumb.left >= outer.left - 1 && thumb.right <= title.left + 1 &&
    title.right <= outer.right + 1 && author.right <= outer.right + 1 &&
    title.top <= author.top && thumb.bottom <= outer.bottom + 1;
});
const controls = [...document.querySelectorAll(".search-pill input, .bar-controls button, .import-btn, .range-tabs [role=tab], .sort-menu-trigger")];
return { width: innerWidth, count: rows.length, valid, controls: controls.length,
  clipped: controls.some(el => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1),
  overflow: document.documentElement.scrollWidth > innerWidth };' \
    ".width >= $((width - 2)) and .width <= $((width + 2)) and .count == $expected_books and .valid and .controls >= 6 and (.clipped | not) and (.overflow | not)" \
    "catalogue list layout failed at ${width}x${height}" >/dev/null

  if ((width == 1000)); then
    set_shelf_query 'Atha FB2 Gate'
    wait_for_script '
const rows = [...document.querySelectorAll(".book-list [data-shelf-open]")];
return { titles: rows.map(row => row.title) };' \
      '.titles == ["Atha FB2 Gate"]' 'shelf search did not filter the catalogue' >/dev/null
    set_shelf_query ''
    choose_shelf_sort '进度'
    wait_for_script '
const rows = [...document.querySelectorAll(".book-list [data-shelf-open]")];
const progress = rows.map(row => Number(row.querySelector(".list-percent")?.textContent.replace("%", "") ?? -1));
return { count: rows.length, sorted: progress.every((value, i) => i === 0 || value <= progress[i-1]),
  publicHasProgress: rows.some(row => row.title === "Atha FB2 Gate" && row.querySelector(".list-percent")) };' \
      ".count == $expected_books and .sorted == true and .publicHasProgress == true" \
      'reading-progress order did not reuse the complete catalogue' >/dev/null
    choose_shelf_sort '书名'
  fi
  webdriver_click_element 'button[aria-label="封面网格"]' || die 'could not switch to grid view'
  wait_for_script '
const cards = [...document.querySelectorAll(".book-grid .book-card")].map(card => card.getBoundingClientRect());
const overlap = cards.some((left, i) => cards.slice(i + 1).some(right =>
  left.left < right.right && left.right > right.left && left.top < right.bottom && left.bottom > right.top));
return {count: cards.length, overlap, overflow: document.documentElement.scrollWidth > innerWidth};' \
    ".count == $expected_books and (.overlap | not) and (.overflow | not)" \
    "catalogue grid layout failed at ${width}x${height}" >/dev/null
}

wait_shelf_selection() {
  wait_for_script '
const actions = document.querySelector("[aria-label=选中书籍操作]");
const buttons = [...(actions?.querySelectorAll(".selection-options button") ?? [])];
const rects = buttons.map(button => button.getBoundingClientRect());
return {selected: document.querySelectorAll(".shelf-catalog [data-shelf-open][aria-pressed=true]").length,
  labels: buttons.map(button => button.getAttribute("aria-label") || button.textContent.trim()),
  fits: rects.every((rect, i) => rect.width > 0 && rect.height > 0 && rect.left >= 0 &&
    rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight &&
    rects.slice(0, i).every(prev => prev.right <= rect.left + 1 || prev.bottom <= rect.top + 1) &&
    buttons[i].contains(document.elementFromPoint(rect.x + rect.width/2, rect.y + rect.height/2))),
  clipped: buttons.some((button,i) => {
    const box = rects[i], range = document.createRange();
    const label = [...button.querySelectorAll("span")].findLast(el => el.textContent.trim());
    if (!label) return true;
    range.selectNodeContents(label);
    return [...range.getClientRects(), ...[...button.querySelectorAll("svg")].map(el => el.getBoundingClientRect())]
      .some(r => !r.width || r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1);
  }) };' \
    '.selected == 1 and .labels[0] == "分组到" and (.labels[1] == "收藏" or .labels[1] == "取消收藏") and
      .labels[2:] == ["换封面","编辑信息","移出","删除"] and .fits and (.clipped | not)' \
    'single-book selection actions did not fit' >/dev/null
}

select_shelf_book() {
  local selector=$1 key=${2:-context}
  [[ $(execute_sync '
const button = document.querySelector(arguments[0]);
if (!button) return false;
const event = arguments[1] === "keyboard" ?
  new KeyboardEvent("keydown", {key: "F10", shiftKey: true, bubbles: true, cancelable: true}) :
  new MouseEvent("contextmenu", {button: 2, bubbles: true, cancelable: true});
button.focus();
return !button.dispatchEvent(event);' "$(jq -cn --arg selector "$selector" --arg key "$key" '[$selector,$key]')") == true ]] ||
    die 'book selection did not handle the context action'
  click_label '.desktop-context-menu [role=menuitem]' '选中此书'
  wait_shelf_selection
}

long_press_shelf_book() {
  [[ $(execute_async '
const done = arguments[arguments.length - 1];
const button = document.querySelector(arguments[0]);
if (!button) return done(false);
const rect = button.getBoundingClientRect();
const event = type => new PointerEvent(type, {bubbles: true, cancelable: true, pointerId: 91,
  pointerType: "touch", isPrimary: true, button: 0, clientX: rect.left + 20, clientY: rect.top + 20});
button.dispatchEvent(event("pointerdown"));
setTimeout(() => { button.dispatchEvent(event("pointerup")); done(true); }, 550);
' "$(jq -cn --arg selector "$1" '[$selector]')") == true ]] || die 'could not long-press a catalogue book'
  wait_shelf_selection
}

reader_ready() {
  wait_for_script '
return {ready: document.querySelector(".reader-root")?.dataset.screenReady === "true",
  busy: document.querySelector(".reader-shell")?.getAttribute("aria-busy"),
  blocked: Boolean(document.querySelector(".opening-back, .opening-veil, .error-overlay"))};' \
    '.ready == true and .busy == "false" and .blocked == false' 'current reader did not settle' >/dev/null
}

webdriver_key() {
  local key=$1 payload
  payload=$(jq -cn --arg key "$key" '{actions:[{type:"key",id:"atha-keyboard",actions:[
    {type:"keyDown",value:$key},{type:"keyUp",value:$key}]}]}')
  webdriver_native_action actions "$payload"
}

reader_chrome() {
  [[ $(execute_sync 'return Boolean(document.querySelector(".reader-controls"));') == true ]] && return
  if [[ ${1:-} == keyboard ]]; then
    # A tap on the saved original can select its annotation rather than show controls.
    webdriver_key h || die 'could not reveal reader chrome with the keyboard'
  else
    local point
    point=$(execute_sync 'const r=document.querySelector(".reader").getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2};')
    perform_pointer_action "$point" tap || die 'could not reveal reader chrome'
  fi
  wait_for_script 'return { chrome: Boolean(document.querySelector("#reader-back")) };' \
    '.chrome == true' 'reader chrome did not open' >/dev/null
}

reader_back() {
  reader_chrome "$@"
  webdriver_click_element '#reader-back' || die 'could not return with the reader back control'
  current_book_kind=
  diagnostics_enabled=0
}

verify_continuous_shelf() {
  local fixture=$run_root/ShelfGateRoundTrip.txt fixture_id fixture_source card state term
  printf '%s\n' 'Atha native shelf fixture body marker.' >"$fixture"
  printf '%s\n' "$fixture" 'ShelfGateRoundTrip' 'Atha native shelf fixture body marker.' \
    '原生验收标签' '原生验收主题' '原生验收系列' >>"$privacy_file"
  fire_tauri_drag_event 'tauri://drag-drop' "$fixture" >/dev/null || die 'could not import round-trip fixture'
  card='.shelf-catalog [data-shelf-open][title="ShelfGateRoundTrip"]'
  state=$(wait_for_script '
const cards = [...document.querySelectorAll(".shelf-catalog [data-shelf-open]")];
return {count: cards.length, id: cards.find(card => card.title === "ShelfGateRoundTrip")?.dataset.shelfOpen};' \
    ".count == $((expected_books + 1)) and (.id | test(\"^[a-f0-9]{64}$\"))" 'round-trip fixture did not import')
  fixture_id=$(jq -er .id <<<"$state")
  printf '%s\n' "$fixture_id" >>"$privacy_file"
  fixture_source=$(jq -er '.sourcePath | select(test("^[a-f0-9]{64}\\.txt$"))' "$library_root/Library/$fixture_id.json") ||
    die 'round-trip fixture has no staged source'

  select_shelf_book "$card"
  click_label '.selection-options button' '收藏'
  wait_for_script '
return {favorite: Boolean(document.querySelector(".book-card:has([title=ShelfGateRoundTrip]) [aria-label=已收藏]")),
  selecting: Boolean(document.querySelector(".shelf-actions"))};' \
    '.favorite and (.selecting | not)' 'favorite did not save and exit selection' >/dev/null
  select_shelf_book "$card" keyboard
  webdriver_click_element '.selection-options button[aria-label="编辑信息"]' || die 'could not open classification'
  wait_for_script 'return {open: Boolean(document.querySelector(".edit-dialog"))};' '.open' 'classification dialog did not open' >/dev/null
  set_text_input '.edit-form textarea[name="tags"]' '原生验收标签'
  set_text_input '.edit-form textarea[name="subjects"]' '原生验收主题'
  set_text_input '.edit-form textarea[name="series"]' '原生验收系列'
  webdriver_click_element '.edit-form button[type=submit]' || die 'could not save fixture classification'
  wait_for_script 'return {saved: document.querySelector(".toast-banner")?.textContent === "已保存分类信息"};' \
    '.saved' 'classification did not save' >/dev/null
  open_library "$((expected_books + 1))"
  wait_for_script '
return {favorite: Boolean(document.querySelector(".book-card:has([title=ShelfGateRoundTrip]) [aria-label=已收藏]"))};' \
    '.favorite' 'favorite did not survive reload' >/dev/null
  choose_shelf_range '收藏'
  wait_for_script '
return {titles: Array.from(document.querySelectorAll(".shelf-catalog [data-shelf-open]"), el => el.title)};' \
    '.titles == ["ShelfGateRoundTrip"]' 'favorite range should only show the favorited book' >/dev/null
  for term in 原生验收标签 原生验收主题 原生验收系列; do
    set_shelf_query "$term"
    wait_for_script '
return {titles: [...document.querySelectorAll(".shelf-catalog [data-shelf-open]")].map(el => el.title)};' \
      '.titles == ["ShelfGateRoundTrip"]' 'saved metadata was not searchable after reload' >/dev/null
  done
  set_shelf_query 'Atha FB2 Gate'
  wait_for_script '
return {titles: [...document.querySelectorAll(".shelf-catalog [data-shelf-open]")].map(el => el.title),
  conditions: document.querySelectorAll(".search-chip").length};' \
    '.titles == [] and .conditions == 1' 'a non-favorite leaked into the favorite search' >/dev/null
  choose_shelf_range '全部藏书'
  wait_for_script '
return {titles: Array.from(document.querySelectorAll(".shelf-catalog [data-shelf-open]"), el => el.title)};' \
    '.titles == ["Atha FB2 Gate"]' 'all books did not keep the search query' >/dev/null
  set_shelf_query '原生验收系列'
  choose_shelf_range '收藏'
  choose_shelf_sort '最近添加'
  choose_shelf_sort '书名' 'Z–A'
  webdriver_click_element 'button[aria-label="清单列表"]' || die 'could not switch to the searched list'
  wait_for_script '
return {titles: [...document.querySelectorAll(".book-list [data-shelf-open]")].map(el => el.title)};' \
    '.titles == ["ShelfGateRoundTrip"]' 'series search did not isolate the fixture' >/dev/null
  webdriver_click_element "$card" || die 'could not open the searched fixture'
  reader_ready
  reader_chrome
  webdriver_click_element 'button[aria-label="目录与全书搜索"]' || die 'could not open reader directory'
  click_label '.directory-dialog button' '全书搜索'
  set_text_input '.directory-dialog input[type=search], .directory-dialog input[placeholder]' 'native shelf fixture body marker'
  click_label '.directory-dialog button[type=submit]' '搜索'
  wait_for_script '
return {exact: [...document.querySelectorAll(".directory-dialog button")].some(el =>
  el.textContent.includes("Atha native shelf fixture body marker."))};' \
    '.exact' 'the reader did not find the distinct fixture text' >/dev/null
  execute_sync 'document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true})); return true;' >/dev/null
  wait_for_script 'return {dismissed: !document.querySelector(".directory-dialog")};' '.dismissed' 'reader search did not close' >/dev/null
  reader_back
  wait_for_script '
const button = document.querySelector(".book-list [data-shelf-open][title=ShelfGateRoundTrip]");
const order = document.querySelector(".sort-menu-trigger");
return {query: document.querySelector("main[aria-label=书架] input[type=search]")?.value,
  range: document.querySelector("[aria-label=藏书范围] [aria-selected=true]")?.getAttribute("aria-label"),
  sort: order?.querySelector(".sort-field").textContent.trim(), direction: order?.querySelector(".sort-direction").textContent.trim(),
  focused: Boolean(button && document.activeElement === button),
  cards: document.querySelectorAll(".book-list [data-shelf-open]").length};' \
    '.query == "原生验收系列" and .range == "收藏" and .sort == "书名" and .direction == "Z–A" and .focused and .cards == 1' \
    'return did not preserve range, query, list, sort direction and focus' >/dev/null

  local recent='button[data-shelf-recent-return][aria-haspopup=dialog]'
  wait_for_script '
const fab = document.querySelector("[data-shelf-recent-return]")?.getBoundingClientRect();
return {standard: fab?.width === 56 && fab.height === 56};' \
    '.standard' 'recent reading did not show a 56px FAB' >/dev/null
  webdriver_click_element "$recent" || die 'could not open the recent reading drawer'
  wait_for_script '
const drawer = document.querySelector(".recent-drawer[open]");
return {ready: Boolean(drawer && drawer.getAnimations().every(animation => animation.playState !== "running"))};' \
    '.ready' 'the recent reading drawer did not finish appearing' >/dev/null
  webdriver_click_element '.recent-drawer[open] .recent-book[title="ShelfGateRoundTrip"]' || die 'could not resume fixture from Recent Reading'
  reader_ready
  reader_back
  wait_for_script '
const button = document.querySelector("[data-shelf-recent-return]");
return {focused: Boolean(button && document.activeElement === button), closed: !document.querySelector(".recent-drawer[open]")};' \
    '.focused and .closed' 'return from recent reading did not restore the drawer trigger' >/dev/null

  choose_shelf_range '全部藏书'
  webdriver_click_element 'button[aria-label="清空搜索"]' || die 'could not clear the shelf search'
  choose_shelf_sort '书名' 'A–Z'
  webdriver_click_element 'button[aria-label="封面网格"]' || die 'could not restore the grid'
  long_press_shelf_book "$card"
  click_label '.selection-options button' '删除'
  wait_for_script '
const dialog = document.querySelector(".confirm-dialog");
return {confirmedScope: Boolean(dialog?.textContent.includes("对话和历史快照仍保留") &&
  dialog.textContent.includes("阅读进度、书签和排版设置"))};' \
    '.confirmedScope' 'local-data delete confirmation did not describe the scope' >/dev/null
  click_label '.confirm-dialog button' '删除本地数据'
  wait_for_script '
return {count: document.querySelectorAll(".shelf-catalog [data-shelf-open]").length,
  fixture: Boolean(document.querySelector(".shelf-catalog [title=ShelfGateRoundTrip]")),
  conditions: document.querySelectorAll(".search-chip").length,
  deleted: document.querySelector(".toast-banner")?.textContent === "已删除 1 册"};' \
    ".count == $expected_books and (.fixture | not) and .conditions == 0 and .deleted" \
    'local deletion did not restore the original shelf' >/dev/null
  [[ ! -e $library_root/Library/$fixture_id.json && ! -e $library_root/ImportedBooks/$fixture_id &&
    ! -e $library_root/SourceBooks/$fixture_source ]] || die 'fixture files survived local deletion'
  continuous_shelf_evidence='{"savedOrganization":true,"organizationAfterReload":true,"scopedSearch":true,"realReaderContent":true,"returnedQuerySortDirectionViewFocus":true,"recentReadingDrawerResume":true,"contextSelection":true,"keyboardSelection":true,"syntheticTouchLongPressSelection":true,"fixtureDeleted":true}'
}

nav_tab() {
  click_label '.classic-navigation .nav-item, .mtrl-navigation-bar button, .mtrl-navigation-rail button' "$1"
}

settings_section() {
  local section=$1
  if [[ $(execute_sync 'return Boolean(document.querySelector(".settings-back"));') == true ]]; then
    webdriver_click_element '.settings-back' || die 'could not return to settings index'
  fi
  webdriver_click_element ".settings-index [data-setting='$section']" || die "could not open settings section: $section"
}

verify_library_settings() {
  nav_tab '设置'
  settings_section appearance
  execute_sync 'globalThis.__readerPreferencesBeforeTheme = localStorage.getItem("atha.reader.application.v1"); return true;' >/dev/null
  click_label 'm-radios label, .mtrl-radios__label' '浅色'
  wait_for_script '
return {theme: document.documentElement.dataset.appTheme,
  saved: JSON.parse(localStorage.getItem("atha.app.appearance.v1") || "null")?.theme,
  unchanged: localStorage.getItem("atha.reader.application.v1") === globalThis.__readerPreferencesBeforeTheme,
  modes: [...document.querySelectorAll(".settings-shell m-radios[aria-label=应用外观模式]")].flatMap(node => [...node.shadowRoot.querySelectorAll("input[type=radio]")]).length,
  overflow: document.documentElement.scrollWidth > innerWidth};' \
    '.theme == "light" and .saved == "light" and .unchanged and .modes == 3 and (.overflow | not)' \
    'application theme did not save independently of book appearance' >/dev/null
  capture_public_ui settings
  click_label '.mtrl-radios__label' '经典'
  wait_for_script 'return !!document.querySelector(".classic-navigation");' '.' 'classic navigation did not render' >/dev/null
  webdriver_value POST "/session/$session_id/refresh" '{}' >/dev/null
  wait_for_script 'return {count: document.querySelectorAll(".classic-navigation .nav-item").length};' '.count == 3' 'classic navigation was not restored' >/dev/null
  nav_tab '设置'
  settings_section appearance
  click_label '.mtrl-radios__label' 'Material 3'
  wait_for_script 'return !!document.querySelector("m-navigation-rail,m-navigation-bar");' '.' 'material navigation did not return' >/dev/null
  click_label 'm-radios label, .mtrl-radios__label' '跟随系统'
  execute_sync '
globalThis.__appearanceBeforeReset = localStorage.getItem("atha.app.appearance.v1");
localStorage.setItem("atha.reader.application.v1", JSON.stringify({
  schema: 1, preferences: {theme: "paper", brightness: 93, fontSize: 24, fontFamily: "serif", density: "compact"}
}));
return true;' >/dev/null
  settings_section typography
  wait_for_script '
const detail = document.querySelector(".settings-detail");
return {ranges: [...detail.querySelectorAll("[role=slider]")].map(el => el.getAttribute("aria-valuenow")),
  brightnessText: detail.querySelector("#app-typography-brightness")?.getAttribute("aria-valuetext"),
  choices: [...detail.querySelectorAll("m-radios")].flatMap(node => [...node.shadowRoot.querySelectorAll("input[type=radio]:checked")].map(el => el.value))};' \
    '.ranges == ["24","93"] and .brightnessText == "93%" and .choices == ["serif","compact"]' \
    'reading defaults did not load into settings' >/dev/null
  [[ $(execute_sync 'const input = document.querySelector("#app-typography-fontSize"); input.focus(); return document.activeElement === input;') == true ]] ||
    die 'could not focus the application font-size slider'
  webdriver_key $'\uE014' || die 'could not increase the application font size'
  click_label 'm-radios label, .mtrl-radios__label' '现代无衬线'
  click_label 'm-radios label, .mtrl-radios__label' '舒展'
  [[ $(execute_sync 'const input = document.querySelector("#app-typography-brightness"); input.focus(); return document.activeElement === input;') == true ]] ||
    die 'could not focus the application brightness slider'
  webdriver_key $'\uE012' || die 'could not decrease the application brightness'
  wait_for_script '
const { theme, fontSize, fontFamily, density, brightness } =
  JSON.parse(localStorage.getItem("atha.reader.application.v1") || "null")?.preferences ?? {};
return { theme, fontSize, fontFamily, density, brightness };' \
    '.theme == "paper" and .fontSize == 25 and .fontFamily == "sans" and .density == "comfortable" and .brightness == 92' \
    'application settings did not save the four reading defaults independently of book theme' >/dev/null
  capture_public_ui settings-typography
  execute_sync '
const reset = document.querySelector(".settings-detail .typography-reset");
reset?.scrollIntoView({block:"center"});
return Boolean(reset);' >/dev/null
  webdriver_click_element '.settings-detail .typography-reset' || die 'could not click typography reset'
  click_label '.confirm-dialog button' '确认恢复'
  wait_for_script '
const preferences = JSON.parse(localStorage.getItem("atha.reader.application.v1") || "null")?.preferences;
return {defaults: JSON.stringify(preferences) === JSON.stringify({
  theme: "system", brightness: 100, fontSize: 19, fontFamily: "book", density: "standard"}),
  unchanged: localStorage.getItem("atha.app.appearance.v1") === globalThis.__appearanceBeforeReset};' \
    '.defaults and .unchanged' 'reading defaults did not reset independently' >/dev/null

  settings_section dictionary
  wait_for_script '
const scope = document.querySelector(".settings-detail");
return {scales: scope?.querySelector("m-radios[aria-label=词典字号缩放]")?.shadowRoot.querySelectorAll("input[type=radio]").length,
  import: Boolean([...scope?.querySelectorAll("button") ?? []].find(el => el.textContent.trim() === "导入本地词典")),
  empty: Boolean(scope?.querySelector(".dict-empty")),
  overflow: document.documentElement.scrollWidth > innerWidth};' \
    '.scales == 6 and .import and .empty and (.overflow | not)' 'dictionary controls did not match the isolated empty library' >/dev/null
  settings_section storage
  wait_for_script '
const scope = document.querySelector(".settings-detail");
return {usage: [...scope?.querySelectorAll(".legend-name") ?? []].map(el => el.textContent),
  total: scope?.querySelector(".storage-total")?.textContent,
  actions: [...scope?.querySelectorAll(".backup-actions button") ?? []].map(el => el.textContent.trim()),
  overflow: document.documentElement.scrollWidth > innerWidth};' \
    '.usage == ["藏书文件","离线词典","排版缓存","笔记与偏好"] and (.total | length > 0) and
      .actions == ["导出 .atha-data 完整备份","从备份文件恢复"] and (.overflow | not)' \
    'storage and backup entries did not match the current settings' >/dev/null
  execute_sync '
localStorage.setItem("atha.reader.progress.1111111111111111.v1", "{}");
return true;' >/dev/null
  click_label '.backup-actions button' '导出 .atha-data 完整备份'
  wait_for_script '
const scope = document.querySelector(".settings-detail");
return {error: scope.querySelector("[role=alert]")?.textContent,
  ready: scope.querySelectorAll(".backup-actions button:enabled").length,
  overflow: document.documentElement.scrollWidth > innerWidth};' \
    '(.error // "" | contains("备份失败") and contains("阅读记录")) and .ready == 2 and (.overflow | not)' \
    'invalid reading data did not produce an actionable backup failure' >/dev/null
  capture_public_ui settings-backup-failure
  execute_sync 'localStorage.removeItem("atha.reader.progress.1111111111111111.v1"); return true;' >/dev/null
  nav_tab '记忆'
  nav_tab '设置'
  settings_section storage
  wait_for_script 'return {error: document.querySelector(".settings-detail [role=alert]")?.textContent ?? ""};' \
    '.error | contains("阅读记录")' 'backup failure was lost after switching tabs' >/dev/null
  nav_tab '书架'
  select_shelf_book '.shelf-catalog [data-shelf-open][title="Atha FB2 Gate"]'
  capture_public_ui shelf-selection
  webdriver_click_element 'button[aria-label="退出选择"]' || die 'could not exit shelf selection'
  long_press_shelf_book '.shelf-catalog [data-shelf-open][title="Atha FB2 Gate"]'
  webdriver_click_element 'button[aria-label="退出选择"]' || die 'could not exit long-press selection'
}

wait_memory_picker() {
  wait_for_script 'return {settled: !!document.querySelector(".memory-book-picker[open] .picker-row") &&
    document.getAnimations().every(a => a.playState !== "running" || a.effect.getTiming().iterations === Infinity)};' '.settled' 'picker did not open' >/dev/null
}

verify_memory_book_picker() {
  local picker='.memory-picker-trigger' panel='.memory-book-picker'
  local books_state='
const panel = document.querySelector(".memory-book-picker");
return {
  ids: [...panel?.querySelectorAll("input[type=radio]") ?? []].map(el => el.value),
  titles: [...panel?.querySelectorAll(".picker-book strong") ?? []].map(el => el.textContent),
  sort: panel?.querySelector("[aria-label=挑书排序]")?.value,
  fits: Boolean(panel && panel.getBoundingClientRect().right <= innerWidth),
};'
  local both='.titles == ["全部书籍","Atha FB2 Gate","Zebra Shelf Sample"]'
  webdriver_click_element "$picker" || die 'could not open the memory book picker'
  wait_for_script "$books_state" "$both and .sort == \"最近阅读\" and .fits" \
    'book picker did not default to recent reading with the unread sample last' >/dev/null
  click_label "$panel [role=combobox]" "挑书排序"
  click_label '[role=option]' '书名'
  wait_for_script "$books_state" "$both and .sort == \"书名\"" 'book picker did not apply title order' >/dev/null
  wait_memory_picker
  execute_sync 'const button = document.querySelector(".memory-book-picker .direction"); button.focus(); return true;' >/dev/null
  webdriver_key $'\uE007' || die 'could not reverse the title sort with Enter'
  wait_for_script "$books_state" '.titles == ["全部书籍","Zebra Shelf Sample","Atha FB2 Gate"]' \
    'reversing title order did not reorder the books' >/dev/null
  set_text_input "$panel input[type=search]" 'Ada Lin'
  wait_for_script "$books_state" \
    ".ids == [\"\",\"$public_id\"] and .titles == [\"全部书籍\",\"Atha FB2 Gate\"]" \
    'author search did not resolve to the registered Edition' >/dev/null
  wait_memory_picker
  webdriver_click_element "$panel .mtrl-radios__item:has(> input[value=\"$public_id\"]) > label.picker-row" ||
    die 'could not draft a book scope'
  click_label "$panel button" '取消'
  wait_for_script '
return {focus: document.activeElement?.matches(".memory-picker-trigger"),
  query: document.querySelector(".memory-shell input[type=search]")?.value,
  hits: document.querySelectorAll(".hit-row").length};' \
    '.focus and .query == "公共记忆" and .hits == 2' 'picker cancel lost the search or trigger focus' >/dev/null
  webdriver_click_element "$picker" || die 'could not reopen the memory book picker'
  wait_memory_picker
  webdriver_click_element "$panel .mtrl-radios__item:has(> input[value=\"$public_id\"]) > label.picker-row" ||
    die 'could not choose the registered Edition'
  click_label "$panel button" '确认'
  wait_for_script '
const results = document.querySelector(".memory-hits");
return {query: document.querySelector(".memory-shell input[type=search]")?.value,
  ready: results?.getAttribute("aria-busy") === "false",
  closed: !document.querySelector("dialog[open]:has(.picker-body), .memory-book-picker[open]"),
  focused: document.activeElement?.matches(".memory-picker-trigger"),
  note: results?.querySelector(".hit-row .hit-note")?.textContent.trim(),
  hits: results?.querySelectorAll(".hit-row").length};' \
    '.query == "公共记忆" and .ready and .closed and .focused and .hits == 1 and .note == "公共记忆中的可跳转笔记"' \
    'choosing a book did not exclude its same-title missing Edition' >/dev/null
}

verify_typography_reader_roundtrip() {
  nav_tab '设置'
  settings_section typography
  [[ $(execute_sync 'const input = document.querySelector("#app-typography-brightness"); input.focus(); return document.activeElement === input;') == true ]] ||
    die 'could not focus the brightness control before opening the book'
  webdriver_key $'\uE014' || die 'could not raise the shared brightness'
  wait_for_script 'return {value: Number(document.querySelector("#app-typography-brightness")?.getAttribute("aria-valuenow"))};' \
    '.value == 101' 'application did not set brightness to 101%' >/dev/null
  nav_tab '书架'
  webdriver_click_element '.shelf-catalog [data-shelf-open][title="Atha FB2 Gate"]' || die 'could not open the typography fixture'
  reader_ready
  wait_for_script '
const reader = document.querySelector(".reader-frame .reader");
return {filter: reader ? getComputedStyle(reader).filter : null};' \
    '.filter == "brightness(1.01)"' 'opened book did not render the shared brightness' >/dev/null
  reader_chrome keyboard
  webdriver_click_element 'button[aria-label="排版与主题设置"]' || die 'could not open book typography'
  click_label '.reader-settings-dialog [role=tab]' '默认'
  capture_public_ui reader-typography
  click_label '.reader-settings-dialog button' '舒展'
  wait_for_script '
return JSON.parse(localStorage.getItem("atha.reader.application.v1") || "null")?.preferences;' \
    '.density == "comfortable" and .brightness == 101' 'book did not update shared line spacing' >/dev/null
  webdriver_click_element 'dialog[aria-label="阅读排版设置"] :is(button[aria-label="关闭"],button[aria-label="关闭面板"])' || die 'could not close book typography'
  reader_back
  nav_tab '设置'
  settings_section typography
  wait_for_script '
return {brightness: document.querySelector("#app-typography-brightness")?.getAttribute("aria-valuenow"),
  density: [...document.querySelectorAll(".settings-detail m-radios")].some(host => host.shadowRoot.querySelector("input:checked")?.value === "comfortable")};' \
    '.brightness == "101" and .density' 'application settings did not read back the book defaults' >/dev/null
}

open_memory_entry_by_note() {
  local entry
  entry=$(execute_sync '
const button = [...document.querySelectorAll(".hit-row")].find(row =>
  row.querySelector(".hit-note")?.textContent.includes(arguments[0]))?.querySelector(".hit-open");
button?.scrollIntoView({block:"center", inline:"nearest"});
return button || null;' "$(jq -cn --arg note "$1" '[$note]')" |
    jq -er '.["element-6066-11e4-a52e-4f735466cecf"]') || die 'matching memory entry not found'
  webdriver_click_element_ref "$entry" || die 'could not open matching memory entry'
}

open_memory_snapshot() {
  webdriver_click_element 'dialog[open]:has(.entry-head) button[aria-label="更多操作"]' || die 'could not open reading memory actions'
  click_label '[role=menuitem]' '历史快照'
}

wait_memory_filter_count() {
  local label=$1 count=$2
  wait_for_script '
const results = document.querySelector(".memory-hits");
return {scope:document.querySelector("[aria-label=记忆筛选] [aria-pressed=true]")?.textContent.trim(),
  ready:results?.getAttribute("aria-busy") === "false" && !results.querySelector(".empty-memory button"),
  count:results?.querySelectorAll(".hit-row").length};' \
    ".scope == $(jq -cn --arg label "$label" '$label') and .ready and .count == $count" \
    "native memory filter $label did not return $count rows" >/dev/null
}

verify_memory_source_filter() {
  local search='.memory-shell input[type=search]' filters='[aria-label="记忆筛选"] button'
  click_label "$filters" '原文'
  wait_memory_filter_count '原文' 2
  set_text_input "$search" '正文'
  wait_memory_filter_count '原文' 1
  set_text_input "$search" '正文重点'
  wait_memory_filter_count '原文' 0
  set_text_input "$search" '第二节正文'
  wait_memory_filter_count '原文' 1
  click_label "$filters" '全部'
  wait_memory_filter_count '全部' 3
  set_text_input "$search" '公共记忆'
  wait_memory_filter_count '全部' 2
  click_label "$filters" '对话'
  wait_memory_filter_count '对话' 2
  click_label "$filters" '原文'
  wait_memory_filter_count '原文' 0
  click_label "$filters" '全部'
}

verify_long_chapter() {
  local fixture="$run_root/AthaLongChapter.txt" begin open_ms ready_ms return_ms peak
  local selector='.shelf-catalog [data-shelf-open][title="AthaLongChapter"]'
  wait_for_script 'return !!document.querySelector(".shelf-catalog [data-shelf-open]")' '. == true' 'shelf not ready' >/dev/null
  ready_ms=$(( $(date +%s%3N) - session_started ))
  awk 'BEGIN {for(i=1;i<=12000;i++)print "石阶沿着溪流向南延伸，青铜钟下的一只白鹭掠过河湾。"}' >"$fixture"
  printf '%s\n' "$fixture" 'AthaLongChapter' '青铜钟下的一只白鹭' >>"$privacy_file"
  fire_tauri_drag_event 'tauri://drag-drop' "$fixture" >/dev/null || die 'long chapter import failed'
  wait_for_script 'return !!document.querySelector(".shelf-catalog [title=AthaLongChapter]")' '. == true' 'long chapter missing' >/dev/null
  begin=$(date +%s%3N)
  webdriver_click_element "$selector" || die 'long chapter did not open'
  reader_ready
  open_ms=$(( $(date +%s%3N) - begin ))
  wait_for_script 'return document.querySelector(".running-foot")?.textContent' 'test("1/[0-9]{3,} 页")' 'long chapter did not paginate' >/dev/null
  webdriver_key $'\uE00F' || die 'PageDown failed'
  wait_for_script 'return document.querySelector(".running-foot")?.textContent' 'contains("本节 2/")' 'long chapter did not turn' >/dev/null
  reader_chrome keyboard
  begin=$(date +%s%3N)
  webdriver_click_element '#reader-back' || die 'long chapter back failed'
  wait_for_script 'return !!document.querySelector(".shelf-catalog [title=AthaLongChapter]")' '. == true' 'shelf did not return' >/dev/null
  return_ms=$(( $(date +%s%3N) - begin ))
  peak=$(systemctl --user show "$unit.service" -p MemoryPeak --value)
  details=$(jq -cn --argjson shelf "$ready_ms" --argjson open "$open_ms" --argjson back "$return_ms" --arg peak "$peak" \
    '{sessionToShelfMs:$shelf,openToReadableMs:$open,backToShelfMs:$back,driverGroupPeakBytes:($peak|tonumber? // null)}')
}

verify_large_reading_memory() {
  local highlight point
  nav_tab '记忆'
  set_text_input '.memory-shell input[type=search]' '正文重点'
  wait_memory_filter_count '全部' 200
  click_label '.memory-hits button' '加载更多记忆'
  wait_memory_filter_count '全部' 400
  set_text_input '.memory-shell input[type=search]' '公共记忆中的可跳转笔记'
  wait_memory_filter_count '全部' 1
  open_memory_entry_by_note '公共记忆中的可跳转笔记'
  webdriver_click_element 'dialog[open]:has(.entry-head) .source-link' || die 'could not jump to the older source'
  reader_ready
  current_book_kind=public
  wait_for_script '
return {quote: document.querySelector(".pane-c .quote-jump > span")?.textContent,
  chapter: document.querySelector(".running-chapter")?.textContent.trim()};' \
    '.quote == "第二节正文"' 'older memory did not open its source conversation' >/dev/null
  click_label '[aria-label="对话范围"] [role=tab]' '本章'
  click_label '.sort-pill' '排序：时间'
  wait_for_script '
return {quotes:[...document.querySelectorAll(".pane-c .quote-jump > span")].map(el => el.textContent)};' \
    '.quotes == ["第二节正文", "节正文", "正文"]' 'chapter offsets were not ordered numerically' >/dev/null
  capture_public_ui memory-chapter-position
  wait_for_script 'return {count:document.querySelectorAll(".note-index-row").length}' '.count == 100' 'first root page missing' >/dev/null
  click_label '.pane-b-list button' '加载更多笔记'
  wait_for_script 'return {count:document.querySelectorAll(".note-index-row").length}' '.count == 200' 'second root page missing' >/dev/null
  set_text_input '.pane-b input[type=search]' '正文重点'
  wait_for_script 'return {count:document.querySelectorAll("[data-result-key]").length}' '.count == 200' 'first search page missing' >/dev/null
  click_label '.pane-b-list button' '加载更多搜索结果'
  wait_for_script 'return {count:document.querySelectorAll("[data-result-key]").length}' '.count == 400' 'second search page missing' >/dev/null
  webdriver_click_element '.pane-c button[aria-label="关闭笔记工作区"]' || die 'could not close seeded thread'
  highlight=$(wait_for_script "$reader_highlight_script" "$visible_source_highlight" \
    'older source was not highlighted on its rendered page' '[["atha-annotations"],"第二节正文"]')
  capture_public_ui memory-older-highlight
  point=$(jq -c '.rects[0] | {x:(.right - .width / 10), y:(.top + .height / 2)}' <<<"$highlight")
  perform_pointer_action "$point" tap || die 'could not tap overlapping marks'
  webdriver_click_element '.selection-capsule button[aria-label="对话"]' || die 'could not open overlapping note'
  local opened
  opened=$(wait_for_script '
return {scope: document.querySelector(".pane-c [role=tab][aria-selected=true]")?.textContent.trim(),
  quotes: [...document.querySelectorAll(".pane-c .quote-jump > span")].map(el => el.textContent)};' \
    '.scope and (.quotes | length > 0)' 'overlapping conversation did not open')
  jq -e '.scope == "当前" and .quotes == ["节正文"]' <<<"$opened" >/dev/null ||
    die "tap did not open the most recently updated older highlight: $opened"
  webdriver_click_element '.pane-c button[aria-label="关闭笔记工作区"]' || die 'could not close overlapping note'
  highlight=$(wait_for_script "$reader_highlight_script" "$visible_source_highlight" \
    'older note did not remain visible' '[["atha-annotations"],"第二节正文"]')
  point=$(jq -c '.rects[0] | {x:(.left + .width / 10), y:(.top + .height / 2)}' <<<"$highlight")
  perform_pointer_action "$point" tap || die 'could not tap the older note'
  webdriver_click_element '.selection-capsule button[aria-label="删除"]' || die 'older note did not offer deletion'
  click_label '.confirm-dialog button' '确认删除'
  wait_for_script "$reader_highlight_script" '.matches == 0' \
    'deleted note was still highlighted' '[["atha-annotations"],"第二节正文"]' >/dev/null
  wait_for_script "$reader_highlight_script" "$visible_source_highlight" \
    'deleting the older note removed the overlapping highlight' '[["atha-highlights"],"节正文"]' >/dev/null
  webdriver_key n || die 'could not reopen notes'
  webdriver_click_element '.pane-b button[aria-label="笔记回收站"]' || die 'could not open trash'
  wait_for_script 'return {ready:[...document.querySelectorAll("dialog[open] button:enabled")].some(b=>b.textContent.trim()==="恢复对话")}' '.ready' 'restore not enabled' >/dev/null
  capture_public_ui memory-trash
  click_label 'dialog[open] button:enabled' '恢复对话'
  wait_for_script 'return {text:document.querySelector("dialog[open]")?.textContent ?? ""}' '.text | contains("已恢复对话和标注")' 'restore feedback missing' >/dev/null
  wait_for_script "$reader_highlight_script" '.matches > 0' 'restored source not highlighted' '[["atha-annotations"],"第二节正文"]' >/dev/null
  set_window_size 360 760
  webdriver_key n || die 'could not open compact notes'
  click_label '.pane-b-list button' '加载更多笔记'
  wait_for_script 'return {count:document.querySelectorAll(".note-index-row").length}' '.count == 200' 'compact list did not append' >/dev/null
  webdriver_click_element '.note-index-row:nth-child(150)' || die 'could not open note 150'
  wait_for_script 'return {ready:!!document.querySelector(".pane-c .quote-jump") && !document.querySelector(".pane-b")}' '.ready' 'compact thread did not open' >/dev/null
  webdriver_click_element '.pane-c button[aria-label="返回笔记列表"]' || die 'compact back failed'
  wait_for_script 'const list = document.querySelector(".pane-b-list");
return {count: list?.querySelectorAll(".note-index-row").length, top: list?.scrollTop};' '.count == 200 and .top > 0' 'second page or scroll position lost' >/dev/null
}

verify_memory_review() {
  local button='.memory-hits [aria-label="阅读回顾"]'
  webdriver_click_element "$button" || die 'could not open reviews'
  click_label '[role=menuitem]' '最近再讨论'
  wait_memory_filter_count '全部' 1
  capture_public_ui memory-revisited
  open_memory_entry_by_note '这条回复用于验证消息之间的回应关系'
  webdriver_click_element 'dialog[open]:has(.entry-head) button[aria-label="更多操作"]' || die 'could not open timeline actions'
  click_label '[role=menuitem]' '本书时间线'
  wait_memory_filter_count '全部' 3
  wait_for_script 'return {title:document.querySelector(".memory-hits h2")?.textContent,
    scope:document.querySelector(".memory-picker-trigger")?.getAttribute("aria-label")};' \
    '.title == "按时间回顾" and .scope == "挑书：Atha FB2 Gate"' 'review timeline lost its book scope' >/dev/null
  open_memory_entry_by_note '公共记忆中的可跳转笔记'
  webdriver_click_element 'dialog[open]:has(.entry-head) button[aria-label="更多操作"]' || die 'could not open related actions'
  click_label '[role=menuitem]' '在其他书中找引文'
  wait_memory_filter_count '原文' 0
  set_text_input '.memory-shell input[type=search]' '缺失原书'
  wait_memory_filter_count '原文' 1
  webdriver_click_element "$button" || die 'could not reopen reviews'
  click_label '[role=menuitem]' '未回复的问题'
  wait_memory_filter_count '全部' 0
  webdriver_click_element "$button" || die 'could not open anniversary review'
  click_label '[role=menuitem]' '去年今日'
  wait_memory_filter_count '全部' 0
  webdriver_click_element "$button" || die 'could not reset reviews'
  click_label '[role=menuitem]' '全部记忆'
  wait_memory_filter_count '全部' 4
}

verify_reading_memory() {
  # A restarted automation session may use fresh site storage. Seed the
  # public recent-reading record after setting the requested viewport.
  local statistics recent_state recent_predicate
  statistics=$(jq -cn --arg id "$public_id" '{
    schema: 1, days: [{date:"2026-08-13",durationMs:90000}],
    books: [{contentVersion:$id,durationMs:90000,lastReadDate:"2026-08-13"}]
  } | [tojson]')
  execute_sync 'localStorage.setItem("atha.reader.statistics.v1", arguments[0]); return true;' "$statistics" >/dev/null
  recent_state='
const results = document.querySelector(".memory-hits");
return {heading: results?.querySelector("h2")?.textContent,
  ready: results?.getAttribute("aria-busy") === "false",
  failed: Boolean(results?.querySelector(".empty-memory button")),
  hits: results?.querySelectorAll(".hit-row").length,
  picker: Boolean(document.querySelector(".memory-picker-trigger")),
  overflow: document.documentElement.scrollWidth > innerWidth};'
  recent_predicate='.heading == "最近记忆片段" and .ready and (.failed | not) and .hits == 4 and .picker and (.overflow | not)'
  nav_tab '记忆'
  wait_for_script "$recent_state" "$recent_predicate" \
    'opening native reading memory did not show the four recent fragments' >/dev/null
  set_text_input '.memory-shell input[type=search]' '公共记忆'
  wait_for_script '
const rows = [...document.querySelectorAll(".hit-row")];
return {count: rows.length, entries: rows.filter(row => row.querySelector("button[aria-haspopup=dialog]") &&
  row.querySelectorAll("button").length === 1).length,
  sameTitle: rows.every(row => row.querySelector(".hit-book")?.textContent === "Atha FB2 Gate"),
  overflow: document.documentElement.scrollWidth > innerWidth};' \
    '.count == 2 and .entries == 2 and .sameTitle and (.overflow | not)' \
    'seeded memory did not offer just the entry action for each match' >/dev/null
  webdriver_click_element '.memory-shell button[aria-label="清空搜索"]' || die 'could not clear the native memory search'
  wait_for_script "$recent_state" "$recent_predicate" \
    'clearing a native search did not restore recent memory' >/dev/null
  say 'native reading memory showed four recent fragments on entry and after clearing search'
  verify_memory_review
  verify_memory_source_filter
  set_text_input '.memory-shell input[type=search]' '公共记忆'
  wait_for_script 'return {hits: document.querySelectorAll(".hit-row").length};' \
    '.hits == 2' 'restored memory query did not produce the two seeded hits' >/dev/null
  open_memory_entry_by_note '公共记忆中的缺书笔记'
  wait_for_script '
const dialog = document.querySelector("dialog[open]:has(.entry-head)");
return {quote: dialog?.querySelector(".hit-quote")?.textContent.trim(),
  status: dialog?.querySelector(".source-status")?.textContent.trim(),
  jump: Boolean(dialog?.querySelector(".source-link"))};' \
    '.quote == "缺失原书引用" and .status == "原书不在书架" and (.jump | not)' \
    'missing Edition advertised a jump or lost its original quote' >/dev/null
  open_memory_snapshot
  wait_for_script '
return {quote: document.querySelector("dialog[open]:has(.snapshot-shadow-host) .snapshot-shadow-host > div")?.shadowRoot?.querySelector(".book")?.textContent.trim()};' \
    '.quote == "缺失原书引用"' 'source snapshot for the missing Edition did not render its own quote' >/dev/null
  webdriver_click_element 'dialog[open]:has(.snapshot-shadow-host) button[aria-label="返回条目详情"]' || die 'could not return to the missing Edition detail'
  wait_for_script 'return {focused: document.activeElement?.getAttribute("aria-label")};' \
    '.focused == "更多操作"' 'snapshot return did not restore its menu trigger' >/dev/null
  webdriver_click_element 'dialog[open]:has(.entry-head) button[aria-label="关闭条目详情"]' || die 'could not dismiss the missing Edition detail'
  wait_for_script 'return {note: document.activeElement?.querySelector(".hit-note")?.textContent};' \
    '.note == "公共记忆中的缺书笔记"' 'list return did not restore its entry trigger' >/dev/null
  verify_memory_book_picker
  open_memory_entry_by_note '公共记忆中的可跳转笔记'
  open_memory_snapshot
  wait_for_script '
return {versions: [...document.querySelectorAll(".capture-badge")].map(el => el.textContent.trim()).sort(),
  rendered: [...document.querySelectorAll("dialog[open]:has(.snapshot-shadow-host) .snapshot-shadow-host > div")].map(el =>
    el.shadowRoot?.querySelector(".book")?.textContent.trim()).sort(),
  overflow: document.documentElement.scrollWidth > innerWidth};' \
    '.versions == ["历史捕获版本","当前版本快照"] and .rendered == ["正文重点","第二节正文"] and (.overflow | not)' \
    'both current and historical snapshots did not render' >/dev/null
  webdriver_click_element 'dialog[open]:has(.snapshot-shadow-host) button[aria-label="返回条目详情"]' || die 'could not return to detail from snapshots'
  webdriver_click_element 'dialog[open]:has(.entry-head) .source-link' || die 'could not jump back to the seeded original'
  reader_ready
  current_book_kind=public
  wait_for_script '
return {edition: new URL(location.href).searchParams.get("version")?.length,
  thread: Boolean(document.querySelector(".pane-c .source-quote")), chapter: document.querySelector(".running-chapter")?.textContent.trim()};' \
    '.edition == 64 and .thread' 'memory hit did not reopen the book and its source thread' >/dev/null
  local nested
  nested=$(wait_for_script 'return {id:document.querySelector(".message-node:last-child")?.dataset.threadMessage};' '.id' 'nested message not loaded' | jq -er .id)
  webdriver_click_element '.message-node:first-of-type .msg-more-btn' || die 'could not inspect root backlinks'
  click_label '[role=menuitem]' '引用与被引用'
  click_label 'dialog[open] button' '这条最近回应应出现在笔记索引中'
  wait_for_script 'return {focused:document.activeElement?.querySelector(".message-body")?.textContent ?? document.activeElement?.textContent};' '.focused | contains("这条最近回应应出现在笔记索引中")' 'backlink target was not focused' >/dev/null
  webdriver_click_element '.pane-c button[aria-label="关闭笔记工作区"]' || die 'could not close seeded thread'
  reader_back
  wait_for_script '
return {query: document.querySelector(".memory-shell input[type=search]")?.value,
  scope: document.querySelector(".memory-picker-trigger")?.getAttribute("aria-label"),
  hits: document.querySelectorAll(".hit-row").length};' \
    '.query == "公共记忆" and .scope == "挑书：Atha FB2 Gate" and .hits == 1' \
    'reader return did not preserve memory search and Edition scope' >/dev/null
  webdriver_click_element '.memory-picker-trigger' || die 'could not reopen the picker after source return'
  wait_memory_picker
  webdriver_click_element '.memory-book-picker .mtrl-radios__item:has(> input[value=""]) > label.picker-row' ||
    die 'could not choose all books after source return'
  click_label '.memory-book-picker button' '确认'
  wait_for_script '
return {query: document.querySelector(".memory-shell input[type=search]")?.value,
  closed: !document.querySelector("dialog[open]:has(.picker-body), .memory-book-picker[open]"),
  focused: document.activeElement?.matches(".memory-picker-trigger"),
  hits: document.querySelectorAll(".hit-row").length};' \
    '.query == "公共记忆" and .closed and .focused and .hits == 2' \
    'restoring all books did not restore the same-title historical result and picker focus' >/dev/null
  capture_public_ui memory-after-picker
  set_text_input '.memory-shell input[type=search]' "atha://message/$public_id/$nested"
  wait_memory_filter_count '全部' 1
  open_memory_entry_by_note '这条回复用于验证消息之间的回应关系'
  webdriver_click_element 'dialog[open]:has(.entry-head) .source-link' || die 'message link did not offer source return'
  reader_ready
  current_book_kind=public
  wait_for_script 'return {id:document.activeElement?.dataset.threadMessage};' ".id == $(jq -cn --arg target "$nested" '$target')" 'message link did not focus its reply' >/dev/null
  webdriver_click_element '.pane-c button[aria-label="关闭笔记工作区"]' || die 'could not leave linked reply'
  reader_back
  wait_for_script 'return {ready:!!document.querySelector(".memory-shell input[type=search]")};' '.ready' 'memory did not resume' >/dev/null
  set_text_input '.memory-shell input[type=search]' ''
  wait_memory_filter_count '全部' 4
  nav_tab '书架'
  wait_for_script 'return {shelf: !!document.querySelector(".shelf-catalog")?.getClientRects().length};' '.shelf' 'shelf was not visible' >/dev/null
}

reader_position_script='
const key = "atha.reader.progress." + new URL(location.href).searchParams.get("state") + ".v1";
const saved = JSON.parse(localStorage.getItem(key) || "null");
const position = document.querySelector(".running-foot, .stats-strip")?.textContent.match(/本节 (\d+)\/(\d+) 页/);
return {book: saved?.contentVersion, locator: JSON.parse(saved?.locator || "null"),
  page: position ? Number(position[1]) : null, pages: position ? Number(position[2]) : null};'
valid_reader_position='
  (.book | type == "string" and test("^[a-f0-9]{64}$")) and
  .locator.schema == 1 and .locator.contentVersion == .book and
  (.locator.start.section | type == "string" and length > 0) and
  (.locator.start.offset | type == "number" and . >= 0 and floor == .) and
  (.page | type == "number" and . >= 1) and .pages >= .page'

same_reader_position() {
  jq -e --argjson before "$1" \
    "($valid_reader_position) and . == \$before" <<<"$2" >/dev/null
}

focus_geometry_script='
const a = document.querySelector(".region-a")?.getBoundingClientRect();
const reader = document.querySelector(".reader");
const r = reader?.getBoundingClientRect();
const p = document.querySelector(".page")?.getBoundingClientRect();
const style = reader && getComputedStyle(reader);
// Reader layout uses device pixels internally; the rendered rectangle is in CSS pixels.
const scale = r && r.width / reader.offsetWidth;
return {width:innerWidth, height:innerHeight, availableWidth:screen.availWidth,
  filled: a && r && Math.abs(a.width - innerWidth) <= 2 && Math.abs(r.width - a.width) <= 2,
  centered: r && p && Math.abs((p.left - r.left) - (r.right - p.right)) <= 2,
  page: p?.width, spread: reader?.hasAttribute("data-reader-spread"),
  spine: !!p && parseFloat(getComputedStyle(document.querySelector(".page"), "::after").borderInlineStartWidth) > 0,
  paddingLeft: style && parseFloat(style.paddingLeft) * scale,
  paddingRight: style && parseFloat(style.paddingRight) * scale,
  hidden: !document.querySelector(".reader-controls,.pane-b,.pane-c"),
  overflow: document.documentElement.scrollWidth > innerWidth};'
focus_geometry_predicate='
  .filled and .centered and (.overflow | not) and
  (.paddingLeft >= 31 and .paddingLeft <= 33) and (.paddingRight >= 31 and .paddingRight <= 33) and
  (if .width >= 1160 and .height >= 560 and .width >= .height * 1.3
   then .spread and .spine and ((.page - ([.width - 64, 1172] | min)) | fabs) <= 2
   elif .width >= 800 then (.spread | not) and .page >= 700 and .page <= 761
   else ((.page - (.width - 64)) | fabs) <= 2 end)'

verify_desktop_workspace() {
  local width height geometry before after dimensions='[]'
  local -a widths=(360 600 1000 1280 1600)
  for width in "${widths[@]}"; do
    height=760
    if ((width == 1280)); then height=800; elif ((width == 1600)); then height=900; fi
    set_window_size "$width" "$height"
    geometry=$(wait_for_script "$focus_geometry_script" \
      "$(viewport_width_predicate "$width") and ($focus_geometry_predicate) and .hidden" \
      "focus reading did not fit at ${width}px")
    before=$(wait_for_script "$reader_position_script" "($valid_reader_position) and .book == \"$public_id\"" \
      "no reading position before switching tools at ${width}px")
    reader_chrome
    capture_public_ui reader-main
    webdriver_click_element 'button[aria-label="目录与全书搜索"]' || die 'directory is unavailable'
    wait_for_script '
const dialog = document.querySelector(".directory-dialog");
const r = dialog?.getBoundingClientRect();
return {toc: dialog?.querySelectorAll(".toc-jump").length,
  tabs: [...dialog?.querySelectorAll(".dir-tabs [role=tab]") ?? []].map(el => el.textContent.trim()),
  fits: r && r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1};' \
      '.fits and .toc >= 3 and .tabs[0] == "目录" and .tabs[2] == "全书搜索"' \
      'directory and search entry did not fit' >/dev/null
    capture_public_ui reader-directory
    webdriver_click_element 'dialog[aria-label="目录、书签与全书搜索"] :is(button[aria-label="关闭目录"], button[aria-label="关闭面板"])' || die 'could not dismiss directory'
    wait_for_script '
return {closed: !document.querySelector(".directory-dialog"),
  focused: Boolean(document.activeElement.closest(".reader-shell"))};' \
      '.closed and .focused' 'directory back did not return focus to the reading surface' >/dev/null
    webdriver_key n || die 'notes keyboard shortcut did not reach the reader'
    wait_for_script '
const b = document.querySelector(".pane-b")?.getBoundingClientRect();
const a = document.querySelector(".region-a")?.getBoundingClientRect();
return {notes: document.querySelectorAll(".note-index-row").length, fits: b && b.width > 0 && b.left >= 0 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1,
  ordered: innerWidth < 800 || a?.right <= b?.left + 2};' \
      '.notes >= 1 and .fits and .ordered' 'A+B notes list did not fit' >/dev/null
    capture_public_ui reader-notes
    webdriver_click_element '.note-index-row' || die 'could not open a seeded conversation'
    wait_for_script '
const a = document.querySelector(".region-a");
const b = document.querySelector(".pane-b")?.getBoundingClientRect();
const c = document.querySelector(".pane-c")?.getBoundingClientRect();
const send = document.querySelector(".pane-c .send-btn")?.getBoundingClientRect();
const compact = innerWidth < 800 || innerWidth < innerHeight;
const three = innerWidth >= 1360 && innerWidth >= innerHeight * 1.4;
return {fit: c && c.width > 0 && c.left >= 0 && c.right <= innerWidth + 2 && c.bottom <= innerHeight + 2,
  ordered: compact ? !b : b?.right <= c?.left + 2 &&
    (three ? a?.getBoundingClientRect().right <= b?.left + 2 : a?.classList.contains("hidden-a")),
  quote: Boolean(document.querySelector(".pane-c .source-quote")),
  send: send && send.width > 0 && send.bottom <= innerHeight + 1,
  overflow: document.documentElement.scrollWidth > innerWidth};' \
      '.fit and .ordered and .quote and .send and (.overflow | not)' 'notes thread did not match the viewport workspace' >/dev/null
    capture_public_ui reader-thread
    webdriver_click_element '.pane-c button[aria-label="返回笔记列表"], .pane-c button[aria-label="收起对话线程"]' ||
      die 'thread back control is unavailable'
    wait_for_script '
const list = document.querySelector(".pane-b");
return {settled: list && list.getAnimations().every(animation => animation.playState !== "running"),
  closed: !document.querySelector(".pane-c")};' \
      '.settled and .closed' 'thread back did not restore the notes list' >/dev/null
    webdriver_click_element '.pane-b button[aria-label="导出笔记"]' || die 'notes export menu is unavailable'
    wait_for_script '
return {actions: [...document.querySelectorAll("[role=menu][aria-label=导出笔记] [role=menuitem]")].filter(el => el.getClientRects().length).length};' \
      '.actions >= 1' 'notes export action did not become visible' >/dev/null
    execute_sync 'document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true})); return true;' >/dev/null
    webdriver_click_element '.pane-b button[aria-label="关闭笔记工作区"]' || die 'could not close notes'
    wait_for_script "$focus_geometry_script" \
      "$(viewport_width_predicate "$width") and ($focus_geometry_predicate) and .hidden" \
      'closing notes did not restore focus reading' >/dev/null
    # Wait for the reader's re-layout scheduled on the next animation frame after closing the panes.
    execute_async '
const done = arguments[arguments.length - 1];
requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done(true))));' >/dev/null
    after=$(execute_sync "$reader_position_script")
    same_reader_position "$before" "$after" ||
      die "switching tools changed the reading position at ${width}px (before: $(safe_wait_state "$before"); after: $(safe_wait_state "$after"))"
    dimensions=$(jq -cn --argjson previous "$dimensions" --argjson requestedWidth "$width" --argjson requestedHeight "$height" \
      --argjson actual "$geometry" --argjson position "$after" '$previous + [($actual |
        {requestedWidth:$requestedWidth,requestedHeight:$requestedHeight,width,height,pageWidth:.page,spread,paddingLeft,paddingRight,
         locatorStable:true,section:$position.locator.start.section,offset:$position.locator.start.offset,page:$position.page})]')
  done
  desktop_workspace_evidence=$(jq -cn --argjson geometry "$geometry" --argjson dimensions "$dimensions" \
    '{widths:[360,600,1000,1280,1600],defaultMode:"focus-reading",workspaceMode:"explicit",tools:["directory","search","notes"],
      viewports:$dimensions, desktopPageWidth:$geometry.page, noteLayouts:["portrait","A+B","B+C","A+B+C"], focusVerified:true,
      sectionStable:true, locatorStable:true, narrowRegression:true}')
}

verify_reader_interface_navigation() {
  local blocked
  blocked=$(execute_async '
const done = arguments[arguments.length - 1];
const probe = new Image();
let violations = 0;
const onViolation = event => { if (event.effectiveDirective === "img-src") violations++; };
document.addEventListener("securitypolicyviolation", onViolation);
probe.src = "http://127.0.0.1:9/blocked.png";
document.body.append(probe);
setTimeout(() => {
  probe.remove();
  document.removeEventListener("securitypolicyviolation", onViolation);
  done({blocked: violations > 0, loaded: probe.naturalWidth > 0});
}, 150);')
  jq -e '.blocked and (.loaded | not)' <<<"$blocked" >/dev/null ||
    die 'candidate reader did not enforce its external image CSP'
  reader_chrome
  webdriver_click_element 'button[aria-label="目录与全书搜索"]' || die 'could not open reader tools'
  click_label '.dir-tabs button' '全书搜索'
  set_text_input '.directory-dialog input[type=search]' '第二节正文'
  webdriver_click_element '.directory-dialog button[type=submit]' || die 'could not submit book search'
  wait_for_script '
return {results: [...document.querySelectorAll(".directory-dialog .dir-list button")].filter(el =>
  el.textContent.includes("第二节正文")).length};' \
    '.results == 1' 'reader search did not find fixture body text' >/dev/null
  webdriver_click_element 'dialog[aria-label="目录、书签与全书搜索"] :is(button[aria-label="关闭目录"], button[aria-label="关闭面板"])' || die 'could not dismiss book search'
  wait_for_script 'return {closed: !document.querySelector(".directory-dialog")};' \
    '.closed' 'reader search did not return to the reading screen' >/dev/null
  jq -cn '{directorySearch:true, dismissSearch:true, externalImageCsp:true}'
}

verify_reader_redesign() {
  local width height saved before after pressed chapter_one
  chapter_one=$(jq -er '.sections[1].id' "$public_manifest")
  for width in 360 1000 1600; do
    height=760
    ((width != 1600)) || height=900
    set_window_size "$width" "$height"
    reader_chrome
    wait_for_script '
const rect = selector => document.querySelector(selector)?.getBoundingClientRect();
const tops = rect(".reader-top-bar"), bottom = rect(".reader-bottom-bar"), page = rect(".page");
const targets = [...document.querySelectorAll(".reader-top-bar button,.reader-bottom-bar button")].filter(el => el.getClientRects().length);
return {title: document.querySelector(".island-book")?.textContent,
  fits: tops && bottom && page && tops.left >= 0 && tops.right <= innerWidth && bottom.right <= innerWidth &&
    tops.bottom <= page.top + 2 && bottom.top >= page.bottom - 2 && bottom.bottom <= innerHeight,
  targets: targets.length >= 5 && targets.every(el => {const r=el.getBoundingClientRect();return r.width >= 44 && r.height >= 44;})};' \
      '.title == "Atha FB2 Gate" and .fits and .targets' 'current top and bottom chrome did not fit' >/dev/null
    capture_public_ui reader-main
    pressed=$(execute_sync 'return document.querySelector(".island-right [aria-pressed]")?.getAttribute("aria-pressed");')
    webdriver_click_element '.island-right [aria-pressed]' || die 'could not toggle bookmark'
    wait_for_script 'return {pressed: document.querySelector(".island-right [aria-pressed]")?.getAttribute("aria-pressed")};' \
      ".pressed != $pressed" 'bookmark did not toggle' >/dev/null
    webdriver_click_element '.island-right [aria-pressed]' || die 'could not restore bookmark'
    wait_for_script 'return {pressed: document.querySelector(".island-right [aria-pressed]")?.getAttribute("aria-pressed")};' \
      ".pressed == $pressed" 'bookmark did not restore' >/dev/null

    if ((width == 360)); then
      # The first TOC item is the first chapter, not the FB2 preface.
      webdriver_click_element 'button[aria-label="目录与全书搜索"]' || die 'could not open the TOC'
      click_label '.toc-jump' '第一章'
      before=$(wait_for_script '
const url = new URL(location.href);
const state = JSON.parse(localStorage.getItem("atha.reader.progress." + url.searchParams.get("state") + ".v1") || "null");
return {section: JSON.parse(state?.locator || "null")?.start?.section, locator: state?.locator};' \
        ".section == \"$chapter_one\" and .locator != null" 'TOC did not navigate to Chapter 1')
      reader_chrome
      webdriver_click_element 'button[aria-label="进度"]' || die 'could not open reading progress'
      click_label '.reader-progress-panel button' '返回上一处'
      wait_for_script 'return {section: JSON.parse(JSON.parse(localStorage.getItem("atha.reader.progress." + new URL(location.href).searchParams.get("state") + ".v1")).locator).start.section};' \
        ".section != \"$chapter_one\"" 'jump back did not leave chapter one' >/dev/null
      click_label '.reader-progress-panel button' '前往下一处'
      wait_for_script 'return {locator: JSON.parse(localStorage.getItem("atha.reader.progress." + new URL(location.href).searchParams.get("state") + ".v1")).locator};' \
        ".locator == $(jq -c .locator <<<"$before")" 'jump forward did not restore the exact position' >/dev/null
      webdriver_click_element 'button[aria-label="下一页"]' || die 'could not navigate forward'
      wait_for_script '
const key = "atha.reader.progress." + new URL(location.href).searchParams.get("state") + ".v1";
return {locator: JSON.parse(localStorage.getItem(key) || "null")?.locator};' \
        ".locator != $(jq -c .locator <<<"$before")" 'forward navigation did not change the locator' >/dev/null
      webdriver_click_element 'button[aria-label="上一页"]' || die 'could not navigate back'
      wait_for_script '
const key = "atha.reader.progress." + new URL(location.href).searchParams.get("state") + ".v1";
return {locator: JSON.parse(localStorage.getItem(key) || "null")?.locator};' \
        ".locator == $(jq -c .locator <<<"$before")" 'back navigation did not restore the locator' >/dev/null
      # Exercise the current scrubber via its keyboard interaction.
      execute_sync 'document.querySelector(".scrubber-wrap [role=slider]").focus(); return true;' >/dev/null
      webdriver_key $'\uE010' || die 'could not move the progress scrubber to End'
      wait_for_script '
return {progress: Number(document.querySelector(".scrubber-wrap [role=slider]")?.getAttribute("aria-valuenow"))};' \
        '.progress >= 90' 'reader scrubber did not navigate near the end' >/dev/null
      webdriver_click_element 'button[aria-label="关闭阅读进度"]' || die 'could not close reading progress'
    fi

    reader_chrome
    saved=$(execute_sync 'return localStorage.getItem("atha.reader.application.v1");')
    webdriver_click_element 'button[aria-label="排版与主题设置"]' || die 'could not open reading settings'
    capture_public_ui reader-quick-settings
    if ((width == 1000)); then
      click_label '.reader-settings-dialog [role=tab]' '本书'
      click_label '.reader-settings-dialog [aria-label="阅读方式"] button' '连续滚动'
      wait_for_script '
const r = document.querySelector(".reader");
const bounds = r?.getBoundingClientRect();
const page = document.querySelector(".page")?.getBoundingClientRect();
return {scroll: r?.dataset.readingMode === "scroll",
  centered: bounds && page && Math.abs((page.left - bounds.left) - (bounds.right - page.right)) <= 2,
  width: page?.width,
  changeReady: [...document.querySelectorAll("[aria-label=阅读方式] button")].every(button => !button.disabled)};' \
        '.scroll and .centered and .width >= 700 and .width <= 761 and .changeReady' \
        'scroll mode did not maintain the centered reading measure' >/dev/null
      click_label '.reader-settings-dialog [aria-label="阅读方式"] button' '滑动'
      wait_for_script '
return {paged: document.querySelector(".reader")?.dataset.readingMode === "paged",
  changeReady: [...document.querySelectorAll("[aria-label=阅读方式] button")].every(button => !button.disabled)};' \
        '.paged and .changeReady' 'could not restore paged reading' >/dev/null
      click_label '.reader-settings-dialog [role=tab]' '默认'
    fi
    local size
    size=$(execute_sync 'const slider = [...document.querySelectorAll(".reader-settings-dialog [role=slider]")].find(el => el.getAttribute("aria-label") === "页面字号"); slider?.focus(); return Number(slider?.getAttribute("aria-valuenow"));')
    [[ $size =~ ^[0-9]+$ && $size -lt 40 ]] || die 'could not focus the reader font-size slider'
    webdriver_key $'\uE014' || die 'could not increase the font size'
    wait_for_script '
return {size: JSON.parse(localStorage.getItem("atha.reader.application.v1") || "null")?.preferences?.fontSize};' \
      ".size == $((size + 1))" 'font-size change did not save' >/dev/null
    webdriver_click_element '[aria-label="当前书页色调"] .mtrl-radios__item:has(> input[aria-label="深色"]) > label' || die 'could not select the current dark theme'
    wait_for_script '
return {tone: document.querySelector(".reader-root")?.dataset.readerTheme,
  saved: JSON.parse(localStorage.getItem("atha.reader.application.v1") || "null")?.preferences?.theme};' \
      '.tone == "dark" and .saved == "dark"' 'book theme did not apply and persist' >/dev/null
    webdriver_value POST "/session/$session_id/refresh" '{}' >/dev/null
    reader_ready
    wait_for_script 'return {tone:document.querySelector(".reader-root")?.dataset.readerTheme,
  size: JSON.parse(localStorage.getItem("atha.reader.application.v1") || "null")?.preferences?.fontSize};' \
      ".tone == \"dark\" and .size == $((size + 1))" 'book theme and font size did not survive reload' >/dev/null
    execute_sync '
const value = arguments[0];
if (value === null) localStorage.removeItem("atha.reader.application.v1");
else localStorage.setItem("atha.reader.application.v1", value);
return true;' "$(jq -cn --argjson value "$saved" '[$value]')" >/dev/null
    webdriver_value POST "/session/$session_id/refresh" '{}' >/dev/null
    reader_ready
    after=$(execute_sync 'return localStorage.getItem("atha.reader.application.v1");')
    [[ $after == "$saved" ]] || die 'failed to restore the original reader preferences'
  done
  say 'current reader chrome, navigation, bookmark, and theme persistence passed'
}

verify_reader_themes() {
  set_window_size 360 760
  open_book public
  reader_chrome keyboard
  webdriver_click_element 'button[aria-label="排版与主题设置"]' || die 'could not open reading settings'
  webdriver_click_element '[aria-label="当前书页色调"] .mtrl-radios__item:has(> input[aria-label="浅白"]) > label' || die 'could not set explicit light theme'
  wait_for_script '
return {theme: JSON.parse(localStorage.getItem("atha.reader.application.v1"))?.preferences?.theme};
' '.theme == "light"' 'explicit light theme did not save' >/dev/null
  webdriver_click_element '[aria-label="日间默认"] .mtrl-radios__item:has(> input[aria-label="暖纸"]) > label' || die 'could not set day default'
  webdriver_click_element '[aria-label="夜间默认"] .mtrl-radios__item:has(> input[aria-label="暖暗"]) > label' || die 'could not set night default'
  wait_for_script '
const p = JSON.parse(localStorage.getItem("atha.reader.application.v1"))?.preferences;
return {day: p?.dayTheme, night: p?.nightTheme, current: document.querySelector(".reader-root")?.dataset.readerTheme};
' '.day == "paper" and .night == "warm-dark" and .current == "light"' 'defaults changed the current explicit theme' >/dev/null
  capture_public_ui reader-theme-defaults
  webdriver_click_element 'dialog[aria-label="阅读排版设置"] :is(button[aria-label="关闭"],button[aria-label="关闭面板"])' ||
    die 'could not close reading settings'
  wait_for_script 'return {closed: !document.querySelector(".reader-settings-dialog")};' \
    '.closed' 'reader settings did not close' >/dev/null
  local palette_probe='
const reader = document.querySelector(".reader-root"), frame = reader?.querySelector(".reader-frame");
const p = JSON.parse(localStorage.getItem("atha.reader.application.v1"))?.preferences;
return {palette: reader?.dataset.readerTheme, tone: reader?.dataset.readerTone,
  background: frame && getComputedStyle(frame).backgroundColor, saved: p?.theme,
  day: p?.dayTheme, night: p?.nightTheme};'
  local warm='.palette == "warm-dark" and .tone == "dark" and .saved == "warm-dark" and .background == "rgb(43, 34, 28)"'
  webdriver_click_element 'button[aria-label="切换夜间模式"]' || die 'could not toggle to night'
  wait_for_script "$palette_probe" "$warm" 'night shortcut did not apply the saved warm palette' >/dev/null
  capture_public_ui reader-theme-warm
  webdriver_value POST "/session/$session_id/refresh" '{}' >/dev/null
  reader_ready
  wait_for_script "$palette_probe" "$warm"' and .day == "paper" and .night == "warm-dark"' \
    'warm palette or defaults did not survive reload' >/dev/null
  reader_chrome keyboard
  webdriver_click_element 'button[aria-label="切换日间模式"]' || die 'could not toggle to day'
  wait_for_script "$palette_probe" \
    '.palette == "paper" and .tone == "light" and .saved == "paper" and .background == "rgb(244, 239, 228)"' \
    'day shortcut did not apply the saved paper palette' >/dev/null
}

verify_original_image_preview() {
  local point
  point=$(execute_sync '
const page = document.querySelector(".page").getBoundingClientRect();
return {x: page.left + 112, y: page.top + 54};')
  perform_pointer_action "$point" tap || die 'could not click the EPUB illustration'
  wait_for_script '
const popup = document.querySelector(".atha-lightbox[open]");
return {opened: Boolean(popup?.querySelector(".lightbox-stage img, .lightbox-stage svg")),
  fits: popup?.matches(":modal") && popup.getBoundingClientRect().left >= 0 &&
    popup.getBoundingClientRect().right <= innerWidth + 1};' \
    '.opened and .fits' 'the reader did not open the EPUB illustration' >/dev/null
  point=$(execute_sync '
const r = document.querySelector(".lightbox-stage img,.lightbox-stage svg").getBoundingClientRect();
return {x: r.left + r.width / 2, y: r.top + r.height / 2};')
  perform_pointer_action "$point" tap || die 'could not click inside the preview'
  [[ $(execute_sync 'return Boolean(document.querySelector(".atha-lightbox[open]"));') == true ]] ||
    die 'clicking the illustration dismissed its preview'
  perform_pointer_action '{"x":4,"y":4}' tap || die 'could not click the lightbox backdrop'
  wait_for_script 'return {closed: !document.querySelector(".atha-lightbox[open]")};' \
    '.closed' 'lightbox backdrop did not restore reading' >/dev/null
}

# Observe the actual rendered ranges in the closed book shadow tree through the
# product's CSS highlights. A registered range outside the page is not a hit.
reader_highlight_script='
const [names, text] = arguments;
const host = document.querySelector(".reader-content-host");
const page = host?.closest(".page")?.getBoundingClientRect();
const ranges = names.flatMap(name => [...CSS.highlights.get(name) ?? []]).filter(range =>
  host && range.startContainer.getRootNode().host === host && range.toString().trim() === text);
const rects = ranges.length === 1 ? [...ranges[0].getClientRects()].filter(r => r.width && r.height) : [];
const visible = rects.length > 0 && rects.every(r => {
  const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
  return r.left >= Math.max(0, page.left) - 1 && r.right <= Math.min(innerWidth, page.right) + 1 &&
    r.top >= Math.max(0, page.top) - 1 && r.bottom <= Math.min(innerHeight, page.bottom) + 1 &&
    document.elementFromPoint(x, y) === host;
});
const line = rects.length === 1 && rects[0];
return {matches:ranges.length, visible, rectCount:rects.length,
  width:innerWidth, height:innerHeight,
  page:page?.toJSON(), rects:rects.map(rect => rect.toJSON()),
  hits:rects.map(rect => document.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2)?.className ?? null),
  point: visible && line ? {x:Math.max(page.left + 1, line.left - 1), y:(line.top + line.bottom) / 2,
    endX:Math.min(page.right - 1, line.right + 1), endY:(line.top + line.bottom) / 2} : null};'
visible_source_highlight='.matches == 1 and .visible and .rectCount > 0'

original_source_anchor='青铜钟下的一只白鹭'

select_original_source() {
  local fixture="$run_root/AthaSourceReturn.epub"
  local selector='.shelf-catalog [data-shelf-open][title="Atha Linux Source Return"]'
  local anchor_json search_args edition section start
  anchor_json=$(jq -cn --arg anchor "$original_source_anchor" '$anchor')
  search_args=$(jq -cn --arg anchor "$original_source_anchor" '[["atha-search"],$anchor]')
  python3 "$script_root/tests/reader-linux-epub.py" "$fixture"
  printf '%s\n' "$fixture" "$(basename -- "$fixture")" 'Atha Linux Source Return' "$original_source_anchor" >>"$privacy_file"
  fire_tauri_drag_event 'tauri://drag-drop' "$fixture" >/dev/null || die 'could not import the original EPUB'
  wait_for_script '
return {ready: Boolean(document.querySelector(".shelf-catalog [title=\"Atha Linux Source Return\"]")),
  count: document.querySelectorAll(".shelf-catalog [data-shelf-open]").length};' \
    ".ready and .count == $((expected_books + 1))" 'original EPUB did not import' >/dev/null
  edition=$(execute_sync 'return document.querySelector(".shelf-catalog [title=\"Atha Linux Source Return\"]")?.dataset.shelfOpen;' | jq -er .)
  printf '%s\n' "$edition" >>"$privacy_file"
  set_shelf_query 'Atha Linux Source Return'
  wait_for_script '
return {titles: [...document.querySelectorAll(".shelf-catalog [data-shelf-open]")].map(el => el.title)};' \
    '.titles == ["Atha Linux Source Return"]' 'shelf search did not find the original EPUB' >/dev/null
  webdriver_click_element "$selector" || die 'could not open the EPUB from the catalogue'
  reader_ready
  if [[ $scenario == source-return ]]; then
    capture_public_ui authoring-illustration
    verify_original_image_preview
  fi
  reader_chrome
  webdriver_click_element 'button[aria-label="目录与全书搜索"]' || die 'could not open the EPUB directory'
  click_label '.toc-jump' '原文章节'
  wait_for_script '
return {chapter: document.querySelector(".island-chapter,.running-chapter span")?.textContent.trim(),
  closed: !document.querySelector(".directory-dialog")};' \
    '.chapter == "原文章节" and .closed' 'original EPUB did not navigate to its text chapter' >/dev/null
  start=$(wait_for_script "$reader_position_script" "($valid_reader_position) and .book == \"$edition\" and .page == 1" \
    'could not identify the first page of the original text section')
  section=$(jq -er .locator.start.section <<<"$start")
  reader_chrome
  webdriver_click_element 'button[aria-label="目录与全书搜索"]' || die 'could not reopen EPUB tools'
  click_label '.dir-tabs button' '全书搜索'
  set_text_input '.directory-dialog input[type=search]' "$original_source_anchor"
  webdriver_click_element '.directory-dialog button[type=submit]' || die 'could not search for the EPUB anchor'
  wait_for_script '
const hits = [...document.querySelectorAll(".directory-dialog .search-hit-row")];
return {hits: hits.map(el => el.querySelector("mark")?.textContent)};' \
    ".hits == [$anchor_json]" 'the original EPUB anchor was not a unique book-search match' >/dev/null
  webdriver_click_element '.directory-dialog .search-hit-row' || die 'could not follow the EPUB search result'
  original_source_position=$(wait_for_script "$reader_position_script" \
    "($valid_reader_position) and .book == \"$edition\" and .locator.start.section == \"$section\" and .page > 1" \
    'the unique source anchor did not land beyond the first page of the same chapter')
  [[ $scenario != source-return ]] || capture_public_ui authoring-selection-page
  original_source_point=$(wait_for_script "$reader_highlight_script" "($visible_source_highlight) and .point != null" \
    'the unique source anchor is not visible on the reading surface' "$search_args" | jq -ce .point)
  perform_pointer_action "$original_source_point" drag || die 'trusted mouse drag failed on the original EPUB'
  wait_for_script 'return {actions: Boolean(document.querySelector(".selection-capsule"))};' \
    '.actions' 'trusted mouse drag did not produce selection actions' >/dev/null
}

verify_native_clipboard() {
  local center display
  set_window_size 360 760
  select_original_source
  center=$(jq -c '{x: ((.x + .endX) / 2), y: .y}' <<<"$original_source_point")
  perform_pointer_action "$center" context || die 'trusted context click failed on the selected text'
  webdriver_click_element '.selection-capsule button[aria-label="复制"]' || die 'could not click selection copy'
  wait_for_script '
return {copied: document.querySelector(".reader-toast")?.textContent?.trim() === "已复制",
  selection: Boolean(document.querySelector(".selection-capsule"))};' \
    '.copied and (.selection | not)' 'native copy did not confirm and clear the selection' >/dev/null
  display=$(<"$run_root/clipboard.display")
  [[ $display =~ ^:[0-9]+$ && -s $run_root/clipboard.xauth ]] ||
    die 'isolated X11 clipboard display was not established'
  DISPLAY=$display XAUTHORITY="$run_root/clipboard.xauth" \
    timeout 5 xclip -selection clipboard -o >"$run_root/clipboard.txt" ||
    die 'could not read the isolated X11 clipboard'
  cmp -s "$run_root/clipboard.txt" <(printf '%s' "$original_source_anchor") ||
    die 'native clipboard did not contain the exact selected text'
}

verify_annotation_highlight_style() {
  local match_args action before after reopened
  set_window_size 360 760
  select_original_source
  match_args=$(jq -cn --arg anchor "$original_source_anchor" '[["atha-highlights"],$anchor]')
  action=$(execute_sync '
return [...document.querySelectorAll(".selection-capsule button")].find(el =>
  (el.getAttribute("aria-label") ?? el.textContent.trim()) === "标注") ?? null;' |
    jq -er '.["element-6066-11e4-a52e-4f735466cecf"]') || die 'could not find the annotation action'
  webdriver_click_element_ref "$action" || die 'could not save the original EPUB annotation'
  wait_for_script 'return {cleared: !document.querySelector(".selection-capsule")};' \
    '.cleared' 'selection was not cleared' >/dev/null
  # Search was used to find the text; a reload removes its temporary blue
  # highlight so the screenshots measure the stored annotation alone.
  webdriver_value POST "/session/$session_id/refresh" '{}' >/dev/null
  reader_ready
  before=$(wait_for_script "$reader_highlight_script" "$visible_source_highlight" 'default annotation was not visible' "$match_args")
  capture_public_ui annotation-default

  reader_chrome keyboard
  webdriver_click_element 'button[aria-label="排版与主题设置"]' || die 'could not open reading settings'
  webdriver_click_element '.highlight-controls .mtrl-radios__item:has(> input[aria-label="青绿"]) > label' || die 'could not choose highlight option'
  webdriver_click_element '.highlight-controls .mtrl-radios__item:has(> input[aria-label="清晰"]) > label' || die 'could not choose highlight option'
  wait_for_script 'return {style: document.querySelector(".reader-content-host")?.dataset.annotationHighlight};' \
    '.style == "teal-clear"' 'annotation style did not apply' >/dev/null
  webdriver_click_element 'dialog[aria-label="阅读排版设置"] :is(button[aria-label="关闭"],button[aria-label="关闭面板"])' ||
    die 'could not close reading settings'
  wait_for_script 'return {closed: !document.querySelector(".reader-settings-dialog")};' \
    '.closed' 'reading settings did not close' >/dev/null
  if [[ $(execute_sync 'return Boolean(document.querySelector(".reader-controls"));') == true ]]; then
    webdriver_key h || die 'could not return to the running page footer'
  fi
  wait_for_script "$reader_position_script" "$valid_reader_position" 'running page position was not restored' >/dev/null
  after=$(wait_for_script "$reader_highlight_script" "$visible_source_highlight" 'restyled annotation was not visible' "$match_args")
  same_reader_position "$original_source_position" "$(execute_sync "$reader_position_script")" ||
    die 'restyling an annotation changed the reading position'
  capture_public_ui annotation-teal

  webdriver_value POST "/session/$session_id/refresh" '{}' >/dev/null
  reader_ready
  reopened=$(wait_for_script "$reader_highlight_script" "$visible_source_highlight" 'annotation was not visible after reopen' "$match_args")
  wait_for_script 'return {style: document.querySelector(".reader-content-host")?.dataset.annotationHighlight};' \
    '.style == "teal-clear"' 'annotation style did not survive reopen' >/dev/null
  same_reader_position "$original_source_position" "$(execute_sync "$reader_position_script")" ||
    die 'reopen did not restore the annotation position'
  capture_public_ui annotation-reopened
  annotation_highlight_evidence=$(jq -cn --arg dir "$repo_root/artifacts/local/reader-linux-ui/$unit" \
    --argjson before "$before" --argjson after "$after" --argjson reopened "$reopened" \
    '{positionUnchanged:true,style:"teal-clear",imageDir:$dir,
      before:($before|{rects,width,height}),after:($after|{rects,width,height}),
      reopened:($reopened|{rects,width,height})}')
}

verify_selection_translation() {
  local dismissal
  set_window_size 360 760
  select_original_source
  execute_sync 'document.documentElement.style.setProperty("--safe-area-left","72px"); document.documentElement.style.setProperty("--safe-area-right","76px"); window.dispatchEvent(new Event("atha-safe-area-change")); return true;' >/dev/null
  wait_for_script '
const buttons = [...document.querySelectorAll(".selection-capsule button")];
return {fit:buttons.length === 5 && buttons.every(el => {
  const r = el.getBoundingClientRect();
  return r.left >= 72 && r.right <= innerWidth - 76 && r.width >= 44 && r.height >= 44 &&
    el.contains(document.elementFromPoint(r.left+r.width/2, r.top+r.height/2));
})};' '.fit' 'selection actions did not fit the available 212px' >/dev/null
  capture_public_ui selection-wrapped
  execute_sync 'document.documentElement.style.removeProperty("--safe-area-left"); document.documentElement.style.removeProperty("--safe-area-right"); window.dispatchEvent(new Event("atha-safe-area-change")); return true;' >/dev/null
  for dismissal in close escape; do
    webdriver_click_element '.selection-capsule button[aria-label="翻译"]' || die 'could not open selection translation'
    wait_for_script '
const panel = document.querySelector(".translation-panel[open]");
return {title: panel?.querySelector(".mtrl-dialog__header-title")?.textContent,
  status: panel?.querySelector(".translation-status")?.textContent,
  toolboxHidden: !document.querySelector(".selection-capsule")};' \
      '.title == "翻译" and .status == "暂未接入翻译" and .toolboxHidden' \
      'translation did not open its honest empty state' >/dev/null
    if [[ $dismissal == close ]]; then
      capture_public_ui translation-shell
      webdriver_click_element '.translation-panel [aria-label="关闭翻译"]' || die 'could not click translation close'
    else
      webdriver_key $'\uE00C' || die 'could not send Escape to translation'
    fi
    wait_for_script '
return {panelClosed: !document.querySelector(".translation-panel[open]"),
  copyAvailable: Boolean(document.querySelector(".selection-capsule [aria-label=复制]"))};' \
      '.panelClosed and .copyAvailable' 'closing translation did not restore the selection' >/dev/null
    same_reader_position "$original_source_position" "$(execute_sync "$reader_position_script")" ||
      die 'closing translation moved the original reading position'
  done
  click_label '.selection-capsule button' '复制'
  wait_for_script 'return {closed: !document.querySelector(".selection-capsule")};' '.closed' 'selection stayed open' >/dev/null
  execute_sync 'document.querySelector(".reader-shell").focus({preventScroll:true});return true;' >/dev/null
  local before_down
  before_down=$(wait_for_script "$reader_position_script" "($valid_reader_position) and .page < .pages" 'reader did not settle after closing translation')
  webdriver_key $'\uE00F' || die 'could not turn page'
  wait_for_script "$reader_position_script" "($valid_reader_position) and .page == $(jq '.page + 1' <<<"$before_down")" 'closed dialog blocked PageDown' >/dev/null
}

verify_authoring_cycle() {
  local marker reply edition section quote source_position restored before_quote
  local anchor_json note_args row width height jump viewports='[]' wrong_page_rejected=false
  marker="atha-linux-original-cycle-$BASHPID-$RANDOM"
  printf '%s\n' "$marker" >>"$privacy_file"
  anchor_json=$(jq -cn --arg anchor "$original_source_anchor" '$anchor')
  note_args=$(jq -cn --arg anchor "$original_source_anchor" '[["atha-annotations","atha-highlights","atha-active-annotation"],$anchor]')
  # Exercise long-message scroll and composer reachability with normal paragraphs.
  reply="$marker-reply"$'\n\n'"$(printf '长内容片段。长内容片段。长内容片段。长内容片段。\n\n%.0s' {1..80})"
  set_window_size 360 760
  nav_tab '记忆'
  wait_for_script '
const results = document.querySelector(".memory-hits");
return {heading: results?.querySelector("h2")?.textContent,
  ready: results?.getAttribute("aria-busy") === "false",
  empty: results?.querySelector(".empty-memory p")?.textContent};' \
    '.heading == "最近记忆片段" and .ready and .empty == "还没有记忆。"' \
    'a fresh native message store did not show the recent-memory empty state' >/dev/null
  say 'fresh native message store showed the recent-memory empty state'
  nav_tab '书架'
  select_original_source
  source_position=$original_source_position
  edition=$(jq -er .book <<<"$source_position")
  section=$(jq -er .locator.start.section <<<"$source_position")
  webdriver_click_element '.selection-capsule button[aria-label="查词"]' || die 'could not click selection lookup'
  wait_for_script 'return {word: document.querySelector(".dict-body")?.textContent.trim().match(/“([^”]+)”/)?.[1]};' \
    ".word == $anchor_json" 'trusted drag did not select the exact unique EPUB anchor' >/dev/null
  webdriver_click_element 'button[aria-label="关闭词典"]' || die 'could not dismiss lookup'
  webdriver_click_element '.selection-capsule button[aria-label="对话"]' || die 'could not click selection conversation'
  quote=$(wait_for_script '
return {source: document.querySelector(".pane-c .source-quote p")?.textContent,
  editor: Boolean(document.querySelector(".pane-c .ProseMirror"))};' \
    ".source == $anchor_json and .editor" 'conversation draft did not capture the selected source text' | jq -c .source)
  # WebKitWebDriver maps typed punctuation differently in packaged and
  # unpackaged runtime environments. Fill the deterministic public text via
  # the actual Markdown input; the source selection remains a trusted drag.
  open_markdown_editor
  set_text_input '.pane-c .markdown-textarea' "$marker"
  wait_for_script 'return {saved: Object.keys(localStorage).some(key => key.startsWith("atha.draft.v1.") && key.includes(".source:"))};' '.saved' 'source draft was not persisted' >/dev/null
  webdriver_value POST "/session/$session_id/refresh" '{}' >/dev/null
  reader_ready
  webdriver_key n || die 'could not reopen notes after reload'
  click_label '.pane-b button' '未发送的原文草稿（1）'
  click_label 'dialog[open] button' "$marker · $original_source_anchor"
  wait_for_script '
return {quote: document.querySelector(".source-quote p")?.textContent,
  restored: document.querySelector(".markdown-textarea")?.value === arguments[0]};' \
    ".restored and .quote == $anchor_json" 'draft body or original anchor lost across reload' "$(jq -cn --arg marker "$marker" '[$marker]')" >/dev/null
  click_label_or_aria_send '创建对话'
  wait_for_script '
return {messages: document.querySelectorAll(".pane-c .message-node").length,
  editor: Boolean(document.querySelector(".pane-c .ProseMirror"))};' \
    '.messages == 1 and .editor' 'source-linked note did not save' >/dev/null
  wait_for_script 'return {gone: !Object.keys(localStorage).some(key => key.startsWith("atha.draft.v1."))};' '.gone' 'successful send retained a draft' >/dev/null
  open_markdown_editor
  set_text_input '.pane-c .markdown-textarea' "$reply"
  webdriver_click_element '.pane-c button[aria-label="关闭笔记工作区"]' || die 'could not close reply draft'
  webdriver_key n || die 'could not reopen reply draft'
  wait_for_script 'return {ready:!!document.querySelector(".note-index-row")?.getClientRects().length};' '.ready' 'notes list did not appear' >/dev/null
  webdriver_click_element ".note-index-row" || die "could not resume reply"
  wait_for_script 'return {restored:document.querySelector(".pane-c .markdown-textarea")?.value === arguments[0]};' '.restored' 'long draft did not survive close' "$(jq -cn --arg reply "$reply" '[$reply]')" >/dev/null
  click_label_or_aria_send '发送'
  wait_for_script '
const messages = [...document.querySelectorAll(".pane-c .msg-content")];
return {messages:messages.length, long: messages.some(el => el.textContent.length > 1500 && el.querySelectorAll("p").length >= 40)};' \
    '.messages == 2 and .long' 'long reply did not save' >/dev/null
  webdriver_click_element '.pane-c button[aria-label="关闭笔记工作区"]' || die 'could not close source discussion'
  reader_back keyboard
  wait_for_script 'return {shelf: Boolean(document.querySelector(".library-shell"))};' '.shelf' 'authoring did not return to the shelf' >/dev/null
  set_shelf_query ''
  # Additional book exists only in this isolated authoring store.
  expected_books=$((expected_books + 1))
  for width in 360 1000 1600; do
    height=760
    ((width != 1600)) || height=900
    open_library "$expected_books"
    set_window_size "$width" "$height"
    nav_tab '记忆'
    set_text_input '.memory-shell input[type=search]' "$marker"
    wait_for_script '
const rows = [...document.querySelectorAll(".hit-row")];
return {count: rows.length, sameBook: rows.every(el => el.querySelector(".hit-book")?.textContent === "Atha Linux Source Return"),
  quotes: rows.map(el => el.querySelector(".hit-quote")?.textContent.trim()),
  overflow: document.documentElement.scrollWidth > innerWidth};' \
      ".count == 2 and .sameBook and (.quotes | all(. == $quote)) and (.overflow | not)" \
      'memory query missed the original note or reply' >/dev/null
    # Eliminate ordinary progress restoration as the reason the right section opens.
    execute_sync 'localStorage.removeItem(arguments[0]); return true;' \
      "$(jq -cn --arg key "atha.reader.progress.${edition:0:16}.v1" '[$key]')" >/dev/null
    open_memory_entry_by_note "$marker-reply"
    webdriver_click_element 'dialog[open]:has(.entry-head) .source-link' || die 'could not jump from the long reply to the EPUB source'
    reader_ready
    wait_for_script 'return {dialog: Boolean(document.querySelector(".pane-c .send-btn"))};' \
      '.dialog' 'restored thread did not initialize its composer' >/dev/null
    capture_public_ui authoring-source-return
    jump=$(wait_for_script '
const params = new URL(location.href).searchParams;
const saved = JSON.parse(localStorage.getItem("atha.reader.progress." + params.get("state") + ".v1") || "null");
const loc = JSON.parse(saved?.locator || "null");
const scope = document.querySelector(".pane-c");
const scroll = scope?.querySelector(".thread-scroll");
const send = scope?.querySelector(".send-btn")?.getBoundingClientRect();
if (scroll) scroll.scrollTop = scroll.scrollHeight;
return {width:innerWidth, edition: saved?.contentVersion, section: loc?.start?.section,
  quote: scope?.querySelector(".quote-jump > span")?.textContent,
  messages: scope?.querySelectorAll(".message-node").length,
  scrolled: scroll?.scrollTop > 0,
  threadRect: scope?.getBoundingClientRect().toJSON(),
  scrollHeight: scroll?.scrollHeight, clientHeight: scroll?.clientHeight, sendRect: send?.toJSON(),
  sendVisible: send && send.width > 0 && send.left >= 0 && send.right <= innerWidth && send.bottom <= innerHeight + 1};' \
      ".edition == \"$edition\" and .section == \"$section\" and .quote == $quote and .messages == 2 and .scrolled and .sendVisible" \
      'memory jump did not restore the saved EPUB source and its conversation')
    webdriver_send_keys '.pane-c .ProseMirror' "draft-$marker" || die 'could not type in the returned composer'
    wait_for_script 'return {send: Boolean(document.querySelector(".pane-c .send-btn:not(:disabled)"))};' \
      '.send' 'returned composer did not accept a new draft' >/dev/null
    webdriver_click_element '.pane-c button[aria-label="关闭笔记工作区"]' || die 'could not close restored conversation'
    # C covers/hides the reading surface in some layouts. Dismissing it only
    # exposes the page the memory jump returned to; there is no source navigation here.
    restored=$(wait_for_script "$reader_position_script" \
      "($valid_reader_position) and .book == \"$edition\" and .locator.start.section == \"$section\" and .page > 1" \
      'memory jump did not open a non-first page of the original chapter')
    capture_public_ui authoring-restored-page
    wait_for_script "$reader_highlight_script" "$visible_source_highlight" \
      'memory jump restored the thread but the selected original text is not on the rendered page' "$note_args" >/dev/null
    if ((width == 360)); then
      reader_chrome keyboard
      webdriver_click_element 'button[aria-label="进度"]' || die 'could not open reading progress'
      webdriver_click_element 'button[aria-label="下一页"]' || die 'could not exercise the same-chapter wrong-page control'
      before_quote=$(wait_for_script "$reader_position_script" \
        "($valid_reader_position) and .locator.start.section == \"$section\" and .page == $(jq '.page + 1' <<<"$restored")" \
        'wrong-page control did not move one page within the original chapter')
      wait_for_script "$reader_highlight_script" '.matches == 1 and .rectCount > 0 and (.visible | not)' \
        'the same-chapter wrong page did not leave the registered original text off-page' "$note_args" >/dev/null
      webdriver_click_element 'button[aria-label="关闭阅读进度"]' || die 'could not close reading progress'
      wrong_page_rejected=true
      execute_sync 'document.querySelector(".reader-shell").focus(); return true;' >/dev/null
      webdriver_key n || die 'could not open notes from the wrong page'
      wait_for_script 'return {count:document.querySelectorAll(".pane-b .note-index-row").length};' \
        '.count == 1' 'original conversation was not in the notes list' >/dev/null
      webdriver_click_element '.pane-b .note-index-row' || die 'could not reopen the original conversation from notes'
      wait_for_script '
return {quote:document.querySelector(".pane-c .quote-jump span")?.textContent,
  menus:document.querySelectorAll(".pane-c button[aria-label=更多原文操作]").length};' \
        ".quote == $quote and .menus == 1" 'saved quote and its separate menu did not appear' >/dev/null
      # Compact notes hide the page footer; compare the stored locator until the reader is visible again.
      local same_quote_locator
      same_quote_locator=$(jq -r '".book == \(.book | @json) and .locator == \(.locator | tojson)"' <<<"$before_quote")
      wait_for_script "$reader_position_script" "$same_quote_locator" \
        'opening notes moved away from the wrong-page control' >/dev/null
      webdriver_click_element '.pane-c button[aria-label="更多原文操作"]' || die 'could not open the quote actions'
      click_label '[role=menu] [role=menuitem]' '历史快照'
      wait_for_script '
const dialog = [...document.querySelectorAll("[role=dialog]")].find(el => el.querySelector(".dialog-heading")?.textContent === "原文历史快照");
return {snapshot:Boolean(dialog?.querySelector(".snapshot-shadow-host")?.firstElementChild)};' \
        '.snapshot' 'quote menu did not render the saved history' >/dev/null
      capture_public_ui authoring-quote-history
      webdriver_key $'\uE00C' || die 'could not dismiss quote history with Escape'
      wait_for_script '
return {menu:document.activeElement?.getAttribute("aria-label") === "更多原文操作",
  modal:Boolean(document.querySelector("[role=dialog] .snapshot-shadow-host"))};' \
        '.menu and (.modal | not)' 'closing quote history did not return focus to its trigger' >/dev/null
      wait_for_script "$reader_position_script" "$same_quote_locator" \
        'viewing quote history moved the reader' >/dev/null
      local unsent_quote_reply="$marker-未发送"
      open_markdown_editor
      set_text_input '.pane-c .markdown-textarea' "$unsent_quote_reply"
      webdriver_click_element '.pane-c .quote-jump' || die 'could not click the saved quote'
      wait_for_script '
return {closed:!document.querySelector(".pane-c")?.getClientRects().length,
  focus:document.activeElement === document.querySelector(".reader-shell")};' \
        '.closed and .focus' 'quote jump did not reveal the compact reader and return its focus' >/dev/null
      wait_for_script "$reader_highlight_script" "$visible_source_highlight" \
        'clicking the quote did not return to the visible source text' "$note_args" >/dev/null
      capture_public_ui authoring-quote-return
      webdriver_key n || die 'could not resume notes after reading the quoted source'
      wait_for_script '
const draft = document.querySelector(".pane-c .markdown-textarea");
return {restored:draft?.value === arguments[0] && draft.getClientRects().length > 0};' \
        '.restored' 'quote jump did not preserve the unsent Markdown reply' \
        "$(jq -cn --arg draft "$unsent_quote_reply" '[$draft]')" >/dev/null
      click_label '.format-tools button' '放弃草稿'
      wait_for_script 'return {cleared: !Object.keys(localStorage).some(key => key.startsWith("atha.draft.v1.")) &&
        !document.querySelector(".pane-c .ProseMirror").textContent.trim()};' '.cleared' 'discard did not clear the saved draft' >/dev/null
      webdriver_click_element '.pane-c button[aria-label="关闭笔记工作区"]' || die 'could not close the resumed conversation'
      wait_for_script "$reader_highlight_script" "$visible_source_highlight" \
        'closing the resumed conversation hid the original text' "$note_args" >/dev/null
      say 'saved quote returned from a different page; history restored focus, and notes resumed the draft'
    fi
    viewports=$(jq -cn --argjson prior "$viewports" --argjson requestedWidth "$width" \
      --argjson actualWidth "$(jq .width <<<"$jump")" --argjson page "$(jq .page <<<"$restored")" \
      '$prior + [{requestedWidth:$requestedWidth,width:$actualWidth,sourcePage:$page,sourceVisible:true,
        searchHits:2,sameEdition:true,sameSection:true,sourceQuote:true,longReply:true,sendVisible:true,sendEnabled:true}]')
    reader_back keyboard
    wait_for_script '
return {memory: Boolean(document.querySelector(".memory-shell")), results: document.querySelectorAll(".hit-row").length};' \
      '.memory and .results == 2' 'source return did not restore the results list' >/dev/null
  done
  verify_single_paragraph_reply "$marker"
  authoring_cycle_evidence=$(jq -cn --argjson viewports "$viewports" --argjson selectedPage "$(jq .page <<<"$source_position")" \
    --argjson wrongPageRejected "$wrong_page_rejected" \
    '{fixture:"original EPUB", imagePreview:true, trustedMouseSelection:true, noteSaved:true, replySent:true, reopened:true,
      freshMemoryEmpty:true, selectedPage:$selectedPage, wrongPageRejected:$wrongPageRejected,
      searchHits:2, jumpToSource:true, sameEdition:true, sameSection:true, viewports:$viewports,
      mediumSingleParagraphReply:true, followUpSent:true, nativeNoteSearchHit:true,
      compactQuoteReturn:true, quoteHistoryKeptPositionAndFocus:true, compactQuoteDraftResumed:true}')
}

verify_single_paragraph_reply() {
  local marker=$1 stress followup old_reply
  stress="$marker-单段 $(printf '长内容片段。长内容片段。长内容片段。长内容片段。%.0s' {1..67})"
  followup="$marker-继续发送"
  old_reply="$marker-朱砂边注"
  open_library "$expected_books"
  set_window_size 1000 760
  nav_tab '记忆'
  set_text_input '.memory-shell input[type=search]' "$marker"
  wait_for_script 'return {hits: document.querySelectorAll(".hit-row .hit-open").length};' \
    '.hits == 2' 'the single-reply stress case could not find its two saved messages' >/dev/null
  webdriver_click_element '.hit-row .hit-open' || die 'could not open the entry for the single-paragraph stress case'
  webdriver_click_element 'dialog[open]:has(.entry-head) .source-link' || die 'could not open the thread for the single-paragraph stress case'
  reader_ready
  open_markdown_editor
  set_text_input '.pane-c .markdown-textarea' "$stress"
  click_label_or_aria_send '发送'
  wait_for_script '
const thread = document.querySelector(".pane-c");
const reply = [...thread?.querySelectorAll(".msg-content") ?? []].find(el => el.textContent === arguments[0]);
const box = thread?.getBoundingClientRect();
const send = thread?.querySelector(".send-btn")?.getBoundingClientRect();
return {width: innerWidth, threadWidth: box?.width, threadRight: box?.right,
  paragraphs: reply?.querySelectorAll("p").length, messageLength: reply?.textContent.length,
  wrap: Boolean(reply && reply.scrollWidth <= reply.clientWidth + 1),
  send: Boolean(send && send.width > 0 && send.left >= 0 && send.right <= innerWidth + 1 && send.bottom <= innerHeight + 1)};' \
    '.width == 1000 and .threadRight <= .width + 1 and .paragraphs == 1 and .messageLength > 1500 and .wrap and .send' \
    'a single long reply obscured the send control or overflowed its message box' \
    "$(jq -cn --arg stress "$stress" '[$stress]')" >/dev/null
  capture_public_ui authoring-single-reply
  open_markdown_editor
  set_text_input '.pane-c .markdown-textarea' "$old_reply"
  click_label_or_aria_send '发送'
  wait_for_script '
return {saved:[...document.querySelectorAll(".pane-c .msg-content")].some(el => el.textContent === arguments[0]),
  ready:document.querySelector(".pane-c .composer-card")?.getAttribute("aria-busy") === "false"};' \
    '.saved and .ready' 'could not save the earlier native reply' \
    "$(jq -cn --arg text "$old_reply" '[$text]')" >/dev/null
  open_markdown_editor
  set_text_input '.pane-c .markdown-textarea' "$followup"
  click_label_or_aria_send '发送'
  wait_for_script '
return {sent: [...document.querySelectorAll(".pane-c .msg-content")].some(el => el.textContent === arguments[0])};' \
    '.sent' 'the user could not send another reply after the long paragraph' \
    "$(jq -cn --arg followup "$followup" '[$followup]')" >/dev/null
  say 'a single long native reply fit the medium conversation and a follow-up was sent'
  verify_native_notes_search "$old_reply"
  webdriver_click_element '.pane-b .search-result' || die 'could not reopen a reference target'
  click_label '.message-node[data-notes-match] button' '消息操作'
  click_label '[role=menuitem]' '引用此消息'
  open_markdown_editor
  set_text_input '.pane-c .markdown-textarea' '参考前文'
  click_label_or_aria_send '发送'
  wait_for_script 'return {ref:!!document.querySelector(".message-node:last-child .reply-jump")};' '.ref' 'saved reference was not actionable' >/dev/null
  webdriver_click_element '.message-node:last-child .reply-jump' || die 'could not jump to a reference'
  wait_for_script 'return {text: document.activeElement?.querySelector(".msg-content")?.textContent};' \
    ".text == $(jq -cn --arg text "$old_reply" '$text')" 'reference did not focus the target' >/dev/null
  click_label '.pane-c button' '更多原文操作'
  click_label '[role=menuitem]' '重新选择原文'
  local range
  range=$(wait_for_script "$reader_highlight_script" "($visible_source_highlight) and .point != null" \
    'reselect did not reveal the source' "$(jq -cn --arg anchor "$original_source_anchor" '[["atha-annotations"],$anchor]')" |
    jq -ce '.point | .endX = ((.x + .endX) / 2)')
  perform_pointer_action "$range" drag || die 'could not select a shorter passage'
  click_label '.selection-capsule button' '关联到此处'
  wait_for_script 'return {text: document.querySelector(".pane-c .quote-jump span")?.textContent};' \
    '.text == "青铜钟下" or .text == "青铜钟下的"' 'source was not updated to the shorter selection' >/dev/null
  click_label '.pane-c button' '更多原文操作'
  click_label '[role=menuitem]' '历史快照'
  wait_for_script 'return {count:document.querySelectorAll("dialog[open] .snapshot-shadow-host").length};' \
    '.count == 2' 'reselect did not retain both snapshots' >/dev/null
  capture_public_ui reselected-quote
  webdriver_key $'\uE00C' || die 'could not close the snapshot'
  wait_for_script 'return {closed:!document.querySelector("dialog[open]")};' '.closed' 'snapshot still open' >/dev/null
  click_label '.pane-c button' '关闭笔记工作区'
  wait_for_script 'return {closed:!document.querySelector(".pane-c")};' '.closed' 'notes remained open' >/dev/null
  perform_pointer_action "$range" drag || die 'could not select another passage'
  click_label '.selection-capsule button' '对话'
  wait_for_script 'return {draft:!!document.querySelector(".clear-draft-link")};' '.draft' 'second selection was not a draft' >/dev/null
  click_label '.pane-b button' '导出笔记'
  wait_for_script 'return {items:[...document.querySelectorAll("[role=menuitem]")].filter(b=>b.getClientRects().length).map(b=>b.textContent.trim())};' \
    '.items == ["全书笔记 · Markdown","导出全书笔记"]' 'new draft exposed a previous conversation for export' >/dev/null
}

verify_native_notes_search() {
  local old_reply=$1 search='.pane-b input[aria-label="搜索笔记"]'
  webdriver_click_element '.pane-c button[aria-label="收起对话线程"]' || die 'could not return to notes'
  wait_for_script 'return {ready:Boolean(document.querySelector(".pane-b input[aria-label=搜索笔记]"))};' \
    '.ready' 'native notes search did not initialize' >/dev/null
  set_text_input "$search" '朱砂边注'
  wait_for_script '
const rows = [...document.querySelectorAll(".pane-b .search-result")];
return {matches:rows.map(row => row.querySelector("mark")?.textContent)};' \
    '.matches == ["朱砂边注"]' 'native search did not find exactly one earlier reply' >/dev/null
  webdriver_click_element '.pane-b .search-result' || die 'could not open the matched reply'
  wait_for_script '
const match = document.querySelector(".pane-c .message-node[data-notes-match]");
const rect = match?.getBoundingClientRect();
const frame = match?.closest(".thread-scroll").getBoundingClientRect();
return {text: match?.querySelector(".msg-content")?.textContent,
  focus: document.activeElement === match,
  visible:Boolean(rect && frame && rect.top >= frame.top - 1 && rect.bottom <= frame.bottom + 1)};' \
    ".text == $(jq -cn --arg text "$old_reply" '$text') and .focus and .visible" \
    'native search opened a thread without revealing and focusing the specified message' >/dev/null
  capture_public_ui authoring-note-search-hit
  webdriver_key $'\uE00C' || die 'could not return to the native note search'
  wait_for_script '
return {query:document.querySelector(".pane-b input[aria-label=搜索笔记]")?.value,
  focused:document.activeElement?.querySelector("mark")?.textContent === "朱砂边注",
  closed:!document.querySelector(".pane-c")};' \
    '.query == "朱砂边注" and .focused and .closed' 'native note search lost the query or result focus on return' >/dev/null
  say 'native notes search landed on the exact earlier reply and restored the result focus'
}

open_markdown_editor() {
  [[ $(execute_sync 'return Boolean(document.querySelector(".pane-c .markdown-textarea"));') == true ]] && return
  if [[ $(execute_sync 'return Boolean(document.querySelector(".pane-c .format-toggle[aria-expanded=false]"));') == true ]]; then
    webdriver_click_element '.pane-c button[aria-label="排版工具"]' || die 'could not open the format tools'
  fi
  webdriver_click_element '.pane-c button[aria-label="切换 Markdown 源码模式"]' || die 'could not switch the message to Markdown'
  wait_for_script 'return {input: Boolean(document.querySelector(".pane-c .markdown-textarea"))};' \
    '.input' 'the Markdown message editor did not appear' >/dev/null
}

click_label_or_aria_send() {
  wait_for_script '
return {ready: Boolean(document.querySelector(".pane-c .send-btn:not(:disabled)"))};' \
    '.ready' 'conversation send did not become available' >/dev/null
  webdriver_click_element ".pane-c .send-btn[aria-label='$1']" || die 'could not submit the conversation message'
}
