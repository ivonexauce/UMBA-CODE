/* UMBA CODE website behaviour: navigation, copyright year, download catalogue. */
(() => {
  "use strict";

  const navToggle = document.querySelector(".nav-toggle");
  const nav = document.querySelector("#site-nav");
  if (navToggle instanceof HTMLButtonElement && nav instanceof HTMLElement) {
    navToggle.addEventListener("click", () => {
      const open = nav.dataset.open === "true";
      nav.dataset.open = open ? "false" : "true";
      navToggle.setAttribute("aria-expanded", open ? "false" : "true");
    });
    nav.addEventListener("click", (event) => {
      if (event.target instanceof HTMLAnchorElement) {
        nav.dataset.open = "false";
        navToggle.setAttribute("aria-expanded", "false");
      }
    });
  }

  for (const node of document.querySelectorAll("[data-year]")) {
    node.textContent = String(new Date().getFullYear());
  }

  const list = document.querySelector("#downloads");
  if (!(list instanceof HTMLElement)) return;

  const STATUS_LABEL = {
    available: "Available",
    preview: "Preview",
    planned: "Planned",
    unsupported: "Unsupported",
  };

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function formatSize(bytes) {
    if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${Math.round(bytes / 1024)} KB`;
  }

  function safeHref(url) {
    if (url.startsWith("/downloads/")) return url;
    try {
      const parsed = new URL(url);
      return parsed.protocol === "https:" ? parsed.href : null;
    } catch {
      return null;
    }
  }

  function artifact(entry) {
    const wrapper = element("div", "artifact");
    wrapper.append(element("strong", "", `${entry.name} · ${entry.version}`));
    wrapper.append(element("div", "", `Released ${entry.releasedAt} · ${formatSize(entry.size)}`));
    const checksum = element("div", "");
    checksum.append(document.createTextNode("SHA-256 "));
    checksum.append(element("code", "", entry.sha256));
    wrapper.append(checksum);

    if (entry.signature) wrapper.append(element("div", "", `Signature: ${entry.signature}`));
    if (entry.notarized === true) wrapper.append(element("div", "", "Signed and notarised for macOS."));

    const href = safeHref(entry.url);
    if (href) {
      const actions = element("div", "actions");
      const link = element("a", "button button-primary", `Download ${entry.name}`);
      link.href = href;
      link.setAttribute("rel", "noopener");
      actions.append(link);
      wrapper.append(actions);
    }
    return wrapper;
  }

  function platform(entry) {
    const card = element("article", "platform");
    const details = element("div");
    const title = element("h2", "", entry.name);
    details.append(title, element("p", "detail", entry.detail));

    if (entry.note) details.append(element("p", "note", entry.note));
    if (entry.install) details.append(element("p", "note", entry.install));

    for (const item of entry.artifacts) details.append(artifact(item));

    const status = element("span", `status ${entry.status}`, STATUS_LABEL[entry.status] || entry.status);
    card.append(details, status);
    return card;
  }

  async function load() {
    list.setAttribute("aria-busy", "true");
    try {
      const response = await fetch("/downloads.json", { headers: { accept: "application/json" } });
      if (!response.ok) throw new Error(`catalogue request failed: ${response.status}`);
      const catalogue = await response.json();
      if (!catalogue || !Array.isArray(catalogue.platforms)) throw new Error("catalogue shape is invalid");
      list.replaceChildren(...catalogue.platforms.map(platform));
      const updated = document.querySelector("#catalogue-updated");
      if (updated && typeof catalogue.updatedAt === "string") {
        updated.textContent = `Catalogue updated ${catalogue.updatedAt}`;
      }
    } catch (error) {
      const message = element("p", "load-error", `The download catalogue could not be loaded: ${error.message}`);
      list.replaceChildren(message);
    } finally {
      list.removeAttribute("aria-busy");
    }
  }

  load();
})();
