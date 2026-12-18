import fs from "node:fs/promises";
import path from "node:path";
import type { ContentStore } from "../../modules/artifacts/artifacts.js";

/** Stockage sur disque, pour le développement local sans bucket. */
export class FsContentStore implements ContentStore {
  constructor(private readonly root: string) {}

  private resolve(key: string): string {
    const file = path.resolve(this.root, key);
    if (!file.startsWith(path.resolve(this.root) + path.sep)) throw new Error(`Clé invalide : ${key}`);
    return file;
  }

  async put(key: string, body: string): Promise<void> {
    const file = this.resolve(key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    try {
      await fs.writeFile(file, body, { flag: "wx" }); // jamais d'écrasement
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
  }

  get(key: string): Promise<string> {
    return fs.readFile(this.resolve(key), "utf8");
  }
}
