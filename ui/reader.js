"use strict";

const isNote = (path) => /\.(md|markdown)$/i.test(path);
const isDiagram = (path) => /\.(kmd|kermode|mmd|mermaid)$/i.test(path);

// Resolve relative references against the document, never the server's URL space.
function localPath(file, ref) {
  const parts = ref.startsWith("/") ? [] : file.split("/").slice(0, -1);
  for (const part of ref.split(/[?#]/)[0].split("/")) {
    const name = decodeURIComponent(part);
    if (!name || name === ".") continue;
    if (name === "..") {
      if (!parts.length) throw Error("Outside the project folder");
      parts.pop();
    } else parts.push(name);
  }
  return parts.join("/");
}

// Both Markdown and diagram links resolve to a project file. Keep a real URL
// for copying the link, middle clicks and opening a separate browser tab.
function bindFileLink(a, file, href, onOpen, wiki = false) {
  try {
    const url = new URL(href, location.href);
    if (!["http:", "https:"].includes(url.protocol)) return;
    const routeLink =
      url.origin === location.origin &&
      /^\/(?:preview|files|markdown|editor)$/.test(url.pathname) &&
      url.searchParams.has("file");
    if (!routeLink && /^(?:https?:|\/\/)/i.test(href)) return;
    const target = routeLink
      ? url.searchParams.get("file")
      : localPath(file, href);
    if (!isNote(target) && !isDiagram(target)) return;
    if (
      target
        .split("/")
        .some((part) => !part || part.startsWith(".") || /[\\:]/.test(part))
    )
      return;
    const route = onOpen ? "/files" : isNote(target) ? "/preview" : "/editor";
    a.setAttribute(
      "href",
      projectUrl(route + "?file=" + encodeURIComponent(target) + url.hash),
    );
    if (onOpen)
      a.onclick = (event) => {
        if (
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.altKey ||
          event.button !== 0
        )
          return;
        event.preventDefault();
        onOpen(target, url.hash, { wiki, nested: !!a.dataset.nested });
      };
    return target;
  } catch {
    // Ignore malformed references.
  }
}

function diagramLinks(file, onOpen, fileLinks = {}) {
  if (!onOpen) return;
  return (node) => {
    const id = node.getAttribute("data-id");
    const href =
      node.localName === "a"
        ? node.getAttribute("href") || node.getAttribute("xlink:href")
        : id && Object.hasOwn(fileLinks, id) && fileLinks[id];
    if (!href) return;
    const ns = "http://www.w3.org/2000/svg";
    const a = document.createElementNS(ns, "a");
    const target = bindFileLink(a, file, href.trim(), onOpen);
    if (!target) return;
    const title = document.createElementNS(ns, "title");
    const nested = isDiagram(target);
    title.textContent =
      (nested ? "Double-click to explore " : "Open ") + target;
    if (nested) {
      // A double-click on a service drills down. Keyboard activation and
      // tapping a link on a touch screen should still work in one gesture.
      const follow = a.onclick;
      a.onclick = (event) => {
        if (
          !event.detail ||
          event.pointerType === "touch" ||
          matchMedia("(pointer: coarse)").matches
        )
          follow(event);
        else if (!event.ctrlKey && !event.metaKey && !event.shiftKey)
          event.preventDefault();
      };
      a.ondblclick = follow;
      a.dataset.nested = "true";
    }
    a.append(title);
    a.setAttribute("aria-label", title.textContent);
    return a;
  };
}

const diagramLinkStyles = `
  svg a[href] { cursor: pointer }
  svg a[data-nested] { cursor: zoom-in }
  svg a[href] text { text-decoration: underline; text-underline-offset: 3px }
  svg a[href]:is(:hover, :focus-visible) { opacity: .76 }
`;

function mountLinkedDiagram(host, data, makeLink) {
  const shadow = host.attachShadow({ mode: "open" });
  const drawing = passiveSvg(data.svg, makeLink);
  shadow.innerHTML = `<style>svg { display:block; width:100%; height:100% } ${diagramLinkStyles}</style>`;
  shadow.append(drawing);
}

async function renderDiagram(
  text,
  { interactive = false, links = false } = {},
) {
  const response = await fetch("/render", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source: text }),
  });
  if (!response.ok) throw Error(await response.text());
  const data = await response.json();
  if (
    (interactive && data.tours.length) ||
    (links &&
      (Object.keys(data.scene.fileLinks || {}).length ||
        /<a\s/i.test(data.svg)))
  )
    return data;
  // Keep rendered SVG in an image context, isolated from the editor DOM.
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(data.svg);
}

// Isolate the player's CSS and SVG marker IDs from other previews.
function mountWalkthrough(host, data, makeLink) {
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <link rel="stylesheet" href="/player.css" />
    <style>
      * {
        box-sizing: border-box;
      }
      [hidden] {
        display: none !important;
      }
      .player {
        height: var(--walkthrough-height, clamp(360px, 58vh, 560px));
      }
      .walk-controls {
        flex-wrap: wrap;
      }
      .walk-panel {
        padding-inline: 12px;
      }
      ${diagramLinkStyles}
    </style>
    <div class="player"></div>
  `;
  return createPlayer(
    shadow.querySelector(".player"),
    data,
    0,
    undefined,
    makeLink,
  );
}

// Convert wiki links in prose only. Build text nodes after sanitizing so an
// alias can never inject markup or change the meaning of a code sample.
function linkNotes(fragment, wikiLinks) {
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) {
    const text = walker.currentNode;
    if (
      text.data.includes("[[") &&
      !text.parentElement?.closest("a,pre,code,math")
    )
      nodes.push(text);
  }
  for (const text of nodes) {
    const result = document.createDocumentFragment();
    let start = 0;
    for (const match of text.data.matchAll(
      /(?<!!)\[\[([^\[\]|\n]+)(?:\|([^\[\]\n]+))?\]\]/g,
    )) {
      const ref = match[1].trim();
      const [name, ...heading] = ref.split("#");
      if (!ref || /^(?:[a-z]+:|\/\/)/i.test(ref)) continue;
      const a = document.createElement("a");
      let path = name;
      if (path && !isDiagram(path) && !isNote(path)) path += ".md";
      if (path.includes("/") && !/^(?:\.{1,2})?\//.test(path))
        path = "/" + path;
      if (name && !name.includes("/")) wikiLinks.add(a);
      a.textContent = match[2]?.trim() || ref;
      a.setAttribute(
        "href",
        encodeURI(path) +
          (heading.length ? "#" + encodeURIComponent(heading.join("#")) : ""),
      );
      result.append(text.data.slice(start, match.index), a);
      start = match.index + match[0].length;
    }
    if (start) {
      result.append(text.data.slice(start));
      text.replaceWith(result);
    }
  }
}

// Each open document owns its assets and players. Switching tabs only pauses them.
function createMarkdownReader(content, file, onOpen) {
  const wikiLinks = new WeakSet();

  function prepareLink(a) {
    const href = a.getAttribute("href").trim();
    if (!href) return;
    const hash = href.match(/#.*$/)?.[0] || "";
    if (href.startsWith("#")) {
      if (onOpen)
        a.onclick = (event) => {
          event.preventDefault();
          anchor(hash);
        };
      return;
    }
    if (/^(mailto:|tel:)/i.test(href)) return;
    a.removeAttribute("href");
    if (bindFileLink(a, file, href, onOpen, wikiLinks.has(a))) return;
    if (/^(?:https?:|\/\/)/i.test(href)) {
      a.href = href;
      if (onOpen) {
        a.target = "_blank";
        a.rel = "noopener noreferrer";
      }
    }
  }

  async function asset(ref) {
    const target = localPath(file, ref);
    if (isDiagram(target))
      return renderDiagram((await requestFile("open", target)).source, {
        links: !!onOpen,
      });
    const { mime, data } = await requestFile("image", target);
    return "data:" + mime + ";base64," + data;
  }

  // Reuse unchanged assets while typing. Drop entries when removed or reloaded.
  const cache = new Map();
  // A separate shadow tree keeps marker IDs and player styling local to each
  // walkthrough. Retain unchanged players while editing surrounding prose.
  const players = new Map();
  function removePlayers(keep = new Set()) {
    for (const [id, entry] of players) {
      if (keep.has(id)) continue;
      entry.player.pause();
      players.delete(id);
    }
  }
  function pause() {
    for (const { player } of players.values()) player.pause();
  }

  function loadImage(img, key, load, playerId) {
    const failed = (reason) => {
      const notice = document.createElement("span");
      notice.className = "problem";
      notice.textContent = (img.alt || "Image") + " — " + reason;
      img.replaceWith(notice);
    };
    img.onerror = () => failed("Unable to display image");
    const job = cache.get(key) || load();
    cache.set(key, job);
    job
      .then((result) => {
        if (!img.isConnected) return;
        if (typeof result === "string") {
          img.src = result;
          return;
        }
        const host = document.createElement("div");
        const makeLink = diagramLinks(
          playerId ? file : localPath(file, key),
          onOpen,
          result.scene.fileLinks,
        );
        if (playerId && result.tours.length) {
          host.className = "markdown-walkthrough";
          const player = mountWalkthrough(host, result, makeLink);
          players.set(playerId, { host, player });
        } else {
          host.className = "diagram";
          mountLinkedDiagram(host, result, makeLink);
        }
        img.replaceWith(host);
      })
      .catch((e) => failed(e.message));
  }

  function decorate(fragment) {
    linkNotes(fragment, wikiLinks);
    const slugs = new GFM.Slugger();
    for (const heading of fragment.querySelectorAll("h1,h2,h3,h4,h5,h6")) {
      if (!heading.id) heading.id = slugs.slug(heading.textContent);
    }
    for (const input of fragment.querySelectorAll("input")) {
      if (input.type !== "checkbox") input.remove();
      else input.disabled = true;
    }
    for (const p of fragment.querySelectorAll("blockquote > p:first-child")) {
      const first = p.firstChild;
      const match = first?.nodeValue?.match(
        /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\s|$)/i,
      );
      if (!match) continue;
      const type = match[1].toLowerCase();
      p.parentNode.className = "markdown-alert markdown-alert-" + type;
      const title = document.createElement("div");
      title.className = "markdown-alert-title";
      title.textContent = type[0].toUpperCase() + type.slice(1);
      first.nodeValue = first.nodeValue.slice(match[0].length);
      p.before(title);
    }
    const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode;
      if (!text.parentElement?.closest("pre,code,math"))
        text.data = text.data.replace(/:([\w+-]+):/g, (token, name) =>
          Object.hasOwn(GFM.nameToEmoji, name) ? GFM.nameToEmoji[name] : token,
        );
    }
    for (const a of fragment.querySelectorAll("a[href]")) prepareLink(a);
  }

  function render(text) {
    try {
      const fragment = GFM.DOMPurify.sanitize(GFM.parse(text), {
        RETURN_DOM_FRAGMENT: true,
        ALLOWED_TAGS: (
          "a abbr b bdi bdo blockquote br caption cite code dd del details div dl dt em " +
          "figcaption figure h1 h2 h3 h4 h5 h6 hr i img input ins kbd li mark ol p pre q " +
          "rp rt ruby s samp section small span strike strong sub summary sup table tbody td tfoot th " +
          "thead tr u ul var wbr math mrow mi mn mo mtext ms mspace msup msub msubsup " +
          "mfrac mroot msqrt mover munder munderover mstyle mtable mtr mtd mpadded mphantom menclose"
        ).split(" "),
        FORBID_CONTENTS: [
          "annotation",
          "script",
          "style",
          "iframe",
          "template",
          "svg",
        ],
        ALLOWED_ATTR: [
          "href",
          "id",
          "class",
          "title",
          "src",
          "alt",
          "width",
          "height",
          "align",
          "open",
          "start",
          "checked",
          "disabled",
          "type",
          "colspan",
          "rowspan",
          "display",
          "mathvariant",
        ],
      });
      decorate(fragment);
      const used = new Set();
      const activePlayers = new Set();
      const occurrences = new Map();
      for (const img of fragment.querySelectorAll("img")) {
        img.referrerPolicy = "no-referrer";
        const ref = (img.getAttribute("src") || "").trim();
        if (/^(https?:\/\/|\/\/|data:image\/)/i.test(ref)) continue;
        img.removeAttribute("src");
        used.add(ref);
        loadImage(img, ref, () => asset(ref));
      }
      for (const code of fragment.querySelectorAll("pre > code")) {
        const lang = code.className
          .match(/\blanguage-([^\s]+)/i)?.[1]
          .toLowerCase();
        if (["kermode", "kmd", "mermaid", "mmd"].includes(lang)) {
          const native = lang === "kermode" || lang === "kmd";
          const text =
            native && !/^\s*kermode\b/i.test(code.textContent)
              ? "kermode\n" + code.textContent
              : code.textContent;
          const img = document.createElement("img");
          img.alt = lang + " diagram";
          img.className = "diagram";
          code.parentNode.replaceWith(img);
          const key = "\0" + text;
          used.add(key);
          const occurrence = occurrences.get(key) || 0;
          occurrences.set(key, occurrence + 1);
          const playerId = occurrence + key;
          activePlayers.add(playerId);
          const previous = players.get(playerId);
          if (previous) img.replaceWith(previous.host);
          else
            loadImage(
              img,
              key,
              () => renderDiagram(text, { interactive: true, links: !!onOpen }),
              playerId,
            );
        } else if (lang === "math") {
          const block = document.createElement("div");
          block.className = "math-display";
          GFM.renderMath(code.textContent, block);
          code.parentNode.replaceWith(block);
        } else if (lang && GFM.highlight.getLanguage(lang)) {
          code.innerHTML = GFM.highlight.highlight(code.textContent, {
            language: lang,
          }).value;
        }
      }
      for (const key of cache.keys()) if (!used.has(key)) cache.delete(key);
      removePlayers(activePlayers);
      content.replaceChildren(fragment);
    } catch (e) {
      removePlayers();
      content.textContent = "Preview failed. " + e.message;
    }
  }

  function anchor(hash) {
    if (!hash) return;
    try {
      const target = decodeURIComponent(hash.slice(1));
      const slug = new GFM.Slugger().slug(target);
      const element =
        content.querySelector("#" + CSS.escape(target)) ||
        content.querySelector("#" + CSS.escape(slug));
      element?.scrollIntoView({ block: "start" });
    } catch {
      // Ignore malformed fragments.
    }
  }
  return { render, pause, anchor, content };
}
