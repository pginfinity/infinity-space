import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Peças de fantasia feitas em código, no mesmo formato das peças do kit Kenney (um papel de cor por
 * geometria, preso a um osso). Coordenadas no espaço do modelo do pacote: altura total ~0,66,
 * frente +Z, lado esquerdo do avatar em +X. Fantasias originais, sem copiar personagem nenhum.
 */

type Role = "skin" | "hair" | "top" | "top2" | "bottom" | "shoes" | "acc" | "fixed";

/** Posição de repouso dos ossos no modelo (do kit.glb; o esqueleto não tem rotação). */
const HEAD = new THREE.Vector3(0, 0.343, -0.0024);

interface Shape {
  g: THREE.BufferGeometry;
  /** Cor gravada nos vértices: sombreado (papéis com cor do visual) ou a própria cor (fixed). */
  color?: string;
}

/** Caixa com centro e tamanho, girada (rx, ry, rz) e, se quiser, deformada vértice a vértice. */
function box(c: [number, number, number], s: [number, number, number], rot: [number, number, number] = [0, 0, 0], warp?: (v: THREE.Vector3) => void): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(...s);
  if (warp) {
    const p = g.attributes.position!;
    const v = new THREE.Vector3();
    for (let k = 0; k < p.count; k++) {
      warp(v.fromBufferAttribute(p, k));
      p.setXYZ(k, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
  }
  g.rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]);
  return g.translate(...c);
}

/** Cone com a base em `at`, apontando para `dir`. */
function cone(at: THREE.Vector3, dir: THREE.Vector3, r: number, h: number, seg = 6): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, seg);
  g.translate(0, h / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
  return g.translate(at.x, at.y, at.z);
}

/** Junta formas numa geometria de peça: um osso, um papel de cor. */
function piece(name: string, role: Role, bone: number, shapes: Shape[]): THREE.BufferGeometry {
  const parts = shapes.map(({ g: n, color }) => {
    n.deleteAttribute("uv");
    const count = n.attributes.position!.count;
    const c = new THREE.Color(color ?? "#ffffff");
    const col = new Float32Array(count * 3);
    for (let k = 0; k < count; k++) col.set([c.r, c.g, c.b], k * 3);
    n.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return n;
  });
  const g = mergeGeometries(parts)!;
  const count = g.attributes.position!.count;
  const ji = new Uint8Array(count * 4);
  const jw = new Uint8Array(count * 4);
  for (let k = 0; k < count; k++) {
    ji[k * 4] = bone;
    jw[k * 4] = 255;
  }
  g.setAttribute("skinIndex", new THREE.BufferAttribute(ji, 4));
  g.setAttribute("skinWeight", new THREE.BufferAttribute(jw, 4, true));
  g.userData = { piece: name, role };
  return g;
}

/** Ponto no espaço da cabeça (origem no pescoço). */
const head = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).add(HEAD);
const at = (v: THREE.Vector3): [number, number, number] => [v.x, v.y, v.z];

/** Peças das fantasias, por nome. `bone` dá o índice do osso pelo nome. */
export function costumePieces(bone: (name: string) => number): Array<[string, THREE.BufferGeometry]> {
  const T = bone("torso");
  const H = bone("head");
  const AL = bone("arm-left");
  const AR = bone("arm-right");
  const belt = () => box([0, 0.19, -0.028], [0.27, 0.03, 0.235]);
  const out: Array<[string, THREE.BufferGeometry]> = [];
  const add = (name: string, role: Role, b: number, shapes: Shape[]) => out.push([name, piece(name, role, b, shapes)]);

  // Super-herói: emblema em losango no peito e cinto, na cor 2.
  add("hero", "top2", T, [{ g: box([0, 0.275, 0.085], [0.06, 0.06, 0.012], [0, 0, Math.PI / 4]) }, { g: belt() }]);

  // Armadura: peitoral, ombreiras e cinto, na cor 2.
  add("armor", "top2", T, [{ g: box([0, 0.265, 0.088], [0.2, 0.13, 0.02]) }, { g: belt() }]);
  add("armor-pad-l", "top2", AL, [{ g: box([0.17, 0.375, -0.017], [0.09, 0.03, 0.15]) }]);
  add("armor-pad-r", "top2", AR, [{ g: box([-0.17, 0.375, -0.017], [0.09, 0.03, 0.15]) }]);

  // Túnica de bruxo: saia longa que abre embaixo (sobre a calça).
  add("robe", "top", T, [
    {
      g: box([0, 0.115, -0.028], [0.27, 0.15, 0.24], [0, 0, 0], (v) => {
        if (v.y < 0) v.set(v.x * 1.25, v.y, v.z * 1.15);
      }),
    },
  ]);

  // Uniforme marinheiro: gola larga na cor 2 e laço vermelho.
  add("sailor", "top2", T, [{ g: box([0, 0.338, -0.03], [0.26, 0.018, 0.225]) }, { g: box([0, 0.3, -0.146], [0.2, 0.08, 0.012]) }]);
  add("sailor-bow", "fixed", T, [
    { g: box([-0.022, 0.31, 0.088], [0.04, 0.03, 0.014], [0, 0, 0.3]), color: "#D8343F" },
    { g: box([0.022, 0.31, 0.088], [0.04, 0.03, 0.014], [0, 0, -0.3]), color: "#D8343F" },
  ]);

  // Ninja: faixa larga na cintura e alça cruzando o peito.
  add("ninja", "top2", T, [{ g: box([0, 0.195, -0.028], [0.27, 0.045, 0.235]) }, { g: box([0, 0.265, 0.084], [0.025, 0.2, 0.012], [0, 0, 0.75]) }]);

  // Capa: presa nos ombros, abre e afasta das pernas embaixo.
  add("cape", "acc", T, [
    {
      g: box([0, 0.2, -0.155], [0.24, 0.29, 0.012], [0, 0, 0], (v) => {
        if (v.y < 0) v.set(v.x * 1.45, v.y, v.z - 0.05);
      }),
    },
    { g: box([0, 0.345, -0.1], [0.27, 0.02, 0.1]) },
  ]);

  // Chapéu de bruxo: aba larga e cone torto.
  const top = head(0, 0.3, 0);
  add("wizard-hat", "acc", H, [
    { g: new THREE.CylinderGeometry(0.27, 0.27, 0.02, 16).translate(top.x, top.y, top.z) },
    { g: cone(top.clone().add(new THREE.Vector3(0, 0.01, 0)), new THREE.Vector3(0, 1, -0.25), 0.19, 0.36, 12) },
  ]);

  // Varinha na mão direita, apontando para a frente.
  add("wand", "acc", AR, [{ g: box([-0.335, 0.29, 0.09], [0.016, 0.016, 0.2]) }]);

  // Bandana: faixa em volta da testa, placa de metal e duas pontas atrás.
  add("headband", "acc", H, [
    { g: box(at(head(0, 0.215, 0)), [0.35, 0.045, 0.345]) },
    { g: box(at(head(0.035, 0.19, -0.19)), [0.03, 0.1, 0.012], [0, 0, 0.35]) },
    { g: box(at(head(-0.035, 0.19, -0.19)), [0.03, 0.1, 0.012], [0, 0, -0.35]) },
  ]);
  add("headband-plate", "fixed", H, [{ g: box(at(head(0, 0.215, 0.175)), [0.12, 0.04, 0.012]), color: "#B9C2CC" }]);

  // Cachecol: volta no pescoço e ponta caída na frente, com listras brancas.
  add("scarf", "acc", T, [
    { g: box([0, 0.35, -0.028], [0.25, 0.04, 0.22]) },
    { g: box([0.06, 0.27, 0.092], [0.05, 0.14, 0.02]) },
  ]);
  add("scarf-stripes", "fixed", T, [0.31, 0.25].map((y) => ({ g: box([0.06, y, 0.103], [0.052, 0.018, 0.004]), color: "#F2F0EF" })));

  // Visor: faixa sobre os olhos.
  add("visor", "acc", H, [{ g: box(at(head(0, 0.14, 0.168)), [0.3, 0.06, 0.02]) }]);

  // Cabelo espetado de anime: pontas grandes saindo do topo e de trás da cabeça.
  const mid = head(0, 0.17, -0.01);
  const dirs: Array<[number, number, number]> = [
    [0, 1, 0.25], [0.55, 0.8, 0.15], [-0.55, 0.8, 0.15], [0.9, 0.35, -0.1], [-0.9, 0.35, -0.1],
    [0, 0.45, -0.9], [0.5, 0.55, -0.65], [-0.5, 0.55, -0.65], [0.25, 0.95, -0.3], [-0.25, 0.95, -0.3],
  ];
  add("hair-spiky", "hair", H, dirs.map((d) => {
    const dir = new THREE.Vector3(...d).normalize();
    return { g: cone(mid.clone().addScaledVector(dir, 0.13), dir, 0.075, 0.17) };
  }));

  // Franja longa de anime: mechas pontudas na testa e mechas compridas dos lados do rosto.
  add("hair-bangs", "hair", H, [
    ...[-0.1, -0.035, 0.035, 0.1].map((x) => ({ g: cone(head(x, 0.29, 0.172), new THREE.Vector3(x * 0.6, -1, 0.15), 0.045, 0.12, 4) })),
    { g: box(at(head(0.165, 0.13, 0.11)), [0.03, 0.22, 0.07]) },
    { g: box(at(head(-0.165, 0.13, 0.11)), [0.03, 0.22, 0.07]) },
  ]);

  return out;
}
