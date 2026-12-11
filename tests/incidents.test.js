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
  const server = net.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  await new Promise(function (resolve, reject) {
    server.close(function (error) { if (error) reject(error); else resolve(); });
  });
  return port;
}

test("incident coordinates are validated and persist on the server", async function (t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "geotecali-incidents-"));
  const port = await unusedPort();
  let server;
  t.after(async function () {
    if (server && server.exitCode === null) {
      server.kill();
      await once(server, "exit");
    }
    await fs.rm(directory, { recursive: true, force: true });
  });
  await fs.copyFile(path.join(__dirname, "..", "server.js"), path.join(directory, "server.js"));

  async function start() {
    server = spawn(process.execPath, [path.join(directory, "server.js")], {
      env: Object.assign({}, process.env, { HOST: "127.0.0.1", PORT: String(port) }),
      stdio: ["ignore", "pipe", "pipe"]
    });
    let errors = "";
    server.stderr.on("data", function (chunk) { errors += chunk; });
    const [output] = await Promise.race([
      once(server.stdout, "data"),
      once(server, "exit").then(function (args) {
        throw new Error("Server exited: " + args[0] + " " + errors);
      })
    ]);
    assert.match(String(output), /GeoTecali disponible/);
  }

  async function stop() {
    if (server && server.exitCode === null) {
      server.kill();
      await once(server, "exit");
    }
  }

  async function request(method, body) {
    const response = await fetch("http://127.0.0.1:" + port + "/api/incidents", {
      method: method || "GET",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined
    });
    return { status: response.status, body: await response.json() };
  }

  await start();
  assert.deepEqual((await request("GET")).body, []);
  const incidents = [
    { lat: 19.57, lng: -99.77, date: "2026-11-23", type: "Robo de autos" },
    { lat: 19.58, lng: -99.76 }
  ];
  assert.deepEqual((await request("PUT", incidents)).body, incidents);
  assert.equal((await request("PUT", [{ lat: 91, lng: -99.77 }])).status, 400);
  assert.equal((await request("PUT", [{ lat: 19.57, lng: -99.77, date: "2026-99-99" }])).status, 400);
  assert.equal((await request("PUT", [{ lat: 19.57, lng: -99.77, type: "x".repeat(101) }])).status, 400);
  await stop();
  await start();
  assert.deepEqual((await request("GET")).body, incidents);
});
