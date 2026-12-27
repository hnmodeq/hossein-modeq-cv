export const DEFAULT_PROJECT_URL =
  "https://framer.com/projects/Nostalgia-Computer-copy--UWQe2r8MlthvfAMEx3lc-iFpWo";
export const DEFAULT_PROJECT_ID =
  "191cfe38cb36e6e5bea0ab7b451509d8fdf8086f3dd716b2024180f8e329b80e";

// Only keys whose values are node IDs (or token references) belong in the
// node-reading queue. Style preset values such as "Body" and "Quote" are
// labels, not node IDs, and codeFile/... values are exported separately.
const NODE_REFERENCE_KEYS = new Set([
  "$layoutTemplateId",
  "component",
  // CMS items are CollectionItemNode roots, not descendants of the static
  // WebPageNode trees. Their nodeId must be read explicitly.
  "nodeId",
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

function isModuleSourceUrl(value) {
  try {
    const url = new URL(value);
    if (!/(^|\.)framerusercontent\.com$/i.test(url.hostname)) return false;
    if (!/^\/(?:modules|sites)\//i.test(url.pathname)) return false;
    return /\.(?:cjs|mjs|js)$/i.test(url.pathname);
  } catch {
    return false;
  }
}

export function collectReferences(value, references, assets, moduleUrls) {
  const visit = (item) => {
    if (typeof item === "string") {
      for (const match of item.matchAll(/https:\/\/framerusercontent\.com\/[^\s"'`<>\\)]+/g)) {
        const url = cleanAssetUrl(match[0]);
        if (isModuleSourceUrl(url)) {
          // Module source is runtime code, not an image/font/media asset.
          // Retain it separately when a module collector is supplied.
          if (moduleUrls) moduleUrls.add(url);
        } else {
          assets.add(url);
        }
      }
      for (const match of item.matchAll(/var\(--token-([A-Za-z0-9_-]+)\)/g)) {
        if (validNodeId(match[1])) references.add(match[1]);
      }
      return;
    }
    if (!item || typeof item !== "object") return;
    for (const [key, child] of Object.entries(item)) {
      if (typeof child === "string" && validNodeId(child) && NODE_REFERENCE_KEYS.has(key)) {
        references.add(child);
      }
      visit(child);
    }
  };
  visit(value);
}

function arrayValue(value) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== "object") return null;
  for (const key of ["nodes", "items", "results"]) {
    if (Array.isArray(value[key])) {
      return value[key].map((entry) => entry?.node ?? entry);
    }
  }
  if (value.node && typeof value.node === "object") return [value.node];
  if (validNodeId(value.id)) return [value];
  return null;
}

function extractNode(value, id) {
  const values = arrayValue(value);
  if (!values) return null;
  return values.find((entry) => entry?.id === id) || values[0] || null;
}

async function attempt(label, callback, errors, secret) {
  try {
    return await callback();
  } catch (error) {
    errors.push({ label, error: errorMessage(error, secret) });
    return null;
  }
}

async function readType(framer, type, label, pagePath, errors, fallbacks, secret) {
  let lastError = null;
  const tryAgent = async () => {
    try {
      const value = await callAgent(
        framer,
        "getNodesOfTypesForAgent",
        "getNodesOfTypes",
        { types: [type] },
        { pagePath },
      );
      return arrayValue(value);
    } catch (error) {
      lastError = error;
      return null;
    }
  };
  const tryDirect = async () => {
    if (typeof framer.getNodesWithType !== "function") return null;
    try {
      return await framer.getNodesWithType(type);
    } catch (error) {
      lastError = error;
      return null;
    }
  };

  // The plugin's LayoutTemplateNode deserializer can reject a valid node.
  // Prefer the agent serializer for that type and retain the direct method as
  // a fallback rather than repeating the failing call indefinitely.
  if (type === "LayoutTemplateNode") {
    const agentNodes = await tryAgent();
    if (agentNodes) return agentNodes;
    fallbacks.push({ label: `${label}:agent`, error: errorMessage(lastError, secret) });
    const directNodes = await tryDirect();
    if (directNodes) return directNodes;
  } else {
    const directNodes = await tryDirect();
    if (directNodes) return directNodes;
    if (lastError) fallbacks.push({ label: `${label}:direct`, error: errorMessage(lastError, secret) });
    const agentNodes = await tryAgent();
    if (agentNodes) return agentNodes;
  }

  if (!lastError) lastError = new Error(`${type} read is not available`);
  errors.push({ label, error: errorMessage(lastError, secret) });
  return [];
}

async function readNode(framer, id, pagePath, errors, fallbacks, secret) {
  let lastError = null;
  try {
    const value = await callAgent(
      framer,
      "getNodeForAgent",
      "getNode",
      { id },
      { pagePath },
    );
    const node = extractNode(value, id);
    if (node) return node;
  } catch (error) {
    lastError = error;
  }

  if (typeof framer.getNode === "function") {
    try {
      const node = await framer.getNode(id);
      if (node) return node;
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError) {
    fallbacks.push({ label: `node:${id}:agent`, error: errorMessage(lastError, secret) });
    errors.push({ label: `node:${id}`, error: errorMessage(lastError, secret) });
  }
  return null;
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

function isFontObject(value) {
  return (
    value &&
    typeof value === "object" &&
    typeof value.selector === "string" &&
    typeof value.family === "string" &&
    ("url" in value || "weight" in value || "style" in value)
  );
}

function contextFontFamilies(context) {
  if (typeof context !== "string") return new Set();
  const families = new Set();
  // Agent context starts with the project's font family/fallback pairs.
  const heading = context.split("\n\n###")[0];
  for (const match of heading.matchAll(/\["([^"\]]+)"(?:,"([^"\]]+)")?\]/g)) {
    if (match[1]) families.add(match[1]);
    if (match[2]) families.add(match[2]);
  }
  return families;
}

function collectFontFamilies(value, families, explicitFonts) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collectFontFamilies(item, families, explicitFonts);
    return;
  }
  if (isFontObject(value)) {
    families.add(value.family);
    explicitFonts.set(value.selector, jsonValue(value));
  }
  if (typeof value.fontName === "string") families.add(value.fontName);
  for (const child of Object.values(value)) collectFontFamilies(child, families, explicitFonts);
}

function fontMatches(font, request) {
  if (font.family !== request.family) return false;
  if (request.weight !== undefined && request.weight !== null && font.weight !== null && font.weight !== undefined) {
    if (Number(font.weight) !== Number(request.weight)) return false;
  }
  if (request.style && font.style && font.style !== request.style) return false;
  return true;
}

function selectProjectFonts(catalog, sources, context, includeGlobalCatalog) {
  const families = contextFontFamilies(context);
  const explicitFonts = new Map();
  const requests = [];
  const selectors = new Set();

  for (const source of sources) {
    collectFontFamilies(source, families, explicitFonts);
    const visit = (value) => {
      if (typeof value === "string") {
        // Control values are often JSON strings containing fontSelector.
        if (value.includes("fontSelector")) {
          try {
            const parsed = JSON.parse(value);
            const visitParsed = (item) => {
              if (!item || typeof item !== "object") return;
              if (typeof item.fontSelector === "string") selectors.add(item.fontSelector);
              for (const child of Object.values(item)) visitParsed(child);
            };
            visitParsed(parsed);
          } catch {
            // A plain string is handled by the selector matching below.
          }
        }
        if (value.startsWith("GF;") || value.startsWith("CUSTOMV2;")) selectors.add(value);
        return;
      }
      if (!value || typeof value !== "object") return;
      if (isFontObject(value)) {
        selectors.add(value.selector);
        explicitFonts.set(value.selector, jsonValue(value));
      }
      if (typeof value.fontName === "string") {
        requests.push({
          family: value.fontName,
          weight: value.fontWeight,
          style: value.fontStyle,
        });
      }
      for (const child of Object.values(value)) visit(child);
    };
    visit(source);
  }

  // Match selectors only against families actually referenced by the project.
  // This avoids scanning the global catalog as though it were project data.
  const candidateFonts = catalog.filter((font) => families.has(font.family));
  const candidateSelectors = candidateFonts.map((font) => font.selector);
  const visitSelectors = (value) => {
    if (typeof value === "string") {
      for (const selector of candidateSelectors) {
        if (value.includes(selector)) selectors.add(selector);
      }
      return;
    }
    if (!value || typeof value !== "object") return;
    for (const child of Object.values(value)) visitSelectors(child);
  };
  for (const source of sources) visitSelectors(source);

  for (const selector of selectors) {
    const font = catalog.find((entry) => entry.selector === selector);
    if (font) families.add(font.family);
  }

  const selected = catalog.filter(
    (font) =>
      selectors.has(font.selector) || requests.some((request) => fontMatches(font, request)),
  );
  const bySelector = new Map(selected.map((font) => [font.selector, jsonValue(font)]));
  for (const [selector, font] of explicitFonts) bySelector.set(selector, font);

  const projectFonts = [...bySelector.values()];
  const fonts = includeGlobalCatalog
    ? [...catalog.map(jsonValue), ...projectFonts]
    : projectFonts;
  const selectedUrls = new Set();
  for (const font of projectFonts) {
    if (typeof font.url === "string" && font.url) selectedUrls.add(cleanAssetUrl(font.url));
  }

  const requestedFamilies = new Set([...families, ...requests.map((request) => request.family)]);
  const resolvedFamilies = new Set(
    projectFonts.filter((font) => font.url).map((font) => font.family),
  );
  const unresolvedFamilies = [...requestedFamilies].filter(
    (family) => !resolvedFamilies.has(family),
  );

  return {
    fonts,
    urls: selectedUrls,
    unresolvedFamilies,
    catalog: {
      total: catalog.length,
      included: fonts.length,
      globalCatalogIncluded: includeGlobalCatalog,
    },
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
  const fallbacks = [];
  const references = new Set();
  const assets = new Set();
  const moduleUrls = new Set();
  const nodes = new Map();
  const attemptedNodes = new Set();
  const maxNodes = options.maxNodes ?? 1000;
  const pagePath = options.pagePath ?? "/";
  const includeGlobalFontCatalog = options.includeGlobalFontCatalog === true;

  const project = await attempt("project", () => framer.getProjectInfo(), errors, secret);
  if (project?.id && options.expectedProjectId && project.id !== options.expectedProjectId) {
    throw new Error(
      `Framer project identity mismatch: expected ${options.expectedProjectId}, received ${project.id}`,
    );
  }
  const publishInfo = await attempt("publishInfo", () => framer.getPublishInfo(), errors, secret);

  const pages = await readType(
    framer,
    "WebPageNode",
    "pages",
    pagePath,
    errors,
    fallbacks,
    secret,
  );
  const components = await readType(
    framer,
    "ComponentNode",
    "components",
    pagePath,
    errors,
    fallbacks,
    secret,
  );
  let layouts = await readType(
    framer,
    "LayoutTemplateNode",
    "layouts",
    pagePath,
    errors,
    fallbacks,
    secret,
  );
  const canvasRoot =
    typeof framer.getCanvasRoot === "function"
      ? await attempt("canvasRoot", () => framer.getCanvasRoot(), errors, secret)
      : null;
  const collections = (await attempt("collections", () => framer.getCollections(), errors, secret)) || [];
  const codeFiles = (await attempt("codeFiles", () => framer.getCodeFiles(), errors, secret)) || [];

  const layoutIds = new Set();
  const layoutVisitSeen = new WeakSet();
  const collectLayoutIds = (value) => {
    if (!value || typeof value !== "object" || layoutVisitSeen.has(value)) return;
    layoutVisitSeen.add(value);
    if (typeof value.$layoutTemplateId === "string" && validNodeId(value.$layoutTemplateId)) {
      layoutIds.add(value.$layoutTemplateId);
    }
    for (const child of Object.values(value)) collectLayoutIds(child);
  };
  collectLayoutIds(pages);
  collectLayoutIds(components);

  const layoutById = new Map(layouts.map((layout) => [layout.id, layout]));
  // If bulk layout reading was unsupported, known page layout IDs still give
  // us a precise, read-only fallback through getNodeForAgent.
  for (const id of layoutIds) {
    if (layoutById.has(id) || attemptedNodes.has(id)) continue;
    const layout = await readNode(framer, id, pagePath, errors, fallbacks, secret);
    if (layout) {
      layoutById.set(id, layout);
      references.add(id);
    }
  }
  layouts = [...layoutById.values()];

  for (const page of pages) {
    if (validNodeId(page.id)) references.add(page.id);
    if (validNodeId(page.$layoutTemplateId)) references.add(page.$layoutTemplateId);
  }
  for (const component of components) {
    if (validNodeId(component.id)) references.add(component.id);
  }
  for (const layout of layouts) {
    if (validNodeId(layout.id)) references.add(layout.id);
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
      collectReferences(content, new Set(), assets, moduleUrls);
    }
  }

  const settings = {};
  let fontCatalog = [];
  let rawVectorSets = [];
  for (const [name, method] of [
    ["colorStyles", "getColorStyles"],
    ["textStyles", "getTextStyles"],
    ["customCode", "getCustomCode"],
    ["redirects", "getRedirects"],
    ["locales", "getLocales"],
  ]) {
    if (typeof framer[method] !== "function") continue;
    const value = await attempt(name, () => framer[method](), errors, secret);
    if (value !== null && value !== undefined) settings[name] = jsonValue(value);
  }
  if (typeof framer.getFonts === "function") {
    const value = await attempt("fonts", () => framer.getFonts(), errors, secret);
    if (Array.isArray(value)) fontCatalog = value;
  }
  if (typeof framer.getVectorSets === "function") {
    const value = await attempt("vectorSets", () => framer.getVectorSets(), errors, secret);
    if (Array.isArray(value)) {
      rawVectorSets = value;
      settings.vectorSets = jsonValue(value);
    }
  }

  let context = null;
  try {
    context = await callAgent(framer, "getAgentContext", "getContext", { pagePath });
  } catch (error) {
    fallbacks.push({ label: "context", error: errorMessage(error, secret) });
  }

  // Style and color IDs are canvas nodes; vector-set IDs are not. Vector sets
  // are read through their own read-only items API below.
  for (const name of ["colorStyles", "textStyles"]) {
    for (const item of settings[name] || []) {
      if (validNodeId(item?.id)) references.add(item.id);
    }
  }

  const settingsForReferences = { ...settings };
  delete settingsForReferences.fonts;
  for (const collection of collectionExports) collectReferences(collection, references, assets, moduleUrls);
  for (const file of codeExports) collectReferences(file, references, assets, moduleUrls);
  collectReferences(settingsForReferences, references, assets, moduleUrls);

  const drainNodes = async () => {
    const queue = [...references].filter((id) => !attemptedNodes.has(id) && !nodes.has(id));
    while (queue.length && attemptedNodes.size < maxNodes) {
      const id = queue.shift();
      if (!validNodeId(id) || attemptedNodes.has(id) || nodes.has(id)) continue;
      attemptedNodes.add(id);
      const node = await readNode(framer, id, pagePath, errors, fallbacks, secret);
      if (!node) {
        warnings.push(`Node ${id} was not readable; see errors.`);
        continue;
      }
      const plainNode = jsonValue(node);
      nodes.set(id, plainNode);
      if (plainNode.type === "LayoutTemplateNode") layoutById.set(id, plainNode);
      collectLayoutIds(plainNode);
      const nextReferences = new Set();
      const nextAssets = new Set();
      collectReferences(plainNode, nextReferences, nextAssets, moduleUrls);
      for (const asset of nextAssets) assets.add(asset);
      for (const reference of nextReferences) {
        if (!attemptedNodes.has(reference) && !nodes.has(reference) && !queue.includes(reference)) {
          queue.push(reference);
        }
      }
    }
    if (queue.length) warnings.push(`Node reference queue was capped at ${maxNodes} nodes.`);
  };
  await drainNodes();

  // A page read can reveal a layout ID even when the initial page summary did
  // not contain it. Resolve that case once, then drain any new references.
  for (const id of layoutIds) {
    if (layoutById.has(id) || nodes.has(id)) continue;
    const layout = await readNode(framer, id, pagePath, errors, fallbacks, secret);
    if (layout) {
      const plainLayout = jsonValue(layout);
      layoutById.set(id, plainLayout);
      nodes.set(id, plainLayout);
      collectReferences(plainLayout, references, assets, moduleUrls);
    }
  }
  await drainNodes();

  // Read vector items through their dedicated API, never as canvas nodes.
  const vectorSets = [];
  for (const set of rawVectorSets.length ? rawVectorSets : settings.vectorSets || []) {
    let items;
    let itemsRead = false;
    let lastError = null;
    // Plugin VectorSet instances expose getItems(); agent-only connections
    // use the dedicated getVectorSetItems method instead.
    if (typeof set.getItems === "function") {
      try {
        const value = await set.getItems();
        if (arrayValue(value)) {
          items = value;
          itemsRead = true;
        }
      } catch (error) {
        lastError = error;
      }
    }
    if (!itemsRead) {
      try {
        const value = await callAgent(framer, "getVectorSetItems", "getVectorSetItems", set.id);
        if (arrayValue(value)) {
          items = value;
          itemsRead = true;
        }
      } catch (error) {
        lastError = error;
      }
    }
    const plainItems = itemsRead ? arrayValue(items) || [] : [];
    const exportedSet = { ...jsonValue(set), items: plainItems.map(jsonValue) };
    vectorSets.push(exportedSet);
    for (const item of plainItems) {
      // Module JavaScript is retained in moduleUrls by collectReferences;
      // icon.svg and other media remain ordinary downloadable assets.
      collectReferences(item, references, assets, moduleUrls);
    }
    if (!itemsRead) {
      warnings.push(`Vector set ${set.id} items were not readable; see errors.`);
      if (lastError) {
        errors.push({ label: `vectorSet:${set.id}:items`, error: errorMessage(lastError, secret) });
      }
    }
  }
  if (settings.vectorSets) settings.vectorSets = vectorSets;
  await drainNodes();
  const layoutNodes = [...layoutById.values()].map(jsonValue);
  layouts = layoutNodes.map((layout) => summary(layout));

  // Only fonts referenced by project source, styles, controls, or context are
  // included by default. The global catalog is metadata, not a pile of assets
  // to download. Direct custom font objects (for example Raqami) are retained.
  const fontSources = [
    collectionExports,
    codeExports,
    settingsForReferences,
    [...nodes.values()],
    vectorSets,
  ];
  const selectedFonts = selectProjectFonts(
    fontCatalog,
    fontSources,
    context,
    includeGlobalFontCatalog,
  );
  settings.fonts = selectedFonts.fonts;

  // Custom fonts can be absent from the global catalog even though a direct
  // getFont lookup still exposes their downloadable font object. Try that
  // read-only lookup before declaring a project font unresolved.
  for (const family of selectedFonts.unresolvedFamilies) {
    if (typeof framer.getFont !== "function") continue;
    try {
      const font = await framer.getFont(family);
      if (!font || !isFontObject(font)) continue;
      const plainFont = jsonValue(font);
      if (!settings.fonts.some((entry) => entry.selector === plainFont.selector)) {
        settings.fonts.push(plainFont);
      }
      if (typeof plainFont.url === "string" && plainFont.url) {
        const url = cleanAssetUrl(plainFont.url);
        selectedFonts.urls.add(url);
        assets.add(url);
      }
    } catch (error) {
      fallbacks.push({ label: `font:${family}`, error: errorMessage(error, secret) });
    }
  }
  selectedFonts.unresolvedFamilies = selectedFonts.unresolvedFamilies.filter(
    (family) =>
      !settings.fonts.some(
        (font) => font.family === family && typeof font.url === "string" && font.url,
      ),
  );
  for (const url of selectedFonts.urls) assets.add(url);
  for (const family of selectedFonts.unresolvedFamilies) {
    warnings.push(`Font family ${family} has no resolved downloadable font asset.`);
  }

  return {
    project: jsonValue(project),
    publishInfo: jsonValue(publishInfo),
    pages: pages.map(summary),
    components: components.map(summary),
    layouts,
    layoutNodes,
    collections: collectionExports,
    codeFiles: codeExports,
    settings,
    context: typeof context === "string" ? context : null,
    fontCatalog: selectedFonts.catalog,
    nodes: [...nodes.entries()].map(([id, node]) => ({ id, node })),
    assets: [...assets].sort().map((url) => ({ url })),
    moduleUrls: [...moduleUrls].sort().map((url) => ({ url })),
    errors,
    warnings,
    fallbacks,
  };
}
