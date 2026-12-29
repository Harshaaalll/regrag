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

// Directions that were not in force when they were saved, from their title page or commencement clause.
const STARTS = { "397MD7DCC951F9F014A738C60E0FBC1A73D70": "2027-04-01", MD39857992A3DBE7946619F0F76DF81E472CF: "2027-04-01" };

/** The start date in words while a rule is not in force yet, otherwise "". */
export function startsLater(doc) {
  const start = STARTS[doc.id];
  if (!start || new Date() >= new Date(`${start}T00:00:00+05:30`)) return "";
  return new Date(start).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

export function dated(doc) {
  const later = startsLater(doc);
  if (later) return `not in force until ${later}`;
  return doc.updated ? `updated ${doc.updated}` : "no update date in its title";
}
/** The question goes after #, which browsers never send to a server. */
export const askLink = (question) => `./#q=${encodeURIComponent(question)}`;

/** Puts text in a node with the given lowercase words marked. */
export function highlighted(node, text, words) {
  node.replaceChildren(
    ...text.split(/([\p{L}\p{M}\p{N}_]+)/u).map((part) => (words.has(part.toLowerCase()) ? el("mark", "", part) : part)),
  );
}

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
