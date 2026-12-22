import { randomUUID } from "node:crypto";

const apiRoot = process.env.CONTENTFLOW_API_ROOT || "http://127.0.0.1:8787";
const pluginId = "local.contentflow.free-stock-media-studio";
const channelName = "Teste Free Stock Media";
const projectTitle = "Validação funcional do Free Stock Media";

const searches = [
  ["mountain sunrise landscape", "sunrise mountains", "mountain nature", "image"],
  ["ocean waves aerial view", "ocean coast aerial", "sea waves", "video"],
  ["modern city skyline at dusk", "city skyline evening", "urban skyline", "image"],
  ["busy pedestrian crossing timelapse", "people crossing street", "city pedestrians", "video"],
  ["sustainable agriculture field drone", "green farm field", "agriculture landscape", "image"],
  ["tractor harvesting wheat field", "farm harvest tractor", "wheat harvest", "video"],
  ["astronaut viewing earth from orbit", "astronaut space earth", "earth from space", "image"],
  ["rocket launch smoke and flames", "space rocket launch", "rocket liftoff", "video"],
  ["tropical rainforest canopy", "rainforest trees", "tropical forest", "image"],
  ["waterfall in slow motion", "waterfall nature", "falling water", "video"],
  ["solar panels clean energy", "solar energy panels", "renewable energy", "image"],
  ["wind turbines rotating at sunset", "wind farm turbines", "wind energy", "video"],
  ["cybersecurity data center", "server room security", "data center", "image"],
  ["computer server racks tracking shot", "server room racks", "data center servers", "video"],
  ["remote work home office", "person working from home", "home office", "image"],
  ["hands typing on laptop close up", "typing laptop", "computer keyboard hands", "video"],
  ["healthy food colorful vegetables", "fresh vegetables", "healthy food", "image"],
  ["chef preparing fresh meal", "cooking food kitchen", "chef cooking", "video"],
  ["electric car charging station", "electric vehicle charging", "car charger", "image"],
  ["electric vehicle highway aerial", "car driving highway", "vehicle road aerial", "video"],
  ["historical library old books", "old books library", "antique books", "image"],
  ["archive documents turning pages", "old book pages", "historical documents", "video"],
  ["elephant in African savanna", "elephant wildlife", "African elephant", "image"],
  ["birds flying over wetlands", "birds flying nature", "wetland birds", "video"],
  ["coffee beans on rustic table", "roasted coffee beans", "coffee beans", "image"],
  ["coffee brewing close up", "pouring coffee", "coffee preparation", "video"],
  [
    "construction workers building site",
    "construction site workers",
    "building construction",
    "image",
  ],
  ["crane construction timelapse", "construction crane", "building site", "video"],
  ["medical laboratory research", "scientist laboratory", "medical research", "image"],
  ["scientist using microscope", "laboratory microscope", "science research", "video"],
  ["family hiking nature trail", "family hiking", "nature trail", "image"],
  ["hikers walking mountain path", "people hiking mountain", "hiking trail", "video"],
  ["tropical beach empty shoreline", "tropical beach", "ocean shoreline", "image"],
  ["ocean coastline drone footage", "coastline aerial", "beach drone", "video"],
  ["small business storefront", "local shop exterior", "small store", "image"],
  ["entrepreneur packing online orders", "packing packages", "small business shipping", "video"],
  ["education classroom students", "students classroom", "school classroom", "image"],
  ["teacher writing on whiteboard", "teacher classroom", "education lesson", "video"],
  ["recycling sorting facility", "recycling center", "waste sorting", "image"],
  ["plastic recycling conveyor belt", "recycling conveyor", "waste processing", "video"],
  ["storm clouds over city", "dark storm clouds", "city storm", "image"],
  ["lightning thunderstorm landscape", "lightning storm", "thunderstorm", "video"],
  ["ancient ruins archaeology", "historic ruins", "ancient architecture", "image"],
  ["archaeological excavation team", "archaeology excavation", "dig site", "video"],
  ["public transport subway station", "metro station", "train platform", "image"],
  ["train arriving at platform", "passenger train station", "railway platform", "video"],
  ["fitness gym equipment", "modern gym", "exercise equipment", "image"],
  ["athlete running outdoors slow motion", "person running outdoors", "runner exercise", "video"],
  [
    "abstract blue technology background",
    "blue digital background",
    "technology background",
    "image",
  ],
  ["digital network animation", "digital data network", "technology animation", "video"],
];

const briefs = searches.map(([primary, fallback1, fallback2, media], index) => ({
  brief_id: `asset-${String(index + 1).padStart(3, "0")}`,
  start_seconds: index * 5,
  end_seconds: index * 5 + 5,
  transcript_excerpt: `Trecho visual de teste ${index + 1}`,
  primary_query: primary,
  fallback_query_1: fallback1,
  fallback_query_2: fallback2,
  media_preference: media,
  orientation: "landscape",
  visual_intent: "Asset stock horizontal, nítido e adequado para edição de vídeo.",
  negative_terms: "logo, watermark, text overlay, illustration",
}));

const textField = (id, label, key, required = false) => ({
  id,
  label,
  key,
  shape: { kind: "content", family: "text", cardinality: "one", representation: "inline" },
  required,
});
const numberField = (id, label, key, required = false) => ({
  id,
  label,
  key,
  shape: { kind: "control", control: "number", cardinality: "one" },
  required,
});
const urlField = (id, label, key, required = false) => ({
  id,
  label,
  key,
  shape: { kind: "control", control: "url", cardinality: "one" },
  required,
});
const briefRecordMany = {
  kind: "record",
  cardinality: "many",
  fields: [
    textField("brief-id", "ID do trecho", "brief_id", true),
    numberField("brief-start", "Início", "start_seconds", true),
    numberField("brief-end", "Fim", "end_seconds", true),
    textField("brief-query", "Busca principal", "primary_query", true),
    textField("brief-fallback-1", "Busca alternativa 1", "fallback_query_1"),
    textField("brief-fallback-2", "Busca alternativa 2", "fallback_query_2"),
    textField("brief-media", "Preferência de mídia", "media_preference", true),
    textField("brief-orientation", "Orientação", "orientation"),
    textField("brief-intent", "Intenção visual", "visual_intent"),
    textField("brief-negative", "Termos negativos", "negative_terms"),
  ],
};
const candidateRecordMany = {
  kind: "record",
  cardinality: "many",
  fields: [
    textField("candidate-brief-id", "ID do trecho", "brief_id"),
    textField("candidate-asset-id", "ID do asset", "asset_id"),
    textField("candidate-external-id", "ID externo", "external_id"),
    textField("candidate-provider", "Fonte", "provider"),
    textField("candidate-media", "Tipo", "media_type"),
    urlField("candidate-preview", "Prévia", "preview_url"),
    urlField("candidate-source", "Página original", "source_url"),
    textField("candidate-attribution", "Atribuição", "attribution"),
    textField("candidate-license", "Licença", "license_name"),
    urlField("candidate-license-url", "URL da licença", "license_url"),
  ],
};
const assetRecordMany = {
  kind: "record",
  cardinality: "many",
  fields: [
    textField("file-brief-id", "ID do trecho", "brief_id"),
    textField("file-asset-id", "ID do asset", "asset_id"),
    textField("file-provider", "Fonte", "provider"),
    textField("file-media", "Tipo", "media_type"),
    urlField("file-url", "Arquivo", "file_url"),
    textField("file-mime", "MIME", "mime_type"),
    numberField("file-size", "Tamanho", "file_size"),
    textField("file-sha", "SHA-256", "sha256"),
    textField("file-attribution", "Atribuição", "attribution"),
    textField("file-license", "Licença", "license_name"),
    urlField("file-license-url", "URL da licença", "license_url"),
  ],
};
const method = {
  contractVersion: 3,
  name: "Planejar, buscar e materializar assets visuais",
  processType: "assets",
  blocks: [
    {
      id: "assets-visual-briefs",
      type: "CRIAR",
      operator: "Humano",
      name: "Planejar buscas visuais por trecho",
      instructions:
        "Forneça um briefing visual por trecho do vídeo. Em uso real, esta entrega pode ser produzida por uma IA a partir do roteiro ou SRT; neste teste ela isola o Free Stock Media com dados predeterminados.",
      inputs: [],
      outputs: [
        {
          id: "assets-visual-briefs-output",
          label: "Briefings visuais",
          key: "asset_briefs",
          shape: briefRecordMany,
          required: true,
          presentation: { renderer: "table" },
        },
      ],
      parameters: [],
      order: 0,
    },
    {
      id: "assets-search-stock",
      type: "BUSCAR",
      operator: "Código",
      name: "Buscar o melhor asset para cada trecho",
      instructions:
        "Pesquise cada briefing nas fontes stock disponíveis, aplique os critérios de qualidade, licença e orientação e preserve um candidato ranqueado por trecho.",
      inputs: [
        {
          id: "assets-search-stock-briefs",
          label: "Briefings visuais",
          shape: briefRecordMany,
          binding: {
            kind: "previous_block",
            blockId: "assets-visual-briefs",
            outputKey: "asset_briefs",
          },
          portKey: "asset_briefs",
          presentation: { renderer: "table" },
        },
      ],
      outputs: [
        {
          id: "assets-search-stock-results",
          label: "Sugestões de assets por trecho",
          key: "selected_assets",
          shape: candidateRecordMany,
          required: true,
          portKey: "selected_assets",
          presentation: { renderer: "cards" },
        },
      ],
      plugin: {
        pluginId,
        pluginVersion: "1.0.1",
        capabilityId: "search-stock-by-briefs",
        configuration: {
          providerStrategy: "balanced_fallback",
          provider: "all",
          minimumCandidatesPerBrief: 2,
          maximumCandidatesPerBrief: 8,
          maximumFallbackQueries: 2,
          mediaPolicy: "follow_brief",
          minimumImageWidth: 1280,
          minimumVideoWidth: 1280,
          minimumVideoDuration: 3,
          maximumVideoDuration: 30,
          minimumQualityScore: 55,
          strictOrientation: false,
          licenseProfile: "commercial_safe",
          safeSearch: true,
        },
        connectionRequired: false,
      },
      parameters: [],
      order: 1,
    },
    {
      id: "assets-validate-stock",
      type: "VALIDAR",
      operator: "Humano",
      name: "Validar os assets encontrados",
      instructions:
        "Revise os candidatos desta execução, confira adequação editorial, fonte, licença e atribuição e aprove os itens que seguirão para download.",
      inputs: [],
      outputs: [
        {
          id: "assets-validate-stock-selected",
          label: "Assets aprovados",
          key: "selected_values",
          shape: candidateRecordMany,
          required: true,
          optionsSourceBlockId: "assets-search-stock",
          optionsSourceKey: "selected_assets",
          presentation: { renderer: "cards" },
        },
      ],
      validation: {
        targetBlockId: "assets-search-stock",
        targetOutputKey: "selected_assets",
        mode: "select_many",
        onReject: "retry_target",
        maxAttempts: 3,
        retryMode: "full",
      },
      parameters: [],
      order: 2,
    },
    {
      id: "assets-download-stock",
      type: "CRIAR",
      operator: "Código",
      name: "Materializar os assets aprovados",
      instructions:
        "Baixe somente os candidatos aprovados e preserve a relação com o trecho, a proveniência, a licença e a atribuição de cada arquivo.",
      inputs: [
        {
          id: "assets-download-stock-selected",
          label: "Assets aprovados",
          shape: candidateRecordMany,
          binding: {
            kind: "previous_block",
            blockId: "assets-validate-stock",
            outputKey: "selected_values",
          },
          portKey: "selected_assets",
          presentation: { renderer: "cards" },
        },
      ],
      outputs: [
        {
          id: "assets-download-stock-files",
          label: "Assets visuais materializados",
          key: "assets",
          shape: assetRecordMany,
          required: true,
          portKey: "assets",
          presentation: { renderer: "file-list" },
        },
        {
          id: "assets-download-stock-images",
          label: "Imagens finais",
          key: "images",
          shape: {
            kind: "content",
            family: "image",
            cardinality: "many",
            representation: "artifact",
          },
          required: false,
          portKey: "images",
          presentation: { renderer: "image-gallery" },
        },
        {
          id: "assets-download-stock-videos",
          label: "Vídeos finais",
          key: "videos",
          shape: {
            kind: "content",
            family: "video",
            cardinality: "many",
            representation: "artifact",
          },
          required: false,
          portKey: "videos",
          presentation: { renderer: "video-player" },
        },
      ],
      plugin: {
        pluginId,
        pluginVersion: "1.0.1",
        capabilityId: "download-selected-stock-assets",
        configuration: {},
        connectionRequired: false,
      },
      parameters: [],
      order: 3,
    },
  ],
};

const now = new Date().toISOString();
const channels = await request("/api/channels");
let channel = channels.find((item) => item.name === channelName);
if (!channel) {
  channel = await request("/api/channels", {
    method: "POST",
    body: {
      id: `ch-free-stock-${randomUUID()}`,
      name: channelName,
      handle: "",
      color: "#0EA5E9",
      subscribers: "—",
      description: "Canal de validação funcional do Free Stock Media Studio.",
      niche: "Teste de assets visuais",
      language: "PT-BR",
      activeProjects: 0,
      frequency: "Sob demanda",
      nextPublish: "",
      currentProjectProgress: 0,
      status: "healthy",
      trend: [],
      methods: Object.fromEntries(
        [
          "theme",
          "title",
          "thumbnail",
          "script",
          "narration",
          "assets",
          "editing",
          "publishing",
        ].map((processType) => [
          processType,
          {
            contractVersion: 3,
            name: `Método de ${processType}`,
            processType,
            blocks: [],
          },
        ]),
      ),
      createdAt: now,
      definitionRevision: 0,
    },
  });
}

const saved = await request(`/api/channels/${channel.id}/methods/assets`, {
  method: "PUT",
  body: { ...method, definitionRevision: channel.definitionRevision ?? 0 },
});
method.blocks = saved.method.blocks;

const channelProjects = await request(`/api/projects?channelId=${encodeURIComponent(channel.id)}`);
let project;
let existingExecution;
for (const candidateProject of channelProjects.filter((item) => item.title === projectTitle)) {
  const executions = await request(
    `/api/executions?projectId=${encodeURIComponent(candidateProject.id)}`,
  );
  const active = executions.find(
    (execution) => !["completed", "cancelled"].includes(execution.status),
  );
  if (active) {
    project = candidateProject;
    existingExecution = active;
    break;
  }
  if (!project && executions.length === 0) project = candidateProject;
}
if (!project) {
  project = await request("/api/projects", {
    method: "POST",
    body: {
      id: `project-free-stock-${randomUUID()}`,
      title: projectTitle,
      channelId: channel.id,
      currentStage: "assets",
      state: "processing",
      progress: 0,
      deadline: "",
      duration: "",
      updatedAt: "Agora",
      createdAt: now,
      stages: Object.fromEntries(
        [
          "theme",
          "title",
          "thumbnail",
          "script",
          "narration",
          "assets",
          "editing",
          "publishing",
        ].map((processType) => [
          processType,
          processType === "assets" ? "processing" : "not_started",
        ]),
      ),
      assignee: { name: "ContentFlow", initials: "CF" },
      thumbHue: 198,
    },
  });
}

if (!existingExecution) {
  const started = await request("/api/commands", {
    method: "POST",
    body: {
      id: randomUUID(),
      action: "start",
      projectId: project.id,
      processType: "assets",
    },
  });
  existingExecution = started.result;
}
const executionId = existingExecution.id;
let initialState = await request(`/api/executions/${executionId}/state`);
if (initialState.execution.status === "failed") {
  const failedBlock = initialState.execution.blocks.find((block) => block.status === "failed");
  if (!failedBlock) throw new Error("A execução falhou sem identificar o bloco responsável.");
  await request("/api/commands", {
    method: "POST",
    body: {
      id: randomUUID(),
      action: "retry",
      executionId,
      blockId: failedBlock.blockId,
      attempt: failedBlock.attempt ?? 1,
      retryScope: "remaining",
    },
  });
  initialState = await request(`/api/executions/${executionId}/state`);
}
const briefBlockExecution = initialState.execution.blocks.find(
  (block) => block.blockId === "assets-visual-briefs",
);
if (briefBlockExecution?.status === "awaiting_human") {
  await request("/api/commands", {
    method: "POST",
    body: {
      id: randomUUID(),
      action: "completeHuman",
      executionId,
      blockId: "assets-visual-briefs",
      attempt: briefBlockExecution.attempt ?? 1,
      values: { asset_briefs: briefs },
    },
  });
}

console.log(
  JSON.stringify({
    phase: "search_started",
    channelId: channel.id,
    projectId: project.id,
    executionId,
    briefs: briefs.length,
  }),
);

let state = initialState;
const validationAlreadyCompleted = state.execution.blocks.some(
  (block) => block.blockId === "assets-validate-stock" && block.status === "completed",
);
if (!validationAlreadyCompleted) {
  state = await waitForExecution(
    executionId,
    (execution) =>
      execution.status === "awaiting_human" || ["failed", "cancelled"].includes(execution.status),
    45 * 60_000,
  );
}
assertHealthyState(state, "busca");
const searchBlock = state.execution.blocks.find((block) => block.blockId === "assets-search-stock");
const candidates = searchBlock?.values?.selected_assets;
const validCandidates = Array.isArray(candidates)
  ? candidates.filter(
      (candidate) =>
        candidate?.asset_id &&
        candidate?.media_type &&
        candidate?.provider &&
        candidate?.source_url &&
        candidate?.license_name &&
        candidate?.license_url &&
        (candidate?.download_url || candidate?.download_location),
    )
  : [];
const mediaCounts = countBy(validCandidates, (item) => item.media_type);
if (
  !Array.isArray(candidates) ||
  candidates.length !== briefs.length ||
  validCandidates.length !== briefs.length
) {
  const empty = Array.isArray(candidates)
    ? candidates
        .filter((candidate) => !candidate?.asset_id)
        .map((candidate) => ({
          brief_id: candidate?.brief_id,
          diagnostic: candidate?.diagnostic,
          reason: candidate?.reason,
        }))
    : [];
  throw new Error(
    `A busca não produziu 50 candidatos válidos: ${JSON.stringify({ total: candidates?.length, valid: validCandidates.length, mediaCounts, empty })}`,
  );
}

console.log(
  JSON.stringify({ phase: "search_completed", candidates: candidates.length, mediaCounts }),
);
const validationBlock = state.execution.blocks.find(
  (block) => block.blockId === "assets-validate-stock",
);
if (validationBlock?.status === "awaiting_human") {
  await request("/api/commands", {
    method: "POST",
    body: {
      id: randomUUID(),
      action: "completeHuman",
      executionId,
      blockId: "assets-validate-stock",
      attempt: validationBlock.attempt ?? 1,
      values: { selected_values: validCandidates },
    },
  });
}

console.log(JSON.stringify({ phase: "download_started", selected: validCandidates.length }));
state = await waitForExecution(
  executionId,
  (execution) => ["completed", "failed", "cancelled", "awaiting_output"].includes(execution.status),
  90 * 60_000,
);
assertHealthyState(state, "download");
const downloadBlock = state.execution.blocks.find(
  (block) => block.blockId === "assets-download-stock",
);
const assets = downloadBlock?.values?.assets;
if (!Array.isArray(assets) || assets.length !== briefs.length) {
  throw new Error(
    `A materialização não produziu 50 assets: ${JSON.stringify({ count: assets?.length, status: state.execution.status })}`,
  );
}
const invalidAssets = assets.filter(
  (asset) =>
    !asset?.file?.url ||
    !asset?.sha256 ||
    !asset?.file?.mimeType ||
    !(Number(asset?.file?.size) > 0),
);
if (invalidAssets.length)
  throw new Error(`${invalidAssets.length} assets finais estão incompletos.`);

const finalMediaCounts = countBy(assets, (asset) => String(asset.file.mimeType).split("/")[0]);
const uniqueHashes = new Set(assets.map((asset) => asset.sha256));
if (uniqueHashes.size !== 50)
  throw new Error(
    `Foram materializados arquivos duplicados: ${uniqueHashes.size}/50 hashes únicos.`,
  );

console.log(
  JSON.stringify({
    phase: "completed",
    channelId: channel.id,
    projectId: project.id,
    executionId,
    executionStatus: state.execution.status,
    assets: assets.length,
    finalMediaCounts,
    uniqueHashes: uniqueHashes.size,
    providers: countBy(validCandidates, (item) => item.provider),
  }),
);

function assertHealthyState(state, phase) {
  if (["failed", "cancelled"].includes(state.execution.status)) {
    throw new Error(
      `${phase} terminou em ${state.execution.status}: ${JSON.stringify({
        error: state.execution.error,
        blocks: state.execution.blocks.map((block) => ({
          blockId: block.blockId,
          status: block.status,
          error: block.error,
        })),
        jobs: state.jobs.map((job) => ({
          capabilityId: job.capabilityId,
          status: job.status,
          error: job.error,
          incrementalItems: job.incrementalItems?.map((item) => ({
            key: item.key,
            status: item.status,
            error: item.error,
          })),
        })),
      })}`,
    );
  }
}

async function waitForExecution(executionId, predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastProgress = "";
  while (Date.now() < deadline) {
    const state = await request(`/api/executions/${executionId}/state`);
    if (predicate(state.execution)) return state;
    const jobs = state.jobs.map((job) => ({
      capabilityId: job.capabilityId,
      status: job.status,
      progress: job.progress,
      items: countBy(job.incrementalItems || [], (item) => item.status),
    }));
    const progress = JSON.stringify({ status: state.execution.status, jobs });
    if (progress !== lastProgress) {
      console.log(JSON.stringify({ phase: "progress", ...JSON.parse(progress) }));
      lastProgress = progress;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`A execução ${executionId} excedeu o prazo de ${timeoutMs} ms.`);
}

function countBy(items, selector) {
  return Object.fromEntries(
    [
      ...items.reduce((map, item) => {
        const key = String(selector(item) || "unknown");
        map.set(key, (map.get(key) || 0) + 1);
        return map;
      }, new Map()),
    ].sort(([a], [b]) => a.localeCompare(b)),
  );
}

async function request(route, options = {}) {
  const response = await fetch(`${apiRoot}${route}`, {
    method: options.method || "GET",
    headers: options.body ? { "Content-Type": "application/json" } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const payload = response.status === 204 ? undefined : await response.json();
  if (!response.ok) throw new Error(`${response.status} ${route}: ${JSON.stringify(payload)}`);
  return payload;
}
