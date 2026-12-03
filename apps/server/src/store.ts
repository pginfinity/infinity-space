import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Persistência simples em JSON (um arquivo por chave), para coisas que ficam de um dia para o outro:
 * recados do mural, plantas, rankings, perguntas do quiz.
 * Grava com atraso (agrupa mudanças) e de forma atômica (arquivo temporário + rename).
 *
 * Falhas não derrubam o servidor: disco cheio ou sem permissão deixa o valor na memória e tenta de
 * novo a cada 30 s; arquivo ilegível é guardado de lado (`.corrompido-<data>`) em vez de ser
 * sobrescrito pelo valor padrão na próxima gravação.
 *
 * Pasta: DATA_DIR ou apps/server/data (fora do Git).
 * Regra da casa: nada de métrica individual de tempo, atividade ou fala. Ranking de jogo é ok.
 */

/** Espera entre tentativas quando a gravação falha. */
export const STORE_RETRY_MS = 30_000;

export class Store {
  private readonly cache = new Map<string, unknown>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  /** Chaves que não conseguiram ir para o disco (o valor segue na memória). */
  private readonly failing = new Set<string>();
  /** Só leitura (sala de treino): lê os dados de verdade, mas o que muda fica só na memória. */
  readOnly = false;

  constructor(readonly dir: string) {
    mkdirSync(dir, { recursive: true });
  }

  /** Quantas chaves estão esperando o disco voltar. */
  get pending(): number {
    return this.failing.size;
  }

  /** Lê o valor salvo (ou `fallback` se não existe ou está corrompido). */
  get<T>(key: string, fallback: T): T {
    if (this.cache.has(key)) return this.cache.get(key) as T;
    const file = this.file(key);
    let text: string | null = null;
    try {
      text = readFileSync(file, "utf8");
    } catch (e) {
      // Não existir é o normal da primeira vez. Outro erro (permissão, disco) não pode virar
      // "vazio": a próxima gravação apagaria o que está lá.
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    let value = fallback;
    if (text !== null) {
      try {
        value = JSON.parse(text) as T;
      } catch {
        const aside = `${file}.corrompido-${Date.now()}`;
        if (!this.readOnly) {
          try {
            renameSync(file, aside);
          } catch {
            /* fica onde está; o log abaixo avisa */
          }
        }
        console.error(`[store] ${key} estava ilegível; ${this.readOnly ? "segue" : `guardado em ${aside}, segue`} com o valor padrão`);
      }
    }
    this.cache.set(key, value);
    return value;
  }

  /** Guarda o valor (em memória na hora; em disco em até `delayMs`). */
  set<T>(key: string, value: T, delayMs = 1000): void {
    this.cache.set(key, value);
    if (this.readOnly) return;
    clearTimeout(this.timers.get(key));
    this.timers.set(
      key,
      setTimeout(() => this.write(key, true), delayMs),
    );
  }

  /** Grava tudo que está pendente (ao desligar). */
  flush(): void {
    const keys = [...new Set([...this.timers.keys(), ...this.failing])];
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    for (const key of keys) this.write(key, false);
  }

  private write(key: string, retry: boolean): void {
    this.timers.delete(key);
    const file = this.file(key);
    const tmp = `${file}.tmp`;
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(tmp, JSON.stringify(this.cache.get(key)));
      renameSync(tmp, file);
      if (this.failing.delete(key)) console.log(`[store] ${key} gravado de novo`);
    } catch (e) {
      try {
        rmSync(tmp, { force: true });
      } catch {
        /* sem permissão nem para apagar: o próximo writeFileSync sobrescreve */
      }
      if (!this.failing.has(key)) console.error(`[store] não gravei ${key} (${(e as NodeJS.ErrnoException).code ?? (e as Error).message}); tento de novo a cada ${STORE_RETRY_MS / 1000} s`);
      this.failing.add(key);
      if (retry && !this.timers.has(key)) this.timers.set(key, setTimeout(() => this.write(key, true), STORE_RETRY_MS));
    }
  }

  private file(key: string): string {
    if (!/^[a-z0-9][a-z0-9._/-]*$/i.test(key) || key.includes("..")) throw new Error(`chave inválida: ${key}`);
    return join(this.dir, `${key}.json`);
  }
}

const here = dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR ? resolve(process.env.DATA_DIR) : resolve(here, "../data");
