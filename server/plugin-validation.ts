import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { PluginManifest } from "../src/lib/plugin-contract";
import { valueShapeSchema } from "../src/lib/value-shape-schema";
import { isValidPluginLocale } from "../src/lib/plugin-localization";

const semver =
  /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const identifier = /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*$/;
const configurationKey = /^[A-Za-z][A-Za-z0-9_-]*$/;
const pluginId = /^[a-z0-9]+(?:[.-][a-z0-9]+)+$/;
const host =
  /^(?:\*\.)?(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
const entrypoint = /^(?!\/)(?![A-Za-z]:)(?!.*(?:^|\/)\.\.(?:\/|$)).+$/;
const httpsUrl = z.string().url().startsWith("https://");
const unique = <T>(values: T[]) => new Set(values).size === values.length;

const presentationSchema = z
  .object({
    renderer: z.enum([
      "auto",
      "text-short",
      "text-long",
      "list",
      "tags",
      "table",
      "cards",
      "file-list",
      "image-gallery",
      "audio-player",
      "video-player",
      "storyboard-player",
      "decision",
    ]),
  })
  .strict();
const jsonSchema = z.record(z.unknown());
const portBase = {
  key: z.string().min(1).max(100).regex(identifier),
  label: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  required: z.boolean(),
  presentation: presentationSchema.optional(),
};
const inputPortSchema = z
  .object({
    ...portBase,
    shape: valueShapeSchema,
  })
  .strict();
const outputPortSchema = z
  .object({
    ...portBase,
    shape: valueShapeSchema,
  })
  .strict();
const profileSetupSchema = z
  .object({
    configurationKey: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[A-Za-z][A-Za-z0-9_-]*$/),
    fallbackConfigurationKey: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[A-Za-z][A-Za-z0-9_-]*$/)
      .optional(),
    label: z.string().min(1).max(100),
    description: z.string().max(500).optional(),
    prepareTimeoutMs: z.number().int().min(30_000).max(900_000).optional(),
  })
  .strict();
const browserRuntimeSchema = z.object({ lifecycle: z.literal("core") }).strict();
const promptPreviewSchema = z
  .object({
    template: z.string().min(1).max(20_000),
    templateConfigurationKey: z.string().min(1).max(100).regex(configurationKey).optional(),
  })
  .strict();
const configurationOptionsProviderSchema = z
  .object({
    property: z.string().min(1).max(100).regex(configurationKey),
    providerId: z.string().min(1).max(100).regex(identifier),
    dependsOn: z
      .array(z.string().min(1).max(100).regex(configurationKey))
      .max(20)
      .refine(unique, "não pode conter duplicatas")
      .optional(),
    cacheTtlMs: z.number().int().min(0).max(86_400_000).optional(),
  })
  .strict();
const itemActionSchema = z
  .object({
    action: z.enum(["regenerate", "replace", "select", "download"]),
    label: z.string().min(1).max(100).optional(),
  })
  .strict();
const localizedTextSchema = z
  .object({
    label: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
  })
  .strict();
const localizedSchemaPropertySchema = z
  .object({
    title: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
    options: z
      .array(
        z
          .object({
            value: z.union([z.string(), z.number(), z.boolean()]),
            label: z.string().min(1).max(100),
          })
          .strict(),
      )
      .max(100)
      .optional(),
  })
  .strict();
const capabilityLocalizationSchema = z
  .object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
    inputPorts: z.record(localizedTextSchema).optional(),
    outputPorts: z.record(localizedTextSchema).optional(),
    itemActions: z
      .record(
        z.enum(["regenerate", "replace", "select", "download"]),
        z.object({ label: z.string().min(1).max(100).optional() }).strict(),
      )
      .optional(),
    blockConfigSchema: z
      .object({
        properties: z.record(localizedSchemaPropertySchema).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
const manifestLocalizationSchema = z
  .object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
    profileSetup: localizedTextSchema.optional(),
    capabilities: z.record(capabilityLocalizationSchema).optional(),
  })
  .strict();
const capabilitySchema = z
  .object({
    id: z.string().min(1).max(100).regex(identifier),
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
    operator: z.enum(["Humano", "IA", "Código"]),
    instructionUsage: z.enum(["required", "optional", "not_applicable"]).optional(),
    promptPreview: promptPreviewSchema.optional(),
    blockTypes: z
      .array(z.enum(["BUSCAR", "ESCOLHER", "CRIAR", "VALIDAR"]))
      .min(1)
      .refine(unique, "não pode conter duplicatas"),
    processTypes: z
      .array(
        z.enum([
          "theme",
          "title",
          "thumbnail",
          "script",
          "narration",
          "assets",
          "editing",
          "publishing",
        ]),
      )
      .min(1)
      .refine(unique, "não pode conter duplicatas")
      .optional(),
    inputPorts: z.array(inputPortSchema),
    outputPorts: z.array(outputPortSchema).min(1),
    execution: z
      .object({
        mode: z.enum(["immediate", "async"]),
        defaultTimeoutMs: z.number().int().min(100).max(86_400_000).optional(),
        supportsCancellation: z.boolean().optional(),
        maxConcurrency: z.number().int().min(1).max(100).optional(),
        itemOrchestration: z
          .object({
            inputPort: z.string().min(1).max(100).regex(identifier),
            outputPort: z.string().min(1).max(100).regex(identifier),
            mode: z.literal("sequential"),
            combinedOutputPort: z.string().min(1).max(100).regex(identifier).optional(),
            separator: z.string().max(20).optional(),
            strategies: z
              .array(z.enum(["continuous_session", "per_item"]))
              .min(1)
              .max(2)
              .refine(unique, "não pode conter duplicatas")
              .optional(),
            preferredStrategy: z.enum(["continuous_session", "per_item"]).optional(),
            profileParallelism: z
              .object({
                supported: z.boolean(),
                maxProfiles: z.number().int().min(1).max(100).optional(),
              })
              .strict()
              .optional(),
            collectionAssociations: z
              .array(
                z
                  .object({
                    key: z.string().min(1).max(100).regex(identifier),
                    inputPort: z.string().min(1).max(100).regex(identifier),
                    outputPort: z.string().min(1).max(100).regex(identifier),
                    combinedOutputPort: z.string().min(1).max(100).regex(identifier).optional(),
                    separator: z.string().max(20).optional(),
                  })
                  .strict(),
              )
              .max(20)
              .optional(),
          })
          .strict()
          .optional(),
      })
      .strict(),
    sideEffects: z
      .array(
        z.enum([
          "external_read",
          "external_write",
          "public_publish",
          "local_artifact",
          "subprocess",
        ]),
      )
      .refine(unique, "não pode conter duplicatas"),
    cost: z
      .object({ model: z.enum(["free", "metered", "unknown"]), estimateSupported: z.boolean() })
      .strict(),
    dataPolicy: z
      .object({
        sendsDataToThirdParties: z.boolean(),
        providers: z
          .array(z.string().min(1).max(160))
          .min(1)
          .refine(unique, "não pode conter duplicatas")
          .optional(),
        retentionPolicyUrl: httpsUrl.optional(),
        trainingPolicyUrl: httpsUrl.optional(),
      })
      .strict()
      .superRefine((policy, context) => {
        if (policy.sendsDataToThirdParties && !policy.providers?.length) {
          context.addIssue({
            code: "custom",
            path: ["providers"],
            message: "é obrigatório quando dados são enviados a terceiros",
          });
        }
      }),
    blockConfigSchema: jsonSchema,
    configurationOptions: z
      .array(configurationOptionsProviderSchema)
      .max(50)
      .refine(
        (items) => unique(items.map((item) => item.property)),
        "um campo só pode ter um provider",
      )
      .optional(),
    itemActions: z
      .array(itemActionSchema)
      .max(20)
      .refine(
        (items) => unique(items.map((item) => item.action)),
        "não pode conter ações duplicadas",
      )
      .optional(),
    outputSchema: jsonSchema,
  })
  .strict();

export const pluginManifestSchema = z
  .object({
    $schema: z.string().optional(),
    apiVersion: z.literal("2"),
    id: z.string().min(3).max(160).regex(pluginId),
    name: z.string().min(1).max(100),
    version: z.string().regex(semver),
    description: z.string().min(1).max(500),
    author: z.string().min(1).max(160),
    license: z.string().min(1).max(160),
    homepage: httpsUrl.optional(),
    repository: httpsUrl.optional(),
    branding: z
      .object({
        iconPath: z
          .string()
          .min(1)
          .max(260)
          .regex(/^(?!\/)(?![A-Za-z]:)(?!.*(?:^|\/)\.\.(?:\/|$)).+\.(?:png|webp)$/i),
      })
      .strict()
      .optional(),
    localizations: z
      .record(manifestLocalizationSchema)
      .refine(
        (value) => Object.keys(value).every(isValidPluginLocale),
        "contém locale BCP 47 inválido",
      )
      .optional(),
    runtime: z
      .object({
        kind: z.literal("node"),
        version: z.string().min(1).max(80),
        module: z.literal("esm"),
      })
      .strict(),
    minCoreVersion: z.string().regex(semver).optional(),
    entrypoint: z.string().min(1).max(260).regex(entrypoint),
    permissions: z
      .array(
        z.enum(["network", "filesystem:read", "filesystem:write", "process", "worker", "native"]),
      )
      .refine(unique, "não pode conter duplicatas"),
    networkHosts: z
      .array(z.string().max(255).regex(host))
      .min(1)
      .max(100)
      .refine(
        (values) => unique(values.map((value) => value.toLowerCase())),
        "não pode conter duplicatas",
      )
      .optional(),
    secretKeys: z
      .array(
        z
          .string()
          .max(100)
          .regex(/^[A-Z][A-Z0-9_]*$/),
      )
      .refine(unique, "não pode conter duplicatas")
      .optional(),
    optionalSecretKeys: z
      .array(
        z
          .string()
          .max(100)
          .regex(/^[A-Z][A-Z0-9_]*$/),
      )
      .refine(unique, "não pode conter duplicatas")
      .optional(),
    profileSetup: profileSetupSchema.optional(),
    browserRuntime: browserRuntimeSchema.optional(),
    supportsConversationContinuation: z.boolean().optional(),
    settingsSchema: jsonSchema.optional(),
    capabilities: z.array(capabilitySchema).min(1),
  })
  .strict()
  .superRefine((manifest, context) => {
    for (const [index, secretKey] of (manifest.optionalSecretKeys ?? []).entries()) {
      if (!(manifest.secretKeys ?? []).includes(secretKey)) {
        context.addIssue({
          code: "custom",
          path: ["optionalSecretKeys", index],
          message: "precisa também estar declarado em secretKeys",
        });
      }
    }
    for (const [locale, localization] of Object.entries(manifest.localizations ?? {})) {
      if (localization.profileSetup && !manifest.profileSetup) {
        context.addIssue({
          code: "custom",
          path: ["localizations", locale, "profileSetup"],
          message: "referencia profileSetup inexistente",
        });
      }
      for (const [capabilityId, capabilityLocalization] of Object.entries(
        localization.capabilities ?? {},
      )) {
        const capabilityIndex = manifest.capabilities.findIndex(
          (candidate) => candidate.id === capabilityId,
        );
        if (capabilityIndex < 0) {
          context.addIssue({
            code: "custom",
            path: ["localizations", locale, "capabilities", capabilityId],
            message: "referencia capability inexistente",
          });
          continue;
        }
        const capability = manifest.capabilities[capabilityIndex]!;
        for (const portKey of Object.keys(capabilityLocalization.inputPorts ?? {})) {
          if (!capability.inputPorts.some((port) => port.key === portKey)) {
            context.addIssue({
              code: "custom",
              path: ["localizations", locale, "capabilities", capabilityId, "inputPorts", portKey],
              message: "referencia porta de entrada inexistente",
            });
          }
        }
        for (const portKey of Object.keys(capabilityLocalization.outputPorts ?? {})) {
          if (!capability.outputPorts.some((port) => port.key === portKey)) {
            context.addIssue({
              code: "custom",
              path: ["localizations", locale, "capabilities", capabilityId, "outputPorts", portKey],
              message: "referencia porta de saída inexistente",
            });
          }
        }
        for (const action of Object.keys(capabilityLocalization.itemActions ?? {})) {
          if (!capability.itemActions?.some((candidate) => candidate.action === action)) {
            context.addIssue({
              code: "custom",
              path: ["localizations", locale, "capabilities", capabilityId, "itemActions", action],
              message: "referencia ação de item inexistente",
            });
          }
        }
        const schemaProperties = (capability.blockConfigSchema.properties ?? {}) as Record<
          string,
          Record<string, unknown>
        >;
        for (const [propertyKey, propertyLocalization] of Object.entries(
          capabilityLocalization.blockConfigSchema?.properties ?? {},
        )) {
          const propertySchema = schemaProperties[propertyKey];
          if (!propertySchema) {
            context.addIssue({
              code: "custom",
              path: [
                "localizations",
                locale,
                "capabilities",
                capabilityId,
                "blockConfigSchema",
                "properties",
                propertyKey,
              ],
              message: "referencia propriedade de configuração inexistente",
            });
            continue;
          }
          const allowedValues = new Set(
            [
              ...(Array.isArray(propertySchema.enum) ? propertySchema.enum : []),
              ...(Array.isArray(propertySchema.oneOf)
                ? propertySchema.oneOf.flatMap((candidate) =>
                    candidate &&
                    typeof candidate === "object" &&
                    "const" in candidate &&
                    ["string", "number", "boolean"].includes(
                      typeof (candidate as Record<string, unknown>).const,
                    )
                      ? [(candidate as Record<string, unknown>).const]
                      : [],
                  )
                : []),
            ].map((value) => JSON.stringify(value)),
          );
          for (const [optionIndex, option] of (propertyLocalization.options ?? []).entries()) {
            if (!allowedValues.has(JSON.stringify(option.value))) {
              context.addIssue({
                code: "custom",
                path: [
                  "localizations",
                  locale,
                  "capabilities",
                  capabilityId,
                  "blockConfigSchema",
                  "properties",
                  propertyKey,
                  "options",
                  optionIndex,
                  "value",
                ],
                message: "referencia opção inexistente",
              });
            }
          }
        }
      }
    }
    if (manifest.networkHosts && !manifest.permissions.includes("network")) {
      context.addIssue({
        code: "custom",
        path: ["networkHosts"],
        message: "exige a permissão network",
      });
    }
    if (manifest.profileSetup) {
      for (const [index, capability] of manifest.capabilities.entries()) {
        const properties = capability.blockConfigSchema?.properties;
        if (
          !properties ||
          typeof properties !== "object" ||
          !(manifest.profileSetup.configurationKey in properties)
        ) {
          context.addIssue({
            code: "custom",
            path: ["capabilities", index, "blockConfigSchema", "properties"],
            message: `precisa declarar ${manifest.profileSetup.configurationKey} para profileSetup`,
          });
        }
      }
      if (manifest.profileSetup.fallbackConfigurationKey) {
        for (const [index, capability] of manifest.capabilities.entries()) {
          const properties = capability.blockConfigSchema?.properties;
          if (
            !(
              manifest.profileSetup.fallbackConfigurationKey in
              ((properties ?? {}) as Record<string, unknown>)
            )
          ) {
            context.addIssue({
              code: "custom",
              path: ["capabilities", index, "blockConfigSchema", "properties"],
              message: `precisa declarar ${manifest.profileSetup.fallbackConfigurationKey} para fallback de perfis`,
            });
          }
        }
      }
    }
    for (const [index, capability] of manifest.capabilities.entries()) {
      const configurationKeys = new Set(
        Object.keys((capability.blockConfigSchema.properties ?? {}) as Record<string, unknown>),
      );
      for (const [propertyKey, rawSchema] of Object.entries(
        (capability.blockConfigSchema.properties ?? {}) as Record<string, unknown>,
      )) {
        if (!rawSchema || typeof rawSchema !== "object") continue;
        const ui = (rawSchema as Record<string, unknown>).ui;
        if (ui === undefined) continue;
        const uiRecord = ui && typeof ui === "object" ? (ui as Record<string, unknown>) : undefined;
        if (!uiRecord) {
          context.addIssue({
            code: "custom",
            path: ["capabilities", index, "blockConfigSchema", "properties", propertyKey, "ui"],
            message: "ui deve ser um objeto declarativo",
          });
          continue;
        }
        if (
          uiRecord.section !== undefined &&
          uiRecord.section !== "primary" &&
          uiRecord.section !== "advanced"
        ) {
          context.addIssue({
            code: "custom",
            path: [
              "capabilities",
              index,
              "blockConfigSchema",
              "properties",
              propertyKey,
              "ui",
              "section",
            ],
            message: "section deve ser primary ou advanced",
          });
        }
        if (
          uiRecord.width !== undefined &&
          uiRecord.width !== "half" &&
          uiRecord.width !== "full"
        ) {
          context.addIssue({
            code: "custom",
            path: [
              "capabilities",
              index,
              "blockConfigSchema",
              "properties",
              propertyKey,
              "ui",
              "width",
            ],
            message: "width deve ser half ou full",
          });
        }
        if (
          uiRecord.order !== undefined &&
          (typeof uiRecord.order !== "number" || !Number.isFinite(uiRecord.order))
        ) {
          context.addIssue({
            code: "custom",
            path: [
              "capabilities",
              index,
              "blockConfigSchema",
              "properties",
              propertyKey,
              "ui",
              "order",
            ],
            message: "order deve ser um número finito",
          });
        }
      }
      for (const [providerIndex, provider] of (capability.configurationOptions ?? []).entries()) {
        if (!configurationKeys.has(provider.property)) {
          context.addIssue({
            code: "custom",
            path: ["capabilities", index, "configurationOptions", providerIndex, "property"],
            message: `referencia a configuração inexistente ${provider.property}`,
          });
        }
        for (const dependency of provider.dependsOn ?? []) {
          if (!configurationKeys.has(dependency)) {
            context.addIssue({
              code: "custom",
              path: ["capabilities", index, "configurationOptions", providerIndex, "dependsOn"],
              message: `referencia a configuração inexistente ${dependency}`,
            });
          }
        }
      }
      const preview = capability.promptPreview;
      if (preview) {
        const inputKeys = new Set(capability.inputPorts.map((port) => port.key));
        for (const match of preview.template.matchAll(/\{\{INPUT:([A-Za-z][A-Za-z0-9_-]*)\}\}/g)) {
          if (!inputKeys.has(match[1])) {
            context.addIssue({
              code: "custom",
              path: ["capabilities", index, "promptPreview", "template"],
              message: `referencia a porta de entrada inexistente ${match[1]}`,
            });
          }
        }
        const referencedConfigurationKeys = [
          ...(preview.templateConfigurationKey ? [preview.templateConfigurationKey] : []),
          ...[...preview.template.matchAll(/\{\{CONFIG:([A-Za-z][A-Za-z0-9_-]*)\}\}/g)].map(
            (match) => match[1],
          ),
        ];
        for (const key of referencedConfigurationKeys) {
          if (!configurationKeys.has(key)) {
            context.addIssue({
              code: "custom",
              path: ["capabilities", index, "promptPreview"],
              message: `referencia a configuração inexistente ${key}`,
            });
          }
        }
      }
      const orchestration = capability.execution.itemOrchestration;
      if (!orchestration) continue;
      if (
        orchestration.preferredStrategy &&
        !orchestration.strategies?.includes(orchestration.preferredStrategy)
      ) {
        context.addIssue({
          code: "custom",
          path: ["capabilities", index, "execution", "itemOrchestration", "preferredStrategy"],
          message: "precisa estar presente em strategies",
        });
      }
      if (
        orchestration.profileParallelism?.maxProfiles !== undefined &&
        orchestration.profileParallelism.supported !== true
      ) {
        context.addIssue({
          code: "custom",
          path: ["capabilities", index, "execution", "itemOrchestration", "profileParallelism"],
          message: "maxProfiles exige supported=true",
        });
      }
      if (!capability.inputPorts.some((port) => port.key === orchestration.inputPort)) {
        context.addIssue({
          code: "custom",
          path: ["capabilities", index, "execution", "itemOrchestration", "inputPort"],
          message: "precisa referenciar uma porta de entrada existente",
        });
      }
      if (!capability.outputPorts.some((port) => port.key === orchestration.outputPort)) {
        context.addIssue({
          code: "custom",
          path: ["capabilities", index, "execution", "itemOrchestration", "outputPort"],
          message: "precisa referenciar uma porta de saída existente",
        });
      }
      if (
        orchestration.combinedOutputPort &&
        !capability.outputPorts.some((port) => port.key === orchestration.combinedOutputPort)
      ) {
        context.addIssue({
          code: "custom",
          path: ["capabilities", index, "execution", "itemOrchestration", "combinedOutputPort"],
          message: "precisa referenciar uma porta de saída existente",
        });
      }
      const associationKeys = new Set<string>();
      for (const [associationIndex, association] of (
        orchestration.collectionAssociations ?? []
      ).entries()) {
        const basePath = [
          "capabilities",
          index,
          "execution",
          "itemOrchestration",
          "collectionAssociations",
          associationIndex,
        ];
        if (associationKeys.has(association.key)) {
          context.addIssue({
            code: "custom",
            path: [...basePath, "key"],
            message: "precisa ser única dentro da capability",
          });
        }
        associationKeys.add(association.key);
        if (!capability.inputPorts.some((port) => port.key === association.inputPort)) {
          context.addIssue({
            code: "custom",
            path: [...basePath, "inputPort"],
            message: "precisa referenciar uma porta de entrada existente",
          });
        }
        if (!capability.outputPorts.some((port) => port.key === association.outputPort)) {
          context.addIssue({
            code: "custom",
            path: [...basePath, "outputPort"],
            message: "precisa referenciar uma porta de saída existente",
          });
        }
        if (
          association.combinedOutputPort &&
          !capability.outputPorts.some((port) => port.key === association.combinedOutputPort)
        ) {
          context.addIssue({
            code: "custom",
            path: [...basePath, "combinedOutputPort"],
            message: "precisa referenciar uma porta de saída existente",
          });
        }
      }
    }
  });

export type PluginValidationIssue = { path: string; message: string };

export class PluginValidationError extends Error {
  constructor(public readonly issues: PluginValidationIssue[]) {
    super(issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"));
    this.name = "PluginValidationError";
  }
}

export function validatePluginManifest(value: unknown): PluginManifest {
  const result = pluginManifestSchema.safeParse(value);
  if (!result.success) {
    throw new PluginValidationError(
      result.error.issues.map((issue) => ({
        path: issue.path.length ? issue.path.join(".") : "$",
        message: issue.message,
      })),
    );
  }
  return result.data as PluginManifest;
}

export function findPluginManifest(directory: string) {
  const aliasPath = path.join(directory, "plugin.json");
  if (existsSync(aliasPath)) {
    try {
      const alias = JSON.parse(readFileSync(aliasPath, "utf8")) as { canonical_manifest?: unknown };
      if (
        typeof alias.canonical_manifest === "string" &&
        !path.isAbsolute(alias.canonical_manifest) &&
        !alias.canonical_manifest.includes("..")
      ) {
        const referenced = path.join(directory, alias.canonical_manifest);
        if (existsSync(referenced)) return referenced;
      }
    } catch {
      return aliasPath;
    }
  }
  const canonical = path.join(directory, "contentflow.plugin.json");
  if (existsSync(canonical)) return canonical;
  return existsSync(aliasPath) ? aliasPath : undefined;
}

export function assertPluginTreeSafe(directory: string) {
  const pending = [directory];
  let visited = 0;
  while (pending.length) {
    const current = pending.pop()!;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (++visited > 20_000) throw new Error("O pacote excede o limite de 20.000 arquivos.");
      const target = path.join(current, entry.name);
      if (entry.isSymbolicLink() || lstatSync(target).isSymbolicLink())
        throw new Error("Plugins comunitários não podem conter links simbólicos.");
      if (entry.isDirectory()) pending.push(target);
    }
  }
}

export function validatePluginDirectory(directory: string, checkSymlinks = true) {
  const absoluteDirectory = realpathSync(path.resolve(directory));
  const manifestPath = findPluginManifest(absoluteDirectory);
  if (!manifestPath) throw new Error("contentflow.plugin.json não foi encontrado.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (error) {
    throw new Error(
      `Manifesto JSON inválido: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const manifest = validatePluginManifest(parsed);
  const entrypointPath = path.resolve(absoluteDirectory, manifest.entrypoint);
  if (!existsSync(entrypointPath) || !statSync(entrypointPath).isFile())
    throw new Error(`Entrypoint não encontrado: ${manifest.entrypoint}`);
  const realEntrypoint = realpathSync(entrypointPath);
  if (!realEntrypoint.startsWith(`${absoluteDirectory}${path.sep}`))
    throw new Error("O entrypoint precisa permanecer dentro da pasta do plugin.");
  if (checkSymlinks) assertPluginTreeSafe(absoluteDirectory);
  if (manifest.branding?.iconPath) {
    const iconPath = path.resolve(absoluteDirectory, manifest.branding.iconPath);
    if (!iconPath.startsWith(`${absoluteDirectory}${path.sep}`))
      throw new Error("O ícone precisa permanecer dentro da pasta do plugin.");
    if (!existsSync(iconPath) || !statSync(iconPath).isFile())
      throw new Error(`Ícone não encontrado: ${manifest.branding.iconPath}`);
    if (statSync(iconPath).size > 512 * 1024)
      throw new Error("O ícone do plugin excede o limite de 512 KiB.");
    const realIcon = realpathSync(iconPath);
    if (!realIcon.startsWith(`${absoluteDirectory}${path.sep}`))
      throw new Error("O ícone precisa permanecer dentro da pasta do plugin.");
    const signature = readFileSync(realIcon).subarray(0, 12);
    const isPng = signature.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const isWebp =
      signature.subarray(0, 4).toString("ascii") === "RIFF" &&
      signature.subarray(8, 12).toString("ascii") === "WEBP";
    if (!isPng && !isWebp) throw new Error("O ícone precisa ser um PNG ou WebP válido.");
  }
  return { manifest, manifestPath, absoluteDirectory, entrypoint: realEntrypoint };
}
