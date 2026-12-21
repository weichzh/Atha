<script lang="ts">
  import { onMount } from "svelte";
  import { App as FrameworkApp, Popup } from "framework7-svelte";
  import LibraryView from "./LibraryView.svelte";
  import Reader from "../features/reader/ReaderPage.svelte";
  import { consumeReaderLaunchLabel } from "../lib/data/reader-launch.ts";
  import { isReaderRoute, setupLibraryReturn, returnToLibrary } from "../route.ts";
  import { syncSystemBarsMode } from "../lib/data/system-bars.ts";

  const direct = isReaderRoute();
  const canReturn = setupLibraryReturn(direct);
  const params = new URLSearchParams(location.search);
  const id = params.get("version") || params.get("state") || "";
  const label = direct ? consumeReaderLaunchLabel(id) : null;
  let reading = $state(direct ? {
    id: label?.bookId ?? id,
    title: label?.title ?? "",
    manifest: params.get("manifest") || ".atha-reader.json",
  } : null);

  let opened = $state(false);
  let visible = $state(false);
  let ready = $state(false);
  let failed = $state(false);

  function leave() {
    if (direct) return returnToLibrary(canReturn);
    history.replaceState(null, "", "/");
    reading = null;
    ready = false;
    failed = false;
  }

  onMount(() => {
    if (!direct) syncSystemBarsMode(false, false);
  });

  function contextMenu(event: MouseEvent) {
    if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]')) return;
    if (window.AthaSystemBars && event.target instanceof Element && event.target.closest(".reader-content-host")) return;
    event.preventDefault();
  }
</script>

<svelte:document oncontextmenu={contextMenu} />

<FrameworkApp name="Atha" theme="md" darkMode={false}>
  {#if direct && reading}
    <Reader {...reading} {leave} />
  {:else}
    <LibraryView reading={!!reading} {ready} {failed} enter={(book, manifest) => {
      reading = { id: book.id, title: book.title, manifest };
      opened = true;
    }} />
    <Popup class="reading-popup" {opened} tabletFullscreen swipeToClose="to-bottom" swipeHandler="header.reader-tools"
      animate={false}
      onPopupOpened={() => visible = true} onPopupClose={() => opened = false} onPopupClosed={() => { visible = false; leave(); }}>
      {#if visible && reading}
        <Reader {...reading} leave={() => opened = false} onLoad={ok => { ready = ok; failed = !ok; }} />
      {/if}
    </Popup>
  {/if}
</FrameworkApp>
