<script lang="ts">
  const paths = {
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
