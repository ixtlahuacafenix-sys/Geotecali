"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");

const localityLabelHelpers = fs.readFile(path.join(__dirname, "..", "public", "js", "locality-labels.js"), "utf8")
  .then(function (source) { return import("data:text/javascript;base64," + Buffer.from(source).toString("base64")); })
  .then(function (module) {
    return {
      localityLabelAreas: module.localityLabelAreas,
      rectangleFitsPolygon: module.rectangleFitsPolygon
    };
  });

function ring(points) {
  return points.map(function ([x, y]) { return { x, y }; });
}

test("labels get bounded layout areas for each polygon part", async function () {
  const { localityLabelAreas } = await localityLabelHelpers;
  const areas = localityLabelAreas([
    [ring([[0, 0], [300, 0], [300, 20], [0, 20]])],
    [ring([[400, 0], [450, 0], [450, 30], [400, 30]])]
  ]);
  assert.equal(areas.length, 2);
  assert.deepEqual(areas[0].anchors[0], { x: 150, y: 10 });
  assert.deepEqual(areas[1].anchors[0], { x: 425, y: 15 });
});

test("label rectangles must stay inside one polygon without covering a hole", async function () {
  const { rectangleFitsPolygon } = await localityLabelHelpers;
  const outer = ring([[0, 0], [30, 0], [30, 30], [0, 30]]);
  const hole = ring([[12, 12], [18, 12], [18, 18], [12, 18]]);
  assert.equal(rectangleFitsPolygon([[outer]], { left: 3, top: 3, right: 10, bottom: 10 }), true);
  assert.equal(rectangleFitsPolygon([[outer]], { left: -1, top: 3, right: 10, bottom: 10 }), false);
  assert.equal(rectangleFitsPolygon([[outer, hole]], { left: 10, top: 10, right: 20, bottom: 20 }), false);
  assert.equal(rectangleFitsPolygon([[outer, hole]], { left: 2, top: 2, right: 8, bottom: 8 }), true);
});
