export const DEFAULT_PROJECT_URL =
  "https://framer.com/projects/Nostalgia-Computer-copy--UWQe2r8MlthvfAMEx3lc-iFpWo";
export const DEFAULT_PROJECT_ID =
  "191cfe38cb36e6e5bea0ab7b451509d8fdf8086f3dd716b2024180f8e329b80e";

const NODE_REFERENCE_KEYS = new Set([
  "$layoutTemplateId",
  "component",
  "textStylePreset",
  "imageStylePreset",
  "linkStylePreset",
  "inlineCodeStylePreset",
  "blockquoteStylePreset",
  "tableStylePreset",
]);

function errorMessage(error, secret) {
  const message = error instanceof Error ? error.message : String(error);
  const redacted = secret ? message.split(secret).join("[redacted]") : message;
  return redacted.slice(0, 1000);
}

export function jsonValue(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "undefined" || typeof value === "function" || typeof value === "symbol") {
    return undefined;
  }
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(jsonValue).filter((item) => item !== undefined);
  if (typeof value === "object") {
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      if (key.startsWith("#") || key.startsWith("_")) continue;
      const serialized = jsonValue(item);
      if (serialized !== undefined) result[key] = serialized;
    }
    return result;
  }
  return String(value);
}

export function summary(node) {
  if (!node || typeof node !== "object") return jsonValue(node);
  const result = {};
  for (const key of [
    "id",
    "name",
    "path",
    "draft",
    "collectionId",
    "componentIdentifier",
    "insertURL",
    "type",
    "nodeType",
    "slug",
    "versionId",
    "exports",
  ]) {
    if (node[key] !== undefined && typeof node[key] !== "function") {
      result[key] = jsonValue(node[key]);
    }
  }
  return result;
}

export async function callAgent(framer, directName, agentName, ...args) {
  if (typeof framer[directName] === "function") {
    return framer[directName](...args);
  }
  if (framer.agent && typeof framer.agent[agentName] === "function") {
    return framer.agent[agentName](...args);
  }
  throw new Error(`${directName} is not available`);
}

function validNodeId(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 100 &&
    /^[A-Za-z0-9_-]+$/.test(value) &&
    !value.startsWith("v:") &&
    !value.startsWith("codeFile/")
  );
}

function cleanAssetUrl(value) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/[),.;]+$/g, "")
    .replace(/\\u0026/g, "&");
}

export function collectReferences(value, references, assets) {
  const visit = (item) => {
    if (typeof item === "string") {
      for (const match of item.matchAll(/https:\/\/framerusercontent\.com\/[^\s"'`<>\\)]+/g)) {
        assets.add(cleanAssetUrl(match[0]));
      }
      for (const match of item.matchAll(/var\(--token-([A-Za-z0-9_-]+)\)/g)) {
        if (validNodeId(match[1])) references.add(match[1]);
      }
      return;
    }
    if (!item || typeof item !== "object") return;
    for (const [key, child] of Object.entries(item)) {
      if (typeof child === "string") {
        if (
          validNodeId(child) &&
          (NODE_REFERENCE_KEYS.has(key) ||
            key === "$layoutTemplateId" ||
            /StylePreset$/.test(key) ||
            /Preset\./.test(key))
        ) {
          references.add(child);
        }
      }
      visit(child);
    }
  };
  visit(value);
}

async function attempt(label, callback, errors, secret) {
  try {
    return await callback();
  } catch (error) {
    errors.push({ label, error: errorMessage(error, secret) });
    return null;
  }
}

async function readCollection(collection, errors, secret) {
  const fields = await attempt(
    `collection:${collection.id}:fields`,
    () => collection.getFields(),
    errors,
    secret,
  );
  const items = await attempt(
    `collection:${collection.id}:items`,
    async () => {
      const values = await collection.getItems();
      return values.map((item) => ({
        id: item.id,
        nodeId: item.nodeId,
        slug: item.slug,
        draft: item.draft,
        fieldData: jsonValue(item.fieldData),
      }));
    },
    errors,
    secret,
  );
  return {
    ...summary(collection),
    slugFieldName: collection.slugFieldName,
    managedBy: collection.managedBy,
    fields: jsonValue(fields) || [],
    items: items || [],
  };
}

/**
 * Read the project without calling any Framer mutation method.
 * The returned value is plain JSON and can be written by a CLI or returned by a serverless route.
 */
export async function collectProject(framer, options = {}) {
  const secret = options.secret;
  const errors = [];
  const warnings = [];
  const references = new Set();
  const assets = new Set();
  const nodes = new Map();
  const attemptedNodes = new Set();
  const maxNodes = options.maxNodes ?? 1000;

  const project = await attempt("project", () => framer.getProjectInfo(), errors, secret);
  if (project?.id && options.expectedProjectId && project.id !== options.expectedProjectId) {
    throw new Error(
      `Framer project identity mismatch: expected ${options.expectedProjectId}, received ${project.id}`,
    );
  }
  const publishInfo = await attempt("publishInfo", () => framer.getPublishInfo(), errors, secret);

  const pages = (await attempt("pages", () => framer.getNodesWithType("WebPageNode"), errors, secret)) || [];
  const components =
    (await attempt("components", () => framer.getNodesWithType("ComponentNode"), errors, secret)) || [];
  const layouts =
    (await attempt(
      "layouts",
      () => framer.getNodesWithType("LayoutTemplateNode"),
      errors,
      secret,
    )) || [];
  const canvasRoot =
    typeof framer.getCanvasRoot === "function"
      ? await attempt("canvasRoot", () => framer.getCanvasRoot(), errors, secret)
      : null;
  const collections = (await attempt("collections", () => framer.getCollections(), errors, secret)) || [];
  const codeFiles = (await attempt("codeFiles", () => framer.getCodeFiles(), errors, secret)) || [];

  const pageSummaries = pages.map(summary);
  const componentSummaries = components.map(summary);
  const layoutSummaries = layouts.map(summary);

  for (const page of pages) {
    if (validNodeId(page.id)) references.add(page.id);
    if (validNodeId(page.$layoutTemplateId)) references.add(page.$layoutTemplateId);
    if (validNodeId(page.$parentId)) references.add(page.$parentId);
  }
  for (const component of components) {
    if (validNodeId(component.id)) references.add(component.id);
    if (validNodeId(component.$parentId)) references.add(component.$parentId);
  }
  for (const layout of layouts) {
    if (validNodeId(layout.id)) references.add(layout.id);
    if (validNodeId(layout.$parentId)) references.add(layout.$parentId);
  }
  if (canvasRoot && validNodeId(canvasRoot.id)) references.add(canvasRoot.id);

  const collectionExports = [];
  for (const collection of collections) {
    if (!collection?.id) continue;
    collectionExports.push(await readCollection(collection, errors, secret));
  }

  const codeExports = [];
  for (const file of codeFiles) {
    const metadata = summary(file);
    const fullFile = await attempt(
      `code:${file.id}`,
      () => framer.getCodeFile(file.id),
      errors,
      secret,
    );
    const content = fullFile?.content ?? file.content;
    const exported = { ...metadata, content: typeof content === "string" ? content : null };
    codeExports.push(exported);
    if (typeof content === "string") {
      for (const match of content.matchAll(/https:\/\/framerusercontent\.com\/[^\s"'`<>\\)]+/g)) {
        assets.add(cleanAssetUrl(match[0]));
      }
    }
  }

  const settings = {};
  for (const [name, method] of [
    ["colorStyles", "getColorStyles"],
    ["textStyles", "getTextStyles"],
    ["fonts", "getFonts"],
    ["customCode", "getCustomCode"],
    ["redirects", "getRedirects"],
    ["locales", "getLocales"],
    ["vectorSets", "getVectorSets"],
  ]) {
    if (typeof framer[method] !== "function") continue;
    const value = await attempt(name, () => framer[method](), errors, secret);
    if (value !== null && value !== undefined) {
      settings[name] = jsonValue(value);
      if (Array.isArray(value)) {
        for (const item of value) {
          if (validNodeId(item?.id)) references.add(item.id);
        }
      }
    }
  }

  for (const collection of collectionExports) {
    collectReferences(collection, references, assets);
  }
  for (const file of codeExports) collectReferences(file, references, assets);
  collectReferences(settings, references, assets);

  // Read root/page/component/layout nodes through the agent serializer, which returns plain JSON.
  const queue = [...references];
  while (queue.length && attemptedNodes.size < maxNodes) {
    const id = queue.shift();
    if (!validNodeId(id) || attemptedNodes.has(id)) continue;
    attemptedNodes.add(id);
    let node = await attempt(
      `node:${id}`,
      () => callAgent(framer, "getNodeForAgent", "getNode", { id }, { pagePath: "/" }),
      errors,
      secret,
    );
    if (!node && typeof framer.getNode === "function") {
      node = await attempt(
        `node:${id}:fallback`,
        () => framer.getNode(id),
        errors,
        secret,
      );
    }
    if (!node) {
      warnings.push(`Node ${id} was not readable; see errors.`);
      continue;
    }
    const plainNode = jsonValue(node);
    nodes.set(id, plainNode);
    const nextReferences = new Set();
    const nextAssets = new Set();
    collectReferences(plainNode, nextReferences, nextAssets);
    for (const asset of nextAssets) assets.add(asset);
    for (const reference of nextReferences) {
      if (!attemptedNodes.has(reference) && !nodes.has(reference) && !queue.includes(reference)) {
        queue.push(reference);
      }
    }
  }
  if (queue.length) warnings.push(`Node reference queue was capped at ${maxNodes} nodes.`);

  return {
    project: jsonValue(project),
    publishInfo: jsonValue(publishInfo),
    pages: pageSummaries,
    components: componentSummaries,
    layouts: layoutSummaries,
    collections: collectionExports,
    codeFiles: codeExports,
    settings,
    nodes: [...nodes.entries()].map(([id, node]) => ({ id, node })),
    assets: [...assets].sort().map((url) => ({ url })),
    errors,
    warnings,
  };
}
