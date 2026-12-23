"use strict";

// Import text as data. Never execute a project, fetch a reference or contact a service.
function setupImports(studio) {
  const clean = (s, n = 96) =>
    Array.from(
      String(s ?? "")
        .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
        .trim(),
    )
      .slice(0, n)
      .join("") || "Unnamed";
  const q = (value) => JSON.stringify(clean(value));
  const id = (name) =>
    clean(name).replace(/[^\w]/g, "_").replace(/^(\d)/, "_$1");
  const plain = (s) => clean(s).replace(/[";{}<>%:]/g, " ");
  function check(condition, msg) {
    if (!condition) throw Error(msg);
  }
  function limit(n, max = 300) {
    check(
      n <= max,
      "This input is too large. Select a smaller excerpt (up to " +
        max +
        " items).",
    );
  }
  function graph() {
    const nodes = new Map(),
      edges = new Set();
    function node(key, label = key, shape = "box") {
      if (!nodes.has(key)) {
        limit(nodes.size + 1);
        nodes.set(key, { name: "N" + (nodes.size + 1), label, shape });
      }
      return nodes.get(key).name;
    }
    function link(a, b, label = "") {
      const from = node(a),
        to = node(b);
      edges.add(from + " -> " + to + (label ? " " + q(label) : ""));
      limit(edges.size, 800);
    }
    function render() {
      check(
        nodes.size,
        "No supported items found. Check the selected format or try the example.",
      );
      return [
        "kermode flow",
        "layout right",
        "",
        ...[...nodes.values()].map(
          (n) => n.shape + " " + n.name + " " + q(n.label),
        ),
        "",
        ...edges,
      ]
        .join("\n")
        .trim();
    }
    return { node, link, render };
  }
  function xml(text) {
    check(
      !/<!DOCTYPE|<!ENTITY/i.test(text),
      "XML declarations with DTDs or entities are unsupported.",
    );
    const doc = new DOMParser().parseFromString(text, "application/xml");
    check(
      !doc.querySelector("parsererror"),
      "Invalid XML. Check the root element and closing tags.",
    );
    return doc;
  }
  function yaml(text) {
    const all = jsyaml.loadAll(text, undefined, { schema: jsyaml.JSON_SCHEMA });
    return all.filter(Boolean);
  }
  function structure(text, asXml) {
    const g = graph();
    let counter = 0;
    function visit(name, value, parent) {
      const key = ++counter;
      const array = Array.isArray(value);
      const kind = asXml
        ? ""
        : array
          ? " [" + value.length + "]"
          : value === null
            ? " · null"
            : typeof value === "object"
              ? ""
              : " · " + typeof value;
      g.node(key, name + kind);
      if (parent) g.link(parent, key);
      if (asXml) {
        for (const a of value.attributes) {
          const k = ++counter;
          g.node(k, "@" + a.name);
          g.link(key, k);
        }
        for (const child of value.children) visit(child.tagName, child, key);
      } else if (value !== null && typeof value === "object") {
        for (const [k, v] of Object.entries(value))
          visit(array ? "[" + k + "]" : k, v, key);
      }
    }
    if (asXml) {
      const root = xml(text).documentElement;
      visit(root.tagName, root);
    } else visit("root", JSON.parse(text));
    return g.render();
  }
  function sql(text) {
    const tables = new Map(),
      links = new Set();
    const source = text
      .replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, "")
      .replace(/["`\[\]]/g, "");
    function relation(child, parent, field) {
      links.add(id(parent) + " ||--o{ " + id(child) + " : " + id(field));
    }
    // Split column definitions only at top-level commas, preserving decimal(12,2) and keys.
    const re = /\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?([\w.]+)\s*\(/gi;
    let m;
    while ((m = re.exec(source))) {
      const name = id(m[1]);
      let depth = 1,
        start = re.lastIndex,
        i = start;
      const parts = [];
      for (; i < source.length && depth; i++) {
        const c = source[i];
        if (c === "'") {
          const end = source.indexOf("'", i + 1);
          check(end >= 0, "Unclosed SQL string");
          i = end;
          continue;
        }
        if (c === "(") depth++;
        if (c === ")") depth--;
        if (depth === 0 || (depth === 1 && c === ",")) {
          parts.push(source.slice(start, i).trim());
          start = i + 1;
        }
      }
      check(!depth, "Missing closing parenthesis for " + name);
      re.lastIndex = i;
      const fields = [],
        pks = new Set(),
        fks = new Set();
      for (const part of parts) {
        const field = part.replace(/^constraint\s+\S+\s+/i, "");
        const fk = field.match(
          /^foreign\s+key\s*\(([^)]+)\)\s*references\s+([\w.]+)/i,
        );
        const pk = field.match(/^primary\s+key\s*\(([^)]+)\)/i);
        if (fk || pk) {
          const cols = (fk || pk)[1].split(",").map((s) => id(s.trim()));
          cols.forEach((c) => (fk ? fks : pks).add(c));
          if (fk) relation(name, fk[2], cols.join("_"));
          continue;
        }
        if (/^(unique|index|key|check|exclude)\b/i.test(field)) continue;
        const col = field.match(/^(\w+)\s+(\w+)/);
        if (!col) continue;
        fields.push([id(col[2]), id(col[1])]);
        if (/\bprimary\s+key\b/i.test(field)) pks.add(col[1]);
        const ref = field.match(/\breferences\s+([\w.]+)/i);
        if (ref) {
          fks.add(col[1]);
          relation(name, ref[1], col[1]);
        }
      }
      limit(fields.length);
      tables.set(
        name,
        fields.map(
          ([t, c]) =>
            "    " +
            t +
            " " +
            c +
            (pks.has(c) ? " PK" : fks.has(c) ? " FK" : ""),
        ),
      );
    }
    for (const fk of source.matchAll(
      /\balter\s+table\s+([\w.]+)[^;]*?foreign\s+key\s*\(([^)]+)\)\s*references\s+([\w.]+)/gi,
    ))
      relation(fk[1], fk[3], fk[2]);
    check(tables.size, "Expected CREATE TABLE statements.");
    limit(tables.size);
    return [
      "erDiagram",
      ...[...tables].map(([k, f]) =>
        f.length ? "  " + k + " {\n" + f.join("\n") + "\n  }" : "  " + k,
      ),
      ...links,
    ].join("\n");
  }
  function openApi(text) {
    const spec = yaml(text)[0];
    check(spec?.paths, "Expected an OpenAPI or Swagger document with paths.");
    const g = graph(),
      title = spec.info?.title || "API";
    g.node("client", "Client", "pill");
    for (const [path, verbs] of Object.entries(spec.paths)) {
      for (const [method, op] of Object.entries(verbs || {})) {
        if (!/^(get|put|post|delete|patch|head|options|trace)$/i.test(method))
          continue;
        const key = "service:" + (op?.tags?.[0] || title),
          route = method.toUpperCase() + " " + path;
        g.node(key, op?.tags?.[0] || title);
        g.link("client", key);
        g.node(route, route);
        g.link(key, route, op?.operationId || "");
        for (const code of Object.keys(op?.responses || {})) {
          g.node("code" + code, "HTTP " + code, "pill");
          g.link(route, "code" + code);
        }
      }
    }
    const result = g.render();
    check(result.includes(" -> "), "No HTTP operations found in paths.");
    return result;
  }
  function compose(text) {
    const services = yaml(text)[0]?.services;
    check(services, "Expected a Compose services map.");
    const g = graph();
    for (const [name, s] of Object.entries(services)) {
      g.node(
        name,
        name + (s?.image ? " · " + s.image : ""),
        /postgres|mysql|mongo|redis/i.test(s?.image) ? "database" : "box",
      );
    }
    for (const [name, s] of Object.entries(services)) {
      const deps = s?.depends_on || {};
      for (const dep of Array.isArray(deps) ? deps : Object.keys(deps))
        g.link(name, dep, "depends on");
      for (const item of s?.links || [])
        g.link(name, String(item).split(":")[0], "links");
      for (const mount of s?.volumes || []) {
        const volume =
          typeof mount === "string" ? mount.split(":")[0] : mount?.source;
        if (volume && /^[\w.-]+$/.test(volume)) {
          g.node("vol:" + volume, volume, "database");
          g.link(name, "vol:" + volume, "mounts");
        }
      }
    }
    return g.render();
  }
  function kubernetes(text) {
    const input = yaml(text).flatMap((x) => (x.kind === "List" ? x.items : x));
    const rows = input
      .filter((r) => r?.kind && r.metadata?.name)
      .map((r) => ({
        ...r,
        ns: r.metadata.namespace || "default",
        key:
          (r.metadata.namespace || "default") +
          "/" +
          r.kind +
          "/" +
          r.metadata.name,
      }));
    const g = graph();
    for (const r of rows) g.node(r.key, r.kind + " · " + r.metadata.name);
    for (const r of rows) {
      const spec = r.spec || {};
      if (r.kind === "Service" && Object.keys(spec.selector || {}).length) {
        for (const w of rows) {
          const labels =
            w.spec?.template?.metadata?.labels ||
            (w.kind === "Pod" ? w.metadata.labels : null);
          if (
            labels &&
            w.ns === r.ns &&
            Object.entries(spec.selector).every(([k, v]) => labels[k] === v)
          )
            g.link(r.key, w.key, "selects");
        }
      }
      if (r.kind === "Ingress") {
        const backends = [
          spec.defaultBackend,
          ...(spec.rules || []).flatMap((rule) =>
            (rule.http?.paths || []).map((p) => p.backend),
          ),
        ];
        for (const entry of backends) {
          const name = entry?.service?.name || entry?.serviceName;
          if (name) g.link(r.key, r.ns + "/Service/" + name, "routes");
        }
      }
      for (const container of spec.template?.spec?.containers ||
        spec.containers ||
        []) {
        const key = r.key + "/" + container.name;
        g.node(key, container.name + " · " + (container.image || "Container"));
        g.link(r.key, key, "runs");
      }
    }
    return g.render();
  }
  function terraform(text) {
    const g = graph(),
      blocks = new Map();
    const src = text.replace(/\/\*[\s\S]*?\*\/|^\s*(?:#|\/\/).*$/gm, "");
    const re = /\b(resource|data|module)\s+"([\w-]+)"(?:\s+"([\w-]+)")?\s*\{/g;
    let match;
    while ((match = re.exec(src))) {
      let i = re.lastIndex,
        depth = 1,
        quoted = false;
      for (; depth && i < src.length; i++) {
        if (src[i] === "\\" && quoted) {
          i++;
          continue;
        }
        if (src[i] === '"') quoted = !quoted;
        if (!quoted) {
          if (src[i] === "{") depth++;
          if (src[i] === "}") depth--;
        }
      }
      check(!depth, "Unclosed Terraform block");
      const key =
        match[1] === "module"
          ? "module." + match[2]
          : (match[1] === "data" ? "data." : "") + match[2] + "." + match[3];
      g.node(key);
      blocks.set(key, src.slice(re.lastIndex, i - 1));
      re.lastIndex = i;
    }
    for (const [key, body] of blocks)
      for (const ref of body.matchAll(/\b(?:data\.)?[\w-]+\.[\w-]+/g))
        if (ref[0] !== key && blocks.has(ref[0])) g.link(key, ref[0], "uses");
    return g.render();
  }
  function projectName(path) {
    return path
      .split(/[\\/]/)
      .at(-1)
      .replace(/\.(cs|fs|vb)proj$/i, "");
  }
  function solution(text, files) {
    const g = graph(),
      ids = new Map(),
      blocks = [];
    for (const m of text.matchAll(
      /Project\("[^"]+"\)\s*=\s*"([^"]+)",\s*"([^"]+\.\w+proj)",\s*"([^"]+)"([\s\S]*?)EndProject\b/gi,
    )) {
      const name = projectName(m[2]);
      ids.set(m[3].toLowerCase(), name);
      g.node(name, m[1]);
      blocks.push([name, m[4]]);
    }
    for (const [name, body] of blocks)
      for (const ref of body.matchAll(/(\{[\da-f-]+\})\s*=/gi)) {
        const target = ids.get(ref[1].toLowerCase());
        if (target) g.link(name, target);
      }
    for (const file of files) {
      if (!/^\s*(?:<\?xml[^>]+>\s*)?<(?:Project|Solution)\b/i.test(file.text))
        continue;
      const doc = xml(file.text);
      if (doc.documentElement.localName === "Solution") {
        for (const project of doc.querySelectorAll("Project[Path]"))
          g.node(projectName(project.getAttribute("Path")));
      } else {
        const name = projectName(file.name || "Application");
        g.node(name);
        for (const ref of doc.querySelectorAll("ProjectReference[Include]"))
          g.link(name, projectName(ref.getAttribute("Include")));
      }
    }
    return g.render();
  }
  function java(text) {
    const src = text.replace(
      /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"/g,
      " ",
    );
    const classes = [
      ...src.matchAll(/\b(class|interface|enum|record)\s+(\w+)([^{;]*)\{/g),
    ];
    check(classes.length, "No Java class, record, enum or interface found.");
    limit(classes.length);
    const output = new Set(["classDiagram"]);
    for (const [i, m] of classes.entries()) {
      const name = id(m[2]);
      output.add("  class " + name);
      const body = src.slice(m.index + m[0].length, classes[i + 1]?.index);
      const parents = new Set();
      for (const clause of m[3]
        .replace(/<[^>]*>/g, "")
        .matchAll(/\b(extends|implements)\s+(.+?)(?=implements\b|$)/gs)) {
        for (const p of clause[2].split(",")) {
          const parent = id(p.trim().split(".").at(-1));
          parents.add(parent);
          output.add(
            "  " +
              parent +
              (clause[1] === "extends" ? " <|-- " : " <|.. ") +
              name,
          );
        }
      }
      for (const [, , other] of classes)
        if (
          other !== name &&
          !parents.has(other) &&
          new RegExp("\\b" + other + "\\b").test(body)
        )
          output.add("  " + name + " --> " + id(other));
    }
    return [...output].join("\n");
  }
  function har(text) {
    const entries = JSON.parse(text)?.log?.entries;
    check(entries?.length, "Expected a HAR file with log.entries.");
    limit(entries.length);
    const lines = ["sequenceDiagram", "  autonumber", "  participant Client"],
      hosts = new Map();
    for (const e of entries) {
      const url = new URL(e.request.url);
      if (!hosts.has(url.host)) {
        hosts.set(url.host, "S" + hosts.size);
        lines.push(
          "  participant " + hosts.get(url.host) + " as " + plain(url.host),
        );
      }
      const host = hosts.get(url.host);
      lines.push(
        "  Client->>" +
          host +
          ": " +
          plain(e.request.method) +
          " " +
          plain(url.pathname),
      );
      lines.push(
        "  " +
          host +
          "-->>Client: HTTP " +
          Number(e.response?.status || 0) +
          " · " +
          Math.round(Number(e.time || 0)) +
          " ms",
      );
    }
    return lines.join("\n");
  }
  function trace(text) {
    const root = JSON.parse(text),
      spans = [];
    for (const resource of root.resourceSpans || []) {
      const service = resource.resource?.attributes?.find(
        (a) => a.key === "service.name",
      )?.value?.stringValue;
      for (const group of resource.scopeSpans ||
        resource.instrumentationLibrarySpans ||
        [])
        for (const span of group.spans || [])
          spans.push({ ...span, service: service || span.name });
    }
    if (!spans.length)
      for (const span of root.spans || (Array.isArray(root) ? root : []))
        spans.push({
          ...span,
          service: span.serviceName || span.service?.name || span.name,
        });
    check(spans.length, "Expected OTLP JSON resourceSpans or a spans array.");
    limit(spans.length, 150);
    spans.sort(
      (a, b) =>
        Number(a.startTimeUnixNano || 0) - Number(b.startTimeUnixNano || 0),
    );
    const g = graph(),
      byId = new Map(),
      groups = new Map();
    for (const s of spans) {
      check(s.name && s.spanId, "Every span needs a name and spanId.");
      const key = (s.traceId || "trace") + "/";
      byId.set(key + s.spanId, s.service);
      g.node(s.service);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s);
    }
    const tours = [];
    for (const [key, items] of groups) {
      tours.push("walkthrough " + q("Trace " + key.slice(0, -1)) + " {");
      for (const s of items) {
        const from = byId.get(key + s.parentSpanId);
        const ms =
          Math.round(
            (Number(s.endTimeUnixNano) - Number(s.startTimeUnixNano)) / 1e6,
          ) ||
          Number(s.durationMs) ||
          0;
        const error = [2, "STATUS_CODE_ERROR", "ERROR"].includes(
          s.status?.code,
        );
        const a = from && from !== s.service;
        if (a) g.link(from, s.service);
        const cue = a
          ? "flow " + g.node(from) + " -> " + g.node(s.service)
          : "pulse " + g.node(s.service);
        const state = {
          traceId: s.traceId || "trace",
          variables: { span: s.spanId, latency: ms + " ms" },
          status: error ? "error" : "ok",
          payload: { operation: clean(s.name), service: clean(s.service) },
        };
        tours.push(
          "  step " + q(s.name) + " {",
          "    description " +
            q(s.service + " · " + ms + " ms" + (error ? " · Error" : "")),
          "    ```scene",
          "    " + JSON.stringify(state),
          "    ```",
          "    " +
            cue +
            " duration " +
            Math.min(8000, Math.max(900, ms)) +
            "ms" +
            (error ? " color #d13c59" : ""),
          "  }",
        );
      }
      tours.push("}");
    }
    return g.render() + "\n\n" + tours.join("\n");
  }
  function git(text) {
    const g = graph();
    const commits = text
      .split(/\r?\n/)
      .map((l) => l.match(/^([0-9a-f]{4,64})\s*[\t|]([a-f0-9 ]*)[\t|](.+)$/i))
      .filter(Boolean);
    check(
      commits.length,
      'Paste git log --all --pretty=format:"%h|%p|%s" output.',
    );
    limit(commits.length);
    for (const [, hash, , subject] of commits)
      g.node(hash, hash + " · " + subject, "pill");
    for (const [, hash, parents] of commits)
      for (const parent of parents.trim().split(/\s+/))
        if (parent) g.link(parent, hash);
    return g.render();
  }
  function logs(text) {
    const rows = text.split(/\r?\n/).filter((s) => s.trim());
    limit(rows.length, 150);
    return [
      "timeline",
      "  title Application events",
      ...rows.map((line, i) => {
        let time, message;
        if (line.trimStart().startsWith("{")) {
          const event = JSON.parse(line);
          time = event.timestamp || event.time || event["@timestamp"];
          message = [event.level, event.message || event.msg]
            .filter(Boolean)
            .join(" ");
        } else {
          const m = line.match(
            /^\[?((?:\d{4}-\d\d-\d\d[T ])?\d\d:\d\d:\d\d[.\dZ+-]*)\]?\s*(.*)/,
          );
          time = m?.[1];
          message = m?.[2] || line;
        }
        return (
          "  " +
          plain(time || "Event " + (i + 1)).replaceAll(" ", "-") +
          " : " +
          plain(message)
        );
      }),
    ].join("\n");
  }
  const formats = [
    [
      "SQL DDL",
      "CREATE TABLE and foreign keys. Relationships use one-to-many notation.",
      sql,
      "CREATE TABLE users (id INT PRIMARY KEY, email VARCHAR(80));\nCREATE TABLE orders (id INT PRIMARY KEY, user_id INT REFERENCES users(id), total DECIMAL(12,2));",
    ],
    [
      "OpenAPI / Swagger",
      "JSON or YAML paths, service tags and responses.",
      openApi,
      "openapi: 3.0.0\ninfo: {title: Shop}\npaths:\n  /orders:\n    get:\n      operationId: listOrders\n      responses:\n        '200': {description: OK}\n        '401': {description: Unauthorized}",
    ],
    [
      "JSON structure",
      "Show keys, arrays and types without their values.",
      (s) => structure(s, false),
      '{"order":{"id":23,"items":[{"sku":"a","quantity":2}]}}',
    ],
    [
      "XML structure",
      "Map elements and attributes without their values.",
      (s) => structure(s, true),
      '<order id="123"><item><sku>A</sku></item></order>',
    ],
    [
      "Docker Compose",
      "Service dependencies, links and named volumes.",
      compose,
      "services:\n  api:\n    depends_on: [db]\n  db:\n    image: postgres:16\n    volumes: [data:/data]",
    ],
    [
      "Kubernetes",
      "YAML or JSON manifests. Match service selectors and ingress routes.",
      kubernetes,
      "kind: Service\nmetadata: {name: shop}\nspec:\n  selector: {app: shop}\n---\nkind: Deployment\nmetadata: {name: shop-api}\nspec:\n  template:\n    metadata:\n      labels: {app: shop}\n    spec:\n      containers: [{name: api, image: store:v1}]",
    ],
    [
      "Terraform",
      "Resources, modules, data sources and direct HCL references.",
      terraform,
      'resource "aws_vpc" "main" {}\nresource "aws_subnet" "api" {\n  vpc_id = aws_vpc.main.id\n}',
    ],
    [
      "C# solution",
      "Choose .sln or .slnx and the project files together to include ProjectReference edges.",
      solution,
      '<Project Sdk="Microsoft.NET.Sdk">\n  <ItemGroup><ProjectReference Include="../Store/Store.csproj" /></ItemGroup>\n</Project>',
    ],
    [
      "Java",
      "Type declarations, inheritance, interfaces and references between selected classes.",
      java,
      "interface Store {}\nclass SqlStore implements Store {}\nclass Service { private Store store; }",
    ],
    [
      "HAR",
      "HTTP sequence. Only method, host, path, status and time are used. Review paths before sharing.",
      har,
      '{"log":{"entries":[{"request":{"url":"https://api.example.org/orders","method":"GET"},"response":{"status":200},"time":42}]}}',
    ],
    [
      "OpenTelemetry",
      "OTLP JSON or spans array. Replay in start order, one scenario per trace, with scaled playback durations.",
      trace,
      '{"spans":[{"traceId":"t1","spanId":"01","name":"Submit order","serviceName":"Web","durationMs":560},{"traceId":"t1","spanId":"02","parentSpanId":"01","name":"Save","serviceName":"API","durationMs":520,"status":{"code":2}}]}',
    ],
    [
      "Git history",
      'Paste output of git log --all --pretty=format:"%h|%p|%s" to visualize parents, branches and merges.',
      git,
      "ab45|bcde 3edf|Merge\nbcde|ac12|Fix\n3edf|ac12|Feature\nac12||Initial",
    ],
    [
      "Application logs",
      "Timestamped lines or JSON Lines. Remove sensitive messages first.",
      logs,
      "08:20:10 INFO Starting\n08:20:14 INFO Connected\n08:21:01 ERROR Timeout",
    ],
  ];
  const dialog = $("importDialog"),
    type = $("importType"),
    area = $("importInput"),
    output = $("generated"),
    message = $("importMessage"),
    accept = $("acceptImport");
  let files = [],
    generation = 0;
  formats.forEach(([title], i) => type.add(new Option(title, i)));
  function status(text, bad = false) {
    message.textContent = text;
    message.classList.toggle("bad", bad);
  }
  function reset() {
    generation++;
    status("");
    output.hidden = true;
    output.value = "";
    accept.disabled = true;
    $("formatHint").textContent = formats[type.selectedIndex][1];
  }
  type.onchange = reset;
  area.oninput = () => {
    files = [];
    $("importFiles").value = "";
    reset();
  };
  output.oninput = () => {
    generation++;
    accept.disabled = !output.value.trim();
    status("Edited source will be checked before opening.");
  };
  $("import").onclick = () => dialog.showModal();
  $("dismissImport").onclick = () => dialog.close();
  $("sampleData").onclick = () => {
    area.value = formats[type.selectedIndex][3];
    area.oninput();
  };
  $("importFiles").onchange = async (e) => {
    reset();
    files = [];
    area.value = "";
    const token = generation;
    try {
      const selected = [...e.target.files];
      check(
        selected.reduce((n, f) => n + f.size, 0) <= 5 * 1024 * 1024,
        "Choose up to 5 MiB of input.",
      );
      const loaded = await Promise.all(
        selected.map(async (f) => ({ name: f.name, text: await f.text() })),
      );
      if (token !== generation) return;
      files = loaded;
      area.value = files.map((f) => f.text).join("\n");
    } catch (err) {
      status(err.message, true);
    }
  };
  async function validate(open) {
    const token = ++generation;
    accept.disabled = true;
    try {
      if (!open) {
        check(area.value.trim(), "Select files or paste input first.");
        check(area.value.length <= 5 * 1024 * 1024, "Choose a smaller input.");
        let data = area.value;
        const [name, , generate] = formats[type.selectedIndex];
        if (name === "Kubernetes" && files.length > 1)
          data = files.map((f) => f.text).join("\n---\n");
        output.value = generate(
          data,
          files.length ? files : [{ name: "Application", text: data }],
        );
        output.hidden = false;
      }
      status("Checking diagram…");
      const result = await (await request(undefined, output.value)).json();
      if (token !== generation) return;
      status(
        "Valid " +
          result.kind +
          " · Review before sharing. " +
          result.warnings.join(" "),
      );
      accept.disabled = false;
      if (open) {
        dialog.close();
        studio.open(
          files[0]?.name.split(".")[0] || formats[type.selectedIndex][0],
          output.value,
        );
        area.value = "";
        area.oninput();
      }
    } catch (err) {
      if (token === generation) status(err.message, true);
    }
  }
  $("generate").onclick = () => {
    reset();
    validate(false);
  };
  accept.onclick = () => validate(true);
  reset();
}
