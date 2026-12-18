import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DEFAULT_LOOK, type AvatarLook } from "@infinity/world";
import { buildAvatar, kitOf } from "./build.ts";
import { ACCESSORIES, HAIR_STYLES, TOP_STYLES } from "./catalog.ts";

// Normal zerada vira NaN no shader; com o brilho do visual Cinema, a tela inteira fica preta.
it("nenhuma peça do avatar tem normal zerada", async () => {
  // O rosto é desenhado num canvas: aqui basta um de mentira.
  const ctx: unknown = new Proxy(() => ({}), { get: (_t, k) => (k === "measureText" ? () => ({ width: 1 }) : ctx), apply: () => ({ addColorStop() {} }) });
  const g = globalThis as { document?: unknown };
  const before = g.document;
  g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
  try {
    const buf = readFileSync(new URL("../../public/avatar/kit.glb", import.meta.url));
    const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "");
    const kit = kitOf(gltf);
    const looks: Partial<AvatarLook>[] = [
      ...HAIR_STYLES.map((_, hair) => ({ hair })),
      ...TOP_STYLES.map((_, top) => ({ top })),
      ...ACCESSORIES.map((_, a) => ({ acc: [a] })),
      ...[0, 1, 2, 3, 4].map((facial) => ({ facial })),
    ];
    const bad: string[] = [];
    for (const l of looks) {
      buildAvatar(kit, { ...DEFAULT_LOOK, ...l }).root.traverse((o) => {
        const n = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).geometry.attributes.normal : undefined;
        for (let k = 0; k < (n?.count ?? 0); k++) if (!(Math.hypot(n!.getX(k), n!.getY(k), n!.getZ(k)) > 0.5)) bad.push(JSON.stringify(l));
      });
    }
    expect([...new Set(bad)]).toEqual([]);
  } finally {
    g.document = before;
  }
});
