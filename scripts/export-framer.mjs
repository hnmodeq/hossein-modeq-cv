#!/usr/bin/env node
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { connect } from "framer-api";
import {
  DEFAULT_PROJECT_ID,
  DEFAULT_PROJECT_URL,
  collectProject,
  jsonValue,
} from "../lib/framer-export.js";

const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
};
const outDir = path.resolve(flag("--out") || process.env.FRAMER_EXPORT_OUT || "framer-export");
const manifestOnly = args.includes("--manifest-only");
const allowIncomplete = args.includes("--allow-incomplete");
const noAssets = manifestOnly || args.includes("--no-assets");
const projectUrl = process.env.FRAMER_PROJECT_URL || DEFAULT_PROJECT_URL;
const expectedProjectId = process.env.FRAMER_EXPECTED_PROJECT_ID || DEFAULT_PROJECT_ID;
const apiKey = process.env.FRAMER_API || process.env.FRAMER_API_KEY;

if (!apiKey) {
  throw new Error("Set FRAMER_API (or FRAMER_API_KEY) in the environment; the key is never written to disk.");
}

function safeFilePart(value) {
  return String(value).replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/^\.+/, "") || "unnamed";
}

async function writeJson(relativePath, value) {
  const destination = path.join(outDir, relativePath);
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, `${JSON.stringify(jsonValue(value), null, 2)}\n`, "utf8");
}

function extensionFor(url, contentType) {
  const pathname = new URL(url).pathname;
  const fromPath = pathname.match(/\.[A-Za-z0-9]{2,5}$/)?.[0];
  if (fromPath) return fromPath.toLowerCase();
  const type = (contentType || "").split(";")[0].trim().toLowerCase();
  return (
    {
      "image/png": ".png",
      "image/jpeg": ".jpg",
      "image/gif": ".gif",
      "image/webp": ".webp",
      "image/svg+xml": ".svg",
      "image/avif": ".avif",
      "image/x-icon": ".ico",
      "font/woff2": ".woff2",
      "font/woff": ".woff",
      "font/ttf": ".ttf",
      "font/otf": ".otf",
      "video/mp4": ".mp4",
      "video/webm": ".webm",
      "audio/mpeg": ".mp3",
      "application/pdf": ".pdf",
    }[type] || ".bin"
  );
}

async function downloadAsset(asset) {
  if (noAssets) {
    asset.status = "not_requested";
    return;
  }
  const hash = createHash("sha256").update(asset.url).digest("hex").slice(0, 16);
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(asset.url, {
        redirect: "follow",
        headers: { "user-agent": "hossein-modeq-cv-read-only-export/1.0" },
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = Buffer.from(await response.arrayBuffer());
      const extension = extensionFor(asset.url, response.headers.get("content-type"));
      const file = `assets/${hash}${extension}`;
      const destination = path.join(outDir, file);
      await mkdir(path.dirname(destination), { recursive: true });
      await writeFile(destination, body);
      asset.file = file;
      asset.bytes = body.length;
      asset.contentType = response.headers.get("content-type");
      asset.sha256 = createHash("sha256").update(body).digest("hex");
      asset.status = "downloaded";
      return;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  asset.status = "failed";
  asset.error = lastError;
}

let framer;
try {
  framer = await connect(projectUrl, apiKey);
  const exported = await collectProject(framer, { secret: apiKey, expectedProjectId });

  await writeJson("project.json", {
    project: exported.project,
    publishInfo: exported.publishInfo,
    sourceProjectUrl: projectUrl,
    readOnly: true,
  });
  await writeJson("pages.json", exported.pages);
  await writeJson("components.json", exported.components);
  await writeJson("layouts.json", exported.layouts);
  await writeJson("layout-nodes.json", exported.layoutNodes || []);
  await writeJson("settings.json", exported.settings);
  await writeJson("collections.json", exported.collections);
  await writeJson("code-files.json", exported.codeFiles.map(({ content, ...file }) => file));

  for (const collection of exported.collections) {
    await writeJson(`cms/${safeFilePart(collection.id)}.json`, collection);
  }
  for (const file of exported.codeFiles) {
    if (typeof file.content !== "string" || !file.path) continue;
    const relative = file.path.replace(/^\/+/, "").split("/").filter((part) => part && part !== "..").join("/");
    const destination = path.join(outDir, "code", relative);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, file.content, "utf8");
  }
  for (const { id, node } of exported.nodes) {
    await writeJson(`nodes/${safeFilePart(id)}.json`, node);
  }

  await writeJson("module-urls.json", exported.moduleUrls || []);

  const assets = exported.assets;
  // Keep asset downloads bounded in concurrency while retaining every URL in the manifest.
  let next = 0;
  async function worker() {
    while (next < assets.length) {
      const asset = assets[next++];
      await downloadAsset(asset);
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, assets.length) }, worker));

  const manifest = {
    ...exported,
    sourceProjectUrl: projectUrl,
    exportedAt: new Date().toISOString(),
    readOnly: true,
    complete:
      exported.errors.length === 0 &&
      exported.warnings.length === 0 &&
      assets.every((asset) => asset.status === "downloaded" || noAssets),
  };
  await writeJson("manifest.json", manifest);
  console.log(
    `Wrote ${exported.nodes.length} nodes, ${exported.codeFiles.length} code files, ` +
      `${exported.collections.length} collections and ${assets.length} asset references to ${outDir}.`,
  );
  if (!manifest.complete && !allowIncomplete) {
    console.warn("Export is incomplete; inspect manifest.json errors, warnings and asset statuses.");
    process.exitCode = 2;
  } else if (!manifest.complete) {
    console.warn("Export is incomplete; manifest.json was written for inspection (--allow-incomplete).");
  }
} finally {
  if (framer) {
    try {
      await framer.disconnect();
    } catch {
      // The local export has already been written; do not hide the original result.
    }
  }
}
