"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const ReportGenerator = require("../report-generator.js");

function getPdfPageCount(pdf) {
  return (pdf.toString("latin1").match(/\/Type \/Page\b/g) || []).length;
}

test("footer does not create a trailing blank page", async function () {
  const pdf = await new ReportGenerator().generateReport({ sections: [] });
  assert.equal(getPdfPageCount(pdf), 1);
});

test("reports use Letter page dimensions", async function () {
  const pdf = await new ReportGenerator().generateReport({ sections: [] });
  const mediaBox = pdf.toString("latin1").match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
  assert.ok(mediaBox);
  assert.equal(Number(mediaBox[1]), 612);
  assert.equal(Number(mediaBox[2]), 792);
});

test("footer keeps the generated page count when report content spans pages", async function () {
  const incidents = Array.from({ length: 60 }, function () {
    return { date: "2026-01-01", type: "ROBO DE VEHICULO", lat: 19.5, lng: -99.5 };
  });
  const pdf = await new ReportGenerator().generateReport({
    sections: ["detalleIncidentes"],
    incidents: incidents
  });
  assert.equal(getPdfPageCount(pdf), 2);
});
