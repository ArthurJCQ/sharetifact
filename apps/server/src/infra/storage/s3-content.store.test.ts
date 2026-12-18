import { GetObjectCommand, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { describe, expect, it } from "vitest";
import { S3ContentStore } from "./s3-content.store.js";

/** Faux client S3 en mémoire, qui applique If-None-Match comme le service. */
function fakeClient() {
  const objects = new Map<string, string>();
  const send = async (command: unknown) => {
    if (command instanceof PutObjectCommand) {
      const { Key, Body, IfNoneMatch } = command.input;
      if (IfNoneMatch === "*" && objects.has(Key!)) {
        throw Object.assign(new Error("PreconditionFailed"), { $metadata: { httpStatusCode: 412 } });
      }
      objects.set(Key!, Body as string);
      return {};
    }
    if (command instanceof GetObjectCommand) {
      const body = objects.get(command.input.Key!);
      if (body === undefined) throw Object.assign(new Error("NoSuchKey"), { $metadata: { httpStatusCode: 404 } });
      return { Body: { transformToString: async () => body } };
    }
    throw new Error("commande inattendue");
  };
  return { client: { send } as unknown as S3Client, objects };
}

describe("S3ContentStore", () => {
  it("écrit puis relit un contenu", async () => {
    const { client } = fakeClient();
    const store = new S3ContentStore("bucket", { client });
    await store.put("a/b", "<p>salut</p>", "text/html");
    expect(await store.get("a/b")).toBe("<p>salut</p>");
  });

  it("ignore une écriture sur une clé existante", async () => {
    const { client, objects } = fakeClient();
    const store = new S3ContentStore("bucket", { client });
    await store.put("k", "v1", "text/plain");
    await expect(store.put("k", "v1", "text/plain")).resolves.toBeUndefined();
    expect(objects.get("k")).toBe("v1");
  });

  it("propage les autres erreurs", async () => {
    const { client } = fakeClient();
    await expect(new S3ContentStore("bucket", { client }).get("absent")).rejects.toThrow("NoSuchKey");
  });
});
