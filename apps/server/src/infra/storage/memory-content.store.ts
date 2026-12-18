import { notFound } from "../../shared/errors.js";
import type { ContentStore } from "../../modules/artifacts/artifacts.js";

/** Stockage en mémoire, pour les tests. */
export class MemoryContentStore implements ContentStore {
  readonly objects = new Map<string, { body: string; contentType: string }>();

  async put(key: string, body: string, contentType: string): Promise<void> {
    if (!this.objects.has(key)) this.objects.set(key, { body, contentType });
  }

  async get(key: string): Promise<string> {
    const object = this.objects.get(key);
    if (!object) throw notFound(`Contenu introuvable : ${key}`);
    return object.body;
  }
}
