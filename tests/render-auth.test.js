"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { once } = require("node:events");

async function unusedPort() {
  const listener = net.createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port;
  await new Promise(function (resolve, reject) {
    listener.close(function (error) { if (error) reject(error); else resolve(); });
  });
  return port;
}

test("production access requires credentials except for the health check", async function (t) {
  const dataDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "geotecali-render-"));
  const port = await unusedPort();
  const username = "render-test";
  const password = "test-password-with-20-chars";
  const server = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: Object.assign({}, process.env, {
      HOST: "127.0.0.1",
      PORT: String(port),
      DATA_DIRECTORY: dataDirectory,
      GEOTECALI_USERNAME: username,
      GEOTECALI_PASSWORD: password,
      NODE_ENV: "production",
      RENDER: "true"
    }),
    stdio: ["ignore", "pipe", "pipe"]
  });
  let errors = "";
  server.stderr.on("data", function (chunk) { errors += chunk; });
  t.after(async function () {
    if (server.exitCode === null) {
      server.kill();
      await once(server, "exit");
    }
    await fs.rm(dataDirectory, { recursive: true, force: true });
  });

  const [output] = await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit").then(function (args) {
      throw new Error("Server exited: " + args[0] + " " + errors);
    })
  ]);
  assert.match(String(output), /GeoTecali disponible/);

  const baseUrl = "http://127.0.0.1:" + port;
  const health = await fetch(baseUrl + "/health");
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "ok" });

  const unauthorized = await fetch(baseUrl + "/api/points");
  assert.equal(unauthorized.status, 401);
  assert.match(unauthorized.headers.get("www-authenticate"), /^Basic realm="GeoTecali"/);
  assert.equal((await fetch(baseUrl + "/")).status, 401);

  const authorization = "Basic " + Buffer.from(username + ":" + password).toString("base64");
  const authorized = await fetch(baseUrl + "/api/points", {
    headers: { Authorization: authorization }
  });
  assert.equal(authorized.status, 200);
  assert.deepEqual(await authorized.json(), []);
});
