const { chromium, webkit, firefox } = require("playwright");
const assert = require("node:assert/strict");
const url = process.env.KERMODE_URL || "http://127.0.0.1:4317";
const example = require("../ui/kermode.json")["Groups and layers"];
const tour = `
walkthrough "Explore" {
  step "Overview" {
    hide storage duration 1s
    highlight services duration 1s
  }
  step "Read" {
    show storage duration 1s
    flow auth -> users duration 1s
  }
  step "Services" {
    zoom identity duration 1s
    flow auth -> token duration 1s
  }
}`;
(async () => {
  for (const engine of process.env.QUICK
    ? [chromium]
    : [chromium, webkit, firefox]) {
    const browser = await engine.launch();
    const p = await browser.newPage({ viewport: { width: 1280, height: 825 } });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(5000);
    const ready = () =>
      p.waitForFunction(
        () => document.querySelector("#live").textContent === "Live",
      );
    const source = () => p.inputValue("#source");
    const set = async (s) => {
      await p.fill("#source", s);
      await ready();
    };
    const click = async (selector) => {
      await p.click(selector);
      await ready();
    };
    const render = async (source, format, step) => {
      const r = await p.request.post(url + "/render", {
        data: { source, theme: "bloom", format, step },
      });
      if (!r.ok()) throw Error(await r.text());
      return format ? r.text() : r.json();
    };
    try {
      await p.goto(url + "/editor");
      await ready();
      await set(example);
      await click("#fit");
      const nodes = async () => (await render(await source())).scene.nodes;
      const initial = await nodes();
      const before =
        example +
        "\nplace auth " +
        (initial.auth[0] + 14) +
        " " +
        initial.auth[1] +
        " // pinned";
      await set(before);
      const original = await nodes();
      const header = p.locator('#hitMap rect[data-node="services"]');
      const r = await header.boundingBox();
      await p.mouse.move(r.x + 60, r.y + r.height / 2);
      await p.mouse.down();
      await p.mouse.move(r.x + 112, r.y + r.height / 2 + 20, { steps: 5 });
      await p.waitForSelector('.dragCopy g[data-id="auth"]');
      await p.mouse.up();
      await ready();
      const moved = await nodes();
      assert.match(await source(), /place services /);
      assert.match(await source(), /place auth .+ \/\/ pinned/);
      for (const axis of [0, 1]) {
        const delta = moved.services[axis] - original.services[axis];
        assert(delta > 8);
        for (const id of ["identity", "auth", "token"])
          assert(Math.abs(moved[id][axis] - original[id][axis] - delta) < 0.02);
      }
      await click("#undo");
      assert.equal(await source(), before);
      await click('#hitMap [aria-label="Collapse Identity"]');
      assert.match(await source(), /collapse identity/);
      assert.equal(await p.locator('[data-node="auth"]').count(), 0);
      assert.equal(await p.locator("#hitMap path").count(), 3);
      await click("#containers");
      await click('#containerMenu button[title="Expand Identity"]');
      await click('#containerMenu button[title="Hide Data"]');
      assert.match(await source(), /hide storage/);
      assert.equal((await nodes()).users, undefined);
      await click('#containerMenu button[title="Show Data"]');
      assert.equal(await source(), before);
      await click("#containers");
      await set("kermode\ngroup g {\nbox a\n}\nhide g");
      await click("#containers");
      await click('#containerMenu button[title="Show g"]');
      assert((await nodes()).a);
      await click("#containers");
      await set(example + tour);
      const seek = async (t) =>
        p.locator('#player input[type="range"]').evaluate((el, t) => {
          el.value = t;
          el.dispatchEvent(new Event("input"));
        }, t);
      const users = p.locator('#player g[data-id="users"]');
      await seek(1500);
      assert(!(await users.isVisible()));
      assert.equal(
        await p
          .locator('#player g[data-id="auth"]')
          .evaluate((el) => el.style.opacity),
        "1",
      );
      await seek(3200);
      assert(await users.isVisible());
      await seek(500);
      assert(!(await users.isVisible()));
      await click("#containers");
      await click('#containerMenu button[title="Collapse Identity"]');
      const collapsed = await source();
      assert(
        collapsed.indexOf("collapse identity") <
          collapsed.indexOf("walkthrough"),
      );
      const data = await render(collapsed);
      assert.equal(data.tours[0].events.at(-1).action, "pulse");
      assert.equal(data.tours[0].events.at(-1).from, "identity");
      assert.equal(data.tours[0].events[3].from, "identity");
      const animated = await render(collapsed, "animated");
      assert.match(
        animated,
        /<g data-owner="storage"><set attributeName="opacity" to="0" begin="0ms" dur="2000ms"/,
      );
      const frozen = await render(collapsed, "svg", 0);
      assert.match(frozen, /<g opacity="0"><g data-id="storage"/);
      assert.match(
        await render(collapsed, "svg", 1),
        /<g data-owner="storage"><g data-id="storage"/,
      );
      // Replay the actual exported files without the server or editor.
      const html = await render(collapsed, "html");
      const offline = await browser.newPage();
      offline.on("pageerror", (e) => errors.push(e.message));
      await offline.context().setOffline(true);
      await offline.setContent(animated);
      const visibility = await offline.locator("svg").evaluate((svg) => {
        svg.pauseAnimations();
        const storage = svg.querySelector('g[data-id="storage"]').parentElement;
        return [0.5, 3.2, 1].map((t) => {
          svg.setCurrentTime(t);
          return getComputedStyle(storage).opacity;
        });
      });
      assert.deepEqual(visibility, ["0", "1", "0"]);
      await offline.setContent(html);
      const saved = offline.locator('g[data-id="users"]');
      for (const t of [500, 3200, 1000]) {
        await offline.locator('input[type="range"]').evaluate((el, time) => {
          el.value = time;
          el.dispatchEvent(new Event("input"));
        }, t);
        assert.equal(await saved.isVisible(), t >= 2000);
      }
      await offline.close();
      assert.deepEqual(errors, []);
      console.log(
        engine.name(),
        "groups, dragging, folding, visibility, playback and exports passed",
      );
    } finally {
      await browser.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
