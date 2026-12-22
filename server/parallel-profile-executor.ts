import { randomUUID } from "node:crypto";
import type {
  PluginCapability,
  PluginClaimedWorkItem,
  PluginExecutionRequest,
  PluginExecutionResponse,
  PluginWorkItemUpdate,
  PluginWorkItemUpdateReceipt,
} from "../src/lib/plugin-contract";
import type { RuntimeValue, StoredFile } from "../src/lib/domain";
import type { BrowserProfileLeaseStore } from "./browser-profile-leases";
import type { PersistentPluginJob, PluginJobStore } from "./plugin-job-store";
import {
  consolidatedOrchestratedOutputs,
  continuousInvocationRequestForJob,
} from "./plugin-item-orchestration";
import {
  claimNextProfileLaneItem,
  commitProfileLaneItemUpdate,
  completeProfileLaneInvocation,
  failProfileLane,
} from "./profile-lane-distribution";
import type { ProfileLaneSnapshot } from "./profile-lane-pool";
import type { RegisteredPlugin } from "./plugin-runner";

type PluginExecutionOptions = {
  workspaceDirectory?: string;
  profileDirectory?: string;
  existingArtifacts?: StoredFile[];
  signal?: AbortSignal;
  onClaimItems?: (limit: number) => Promise<PluginClaimedWorkItem[]>;
  onPublishItemUpdate?: (
    update: PluginWorkItemUpdate,
    storedArtifacts: StoredFile[],
  ) => Promise<PluginWorkItemUpdateReceipt>;
};

export type ParallelProfileExecutorDependencies = {
  pluginJobs: PluginJobStore;
  browserProfileLeases: BrowserProfileLeaseStore;
  resolveProfile: (
    pluginId: string,
    profileId: string,
  ) => { profile: { alias: string }; profileDirectory: string };
  executePlugin: (
    plugin: RegisteredPlugin,
    request: PluginExecutionRequest,
    timeoutMs: number | undefined,
    secrets: Record<string, string>,
    options?: PluginExecutionOptions,
  ) => Promise<PluginExecutionResponse>;
  leaseTtlMs: number;
  leaseHeartbeatMs: number;
  createInvocationId?: () => string;
  onItemCommitted?: (input: {
    jobId: string;
    update: PluginWorkItemUpdate;
    storedArtifacts: StoredFile[];
  }) => Promise<void> | void;
};

function safeLaneReasonCode(value: unknown, fallback = "JOB_FAILED") {
  const normalized = typeof value === "string" ? value.trim().toUpperCase() : "";
  return /^[A-Z0-9_]{1,96}$/.test(normalized) ? normalized : fallback;
}

async function preflightParallelProfiles(input: {
  plugin: RegisteredPlugin;
  job: PersistentPluginJob;
  timeoutMs: number;
  secrets: Record<string, string>;
  workspaceDirectory?: string;
  signal?: AbortSignal;
  dependencies: ParallelProfileExecutorDependencies;
}): Promise<PluginExecutionResponse | undefined> {
  const configurationKey = input.plugin.manifest.profileSetup?.configurationKey;
  const lanes = input.job.profileLanePool?.lanes ?? [];
  if (!configurationKey || !lanes.length) return undefined;
  const baseRequest = continuousInvocationRequestForJob(input.job, { mode: "start" });
  // Two cooperative warm-up workers keep the API responsive without turning
  // the preparation into a five-Chrome startup stampede. As soon as either
  // worker finishes a profile it advances to the next one; the retained
  // sessions are then all available to the parallel provider round below.
  const results = new Array<{
    lane: ProfileLaneSnapshot;
    response: PluginExecutionResponse;
  }>(lanes.length);
  let nextLaneIndex = 0;
  const preflightLane = async (lane: ProfileLaneSnapshot, laneIndex: number) => {
    try {
      const resolved = input.dependencies.resolveProfile(input.plugin.id, lane.profileId);
      if (resolved.profile.alias !== lane.alias) {
        results[laneIndex] = {
          lane,
          response: {
            status: "error",
            code: "PROFILE_CHANGED",
            message: "O alias do perfil mudou durante a execução.",
            retryable: false,
          },
        };
        return;
      }
      const request: PluginExecutionRequest = {
        ...baseRequest,
        invocation: { mode: "configure", action: "status" },
        configuration: { ...baseRequest.configuration, [configurationKey]: lane.alias },
        inputs: {},
        inputContract: [],
        outputContract: [],
        batch: undefined,
      };
      const response = await input.dependencies.executePlugin(
        input.plugin,
        request,
        Math.min(input.timeoutMs, 90_000),
        input.secrets,
        {
          workspaceDirectory: input.workspaceDirectory,
          profileDirectory: resolved.profileDirectory,
          signal: input.signal,
        },
      );
      results[laneIndex] = { lane, response };
    } catch (error) {
      results[laneIndex] = {
        lane,
        response: {
          status: "error",
          code: safeLaneReasonCode((error as { code?: string })?.code, "PROFILE_PREFLIGHT_FAILED"),
          message: error instanceof Error ? error.message : "O perfil não passou no preflight.",
          retryable: false,
        },
      };
    }
  };
  const workerCount = Math.min(2, lanes.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const laneIndex = nextLaneIndex;
        nextLaneIndex += 1;
        const lane = lanes[laneIndex];
        if (!lane) return;
        await preflightLane(lane, laneIndex);
      }
    }),
  );
  const failed = results.find(
    ({ response }) => response.status !== "success" || response.values.ready !== true,
  );
  if (!failed) return undefined;
  const response = failed.response;
  return {
    status: "error",
    code: response.status === "error" ? response.code : "PROFILE_NOT_READY",
    message:
      response.status === "error"
        ? `${failed.lane.alias}: ${response.message}`
        : `O perfil ${failed.lane.alias} não passou no preflight do plugin.`,
    retryable: false,
    recovery: { externalEffect: "none", stage: "before_effect" },
  };
}

export async function executeParallelProfileLanes(input: {
  plugin: RegisteredPlugin;
  capability: PluginCapability;
  job: PersistentPluginJob;
  timeoutMs: number;
  secrets: Record<string, string>;
  workspaceDirectory?: string;
  signal?: AbortSignal;
  dependencies: ParallelProfileExecutorDependencies;
}): Promise<{ job: PersistentPluginJob; response: PluginExecutionResponse }> {
  const { dependencies } = input;
  const configurationKey = input.plugin.manifest.profileSetup?.configurationKey;
  if (!configurationKey || !input.job.profileLanePool || !input.job.itemOrchestration) {
    throw new Error("O pool multiperfil não possui contrato de perfil e itens completo.");
  }
  const preflightFailure = await preflightParallelProfiles(input);
  if (preflightFailure) return { job: input.job, response: preflightFailure };
  const maximumRounds =
    (input.job.itemOrchestration.workItems?.length ?? input.job.itemOrchestration.items.length) +
    input.job.profileLanePool.lanes.length +
    2;

  for (let round = 0; round < maximumRounds; round += 1) {
    const beforeRound = dependencies.pluginJobs.get(input.job.id);
    if (!beforeRound) throw new Error("O job multiperfil não existe mais.");
    const reconciliation = beforeRound.profileLanePool?.lanes.some(
      (lane) => (lane.reconciliationItemIds?.length ?? 0) > 0,
    );
    if (reconciliation) {
      return {
        job: beforeRound,
        response: {
          status: "error",
          code: "RECONCILIATION_REQUIRED",
          message:
            "Uma conta perdeu conexão depois de enviar um item. É preciso confirmar esse resultado antes de repetir.",
          retryable: false,
          recovery: { externalEffect: "possible", stage: "effect_submitted" },
        },
      };
    }
    const consolidationBefore = consolidatedOrchestratedOutputs(beforeRound);
    if (consolidationBefore.complete) {
      const orchestration = beforeRound.itemOrchestration!;
      const values: Record<string, RuntimeValue> = {
        [orchestration.outputPort]: consolidationBefore.outputs as RuntimeValue,
      };
      if (orchestration.combinedOutputPort) {
        values[orchestration.combinedOutputPort] = consolidationBefore.outputs
          .filter((value): value is string => typeof value === "string")
          .join(orchestration.separator ?? "\n\n");
      }
      return { job: beforeRound, response: { status: "success", values } };
    }

    const planned = (beforeRound.profileLanePool?.lanes ?? []).filter(
      (lane) => lane.state === "planned" && lane.itemIds.length > 0,
    );
    if (!planned.length) {
      return {
        job: beforeRound,
        response: {
          status: "error",
          code: "JOB_FAILED",
          message: "Nenhum perfil preparado permaneceu disponível para os itens pendentes.",
          retryable: false,
          recovery: { externalEffect: "none", stage: "before_effect" },
        },
      };
    }

    let acquiredAny = false;
    await Promise.all(
      planned.map(async (lane: ProfileLaneSnapshot, laneIndex) => {
        // Cooperative dispatch avoids a CPU/Bridge burst while keeping the
        // provider-side generations concurrent. All five lanes are normally
        // submitted within one second and then remain independently in flight.
        if (laneIndex > 0) {
          await new Promise((resolve) => setTimeout(resolve, laneIndex * 250));
        }
        const ownerId = `${lane.laneId}:round:${round + 1}`;
        const acquired = dependencies.browserProfileLeases.acquire({
          profileId: lane.profileId,
          ownerType: "invocation",
          ownerId,
          pluginId: input.plugin.id,
          ttlMs: dependencies.leaseTtlMs,
        });
        if (!acquired.acquired) return;
        acquiredAny = true;
        const heartbeat = setInterval(() => {
          dependencies.browserProfileLeases.heartbeat(
            lane.profileId,
            acquired.lease.leaseToken,
            new Date(),
            dependencies.leaseTtlMs,
          );
        }, dependencies.leaseHeartbeatMs);
        heartbeat.unref();
        const invocationId = dependencies.createInvocationId?.() ?? randomUUID();
        try {
          const latest = dependencies.pluginJobs.get(input.job.id);
          if (!latest) throw new Error("O job multiperfil não existe mais.");
          const resolved = dependencies.resolveProfile(input.plugin.id, lane.profileId);
          if (resolved.profile.alias !== lane.alias) {
            throw Object.assign(new Error("O alias do perfil mudou durante a execução."), {
              code: "PROFILE_CHANGED",
            });
          }
          const request = continuousInvocationRequestForJob(latest, { mode: "start" });
          request.configuration = { ...request.configuration, [configurationKey]: lane.alias };
          const response = await dependencies.executePlugin(
            input.plugin,
            request,
            input.timeoutMs,
            input.secrets,
            {
              workspaceDirectory: input.workspaceDirectory,
              profileDirectory: resolved.profileDirectory,
              existingArtifacts: latest.partialArtifacts,
              signal: input.signal,
              onClaimItems: async (limit) =>
                claimNextProfileLaneItem({
                  store: dependencies.pluginJobs,
                  jobId: latest.id,
                  laneId: lane.laneId,
                  invocationId,
                  limit,
                  expiresAt: latest.deadlineAt,
                })?.value ?? [],
              onPublishItemUpdate: async (update, storedArtifacts) => {
                const committed = commitProfileLaneItemUpdate({
                  store: dependencies.pluginJobs,
                  jobId: latest.id,
                  laneId: lane.laneId,
                  invocationId,
                  update,
                  storedArtifacts,
                });
                if (!committed) throw new Error("A unidade não pôde ser persistida pelo núcleo.");
                await dependencies.onItemCommitted?.({
                  jobId: latest.id,
                  update,
                  storedArtifacts,
                });
                return committed.value;
              },
            },
          );
          if (response.status !== "success") {
            failProfileLane({
              store: dependencies.pluginJobs,
              jobId: latest.id,
              laneId: lane.laneId,
              invocationId,
              reasonCode: safeLaneReasonCode(
                response.status === "error" ? response.code : "ASYNC_LANE_UNSUPPORTED",
              ),
            });
            return;
          }
          const completed = completeProfileLaneInvocation({
            store: dependencies.pluginJobs,
            jobId: latest.id,
            laneId: lane.laneId,
            invocationId,
          });
          if (completed?.value.activeClaim) {
            failProfileLane({
              store: dependencies.pluginJobs,
              jobId: latest.id,
              laneId: lane.laneId,
              invocationId,
              reasonCode: "INCOMPLETE_LANE",
            });
          }
        } catch (error) {
          failProfileLane({
            store: dependencies.pluginJobs,
            jobId: input.job.id,
            laneId: lane.laneId,
            invocationId,
            reasonCode: safeLaneReasonCode((error as { code?: string })?.code),
          });
        } finally {
          clearInterval(heartbeat);
          dependencies.browserProfileLeases.release(lane.profileId, acquired.lease.leaseToken);
        }
      }),
    );

    if (!acquiredAny) {
      const latest = dependencies.pluginJobs.get(input.job.id) ?? beforeRound;
      return {
        job: latest,
        response: {
          status: "error",
          code: "PROFILE_BUSY",
          message: "Os perfis selecionados estão sendo usados por outra execução.",
          retryable: true,
          recovery: { externalEffect: "none", stage: "before_effect" },
        },
      };
    }
  }

  const latest = dependencies.pluginJobs.get(input.job.id) ?? input.job;
  return {
    job: latest,
    response: {
      status: "error",
      code: "JOB_FAILED",
      message: "A distribuição multiperfil não conseguiu concluir todos os itens.",
      retryable: false,
      recovery: { externalEffect: "none" },
    },
  };
}
