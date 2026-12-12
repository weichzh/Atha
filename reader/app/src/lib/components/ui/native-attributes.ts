/** Bind authored attributes to the real element created by a Material factory. */
export function bindNativeAttributes(element: HTMLElement, attributes: object): () => void {
  const listeners: Array<readonly [string, EventListener]> = [];
  for (const [key, value] of Object.entries(attributes)) {
    if (key.startsWith("on") && typeof value === "function") {
      const name = key.slice(2);
      const listener = value as EventListener;
      element.addEventListener(name, listener);
      listeners.push([name, listener]);
      continue;
    }
    const flag = typeof value === "boolean" && !key.startsWith("aria-") && !key.startsWith("data-");
    if (value == null || flag && !value) element.removeAttribute(key);
    else element.setAttribute(key, flag ? "" : String(value));
  }
  return () => {
    for (const [name, listener] of listeners) element.removeEventListener(name, listener);
  };
}
