import { connect } from "framer-api";
import {
  DEFAULT_PROJECT_ID,
  DEFAULT_PROJECT_URL,
  collectProject,
} from "../lib/framer-export.js";

const PROJECT_URL = process.env.FRAMER_PROJECT_URL || DEFAULT_PROJECT_URL;
const EXPECTED_PROJECT_ID = process.env.FRAMER_EXPECTED_PROJECT_ID || DEFAULT_PROJECT_ID;
const READ_ONLY_OPS = new Set(["info", "prompt", "context", "meta", "code", "page", "query", "collections", "export"]);

function safeError(error, secret) {
  const message = error instanceof Error ? error.message : String(error);
  return secret ? message.split(secret).join("[redacted]") : message;
}

async function callAgent(framer, directName, agentName, ...args) {
  if (typeof framer[directName] === "function") {
    return framer[directName](...args);
  }
  if (framer.agent && typeof framer.agent[agentName] === "function") {
    return framer.agent[agentName](...args);
  }
  throw new Error(`${directName} is not available`);
}

function codeFileMetadata(file) {
  return {
    id: file.id,
    name: file.name,
    path: file.path,
    versionId: file.versionId,
    exports: file.exports,
  };
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const url = new URL(req.url, "https://vercel.app");
  const op = url.searchParams.get("op") || "info";
  if (!READ_ONLY_OPS.has(op)) {
    return res.status(400).json({ error: "Unsupported read-only operation" });
  }

  const apiKey = process.env.FRAMER_API;
  if (!apiKey) {
    return res.status(500).json({ error: "FRAMER_API is not configured in this deployment" });
  }

  let framer;
  try {
    framer = await connect(PROJECT_URL, apiKey);
    res.setHeader("Cache-Control", "no-store");

    if (op === "info") {
      const project = await framer.getProjectInfo();
      return res.status(200).json({ ok: true, project });
    }

    if (op === "export") {
      const exported = await collectProject(framer, {
        secret: apiKey,
        expectedProjectId: EXPECTED_PROJECT_ID,
      });
      if (url.searchParams.get("encoding") === "base64") {
        const encoded = Buffer.from(JSON.stringify(exported), "utf8").toString("base64");
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        return res.status(200).send(encoded);
      }
      return res.status(200).json({ ok: true, op, export: exported });
    }

    if (op === "prompt") {
      const prompt = await callAgent(framer, "getAgentSystemPrompt", "getSystemPrompt");
      return res.status(200).json({ ok: true, op, prompt });
    }

    if (op === "context") {
      const context = await callAgent(framer, "getAgentContext", "getContext");
      return res.status(200).json({ ok: true, op, context });
    }

    if (op === "meta") {
      const [project, publishInfo, pages, components, codeFiles, collections] = await Promise.all([
        framer.getProjectInfo(),
        framer.getPublishInfo(),
        framer.getNodesWithType("WebPageNode"),
        framer.getNodesWithType("ComponentNode"),
        framer.getCodeFiles(),
        framer.getCollections(),
      ]);
      return res.status(200).json({
        ok: true,
        op,
        project,
        publishInfo,
        pages: pages.map((page) => ({
          id: page.id,
          path: page.path,
          draft: page.draft,
          collectionId: page.collectionId,
        })),
        components: components.map((component) => ({
          id: component.id,
          name: component.name,
          componentIdentifier: component.componentIdentifier,
          insertURL: component.insertURL,
        })),
        codeFiles: codeFiles.map(codeFileMetadata),
        collections: collections.map((collection) => ({
          id: collection.id,
          name: collection.name,
          slugFieldName: collection.slugFieldName,
          managedBy: collection.managedBy,
        })),
      });
    }

    if (op === "code") {
      const fileId = url.searchParams.get("file");
      if (fileId) {
        const file = await framer.getCodeFile(fileId);
        if (!file) return res.status(404).json({ ok: false, error: "Code file not found" });
        if (url.searchParams.get("encoding") === "base64") {
          return res.status(200).json({
            ok: true,
            op,
            file: {
              ...codeFileMetadata(file),
              contentEncoding: "base64",
              content: Buffer.from(file.content || "", "utf8").toString("base64"),
            },
          });
        }
        return res.status(200).json({
          ok: true,
          op,
          file: { ...codeFileMetadata(file), content: file.content },
        });
      }
      const files = await framer.getCodeFiles();
      return res.status(200).json({ ok: true, op, files: files.map(codeFileMetadata) });
    }

    if (op === "page") {
      const id = url.searchParams.get("id");
      if (!id) return res.status(400).json({ error: "id is required" });
      const pagePath = url.searchParams.get("pagePath") || undefined;
      const node = await callAgent(framer, "getNodeForAgent", "getNode", { id }, { pagePath });
      return res.status(200).json({ ok: true, op, node });
    }

    if (op === "query") {
      const rawQueries = url.searchParams.get("queries");
      if (!rawQueries) return res.status(400).json({ error: "queries JSON is required" });
      let queries;
      try {
        queries = JSON.parse(rawQueries);
      } catch {
        return res.status(400).json({ error: "queries must be valid JSON" });
      }
      if (!Array.isArray(queries)) return res.status(400).json({ error: "queries must be an array" });
      const pagePath = url.searchParams.get("pagePath") || undefined;
      const result = await callAgent(framer, "readProjectForAgent", "readProject", queries, { pagePath });
      return res.status(200).json({ ok: true, op, result });
    }

    const collectionId = url.searchParams.get("id");
    const collections = collectionId
      ? [await framer.getCollection(collectionId)].filter(Boolean)
      : await framer.getCollections();
    if (collectionId && collections.length === 0) {
      return res.status(404).json({ ok: false, error: "Collection not found" });
    }
    const result = await Promise.all(collections.map(async (collection) => ({
      id: collection.id,
      name: collection.name,
      slugFieldName: collection.slugFieldName,
      managedBy: collection.managedBy,
      ...(collectionId ? {
        fields: await collection.getFields(),
        items: (await collection.getItems()).map((item) => ({
          id: item.id,
          nodeId: item.nodeId,
          slug: item.slug,
          draft: item.draft,
          fieldData: item.fieldData,
        })),
      } : {}),
    })));
    return res.status(200).json({ ok: true, op, collections: result });
  } catch (error) {
    const code = error && typeof error.code === "string" ? error.code : "FRAMER_ERROR";
    return res.status(502).json({ ok: false, error: safeError(error, apiKey), code });
  } finally {
    if (framer) {
      try {
        await framer.disconnect();
      } catch {
        // The response has already been sent.
      }
    }
  }
}
