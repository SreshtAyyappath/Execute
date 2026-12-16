const test = require("node:test");
const assert = require("node:assert/strict");
const { serverOrigin } = require("./origin.cjs");
test("local and hosted server origins", () => {
  assert.equal(serverOrigin(), "http://localhost:8088");
  assert.equal(
    serverOrigin("https://tasks.example.com/"),
    "https://tasks.example.com",
  );
});
test("reject external HTTP, scripts, files, credentials and paths", () => {
  for (const url of [
    "http://localhost.example.org",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "https://user:secret@example.org",
    "https://example.org/other",
    "https://example.org/?token=test",
  ])
    assert.throws(() => serverOrigin(url));
});
