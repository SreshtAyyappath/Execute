function serverOrigin(value = "http://localhost:8088") {
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    url.href !== url.origin + "/"
  )
    throw new Error("Use a plain HTTPS origin or HTTP localhost.");
  return url.origin;
}
module.exports = { serverOrigin };
