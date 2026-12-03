import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Store } from "./store.ts";

const fresh = () => mkdtempSync(join(tmpdir(), "infinity-store-"));

describe("Store", () => {
  afterEach(() => vi.restoreAllMocks());

  it("grava com atraso e lê de volta", () => {
    const dir = fresh();
    const s = new Store(dir);
    s.set("mural/recados", [1, 2]);
    s.flush();
    expect(JSON.parse(readFileSync(join(dir, "mural/recados.json"), "utf8"))).toEqual([1, 2]);
    expect(new Store(dir).get("mural/recados", [])).toEqual([1, 2]);
  });

  it("arquivo ilegível vai para o lado em vez de ser sobrescrito pelo valor padrão", () => {
    const dir = fresh();
    mkdirSync(join(dir, "auth"));
    writeFileSync(join(dir, "auth/usuarios.json"), '{"ana@empresa.com": {"na');
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const s = new Store(dir);
    expect(s.get("auth/usuarios", {})).toEqual({});
    expect(err).toHaveBeenCalledOnce();
    const aside = readdirSync(join(dir, "auth")).find((f) => f.startsWith("usuarios.json.corrompido-"));
    expect(aside).toBeDefined();
    expect(readFileSync(join(dir, "auth", aside!), "utf8")).toContain("ana@empresa.com");
  });

  it("na sala de treino (só leitura), o ilegível fica onde está", () => {
    const dir = fresh();
    writeFileSync(join(dir, "x.json"), "{");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const s = new Store(dir);
    s.readOnly = true;
    expect(s.get("x", 7)).toBe(7);
    expect(existsSync(join(dir, "x.json"))).toBe(true);
  });

  it("falha de disco não derruba: o valor fica na memória e a chave espera", () => {
    const dir = fresh();
    // "bloqueio" é um arquivo: criar a pasta bloqueio/ falha, como um disco cheio ou sem permissão.
    writeFileSync(join(dir, "bloqueio"), "");
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const s = new Store(dir);
    s.set("bloqueio/estado", { a: 1 });
    expect(() => s.flush()).not.toThrow();
    expect(s.pending).toBe(1);
    expect(s.get("bloqueio/estado", null)).toEqual({ a: 1 });
    expect(err).toHaveBeenCalledOnce();
    // Uma segunda falha da mesma chave não repete o aviso.
    s.flush();
    expect(err).toHaveBeenCalledOnce();
  });
});
