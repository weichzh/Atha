<script lang="ts">
  import { Heart } from "@lucide/svelte";
  import { coverGlyph, coverTone, type LibraryBook } from "../../library.ts";
  import { resolveBookCoverUrl } from "../data/library-adapter.ts";

  interface Props {
    book: LibraryBook;
    index: number;
    percent?: number | null;
    compact?: boolean;
    preview?: boolean;
    shelfShadow?: boolean;
    showFavorite?: boolean;
    coverRevision?: number;
  }

  let { book, index, percent = null, compact = false, preview = false, shelfShadow = false, coverRevision = 0, showFavorite = true }: Props = $props();

  let imageRatio = $state<number | null>(null);
  let imageFailed = $state(false);

  const src = $derived(book.hasCover ? resolveBookCoverUrl(book, index, coverRevision) : "");
  const tone = $derived(coverTone(book.id, 4));
  const glyph = $derived(coverGlyph(book.title));
  const favorite = $derived(book.favorite && showFavorite);

  $effect(() => {
    src;
    imageRatio = null;
    imageFailed = false;
  });
</script>

<div class="cover-stage" class:compact class:preview data-tone={tone}>
  <div class="cover-art" class:shelf-shadow={shelfShadow && !preview} style:--cover-ratio={imageRatio ?? 5 / 7}>
    {#if src && !imageFailed}
      <img
        {src}
        alt=""
        loading="lazy"
        decoding="async"
        class:loaded={imageRatio !== null}
        onload={({ currentTarget }) => {
          const image = currentTarget as HTMLImageElement;
          imageRatio = image.naturalWidth / image.naturalHeight;
        }}
        onerror={() => {
          imageRatio = null;
          imageFailed = true;
        }}
      />
    {/if}
    {#if !src || imageFailed || imageRatio === null}
      <div class="cover-fallback" aria-hidden="true">
        <span class="cover-glyph">{glyph}</span>
        <span class="cover-mini-title">{book.title}</span>
      </div>
    {/if}
  </div>

  {#if !preview && (!compact || favorite)}
    <div class="cover-status">
      {#if !compact}
        <div
          class="progress-sliver"
          class:placeholder={!percent || percent <= 0}
          aria-label={percent && percent > 0 ? `阅读进度 ${percent}%` : undefined}
        >
          {#if percent !== null && percent > 0}
            <div class="progress-fill" style:--progress-percent={`${Math.min(100, Math.max(4, percent))}%`}></div>
          {/if}
        </div>
      {/if}
      {#if favorite}
        <span class="favorite-pip" role="img" aria-label="已收藏">
          <Heart size={11} fill="currentColor" strokeWidth={2} />
        </span>
      {/if}
    </div>
  {/if}
</div>

<style>
  .cover-stage {
    position: relative;
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .cover-stage.compact {
    gap: 3px;
  }

  .cover-art {
    position: relative;
    /* The former 5:7 frame is a size limit, not the shape of the artwork. */
    width: min(100%, calc(140% * var(--cover-ratio)));
    aspect-ratio: var(--cover-ratio);
    background: var(--bg-elevated);
    box-shadow: var(--shadow-book);
  }

  /* Keep the light on the artwork so its opening clone starts with the same shadow. */
  .cover-art.shelf-shadow {
    box-shadow:
      1px 2px 2px -1px var(--shelf-cover-contact-ink),
      3px 4px 4px -2px var(--shelf-cover-cast-ink);
  }

  .compact .cover-art.shelf-shadow {
    box-shadow:
      1px 1.5px 2px -0.5px var(--shelf-cover-contact-ink),
      2px 2px 3px -1.5px var(--shelf-cover-cast-ink);
  }

  .preview { min-height: 0; justify-content: center; align-items: center; }
  .preview .cover-art {
    width: 100%;
    height: 100%;
    aspect-ratio: auto;
    background: transparent;
    box-shadow: none;
  }
  .preview .cover-fallback {
    padding: 0;
  }
  .preview .cover-glyph { font-size: clamp(9px, 1.2vw, 16px); }
  .preview .cover-mini-title { display: none; }

  img {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
    opacity: 0;
  }

  @media (prefers-reduced-motion: no-preference) {
    img { transition: opacity 260ms var(--ease-smooth); }
  }

  img.loaded {
    opacity: 1;
  }

  .cover-fallback {
    position: absolute;
    inset: 0;
    padding: min(12px, 10%);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 6px;
    overflow: hidden;
    background: linear-gradient(155deg, #ece6da 0%, #dfd7c8 100%);
    color: #2c2620;
  }

  [data-tone="1"] .cover-fallback {
    background: linear-gradient(155deg, #dce2dd 0%, #cbd4cd 100%);
    color: #1f2a24;
  }

  [data-tone="2"] .cover-fallback {
    background: linear-gradient(155deg, #e5ddd5 0%, #d6cbc0 100%);
    color: #2f231c;
  }

  [data-tone="3"] .cover-fallback {
    background: linear-gradient(155deg, #d9dfe6 0%, #c8d0da 100%);
    color: #1c242e;
  }

  .cover-glyph {
    font-family: var(--font-serif);
    font-size: 38px;
    font-weight: 600;
    line-height: 1;
    color: var(--accent);
  }

  .cover-mini-title {
    font-size: 12px;
    line-height: 1.4;
    font-weight: 500;
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0.78;
  }

  .compact .cover-glyph { font-size: 18px; }
  .compact .cover-mini-title { display: none; }

  .cover-status {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
  }

  .favorite-pip {
    flex: none;
    display: inline-flex;
    color: var(--cover-favorite-ink, var(--accent));
  }

  .progress-sliver {
    width: 100%;
    height: 3px;
    border-radius: 999px;
    background: var(--bg-well);
    overflow: hidden;
  }

  .progress-sliver.placeholder {
    opacity: 0;
  }

  .progress-fill {
    width: 100%;
    height: 100%;
    border-radius: 999px;
    background: var(--accent);
    transform: translateX(calc(var(--progress-percent) - 100%));
  }

  @media (prefers-reduced-motion: no-preference) {
    .progress-fill { transition: transform 260ms var(--ease-smooth); }
  }
</style>
