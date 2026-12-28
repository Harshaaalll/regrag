// Small helpers shared by the pages.
export const $ = (id) => document.getElementById(id);

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export async function load(path, as = "json") {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response[as]();
}

export function fail(error) {
  console.error(error);
  $("failed").textContent = "This page's data did not load. Refresh the page, or run the build steps in the README if this is your own copy.";
  $("failed").hidden = false;
}

export const dated = (doc) => (doc.updated ? `updated ${doc.updated}` : "no update date in its title");
export const askLink = (question) => `./?q=${encodeURIComponent(question)}`;

/** Buttons where one is chosen. `options` is [[value, label]]. */
export function choices(box, options, chosen, onChoose) {
  box.replaceChildren(
    ...options.map(([value, label]) => {
      const button = el("button", "chip", label);
      button.type = "button";
      button.setAttribute("aria-pressed", String(value === chosen));
      button.onclick = () => {
        onChoose(value);
        box.querySelector('[aria-pressed="true"]')?.focus();
      };
      return button;
    }),
  );
}
