<script lang="ts">
  const paths = {
    contents: "M3 6h1m4 0h13M3 12h1m4 0h13M3 18h1m4 0h13",
    bookmark: "M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4z",
    more: "M12 5h.01M12 12h.01M12 19h.01",
    notes: "M20 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h7M9 15l1-4 9-9 3 3-9 9z",
    progress: "M2 12h8m6 0h6m-6 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    sun: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
    moon: "M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z",
    type: "M2 19 8 4l6 15M4 14h8m4-3q5-3 5 2v6m0-5q-7 0-5 4 2 2 5-1",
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
    highlight: "m9 11-6 6v3h9l3-3m7-5-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4",
    copy: "M9 9h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2M5 15H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1",
    send: "M22 2 11 13M22 2l-7 20-4-9-9-4 20-7",
    reply: "M9 17 4 12l5-5M20 18v-2a4 4 0 0 0-4-4H4",
    edit: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z",
    trash: "M3 6h18M8 6V4h8v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6",
    restore: "M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5",
    export: "M12 3v12m0-12-4 4m4-4 4 4M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
    history: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8m0-5v5h5m4-1v5l3 2",
    snapshot: "M4 6h16v12H4zM8 10h8M8 14h5",
    jump: "M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
  };
  let { name }: { name: keyof typeof paths } = $props();
</script>

<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={name === "more" ? 3.5 : 1.8} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d={paths[name]} />
</svg>
