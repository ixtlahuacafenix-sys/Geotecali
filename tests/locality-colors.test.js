"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { once } = require("node:events");

const geometry = {
  type: "Polygon",
  coordinates: [[[-99.8, 19.5], [-99.7, 19.5], [-99.7, 19.6], [-99.8, 19.5]]]
};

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

test("polygon colors and manual locality labels persist independently", async function (t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "geotecali-colors-"));
  let server;
  t.after(async function () {
    if (server && server.exitCode === null) {
      server.kill();
      await once(server, "exit");
    }
    await fs.rm(directory, { recursive: true, force: true });
  });
  await fs.copyFile(path.join(__dirname, "..", "server.js"), path.join(directory, "server.js"));
  const fixture = {
    type: "FeatureCollection",
    totalReg: 1,
    features: [{ type: "Feature", properties: { cvegeo: "150420001", nom_loc: "Prueba" }, geometry: geometry }]
  };
  await fs.writeFile(path.join(directory, "preload.js"),
    "global.fetch = async () => ({ ok: true, json: async () => (" + JSON.stringify(fixture) + ") });");
  const port = await unusedPort();
  async function start() {
    server = spawn(process.execPath, ["--require", path.join(directory, "preload.js"), path.join(directory, "server.js")], {
      env: Object.assign({}, process.env, { HOST: "127.0.0.1", PORT: String(port) }),
      stdio: ["ignore", "pipe", "pipe"]
    });
    let errors = "";
    server.stderr.on("data", function (chunk) { errors += chunk; });
    const [output] = await Promise.race([
      once(server.stdout, "data"),
      once(server, "exit").then(function (args) { throw new Error("Server exited: " + args[0] + " " + errors); })
    ]);
    assert.match(String(output), /GeoTecali disponible/);
  }
  async function stop() {
    if (server && server.exitCode === null) {
      server.kill();
      await once(server, "exit");
    }
  }
  async function request(url, method, body) {
    const response = await fetch("http://127.0.0.1:" + port + url, {
      method: method || "GET",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined
    });
    return { status: response.status, body: await response.json() };
  }

  await start();
  assert.deepEqual((await request("/api/locality-colors")).body, {});
  assert.deepEqual((await request("/api/locality-labels")).body, {});
  const custom = await request("/api/custom-localities", "POST", { name: "Prueba", geometry: geometry });
  assert.equal(custom.status, 201);
  const code = custom.body.properties.cvegeo;
  const officialColors = { fill: "#123456", stroke: "#abcdef" };
  const customColors = { fill: "#fedcba", stroke: "#654321" };
  const officialLabel = {
    name: "Centro\neditado",
    position: { lat: 19.55, lng: -99.75 },
    rotation: 145
  };
  const customLabel = {
    name: "Colonia inclinada",
    position: { lat: 19.55, lng: -99.75 },
    rotation: -175
  };
  assert.equal((await request("/api/locality-colors/150420001", "PUT", officialColors)).status, 200);
  assert.equal((await request("/api/locality-colors/" + code, "PUT", customColors)).status, 200);
  assert.equal((await request("/api/locality-colors/150420001", "PUT",
    { fill: "red", stroke: "#000000" })).status, 400);
  assert.equal((await request("/api/locality-colors/150420099", "PUT", officialColors)).status, 404);
  assert.equal((await request("/api/locality-labels/150420001", "PUT", officialLabel)).status, 200);
  assert.equal((await request("/api/locality-labels/" + code, "PUT", customLabel)).status, 200);
  assert.equal((await request("/api/locality-labels/150420001", "PUT",
    Object.assign({}, officialLabel, { rotation: 181 }))).status, 400);
  assert.equal((await request("/api/locality-labels/150420099", "PUT", officialLabel)).status, 404);
  await stop();
  await start();
  const saved = (await request("/api/locality-colors")).body;
  assert.deepEqual(saved["150420001"], officialColors);
  assert.deepEqual(saved[code], customColors);
  const savedLabels = (await request("/api/locality-labels")).body;
  assert.deepEqual(savedLabels["150420001"], officialLabel);
  assert.deepEqual(savedLabels[code], customLabel);
  assert.equal((await request("/api/locality-colors/150420001", "DELETE")).status, 200);
  assert.equal((await request("/api/locality-labels/150420001", "DELETE")).status, 200);
  const restored = (await request("/api/locality-colors")).body;
  assert.equal(Object.hasOwn(restored, "150420001"), false);
  assert.deepEqual(restored[code], customColors);
  const restoredLabels = (await request("/api/locality-labels")).body;
  assert.equal(Object.hasOwn(restoredLabels, "150420001"), false);
  assert.deepEqual(restoredLabels[code], customLabel);
});
