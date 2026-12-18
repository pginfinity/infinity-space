import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { costumePieces } from "./costumes.ts";
import { roundFactor } from "./build.ts";

const BONES = ["root", "leg-left", "leg-right", "torso", "arm-left", "arm-right", "head"];

describe("fantasias", () => {
  const pieces = costumePieces((n) => BONES.indexOf(n));

  it("cada peça tem o formato das peças do kit (índice, cor, esqueleto rígido, papel)", () => {
    expect(pieces.length).toBeGreaterThan(10);
    for (const [name, g] of pieces) {
      expect(g.index, name).not.toBeNull();
      for (const a of ["position", "normal", "color", "skinIndex", "skinWeight"]) expect(g.attributes[a], `${name}.${a}`).toBeDefined();
      expect(g.attributes.skinWeight!.getX(0)).toBeCloseTo(1);
      expect(g.userData).toMatchObject({ piece: name });
    }
  });

  it("chapéu e cabelo de anime ficam presos à cabeça; capa ao tronco", () => {
    const bone = (n: string) => pieces.find(([p]) => p === n)![1].attributes.skinIndex!.getX(0);
    expect(bone("wizard-hat")).toBe(BONES.indexOf("head"));
    expect(bone("hair-spiky")).toBe(BONES.indexOf("head"));
    expect(bone("cape")).toBe(BONES.indexOf("torso"));
  });
});

describe("cabeça arredondada", () => {
  it("mantém o meio das faces e recolhe as quinas", () => {
    expect(roundFactor(new THREE.Vector3(0, 0, 1))).toBeCloseTo(1);
    expect(roundFactor(new THREE.Vector3(1, 1, 1))).toBeLessThan(0.75);
    expect(roundFactor(new THREE.Vector3(0, 0, 0))).toBe(1);
  });
});
