<script lang="ts">
  const paths = {
    select: "M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM7 12l3.5 3.5L17 9",
    check: "M5 12l4.5 4.5L19 7",
    details: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5M12 7.5v.3",
    heart: "M12 21 4 13C-2 6 7 0 12 7c5-7 14-1 8 6z",
    group: "M3 4h4v16H3zM10 4h4v16h-4zM16 5l3-1 4 15-3 1z",
    pin: "M8 3h8M9 3v7l-4 5h14l-4-5V3M12 15v6",
    remove: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12h8",
    search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6",
    add: "M12 4v16M4 12h16",
    sort: "M3 5h12M3 11h9M3 17h5M18 5v15m-4-4 4 4 4-4",
    clear: "M6 6l12 12M6 18L18 6",
    back: "M19 12H4m7-7-7 7 7 7",
    book: "M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14",
    bars: "M4 10v6m5-11v14m5-11v9m5-6v3",
  };
  let { name }: { name: keyof typeof paths } = $props();
</script>

<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d={paths[name]} />
</svg>
