/**
 * Penrose P3 tiling generator — Robinson triangle subdivision.
 *
 * Subdivision works on half-rhombs. Each triangle's BC side is the diagonal it
 * shares with its mirror twin, not an edge of the tiling, so the halves are
 * joined at the end and only true rhombs are returned.
 *
 * @param {object} config
 * @param {number} config.radius — circumradius of the starting decagon
 * @param {number} config.iterations — subdivision depth
 * @returns {Array<{vertices: number[][], center: number[]}>}
 */

// eslint-disable-next-line no-unused-vars
function generatePenroseTiling(config) {
  var radius = config.radius || 6;
  var iterations = config.iterations || 4;

  var PHI = (1 + Math.sqrt(5)) / 2;

  // Start: 10 triangles forming a decagonal sun
  // Rotated -90° so top vertex aligns with dodecahedron's orientation
  var triangles = [];
  for (var i = 0; i < 10; i++) {
    var a1 = (2 * Math.PI * i) / 10 - Math.PI / 2;
    var a2 = (2 * Math.PI * (i + 1)) / 10 - Math.PI / 2;
    var B = [radius * Math.cos(a1), radius * Math.sin(a1)];
    var C = [radius * Math.cos(a2), radius * Math.sin(a2)];
    if (i % 2 === 0) {
      triangles.push({ type: 0, A: [0, 0], B: B, C: C });
    } else {
      triangles.push({ type: 0, A: [0, 0], B: C, C: B });
    }
  }

  // Subdivide using Robinson triangle rules
  for (var iter = 0; iter < iterations; iter++) {
    var next = [];
    for (var t = 0; t < triangles.length; t++) {
      var tri = triangles[t];
      var A = tri.A, B = tri.B, C = tri.C;

      if (tri.type === 0) {
        // Thin (golden gnomon) → 1 thin + 1 thick
        var P = [A[0] + (B[0] - A[0]) / PHI, A[1] + (B[1] - A[1]) / PHI];
        next.push({ type: 0, A: C, B: P, C: B });
        next.push({ type: 1, A: P, B: C, C: A });
      } else {
        // Thick (golden triangle) → 2 thick + 1 thin
        var Q = [B[0] + (A[0] - B[0]) / PHI, B[1] + (A[1] - B[1]) / PHI];
        var R = [B[0] + (C[0] - B[0]) / PHI, B[1] + (C[1] - B[1]) / PHI];
        next.push({ type: 1, A: R, B: C, C: A });
        next.push({ type: 1, A: Q, B: R, C: B });
        next.push({ type: 0, A: R, B: Q, C: A });
      }
    }
    triangles = next;
  }

  // Join mirror twins across their shared diagonal. Halves left without a twin
  // sit on the outer boundary and are dropped.
  var halves = new Map();
  var rhombs = [];
  triangles.forEach(function (half) {
    var cx = (half.B[0] + half.C[0]) / 2;
    var cy = (half.B[1] + half.C[1]) / 2;
    var key = Math.round(cx * 1e4) + ',' + Math.round(cy * 1e4);
    var twin = halves.get(key);

    if (!twin) {
      halves.set(key, half);
      return;
    }

    rhombs.push({ vertices: [half.A, half.B, twin.A, half.C], center: [cx, cy] });
  });

  return rhombs;
}
