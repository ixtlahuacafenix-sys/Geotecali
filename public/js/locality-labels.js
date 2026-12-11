function pointInRing(point, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if ((a.y > point.y) !== (b.y > point.y) &&
        point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInRectangle(point, rect) {
  return point.x >= rect.left && point.x <= rect.right &&
    point.y >= rect.top && point.y <= rect.bottom;
}

function segmentIntersectsRectangle(a, b, rect) {
  let start = 0;
  let end = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [direction, distance] of [
    [-dx, a.x - rect.left], [dx, rect.right - a.x],
    [-dy, a.y - rect.top], [dy, rect.bottom - a.y]
  ]) {
    if (direction === 0) {
      if (distance < 0) return false;
    } else {
      const ratio = distance / direction;
      if (direction < 0) start = Math.max(start, ratio);
      else end = Math.min(end, ratio);
      if (start > end) return false;
    }
  }
  return true;
}

export function rectangleFitsPolygon(polygons, rect) {
  const corners = [
    { x: rect.left, y: rect.top }, { x: rect.right, y: rect.top },
    { x: rect.right, y: rect.bottom }, { x: rect.left, y: rect.bottom }
  ];
  return polygons.some(function (rings) {
    if (!rings.length || !corners.every(function (point) {
      return pointInRing(point, rings[0]) &&
        !rings.slice(1).some(function (hole) { return pointInRing(point, hole); });
    })) return false;
    return rings.every(function (ring) {
      return !ring.some(function (point) { return pointInRectangle(point, rect); }) &&
        ring.every(function (point, index) {
          return !segmentIntersectsRectangle(point, ring[(index + 1) % ring.length], rect);
        });
    });
  });
}

export function localityLabelAreas(polygons) {
  return polygons.map(function (rings) {
    const outer = rings[0] || [];
    if (!outer.length) return null;
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    let areaTwice = 0;
    let centroidX = 0;
    let centroidY = 0;
    let averageX = 0;
    let averageY = 0;
    outer.forEach(function (point, index) {
      const next = outer[(index + 1) % outer.length];
      const cross = point.x * next.y - next.x * point.y;
      left = Math.min(left, point.x);
      right = Math.max(right, point.x);
      top = Math.min(top, point.y);
      bottom = Math.max(bottom, point.y);
      areaTwice += cross;
      centroidX += (point.x + next.x) * cross;
      centroidY += (point.y + next.y) * cross;
      averageX += point.x;
      averageY += point.y;
    });
    const centroid = areaTwice
      ? { x: centroidX / (3 * areaTwice), y: centroidY / (3 * areaTwice) }
      : { x: averageX / outer.length, y: averageY / outer.length };
    return {
      anchors: [
        { x: (left + right) / 2, y: (top + bottom) / 2 },
        centroid,
        { x: averageX / outer.length, y: averageY / outer.length }
      ]
    };
  }).filter(Boolean);
}
