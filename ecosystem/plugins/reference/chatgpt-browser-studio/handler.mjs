import { jsonTextInstruction, jsonTextValue, jsonTextValues } from "./json-text-items.mjs";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, stat, writeFile } from "node:fs/promises";
import { homedir, platform } from "node:os";
import { basename, extname, join } from "node:path";
import { attachContentFlowBridge } from "./browser-bridge-client.mjs";
import { createBridgeDiagnostics } from "./bridge-diagnostics.mjs";

const PLUGIN_ID = "local.contentflow.chatgpt-browser-studio";
const CHATGPT_HOST = "chatgpt.com";
const CHATGPT_NEW_URL = "https://chatgpt.com/";
const DEFAULT_PORT = 9544;
const MAX_PARTS = 32;
const MAX_PROMPT_CHARACTERS = 500_000;
const MAX_ATTACHMENTS = 20;
const MAX_ATTACHMENT_BYTES = 512 * 1024 * 1024;
const PROFILE_SETUP_WAIT_MS = Number.POSITIVE_INFINITY;
const IMAGE_CONVERSATION_CORRELATION_PREFIX = "chatgpt-image-conversation:";
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp"]);
const DOCUMENT_EXTENSIONS = new Set([
  ".md",
  ".pdf",
  ".srt",
  ".docx",
  ".csv",
  ".txt",
  ".html",
  ".htm",
  ".odt",
  ".rtf",
  ".epub",
  ".json",
  ".xlsx",
  ".pptx",
]);
const SUPPORTED_EXTENSIONS = new Set([...IMAGE_EXTENSIONS, ...DOCUMENT_EXTENSIONS]);

function codedError(code, message, retryable = false) {
  const error = new Error(message);
  error.code = code;
  error.retryable = retryable;
  return error;
}

function resultError(code, message, retryable = false, retryAfterMs) {
  const result = { status: "error", code, message, retryable };
  if (Number.isFinite(retryAfterMs) && retryAfterMs > 0) result.retryAfterMs = retryAfterMs;
  return result;
}

function sleep(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(codedError("CANCELLED", "Execução cancelada."));
    const timer = setTimeout(done, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(codedError("CANCELLED", "Execução cancelada."));
    };
    function done() {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function clampInteger(value, fallback, minimum, maximum) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? Math.min(maximum, Math.max(minimum, parsed)) : fallback;
}

function serialize(value) {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value ?? "");
  }
}

function serializeInputs(inputs) {
  const entries = Object.entries(inputs ?? {}).filter(([key]) => key !== "attachments");
  if (!entries.length) return "";
  if (entries.length === 1 && entries[0][0] === "content") return serialize(entries[0][1]);
  return entries.map(([key, value]) => `${key}:\n${serialize(value)}`).join("\n\n");
}

function promptContextInputs(request) {
  return request?.instructionContextInputs ?? request?.inputs;
}

function replaceAllLiteral(text, token, value) {
  return String(text)
    .split(token)
    .join(String(value ?? ""));
}

function expandTemplate(template, request) {
  const context = request?.context ?? {};
  const replacements = {
    "{{CONTENT}}": serializeInputs(promptContextInputs(request)),
    "{{CHANNEL_NAME}}": context?.channel?.name ?? "",
    "{{NICHE}}": context?.channel?.niche ?? "",
    "{{PROJECT_TITLE}}": context?.project?.title ?? "",
    "{{PROCESS}}": context?.processType ?? "",
    "{{BLOCK_INSTRUCTIONS}}":
      request?.resolvedInstruction || context?.block?.instructions || context?.block?.name || "",
    "{{TEMA}}": serializeInputs(promptContextInputs(request)),
    "{{NICHO}}": context?.channel?.niche ?? "",
  };
  let output = String(template ?? "");
  for (const [token, value] of Object.entries(replacements))
    output = replaceAllLiteral(output, token, value);
  for (const [key, value] of Object.entries(promptContextInputs(request) ?? {}))
    output = replaceAllLiteral(output, `{{INPUT:${key}}}`, serialize(value));
  return output.trim();
}

function ensureBlockInstruction(prompt, template, request) {
  const instruction = String(
    request?.resolvedInstruction ||
      request?.context?.block?.instructions ||
      request?.context?.block?.name ||
      "",
  ).trim();
  const expanded = String(prompt ?? "").trim();
  if (!instruction || String(template ?? "").includes("{{BLOCK_INSTRUCTIONS}}")) return expanded;
  if (expanded.includes(instruction)) return expanded;
  return `INSTRUÇÕES DO BLOCO:\n${instruction}\n\n${expanded}`.trim();
}

function ensureInputContext(prompt, template, request) {
  const sourceTemplate = String(template ?? "");
  if (sourceTemplate.includes("{{CONTENT}}") || sourceTemplate.includes("{{TEMA}}")) {
    return String(prompt ?? "").trim();
  }
  const remainingInputs = Object.fromEntries(
    Object.entries(promptContextInputs(request) ?? {}).filter(
      ([key]) => !sourceTemplate.includes(`{{INPUT:${key}}}`),
    ),
  );
  const context = serializeInputs(remainingInputs).trim();
  const expanded = String(prompt ?? "").trim();
  if (!context || expanded.includes(context)) return expanded;
  return `${expanded}\n\nCONTEXTO DAS ENTRADAS:\n${context}`.trim();
}

function expandPrimaryTemplate(template, request) {
  return ensureInputContext(
    ensureBlockInstruction(expandTemplate(template, request), template, request),
    template,
    request,
  );
}

function buildInstructionPrompt(request, additions = []) {
  const instruction = String(request?.resolvedInstruction ?? "").trim();
  if (!instruction)
    throw codedError("INVALID_INPUT", "A instrução resolvida do bloco é obrigatória.");
  const prompt = [expandPrimaryTemplate("", request), ...additions.map(String).filter(Boolean)]
    .join("\n\n")
    .trim();
  if (prompt.length > MAX_PROMPT_CHARACTERS)
    throw codedError("INVALID_INPUT", `O prompt ultrapassou ${MAX_PROMPT_CHARACTERS} caracteres.`);
  return prompt;
}

function expandCapabilityTemplate(template, replacements, request) {
  let output = String(template ?? "");
  for (const [token, value] of Object.entries(replacements))
    output = replaceAllLiteral(output, token, typeof value === "string" ? value : serialize(value));
  return ensureBlockInstruction(expandTemplate(output, request), template, request);
}

function flattenRecords(value, output = []) {
  if (Array.isArray(value)) for (const item of value) flattenRecords(item, output);
  else if (value && typeof value === "object") output.push(value);
  return output;
}

function summarizeBlock(index, block) {
  const title = block?.titulo_bloco || block?.titulo || block?.nome || `Bloco ${index}`;
  const objective = block?.objetivo || block?.objetivo_emocional || block?.descricao || "";
  const points = block?.pontos_chave || block?.pontos || block?.conteudos_obrigatorios || [];
  const pointText = Array.isArray(points)
    ? points.map(String).filter(Boolean).join("; ")
    : String(points || "");
  return [
    `Bloco ${index}: ${title}`,
    objective && `Objetivo: ${objective}`,
    pointText && `Pontos: ${pointText}`,
  ]
    .filter(Boolean)
    .join(" | ");
}

function outlineItems(request) {
  if (Array.isArray(request?.inputs?.outline) && request.inputs.outline.length)
    return request.inputs.outline.slice(0, MAX_PARTS);
  if (
    Array.isArray(request?.inputs?.content) &&
    request.inputs.content.some((item) => item && typeof item === "object")
  ) {
    return flattenRecords(request.inputs.content).slice(0, MAX_PARTS);
  }
  return [];
}

function expandOutlinePrompt(template, request, block, index, total, base) {
  let output = expandTemplate(template, request);
  for (const [token, value] of Object.entries({
    "{{PROMPT_BASE}}": base,
    "{{BLOCK_NUMBER}}": String(index + 1),
    "{{BLOCK_TOTAL}}": String(total),
    "{{BLOCK}}": summarizeBlock(index + 1, block),
    "{{BLOCK_JSON}}": serialize(block),
    "{{IS_FIRST}}": index === 0 ? "true" : "false",
    "{{IS_LAST}}": index === total - 1 ? "true" : "false",
  }))
    output = replaceAllLiteral(output, token, value);
  return output.trim();
}

function buildParts(request) {
  const structuredRecords = (request?.outputContract ?? []).some(
    (field) => field?.shape?.kind === "record" && field?.shape?.cardinality === "many",
  );
  const textCollection = (request?.outputContract ?? []).some(
    (field) =>
      field?.shape?.kind === "content" &&
      field.shape.family === "text" &&
      field.shape.cardinality === "many",
  );
  return [
    buildInstructionPrompt(request, [
      request?.configuration?.textItemFormat === "json"
        ? jsonTextInstruction(request)
        : structuredRecords
          ? recordOutputInstruction(request)
          : textCollection
            ? "FORMATO OBRIGATÓRIO: responda somente com um array JSON válido de strings, com exatamente um item por unidade pedida, sem Markdown, numeração, comentários, introdução ou texto fora do JSON."
            : "FORMATO OBRIGATÓRIO: entregue o conteúdo diretamente como texto, sem criar arquivos ou canvas.",
    ]),
  ];
}

function recordOutputInstruction(request) {
  const contracts = (request?.outputContract ?? []).filter(
    (field) => field?.shape?.kind === "record",
  );
  const fields = contracts[0]?.shape?.fields ?? [];
  const schema = fields.map((field) => ({
    key: field.key,
    required: field.required,
    type:
      field.shape.kind === "content"
        ? `${field.shape.family}/${field.shape.cardinality}`
        : `${field.shape.control}/${field.shape.cardinality}`,
    ...(field.referencesInputId ? { referencesInputId: field.referencesInputId } : {}),
  }));
  const example = Object.fromEntries(
    fields.map((field) => [
      field.key,
      field.shape.cardinality === "many"
        ? field.referencesInputId
          ? ["ID_EXATO_DO_ITEM_DE_ORIGEM"]
          : ["valor"]
        : field.shape.kind === "control" && field.shape.control === "number"
          ? 1
          : field.shape.kind === "control" && field.shape.control === "boolean"
            ? true
            : "valor",
    ]),
  );
  const referencedInputIds = new Set(
    contracts.flatMap((contract) =>
      contract.shape.fields.flatMap((field) =>
        field.referencesInputId ? [field.referencesInputId] : [],
      ),
    ),
  );
  const sourceItems = (request?.inputDeliveries ?? [])
    .filter((delivery) => referencedInputIds.has(delivery.inputId))
    .map((delivery) => ({
      inputId: delivery.inputId,
      items: (delivery.items ?? []).map((item) => ({ id: item.id, value: item.value })),
    }));
  return [
    "FORMATO OBRIGATÓRIO: responda somente com um array JSON válido de objetos, sem Markdown, comentários ou texto fora do JSON.",
    "Use exatamente as chaves JSON declaradas abaixo. Não traduza as chaves, não use os rótulos visuais e não devolva o schema como conteúdo.",
    `CAMPOS DE CADA OBJETO:\n${JSON.stringify(schema)}`,
    `EXEMPLO APENAS ESTRUTURAL — substitua os valores, mas preserve exatamente as chaves:\n${JSON.stringify([example])}`,
    sourceItems.length
      ? `ITENS DE ORIGEM COM IDs CANÔNICOS:\n${JSON.stringify(sourceItems)}\nCampos referencesInputId devem conter somente IDs exatos da entrada indicada.`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function buildSearchPrompt(request, _deep = false) {
  const prompt = buildInstructionPrompt(request);
  if (!prompt) throw codedError("INVALID_INPUT", "A consulta ficou vazia.");
  return prompt;
}

function buildChoosePrompt(request) {
  const collection = request?.context?.selectedCollection;
  if (!collection || !Array.isArray(collection.items) || !collection.items.length)
    throw codedError("INVALID_INPUT", "O bloco Escolher precisa de uma coleção com itens.");
  return buildInstructionPrompt(request, [
    `ITENS DISPONÍVEIS:\n${serialize(collection.items)}`,
    'Responda somente JSON válido: {"selectedItemId":"ID_EXATO_DO_ITEM"}.',
  ]);
}

function validationMode(request) {
  return ["approval", "select_one", "select_many"].includes(request?.validation?.mode)
    ? request.validation.mode
    : "approval";
}

function validationOutputInstruction(mode) {
  if (mode === "select_one")
    return 'Responda somente JSON válido: {"selectedIndex": NUMERO_1_BASED, "feedback":"justificativa curta"}.';
  if (mode === "select_many")
    return 'Responda somente JSON válido: {"selectedIndices":[NUMEROS_1_BASED], "feedback":"justificativa curta"}.';
  return 'Responda somente JSON válido: {"decision":"approved" ou "rejected", "feedback":"justificativa objetiva"}.';
}

function buildValidationPrompt(request) {
  const mode = validationMode(request);
  return buildInstructionPrompt(request, [validationOutputInstruction(mode)]);
}

function buildAnalysisPrompt(request, _image) {
  return buildInstructionPrompt(request);
}

export function imageRegenerationFeedback(request) {
  const explicit = [
    request?.conversation?.continuationMessage,
    request?.retryFeedback?.feedback,
    request?.retryFeedback?.reason,
  ]
    .map((value) => String(value ?? "").trim())
    .find(Boolean);
  return explicit || "Crie uma nova versão visualmente diferente da imagem anterior.";
}

function imageItemAction(request) {
  if (request?.invocation?.mode !== "item_action") return undefined;
  if (
    request.invocation.action !== "regenerate" ||
    request.invocation.outputPort !== "images" ||
    !request?.itemAction
  )
    throw codedError(
      "INVALID_CONFIGURATION",
      "A geração de imagens aceita somente regenerate na porta images.",
    );
  return request.itemAction;
}

function buildImagePrompt(request) {
  const action = imageItemAction(request);
  const prompt = buildInstructionPrompt(
    request,
    action
      ? [
          "REFINAMENTO DA IMAGEM SELECIONADA:",
          imageRegenerationFeedback(request),
          "Produza uma nova imagem; não devolva a mesma mídia sem mudança visual real.",
        ]
      : [],
  );
  if (!prompt) throw codedError("INVALID_INPUT", "O prompt da imagem ficou vazio.");
  return prompt;
}

export function imageConversationCorrelation(request, conversationId) {
  const payload = {
    version: 1,
    conversationId: validateConversationUrl(conversationId),
    connectionId: String(request?.settings?.connectionId ?? ""),
    profile: normalizeAccountProfile(request?.configuration?.accountProfile),
  };
  return `${IMAGE_CONVERSATION_CORRELATION_PREFIX}${Buffer.from(JSON.stringify(payload)).toString("base64url")}`;
}

export function imageConversationFromCorrelation(request) {
  const key = String(request?.itemAction?.key ?? "");
  if (!key.startsWith(IMAGE_CONVERSATION_CORRELATION_PREFIX)) return undefined;
  try {
    const payload = JSON.parse(
      Buffer.from(key.slice(IMAGE_CONVERSATION_CORRELATION_PREFIX.length), "base64url").toString(
        "utf8",
      ),
    );
    if (
      payload?.version !== 1 ||
      payload?.connectionId !== String(request?.settings?.connectionId ?? "") ||
      payload?.profile !== normalizeAccountProfile(request?.configuration?.accountProfile)
    )
      return undefined;
    return validateConversationUrl(payload.conversationId);
  } catch {
    return undefined;
  }
}

export function conversationForInvocation(request, capabilityId) {
  if (capabilityId === "generate-image-in-browser" && request?.invocation?.mode === "item_action") {
    imageItemAction(request);
    const conversationId = imageConversationFromCorrelation(request);
    const fallbackAttachments = collectStoredFiles(request?.itemAction?.output);
    const continuationMessage = imageRegenerationFeedback(request);
    return conversationId
      ? {
          mode: "reuse",
          id: conversationId,
          continuationMessage,
          fallbackAttachments,
        }
      : {
          mode: "new",
          continuationMessage,
          fallbackAttachments,
        };
  }
  if (capabilityId === "generate-image-in-browser" && request?.batch) return { mode: "new" };
  return request?.conversation;
}

export function batchOperationKey(request, index, attempt) {
  const itemId = String(request?.batch?.itemId ?? "single").trim() || "single";
  return `${itemId}:${index}:${attempt}`;
}

function stripCodeFence(text) {
  return String(text ?? "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
}
function parseJsonObject(text) {
  const stripped = stripCodeFence(text);
  try {
    const parsed = JSON.parse(stripped);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : undefined;
  } catch {
    const match = stripped.match(/\{[\s\S]*\}/);
    if (!match) return undefined;
    try {
      return JSON.parse(match[0]);
    } catch {
      return undefined;
    }
  }
}

function parseJsonArray(text) {
  const stripped = stripCodeFence(text);
  try {
    const parsed = JSON.parse(stripped);
    return Array.isArray(parsed) ? parsed : undefined;
  } catch {
    // Uma resposta pode omitir os colchetes externos e trazer objetos JSON
    // separados por vírgulas. O parse completo evita dividir em vírgulas
    // internas de campos, listas e esboços de composição.
    if (stripped.startsWith("{") && stripped.endsWith("}")) {
      try {
        const parsed = JSON.parse(`[${stripped}]`);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // Continue com as demais representações aceitas.
      }
    }
    const start = stripped.indexOf("[");
    const end = stripped.lastIndexOf("]");
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(stripped.slice(start, end + 1));
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // Continue with the JSONL normalization below.
      }
    }
    {
      // Alguns provedores devolvem uma coleção de registros como JSONL
      // (um objeto por linha), mesmo quando receberam a instrução de usar
      // uma lista JSON. Normalizar esse formato aqui preserva o contrato
      // estruturado e evita que a resposta seja tratada como texto solto.
      const lines = stripped
        .split("\n")
        .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
        .filter(Boolean);
      if (lines.length < 1) return undefined;
      const records = [];
      for (const line of lines) {
        try {
          const value = JSON.parse(line.replace(/,\s*$/, ""));
          if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
          records.push(value);
        } catch {
          return undefined;
        }
      }
      return records.length ? records : undefined;
    }
  }
}

function parseJsonStringArray(text) {
  const parsed = parseJsonArray(text);
  if (!parsed?.length) return undefined;
  if (parsed.every((item) => typeof item === "string" && item.trim()))
    return parsed.map((item) => item.trim());
  if (parsed.every((item) => item && typeof item === "object" && !Array.isArray(item)))
    return parsed.map((item) => JSON.stringify(item));
  return undefined;
}

function parseSelectedItemId(text, request) {
  const items = request?.context?.selectedCollection?.items ?? [];
  const parsed = parseJsonObject(text);
  const candidate = String(parsed?.selectedItemId ?? stripCodeFence(text))
    .replace(/^["']|["']$/g, "")
    .trim();
  if (items.some((item) => item.id === candidate)) return candidate;
  const mentionedIds = items.map((item) => item.id).filter((id) => String(text).includes(id));
  if (mentionedIds.length === 1) return mentionedIds[0];
  throw codedError(
    "OUTPUT_VALIDATION_FAILED",
    "O ChatGPT não devolveu um único ID exato permitido.",
    true,
  );
}

function parseValidationValues(text, request) {
  const mode = validationMode(request);
  const parsed = parseJsonObject(text) ?? {};
  const feedback = String(parsed.feedback ?? "").trim();
  if (mode === "approval") {
    const raw = String(parsed.decision ?? text).toLowerCase();
    const decision = /reprov|reject/.test(raw)
      ? "rejected"
      : /aprov|approve/.test(raw)
        ? "approved"
        : undefined;
    if (!decision)
      throw codedError(
        "OUTPUT_VALIDATION_FAILED",
        "O ChatGPT não devolveu approved ou rejected.",
        true,
      );
    return { decision, ...(feedback ? { feedback } : {}) };
  }
  const candidates = Array.isArray(request?.inputs?.content)
    ? request.inputs.content
    : [request?.inputs?.content].filter((value) => value != null);
  if (!candidates.length) throw codedError("INVALID_INPUT", "Não há opções para validar.");
  if (mode === "select_one") {
    const index = Number(parsed.selectedIndex) - 1;
    if (!Number.isInteger(index) || index < 0 || index >= candidates.length)
      throw codedError("OUTPUT_VALIDATION_FAILED", "Índice de seleção inválido.", true);
    return { selected_value: candidates[index], ...(feedback ? { feedback } : {}) };
  }
  const indices = Array.isArray(parsed.selectedIndices)
    ? parsed.selectedIndices.map((value) => Number(value) - 1)
    : [];
  if (
    !indices.length ||
    indices.some((index) => !Number.isInteger(index) || index < 0 || index >= candidates.length)
  )
    throw codedError("OUTPUT_VALIDATION_FAILED", "Índices de seleção inválidos.", true);
  return {
    selected_values: [...new Set(indices)].map((index) => candidates[index]),
    ...(feedback ? { feedback } : {}),
  };
}

function textAsList(text) {
  const lines = String(text ?? "")
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);
  return lines.length > 1 ? lines : [String(text ?? "").trim()].filter(Boolean);
}

function textAsFiniteNumber(text) {
  const normalized = String(text ?? "")
    .trim()
    .replace(",", ".");
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(normalized)) {
    throw codedError(
      "OUTPUT_VALIDATION_FAILED",
      "O ChatGPT precisava devolver somente um número válido para esta entrega.",
      true,
    );
  }
  const value = Number(normalized);
  if (!Number.isFinite(value)) {
    throw codedError(
      "OUTPUT_VALIDATION_FAILED",
      "O ChatGPT devolveu um número inválido para esta entrega.",
      true,
    );
  }
  return value;
}

function searchResponseValues(text, sources, request) {
  const fields = Array.isArray(request?.outputContract) ? request.outputContract : [];
  const values = {};
  for (const field of fields) {
    const isSource = /source|fonte|url|link/i.test(`${field.key} ${field.label}`);
    if (isSource)
      values[field.portKey] =
        field.type === "url" ? (sources[0] ?? "https://chatgpt.com") : sources;
    else if (["list", "multiselect"].includes(field.type)) values[field.portKey] = textAsList(text);
    else values[field.portKey] = text;
  }
  return values;
}

function generationResponseValues(result, responses, request) {
  const fields = request?.outputContract ?? [];
  const values = {};
  for (const field of fields) {
    if (
      request?.configuration?.textItemFormat === "json" &&
      field?.portKey === "parts" &&
      field?.shape?.kind === "content" &&
      field.shape.family === "text" &&
      field.shape.cardinality === "one"
    ) {
      values[field.portKey] = jsonTextValue(result, request);
    } else if (field?.shape?.kind === "record" && field?.shape?.cardinality === "many") {
      const records = parseJsonArray(result);
      if (
        !records ||
        !records.every((item) => item && typeof item === "object" && !Array.isArray(item))
      )
        throw codedError(
          "OUTPUT_VALIDATION_FAILED",
          "A resposta não contém um array JSON válido de registros.",
          true,
        );
      values[field.portKey] = records;
    } else if (
      field?.shape?.kind === "content" &&
      field.shape.family === "text" &&
      field.shape.cardinality === "many"
    ) {
      // O contrato define a representação da coleção como JSON estruturado.
      // Aceitar linhas soltas aqui transformava uma resposta truncada (por
      // exemplo, `[`, `Provide` ou texto de fallback do provedor) em prompts
      // válidos e fazia o Flow gerar imagens sem relação com a cena.
      const items =
        request?.configuration?.textItemFormat === "json"
          ? jsonTextValues(result, request)
          : (parseJsonStringArray(result) ??
            (() => {
              const lines = textAsList(result);
              const operational =
                /^(?:provide|provide missing|missing image prompt|here(?:'|’)s the answer)\b/i;
              return lines.length > 1 && !lines.some((line) => operational.test(line))
                ? lines
                : undefined;
            })());
      if (!items || !items.length)
        throw codedError(
          "OUTPUT_VALIDATION_FAILED",
          "A resposta não contém um array JSON válido de textos.",
          true,
        );
      values[field.portKey] = items;
    } else if (["list", "multiselect"].includes(field?.type)) {
      values[field.portKey] = textAsList(result);
    } else if (
      (field?.shape?.kind === "control" && field?.shape?.control === "number") ||
      field?.type === "number"
    ) {
      values[field.portKey] = textAsFiniteNumber(result);
    } else values[field.portKey] = result;
  }
  return values;
}

function cleanGeneratedText(input) {
  return String(input ?? "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/^#+\s+/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function isStoredFile(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    typeof value.id === "string" &&
    typeof value.url === "string",
  );
}
function collectStoredFiles(value, output = []) {
  if (isStoredFile(value)) output.push(value);
  else if (Array.isArray(value)) for (const item of value) collectStoredFiles(item, output);
  else if (value && typeof value === "object")
    for (const item of Object.values(value)) collectStoredFiles(item, output);
  return output;
}

function attachmentInput(request) {
  if (request?.capabilityId === "analyze-images-in-browser") return request?.inputs?.images;
  if (request?.capabilityId === "analyze-documents-in-browser") return request?.inputs?.documents;
  if (request?.capabilityId === "validate-content-in-browser") return request?.inputs?.content;
  if (request?.capabilityId === "generate-text-in-browser")
    return [request?.inputs?.attachments, request?.inputs?.documents];
  if (request?.capabilityId === "deep-research-in-browser") return request?.inputs?.context;
  if (request?.capabilityId === "generate-image-in-browser") return request?.inputs?.references;
  return undefined;
}

async function resolveAttachments(request, services) {
  const kind =
    request?.capabilityId === "analyze-images-in-browser"
      ? "image"
      : request?.capabilityId === "analyze-documents-in-browser"
        ? "document"
        : "supported";
  const resolved = await resolveStoredFileAttachments(attachmentInput(request), services, kind);
  if (
    ["analyze-images-in-browser", "analyze-documents-in-browser"].includes(request?.capabilityId) &&
    !resolved.length
  )
    throw codedError("INVALID_INPUT", "Nenhum arquivo autorizado foi recebido.");
  return resolved;
}

async function resolveFallbackAttachments(request, services, conversation = request?.conversation) {
  return resolveStoredFileAttachments(conversation?.fallbackAttachments, services, "image");
}

async function resolveStoredFileAttachments(value, services, kind) {
  const unique = [...new Map(collectStoredFiles(value).map((file) => [file.id, file])).values()];
  if (unique.length > MAX_ATTACHMENTS)
    throw codedError("INVALID_INPUT", `Máximo de ${MAX_ATTACHMENTS} anexos por conversa.`);
  const resolved = [];
  for (const file of unique) {
    let path = await services.resolveInputFile(file);
    let name = file.name || basename(path);
    let extension = extname(name || path).toLowerCase();
    if (!SUPPORTED_EXTENSIONS.has(extension))
      throw codedError("INVALID_INPUT", `Formato não suportado: ${extension || "sem extensão"}.`);
    if (kind === "image" && !IMAGE_EXTENSIONS.has(extension))
      throw codedError("INVALID_INPUT", `A visão não aceita ${file.name}.`);
    if (kind === "document" && !DOCUMENT_EXTENSIONS.has(extension))
      throw codedError("INVALID_INPUT", `Documento não suportado: ${file.name}.`);
    if (extension === ".md") {
      const base = basename(name, extension)
        .replace(/[^a-zA-Z0-9._-]+/g, "-")
        .slice(0, 100);
      name = `${base || "contexto"}.txt`;
      const normalizedPath = services.getOutputPath(name);
      await writeFile(normalizedPath, await readFile(path));
      path = normalizedPath;
      extension = ".txt";
    }
    const info = await stat(path);
    if (!info.isFile() || info.size > MAX_ATTACHMENT_BYTES)
      throw codedError("INVALID_INPUT", `Arquivo inválido ou acima de 512 MB: ${file.name}.`);
    resolved.push({ path, name, size: info.size });
  }
  return resolved;
}

export function attachmentsForConversation(primary, fallback, reused, continuationMessage) {
  if (reused && String(continuationMessage ?? "").trim()) return [];
  const candidates = reused ? primary : [...primary, ...fallback];
  const unique = [...new Map(candidates.map((item) => [item.path, item])).values()];
  if (unique.length > MAX_ATTACHMENTS)
    throw codedError("INVALID_INPUT", `Máximo de ${MAX_ATTACHMENTS} anexos por conversa.`);
  return unique;
}

function defaultProfilesBasePath() {
  return join(homedir(), ".contentflow", "chatgpt-browser-profiles");
}
function normalizeAccountProfile(value) {
  const name = String(value ?? "default").trim() || "default";
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(name))
    throw codedError(
      "INVALID_CONFIGURATION",
      "Perfil ChatGPT inválido; use letras, números, _ ou -.",
    );
  return name;
}
function profilePathFor(settings, name) {
  return join(settings?.profilesBasePath?.trim?.() || defaultProfilesBasePath(), name);
}
function runtimeProfilePath(settings, name, services) {
  if (settings?.profilesBasePath?.trim?.()) return profilePathFor(settings, name);
  return services.getWorkspacePath(name);
}
function profileReadinessFile(name) {
  const digest = createHash("sha256").update(name).digest("hex").slice(0, 16);
  return `.contentflow-chatgpt-profile-ready-${digest}.json`;
}
function profileMarkerPath(path) {
  return join(path, ".contentflow-profile-ready.json");
}
function resolveProfileRuntime(request, services) {
  const settings = request?.settings ?? {};
  const name = normalizeAccountProfile(request?.configuration?.accountProfile);
  const port = profilePort(
    clampInteger(settings.remoteDebuggingPort, DEFAULT_PORT, 1024, 64000),
    name,
  );
  if (typeof services?.getProfilePath === "function") {
    const profilePath = services.getProfilePath(".");
    return {
      name,
      profilePath,
      port,
      readinessPath:
        typeof services?.getWorkspacePath === "function"
          ? services.getWorkspacePath(profileReadinessFile(name))
          : profileMarkerPath(profilePath),
      legacyReadinessPath: profileMarkerPath(profilePath),
    };
  }
  const profilePath = runtimeProfilePath(settings, name, services);
  return { name, profilePath, port, readinessPath: profileMarkerPath(profilePath) };
}
function profileReadinessPaths(runtimeOrPath) {
  if (typeof runtimeOrPath === "string") return [profileMarkerPath(runtimeOrPath)];
  return [runtimeOrPath?.readinessPath, runtimeOrPath?.legacyReadinessPath].filter(
    (value, index, values) => value && values.indexOf(value) === index,
  );
}
async function profileIsPrepared(runtimeOrPath, name) {
  for (const readinessPath of profileReadinessPaths(runtimeOrPath)) {
    try {
      const marker = JSON.parse(await readFile(readinessPath, "utf8"));
      if (
        marker?.provider === CHATGPT_HOST &&
        marker?.profile === name &&
        marker?.bridgeProtocol === 2
      ) {
        return true;
      }
    } catch {}
  }
  return false;
}
async function markProfilePrepared(runtimeOrPath, name) {
  const [readinessPath] = profileReadinessPaths(runtimeOrPath);
  if (!readinessPath) {
    throw codedError("INVALID_CONFIGURATION", "Não foi possível resolver o readiness do perfil.");
  }
  await writeFile(
    readinessPath,
    JSON.stringify({
      provider: CHATGPT_HOST,
      profile: name,
      bridgeProtocol: 2,
      preparedAt: new Date().toISOString(),
    }),
    "utf8",
  );
}
function profilePort(basePort, name) {
  if (name === "default") return basePort;
  let hash = 2166136261;
  for (const char of name) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return basePort + (hash % Math.min(1200, 65535 - basePort));
}
function assertDedicatedProfilePath(path, allowExistingChromeProfile = false) {
  if (allowExistingChromeProfile) return;
  const normalized = String(path).replaceAll("\\", "/").toLowerCase().replace(/\/+$/, "");
  if (
    normalized.endsWith("/google/chrome/user data") ||
    normalized.includes("/google/chrome/user data/default")
  )
    throw codedError("INVALID_CONFIGURATION", "Use um perfil Chrome dedicado ao plugin.");
}

function requireCoreBrowserSession(coreSession) {
  if (
    !coreSession ||
    !Number.isInteger(coreSession.port) ||
    typeof coreSession.webSocketDebuggerUrl !== "string" ||
    !coreSession.webSocketDebuggerUrl
  ) {
    throw codedError(
      "INVALID_CONFIGURATION",
      "O ContentFlow não forneceu a sessão de navegador reservada para este perfil.",
    );
  }
  return coreSession;
}

async function launchOrReuseChrome({ coreSession }) {
  const session = requireCoreBrowserSession(coreSession);
  return {
    version: { webSocketDebuggerUrl: session.webSocketDebuggerUrl },
    child: null,
    reused: true,
    startedByCore: true,
    startedByPlugin: false,
  };
}

async function closeBrowserGracefully(client) {
  client?.close();
}

class CdpClient {
  constructor(wsUrl, trace) {
    this.wsUrl = wsUrl;
    this.trace = trace;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
  }
  async connect(signal) {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const abort = () => reject(codedError("CANCELLED", "Execução cancelada."));
      signal?.addEventListener("abort", abort, { once: true });
      this.ws.addEventListener(
        "open",
        () => {
          signal?.removeEventListener("abort", abort);
          resolve();
        },
        { once: true },
      );
      this.ws.addEventListener(
        "error",
        () => reject(codedError("UPSTREAM_UNAVAILABLE", "Falha ao conectar ao Chrome.")),
        { once: true },
      );
    });
    this.ws.addEventListener("message", (event) => this.onMessage(event));
    this.ws.addEventListener("close", () =>
      this.rejectAll(codedError("UPSTREAM_UNAVAILABLE", "Chrome desconectado.")),
    );
    return this;
  }
  onMessage(event) {
    let message;
    try {
      message = JSON.parse(String(event.data));
    } catch {
      return;
    }
    if (!message.id) return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    clearTimeout(pending.timer);
    if (message.error)
      pending.reject(
        codedError("UPSTREAM_UNAVAILABLE", `CDP ${pending.method}: ${message.error.message}`),
      );
    else pending.resolve(message.result ?? {});
  }
  rejectAll(error) {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }
  send(method, params = {}, sessionId, timeoutMs = 15000) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN)
      return Promise.reject(codedError("UPSTREAM_UNAVAILABLE", "CDP não conectado."));
    const id = this.nextId++,
      payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    if (method === "Input.insertText")
      this.trace?.(
        `Input.insertText length=${String(params.text ?? "").length}; sha256=${createHash("sha256")
          .update(String(params.text ?? ""))
          .digest("hex")
          .slice(0, 12)}`,
      );
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => {
          if (!this.pending.delete(id)) return;
          reject(
            codedError(
              "UPSTREAM_UNAVAILABLE",
              `CDP ${method}: o Chrome não respondeu no prazo.`,
              true,
            ),
          );
        },
        Math.max(1000, timeoutMs),
      );
      timer.unref?.();
      this.pending.set(id, { resolve, reject, method, timer });
      this.ws.send(JSON.stringify(payload));
    });
  }
  close() {
    try {
      this.ws?.close();
    } catch {}
  }
}

async function evaluate(client, sessionId, expression, timeoutMs = 15000) {
  const response = await client.send(
    "Runtime.evaluate",
    { expression, returnByValue: true, awaitPromise: true, userGesture: true },
    sessionId,
    timeoutMs,
  );
  if (response.exceptionDetails)
    throw codedError(
      "OUTPUT_VALIDATION_FAILED",
      response.exceptionDetails?.exception?.description || "Erro na página do ChatGPT.",
    );
  return response.result?.value;
}

function responsePhase({ hasNewResponse, generating, stablePolls }) {
  if (!hasNewResponse) return "awaiting_response";
  if (generating) return "streaming";
  if (stablePolls < 2) return "stabilizing";
  return "completed";
}

async function waitForDomMutation(client, sessionId, waitMs, signal) {
  if (signal?.aborted) throw codedError("CANCELLED", "Execução cancelada.");
  const timeoutMs = clampInteger(waitMs, 1_000, 100, 5_000);
  try {
    await evaluate(
      client,
      sessionId,
      `(() => new Promise(resolve => { const root=document.documentElement; if(!root){resolve('no-root');return} let settled=false; const finish=reason=>{if(settled)return;settled=true;observer.disconnect();clearTimeout(timer);resolve(reason)}; const observer=new MutationObserver(()=>finish('mutation')); observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['aria-busy','aria-disabled','data-testid']}); const timer=setTimeout(()=>finish('watchdog'),${timeoutMs}); }))()`,
    );
  } catch {
    // SPA navigation can destroy the evaluated context. Polling remains the watchdog.
    await sleep(Math.min(timeoutMs, 250), signal);
  }
}

async function waitForPageLoadComplete(client, sessionId, waitMs, signal) {
  const deadline = Date.now() + waitMs;
  let state;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw codedError("CANCELLED", "Execução cancelada.");
    try {
      state = await evaluate(
        client,
        sessionId,
        "({ readyState: document.readyState, host: location.hostname })",
      );
      if (state?.host === CHATGPT_HOST && state?.readyState === "complete") return;
    } catch (error) {
      if (error?.code !== "UPSTREAM_UNAVAILABLE") throw error;
    }
    await sleep(350, signal);
  }
  throw codedError(
    "UPSTREAM_UNAVAILABLE",
    "A página do ChatGPT não terminou de carregar no tempo disponível.",
    true,
  );
}

function normalizeEditorText(value) {
  return String(value ?? "")
    .replace(/\s+/gu, " ")
    .trim();
}

async function attachChatGptPage(client, signal, activate = false, forceNew = false) {
  const { targetInfos = [] } = await client.send("Target.getTargets");
  let target = forceNew
    ? targetInfos.find(
        (item) =>
          item.type === "page" &&
          (() => {
            try {
              const url = new URL(item.url);
              return url.hostname === CHATGPT_HOST && url.hash === "#contentflow-ready-chatgpt";
            } catch {
              return false;
            }
          })(),
      )
    : targetInfos.find((item) => item.type === "page" && String(item.url).includes(CHATGPT_HOST));
  let created = false;
  if (!target) {
    const result = await client.send("Target.createTarget", {
      url: CHATGPT_NEW_URL,
      background: !activate,
    });
    target = { targetId: result.targetId };
    created = true;
  }
  const { sessionId } = await client.send("Target.attachToTarget", {
    targetId: target.targetId,
    flatten: true,
  });
  if (activate) await client.send("Target.activateTarget", { targetId: target.targetId });
  await client.send("Page.enable", {}, sessionId);
  await client.send("Runtime.enable", {}, sessionId);
  if (activate) await client.send("Page.bringToFront", {}, sessionId).catch(() => undefined);
  // The provider page owns the first loading phase. Do not expose the tab to
  // Browser Bridge while the document is still loading; this avoids sending
  // into a half-initialized SPA after a cold or minimized Windows launch.
  await waitForPageLoadComplete(client, sessionId, PROFILE_SETUP_WAIT_MS, signal);
  return { sessionId, targetId: target.targetId, created };
}

export async function attachExistingChatGptPage(
  client,
  targetId,
  signal,
  waitMs = PROFILE_SETUP_WAIT_MS,
) {
  const { sessionId } = await client.send("Target.attachToTarget", {
    targetId,
    flatten: true,
  });
  await client.send("Page.enable", {}, sessionId);
  await client.send("Runtime.enable", {}, sessionId);
  await waitForPageLoadComplete(client, sessionId, waitMs, signal);
  return sessionId;
}

export async function detachChatGptPage(client, sessionId) {
  if (!sessionId) return;
  await client.send("Target.detachFromTarget", { sessionId }).catch(() => undefined);
}

function taskPageMarker(request) {
  return `contentflow-${createHash("sha256")
    .update(
      [
        request?.executionId || "execution",
        request?.blockId || "block",
        Number(request?.attempt) || 1,
        request?.traceId || "trace",
      ].join(":"),
    )
    .digest("hex")
    .slice(0, 24)}`;
}

async function markTaskPage(client, sessionId, request, signal) {
  const marker = taskPageMarker(request);
  await evaluate(
    client,
    sessionId,
    `(() => { const marker=${JSON.stringify(marker)}; const url=new URL(location.href); url.hash=marker; history.replaceState(history.state, '', url); return location.href; })()`,
  );
  // chrome.tabs.query observes history.replaceState asynchronously. A short
  // wait lets the Browser Bridge match the exact task tab instead of another
  // provider tab with the same pathname.
  await sleep(200, signal);
  return marker;
}

const GENERATION_STOP_PATTERN = /\b(stop|parar|detener|interromper)\b/i;
const VOICE_READY_PATTERN = /\b(voice|voz)\b/i;

export function generationControlIsStop(text, testId) {
  return String(testId ?? "") === "stop-button" || GENERATION_STOP_PATTERN.test(String(text ?? ""));
}

export function voiceControlIsReady(text, disabled = false, ariaDisabled = undefined) {
  return (
    disabled !== true &&
    String(ariaDisabled ?? "").toLowerCase() !== "true" &&
    VOICE_READY_PATTERN.test(String(text ?? ""))
  );
}

export function responseHasStrongCompletionSignal({
  hasNewResponse,
  generating,
  voiceReady,
  completedActionCount,
  baselineCompletedActionCount,
}) {
  return (
    hasNewResponse === true &&
    generating !== true &&
    (voiceReady === true ||
      Number(completedActionCount ?? 0) > Number(baselineCompletedActionCount ?? 0))
  );
}

export function classifyProviderResponseFailure(text) {
  const normalized = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return undefined;
  if (
    /^(conex[aã]o interrompida[.!]?\s*)?(aguardando a resposta completa|waiting for the complete response|esperando la respuesta completa)[.!]?$/i.test(
      normalized,
    ) ||
    /^(conex[aã]o interrompida|connection interrupted|conexi[oó]n interrumpida)[.!]?(\s+(aguardando|waiting|esperando).*)?$/i.test(
      normalized,
    )
  ) {
    return {
      code: "UPSTREAM_UNAVAILABLE",
      message: "A resposta do ChatGPT foi interrompida antes de ser concluída.",
      retryable: true,
    };
  }
  if (
    /^(there was an error generating a response|houve um erro ao gerar uma resposta|ocurri[oó] un error al generar una respuesta)([.!].*)?$/i.test(
      normalized,
    )
  ) {
    return {
      code: "UPSTREAM_UNAVAILABLE",
      message: "O ChatGPT informou erro ao gerar a resposta.",
      retryable: true,
    };
  }
  return undefined;
}

function assertProviderResponseSucceeded(text) {
  const failure = classifyProviderResponseFailure(text);
  if (failure) throw codedError(failure.code, failure.message, failure.retryable);
}

// Runs in the provider page. Uploaded references can use the same content URL
// and alt text as generated images after submission, so URL/alt alone cannot
// establish provenance. Require an assistant message or assistant turn.
export function collectGeneratedImages(doc) {
  const unique = new Map();
  for (const img of doc.querySelectorAll("img")) {
    if (
      img.closest(
        'form, [data-message-author-role="user"], [data-turn="user"], [data-testid*="avatar"], [class*="avatar" i]',
      )
    )
      continue;
    const owner = img.closest("[data-message-author-role], [data-turn]");
    const role =
      owner?.getAttribute("data-message-author-role") || owner?.getAttribute("data-turn");
    const turn = img.closest('article[data-testid^="conversation-turn-"]');
    // A UI atual de Images agrupa a mensagem do usuário e a resposta em um
    // único data-turn-key, sem data-message-author-role. O par gallery/preview
    // é um marcador estrutural específico da saída gerada pelo provedor e não
    // aparece nos anexos do compositor nem nos avatares.
    const providerGenerated = Boolean(
      img.closest('[data-testid="generated-image-preview"]') &&
      img.closest('[data-testid="generated-image-gallery"]'),
    );
    const assistantOwned =
      providerGenerated ||
      role === "assistant" ||
      (!role &&
        turn &&
        !turn.querySelector('[data-message-author-role="user"]') &&
        turn.querySelector('[data-message-author-role="assistant"]'));
    if (!assistantOwned) continue;
    const src = img.currentSrc || img.src || "",
      alt = img.alt || "";
    if (
      !img.complete ||
      img.naturalWidth < 256 ||
      img.naturalHeight < 256 ||
      (!/generated image|imagem(?:\s+\d+)?\s+gerada/i.test(alt) &&
        !src.includes("backend-api/estuary/content"))
    )
      continue;
    if (!unique.has(src))
      unique.set(src, {
        src,
        width: img.naturalWidth,
        height: img.naturalHeight,
        alt: alt || "Imagem gerada",
      });
  }
  return [...unique.values()];
}

export function collectAssistantResponseNodes(doc, visible = () => true) {
  const selectors = [
    '[data-chatgpt-selection-message-id] [data-markdown-text-style="assistant-message"]',
    '[data-content-search-unit-key$=":assistant"] [data-markdown-text-style="assistant-message"]',
    '[data-message-author-role="assistant"] .markdown',
    '[data-message-author-role="assistant"]',
    'article[data-testid^="conversation-turn-"] .markdown',
  ];
  for (const selector of selectors) {
    const nodes = [...doc.querySelectorAll(selector)].filter(visible);
    if (nodes.length) return nodes;
  }
  return [];
}

export function countUserTurns(doc) {
  for (const selector of [
    '[data-message-author-role="user"]',
    '[data-turn="user"]',
    '[data-user-message-bubble="true"]',
  ]) {
    const count = doc.querySelectorAll(selector).length;
    if (count) return count;
  }
  return 0;
}

const PAGE_HELPERS = String.raw`
function cfVisible(el){if(!el||!(el instanceof Element))return false;const s=getComputedStyle(el),r=el.getBoundingClientRect();return s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity)!==0&&r.width>8&&r.height>8&&r.bottom>0&&r.right>0}
function cfText(el){return [el?.innerText,el?.textContent,el?.getAttribute?.('aria-label'),el?.getAttribute?.('data-testid')].filter(Boolean).join(' ').replace(/\s+/g,' ').trim()}
function cfGenerating(){const stopPattern=new RegExp(${JSON.stringify(GENERATION_STOP_PATTERN.source)},'i');return [...document.querySelectorAll('button')].some(el=>cfVisible(el)&&(stopPattern.test(cfText(el))||el.getAttribute('data-testid')==='stop-button'))}
function cfVoiceReady(){const voicePattern=new RegExp(${JSON.stringify(VOICE_READY_PATTERN.source)},'i');return [...document.querySelectorAll('button')].some(el=>cfVisible(el)&&!el.disabled&&el.getAttribute('aria-disabled')!=='true'&&voicePattern.test(cfText(el)))}
function cfPrompt(){const selectors=['#prompt-textarea','[contenteditable="true"][role="textbox"]','[role="textbox"][aria-label*="Chat" i]'];for(const s of selectors){const el=[...document.querySelectorAll(s)].find(cfVisible);if(el)return el}return null}
function cfAssistantNodes(){return (${collectAssistantResponseNodes.toString()})(document,cfVisible)}
function cfGeneratedImages(){return (${collectGeneratedImages.toString()})(document)}
function cfResolveComparison(){const body=document.body?.innerText||'';if(!/giving feedback on a new version|qual resposta voc[êe] prefere|dando feedback sobre uma nova vers[ãa]o/i.test(body))return false;const button=[...document.querySelectorAll('button')].find(el=>cfVisible(el)&&/prefer this response|prefiro esta resposta|choose this response|escolher esta resposta/i.test(cfText(el)));if(!button)return false;button.click();return true}
function cfUserTurnCount(){return (${countUserTurns.toString()})(document)}
function cfResponseState(){const comparisonResolved=cfResolveComparison(),nodes=cfAssistantNodes(),latest=nodes.at(-1),text=(latest?.innerText||latest?.textContent||'').trim(),links=latest?[...latest.querySelectorAll('a[href]')].map(a=>({href:a.href,label:(a.innerText||a.textContent||'').trim()})).filter(x=>/^https:\/\//i.test(x.href)):[];return{assistantCount:nodes.length,text,links,stop:cfGenerating(),userTurnCount:cfUserTurnCount(),voiceReady:cfVoiceReady(),completedActionCount:document.querySelectorAll('button[data-testid="copy-turn-action-button"]').length,comparisonResolved,bodyHint:(document.body?.innerText||'').slice(0,6000)}}
`;

export const CHATGPT_SEND_BUTTON_SELECTORS = [
  'button[data-testid="send-button"]:not(:disabled):not([aria-disabled="true"])',
  'button#composer-submit-button:not(:disabled):not([aria-disabled="true"])',
  'button[aria-label="Enviar" i]:not(:disabled):not([aria-disabled="true"])',
  'button[aria-label="Send" i]:not(:disabled):not([aria-disabled="true"])',
];

async function openNewConversation(client, sessionId, signal) {
  await client.send("Page.navigate", { url: CHATGPT_NEW_URL }, sessionId);
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw codedError("CANCELLED", "Execução cancelada.");
    try {
      // Page.navigate returns before the previous conversation disappears. Waiting
      // only for the composer can therefore capture the old response count and
      // make the next generation wait forever for a non-existent extra answer.
      if (
        await evaluate(
          client,
          sessionId,
          `(() => {${PAGE_HELPERS};return location.hostname==='${CHATGPT_HOST}'&&location.pathname==='/'&&document.readyState!=='loading'&&!!cfPrompt()})()`,
        )
      )
        return;
    } catch {}
    await sleep(350, signal);
  }
  throw codedError("UPSTREAM_UNAVAILABLE", "O ChatGPT não abriu uma conversa nova no prazo.", true);
}

async function openConversation(client, sessionId, conversation, signal) {
  if (conversation?.mode !== "reuse") {
    await openNewConversation(client, sessionId, signal);
    return false;
  }
  const conversationUrl = validateConversationUrl(conversation.id);
  await client.send("Page.navigate", { url: conversationUrl }, sessionId);
  return true;
}

export function validateConversationUrl(id) {
  let url;
  try {
    url = new URL(id);
  } catch {
    throw codedError("INVALID_INPUT", "A referência da conversa do ChatGPT é inválida.");
  }
  if (url.protocol !== "https:" || url.hostname !== CHATGPT_HOST || !url.pathname.startsWith("/c/"))
    throw codedError("INVALID_INPUT", "A referência não pertence a uma conversa do ChatGPT.");
  return url.href;
}

async function prepareConversation(
  client,
  sessionId,
  conversation,
  waitMs,
  signal,
  pageAlreadyNew = false,
) {
  let reused = false;
  let alreadyOnNewConversation = pageAlreadyNew && conversation?.mode !== "reuse";
  if (!alreadyOnNewConversation && conversation?.mode !== "reuse") {
    try {
      const currentUrl = new URL(await evaluate(client, sessionId, "location.href"));
      alreadyOnNewConversation =
        currentUrl.protocol === "https:" &&
        currentUrl.hostname === CHATGPT_HOST &&
        currentUrl.pathname === "/";
    } catch {}
  }
  if (!alreadyOnNewConversation) {
    reused = await openConversation(client, sessionId, conversation, signal);
  }
  try {
    await waitForPrompt(client, sessionId, waitMs, signal);
    if (reused) validateConversationUrl(await evaluate(client, sessionId, "location.href"));
  } catch (error) {
    if (!reused || !conversation?.fallbackContext) throw error;
    await openNewConversation(client, sessionId, signal);
    await waitForPrompt(client, sessionId, waitMs, signal);
    reused = false;
  }
  return reused;
}

export function partsForConversation(parts, conversation, reused) {
  const continuation = String(conversation?.continuationMessage ?? "").trim();
  const fallbackContext = String(conversation?.fallbackContext ?? "").trim();
  if (reused && continuation) return [continuation];
  if (!reused && fallbackContext) {
    const requestText = continuation || parts.join("\n\n");
    return [`${fallbackContext}\n\nNOVA SOLICITAÇÃO:\n${requestText}`];
  }
  return parts;
}

async function currentConversationUrl(client, sessionId) {
  return validateConversationUrl(await evaluate(client, sessionId, "location.href"));
}

export function promptPageState(doc) {
  const win = doc.defaultView;
  const visible = (element) => {
    if (!element) return false;
    const style = win?.getComputedStyle?.(element);
    const rect = element.getBoundingClientRect?.();
    return Boolean(
      (!style ||
        (style.display !== "none" &&
          style.visibility !== "hidden" &&
          Number(style.opacity ?? 1) !== 0)) &&
      (!rect || (rect.width > 8 && rect.height > 8 && rect.bottom > 0 && rect.right > 0)),
    );
  };
  const promptSelectors = [
    "#prompt-textarea",
    '[contenteditable="true"][role="textbox"]',
    '[role="textbox"][aria-label*="Chat" i]',
  ];
  const prompt = promptSelectors
    .flatMap((selector) => [...doc.querySelectorAll(selector)])
    .find(visible);
  const login = [...doc.querySelectorAll("a,button")].some((element) => {
    if (!visible(element)) return false;
    const label = String(
      element.getAttribute?.("aria-label") || element.innerText || element.textContent || "",
    )
      .replace(/\s+/g, " ")
      .trim();
    return /^(?:log in|sign up|entrar|criar conta)$/i.test(label);
  });
  const body = doc.body?.innerText || "";
  return {
    host: doc.location?.hostname || win?.location?.hostname || "",
    prompt: Boolean(prompt),
    login,
    captcha: /captcha|verify you are human/i.test(body),
    bodyHint: body.slice(0, 4000),
  };
}

async function waitForPrompt(client, sessionId, waitMs, signal) {
  const deadline = Date.now() + waitMs;
  let state;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw codedError("CANCELLED", "Execução cancelada.");
    try {
      state = await evaluate(
        client,
        sessionId,
        `(() => ({ ...(${promptPageState.toString()})(document), readyState: document.readyState }))()`,
      );
    } catch (error) {
      if (error?.code !== "UPSTREAM_UNAVAILABLE") throw error;
      await sleep(350, signal);
      continue;
    }
    if (
      state?.host === CHATGPT_HOST &&
      state?.readyState === "complete" &&
      state?.prompt &&
      !state?.login
    )
      return;
    await sleep(700, signal);
  }
  if (state?.captcha)
    throw codedError("AUTHENTICATION_FAILED", "O ChatGPT exige verificação manual/CAPTCHA.", true);
  throw codedError(
    "AUTHENTICATION_FAILED",
    "Faça login no ChatGPT na janela Chrome dedicada e tente novamente.",
    true,
  );
}

// Runs in the provider page. Restrict observations to the composer so images
// and filenames in previous messages cannot satisfy the current upload.
export function composerUploadState(doc) {
  const prompt = doc.querySelector('#prompt-textarea, [contenteditable="true"][role="textbox"]');
  const sendSelector = [
    'button[data-testid="send-button"]',
    "button#composer-submit-button",
    'button[aria-label="Enviar" i]',
    'button[aria-label="Send" i]',
  ].join(", ");
  let composer = prompt?.closest("form");
  if (!composer) {
    composer = prompt?.parentElement;
    while (composer && composer !== doc.body && !composer.querySelector(sendSelector))
      composer = composer.parentElement;
  }
  if (!composer || composer === doc.body) return null;
  const visible = (el) => {
    const style = doc.defaultView.getComputedStyle(el);
    return (
      style.display !== "none" && style.visibility !== "hidden" && el.getClientRects().length > 0
    );
  };
  const send = composer.querySelector(sendSelector);
  const sendLabel = `${send?.id || ""} ${send?.getAttribute("aria-label") || ""} ${send?.getAttribute("data-testid") || ""}`;
  // A blob preview can be decoded before the server has received the file.
  // ChatGPT also uses CSS-animated SVGs and blurred previews during upload.
  const outsidePrompt = (el) => !prompt?.contains(el);
  const images = [...composer.querySelectorAll("img")].filter(visible);
  const uploadingPreview = images.some((img) => {
    if (!img.complete || !img.naturalWidth) return true;
    for (let el = img; el && el !== composer; el = el.parentElement) {
      if (/blur\((?!0(?:px)?\))/.test(doc.defaultView.getComputedStyle(el).filter || ""))
        return true;
    }
    return false;
  });
  const animatedUpload = [...composer.querySelectorAll('svg, svg *, [class*="animate-"]')]
    .filter((el) => visible(el) && outsidePrompt(el))
    .some((el) => {
      const style = doc.defaultView.getComputedStyle(el);
      return (
        style.animationName &&
        style.animationName !== "none" &&
        style.animationPlayState !== "paused"
      );
    });
  const alerts = [...composer.querySelectorAll('[role="alert"], [data-state="error"]')]
    .filter((el) => visible(el) && outsidePrompt(el))
    .map((el) => el.innerText || el.textContent || "")
    .join(" ");
  const previews = [
    ...new Set(
      [...composer.querySelectorAll("img")]
        .filter(
          (img) =>
            visible(img) && img.complete && img.naturalWidth >= 32 && img.naturalHeight >= 32,
        )
        .map((img) => img.currentSrc || img.src)
        .filter(Boolean),
    ),
  ];
  const attachmentRemovalControls = composer.querySelectorAll(
    [
      'button[aria-label*="remove file" i]',
      'button[aria-label*="remove attachment" i]',
      'button[aria-label*="remover arquivo" i]',
      'button[aria-label*="remover anexo" i]',
      '[data-testid*="remove"][data-testid*="file"]',
      '[data-testid*="remove"][data-testid*="attachment"]',
    ].join(","),
  );
  const hasPrompt = Boolean((prompt?.innerText || prompt?.textContent || "").trim());
  const sendEnabled = Boolean(
    send &&
    visible(send) &&
    !send.disabled &&
    !send.matches?.(":disabled") &&
    send.getAttribute("aria-disabled") !== "true" &&
    doc.defaultView.getComputedStyle(send).pointerEvents !== "none" &&
    /send-button|composer-submit-button|\b(?:send|enviar|envoyer|senden)\b/i.test(sendLabel) &&
    !/stop|parar|detener|interromper/i.test(sendLabel),
  );
  return {
    hasPrompt,
    sendPresent: Boolean(send),
    sendDisabled: Boolean(send?.disabled || send?.matches?.(":disabled")),
    sendAriaDisabled: send?.getAttribute("aria-disabled") === "true",
    sendPointerEvents: send ? doc.defaultView.getComputedStyle(send).pointerEvents : "missing",
    sendLabel,
    previews,
    attachmentPresent:
      previews.length > 0 || attachmentRemovalControls.length > 0 || (!hasPrompt && sendEnabled),
    busy:
      uploadingPreview ||
      animatedUpload ||
      [
        ...composer.querySelectorAll('[role="progressbar"], [aria-busy="true"], .animate-spin'),
      ].some(visible),
    sendEnabled,
    error:
      /upload failed|couldn't upload|falha.*(?:upload|carregar|enviar)|erro.*(?:upload|carregar)|arquivo.*grande/i.test(
        alerts,
      ),
  };
}

export function attachmentsAreReady(state, attachments) {
  return Boolean(
    attachments?.length &&
    state?.attachmentPresent &&
    !state.error &&
    !state.busy &&
    state.sendEnabled,
  );
}

export async function waitForAttachmentsReady(readState, attachments, signal, timing = {}) {
  const now = timing.now || Date.now;
  const pause = timing.pause || sleep;
  const deadline = now() + (timing.timeoutMs ?? 120000);
  const stablePollsRequired = timing.stablePolls ?? 4;
  let stablePolls = 0;
  while (now() < deadline) {
    if (signal?.aborted) throw codedError("CANCELLED", "Execução cancelada.");
    const state = await readState();
    if (state?.error) throw codedError("INVALID_INPUT", "O ChatGPT recusou um anexo.");
    stablePolls = attachmentsAreReady(state, attachments) ? stablePolls + 1 : 0;
    if (stablePolls >= stablePollsRequired) return;
    await pause(500, signal);
  }
  throw codedError("TIMEOUT", "Anexos não ficaram prontos em 120 segundos.", true);
}

async function attachFiles(client, sessionId, attachments, signal) {
  if (!attachments.length) return;
  const readState = () =>
    evaluate(client, sessionId, `(${composerUploadState.toString()})(document)`);
  await client.send("DOM.enable", {}, sessionId);
  const { root } = await client.send("DOM.getDocument", { depth: 1, pierce: true }, sessionId);
  const { nodeIds = [] } = await client.send(
    "DOM.querySelectorAll",
    { nodeId: root.nodeId, selector: 'input[type="file"]' },
    sessionId,
  );
  if (!nodeIds.length)
    throw codedError(
      "OUTPUT_VALIDATION_FAILED",
      "Seletor de arquivos do ChatGPT não encontrado.",
      true,
    );
  await client.send(
    "DOM.setFileInputFiles",
    { files: attachments.map((item) => item.path), nodeId: nodeIds[0] },
    sessionId,
  );
  await waitForAttachmentsReady(readState, attachments, signal);
}

async function clickMode(bridge, mode) {
  // Search web is prompt-driven. Requiring a UI toggle makes the capability
  // fail when ChatGPT moves or omits the shortcut even though the same request
  // works when it is stated explicitly in the prompt.
  if (!mode || mode === "standard" || mode === "search") return;
  const terms =
    mode === "deep"
      ? ["deep research", "pesquisa aprofundada"]
      : mode === "image"
        ? ["create an image", "criar uma imagem"]
        : ["think", "pensar"];
  // A geração de imagens também funciona no chat padrão quando a conta não
  // exibe o atalho "Criar uma imagem". Nesse caso o próprio prompt explícito
  // aciona a ferramenta, portanto não devemos abortar antes de enviá-lo.
  const clickRequestedMode = (operationKey) =>
    bridge.dispatch(
      "click",
      { selectors: ["button", '[role="menuitem"]'], textIncludes: terms },
      operationKey,
    );
  try {
    await clickRequestedMode(`mode:${mode}:direct`);
    return true;
  } catch {
    try {
      await bridge.dispatch(
        "click",
        {
          selectors: ["button", '[role="button"]'],
          textIncludes: ["tools", "use tools", "ferramentas", "usar ferramentas"],
        },
        `mode:${mode}:open-tools`,
      );
      await clickRequestedMode(`mode:${mode}:from-tools`);
      return true;
    } catch (error) {
      if (mode === "image" && error?.code === "OUTPUT_VALIDATION_FAILED") return false;
      throw codedError("PERMISSION_DENIED", `A conta atual não oferece o modo ${mode}.`, false);
    }
  }
}

async function setPrompt(bridge, prompt, operationKey) {
  await bridge.dispatch(
    "setText",
    {
      selectors: [
        "#prompt-textarea",
        '[contenteditable="true"][role="textbox"]',
        '[role="textbox"][aria-label*="Chat" i]',
      ],
      text: prompt,
    },
    operationKey,
  );
}

export async function waitAndClickSend(readState, click, signal, timing = {}) {
  const now = timing.now || Date.now;
  const pause = timing.pause || sleep;
  const deadline = now() + (timing.timeoutMs ?? 120000);
  let readyPolls = 0;
  let attempt = 0;
  let lastState;
  while (now() < deadline) {
    if (signal?.aborted) throw codedError("CANCELLED", "Execução cancelada.");
    const state = await readState();
    lastState = state;
    if (state?.error) throw codedError("INVALID_INPUT", "O ChatGPT recusou um anexo.");
    readyPolls = state?.hasPrompt && state.sendEnabled && !state.busy ? readyPolls + 1 : 0;
    if (readyPolls < 2) {
      await pause(500, signal);
      continue;
    }
    try {
      await click(attempt++);
      return;
    } catch (error) {
      // A button can become disabled between observation and dispatch. Wait
      // for readiness again, without treating a slow upload as a failed job.
      if (error?.code !== "OUTPUT_VALIDATION_FAILED") throw error;
      readyPolls = 0;
      await pause(500, signal);
    }
  }
  throw codedError(
    "TIMEOUT",
    `O ChatGPT não liberou o envio após aguardar o compositor por 120 segundos (prompt=${Boolean(lastState?.hasPrompt)}, envio=${Boolean(lastState?.sendEnabled)}, controle=${Boolean(lastState?.sendPresent)}, desabilitado=${Boolean(lastState?.sendDisabled)}, ariaDesabilitado=${Boolean(lastState?.sendAriaDisabled)}, pointer=${String(lastState?.sendPointerEvents || "desconhecido")}, ocupado=${Boolean(lastState?.busy)}, anexo=${Boolean(lastState?.attachmentPresent)}, erro=${Boolean(lastState?.error)}).`,
    true,
  );
}

async function clickSendWithBridge(bridge, signal, operationKey, timing = {}) {
  const now = timing.now || Date.now;
  const pause = timing.pause || sleep;
  const deadline = now() + (timing.timeoutMs ?? 120000);
  let attempt = 0;
  let lastError;
  while (now() < deadline) {
    if (signal?.aborted) throw codedError("CANCELLED", "Execução cancelada.");
    try {
      return await bridge.dispatch(
        "pressEnter",
        {
          selectors: [
            "#prompt-textarea",
            '[contenteditable="true"][role="textbox"]',
            '[role="textbox"][aria-label*="Chat" i]',
          ],
        },
        `${operationKey}:${attempt++}`,
      );
    } catch (error) {
      if (error?.code === "UNKNOWN_ACTION") {
        return await bridge.dispatch(
          "click",
          {
            selectors: CHATGPT_SEND_BUTTON_SELECTORS,
            preferDomActivation: true,
          },
          `${operationKey}:compat-click:${attempt++}`,
        );
      }
      lastError = error;
      if (error?.code !== "OUTPUT_VALIDATION_FAILED") throw error;
      await pause(500, signal);
    }
  }
  throw codedError(
    "TIMEOUT",
    lastError?.message || "O ChatGPT não liberou o botão de envio no prazo.",
    true,
  );
}

function promptSubmissionConfirmed(
  { promptText = "", generating = false, userTurnCount = 0, assistantTurnCount = 0 } = {},
  { baselineUserTurnCount = 0, baselineAssistantTurnCount = 0 } = {},
) {
  return Boolean(
    !String(promptText).trim() ||
    generating ||
    userTurnCount > baselineUserTurnCount ||
    assistantTurnCount > baselineAssistantTurnCount,
  );
}

async function confirmPromptSubmitted(
  client,
  sessionId,
  signal,
  { baselineUserTurnCount = 0, baselineAssistantTurnCount = 0, timeoutMs = 15000 } = {},
) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw codedError("CANCELLED", "Execução cancelada.");
    const state = await evaluate(
      client,
      sessionId,
      `(() => {${PAGE_HELPERS};const prompt=cfPrompt();return{promptText:(prompt?.innerText||prompt?.textContent||'').trim(),generating:cfGenerating(),userTurnCount:cfUserTurnCount(),assistantTurnCount:cfAssistantNodes().length}})()`,
    );
    if (
      promptSubmissionConfirmed(state, {
        baselineUserTurnCount,
        baselineAssistantTurnCount,
      })
    )
      return true;
    await sleep(150, signal);
  }
  return false;
}

async function clickSend(client, sessionId, bridge, signal, operationKey, submissionBaseline = {}) {
  // O compositor atual pode exibir a seta azul habilitada sem expor atributos
  // acessiveis suficientes para que a leitura DOM reconheca o botao. Enviar
  // Enter pelo editor focado usa a acao estruturada da Bridge e evita ficar
  // preso antes do clique. A confirmacao impede um segundo envio; o clique
  // permanece como fallback para layouts em que Enter apenas cria uma linha.
  await clickSendWithBridge(bridge, signal, `${operationKey}:enter`);
  if (await confirmPromptSubmitted(client, sessionId, signal, submissionBaseline)) return;
  await waitAndClickSend(
    () => evaluate(client, sessionId, `(${composerUploadState.toString()})(document)`),
    (attempt) =>
      bridge.dispatch(
        "click",
        {
          selectors: CHATGPT_SEND_BUTTON_SELECTORS,
        },
        `${operationKey}:click:${attempt}`,
      ),
    signal,
  );
  if (await confirmPromptSubmitted(client, sessionId, signal, submissionBaseline)) return;
  throw codedError("OUTPUT_VALIDATION_FAILED", "O ChatGPT não confirmou o envio do prompt.", true);
}

async function responseState(client, sessionId) {
  // Respostas estruturadas extensas podem manter o renderer ocupado por mais
  // de 15 s enquanto o ChatGPT atualiza o DOM. A leitura permanece sem efeito
  // externo e pode aguardar sem provocar um novo envio do prompt.
  return await evaluate(
    client,
    sessionId,
    `(() => {${PAGE_HELPERS};return cfResponseState()})()`,
    60_000,
  );
}
async function waitForResponse(
  client,
  sessionId,
  baselineCount,
  baselineCompletedActionCount,
  timeoutMs,
  signal,
) {
  const deadline = Date.now() + timeoutMs;
  let previous = "",
    stable = 0,
    stableSince = 0,
    consecutiveReadFailures = 0;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw codedError("CANCELLED", "Execução cancelada.");
    let state;
    try {
      state = await responseState(client, sessionId);
      consecutiveReadFailures = 0;
    } catch (error) {
      if (error?.code !== "UPSTREAM_UNAVAILABLE") throw error;
      consecutiveReadFailures += 1;
      if (consecutiveReadFailures >= 3) {
        throw codedError(
          "COMMAND_OUTCOME_UNKNOWN",
          "O prompt foi enviado, mas o ChatGPT não respondeu às leituras de reconciliação.",
          true,
        );
      }
      await sleep(1000 * consecutiveReadFailures, signal);
      continue;
    }
    const newest = (state?.assistantCount ?? 0) > baselineCount ? (state?.text ?? "") : "";
    if (newest && newest === previous) {
      stable += 1;
    } else {
      stable = 0;
      stableSince = newest ? Date.now() : 0;
    }
    previous = newest;
    const phase = responsePhase({
      hasNewResponse: Boolean(newest),
      generating: Boolean(state?.stop),
      stablePolls: stable,
    });
    const strongCompletion = responseHasStrongCompletionSignal({
      hasNewResponse: Boolean(newest),
      generating: Boolean(state?.stop),
      voiceReady: Boolean(state?.voiceReady),
      completedActionCount: state?.completedActionCount,
      baselineCompletedActionCount,
    });
    if (strongCompletion) {
      await sleep(500, signal);
      const confirmedState = await responseState(client, sessionId);
      const confirmedNewest =
        (confirmedState?.assistantCount ?? 0) > baselineCount ? (confirmedState?.text ?? "") : "";
      if (
        confirmedNewest === newest &&
        responseHasStrongCompletionSignal({
          hasNewResponse: Boolean(confirmedNewest),
          generating: Boolean(confirmedState?.stop),
          voiceReady: Boolean(confirmedState?.voiceReady),
          completedActionCount: confirmedState?.completedActionCount,
          baselineCompletedActionCount,
        })
      ) {
        assertProviderResponseSucceeded(confirmedNewest);
        return {
          text: confirmedNewest.trim(),
          links: confirmedState.links ?? [],
        };
      }
      previous = confirmedNewest;
      stable = 0;
      stableSince = confirmedNewest ? Date.now() : 0;
      continue;
    }
    // A interface pode ocultar momentaneamente o botão "Parar" durante uma
    // pausa longa do streaming. Exigir uma janela contínua sem alterações evita
    // capturar apenas o primeiro fragmento quando os sinais fortes de conclusão
    // não estiverem disponíveis nessa variação da interface.
    if (phase === "completed" && Date.now() - stableSince >= 12_000) {
      await sleep(5_000, signal);
      const confirmedState = await responseState(client, sessionId);
      const confirmedNewest =
        (confirmedState?.assistantCount ?? 0) > baselineCount ? (confirmedState?.text ?? "") : "";
      if (confirmedNewest === newest && !confirmedState?.stop) {
        assertProviderResponseSucceeded(confirmedNewest);
        return {
          text: confirmedNewest.trim(),
          links: confirmedState.links ?? [],
        };
      }
      previous = confirmedNewest;
      stable = 0;
      stableSince = confirmedNewest ? Date.now() : 0;
      continue;
    }
    const hint = String(state?.bodyHint ?? "");
    if (/usage limit|rate limit|reached.*limit|limite de uso/i.test(hint))
      throw codedError("RATE_LIMIT", "O ChatGPT informou limite temporário de uso.", true);
    if (/captcha|verify you are human/i.test(hint))
      throw codedError("AUTHENTICATION_FAILED", "O ChatGPT exige verificação manual.", true);
    await waitForDomMutation(client, sessionId, 1_000, signal);
  }
  throw codedError("TIMEOUT", "O ChatGPT não concluiu a resposta no prazo.", true);
}

async function generatePart(client, sessionId, bridge, prompt, settings, signal, operationKey) {
  const before = await responseState(client, sessionId),
    baseline = before?.assistantCount ?? 0,
    baselineCompletedActionCount = before?.completedActionCount ?? 0,
    baselineUserTurnCount = before?.userTurnCount ?? 0;
  await setPrompt(bridge, prompt, `prompt:${operationKey}`);
  await clickSend(client, sessionId, bridge, signal, `send:${operationKey}`, {
    baselineUserTurnCount,
    baselineAssistantTurnCount: baseline,
  });
  return await waitForResponse(
    client,
    sessionId,
    baseline,
    baselineCompletedActionCount,
    clampInteger(settings?.responseTimeoutSeconds, 1200, 30, 3600) * 1000,
    signal,
  );
}

async function generateImagePart(
  client,
  sessionId,
  bridge,
  prompt,
  settings,
  signal,
  operationKey,
) {
  const before = await responseState(client, sessionId);
  const baselineImages = await evaluate(
    client,
    sessionId,
    `(() => {${PAGE_HELPERS};return cfGeneratedImages()})()`,
  );
  const baselineSources = (baselineImages ?? []).map((image) => image.src).filter(Boolean);
  await setPrompt(bridge, prompt, `image-prompt:${operationKey}`);
  await clickSend(client, sessionId, bridge, signal, `image-send:${operationKey}`, {
    baselineUserTurnCount: before?.userTurnCount ?? 0,
    baselineAssistantTurnCount: before?.assistantCount ?? 0,
  });
  const deadline =
    Date.now() + clampInteger(settings?.responseTimeoutSeconds, 1200, 30, 3600) * 1000;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw codedError("CANCELLED", "Execução cancelada.");
    const state = await evaluate(
      client,
      sessionId,
      `(() => {${PAGE_HELPERS};const images=cfGeneratedImages();return{images,stop:cfGenerating(),href:location.href}})()`,
    );
    const newImages = generatedImagesAfterBaseline(state.images, baselineSources);
    if (newImages.length && !state.stop)
      return {
        text: newImages.at(-1)?.alt || "Imagem gerada",
        links: [],
        imageBaselineSources: baselineSources,
        conversationId: validateConversationUrl(state.href),
      };
    const body = await evaluate(client, sessionId, "(document.body?.innerText||'').slice(-4000)");
    if (/usage limit|rate limit|reached.*limit|limite de uso/i.test(body))
      throw codedError("RATE_LIMIT", "O ChatGPT informou limite de geração de imagens.", true);
    await sleep(1200, signal);
  }
  throw codedError("TIMEOUT", "O ChatGPT não concluiu a imagem no prazo.", true);
}

async function captureGeneratedImages(
  client,
  sessionId,
  services,
  request,
  timeoutMs,
  baselineSources,
  options = {},
) {
  const deadline = Date.now() + timeoutMs;
  const capturedBySource = new Map();
  const excludedContentHashes = options.excludedContentHashes ?? new Set();
  const maxImages = clampInteger(options.maxImages, Number.MAX_SAFE_INTEGER, 1, 100);
  let unchangedImageSeen = false;
  let quietSince;
  while (Date.now() < deadline) {
    if (services.signal?.aborted) throw codedError("CANCELLED", "Execução cancelada.");
    let candidates;
    try {
      candidates = generatedImagesAfterBaseline(
        await evaluate(client, sessionId, `(() => {${PAGE_HELPERS};return cfGeneratedImages()})()`),
        baselineSources,
      ).filter((image) => !capturedBySource.has(image.src));
    } catch (error) {
      if (capturedBySource.size && isCdpConnectionLoss(error)) break;
      throw error;
    }
    if (candidates.length) {
      let payloads;
      try {
        payloads = await evaluate(
          client,
          sessionId,
          `(async()=>Promise.all(${JSON.stringify(candidates)}.map(async image=>{try{const r=await fetch(image.src,{credentials:'include'});if(!r.ok)throw new Error('HTTP '+r.status);const b=new Uint8Array(await r.arrayBuffer());let s='';const n=32768;for(let i=0;i<b.length;i+=n)s+=String.fromCharCode(...b.subarray(i,i+n));return{...image,base64:btoa(s),mimeType:(r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()}}catch(error){return{...image,error:String(error?.message||error)}}})))()`,
        );
      } catch (error) {
        if (capturedBySource.size && isCdpConnectionLoss(error)) break;
        throw error;
      }
      let added = false;
      for (const image of payloads ?? []) {
        if (image.error || capturedBySource.has(image.src)) continue;
        const entry = await materializeGeneratedImage(image, services, request, {
          excludedContentHashes,
        });
        if (entry?.excluded) {
          unchangedImageSeen = true;
          continue;
        }
        if (!entry) continue;
        const variantIndex = capturedBySource.size;
        capturedBySource.set(image.src, entry);
        const captured = [...capturedBySource.values()];
        await publishGeneratedImagePartial(
          services,
          request,
          captured,
          entry.file,
          variantIndex,
          options.conversationId,
        );
        added = true;
        if (capturedBySource.size >= maxImages) break;
      }
      if (added) quietSince = Date.now();
    }
    if (capturedBySource.size >= maxImages) break;
    if (capturedBySource.size && quietSince && Date.now() - quietSince >= 3_000) break;
    await sleep(capturedBySource.size ? 500 : 1000, services.signal);
  }
  assertGeneratedImageCapture(capturedBySource.size, unchangedImageSeen);
  const captured = [...capturedBySource.values()];
  return {
    files: captured.map((entry) => entry.file),
    artifacts: captured.map((entry) => entry.artifact),
    dimensions: captured.map((entry) => entry.image),
  };
}

export function assertGeneratedImageCapture(capturedCount, unchangedImageSeen) {
  if (capturedCount > 0) return;
  if (unchangedImageSeen)
    throw codedError(
      "OUTPUT_VALIDATION_FAILED",
      "A regeneração devolveu a mesma imagem, sem mudança real.",
      true,
    );
  throw codedError(
    "OUTPUT_VALIDATION_FAILED",
    "A resposta terminou sem uma imagem gerada capturável.",
    true,
  );
}

const IMAGE_MIME_BY_EXTENSION = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export async function imageActionBaselineHashes(request, services) {
  if (request?.invocation?.mode !== "item_action") return new Set();
  imageItemAction(request);
  const files = collectStoredFiles(request?.itemAction?.output);
  if (files.length !== 1)
    throw codedError(
      "INVALID_INPUT",
      "A regeneração exige exatamente uma imagem materializada como origem.",
    );
  const path = await services.resolveInputFile(files[0]);
  const info = await stat(path);
  if (!info.isFile() || info.size < 1 || info.size > MAX_ATTACHMENT_BYTES)
    throw codedError("INVALID_INPUT", "A imagem de origem da regeneração é inválida.");
  return new Set([
    createHash("sha256")
      .update(await readFile(path))
      .digest("hex"),
  ]);
}

export function sniffImageMimeType(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 12) return undefined;
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  )
    return "image/webp";
  return undefined;
}

function decodeImagePayload(image) {
  const encoded = String(image?.base64 ?? "").trim();
  if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 !== 0)
    return undefined;
  const bytes = Buffer.from(encoded, "base64");
  if (!bytes.length || bytes.length > 50 * 1024 * 1024) return undefined;
  const detectedMimeType = sniffImageMimeType(bytes);
  if (!detectedMimeType) return undefined;
  const declaredMimeType = String(image?.mimeType ?? "")
    .trim()
    .toLowerCase()
    .replace("image/jpg", "image/jpeg");
  if (
    declaredMimeType &&
    declaredMimeType !== "application/octet-stream" &&
    declaredMimeType !== detectedMimeType
  )
    return undefined;
  return {
    bytes,
    mimeType: detectedMimeType,
    extension: IMAGE_MIME_BY_EXTENSION[detectedMimeType],
  };
}

export async function materializeGeneratedImage(image, services, request, options = {}) {
  const decoded = decodeImagePayload(image);
  if (!decoded) return undefined;
  const contentHash = createHash("sha256").update(decoded.bytes).digest("hex");
  if (options.excludedContentHashes?.has(contentHash)) return { excluded: true, contentHash };
  const artifactId = `chatgpt-image-${createHash("sha256")
    .update(
      `${request?.executionId || "execution"}:${request?.blockId || "block"}:${request?.attempt || 1}:${request?.batch?.itemId || "single"}:${contentHash}`,
    )
    .digest("hex")
    .slice(0, 16)}`;
  const name = `${artifactId}.${decoded.extension}`;
  await writeFile(services.getOutputPath(name), decoded.bytes);
  return {
    image: { ...image, mimeType: decoded.mimeType },
    file: {
      id: artifactId,
      name,
      mimeType: decoded.mimeType,
      size: decoded.bytes.length,
      url: `artifact://${artifactId}`,
    },
    artifact: {
      id: artifactId,
      name,
      mimeType: decoded.mimeType,
      size: decoded.bytes.length,
      source: { kind: "path", path: name },
    },
    contentHash,
  };
}

export function imageItemUpdate(request, file, variantIndex, conversationId) {
  return {
    key: conversationId
      ? imageConversationCorrelation(request, conversationId)
      : request?.itemAction?.key || "generation",
    variantKey: `image:${variantIndex}`,
    outputPort: "images",
    state: "completed",
    input: request?.inputs?.prompt ?? request?.resolvedInstruction ?? null,
    value: file,
  };
}

export async function publishGeneratedImagePartial(
  services,
  request,
  captured,
  file,
  variantIndex,
  conversationId,
) {
  await services.publishPartial?.({
    values: imageResponseValues(
      {
        files: captured.map((item) => item.file),
      },
      "Imagem gerada",
    ),
    artifacts: captured.map((item) => item.artifact),
    itemUpdates: [imageItemUpdate(request, file, variantIndex, conversationId)],
    message: `${captured.length} imagem(ns) capturada(s).`,
  });
}

export function isCdpConnectionLoss(error) {
  return /CDP n[aã]o conectado|WebSocket.*(?:closed|close)|socket.*(?:closed|hang up)/i.test(
    String(error?.message ?? error ?? ""),
  );
}

export function imageResponseValues(captured, description) {
  return {
    image: captured.files[0],
    images: captured.files,
    description: description.trim(),
  };
}

export function generatedImagesAfterBaseline(images = [], baselineSources = []) {
  const baseline = new Set(baselineSources);
  const unique = new Map();
  for (const image of images ?? []) {
    const src = String(image?.src ?? "").trim();
    if (!src || baseline.has(src) || unique.has(src)) continue;
    unique.set(src, { ...image, src });
  }
  return [...unique.values()];
}

async function configureProfile(request, services) {
  const settings = request?.settings ?? {};
  let runtime;
  try {
    runtime = resolveProfileRuntime(request, services);
    assertDedicatedProfilePath(runtime.profilePath, settings.allowExistingChromeProfile === true);
  } catch (error) {
    return resultError(
      error?.code || "INVALID_CONFIGURATION",
      error?.message || "Perfil inválido.",
    );
  }
  if (request?.invocation?.action === "status") {
    return {
      status: "success",
      values: { ready: await profileIsPrepared(runtime, runtime.name) },
    };
  }
  if (request?.invocation?.action !== "prepare") {
    return resultError("INVALID_CONFIGURATION", "Ação de configuração de perfil inválida.");
  }

  let client,
    bridge,
    taskTargetId,
    closeTaskTarget = false;
  try {
    const launched = await launchOrReuseChrome({
      profilePath: runtime.profilePath,
      port: runtime.port,
      startMinimized: false,
      keepBrowserOpen: false,
      signal: services.signal,
      coreSession: settings.__contentFlowBrowserSession,
    });
    client = await new CdpClient(launched.version.webSocketDebuggerUrl).connect(services.signal);
    const initialPage = await attachChatGptPage(client, services.signal, true);
    bridge = await prepareProfileSession({
      attachBridge: () =>
        attachContentFlowBridge({
          client,
          pageSessionId: initialPage.sessionId,
          pluginId: PLUGIN_ID,
          profileId: runtime.name,
          request,
          signal: services.signal,
          allowedOrigins: ["https://chatgpt.com"],
          waitMs: PROFILE_SETUP_WAIT_MS,
        }),
      attachPage: () => attachChatGptPage(client, services.signal, true),
      waitPrompt: (sessionId) =>
        waitForPrompt(client, sessionId, PROFILE_SETUP_WAIT_MS, services.signal),
    });
    await markProfilePrepared(runtime, runtime.name);
    return {
      status: "success",
      values: { ready: true, message: `Perfil ${runtime.name} validado no ChatGPT.` },
    };
  } catch (error) {
    return resultError(
      error?.code || "AUTHENTICATION_FAILED",
      error?.message || "Não foi possível validar o login do ChatGPT.",
      Boolean(error?.retryable),
    );
  } finally {
    await bridge?.dispose();
    await closeBrowserGracefully(client);
  }
}

async function prepareProfileSession({ attachBridge, attachPage, waitPrompt }) {
  // The user may navigate the initial ChatGPT tab to chrome://extensions while
  // installing Browser Bridge. Wait for the extension first, then reattach (or
  // create) a ChatGPT tab and wait without a setup deadline for login.
  const bridge = await attachBridge();
  try {
    const { sessionId } = await attachPage();
    await waitPrompt(sessionId);
    return bridge;
  } catch (error) {
    await bridge?.dispose();
    throw error;
  }
}

async function executeHandler(request, services) {
  if (request?.invocation?.mode === "configure") return await configureProfile(request, services);
  const settings = request?.settings ?? {},
    capabilityId = String(request?.capabilityId ?? "generate-text-in-browser"),
    mock = String(settings.diagnosticMockResponse ?? "").trim();
  if (services.signal?.aborted) return resultError("CANCELLED", "Execução cancelada.");
  const startMinimized =
    typeof request?.configuration?.startMinimized === "boolean"
      ? request.configuration.startMinimized
      : settings.startMinimized !== false;
  if (mock) {
    try {
      if (capabilityId === "choose-library-item-in-browser")
        return { status: "success", values: { result: parseSelectedItemId(mock, request) } };
      if (capabilityId === "validate-content-in-browser")
        return { status: "success", values: parseValidationValues(mock, request) };
      if (["search-web-in-browser", "deep-research-in-browser"].includes(capabilityId))
        return { status: "success", values: searchResponseValues(mock, [], request) };
      if (capabilityId === "generate-image-in-browser") {
        return resultError(
          "INVALID_CONFIGURATION",
          "A geração de imagem não usa diagnosticMockResponse porque precisa produzir um artifact real.",
        );
      }
      return {
        status: "success",
        values: generationResponseValues(mock, [{ text: mock }], request),
      };
    } catch (error) {
      return resultError(
        error?.code || "OUTPUT_VALIDATION_FAILED",
        error?.message || "Resposta simulada inválida.",
      );
    }
  }

  let parts,
    mode = "standard";
  try {
    if (capabilityId === "generate-text-in-browser") {
      parts = buildParts(request);
      mode = "standard";
    } else if (capabilityId === "search-web-in-browser") {
      parts = [buildSearchPrompt(request, false)];
    } else if (capabilityId === "deep-research-in-browser") {
      parts = [buildSearchPrompt(request, true)];
      mode = "deep";
    } else if (capabilityId === "choose-library-item-in-browser")
      parts = [buildChoosePrompt(request)];
    else if (capabilityId === "validate-content-in-browser")
      parts = [buildValidationPrompt(request)];
    else if (["analyze-images-in-browser", "analyze-documents-in-browser"].includes(capabilityId)) {
      parts = [buildAnalysisPrompt(request, capabilityId.includes("images"))];
      mode = "standard";
    } else if (capabilityId === "generate-image-in-browser") {
      parts = [buildImagePrompt(request)];
      mode = "image";
    } else throw codedError("INVALID_CONFIGURATION", `Capability desconhecida: ${capabilityId}.`);
  } catch (error) {
    return resultError(
      error?.code || "INVALID_CONFIGURATION",
      error?.message || "Configuração inválida.",
    );
  }

  const configuration = request?.configuration ?? {};
  const conversation = conversationForInvocation(request, capabilityId);
  let client,
    bridge,
    taskTargetId,
    closeTaskTarget = false;
  try {
    const profileRuntime = resolveProfileRuntime(request, services),
      profileName = profileRuntime.name,
      profilePath = profileRuntime.profilePath,
      port = profileRuntime.port;
    let primaryAttachments = await resolveAttachments(request, services);
    if (capabilityId === "generate-text-in-browser") {
      const inline = primaryAttachments.filter(
        (item) => /\.(?:srt|txt|md)$/i.test(item.name) && item.size <= 32_000,
      );
      if (inline.length) {
        const documents = await Promise.all(
          inline.map(async (item) => `Arquivo ${item.name}:\n${await readFile(item.path, "utf8")}`),
        );
        parts[0] = `${parts[0]}\n\n${documents.join("\n\n")}`;
        primaryAttachments = primaryAttachments.filter((item) => !inline.includes(item));
      }
    }
    const excludedImageHashes = await imageActionBaselineHashes(request, services);
    assertDedicatedProfilePath(profilePath, settings.allowExistingChromeProfile === true);
    if (!(await profileIsPrepared(profileRuntime, profileName))) {
      throw codedError(
        "AUTHENTICATION_FAILED",
        `O perfil ${profileName} ainda não foi salvo. Abra a configuração do Método e use Salvar perfil antes de executar.`,
      );
    }
    const trace =
      settings.diagnosticTrace === true
        ? (message) => process.stderr.write(`[ChatGPT Browser] ${message}\n`)
        : () => {};
    const step = (message) => process.stderr.write(`[ChatGPT Browser] ${message}\n`);
    step(`Preparando perfil ${profileName} para ${parts.length} etapa(s).`);
    const keepBrowserOpen = settings.keepBrowserOpen !== false;
    const launched = await launchOrReuseChrome({
      profilePath,
      port,
      startMinimized,
      keepBrowserOpen,
      signal: services.signal,
      coreSession: settings.__contentFlowBrowserSession,
    });
    step(`Chrome ${launched.reused ? "reutilizado" : "iniciado"}; conectando ao CDP.`);
    client = await new CdpClient(launched.version.webSocketDebuggerUrl, trace).connect(
      services.signal,
    );
    step("CDP conectado; anexando a aba do ChatGPT.");
    const taskPage = await attachChatGptPage(client, services.signal, false, launched.reused);
    let { sessionId } = taskPage;
    taskTargetId = taskPage.targetId;
    closeTaskTarget = true;
    step(
      `Aba do ChatGPT anexada (${taskPage.created ? "nova" : "existente"}); preparando conversa.`,
    );
    const reusedConversation = await prepareConversation(
      client,
      sessionId,
      conversation,
      clampInteger(settings.interactiveWaitSeconds, 600, 30, 900) * 1000,
      services.signal,
      taskPage.created,
    );
    step(`Conversa preparada (${reusedConversation ? "reutilizada" : "nova"}).`);
    await markTaskPage(client, sessionId, request, services.signal);
    parts = partsForConversation(parts, conversation, reusedConversation);
    const fallbackAttachments = reusedConversation
      ? []
      : await resolveFallbackAttachments(request, services, conversation);
    const attachments = attachmentsForConversation(
      primaryAttachments,
      fallbackAttachments,
      reusedConversation,
      conversation?.continuationMessage,
    );
    if (attachments.length) {
      step(`Enviando ${attachments.length} anexo(s) autorizado(s).`);
      await attachFiles(client, sessionId, attachments, services.signal);
    }
    if (capabilityId === "generate-image-in-browser") {
      bridge = await attachContentFlowBridge({
        client,
        pageSessionId: sessionId,
        pluginId: PLUGIN_ID,
        profileId: profileName,
        request,
        signal: services.signal,
        allowedOrigins: ["https://chatgpt.com"],
      });
      await clickMode(bridge, mode);
    }
    const responses = [],
      retryAttempts = 0,
      delayBetweenPartsMs = 0;
    for (let index = 0; index < parts.length; index += 1) {
      let lastError;
      for (let attempt = 0; attempt <= retryAttempts; attempt += 1) {
        try {
          step(
            `Etapa ${index + 1}/${parts.length}, tentativa ${attempt + 1}/${retryAttempts + 1}.`,
          );
          if (capabilityId === "generate-image-in-browser") {
            responses.push(
              await generateImagePart(
                client,
                sessionId,
                bridge,
                parts[index],
                settings,
                services.signal,
                batchOperationKey(request, index, attempt),
              ),
            );
          } else {
            const before = await responseState(client, sessionId);
            const baseline = before?.assistantCount ?? 0;
            const baselineCompletedActionCount = before?.completedActionCount ?? 0;
            const targetUrl = await evaluate(client, sessionId, "location.href");
            await detachChatGptPage(client, sessionId);
            sessionId = undefined;
            await sleep(300, services.signal);
            bridge = await attachContentFlowBridge({
              client,
              pageTargetId: taskTargetId,
              expectedUrl: targetUrl,
              pluginId: PLUGIN_ID,
              profileId: profileName,
              request,
              signal: services.signal,
              allowedOrigins: ["https://chatgpt.com"],
            });
            await clickMode(bridge, mode);
            await setPrompt(bridge, parts[index], `prompt:${index}:${attempt}`);
            await clickSendWithBridge(bridge, services.signal, `send:${index}:${attempt}`);
            await bridge.dispose();
            bridge = undefined;
            // chrome.debugger.detach is asynchronous in the extension worker;
            // give the target a short handoff window before CDP confirmation.
            await sleep(5000, services.signal);
            sessionId = await attachExistingChatGptPage(client, taskTargetId, services.signal);
            let submitted = await confirmPromptSubmitted(client, sessionId, services.signal, {
              baselineUserTurnCount: before?.userTurnCount ?? 0,
              baselineAssistantTurnCount: baseline,
            });
            if (!submitted) {
              // Enter can be interpreted as editing the composer by a provider
              // UI variant. Only after the first attempt is reconciled as not
              // submitted do we issue the idempotent fallback click.
              await detachChatGptPage(client, sessionId);
              sessionId = undefined;
              await sleep(300, services.signal);
              bridge = await attachContentFlowBridge({
                client,
                pageTargetId: taskTargetId,
                expectedUrl: targetUrl,
                pluginId: PLUGIN_ID,
                profileId: profileName,
                request,
                signal: services.signal,
                allowedOrigins: ["https://chatgpt.com"],
              });
              await bridge.dispatch(
                "click",
                { selectors: CHATGPT_SEND_BUTTON_SELECTORS, preferDomActivation: true },
                `send:${index}:${attempt}:fallback-click`,
              );
              await bridge.dispose();
              bridge = undefined;
              await sleep(5000, services.signal);
              sessionId = await attachExistingChatGptPage(client, taskTargetId, services.signal);
              submitted = await confirmPromptSubmitted(client, sessionId, services.signal, {
                baselineUserTurnCount: before?.userTurnCount ?? 0,
                baselineAssistantTurnCount: baseline,
              });
            }
            if (!submitted) {
              throw codedError(
                "OUTPUT_VALIDATION_FAILED",
                "O ChatGPT não confirmou o envio do prompt.",
                true,
              );
            }
            responses.push(
              await waitForResponse(
                client,
                sessionId,
                baseline,
                baselineCompletedActionCount,
                clampInteger(settings?.responseTimeoutSeconds, 1200, 30, 3600) * 1000,
                services.signal,
              ),
            );
          }
          lastError = undefined;
          break;
        } catch (error) {
          lastError = error;
          if (bridge && capabilityId !== "generate-image-in-browser") {
            await bridge.dispose().catch(() => undefined);
            bridge = undefined;
          }
          if (!sessionId && taskTargetId && capabilityId !== "generate-image-in-browser") {
            sessionId = await attachExistingChatGptPage(
              client,
              taskTargetId,
              services.signal,
            ).catch(() => undefined);
          }
          if (
            !error?.retryable ||
            attempt >= retryAttempts ||
            ["AUTHENTICATION_FAILED", "RATE_LIMIT"].includes(error?.code)
          )
            break;
          await sleep(2000 * (attempt + 1), services.signal);
        }
      }
      if (lastError) throw lastError;
      if (capabilityId === "generate-text-in-browser") {
        const partialText = cleanGeneratedText(
          responses.map((response) => response.text).join("\n\n"),
        );
        await services.publishPartial?.({
          values: generationResponseValues(partialText, responses, request),
          progress: (index + 1) / parts.length,
          message: `Resposta ${index + 1} de ${parts.length} capturada.`,
        });
      }
      if (index < parts.length - 1) await sleep(delayBetweenPartsMs, services.signal);
    }
    const combined = responses.map((response) => response.text).join("\n\n"),
      sources = [
        ...new Set(responses.flatMap((response) => response.links).map((link) => link.href)),
      ].slice(0, 10);
    let values;
    if (capabilityId === "generate-image-in-browser") {
      let conversationId = responses.at(-1)?.conversationId;
      if (!conversationId)
        try {
          conversationId = await currentConversationUrl(client, sessionId);
        } catch (error) {
          if (!isCdpConnectionLoss(error)) throw error;
        }
      const captured = await captureGeneratedImages(
        client,
        sessionId,
        services,
        request,
        clampInteger(settings?.responseTimeoutSeconds, 1200, 30, 3600) * 1000,
        responses[0]?.imageBaselineSources,
        {
          conversationId,
          excludedContentHashes: excludedImageHashes,
          maxImages: request?.invocation?.mode === "item_action" ? 1 : 100,
        },
      );
      await services.publishPartial?.({
        values: imageResponseValues(captured, combined),
        artifacts: captured.artifacts,
        progress: 1,
        message: `${captured.files.length} imagem(ns) capturada(s).`,
      });
      return {
        status: "success",
        values: imageResponseValues(captured, combined),
        artifacts: captured.artifacts,
        ...(!request?.batch && conversationId ? { conversation: { id: conversationId } } : {}),
        usage: {
          provider: "OpenAI / ChatGPT Images",
          outputUnits: captured.files.reduce((total, file) => total + file.size, 0),
          unit: "bytes",
        },
      };
    }
    const conversationId = await currentConversationUrl(client, sessionId);
    if (["search-web-in-browser", "deep-research-in-browser"].includes(capabilityId))
      values = searchResponseValues(combined.trim(), sources, request);
    else if (capabilityId === "choose-library-item-in-browser")
      values = { result: parseSelectedItemId(combined, request) };
    else if (capabilityId === "validate-content-in-browser")
      values = parseValidationValues(combined, request);
    else {
      const result = cleanGeneratedText(combined);
      const minimum = 1;
      if (result.length < minimum)
        throw codedError(
          "OUTPUT_VALIDATION_FAILED",
          `Resultado com ${result.length} caracteres; mínimo ${minimum}.`,
          true,
        );
      values = generationResponseValues(result, responses, request);
    }
    await evaluate(
      client,
      sessionId,
      `(() => { const url = new URL(location.href); url.hash = "contentflow-ready-chatgpt"; history.replaceState(history.state, "", url); return true; })()`,
    );
    closeTaskTarget = false;
    return {
      status: "success",
      values,
      conversation: { id: conversationId },
      usage: { provider: "OpenAI / ChatGPT web", outputUnits: combined.length, unit: "characters" },
    };
  } catch (error) {
    if (services.signal?.aborted || error?.code === "CANCELLED")
      return resultError("CANCELLED", "Execução cancelada.");
    return resultError(
      error?.code || "UPSTREAM_UNAVAILABLE",
      error?.message || "Falha na automação do ChatGPT.",
      Boolean(error?.retryable),
    );
  } finally {
    await bridge?.dispose();
    if (closeTaskTarget && taskTargetId)
      try {
        await client?.send("Target.closeTarget", { targetId: taskTargetId });
      } catch {}
    client?.close();
  }
}

export async function execute(request, services) {
  const bridgeDiagnosticsState = await createBridgeDiagnostics(request, services);
  const response = await executeHandler(
    { ...request, __bridgeDiagnosticsState: bridgeDiagnosticsState },
    services,
  );
  return { ...response, bridgeDiagnostics: bridgeDiagnosticsState.bridgeDiagnostics };
}

export const __test = {
  attachmentsForConversation,
  buildParts,
  buildSearchPrompt,
  buildChoosePrompt,
  buildValidationPrompt,
  buildAnalysisPrompt,
  buildImagePrompt,
  clickMode,
  clickSendWithBridge,
  cleanGeneratedText,
  collectStoredFiles,
  expandTemplate,
  normalizeAccountProfile,
  outlineItems,
  parseSelectedItemId,
  parseValidationValues,
  profileIsPrepared,
  markProfilePrepared,
  profilePathFor,
  resolveProfileRuntime,
  runtimeProfilePath,
  profilePort,
  closeBrowserGracefully,
  taskPageMarker,
  prepareConversation,
  prepareProfileSession,
  searchResponseValues,
  generationResponseValues,
  recordOutputInstruction,
  imageResponseValues,
  generatedImagesAfterBaseline,
  isCdpConnectionLoss,
  generationControlIsStop,
  voiceControlIsReady,
  responseHasStrongCompletionSignal,
  promptSubmissionConfirmed,
  waitForResponse,
  classifyProviderResponseFailure,
  summarizeBlock,
  responsePhase,
};
