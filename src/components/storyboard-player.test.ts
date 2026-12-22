import assert from "node:assert/strict";
import test from "node:test";
import { __storyboardPlayerTest } from "./storyboard-player";

const element = {
  type: "rect",
  x: 5,
  y: 5,
  width: 20,
  height: 20,
  rx: 0,
  ry: 0,
  x1: 0,
  y1: 0,
  x2: 0,
  y2: 0,
  fill: "#E9E3D3",
  stroke: "none",
  strokeWidth: 1,
  opacity: 1,
  fontSize: 5,
  atMs: 0,
  durationMs: 200,
  enter: "fade",
  motion: "still",
};
const scene = {
  id: "scene-001",
  title: "Primeira cena",
  startMs: 0,
  endMs: 3000,
  narration: "Narração",
  background: "#17202B",
  camera: "push-in",
  elements: [element, element],
};

test("player accepts a timed animation program without planned SVG frames", () => {
  const manifest = JSON.stringify({
    version: 1,
    audioUrl: "/api/files/narration.mp3",
    scenes: [scene],
  });
  const parsed = __storyboardPlayerTest.parseManifest(manifest);
  assert.equal(parsed?.scenes[0].elements.length, 2);
  assert.equal("frameUrl" in parsed!.scenes[0], false);
});

test("player rejects unsafe programs and remote audio", () => {
  assert.equal(
    __storyboardPlayerTest.parseManifest(
      JSON.stringify({ version: 1, audioUrl: "https://example.com/audio.mp3", scenes: [scene] }),
    ),
    null,
  );
  assert.equal(
    __storyboardPlayerTest.parseManifest(
      JSON.stringify({
        version: 1,
        audioUrl: "/api/files/narration.mp3",
        scenes: [
          { ...scene, elements: [{ ...element, fill: "url(javascript:alert(1))" }, element] },
        ],
      }),
    ),
    null,
  );
});

test("player accepts finished scene styling and a safe semantic symbol", () => {
  const symbol = {
    ...element,
    type: "symbol",
    symbol: "document",
    label: "EVIDÊNCIA",
    x: 12,
    y: 18,
    width: 28,
    height: 42,
  };
  const manifest = JSON.stringify({
    version: 2,
    audioUrl: "/api/files/narration.mp3",
    scenes: [
      {
        ...scene,
        backgroundAccent: "#263340",
        texture: "grain",
        elements: [symbol, element],
      },
    ],
  });
  const parsed = __storyboardPlayerTest.parseManifest(manifest);
  assert.equal(parsed?.version, 2);
  assert.equal(parsed?.scenes[0].elements[0].symbol, "document");
  assert.equal(parsed?.scenes[0].texture, "grain");
});
