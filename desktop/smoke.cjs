// Exercise the packaged Linux app with an explicitly supplied test account.
const { _electron } = require("../tests/node_modules/playwright");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const assert = require("node:assert/strict");
const test = require("node:test");

test("Linux sign-in, renderer isolation, session reload and logout", async (t) => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "execute-profile-"));
  t.after(() => fs.rmSync(profile, { recursive: true, force: true }));
  const password = fs.readFileSync(0, "utf8").trimEnd();
  assert.ok(password, "Pass the test password on stdin");
  const app = await _electron.launch({
    executablePath: path.join(__dirname, "dist/Execute-linux-x64/execute"),
    args: ["--user-data-dir=" + profile],
    timeout: 20000,
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(10000);
    await page.getByLabel("Username").fill("test");
    await page.getByLabel("Password").fill(password);
    await page.getByText("Sign in").click();
    await page.getByLabel("New task").waitFor();
    assert.equal(await page.evaluate(() => typeof window.require), "undefined");
    await page.reload();
    await page.getByLabel("New task").waitFor();
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByText("Sign out").click();
    await page.getByLabel("Username").waitFor();
  } finally {
    await app.close();
  }
});
