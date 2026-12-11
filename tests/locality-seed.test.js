"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { once } = require("node:events");

test("locality seed is used only until saved data exists", async function (t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "geotecali-seed-"));
  const data = path.join(directory, "data");
  const seed = path.join(directory, "seed");
  await fs.mkdir(seed);
  const geometry = {
    type: "Polygon",
    coordinates: [[[-99.8, 19.5], [-99.7, 19.5], [-99.7, 19.6], [-99.8, 19.5]]]
  };
  const initial = [{ id: "00000000-0000-4000-8000-000000000001", name: "Prueba", geometry }];
  await fs.writeFile(path.join(seed, "custom-localities.json"), JSON.stringify(initial));
  const listener = net.createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port;
  await new Promise(function (resolve, reject) {
    listener.close(function (error) { if (error) reject(error); else resolve(); });
  });
  let server;
  t.after(async function () {
    if (server && server.exitCode === null) {
      server.kill();
      await once(server, "exit");
    }
    await fs.rm(directory, { recursive: true, force: true });
  });

  async function start() {
    server = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
      env: Object.assign({}, process.env, {
        HOST: "127.0.0.1",
        PORT: String(port),
        DATA_DIRECTORY: data,
        LOCALITY_SEED_DIRECTORY: seed,
        NODE_ENV: "test",
        RENDER: "",
        GEOTECALI_USERNAME: "",
        GEOTECALI_PASSWORD: ""
      }),
      stdio: ["ignore", "pipe", "pipe"]
    });
    let errors = "";
    server.stderr.on("data", function (chunk) { errors += chunk; });
    await Promise.race([
      once(server.stdout, "data"),
      once(server, "exit").then(function (args) {
        throw new Error("Server exited: " + args[0] + " " + errors);
      })
    ]);
  }
  async function getLocalities() {
    const response = await fetch("http://127.0.0.1:" + port + "/api/custom-localities");
    assert.equal(response.status, 200);
    return response.json();
  }

  await start();
  const seeded = await getLocalities();
  assert.equal(seeded.totalReg, 1);
  assert.equal(seeded.features[0].properties.id, initial[0].id);
  assert.deepEqual(seeded.features[0].geometry, geometry);
  const response = await fetch("http://127.0.0.1:" + port + "/api/custom-localities", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Nueva", geometry })
  });
  assert.equal(response.status, 201);
  const saved = await getLocalities();
  assert.equal(saved.totalReg, 2);
  server.kill();
  await once(server, "exit");
  await start();
  assert.deepEqual(await getLocalities(), saved);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(seed, "custom-localities.json"), "utf8")), initial);
});
