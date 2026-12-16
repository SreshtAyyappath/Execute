const { test, expect } = require("@playwright/test");
test.use({ serviceWorkers: "block", reducedMotion: "reduce" });
test("completion respects reduced motion until explicitly enabled", async ({
  page,
}) => {
  let done = false;
  await page.route("**/api/**", (route) => {
    const url = route.request().url();
    if (url.endsWith("/complete")) done = true;
    return route.fulfill({
      json: url.endsWith("preferences")
        ? { effect: "strike" }
        : url.endsWith("tasks")
          ? [
              {
                id: "1",
                title: "Practice",
                created_at: new Date().toISOString(),
                completed_at: done ? new Date().toISOString() : null,
              },
            ]
          : true,
    });
  });
  await page.goto(process.env.EFFECT_TEST_URL || "http://localhost:18088");
  const settings = page.getByRole("button", { name: "Settings" });
  await page.locator(".number").click();
  const stationary = page.locator(".title.stationary > span");
  await expect(stationary).toHaveCSS("text-decoration-line", "line-through");
  await expect(stationary).toHaveCSS("animation-name", "none");
  await expect(page.locator("li")).toHaveCount(0);
  done = false;
  await page.reload();
  await settings.click();
  const allow = page.getByRole("checkbox");
  await expect(allow).not.toBeChecked();
  const preview = page.getByRole("button", { name: "Preview effect" });
  await preview.click();
  await expect(page.locator(".preview .stationary")).toBeVisible();
  await expect(preview).toBeEnabled();
  await allow.check();
  await preview.click();
  await expect(page.locator(".preview .strike")).toBeVisible();
  await expect(preview).toBeEnabled();
  await page.reload();
  await settings.click();
  await expect(allow).toBeChecked();
  await page.keyboard.press("Escape");
  await page.locator(".number").click();
  const line = page.locator(".title.strike > span");
  await expect(line).toBeVisible();
  await expect(line).toHaveCSS("background-size", "100% 2px");
  await expect(page.locator("li")).toHaveCount(0);
});
