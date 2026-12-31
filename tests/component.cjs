const { test } = require("node:test");
const { JSDOM } = require("jsdom");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const dist = __dirname + "/../frontend/dist/";
async function wait(check) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.ok(check());
}
test("login, retry, undo, swipe, settings, logout and offline draft", async (t) => {
  const dom = new JSDOM('<div id="root"></div>', {
    url: "https://example.test",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const w = dom.window;
  w.HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  t.after(() => w.close());
  w.matchMedia = () => ({
    matches: true,
    addListener() {},
    addEventListener() {},
    removeEventListener() {},
  });
  w.AbortSignal = AbortSignal;
  w.crypto.randomUUID = require("node:crypto").randomUUID;
  let effect = "instant";
  let logged = false,
    submitted = false,
    done = false,
    attempts = [];
  w.fetch = async (path, opts) => {
    let status = 200,
      result = true;
    if (path === "/api/login") logged = true;
    if (path === "/api/setup") result = { available: false };
    else if (!logged) status = 401;
    else if (path === "/api/logout") logged = false;
    else if (path === "/api/preferences") {
      if (opts.method === "PUT") effect = JSON.parse(opts.body).effect;
      result = { effect, username: "tester" };
    } else if (opts.method === "GET")
      result = submitted
        ? [
            {
              id: "1",
              title: "Study",
              created_at: new Date().toISOString(),
              completed_at: done ? new Date().toISOString() : null,
            },
          ]
        : [];
    else if (path === "/api/tasks") {
      attempts.push(JSON.parse(opts.body).request_id);
      if (attempts.length === 1) {
        status = 503;
        result = { error: "Unavailable" };
      } else submitted = true;
    } else if (path.endsWith("/complete")) done = true;
    else if (path.endsWith("/restore")) done = false;
    return Response.json(result, { status });
  };
  const $ = (sel) => w.document.querySelector(sel);
  w.eval(
    fs.readFileSync(
      dist +
        "assets/" +
        fs.readdirSync(dist + "assets").find((s) => s.endsWith(".js")),
      "utf8",
    ),
  );
  await wait(() => $(".login"));
  $(".login").dispatchEvent(
    new w.Event("submit", { bubbles: true, cancelable: true }),
  );
  await wait(() => $(".composer"));
  const area = $("textarea");
  Object.getOwnPropertyDescriptor(
    w.HTMLTextAreaElement.prototype,
    "value",
  ).set.call(area, "Study");
  area.dispatchEvent(new w.Event("input", { bubbles: true }));
  await wait(() => !$(".composer button").disabled);
  $(".composer button").click();
  await wait(() => $("[role=alert]"));
  assert.equal(area.value, "Study");
  $(".composer button").click();
  await wait(() => $("li"));
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0], attempts[1]);
  $(".number").click();
  await wait(() => done && !$("li"));
  $("aside button").click();
  await wait(() => !done && $("li"));
  const row = $(".title");
  row.setPointerCapture = () => {};
  function pointer(type, x, y) {
    const evt = new w.MouseEvent(type, {
      bubbles: true,
      clientX: x,
      clientY: y,
    });
    Object.assign(evt, { pointerId: 1, isPrimary: true });
    row.dispatchEvent(evt);
  }
  pointer("pointerdown", 0, 0);
  pointer("pointerup", 20, 1);
  pointer("pointerdown", 0, 0);
  pointer("pointermove", 25, 42);
  pointer("pointerup", 140, 0);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(done, false);
  pointer("pointerdown", 0, 0);
  for (let x = 20; x <= 160; x += 20) pointer("pointermove", x, 2);
  await wait(() => $(".number").textContent === "✓");
  pointer("pointerup", 160, 2);
  await wait(() => done && !$("li"));
  $("nav button:nth-child(2)").click();
  await wait(() => $("li small"));
  $(".number").click();
  await wait(() => !done && !$("li"));
  $("nav button:first-child").click();
  await wait(() => $("li"));
  w.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  $(".more").click();
  assert.equal($("dialog[open] textarea").value, "Study");
  $("dialog[open]").close();
  $('button[aria-label="Settings"]').click();
  assert.equal($(".account-name").textContent, "Signed in as tester");
  const select = $("dialog[open] select");
  select.value = "fade";
  select.dispatchEvent(new w.Event("change", { bubbles: true }));
  await wait(
    () => effect === "fade" && select.value === "fade" && !select.disabled,
  );
  $("dialog[open] > button:last-child").click();
  await wait(() => !logged && $(".login"));
  assert.equal($(".title"), null);
  $(".login").dispatchEvent(
    new w.Event("submit", { bubbles: true, cancelable: true }),
  );
  await wait(() => $(".composer"));
  assert.equal($("select").value, "fade");
  Object.defineProperty(w.navigator, "onLine", {
    configurable: true,
    value: false,
  });
  w.dispatchEvent(new w.Event("offline"));
  await wait(() => $("aside[role=alert]"));
  const draft = $(".composer textarea");
  Object.getOwnPropertyDescriptor(
    w.HTMLTextAreaElement.prototype,
    "value",
  ).set.call(draft, "offline draft");
  draft.dispatchEvent(new w.Event("input", { bubbles: true }));
  await wait(() => $(".composer button").disabled);
  Object.defineProperty(w.navigator, "onLine", { value: true });
  w.dispatchEvent(new w.Event("online"));
  await wait(() => !$(".composer button").disabled);
  assert.equal(draft.value, "offline draft");
});

test("service worker only handles public shell and static assets", async () => {
  const listeners = {};
  const self = {
    skipWaiting: async () => {},
    addEventListener(name, fn) {
      listeners[name] = fn;
    },
  };
  const origin = "https://example.test";
  let cached = [];
  const caches = {
    open: async () => ({
      addAll: async (urls) => {
        cached = [...urls];
      },
      match: async () => true,
    }),
  };
  require("node:vm").runInNewContext(fs.readFileSync(dist + "sw.js", "utf8"), {
    URL,
    self,
    caches,
    location: { origin },
  });
  let install;
  listeners.install({
    waitUntil(p) {
      install = p;
    },
  });
  await install;
  assert.ok(cached.includes("/"));
  for (const url of cached) {
    assert.ok(!url.startsWith("/api"));
    assert.ok(
      fs.existsSync(dist + (url === "/" ? "index.html" : url.slice(1))),
    );
  }
  for (const [url, method, expected] of [
    ["/api/tasks", "GET", false],
    ["/api/habits", "GET", false],
    ["/api/login", "POST", false],
    ["/api/preferences", "GET", false],
    ["/", "POST", false],
    ["/", "GET", true],
    ["https://other.test/", "GET", false],
  ]) {
    let handled = false;
    listeners.fetch({
      request: { url: new URL(url, origin).href, method },
      respondWith() {
        handled = true;
      },
    });
    assert.equal(handled, expected);
  }
});
