import assert from "node:assert/strict";
import test from "node:test";
import {
  appendPortToNode,
  buildCustomNodePins,
  computeCardGeometry,
  detectEdgeFollowPin,
  removePortFromNode,
  reorderPortOnNode,
} from "../src/layout/pinManager.ts";
import {
  computeRadialPetalPositions,
  deriveLightColor,
  listEdgeKinds,
  listNodeKinds,
} from "../src/layout/kindsCatalog.ts";

function makeDoc() {
  return {
    meta: {
      id: "pin-test",
      title: "Pin Test",
      preset: "lua",
      rootGraphId: "root",
    },
  };
}

test("PinManager assigns strictly uniform 24px spacing and appends sequentially", () => {
  const doc = makeDoc();
  const graph = {
    id: "root",
    title: "Root",
    nodes: [
      { id: "a", name: "a", kind: "function", short: "fn a" },
      { id: "b", name: "b", kind: "function", short: "fn b" },
    ],
    edges: [{ id: "a->b#call#0", from: "a", to: "b", kind: "call", label: "go" }],
  };

  // First append materializes the connected edge so no wire detaches
  const id1 = appendPortToNode(graph, doc, "a", {
    label: "data",
    direction: "out",
    side: "right",
    kind: "data",
  });
  assert.ok(id1);
  assert.equal(graph.nodes[0].ports.length, 2);
  assert.equal(graph.edges[0].fromPort, "out_1");

  appendPortToNode(graph, doc, "a", {
    label: "event",
    direction: "out",
    side: "right",
    kind: "event",
  });
  appendPortToNode(graph, doc, "a", {
    label: "loop",
    direction: "out",
    side: "right",
    kind: "loop",
  });

  const built = buildCustomNodePins(doc, graph.nodes[0], true);
  const geom = computeCardGeometry(graph.nodes[0], true);
  const rightYs = built.pins
    .filter((p) => p.side === "right")
    .map((p) => p.ratio * geom.totalHeight);

  assert.equal(rightYs.length, 4);
  for (let i = 1; i < rightYs.length; i += 1) {
    const gap = rightYs[i] - rightYs[i - 1];
    assert.ok(Math.abs(gap - 24) < 0.2, `Expected 24px gap, got ${gap}`);
  }

  // Reorder swaps sequential order cleanly
  assert.equal(reorderPortOnNode(graph.nodes[0], id1, -1), true);
  assert.equal(graph.nodes[0].ports[0].id, id1);

  // Removing a port clears edge reference
  assert.equal(removePortFromNode(graph, "a", "out_1"), true);
  assert.equal(graph.edges[0].fromPort, undefined);
});

test("detectEdgeFollowPin tracks smoothly along borders and clears direct handle overlap", () => {
  const hitRight = detectEdgeFollowPin(268, 120, 272, 200, []);
  assert.deepEqual(hitRight, { side: "right", ratio: 0.6 });

  const hitCenter = detectEdgeFollowPin(136, 100, 272, 200, []);
  assert.equal(hitCenter, null);

  // Directly over existing handle hides ghost pin
  const blocked = detectEdgeFollowPin(268, 120, 272, 200, [{ side: "right", ratio: 0.6 }]);
  assert.equal(blocked, null);

  // Nearby along the same edge still shows ghost pin smoothly
  const nearby = detectEdgeFollowPin(268, 140, 272, 200, [{ side: "right", ratio: 0.6 }]);
  assert.deepEqual(nearby, { side: "right", ratio: 0.7 });
});

test("listEdgeKinds & listNodeKinds include async and custom kinds with override flags", () => {
  const doc = {
    meta: {
      id: "kinds-test",
      title: "Kinds Test",
      preset: "lua",
      rootGraphId: "root",
      customEdgeKinds: {
        async: {
          label: "协程延迟",
          color: "#00d4ff",
          dashed: true,
          animated: true,
          handleRole: "main",
        },
        rpc: {
          label: "远程调用",
          color: "#c084fc",
          dashed: true,
          animated: false,
          handleRole: "main",
        },
      },
      customNodeKinds: {
        boss_ai: {
          label: "Boss AI",
          tag: "BOSS",
          accent: "#f43f5e",
        },
      },
    },
  };

  const edgeKinds = listEdgeKinds(doc);
  assert.deepEqual(
    edgeKinds.slice(0, 6).map((k) => k.key),
    ["call", "data", "event", "loop", "async", "rpc"]
  );
  const asyncEntry = edgeKinds.find((k) => k.key === "async");
  assert.equal(asyncEntry?.isBuiltin, true);
  assert.equal(asyncEntry?.isOverridden, true);
  assert.equal(asyncEntry?.tag, "ASYNC");
  assert.equal(asyncEntry?.label, "协程延迟");

  const rpcEntry = edgeKinds.find((k) => k.key === "rpc");
  assert.equal(rpcEntry?.isCustom, true);
  assert.equal(rpcEntry?.tag, "远程调用");

  const nodeKinds = listNodeKinds(doc);
  const bossEntry = nodeKinds.find((k) => k.key === "boss_ai");
  assert.ok(bossEntry);
  assert.equal(bossEntry.isCustom, true);
  assert.equal(bossEntry.tag, "BOSS");

  assert.equal(deriveLightColor("#c084fc"), "#7d56a4");
  assert.equal(deriveLightColor("not-hex"), "not-hex");
});

test("computeRadialPetalPositions guarantees zero petal/petal and petal/hub overlaps", () => {
  const PETAL_W = 78;
  const PETAL_H = 22;
  const HUB_W = 30;
  const HUB_H = 19;

  const overlaps = (a, b) =>
    Math.abs(a.tx - b.tx) < (a.w + b.w) / 2 && Math.abs(a.ty - b.ty) < (a.h + b.h) / 2;

  const counts = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12];
  const sides = ["left", "right", "top", "bottom"];

  for (const side of sides) {
    for (const count of counts) {
      const pts = computeRadialPetalPositions(side, count);
      assert.equal(pts.length, count);
      const hub = { tx: 0, ty: 0, w: HUB_W, h: HUB_H };
      for (let i = 0; i < pts.length; i += 1) {
        const a = { ...pts[i], w: PETAL_W, h: PETAL_H };
        assert.equal(
          overlaps(a, hub),
          false,
          `Hub overlap on side=${side}, count=${count}, idx=${i}, pt=${JSON.stringify(pts[i])}`
        );
        for (let j = i + 1; j < pts.length; j += 1) {
          const b = { ...pts[j], w: PETAL_W, h: PETAL_H };
          assert.equal(
            overlaps(a, b),
            false,
            `Petal overlap on side=${side}, count=${count}, i=${i}, j=${j}, a=${JSON.stringify(pts[i])}, b=${JSON.stringify(pts[j])}`
          );
        }
      }
    }
  }
});
