const { test, expect } = require("@playwright/test");
const base = "http://localhost:18088";
async function login(page) {
  await page.goto(base);
  await page.getByLabel("Username").fill("testuser");
  await page.getByLabel("Password").fill(process.env.TEST_PASSWORD);
  await page.getByText("Sign in").click();
  await expect(page.getByLabel("New task")).toBeVisible();
}
async function add(page, title) {
  const area = page.getByLabel("New task");
  await area.fill(title);
  await area.press("Enter");
  await expect(page.locator(".title").filter({ hasText: title })).toBeVisible();
}
test("first visit creates the owner, signs in and closes setup", async ({
  page,
}, info) => {
  await page.goto(base);
  const create = page.getByRole("button", { name: "Create account" });
  await expect(create).toBeVisible();
  await page.screenshot({ path: info.outputPath("setup.png") });
  await page.getByLabel("Username").fill("testuser");
  await page.getByLabel("Password").fill("short");
  await create.click();
  await expect(page.getByRole("alert")).toContainText("12");
  await page.getByLabel("Password").fill(process.env.TEST_PASSWORD);
  await create.click();
  await expect(page.getByLabel("New task")).toBeVisible();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.locator(".account-name")).toHaveText(
    "Signed in as testuser",
  );
  await page.getByText("Sign out").click();
  await expect(page.getByText("Sign in")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(create).toHaveCount(0);
  const retry = await page.request.post(base + "/api/setup", {
    headers: { Origin: base, "X-Execute": "1" },
    data: { username: "another", password: process.env.TEST_PASSWORD },
  });
  expect(retry.status()).toBe(409);
});
test("desktop lifecycle and second session", async ({
  page,
  browser,
}, info) => {
  await login(page);
  const other = await browser.newPage();
  await login(other);
  await other.getByLabel("New task").fill("Keep this draft");
  await add(page, "Review vocabulary");
  await add(page, "Practice quantitative comparisons");
  await add(page, "Read an essay");
  await page.screenshot({ path: info.outputPath("desktop.png") });
  const options = () => page.getByLabel("Options for task 1").click();
  await options();
  await page
    .getByRole("dialog")
    .getByLabel("Edit title")
    .fill("Review flashcards");
  await page.getByRole("button", { name: "Save title" }).click();
  await expect(page.locator(".title").first()).toHaveText("Review flashcards");
  await options();
  await page.getByRole("button", { name: "Move down" }).click();
  await expect(page.locator(".title").nth(1)).toHaveText("Review flashcards");
  await other.getByRole("button", { name: "Refresh tasks" }).click();
  await expect(other.locator("li")).toHaveCount(3, { timeout: 10000 });
  await expect(other.locator(".title").nth(1)).toHaveText("Review flashcards", {
    timeout: 10000,
  });
  await expect(other.getByLabel("New task")).toHaveValue("Keep this draft");
  await other.close();
  await page.getByLabel("complete task 1").click();
  await expect(page.locator("li")).toHaveCount(2);
  await page.getByText("Undo").click();
  await expect(page.locator("li")).toHaveCount(3);
  await page.getByLabel("complete task 1").click();
  await expect(page.locator("li")).toHaveCount(2);
  await page.getByRole("button", { name: /Completed/ }).click();
  await page.getByLabel("restore task 1").click();
  await expect(page.locator("li")).toHaveCount(0);
  await page.getByRole("button", { name: /Active/ }).click();
  await expect(page.locator("li")).toHaveCount(3);
  await page.getByLabel("Search", { exact: true }).click();
  await page.getByLabel("Search tasks").fill("essay");
  await expect(page.locator("li")).toHaveCount(1);
  await page.getByLabel("Search tasks").press("Escape");
  await expect(page.locator("li")).toHaveCount(3);
  await options();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.locator("li")).toHaveCount(2);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator("select").selectOption("fade");
  await expect(page.locator("select")).toHaveValue("fade");
  await expect(page.locator("select")).toBeEnabled();
  await page.reload();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.locator("select")).toHaveValue("fade");
  await expect(page.locator("select")).toBeEnabled();
  await expect(page.locator(".account-name")).toHaveText(
    "Signed in as testuser",
  );
  await page.getByText("Sign out").click();
  await expect(page.getByText("Sign in")).toBeVisible();
  expect((await page.request.get(base + "/api/tasks")).status()).toBe(401);
});
test("touch, long text, reduced motion and offline draft", async ({
  browser,
}, info) => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  await login(page);
  await add(page, "x".repeat(240));
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page.screenshot({
    path: info.outputPath("mobile.png"),
    fullPage: true,
  });
  const cdp = await page.context().newCDPSession(page);
  const item = page.locator(".title").first();
  const number = page.locator(".number").first();
  await expect(number).toBeEnabled();
  await item.scrollIntoViewIfNeeded();
  const count = await page.locator("li").count();
  await page.evaluate(() => {
    window.pointerLog = [];
    for (const type of [
      "pointerdown",
      "pointermove",
      "pointercancel",
      "pointerup",
    ]) {
      document.addEventListener(
        type,
        (e) =>
          window.pointerLog.push([
            type,
            e.target.tagName,
            e.target.className,
            e.clientX,
            e.clientY,
            e.isPrimary,
          ]),
        true,
      );
    }
  });
  async function swipe(distance, armed) {
    const box = await item.boundingBox();
    const touch = (type, dx = 0) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints:
          type === "touchEnd"
            ? []
            : [{ x: box.x + 40 + dx, y: box.y + 21, id: 1 }],
      });
    await touch("touchStart");
    try {
      for (let step = 1; step <= 8; step++) {
        await touch("touchMove", (distance * step) / 8);
        await page.evaluate(
          () =>
            new Promise((resolve) => requestAnimationFrame(() => resolve())),
        );
      }
      await expect(number).toHaveText(armed ? "✓" : "1.");
      expect((await item.boundingBox()).x).toBeCloseTo(box.x);
    } finally {
      await touch("touchEnd");
    }
  }
  try {
    await swipe(15, false);
    await expect(page.locator("li")).toHaveCount(count);
    const completion = page.waitForResponse(
      (r) => r.url().endsWith("/complete") && r.request().method() === "PATCH",
      { timeout: 10000 },
    );
    const [, response] = await Promise.all([swipe(185, true), completion]);
    expect(response.status()).toBe(200);
    await expect(page.locator("li")).toHaveCount(count - 1);
  } catch (error) {
    console.error(
      "Touch event trace",
      await page.evaluate(() => window.pointerLog),
    );
    throw error;
  }
  await page.context().setOffline(true);
  await expect(page.getByRole("alert")).toContainText("Offline");
  await page.getByLabel("New task").fill("unsaved");
  await page.context().setOffline(false);
  await expect(page.getByLabel("New task")).toHaveValue("unsaved");
  await page.close();
});

test("campfire previews, persists and burns wrapped text", async ({
  browser,
}, info) => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: "no-preference",
  });
  await login(page);
  const settings = page.getByRole("button", { name: "Settings" });
  await settings.click();
  const select = page.getByLabel("Completion effect");
  await select.selectOption("fire");
  await expect(select).toHaveValue("fire");
  await expect(select).toBeEnabled();
  await page.reload();
  await settings.click();
  await expect(select).toHaveValue("fire");
  const preview = page.getByRole("button", { name: "Preview effect" });
  await preview.click();
  await expect(page.locator(".preview canvas")).toBeVisible();
  await expect(preview).toBeEnabled();
  await page.keyboard.press("Escape");
  const title = "Review vocabulary and finish the timed practice set";
  await add(page, title);
  const row = page.locator("li").filter({ hasText: title });
  await row.locator(".number").click();
  const canvas = row.locator("canvas");
  await expect(canvas).toBeVisible();
  await page.waitForFunction(() => {
    const canvas = document.querySelector(".title canvas");
    if (!canvas) return false;
    const { data } = canvas
      .getContext("2d")
      .getImageData(0, 0, canvas.width, canvas.height);
    let bright = 0;
    for (let i = 0; i < data.length; i += 4)
      if (data[i] > 150 && data[i + 1] > 60) bright++;
    return bright > 900;
  });
  // An isolated stacking context prevents screen blending from hiding
  // opaque black pixels. Verify the canvas itself carries transparency.
  await page.addStyleTag({
    content: "body{background:#53688c}li{isolation:isolate}",
  });
  const darkPixels = await canvas.evaluate((c) => {
    const { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 100 && Math.max(data[i], data[i + 1], data[i + 2]) < 32)
        dark++;
    }
    return dark;
  });
  expect(darkPixels).toBe(0);
  await page.screenshot({ path: info.outputPath("campfire.png") });
  await expect(row).toHaveCount(0);
  await page.close();
});

test("habit task completion, heatmap and undo", async ({page}) => {
  await login(page);
  const habits = page.getByRole("button", {name:"Habits",exact:true});
  await habits.click();
  await page.getByText("+ New habit").click();
  await page.locator('input[name="title"]').fill("Read ten pages");
  await page.getByText("Save habit").click();
  const article = page.locator(".habits article").filter({hasText:"Read ten pages"});
  await expect(article.locator('[data-status="Due"]')).toHaveCount(1);
  await page.setViewportSize({width:360,height:740});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await article.locator('[data-status="Due"]').click();
  await expect(article.locator("[aria-live]")).toContainText("Due");
  await page.getByLabel("Previous month").click();
  await expect(article.locator('[data-status="Due"]')).toHaveCount(0);
  await page.getByLabel("Next month").click();
  await page.getByRole("button",{name:/Active/}).click();
  await page.locator("li").filter({hasText:"Read ten pages"}).locator(".number").click();
  await expect(page.getByText("Undo")).toBeVisible();
  await habits.click();
  await expect(article.locator('[data-status="Completed"]')).toHaveCount(1);
  await expect(article).toContainText("100% completed");
  await page.getByText("Undo").click();
  await expect(article.locator('[data-status="Due"]')).toHaveCount(1);
  await article.getByText("Pause").click();
  await expect(article.getByText("Resume")).toBeVisible();
  page.once("dialog", dialog=>dialog.accept());
  await article.getByText("Delete").click();
  await expect(article).toHaveCount(0);
});

test("open signup creates an immediate private session", async ({page}) => {
  await page.goto(base);
  await page.getByRole("button",{name:"Sign up",exact:true}).click();
  await page.getByLabel("Username").fill("new-user-"+Date.now());
  await page.getByLabel("Password").fill(process.env.TEST_PASSWORD);
  await page.getByRole("button",{name:"Create account"}).click();
  await expect(page.getByLabel("New task")).toBeVisible();
  await expect(page.locator("li")).toHaveCount(0);
  await page.getByRole("button",{name:"Settings"}).click();
  await expect(page.getByText("Signup requests")).toHaveCount(0);
});

test("rolling heatmap shows December in January and keeps month labels clear",async ({page},info)=>{
  await login(page);
  await page.route("**/api/habits",route=>route.fulfill({json:[{
    id:"1",title:"Daily walk",zone:"UTC",rule:"daily",state:"active",
    start:"2026-12-30",today:"2027-01-02",current:2,longest:2,percent:67,
    days:{"2026-12-30":false,"2026-12-31":true,"2027-01-01":true,"2027-01-02":false}
  }]}));
  await page.getByRole("button",{name:"Habits",exact:true}).click();
  const calendar=page.locator(".habit-calendar");
  await expect(calendar.locator("button")).toHaveCount(371);
  await expect(page.getByLabel("2026-12-31 · Completed")).toBeVisible();
  for (const width of [1024,360]){
    await page.setViewportSize({width,height:740});
    await expect(calendar.locator("[data-today]")).toBeInViewport();
    await calendar.screenshot({path:info.outputPath("rolling-"+width+".png")});
    expect(await calendar.evaluate(el=>{
      const top=el.querySelector("button").getBoundingClientRect().top;
      return [...el.querySelectorAll(".habit-grid span")].every(label=>
        label.getBoundingClientRect().bottom<=top && label.scrollHeight<=label.clientHeight+1);
    })).toBe(true);

  }
  await page.getByLabel("Previous month").click();
  await expect(page.getByText("Dec 2026", {exact:true})).toBeVisible();
  await expect(calendar.locator("button").last()).toHaveAttribute("aria-label", /2026-12-05/);
  await page.getByRole("button",{name:"Today",exact:true}).click();
  await expect(page.getByLabel("Next month")).toBeDisabled();
});

test("monthly navigation clamps leap February without drifting",async ({page})=>{
  await login(page);
  await page.route("**/api/habits",route=>route.fulfill({json:[{
    id:"1",title:"Test",zone:"UTC",rule:"daily",state:"active",days:{},
    start:"2024-01-01",today:"2024-03-31",current:0,longest:0,percent:0
  }]}));
  await page.getByRole("button",{name:"Habits",exact:true}).click();
  const last=page.locator(".habit-grid button").last();
  await expect(last).toHaveAttribute("aria-label", /2024-04-06/);
  for(const date of ["2024-03-02","2024-02-03"]){
    await page.getByLabel("Previous month").click();
    await expect(last).toHaveAttribute("aria-label",new RegExp(date));
  }
  await page.getByLabel("Next month").click();
  await expect(last).toHaveAttribute("aria-label", /2024-03-02/);
});

test("personal mode and explosion preview, completion and undo", async ({page},info)=>{
  await page.addInitScript(()=>{
    window.impacts=[];
    const start=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(...args){
      if(this.buffer?.duration>2.9) window.impacts.push({time:performance.now(),state:this.context.state});
      return start.apply(this,args);
    };
  });
  await page.setViewportSize({width:390,height:844});
  await login(page);
  const settings=page.getByRole("button",{name:"Settings"});
  await settings.click();
  const mode=page.getByRole("checkbox",{name:"Modi Mode",exact:true});
  const effect=page.getByLabel("Completion effect");
  await effect.selectOption("explosion");
  await expect(effect).toBeEnabled();
  await mode.click();
  await expect(mode).toBeChecked();
  await page.reload();
  await settings.click();
  await expect(mode).toBeChecked();
  await expect(effect).toHaveValue("explosion");
  await mode.click();
  await expect(mode).not.toBeChecked();
  await expect(effect).toHaveValue("explosion");
  await page.getByText("Preview effect",{exact:true}).click();
  await expect(page.locator(".impact-task")).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>window.impacts.length)).toBe(1);
  await expect(page.locator(".impact-blast")).toBeVisible();
  await page.screenshot({path:info.outputPath("preview.png")});
  await expect(page.locator(".impact-layer")).toHaveCount(0);
  await page.keyboard.press("Escape");
  const name="Finish the launch checklist";
  await add(page,name);
  const row=page.locator("li").filter({hasText:name});
  await row.locator(".number").click();
  await expect(page.locator(".impact-task")).toHaveText(name);
  await page.waitForTimeout(280);
  const bounds=await page.locator(".impact-task").boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x+bounds.width).toBeLessThanOrEqual(390);
  await page.screenshot({path:info.outputPath("flight.png")});
  await expect.poll(()=>page.evaluate(()=>window.impacts.length),{intervals:[30]}).toBe(2);
  expect(await page.evaluate(()=>window.impacts[1].state)).toBe("running");
  await page.waitForTimeout(130);
  await page.screenshot({path:info.outputPath("impact.png")});
  await page.getByText("Undo",{exact:true}).click();
  await expect(page.locator(".impact-layer")).toHaveCount(0);
  await expect(row).toBeVisible();
  await page.emulateMedia({reducedMotion:"reduce"});
  await row.locator(".number").click();
  await expect(row).toHaveCount(0);
  await expect(page.locator(".impact-layer")).toHaveCount(0);
  expect(await page.evaluate(()=>window.impacts.length)).toBe(2);
});
