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

test("municipal roads endpoint serves validated INEGI streets", async function (t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "geotecali-roads-"));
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
    features: [{
      type: "Feature",
      properties: { cvegeo: "1504200010009400002", nomvial: "Calle de prueba" },
      geometry: {
        type: "MultiLineString",
        coordinates: [[[-99.76, 19.57], [-99.75, 19.58]]]
      }
    }]
  };
  const upstreamUrl = "https://gaia.inegi.org.mx/wscatgeo/v2/geo/vialidades/15/042";
  await fs.writeFile(path.join(directory, "preload.js"),
    "global.fetch = async function (url) {" +
    " if (url !== " + JSON.stringify(upstreamUrl) + ") throw new Error('Unexpected INEGI URL.');" +
    " return { ok: true, json: async function () { return " + JSON.stringify(fixture) + "; } };" +
    "};");
  const port = await unusedPort();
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

  const response = await fetch("http://127.0.0.1:" + port + "/api/roads");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), fixture);
  const unsupportedMethod = await fetch("http://127.0.0.1:" + port + "/api/roads", { method: "POST" });
  assert.equal(unsupportedMethod.status, 405);
});
