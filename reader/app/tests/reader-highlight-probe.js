// Evaluate in an isolated test page or a debug reader displaying a public fixture.
// Capture before, call athaHighlightProbe(true), capture again, then dispose.
(() => {
  window.athaHighlightProbe?.dispose();
  const names = ['var', 'literal', 'light'];
  const fixture = document.createElement('div');
  const style = document.createElement('style');
  fixture.id = 'atha-highlight-probe';
  fixture.style.cssText = 'position:fixed;top:12%;left:6%;right:6%;z-index:2147483647;background:white;color:black;padding:10px;font:20px/1.8 sans-serif;pointer-events:none';
  style.textContent = '#atha-highlight-probe ::highlight(atha-probe-light) { background-color: #ff9d00 }';
  fixture.append(style);
  const targets = names.map(name => {
    const group = document.createElement('div');
    const target = document.createElement('span');
    target.textContent = 'AthaClipboard';
    const root = name === 'light' ? group : group.attachShadow({ mode: 'closed' });
    if (name !== 'light') {
      const inner = document.createElement('style');
      inner.textContent = `span { --book-highlight: #ff9d00 } ::highlight(atha-probe-${name}) {
        background-color: ${name === 'var' ? 'var(--book-highlight)' : '#ff9d00'};
      }`;
      root.append(inner);
    }
    root.append(document.createTextNode(name.padEnd(8, ' ') + '：'), target);
    fixture.append(group);
    return target;
  });
  document.body.append(fixture);
  window.athaHighlightProbe = (enabled = true) =>
    targets.map((target, index) => {
      const name = 'atha-probe-' + names[index];
      const range = document.createRange();
      range.selectNodeContents(target);
      if (enabled && typeof Highlight === 'function') CSS.highlights?.set(name, new Highlight(range));
      else CSS.highlights?.delete(name);
      const { x, y, width, height } = range.getBoundingClientRect();
      return { row: names[index], x, y, width, height,
        computed: getComputedStyle(target, `::highlight(${name})`).backgroundColor };
    });
  window.athaHighlightProbe.dispose = () => {
    window.athaHighlightProbe(false);
    fixture.remove();
    delete window.athaHighlightProbe;
  };
  return window.athaHighlightProbe(false);
})()
