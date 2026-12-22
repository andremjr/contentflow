import { devProbe, monitorEnabled } from "./dev-monitor/client";
import { eventSchema, type EventInput } from "./dev-monitor/contract";
import { spawn } from "node:child_process";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { rename, rm } from "node:fs/promises";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type {
  PluginExecutionRequest,
  PluginExecutionResponse,
  PluginArtifact,
  PluginClaimedWorkItem,
  PluginManifest,
  PluginPartialUpdate,
  PluginPlannedWorkItem,
  PluginWorkItemUpdate,
  PluginWorkItemUpdateReceipt,
} from "../src/lib/plugin-contract";
import type { BlockExecutionItemValue, RuntimeValue, StoredFile } from "../src/lib/domain";
import {
  assertRemoteArtifactNetworkPermission,
  DEFAULT_REMOTE_ARTIFACT_MAX_BYTES,
  downloadRemoteArtifact,
} from "./remote-artifact-downloader";
import { findPluginManifest, validatePluginDirectory } from "./plugin-validation";
import {
  isSafePluginVersion,
  pluginCatalogCompatibility,
  type PluginCompatibility,
} from "./plugin-catalog";
import {
  BrowserSessionManager,
  coreBrowserSessionVisibility,
  shouldAutoCloseCoreBrowserSession,
} from "./browser-session-manager";

const browserSessionManager = new BrowserSessionManager();

export async function disposeCoreBrowserSessions() {
  await browserSessionManager.dispose();
}

export function storedArtifactsDeclaredByUpdate(
  storedArtifacts: StoredFile[],
  declaredArtifacts: PluginArtifact[] | undefined,
) {
  if (!declaredArtifacts?.length) return [];
  const declaredIds = new Set(declaredArtifacts.map((artifact) => artifact.id));
  return storedArtifacts.filter((artifact) => declaredIds.has(artifact.id));
}

export type PluginSource = "local" | "installed";

export type RegisteredPlugin = {
  id: string;
  source: PluginSource;
  directory: string;
  absoluteDirectory: string;
  entrypoint: string;
  manifest: PluginManifest;
  executable: boolean;
};

type PluginIssue = { directory: string; message: string };

/** Identification for package administration only. Never a PluginManifest or an executor. */
export type AdministrativePlugin = {
  id: string;
  source: PluginSource;
  directory: string;
  absoluteDirectory: string;
  manifest: Pick<PluginManifest, "id" | "name" | "version" | "description" | "author"> & {
    apiVersion?: string;
    minCoreVersion?: string;
    capabilities: [];
    permissions: [];
  };
  executable: false;
  compatibility: PluginCompatibility;
};

const maxPluginExecutionMs = 24 * 60 * 60 * 1_000;
const maxArtifactBytes = 4 * 1024 * 1024 * 1024;
const maxArtifactBatchBytes = 4 * 1024 * 1024 * 1024;
const maxRemoteArtifactBatchBytes = 2 * 1024 * 1024 * 1024;
const maxArtifactsPerResponse = 100;
const partialPrefix = "CONTENTFLOW_PARTIAL\t";
const servicePrefix = "CONTENTFLOW_SERVICE\t";
const serviceResultPrefix = "CONTENTFLOW_SERVICE_RESULT\t";
const applicationRoot = path.resolve(process.env.CONTENTFLOW_APP_ROOT ?? process.cwd());
const defaultDataRoot =
  process.platform === "win32" && process.env.APPDATA
    ? path.join(process.env.APPDATA, "ContentFlow", "data")
    : path.join(applicationRoot, "data");
const dataRoot = path.resolve(process.env.CONTENTFLOW_DATA_DIR ?? defaultDataRoot);
const browserBridgeDirectory = path.join(dataRoot, "browser-bridge");
const localPluginsRoot = path.resolve(
  process.env.CONTENTFLOW_LOCAL_PLUGINS_DIR ?? path.join(dataRoot, "plugins", "local"),
);
const installedPluginsRoot = path.resolve(
  process.env.CONTENTFLOW_INSTALLED_PLUGINS_DIR ?? path.join(dataRoot, "plugins", "installed"),
);
const developmentLinksRoot = path.resolve(
  process.env.CONTENTFLOW_DEVELOPMENT_LINKS_DIR ?? path.join(dataRoot, "plugins", "development"),
);

function pathIsInside(root: string, candidate: string) {
  const relative = path.relative(root, candidate);
  return (
    relative === "" ||
    (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`))
  );
}

function assertNoExternalLinks(root: string) {
  const visit = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const candidate = path.join(directory, entry.name);
      const stat = lstatSync(candidate);
      if (stat.isSymbolicLink()) {
        const resolved = realpathSync(candidate);
        if (!pathIsInside(root, resolved)) {
          throw new Error("A pasta autorizada contém link simbólico para fora da raiz permitida.");
        }
        continue;
      }
      if (stat.isDirectory()) visit(candidate);
    }
  };
  visit(root);
}

export function windowsExecutableDiscoveryReadPaths(
  environment: NodeJS.ProcessEnv = process.env,
  platform = process.platform,
) {
  if (platform !== "win32") return [];
  return [
    environment.PROGRAMFILES &&
      path.join(environment.PROGRAMFILES, "Google", "Chrome", "Application", "chrome.exe"),
    environment["PROGRAMFILES(X86)"] &&
      path.join(environment["PROGRAMFILES(X86)"], "Google", "Chrome", "Application", "chrome.exe"),
    environment.LOCALAPPDATA &&
      path.join(environment.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe"),
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ].filter(
    (candidate, index, candidates): candidate is string =>
      Boolean(candidate) && candidates.indexOf(candidate) === index,
  );
}

const registry = new Map<string, RegisteredPlugin>();
const administrativeRegistry = new Map<string, AdministrativePlugin>();
let discoveryIssues: PluginIssue[] = [];

export function pluginRegistrationConflictIsReportable(
  registeredSource: PluginSource,
  incomingSource: PluginSource,
) {
  // Pastas locais e vínculos de desenvolvimento têm precedência deliberada
  // sobre a cópia instalada para permitir testar uma correção no aplicativo.
  return !(registeredSource === "local" && incomingSource === "installed");
}

function scanPluginDirectory(
  pluginDirectory: string,
  source: PluginSource,
  displayDirectory?: string,
) {
  const shownDirectory =
    displayDirectory ?? path.relative(applicationRoot, pluginDirectory).replaceAll("\\", "/");
  const manifestPath = findPluginManifest(pluginDirectory);
  if (!manifestPath) return;
  try {
    const validated = validatePluginDirectory(pluginDirectory, true);
    const { manifest, absoluteDirectory: realDirectory, entrypoint: realEntrypoint } = validated;
    const compatibility = pluginCatalogCompatibility(manifest);
    if (compatibility.status !== "compatible")
      throw new Error("O plugin exige uma versão mais recente do ContentFlow.");
    const registered = registry.get(manifest.id) ?? administrativeRegistry.get(manifest.id);
    if (registered) {
      if (!pluginRegistrationConflictIsReportable(registered.source, source)) return;
      throw new Error(`O id ${manifest.id} já foi registrado por outro plugin.`);
    }
    registry.set(manifest.id, {
      id: manifest.id,
      source,
      directory: shownDirectory,
      absoluteDirectory: realDirectory,
      entrypoint: realEntrypoint,
      manifest,
      executable: true,
    });
  } catch (error) {
    // Only safe identity/version and display metadata survive failed validation. No legacy
    // capabilities, entrypoint, permissions, secrets, profile setup or runtime are interpreted.
    try {
      const raw = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
      if (
        source === "installed" &&
        typeof raw.id === "string" &&
        raw.id.length <= 200 &&
        /^[a-z0-9]+(?:[.-][a-z0-9]+)+$/.test(raw.id) &&
        isSafePluginVersion(raw.version) &&
        !registry.has(raw.id) &&
        !administrativeRegistry.has(raw.id)
      ) {
        const absoluteDirectory = realpathSync(pluginDirectory);
        if (!pathIsInside(realpathSync(installedPluginsRoot), absoluteDirectory))
          throw new Error("Invalid installed path");
        const metadata = {
          apiVersion: typeof raw.apiVersion === "string" ? raw.apiVersion.slice(0, 20) : undefined,
          minCoreVersion: isSafePluginVersion(raw.minCoreVersion) ? raw.minCoreVersion : undefined,
        };
        const compatibility = pluginCatalogCompatibility(metadata);
        const display = (value: unknown, fallback: string, limit: number) =>
          typeof value === "string" ? value.slice(0, limit) : fallback;
        administrativeRegistry.set(raw.id, {
          id: raw.id,
          source,
          directory: shownDirectory,
          absoluteDirectory,
          manifest: {
            id: raw.id,
            version: raw.version,
            name: display(raw.name, raw.id, 100),
            description: display(raw.description, "", 500),
            author: display(raw.author, "", 100),
            ...metadata,
            capabilities: [],
            permissions: [],
          },
          executable: false,
          compatibility:
            compatibility.status === "compatible"
              ? { status: "incompatible", reason: "invalid_manifest" }
              : compatibility,
        });
      }
    } catch {
      // Unidentifiable manifests remain diagnostic issues, never administrative targets.
    }
    discoveryIssues.push({
      directory: shownDirectory,
      message: error instanceof Error ? error.message : "Não foi possível carregar o plugin.",
    });
  }
}

function scanRoot(root: string, source: PluginSource) {
  if (!existsSync(root)) return;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pluginDirectory = path.resolve(root, entry.name);
    scanPluginDirectory(pluginDirectory, source);
  }
}

function scanDevelopmentLinks() {
  if (!existsSync(developmentLinksRoot)) return;
  for (const entry of readdirSync(developmentLinksRoot, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    const linkPath = path.join(developmentLinksRoot, entry.name);
    try {
      const link = JSON.parse(readFileSync(linkPath, "utf8")) as { path?: unknown };
      if (typeof link.path !== "string" || !existsSync(link.path)) {
        throw new Error("A pasta de desenvolvimento não existe mais.");
      }
      scanPluginDirectory(path.resolve(link.path), "local", path.resolve(link.path));
    } catch (error) {
      discoveryIssues.push({
        directory: linkPath,
        message: error instanceof Error ? error.message : "Não foi possível carregar o plugin.",
      });
    }
  }
}

export function initializePluginRunner() {
  registry.clear();
  administrativeRegistry.clear();
  discoveryIssues = [];
  scanRoot(localPluginsRoot, "local");
  scanDevelopmentLinks();
  scanRoot(installedPluginsRoot, "installed");
  return getPluginRegistrySnapshot();
}

export function getPluginRegistrySnapshot() {
  return {
    plugins: [...registry.values()],
    administrativePlugins: [...administrativeRegistry.values()],
    issues: [...discoveryIssues],
  };
}

export function getRegisteredPlugin(pluginId: string) {
  return registry.get(pluginId);
}

export async function executeRegisteredPlugin(
  plugin: RegisteredPlugin,
  request: PluginExecutionRequest,
  timeoutMs: number | undefined,
  secrets: Record<string, string> = {},
  options: {
    monitorCorrelation?: { profileId?: string; pluginJobId?: string };
    workspaceDirectory?: string;
    profileDirectory?: string;
    existingArtifacts?: StoredFile[];
    artifactDirectory?: string;
    artifactUrlPrefix?: string;
    signal?: AbortSignal;
    onPartial?: (update: PluginPartialUpdate & { storedArtifacts?: StoredFile[] }) => Promise<void>;
    onRegisterItems?: (
      parentItemId: string,
      plannedItems: PluginPlannedWorkItem[],
    ) => Promise<PluginClaimedWorkItem[]>;
    onClaimItems?: (limit: number) => Promise<PluginClaimedWorkItem[]>;
    onPublishItemUpdate?: (
      update: PluginWorkItemUpdate,
      storedArtifacts: StoredFile[],
    ) => Promise<PluginWorkItemUpdateReceipt>;
  } = {},
): Promise<PluginExecutionResponse> {
  if (
    !plugin.executable ||
    plugin.manifest.apiVersion !== "2" ||
    pluginCatalogCompatibility(plugin.manifest).status !== "compatible"
  ) {
    throw new Error("Este plugin não está disponível para execução.");
  }

  const sandboxed = true;
  const workerRoot = path.resolve(
    process.env.CONTENTFLOW_PLUGIN_WORKER_DIR ?? path.join(applicationRoot, "server"),
  );
  const workerPath = path.join(workerRoot, "plugin-worker.mjs");
  const uploadsDirectory = path.resolve(dataRoot, "uploads");
  const artifactDirectory = path.resolve(options.artifactDirectory ?? uploadsDirectory);
  const workspaceDirectory = path.resolve(
    options.workspaceDirectory ??
      path.join(
        dataRoot,
        "plugin-workspaces",
        safeSegment(request.context.project.id),
        safeSegment(plugin.id),
      ),
  );
  const profileDirectory = options.profileDirectory
    ? path.resolve(options.profileDirectory)
    : undefined;
  const outputDirectory = path.resolve(
    workspaceDirectory,
    ".contentflow-output",
    safeSegment(request.executionId),
    safeSegment(request.traceId),
  );
  mkdirSync(uploadsDirectory, { recursive: true });
  mkdirSync(artifactDirectory, { recursive: true });
  mkdirSync(workspaceDirectory, { recursive: true });
  if (profileDirectory) mkdirSync(profileDirectory, { recursive: true });
  mkdirSync(outputDirectory, { recursive: true });
  const realWorkspaceDirectory = realpathSync(workspaceDirectory);
  const realProfileDirectory = profileDirectory ? realpathSync(profileDirectory) : undefined;
  const shouldOpenCoreBrowser = Boolean(
    realProfileDirectory && plugin.manifest.browserRuntime?.lifecycle === "core",
  );
  const coreBrowserSession = shouldOpenCoreBrowser
    ? await browserSessionManager.open({
        profileDirectory: realProfileDirectory!,
        browserBridgeDirectory,
        chromeExecutable: request.settings.chromeExecutable,
        // Routine work stays headed but outside the desktop viewport. Profile setup
        // remains interactive and is the only path allowed to surface the window.
        visible: coreBrowserSessionVisibility(request.invocation) === "interactive",
        reusable: request.invocation.mode !== "configure" || request.invocation.action === "status",
        recoverUnresponsive:
          request.invocation.mode === "configure" && request.invocation.action === "status",
        signal: options.signal,
        monitorCorrelation: {
          ...options.monitorCorrelation,
          executionId: request.executionId,
          blockId: request.blockId,
        },
      })
    : undefined;
  const workerRequest: PluginExecutionRequest = coreBrowserSession
    ? {
        ...request,
        settings: {
          ...request.settings,
          __contentFlowBrowserSession: {
            port: coreBrowserSession.port,
            webSocketDebuggerUrl: coreBrowserSession.webSocketDebuggerUrl,
            visibility: coreBrowserSession.visibility,
          },
        },
      }
    : request;
  const permissions = new Set(plugin.manifest.permissions);
  if (permissions.has("filesystem:write") && !permissions.has("filesystem:read")) {
    assertNoExternalLinks(realWorkspaceDirectory);
    if (realProfileDirectory) assertNoExternalLinks(realProfileDirectory);
  }
  const nodeMajor = Number(
    process.env.CONTENTFLOW_PLUGIN_NODE_MAJOR ?? process.versions.node.split(".")[0],
  );
  const args = ["--permission"];
  for (const readable of [plugin.absoluteDirectory, workerPath]) {
    args.push(`--allow-fs-read=${readable}`);
  }
  if (permissions.has("filesystem:read")) {
    args.push(`--allow-fs-read=${uploadsDirectory}`, `--allow-fs-read=${realWorkspaceDirectory}`);
    if (realProfileDirectory) args.push(`--allow-fs-read=${realProfileDirectory}`);
  }
  if (permissions.has("filesystem:write")) {
    args.push(`--allow-fs-write=${realWorkspaceDirectory}`);
    if (realProfileDirectory) args.push(`--allow-fs-write=${realProfileDirectory}`);
  }
  if (permissions.has("process")) {
    args.push("--allow-child-process");
    for (const executablePath of windowsExecutableDiscoveryReadPaths()) {
      args.push(`--allow-fs-read=${executablePath}`);
    }
  }
  if (permissions.has("worker")) args.push("--allow-worker");
  if (permissions.has("native")) args.push("--allow-addons");
  if (nodeMajor >= 26 && permissions.has("network")) args.push("--allow-net");
  args.push(workerPath);
  const runtimeExecutable = process.env.CONTENTFLOW_PLUGIN_NODE_EXECUTABLE ?? process.execPath;
  const child = spawn(runtimeExecutable, args, {
    cwd: plugin.absoluteDirectory,
    env: {
      NODE_ENV: process.env.NODE_ENV ?? "development",
      PATH: process.env.PATH,
      SYSTEMROOT: process.env.SYSTEMROOT,
      PROGRAMFILES: process.env.PROGRAMFILES,
      "PROGRAMFILES(X86)": process.env["PROGRAMFILES(X86)"],
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      ...(monitorEnabled() ? { CONTENTFLOW_DEV_MONITOR_WORKER: "1" } : {}),
    },
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });

  const monitor = devProbe("plugin", "plugin-runner");
  const monitorId = String(child.pid ?? request.traceId);
  const monitorCorrelation = {
    ...coreBrowserSession?.monitorCorrelation,
    ...options.monitorCorrelation,
    executionId: request.executionId,
    blockId: request.blockId,
    pluginId: plugin.id,
    invocationId: monitorId,
  };
  if (monitor.enabled)
    monitor.emit({
      kind: "invocation.started",
      entity: { type: "invocation", id: monitorId },
      correlation: monitorCorrelation,
      phase: "begin",
    });
  const execution = new Promise<PluginExecutionResponse>((resolve, reject) => {
    let stdout = "";
    let stdoutBuffer = "";
    let stderr = "";
    let partialArtifacts = [...(options.existingArtifacts ?? [])];
    let partialChain = Promise.resolve();
    let partialFailure: unknown;
    let settled = false;
    let monitorWorkerSequence = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const abort = () => {
      child.kill();
      finish(() => reject(new Error("Execução de teste cancelada.")));
    };
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
      callback();
    };
    if (options.signal?.aborted) {
      abort();
      return;
    }
    options.signal?.addEventListener("abort", abort, { once: true });
    if (timeoutMs !== undefined) {
      timer = setTimeout(
        () => {
          child.kill();
          finish(() => reject(new Error("O plugin excedeu o tempo máximo de execução.")));
        },
        Math.max(1_000, Math.min(timeoutMs, maxPluginExecutionMs)),
      );
    }

    const consumeStdoutLine = (line: string) => {
      if (monitor.enabled && line.startsWith("CONTENTFLOW_DEV_EVENT\t")) {
        try {
          const frame = JSON.parse(line.slice("CONTENTFLOW_DEV_EVENT\t".length)) as {
            sequence: number;
            event: EventInput;
          };
          if (frame.sequence !== ++monitorWorkerSequence)
            throw new Error("MONITOR_WORKER_SEQUENCE_GAP");
          const input = frame.event;
          const safe = eventSchema
            .omit({
              source: true,
              schemaVersion: true,
              eventId: true,
              runId: true,
              observedAt: true,
            })
            .parse(input);
          devProbe("browser_bridge", "bridge-sdk").emit({
            ...safe,
            correlation: { ...safe.correlation, ...monitorCorrelation },
          });
        } catch {
          devProbe("browser_bridge", "bridge-sdk").emit({
            kind: "instrumentation.invalid",
            entity: { type: "instrumentation", id: monitorId },
            correlation: monitorCorrelation,
          });
        }
        return;
      }
      if (line.startsWith(servicePrefix)) {
        const payload = line.slice(servicePrefix.length);
        partialChain = partialChain.then(async () => {
          const event = JSON.parse(payload) as {
            requestId: string;
            method: "registerItems" | "claimItems" | "publishItemUpdate";
            parentItemId?: string;
            plannedItems?: PluginPlannedWorkItem[];
            limit?: number;
            update?: PluginWorkItemUpdate;
          };
          try {
            let value: PluginClaimedWorkItem[] | PluginWorkItemUpdateReceipt;
            if (event.method === "registerItems" && options.onRegisterItems) {
              value = await options.onRegisterItems(
                event.parentItemId ?? "",
                event.plannedItems ?? [],
              );
            } else if (event.method === "claimItems" && options.onClaimItems) {
              value = await options.onClaimItems(event.limit ?? 1);
            } else if (
              event.method === "publishItemUpdate" &&
              event.update &&
              options.onPublishItemUpdate
            ) {
              const imported = await importPluginArtifacts(
                {
                  status: "pending",
                  jobId: "item-update",
                  pollAfterMs: 1_000,
                  partialValues: {
                    __item:
                      event.update.value === undefined
                        ? null
                        : (event.update.value as unknown as RuntimeValue),
                  },
                  partialArtifacts: event.update.artifacts,
                },
                outputDirectory,
                artifactDirectory,
                plugin.manifest,
                {
                  existingArtifacts: partialArtifacts,
                  urlPrefix: options.artifactUrlPrefix,
                },
              );
              partialArtifacts = imported.storedArtifacts ?? partialArtifacts;
              const itemStoredArtifacts = storedArtifactsDeclaredByUpdate(
                partialArtifacts,
                event.update.artifacts,
              );
              const importedValue =
                event.update.value === undefined
                  ? undefined
                  : imported.status === "pending"
                    ? imported.partialValues?.__item
                    : undefined;
              value = await options.onPublishItemUpdate(
                {
                  ...event.update,
                  ...(importedValue !== undefined
                    ? { value: importedValue as BlockExecutionItemValue }
                    : {}),
                },
                itemStoredArtifacts,
              );
            } else {
              throw new Error("O runtime não habilitou o serviço solicitado para esta invocação.");
            }
            child.stdin.write(
              `${serviceResultPrefix}${JSON.stringify({
                requestId: event.requestId,
                ok: true,
                value,
              })}\n`,
            );
          } catch (error) {
            child.stdin.write(
              `${serviceResultPrefix}${JSON.stringify({
                requestId: event.requestId,
                ok: false,
                error:
                  error instanceof Error ? error.message : "Falha ao registrar itens derivados.",
              })}\n`,
            );
          }
        });
        return;
      }
      if (!line.startsWith(partialPrefix)) {
        stdout += `${line}\n`;
        return;
      }
      const payload = line.slice(partialPrefix.length);
      partialChain = partialChain
        .then(async () => {
          const event = JSON.parse(payload) as { sequence: number; update: PluginPartialUpdate };
          const update = event.update;
          const imported = await importPluginArtifacts(
            {
              status: "pending",
              jobId: `stream:${event.sequence}`,
              pollAfterMs: 1_000,
              progress: update.progress,
              message: update.message,
              partialValues: update.values,
              partialArtifacts: update.artifacts,
              logs: update.logs,
            },
            outputDirectory,
            artifactDirectory,
            plugin.manifest,
            {
              existingArtifacts: partialArtifacts,
              urlPrefix: options.artifactUrlPrefix,
            },
          );
          partialArtifacts = imported.storedArtifacts ?? partialArtifacts;
          const itemUpdates = update.itemUpdates?.map((item) => ({
            ...item,
            ...(item.value !== undefined
              ? {
                  value: replacePluginArtifactReferences(
                    item.value,
                    imported.storedArtifacts ?? partialArtifacts,
                  ) as BlockExecutionItemValue,
                }
              : {}),
          }));
          await options.onPartial?.({
            ...update,
            itemUpdates,
            values:
              imported.status === "pending"
                ? (imported.partialValues ?? update.values)
                : update.values,
            storedArtifacts: imported.storedArtifacts,
          });
        })
        .catch((error) => {
          partialFailure ??= error;
          child.kill();
        });
    };
    child.stdout.on("data", (chunk: Buffer) => {
      stdoutBuffer += chunk.toString("utf8");
      const lines = stdoutBuffer.split("\n");
      stdoutBuffer = lines.pop() ?? "";
      lines.forEach(consumeStdoutLine);
      if (stdout.length + stdoutBuffer.length > 2_000_000) child.kill();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
      if (stderr.length > 64_000) child.kill();
    });
    child.on("error", (error) => finish(() => reject(error)));
    child.on("close", () => {
      if (stdoutBuffer) consumeStdoutLine(stdoutBuffer);
      void partialChain.then(() =>
        finish(() => {
          if (partialFailure) {
            rmSync(outputDirectory, { recursive: true, force: true });
            reject(partialFailure);
            return;
          }
          try {
            const pluginResponse = JSON.parse(stdout.trim()) as PluginExecutionResponse;
            void importPluginArtifacts(
              pluginResponse,
              outputDirectory,
              artifactDirectory,
              plugin.manifest,
              {
                existingArtifacts: partialArtifacts,
                urlPrefix: options.artifactUrlPrefix,
              },
            )
              .then(resolve, reject)
              .finally(() => rmSync(outputDirectory, { recursive: true, force: true }));
          } catch {
            reject(new Error(stderr.trim() || "O plugin devolveu uma resposta inválida."));
            rmSync(outputDirectory, { recursive: true, force: true });
          }
        }),
      );
    });
    const declaredSecrets = new Set(plugin.manifest.secretKeys ?? []);
    const authorizedSecrets = Object.fromEntries(
      Object.entries(secrets).filter(([key]) => declaredSecrets.has(key)),
    );
    child.stdin.write(
      `${JSON.stringify({
        entrypoint: plugin.entrypoint,
        request: workerRequest,
        secrets: authorizedSecrets,
        optionalServices: [
          ...(options.onRegisterItems ? ["registerItems"] : []),
          ...(options.onClaimItems ? ["claimItems"] : []),
          ...(options.onPublishItemUpdate ? ["publishItemUpdate"] : []),
        ],
        sandbox: {
          permissions: [...permissions],
          uploadsDirectory,
          workspaceDirectory: realWorkspaceDirectory,
          ...(realProfileDirectory ? { profileDirectory: realProfileDirectory } : {}),
          outputDirectory,
          networkEnforced: nodeMajor >= 26,
        },
      })}\n`,
    );
  });
  try {
    const response = await execution;
    if (monitor.enabled)
      monitor.emit({
        kind: "invocation.completed",
        entity: { type: "invocation", id: monitorId },
        correlation: monitorCorrelation,
        phase: "end",
        outcome: response.status === "error" ? "error" : "ok",
        payload: { status: response.status },
      });
    return response;
  } catch (error) {
    if (monitor.enabled)
      monitor.emit({
        kind: "invocation.failed",
        entity: { type: "invocation", id: monitorId },
        correlation: monitorCorrelation,
        phase: "end",
        outcome: "error",
      });
    throw error;
  } finally {
    if (coreBrowserSession && !shouldAutoCloseCoreBrowserSession(request.invocation)) {
      browserSessionManager.releaseForConfiguration(coreBrowserSession);
    }
    if (coreBrowserSession && shouldAutoCloseCoreBrowserSession(request.invocation)) {
      if (options.signal?.aborted) await browserSessionManager.close(coreBrowserSession);
      else await browserSessionManager.release(coreBrowserSession);
    }
  }
}

function safeSegment(value: string) {
  return value.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 160) || "unknown";
}

export async function importPluginArtifacts(
  response: PluginExecutionResponse,
  outputDirectory: string,
  uploadsDirectory: string,
  manifest: PluginManifest,
  dependencies: {
    downloadRemote?: typeof downloadRemoteArtifact;
    existingArtifacts?: StoredFile[];
    urlPrefix?: string;
  } = {},
): Promise<PluginExecutionResponse> {
  const artifacts = response.status === "success" ? response.artifacts : response.partialArtifacts;
  const responseValues = response.status === "success" ? response.values : response.partialValues;
  const imported = new Map(
    (dependencies.existingArtifacts ?? []).map((file) => [file.id, file] as const),
  );
  const createdPaths: string[] = [];
  try {
    if (!artifacts?.length) {
      const values = replaceArtifactUrls(responseValues ?? {}, imported) as Record<
        string,
        RuntimeValue
      >;
      if (containsArtifactUrl(values)) {
        throw new Error(
          "A resposta contém artifact://, mas não declarou o arquivo correspondente.",
        );
      }
      const storedArtifacts = [...imported.values()];
      return response.status === "success"
        ? { ...response, values, storedArtifacts }
        : { ...response, partialValues: values, storedArtifacts };
    }
    const newArtifacts = artifacts.filter((artifact) => !imported.has(artifact.id));
    if (newArtifacts.length > maxArtifactsPerResponse) {
      throw new Error(`A resposta excede o limite de ${maxArtifactsPerResponse} artifacts.`);
    }
    const artifactIds = artifacts.map((artifact) => artifact.id);
    if (new Set(artifactIds).size !== artifactIds.length) {
      throw new Error("A resposta do plugin contém IDs de artifacts duplicados.");
    }
    let importedBytes = 0;
    let remoteBytes = 0;
    const outputRoot = realpathSync(outputDirectory);
    for (const artifact of artifacts) {
      const existing = imported.get(artifact.id);
      if (existing) {
        if (
          existing.name !== artifact.name ||
          existing.mimeType !== artifact.mimeType.toLowerCase() ||
          (artifact.size !== undefined && existing.size !== artifact.size)
        ) {
          throw new Error(`O artifact parcial ${artifact.id} mudou após ser importado.`);
        }
        continue;
      }
      if (artifact.source.kind === "url") {
        assertRemoteArtifactNetworkPermission(manifest.permissions);
        const remainingBytes = Math.min(
          DEFAULT_REMOTE_ARTIFACT_MAX_BYTES,
          maxRemoteArtifactBatchBytes - remoteBytes,
          maxArtifactBatchBytes - importedBytes,
        );
        if (remainingBytes < 1) throw new Error("A resposta excede o limite total de artifacts.");
        const remote = await (dependencies.downloadRemote ?? downloadRemoteArtifact)({
          artifact: { ...artifact, source: artifact.source },
          uploadsDirectory,
          allowedHosts: manifest.networkHosts,
          maxBytes: remainingBytes,
        });
        if (dependencies.urlPrefix) {
          remote.file.url = `${dependencies.urlPrefix}/${path.basename(remote.storedPath)}`;
        }
        imported.set(artifact.id, remote.file);
        createdPaths.push(remote.storedPath);
        importedBytes += remote.file.size;
        remoteBytes += remote.file.size;
        continue;
      }
      const candidate = path.resolve(outputDirectory, artifact.source.path);
      if (!existsSync(candidate)) throw new Error(`Artifact ausente: ${artifact.name}.`);
      const realCandidate = realpathSync(candidate);
      if (!realCandidate.startsWith(`${outputRoot}${path.sep}`)) {
        throw new Error(`Artifact fora da pasta autorizada: ${artifact.name}.`);
      }
      const metadata = statSync(realCandidate);
      if (!metadata.isFile() || metadata.size > maxArtifactBytes) {
        throw new Error(`Artifact inválido ou maior que 4 GB: ${artifact.name}.`);
      }
      if (importedBytes + metadata.size > maxArtifactBatchBytes) {
        throw new Error("A resposta excede o limite total de artifacts.");
      }
      if (artifact.size !== undefined && artifact.size !== metadata.size) {
        throw new Error(`Tamanho declarado incorreto no artifact: ${artifact.name}.`);
      }
      const importedLocal = await importLocalArtifact(
        artifact,
        realCandidate,
        uploadsDirectory,
        metadata.size,
        dependencies.urlPrefix,
      );
      imported.set(artifact.id, importedLocal.file);
      createdPaths.push(importedLocal.storedPath);
      importedBytes += importedLocal.file.size;
    }
    const values = replaceArtifactUrls(responseValues ?? {}, imported) as Record<
      string,
      RuntimeValue
    >;
    if (containsArtifactUrl(values)) {
      throw new Error("A resposta contém uma referência artifact:// sem arquivo correspondente.");
    }
    const storedArtifacts = [...imported.values()];
    return response.status === "success"
      ? { ...response, values, storedArtifacts }
      : { ...response, partialValues: values, storedArtifacts };
  } catch (error) {
    await Promise.all(createdPaths.map((createdPath) => rm(createdPath, { force: true })));
    // Output already exists when import fails. Losing its local delivery is not
    // evidence that the executor's external effect failed and must not enable replay.
    throw Object.assign(error instanceof Error ? error : new Error(String(error)), {
      code: "OUTPUT_VALIDATION_FAILED",
      recovery: { stage: "awaiting_result", externalEffect: "possible" },
    });
  }
}

export function replacePluginArtifactReferences(value: unknown, artifacts: StoredFile[]) {
  const replaced = replaceArtifactUrls(
    value,
    new Map(artifacts.map((file) => [file.id, file] as const)),
  );
  if (containsArtifactUrl(replaced)) {
    throw new Error("O item incremental contém artifact:// sem arquivo correspondente.");
  }
  return replaced;
}

async function importLocalArtifact(
  artifact: PluginArtifact,
  sourcePath: string,
  uploadsDirectory: string,
  size: number,
  urlPrefix?: string,
) {
  validateLocalArtifactMetadata(artifact.id, artifact.name, artifact.mimeType);
  const extension = safeArtifactExtension(artifact.name);
  const storedName = `${randomUUID()}${extension}`;
  const storedPath = path.join(uploadsDirectory, storedName);
  const partialPath = path.join(uploadsDirectory, `.${storedName}.${randomUUID()}.partial`);
  const hash = createHash("sha256");
  let bytes = 0;
  let promoted = false;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > maxArtifactBytes) {
        callback(new Error(`Artifact inválido ou maior que 4 GB: ${artifact.name}.`));
        return;
      }
      hash.update(chunk);
      callback(null, chunk);
    },
  });
  try {
    await pipeline(
      createReadStream(sourcePath),
      meter,
      createWriteStream(partialPath, { flags: "wx" }),
    );
    if (bytes !== size || !statSync(partialPath).isFile()) {
      throw new Error(`Cópia final inválida do artifact: ${artifact.name}.`);
    }
    await rename(partialPath, storedPath);
    promoted = true;
    const finalMetadata = statSync(storedPath);
    if (!finalMetadata.isFile() || finalMetadata.size !== bytes) {
      await rm(storedPath, { force: true });
      promoted = false;
      throw new Error(`Arquivo final inválido do artifact: ${artifact.name}.`);
    }
    return {
      storedPath,
      file: {
        id: artifact.id,
        name: artifact.name,
        mimeType: artifact.mimeType.toLowerCase(),
        size,
        url: `${urlPrefix ?? "/api/files"}/${storedName}`,
        sha256: hash.digest("hex"),
      } satisfies StoredFile,
    };
  } catch (error) {
    await rm(partialPath, { force: true }).catch(() => undefined);
    if (promoted) await rm(storedPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

function replaceArtifactUrls(value: unknown, imported: Map<string, StoredFile>): unknown {
  if (typeof value === "string" && value.startsWith("artifact://")) {
    return imported.get(value.slice("artifact://".length)) ?? value;
  }
  if (Array.isArray(value)) return value.map((item) => replaceArtifactUrls(item, imported));
  if (value && typeof value === "object") {
    const candidate = value as Record<string, unknown>;
    if (typeof candidate.url === "string" && candidate.url.startsWith("artifact://")) {
      const file = imported.get(candidate.url.slice("artifact://".length));
      if (file) return { ...candidate, ...file };
    }
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, replaceArtifactUrls(item, imported)]),
    );
  }
  return value;
}

function validateLocalArtifactMetadata(id: string, name: string, mimeType: string) {
  if (typeof id !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}$/.test(id)) {
    throw new Error("O id do artifact é inválido.");
  }
  if (
    typeof name !== "string" ||
    !name ||
    name.length > 255 ||
    name === "." ||
    name === ".." ||
    path.basename(name) !== name ||
    /[\\/]/.test(name) ||
    hasControlCharacters(name)
  ) {
    throw new Error("O nome do artifact é inválido.");
  }
  if (typeof mimeType !== "string" || !/^[-\w.+]+\/[-\w.+]+$/.test(mimeType)) {
    throw new Error("O MIME do artifact é inválido.");
  }
}

function containsArtifactUrl(value: unknown): boolean {
  if (typeof value === "string") return value.startsWith("artifact://");
  if (Array.isArray(value)) return value.some(containsArtifactUrl);
  return Boolean(
    value && typeof value === "object" && Object.values(value).some(containsArtifactUrl),
  );
}

function hasControlCharacters(value: string) {
  return [...value].some((character) => {
    const code = character.charCodeAt(0);
    return code <= 31 || code === 127;
  });
}

function safeArtifactExtension(name: string) {
  const extension = path.extname(name).toLowerCase();
  return /^\.[a-z0-9]{1,20}$/.test(extension) ? extension : "";
}
