"use strict";

function setupArrowSettings() {
  const form = $("arrowSettings"),
    select = $("arrowSelect");
  const fields = {
    color: $("arrowColor"),
    width: $("arrowWidth"),
    pattern: $("arrowPattern"),
    head: $("arrowHead"),
    radius: $("arrowRadius"),
  };
  const routes = {
    auto: "M3 21L17 21L31 5H45",
    straight: "M3 21L45 5",
    smooth: "M3 21C29 21 19 5 45 5",
    step: "M3 21H24V5H45",
    rounded: "M3 21H17Q24 21 24 14V12Q24 5 31 5H45",
  };
  let curve, originalCurve, native, styles;
  function showArrows(show) {
    $("themeSettings").hidden = show;
    form.hidden = !show;
    $("arrowTab").setAttribute("aria-pressed", show);
    $("themeTab").setAttribute("aria-pressed", !show);
    $("settings").scrollTop = 0;
  }
  $("arrowTab").onclick = () => showArrows(true);
  $("themeTab").onclick = () => showArrows(false);
  function choose(name) {
    curve = name;
    for (const button of $("routes").children)
      button.setAttribute("aria-pressed", button.value === name);
    fields.radius.disabled = $("radiusRow").hidden =
      !native || curve !== "rounded";
  }
  for (const [name, path] of Object.entries(routes)) {
    const button = document.createElement("button");
    button.type = "button";
    button.value = name;
    button.innerHTML = `<svg aria-hidden="true" width="48" height="26" viewBox="0 0 48 26">
      <path d="${path}" fill="none" stroke="currentColor" stroke-width="2"/>
      <circle cx="3" cy="21" r="2.5" fill="currentColor"/>
      <path d="M39 1L47 5L39 9Z" fill="currentColor" transform="rotate(${name === "straight" ? -21 : 0} 45 5)"/></svg>`;
    button.append(name[0].toUpperCase() + name.slice(1));
    button.onclick = () => choose(name);
    $("routes").append(button);
  }

  // Use Mermaid's zero-based, single-edge linkStyle declarations. Keep other
  // rules (including grouped and default styles) in their original positions.
  const interpolation = {
    straight: "linear",
    smooth: "basis",
    step: "step",
    rounded: "rounded",
  };
  function mermaidRules(lines) {
    const rules = new Map();
    lines.forEach((line, i) => {
      const match = line.match(
        /^(\s*linkStyle\s+(\d+)\s+)(?:interpolate\s+([\w-]+)\s*)?([^;]*?)(;?\s*)$/,
      );
      if (!match) return;
      const [, prefix, index, mode, attrs, suffix] = match;
      rules.set(+index, {
        i,
        prefix,
        mode,
        attrs: attrs.split(/\s*,\s*/).filter(Boolean),
        suffix,
      });
    });
    return rules;
  }
  function mermaidStyle(path, rule) {
    const attr = (key) => path?.closest("[" + key + "]")?.getAttribute(key);
    const dash = attr("stroke-dasharray");
    const color = attr("stroke");
    return {
      curve:
        Object.keys(interpolation).find(
          (k) => interpolation[k] === rule?.mode,
        ) || "auto",
      width: parseFloat(attr("stroke-width")) || 1.8,
      color: /^#[0-9a-f]{6}$/i.test(color) ? color : "#63667d",
      pattern:
        !dash || dash === "none"
          ? "solid"
          : parseFloat(dash) <= 2
            ? "dotted"
            : "dashed",
    };
  }
  function editMermaid(lines, index, changes, reset) {
    const at = latest.tours[0]?.first - 1 || lines.length;
    const rule = mermaidRules(lines.slice(0, at)).get(index);
    if (reset) {
      if (rule) lines.splice(rule.i, 1);
      return;
    }
    const attrs = rule?.attrs || [];
    function set(name, value) {
      const pos = attrs.findIndex((attr) => attr.split(":")[0].trim() === name);
      attrs.splice(
        pos < 0 ? attrs.length : pos,
        pos < 0 ? 0 : 1,
        name + ":" + value,
      );
    }
    if (changes.color) set("stroke", changes.color);
    if (changes.width) set("stroke-width", changes.width + "px");
    if (changes.pattern) {
      set(
        "stroke-dasharray",
        { solid: "none", dashed: "6 5", dotted: "0.1 5" }[changes.pattern],
      );
      set("stroke-linecap", changes.pattern === "dotted" ? "round" : "butt");
    }
    const mode = changes.curve ? interpolation[changes.curve] : rule?.mode;
    const body = [mode && "interpolate " + mode, attrs.join(",")]
      .filter(Boolean)
      .join(" ");
    if (rule) {
      if (body) lines[rule.i] = rule.prefix + body + rule.suffix;
      else lines.splice(rule.i, 1);
    } else if (body) lines.splice(at, 0, "    linkStyle " + index + " " + body);
  }

  function editNative(lines, index, changes, reset) {
    const { line, start, end } = latest.arrows[index];
    const raw = lines[line - 1];
    const options = raw.slice(start, end).trim().split(/\s+/);
    const pairs = new Map();
    for (let i = 0; i + 1 < options.length; i += 2)
      pairs.set(options[i], options[i + 1]);
    for (const [key, value] of Object.entries(changes)) pairs.set(key, value);
    const text = reset
      ? ""
      : [...pairs].map(([k, v]) => " " + k + " " + v).join("");
    lines[line - 1] = raw.slice(0, start) + text + raw.slice(end);
  }
  function read() {
    const style = styles[select.selectedIndex];
    originalCurve = style.curve;
    choose(originalCurve);
    for (const [key, input] of Object.entries(fields)) {
      input.value = style[key] ?? "";
      input.dataset.old = input.value;
    }
  }
  select.onchange = read;
  function saveStyle(reset) {
    const changes = {};
    if (curve !== originalCurve) changes.curve = curve;
    for (const [key, input] of Object.entries(fields))
      if (!input.disabled && input.value !== input.dataset.old)
        changes[key] = input.value;
    if (!reset && !Object.keys(changes).length) return;
    const lines = source.value.split("\n");
    (native ? editNative : editMermaid)(
      lines,
      select.selectedIndex,
      changes,
      reset,
    );
    const updated = lines.join("\n");
    if (updated === source.value) return read();
    source.value = updated;
    record();
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    saveStyle(false);
  };
  $("resetArrow").onclick = () => saveStyle(true);

  return (svg) => {
    native = isNative();
    const edges = latest.scene.edges;
    const lines = source.value.split("\n");
    if (latest.tours.length) lines.splice(latest.tours[0].first - 1);
    const pinned = !native && lines.some((line) => /^\s*%% @place /.test(line));
    const available =
      edges.length && (native ? latest.arrows?.length : !pinned);
    $("placementHint").hidden = !pinned;
    $("stylePicker").hidden = !available;
    if (!available) return showArrows(false);
    const previous = select.selectedIndex;
    select.replaceChildren(
      ...edges.map(([a, b], i) => {
        const label = latest.arrows?.[i]?.label;
        return new Option(
          i +
            1 +
            " · " +
            a +
            (latest.arrows?.[i]?.style.both ? " ↔ " : " → ") +
            b +
            (label ? " · " + label : ""),
          i,
        );
      }),
    );
    if (previous >= 0 && previous < edges.length)
      select.selectedIndex = previous;
    fields.head.disabled = $("headRow").hidden = !native;
    $("routes").querySelector('[value="straight"]').lastChild.textContent =
      native ? "Straight" : "Linear";
    $("arrowHint").textContent = native
      ? "Changes apply only to this connection. Reset restores the diagram defaults and the original arrow type."
      : "Mermaid uses automatic layout for linkStyle. Linear paths can still have bends. Edit the arrowhead in Code. Reset removes this connection’s individual linkStyle rule.";
    if (native) styles = latest.arrows.map((edit) => edit.style);
    else {
      const paths = svg.querySelectorAll(
        "g.edge > path:first-child, svg > path",
      );
      const rules = mermaidRules(lines);
      styles = edges.map((_, i) => mermaidStyle(paths[i], rules.get(i)));
    }
    read();
  };
}
