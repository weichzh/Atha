<script lang="ts">
  import { Preloader } from "framework7-svelte";
  import { onMount } from "svelte";
  import SelectionMenu from "./SelectionMenu.svelte";
  import { ReaderEngine } from "../../lib/engine/reader-engine.svelte.ts";
  import { registerBackHandler } from "../../lib/data/back-stack.ts";
  import { setNativeSelectionSuppressed, syncSystemBarsMode } from "../../lib/data/system-bars.ts";
  import { openFailureMessage } from "../../library.ts";

  let { id, title, manifest, leave }: {
    id: string; title: string; manifest: string; leave: () => void;
  } = $props();
  let frame: HTMLElement;
  let reader: HTMLElement;
  let page: HTMLElement;
  let host: HTMLElement;
  let failed = $state(false);
  let controls = $state(true);
  let exiting = false;

  function createEngine() {
    return new ReaderEngine({
      contentVersion: id,
      bookTitle: title,
      callbacks: {
        onToggleChrome: () => controls = !controls,
        onOpenLightbox: () => controls = true,
      },
    });
  }
  const engine = createEngine();

  function close() {
    if (exiting) return;
    exiting = true;
    engine.flushOnExit();
    leave();
  }

  function visibility() {
    engine.setReading(!document.hidden);
    if (document.hidden) engine.flushOnExit();
  }

  const dark = $derived(["dark", "warm-dark"].includes(engine.preferences.palette));
  $effect(() => syncSystemBarsMode(engine.ready && !controls, dark));
  onMount(() => {
    setNativeSelectionSuppressed(true);
    const unregister = registerBackHandler(() => {
      if (engine.selection) engine.clearSelection();
      else close();
      return true;
    });
    visibility();
    void engine.mount({
      frame, reader, page, host, manifestPath: manifest,
      isBodyVisible: () => !document.hidden && frame.isConnected,
    }).catch(() => failed = true);
    return () => {
      unregister();
      setNativeSelectionSuppressed(false);
      engine.destroy();
      syncSystemBarsMode(false, false);
    };
  });
</script>

<svelte:document onvisibilitychange={visibility} />
<svelte:window onpagehide={() => engine.flushOnExit()} />
<main class="reader-frame" class:night={dark} bind:this={frame}>
  <div class="reader" bind:this={reader}>
    <div class="reader-page" bind:this={page}>
      <div class="reader-content-host" bind:this={host}></div>
    </div>
  </div>
  {#if failed || engine.error || !engine.firstScreenReady}
    <div class="overlay">
      {#if failed || engine.error}
        <p role="alert">{openFailureMessage(engine.error)}</p>
      {:else}
        <Preloader />
        <p role="status">正在加载正文…</p>
      {/if}
      <button onclick={close}>返回书架</button>
    </div>
  {:else if engine.selection && !engine.selection.existingRootId}
    <SelectionMenu {engine} rect={engine.selection.rect} />
  {:else if controls}
    <header class="reader-tools">
      <button onclick={close}>‹ 书架</button>
      <b>{engine.bookTitle || engine.chapterLabel}</b>
    </header>
    <footer class="reader-tools">
      <button disabled={!engine.canPrev} onclick={() => engine.previousPage()}>上一页</button>
      <span>{engine.progressPosition}</span>
      <button disabled={!engine.canNext} onclick={() => engine.nextPage()}>下一页</button>
    </footer>
  {/if}
  {#if engine.statusToast}<div class="reader-toast" role="status">{engine.statusToast}</div>{/if}
</main>
