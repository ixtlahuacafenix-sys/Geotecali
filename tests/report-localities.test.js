"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { getIncidentLocality, getLocalityDistribution } = require("../report-generator.js");

test("incident locality matches official multipolygons and custom polygons", function () {
  const localities = [
    {
      properties: { nom_loc: "Localidad multipolígono" },
      geometry: {
        type: "MultiPolygon",
        coordinates: [
          [[[-100, 19], [-99, 19], [-99, 20], [-100, 20], [-100, 19]]],
          [[[-98, 19], [-97, 19], [-97, 20], [-98, 20], [-98, 19]]]
        ]
      }
    },
    {
      name: "Colonia personalizada",
      geometry: {
        type: "Polygon",
        coordinates: [[[-96, 19], [-95, 19], [-95, 20], [-96, 20], [-96, 19]]]
      }
    }
  ];

  assert.equal(getIncidentLocality({ lat: 19.5, lng: -97.5 }, localities), "Localidad multipolígono");
  assert.equal(getIncidentLocality({ lat: 19.5, lng: -95.5 }, localities), "Colonia personalizada");
  assert.equal(getIncidentLocality({ lat: 21, lng: -95.5 }, localities), null);
});

test("incident locality excludes polygon holes and rejects invalid coordinates", function () {
  const localities = [{
    properties: { nom_loc: "Localidad con hueco" },
    geometry: {
      type: "Polygon",
      coordinates: [
        [[-100, 19], [-99, 19], [-99, 20], [-100, 20], [-100, 19]],
        [[-99.7, 19.3], [-99.3, 19.3], [-99.3, 19.7], [-99.7, 19.7], [-99.7, 19.3]]
      ]
    }
  }];

  assert.equal(getIncidentLocality({ lat: 19.1, lng: -99.1 }, localities), "Localidad con hueco");
  assert.equal(getIncidentLocality({ lat: 19.5, lng: -99.5 }, localities), null);
  assert.equal(getIncidentLocality({ lat: NaN, lng: -99.5 }, localities), null);
});

test("locality distribution includes every incident, not only the top ten", function () {
  const localities = Array.from({ length: 11 }, function (_, index) {
    const west = index * 3;
    return {
      name: "Localidad " + index,
      geometry: {
        type: "Polygon",
        coordinates: [[
          [west, 0], [west + 1, 0], [west + 1, 1], [west, 1], [west, 0]
        ]]
      }
    };
  });
  const incidents = Array.from({ length: 17 }, function () {
    return { lat: 0.5, lng: 0.5 };
  }).concat(localities.slice(1).map(function (_, index) {
    return { lat: 0.5, lng: (index + 1) * 3 + 0.5 };
  }));
  const distribution = getLocalityDistribution(incidents, localities);

  assert.equal(distribution.length, 11);
  assert.equal(distribution.reduce(function (total, [, count]) { return total + count; }, 0), 27);
});
