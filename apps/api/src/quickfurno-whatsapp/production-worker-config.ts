import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { createHash, createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';
import { isAbsolute } from 'node:path';

import {
  assertProductionDatabaseRoleBudget,
  assertWorkerTurnConcurrencyBudget,
  createDatabaseConfig,
  rolePoolLimit,
  type DatabaseConfig,
  type DatabaseConfigInput,
} from '@qf-jarvis/event-backbone';
import type { AgentHybridKnowledgeSearchPolicy } from '@qf-jarvis/jarvis-runtime';
import { createTypeSafeApiKey, type TypeSafeApiKey } from '@qf-jarvis/jev-decision-adapter';
import { z } from 'zod';
import { JARVIS_V1_OPENAI_DATA_CONTROLS_REF } from '@qf-jarvis/jarvis-v1-production-profile';
import {
  anishaToolLoopFlagsSchema,
  anishaToolLoopPolicyDigest,
  type AnishaToolLoopFlags,
} from '../anisha-release/conversation-v2-runtime.js';
import { bindOpenAIV1SealForProduction } from './openai-production-seal-binding.js';
import {
  verifyAnishaV2ServingSeal,
  type AnishaV2ServingSeal,
} from '../anisha-release/conversation-v2-seal.js';
import {
  assertCallerKeySeparation,
  publicIdentity,
  type CoreToolsCallerConfig,
  type CoreToolsFlags,
  type CoreToolsMode,
} from '../core-tools-v1-client/caller.js';

const MAX_CONFIG_BYTES = 256 * 1024;
const MAX_SEAL_BYTES = 512 * 1024;
const MAX_CA_BYTES = 256 * 1024;
const MAX_PRIVATE_KEY_BYTES = 32 * 1024;
const MAX_EMBEDDING_CREDENTIAL_BYTES = 16 * 1024;
const MAX_JEV_CREDENTIAL_BYTES = 16 * 1024;
const SHA40 = /^[0-9a-f]{40}$/u;
const REF = /^[A-Za-z0-9._:-]{1,128}$/u;
const KEY_ID = /^[A-Za-z0-9._:-]{1,64}$/u;
const MODEL_REF = /^[A-Za-z0-9._:/-]{1,256}$/u;
const IPV4_HOST = /^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/u;

function isLiteralIpHost(hostname: string): boolean {
  return IPV4_HOST.test(hostname) || hostname.includes(':');
}

const absolutePath = z.string().min(1).max(4096).refine(isAbsolute);
const searchPolicySchema = z
  .object({
    topicFilters: z.array(z.string().regex(REF)).max(32),
    candidatePool: z.number().int().min(1).max(256),
    maxResults: z.number().int().min(1).max(8),
    maxContentChars: z.number().int().min(256).max(4096),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.maxResults > value.candidatePool ||
      new Set(value.topicFilters).size !== value.topicFilters.length
    ) {
      ctx.addIssue({ code: 'custom', message: 'invalid hybrid search bounds' });
    }
  });

const embeddingSchema = z.discriminatedUnion('executionClass', [
  z
    .object({
      executionClass: z.literal('HOSTED'),
      endpoint: z.url().max(2048),
      modelRef: z.string().regex(MODEL_REF),
      credentialFile: absolutePath,
      timeoutMs: z.number().int().min(100).max(120_000).default(20_000),
      maxBatchItems: z.number().int().min(1).max(512).default(64),
      maxInputChars: z.number().int().min(1).max(2_000_000).default(64_000),
    })
    .strict(),
  z
    .object({
      executionClass: z.literal('LOCAL'),
      endpoint: z.url().max(2048),
      modelRef: z.string().regex(MODEL_REF),
      timeoutMs: z.number().int().min(100).max(120_000).default(20_000),
      maxBatchItems: z.number().int().min(1).max(512).default(64),
      maxInputChars: z.number().int().min(1).max(2_000_000).default(64_000),
    })
    .strict(),
]);

const databaseSchema = z
  .object({
    connectionString: z.string().min(1).max(8192),
    maxConnections: z.number().int().min(1).max(50).optional(),
    connectionTimeoutMillis: z.number().int().min(1000).max(60_000).optional(),
    idleTimeoutMillis: z.number().int().min(1000).max(300_000).optional(),
    statementTimeoutMillis: z.number().int().min(1000).max(300_000).optional(),
    tls: z.object({ mode: z.literal('verify-full'), caFile: absolutePath }).strict(),
  })
  .strict();

const turnStoreSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('FILE'), directory: absolutePath }).strict(),
  z.object({ mode: z.literal('POSTGRES') }).strict(),
]);

const agentLaneSchema = z.enum(['RIYA', 'ANISHA', 'AAROHI']);
const agentLanesSchema = z
  .array(agentLaneSchema)
  .min(1)
  .max(3)
  .default(['RIYA', 'ANISHA', 'AAROHI'])
  .superRefine((value, ctx) => {
    if (new Set(value).size !== value.length) {
      ctx.addIssue({ code: 'custom', message: 'agent lanes must be unique' });
    }
  });

const concurrencySchema = z
  .object({
    globalMaxConcurrentTurns: z.number().int().min(1).max(200),
    maxConcurrentByAgent: z
      .object({
        RIYA: z.number().int().min(1).max(200),
        ANISHA: z.number().int().min(1).max(200),
        AAROHI: z.number().int().min(1).max(200),
      })
      .strict(),
    modelGateway: z
      .object({
        maxConcurrent: z.number().int().min(1).max(200),
        maxQueue: z.number().int().min(0).max(400),
      })
      .strict(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const laneCapacity =
      value.maxConcurrentByAgent.RIYA +
      value.maxConcurrentByAgent.ANISHA +
      value.maxConcurrentByAgent.AAROHI;
    if (value.globalMaxConcurrentTurns > laneCapacity) {
      ctx.addIssue({ code: 'custom', message: 'global concurrency exceeds agent-lane capacity' });
    }
    if (
      value.modelGateway.maxConcurrent + value.modelGateway.maxQueue <
      value.globalMaxConcurrentTurns
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'model gateway cannot absorb admitted chat capacity',
      });
    }
  });

const decisionIntelligenceSchema = z.union([
  z.object({ mode: z.literal('DISABLED') }).strict(),
  z
    .object({
      mode: z.literal('SHADOW'),
      model: z.string().regex(MODEL_REF),
      credentialFile: absolutePath,
      timeoutMs: z.number().int().min(50).max(5_000).default(1_200),
      minConfidence: z.number().min(0).max(1).default(0.7),
      maxConcurrent: z.number().int().min(1).max(32).default(8),
    })
    .strict(),
]);

const semanticCacheSchema = z.union([
  z.object({ mode: z.literal('DISABLED') }).strict(),
  z
    .object({
      mode: z.literal('PUBLIC_KNOWLEDGE_ONLY'),
      maxEntries: z.number().int().min(1).max(10_000).default(2_000),
      threshold: z.number().min(0.9).max(1).default(0.97),
      publicTopics: z.array(z.string().regex(REF)).min(1).max(256),
    })
    .strict()
    .superRefine((value, ctx) => {
      if (new Set(value.publicTopics).size !== value.publicTopics.length) {
        ctx.addIssue({ code: 'custom', message: 'semantic cache topics must be unique' });
      }
    }),
]);

const aosShadowSchema = z.union([
  z.object({ mode: z.literal('DISABLED') }).strict(),
  z
    .object({
      mode: z.literal('SHADOW'),
      cadenceMs: z.number().int().min(60_000).max(3_600_000).default(900_000),
      ownerAttentionObservationFile: absolutePath,
      marketCapacityObservationFile: absolutePath,
    })
    .strict(),
]);

const knowledgeSchema = z.union([
  z.object({ mode: z.literal('DISABLED') }).strict(),
  z
    .object({
      mode: z.literal('HYBRID').default('HYBRID'),
      revision: z
        .string()
        .regex(REF)
        .refine((value) => value.toLowerCase() !== 'latest'),
      embedding: embeddingSchema,
      semanticCache: semanticCacheSchema.default({ mode: 'DISABLED' }),
      agents: z
        .object({
          RIYA: searchPolicySchema,
          ANISHA: searchPolicySchema,
          AAROHI: searchPolicySchema,
        })
        .strict(),
    })
    .strict(),
]);

const coreSelectionFlags = z
  .strictObject({
    READ_CLIENT_ENQUIRY_STATUS: z.boolean().default(false),
    READ_CLIENT_CALL_WINDOW: z.boolean().default(false),
    OPEN_SUPPORT_TICKET: z.boolean().default(false),
  })
  .default({
    READ_CLIENT_ENQUIRY_STATUS: false,
    READ_CLIENT_CALL_WINDOW: false,
    OPEN_SUPPORT_TICKET: false,
  });
const coreSelectionConfig = z.strictObject({
  JARVIS_CORE_TOOLS_MODE: z.enum(['OFF', 'local', 'staging', 'production']).default('OFF'),
  flags: coreSelectionFlags,
  requestKey: z
    .strictObject({
      keyId: z.string().regex(KEY_ID),
      privateKeyFile: z.literal('/run/secrets/core-tools-v1-request.key'),
    })
    .optional(),
  responseKeysFile: z.literal('/run/secrets/core-tools-v1-response-keys.json').optional(),
  gatewayRolesFile: z.literal('/run/secrets/core-tools-v1-gateway-roles.json').optional(),
});
const coreResponseKeyFileSchema = z.strictObject({
  schemaVersion: z.literal(1),
  keys: z
    .array(
      z.strictObject({
        keyId: z.string().regex(KEY_ID),
        publicKeyPem: z.string().min(1).max(MAX_PRIVATE_KEY_BYTES),
      }),
    )
    .min(1)
    .max(4),
});
const roleIdentitySchema = z.strictObject({
  keyId: z.string().regex(KEY_ID),
  spkiSha256: z.string().regex(/^[0-9a-f]{64}$/u),
});
const gatewayRolesSchema = z.strictObject({
  schemaVersion: z.literal(1),
  environment: z.enum(['local', 'staging', 'production']),
  signer: roleIdentitySchema,
  inbound: z.array(roleIdentitySchema).min(1).max(4),
});

const schema = z
  .object({
    schemaVersion: z.literal(1),
    environment: z.enum(['local', 'staging', 'production']),
    serviceId: z.literal('qf-jarvis.whatsapp-worker'),
    revision: z.string().regex(SHA40),
    deploymentMode: z.enum(['SINGLE_OWNER', 'MULTI_REPLICA']),
    agentLanes: agentLanesSchema,
    // AN-A3: staged Core vendor facts are never production-enabled by default.
    anishaCoreContextMode: z.enum(['DISABLED', 'STAGING_ONLY']).default('DISABLED'),
    anishaV2: z
      .discriminatedUnion('enabled', [
        z.strictObject({ enabled: z.literal(false) }),
        z.strictObject({
          enabled: z.literal(true),
          testNumberAllowlistEnabled: z.literal(true),
          adEntryWelcomeEnabled: z.boolean().optional(),
          testNumberSha256: z
            .array(z.string().regex(/^[0-9a-f]{64}$/u))
            .min(1)
            .max(20)
            .refine((v) => new Set(v).size === v.length),
          toolLoop: anishaToolLoopFlagsSchema.optional(),
          sealFile: absolutePath,
          sealSha256: z.string().regex(/^[0-9a-f]{64}$/u),
        }),
      ])
      .optional(),
    coreToolsV1: coreSelectionConfig.optional(),
    vendorSupport: z
      .strictObject({
        mode: z.enum(['TICKET_ONLY', 'SEALED_FAQ', 'AI_ASSISTED']).default('TICKET_ONLY'),
        launchGuidance: z.literal('OWNER_20261209').optional(),
        photoReminderEnabled: z.boolean().optional(),
        requestKey: z.strictObject({
          keyId: z.string().regex(KEY_ID),
          privateKeyFile: absolutePath,
        }),
        // Public-only binding to the gateway response signer; the host verifies it
        // against the actual gateway configuration before installing the worker.
        gatewaySigningIdentity: z.strictObject({
          keyId: z.string().regex(KEY_ID),
          spkiSha256: z.string().regex(/^[0-9a-f]{64}$/u),
        }),
        knowledge: z
          .strictObject({
            revision: z.string().regex(/^knowledge\.quickfurno\.anisha\.owner\.v1\.[0-9]{8}$/u),
            corpusSha256: z.string().regex(/^[0-9a-f]{64}$/u),
            storedSha256: z.string().regex(/^[0-9a-f]{64}$/u),
            sealSha256: z.string().regex(/^[0-9a-f]{64}$/u),
          })
          .optional(),
        coreResponseKeys: z
          .array(z.strictObject({ keyId: z.string().regex(KEY_ID), publicKeyFile: absolutePath }))
          .min(1)
          .max(4),
      })
      .optional(),
    riyaLocation: z
      .strictObject({
        version: z.literal(1),
        coreResponseKeys: z
          .array(z.strictObject({ keyId: z.string().regex(KEY_ID), publicKeyFile: absolutePath }))
          .min(1)
          .max(4),
      })
      .optional(),
    // Delete processing can run even when preference reads are OFF.
    anishaMemoryPurgeMode: z.enum(['DISABLED', 'STAGING_ONLY']).default('DISABLED'),
    anishaMemory: z
      .union([
        z.object({ mode: z.literal('DISABLED') }).strict(),
        z
          .object({
            mode: z.literal('STAGING_ONLY'),
            ownerApprovalRef: z.string().regex(REF),
          })
          .strict(),
      ])
      .default({ mode: 'DISABLED' }),

    sealFile: absolutePath.optional(),
    groqCredentialReference: z.string().regex(REF).optional(),
    groqCredentialFile: absolutePath.optional(),
    openai: z
      .object({
        sealFile: absolutePath,
        credentialReference: z.string().regex(REF),
        credentialFile: absolutePath,
      })
      .strict()
      .optional(),
    database: databaseSchema.optional(),
    quickfurno: z
      .object({
        baseUrl: z.url().max(2048),
        keyId: z.string().regex(KEY_ID),
        privateKeyFile: absolutePath,
        timeoutMs: z.number().int().min(100).max(30_000).default(5000),
      })
      .strict(),
    agniCaseEscalation: z
      .object({
        baseUrl: z.url().max(2048),
        keyId: z.string().regex(KEY_ID),
        privateKeyFile: absolutePath,
        timeoutMs: z.number().int().min(100).max(30_000).default(5000),
      })
      .strict()
      .optional(),
    knowledge: knowledgeSchema,
    decisionIntelligence: decisionIntelligenceSchema.default({ mode: 'DISABLED' }),
    aosShadow: aosShadowSchema.default({ mode: 'DISABLED' }),
    concurrency: concurrencySchema,
    // spoolDirectory is the legacy SINGLE_OWNER file-spool field. New deployments
    // use turnStore; keeping this optional preserves existing config compatibility.
    spoolDirectory: absolutePath.optional(),
    turnStore: turnStoreSchema.optional(),
    killSwitchFile: absolutePath,
    operationalSnapshotFile: absolutePath,
    agentFlowTraceSnapshotFile: absolutePath.optional(),
    runtimeId: z.string().regex(REF),
    policyRevision: z.string().regex(REF),
    idlePollMs: z.number().int().min(50).max(60_000).default(500),
    staleProcessingMs: z.number().int().min(1000).max(86_400_000).default(300_000),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.anishaV2?.enabled === true &&
      (value.openai === undefined ||
        value.vendorSupport === undefined ||
        value.turnStore?.mode !== 'POSTGRES' ||
        value.database === undefined ||
        !value.agentLanes.includes('ANISHA') ||
        value.agentLanes.includes('AAROHI') ||
        value.decisionIntelligence.mode !== 'DISABLED')
    )
      ctx.addIssue({
        code: 'custom',
        path: ['anishaV2'],
        message: 'V2 requires sealed model tiers, isolated canary and vendor support',
      });
    if (
      value.riyaLocation !== undefined &&
      (!value.agentLanes.includes('RIYA') ||
        value.knowledge.mode !== 'HYBRID' ||
        new Set(value.riyaLocation.coreResponseKeys.map((k) => k.keyId)).size !==
          value.riyaLocation.coreResponseKeys.length ||
        value.riyaLocation.coreResponseKeys.some((k) => k.keyId === value.quickfurno.keyId))
    )
      ctx.addIssue({
        code: 'custom',
        path: ['riyaLocation'],
        message: 'Location requires RIYA HYBRID and distinct Core response key IDs',
      });
    if (
      value.vendorSupport !== undefined &&
      ((value.vendorSupport.mode === 'SEALED_FAQ' && value.vendorSupport.knowledge === undefined) ||
        (value.vendorSupport.mode === 'TICKET_ONLY' &&
          value.vendorSupport.knowledge !== undefined) ||
        value.turnStore?.mode !== 'POSTGRES' ||
        !value.agentLanes.includes('ANISHA') ||
        value.vendorSupport.requestKey.keyId === value.quickfurno.keyId ||
        value.vendorSupport.requestKey.keyId === value.vendorSupport.gatewaySigningIdentity.keyId ||
        value.vendorSupport.coreResponseKeys.some(
          (k) => k.keyId === value.vendorSupport?.requestKey.keyId,
        ) ||
        value.agentLanes.includes('AAROHI') ||
        new Set(value.vendorSupport.coreResponseKeys.map((k) => k.keyId)).size !==
          value.vendorSupport.coreResponseKeys.length)
    )
      ctx.addIssue({
        code: 'custom',
        path: ['vendorSupport'],
        message:
          'Vendor support requires PostgreSQL, ANISHA lane, Aarohi OFF and distinct response keys',
      });
    if (
      value.anishaMemoryPurgeMode === 'STAGING_ONLY' &&
      (value.environment !== 'staging' ||
        value.turnStore?.mode !== 'POSTGRES' ||
        value.database === undefined)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['anishaMemoryPurgeMode'],
        message: 'Memory erasure worker requires staging and PostgreSQL',
      });
    }
    if (value.anishaMemory.mode === 'STAGING_ONLY') {
      // Never retain newly written memory while the physical erasure and TTL
      // worker has been disabled. Purge may operate alone; reads/writes may not.
      if (value.anishaMemoryPurgeMode !== 'STAGING_ONLY') {
        ctx.addIssue({
          code: 'custom',
          path: ['anishaMemoryPurgeMode'],
          message: 'Enabled Anisha memory requires active stage erasure and TTL worker',
        });
      }
      if (
        value.environment !== 'staging' ||
        value.turnStore?.mode !== 'POSTGRES' ||
        value.database === undefined
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['anishaMemory'],
          message:
            'Anisha long-term memory requires isolated staging + a configured Postgres store',
        });
      }
    }
    if (value.anishaCoreContextMode === 'STAGING_ONLY' && value.environment !== 'staging') {
      ctx.addIssue({
        code: 'custom',
        path: ['anishaCoreContextMode'],
        message: 'Anisha Core vendor-context read requires isolated staging certification',
      });
    }
    try {
      const url = new URL(value.quickfurno.baseUrl);
      const loopback = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(url.hostname);
      const protocolAllowed =
        value.environment === 'local'
          ? url.protocol === 'https:' || (loopback && url.protocol === 'http:')
          : url.protocol === 'https:';
      if (
        !protocolAllowed ||
        url.username !== '' ||
        url.password !== '' ||
        url.search !== '' ||
        url.hash !== '' ||
        url.pathname !== '/' ||
        (!loopback && isLiteralIpHost(url.hostname))
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['quickfurno', 'baseUrl'],
          message: 'QuickFurno service discovery requires a root HTTPS DNS name',
        });
      }
    } catch {
      ctx.addIssue({
        code: 'custom',
        path: ['quickfurno', 'baseUrl'],
        message: 'QuickFurno service URL is invalid',
      });
    }

    const legacyGroq = [
      value.sealFile,
      value.groqCredentialReference,
      value.groqCredentialFile,
    ].filter((item) => item !== undefined).length;
    if (value.openai === undefined && legacyGroq !== 3) {
      ctx.addIssue({
        code: 'custom',
        path: ['openai'],
        message: 'exactly one complete provider configuration is required',
      });
    }
    if (value.openai !== undefined && legacyGroq !== 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['openai'],
        message: 'OpenAI and legacy Groq provider configuration cannot be mixed',
      });
    }
    if (
      value.openai !== undefined &&
      (value.concurrency.modelGateway.maxConcurrent < 2 ||
        value.concurrency.modelGateway.maxQueue < 2)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['concurrency', 'modelGateway'],
        message: 'OpenAI Luna/Sol requires at least two concurrent and two queued model slots',
      });
    }
    if (value.turnStore === undefined && value.spoolDirectory === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['turnStore'],
        message: 'a durable turn store is required',
      });
    }
    if (value.turnStore !== undefined && value.spoolDirectory !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['turnStore'],
        message: 'legacy spoolDirectory and turnStore cannot be mixed',
      });
    }
    if (value.deploymentMode === 'MULTI_REPLICA' && value.turnStore?.mode !== 'POSTGRES') {
      ctx.addIssue({
        code: 'custom',
        path: ['deploymentMode'],
        message: 'multi-replica workers require the PostgreSQL durable turn store',
      });
    }
    const enabledLaneCapacity = value.agentLanes.reduce(
      (sum, lane) => sum + value.concurrency.maxConcurrentByAgent[lane],
      0,
    );
    if (value.concurrency.globalMaxConcurrentTurns > enabledLaneCapacity) {
      ctx.addIssue({
        code: 'custom',
        path: ['concurrency', 'globalMaxConcurrentTurns'],
        message: 'global concurrency exceeds enabled agent-lane capacity',
      });
    }
    const needsDatabase = value.knowledge.mode === 'HYBRID' || value.turnStore?.mode === 'POSTGRES';
    if (needsDatabase && value.database === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['database'],
        message: 'selected runtime capabilities need database configuration',
      });
    }
    if (!needsDatabase && value.database !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['database'],
        message: 'database configuration has no enabled consumer',
      });
    }
  });

/** Validate a candidate without opening any credential, seal, or CA file. */
export function validateQuickFurnoWhatsAppProductionWorkerConfigInput(
  input: unknown,
): asserts input is z.input<typeof schema> {
  if (!schema.safeParse(input).success) {
    throw new TypeError('production-worker-config-invalid');
  }
}

export interface QuickFurnoWhatsAppProductionWorkerConfig {
  readonly schemaVersion: 1;
  readonly environment: 'local' | 'staging' | 'production';
  readonly serviceId: 'qf-jarvis.whatsapp-worker';
  readonly revision: string;
  readonly deploymentMode: 'SINGLE_OWNER' | 'MULTI_REPLICA';
  readonly agentLanes: readonly ('RIYA' | 'ANISHA' | 'AAROHI')[];
  readonly anishaCoreContextMode: 'DISABLED' | 'STAGING_ONLY';
  readonly coreSelection?: Readonly<{
    mode: CoreToolsMode;
    flags: CoreToolsFlags;
    credentials: NonNullable<CoreToolsCallerConfig['credentials']>;
  }>;
  readonly anishaV2?: Readonly<{
    enabled: true;
    testNumberAllowlistEnabled: true;
    adEntryWelcomeEnabled?: boolean;
    testNumberSha256: readonly string[];
    toolLoop?: AnishaToolLoopFlags;
    sealSha256: string;
    seal: AnishaV2ServingSeal;
  }>;
  readonly vendorSupport?: Readonly<{
    mode: 'TICKET_ONLY' | 'SEALED_FAQ' | 'AI_ASSISTED';
    launchGuidance?: 'OWNER_20261209';
    photoReminderEnabled?: boolean;
    requestKey: Readonly<{ keyId: string; privateKeyPem: string }>;
    gatewaySigningIdentity: Readonly<{ keyId: string; spkiSha256: string }>;
    knowledge?: Readonly<{
      revision: string;
      corpusSha256: string;
      storedSha256: string;
      sealSha256: string;
    }>;
    coreResponseKeys: readonly Readonly<{ keyId: string; publicKeyPem: string }>[];
  }>;
  readonly riyaLocation?: Readonly<{
    version: 1;
    coreResponseKeys: readonly Readonly<{ keyId: string; publicKeyPem: string }>[];
  }>;
  readonly anishaMemoryPurgeMode: 'DISABLED' | 'STAGING_ONLY';
  readonly anishaMemory:
    Readonly<{ mode: 'DISABLED' }> | Readonly<{ mode: 'STAGING_ONLY'; ownerApprovalRef: string }>;

  readonly modelProvider:
    | Readonly<{
        mode: 'GROQ_ONLY';
        seal: unknown;
        credentialReference: string;
        credentialFile: string;
      }>
    | Readonly<{
        mode: 'OPENAI_LUNA_SOL';
        seal: unknown;
        credentialReference: string;
        credentialFile: string;
      }>;
  readonly database?: DatabaseConfig;
  readonly quickfurno: Readonly<{
    baseUrl: string;
    keyId: string;
    privateKeyPem: string;
    timeoutMs: number;
  }>;
  readonly agniCaseEscalation?: Readonly<{
    baseUrl: string;
    keyId: string;
    privateKeyPem: string;
    timeoutMs: number;
  }>;
  readonly aosShadow:
    | Readonly<{ mode: 'DISABLED' }>
    | Readonly<{
        mode: 'SHADOW';
        cadenceMs: number;
        ownerAttentionObservationFile: string;
        marketCapacityObservationFile: string;
      }>;
  readonly decisionIntelligence:
    | Readonly<{ mode: 'DISABLED' }>
    | Readonly<{
        mode: 'SHADOW';
        model: string;
        apiKey: TypeSafeApiKey;
        timeoutMs: number;
        minConfidence: number;
        maxConcurrent: number;
      }>;
  readonly knowledge:
    | Readonly<{ mode: 'DISABLED' }>
    | Readonly<{
        mode: 'HYBRID';
        revision: string;
        embedding: Readonly<{
          executionClass: 'HOSTED' | 'LOCAL';
          endpoint: string;
          modelRef: string;
          bearerToken?: string;
          timeoutMs: number;
          maxBatchItems: number;
          maxInputChars: number;
        }>;
        semanticCache:
          | Readonly<{ mode: 'DISABLED' }>
          | Readonly<{
              mode: 'PUBLIC_KNOWLEDGE_ONLY';
              maxEntries: number;
              threshold: number;
              publicTopics: readonly string[];
            }>;
        agents: Readonly<Record<'RIYA' | 'ANISHA' | 'AAROHI', AgentHybridKnowledgeSearchPolicy>>;
      }>;
  readonly concurrency: Readonly<{
    globalMaxConcurrentTurns: number;
    maxConcurrentByAgent: Readonly<Record<'RIYA' | 'ANISHA' | 'AAROHI', number>>;
    modelGateway: Readonly<{ maxConcurrent: number; maxQueue: number }>;
  }>;
  readonly turnStore:
    Readonly<{ mode: 'FILE'; directory: string }> | Readonly<{ mode: 'POSTGRES' }>;
  readonly killSwitchFile: string;
  readonly operationalSnapshotFile: string;
  readonly agentFlowTraceSnapshotFile?: string;
  readonly runtimeId: string;
  readonly policyRevision: string;
  readonly idlePollMs: number;
  readonly staleProcessingMs: number;
}

export const CANONICAL_AOS_SHADOW_DEPLOYMENT = Object.freeze({
  mode: 'SHADOW' as const,
  cadenceMs: 900_000,
  ownerAttentionObservationFile: '/var/run/qfj-observability/aos-owner-attention.json',
  marketCapacityObservationFile: '/var/run/qfj-observability/aos-market-capacity.json',
});

export function enableCanonicalAosShadow(
  config: QuickFurnoWhatsAppProductionWorkerConfig,
): QuickFurnoWhatsAppProductionWorkerConfig {
  return Object.freeze({
    ...config,
    aosShadow: CANONICAL_AOS_SHADOW_DEPLOYMENT,
  });
}

function boundedFile(path: string, maxBytes: number): Buffer {
  const raw = readFileSync(path);
  if (raw.length < 2 || raw.length > maxBytes) throw new Error('production-worker-config-invalid');
  return raw;
}

function secretText(path: string, maxBytes: number): string {
  const value = boundedFile(path, maxBytes).toString('utf8').trim();
  if (value.length < 2) throw new Error('production-worker-config-invalid');
  return value;
}

function signingSpkiSha256(key: KeyObject): string {
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('production-worker-config-invalid');
  const publicKey = key.type === 'private' ? createPublicKey(key) : key;
  if (publicKey.type !== 'public') throw new Error('production-worker-config-invalid');
  return createHash('sha256')
    .update(publicKey.export({ type: 'spki', format: 'der' }))
    .digest('hex');
}

// Dedicated fixed mount paths only; never open a new credential while the master is OFF.
// No symlinks, bounded metadata/read, exact private-file permissions.
function coreSelectionFile(path: string, maxBytes: number, privateFile = false): Buffer {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const st = fstatSync(fd);
    if (
      !st.isFile() ||
      st.size < 2 ||
      st.size > maxBytes ||
      (privateFile ? (st.mode & 0o777) !== 0o400 : (st.mode & 0o022) !== 0)
    )
      throw new Error('production-worker-config-invalid');
    const raw = readFileSync(fd);
    if (raw.length < 2 || raw.length > maxBytes)
      throw new Error('production-worker-config-invalid');
    return raw;
  } finally {
    closeSync(fd);
  }
}

function parseJsonFile(path: string, maxBytes: number): unknown {
  try {
    return JSON.parse(boundedFile(path, maxBytes).toString('utf8'));
  } catch {
    throw new Error('production-worker-config-invalid');
  }
}

export function loadQuickFurnoWhatsAppProductionWorkerConfig(
  configPath: string,
): QuickFurnoWhatsAppProductionWorkerConfig {
  if (!isAbsolute(configPath)) throw new Error('production-worker-config-invalid');
  const parsed = schema.safeParse(parseJsonFile(configPath, MAX_CONFIG_BYTES));
  if (!parsed.success) throw new Error('production-worker-config-invalid');
  const input = parsed.data;

  let privateKeyPem: string;
  try {
    privateKeyPem = secretText(input.quickfurno.privateKeyFile, MAX_PRIVATE_KEY_BYTES);
  } catch {
    throw new Error('production-worker-config-invalid');
  }

  let vendorSupport: QuickFurnoWhatsAppProductionWorkerConfig['vendorSupport'];
  if (input.vendorSupport !== undefined) {
    try {
      const support = input.vendorSupport;
      const requestPem = secretText(support.requestKey.privateKeyFile, MAX_PRIVATE_KEY_BYTES);
      const requestFingerprint = signingSpkiSha256(createPrivateKey(requestPem));
      const legacyFingerprint = signingSpkiSha256(createPrivateKey(privateKeyPem));
      const responseKeys = support.coreResponseKeys.map((k) => {
        const publicKeyPem = boundedFile(k.publicKeyFile, MAX_PRIVATE_KEY_BYTES).toString('utf8');
        if (!publicKeyPem.trim().startsWith('-----BEGIN PUBLIC KEY-----'))
          throw new Error('production-worker-config-invalid');
        const fingerprint = signingSpkiSha256(createPublicKey(publicKeyPem));
        if (k.keyId === support.requestKey.keyId || fingerprint === requestFingerprint)
          throw new Error('production-worker-config-invalid');
        return Object.freeze({ keyId: k.keyId, publicKeyPem });
      });
      if (
        support.requestKey.keyId === input.quickfurno.keyId ||
        support.requestKey.keyId === support.gatewaySigningIdentity.keyId ||
        requestFingerprint === legacyFingerprint ||
        requestFingerprint === support.gatewaySigningIdentity.spkiSha256
      )
        throw new Error('production-worker-config-invalid');
      vendorSupport = Object.freeze({
        mode: support.mode,
        ...(support.launchGuidance === undefined ? {} : { launchGuidance: support.launchGuidance }),
        ...(support.photoReminderEnabled === undefined
          ? {}
          : { photoReminderEnabled: support.photoReminderEnabled }),
        ...(support.knowledge === undefined
          ? {}
          : { knowledge: Object.freeze({ ...support.knowledge }) }),
        requestKey: Object.freeze({ keyId: support.requestKey.keyId, privateKeyPem: requestPem }),
        gatewaySigningIdentity: Object.freeze({ ...support.gatewaySigningIdentity }),
        coreResponseKeys: Object.freeze(responseKeys),
      });
    } catch {
      throw new Error('production-worker-config-invalid');
    }
  }

  let agniCaseEscalation: QuickFurnoWhatsAppProductionWorkerConfig['agniCaseEscalation'];
  if (input.agniCaseEscalation !== undefined) {
    try {
      agniCaseEscalation = Object.freeze({
        baseUrl: input.agniCaseEscalation.baseUrl,
        keyId: input.agniCaseEscalation.keyId,
        privateKeyPem: secretText(input.agniCaseEscalation.privateKeyFile, MAX_PRIVATE_KEY_BYTES),
        timeoutMs: input.agniCaseEscalation.timeoutMs,
      });
    } catch {
      throw new Error('production-worker-config-invalid');
    }
  }

  let coreSelection: QuickFurnoWhatsAppProductionWorkerConfig['coreSelection'];
  const candidate = input.coreToolsV1;
  const loopFlags = input.anishaV2?.enabled === true ? input.anishaV2.toolLoop : undefined;
  if (loopFlags !== undefined && candidate?.JARVIS_CORE_TOOLS_MODE !== input.environment)
    throw new Error('production-worker-anisha-tool-loop-config-invalid');
  if (
    candidate?.JARVIS_CORE_TOOLS_MODE === input.environment &&
    (Object.values(candidate.flags).some(Boolean) || loopFlags !== undefined)
  ) {
    try {
      if (
        candidate.requestKey === undefined ||
        candidate.responseKeysFile === undefined ||
        candidate.gatewayRolesFile === undefined
      )
        throw new Error('production-worker-config-invalid');
      const gateway = gatewayRolesSchema.parse(
        JSON.parse(
          coreSelectionFile(candidate.gatewayRolesFile, MAX_CONFIG_BYTES).toString('utf8'),
        ) as unknown,
      );
      if (gateway.environment !== input.environment)
        throw new Error('production-worker-config-invalid');
      if (
        vendorSupport !== undefined &&
        (gateway.signer.keyId !== vendorSupport.gatewaySigningIdentity.keyId ||
          gateway.signer.spkiSha256 !== vendorSupport.gatewaySigningIdentity.spkiSha256)
      )
        throw new Error('production-worker-config-invalid');
      const otherRoles = [
        gateway.signer,
        ...gateway.inbound,
        publicIdentity(input.quickfurno.keyId, createPrivateKey(privateKeyPem)),
        ...(vendorSupport === undefined
          ? []
          : [
              publicIdentity(
                vendorSupport.requestKey.keyId,
                createPrivateKey(vendorSupport.requestKey.privateKeyPem),
              ),
              ...vendorSupport.coreResponseKeys.map((entry) =>
                publicIdentity(entry.keyId, createPublicKey(entry.publicKeyPem)),
              ),
            ]),
        ...(agniCaseEscalation === undefined
          ? []
          : [
              publicIdentity(
                agniCaseEscalation.keyId,
                createPrivateKey(agniCaseEscalation.privateKeyPem),
              ),
            ]),
        ...(input.riyaLocation?.coreResponseKeys ?? []).map((entry) =>
          publicIdentity(
            entry.keyId,
            createPublicKey(
              boundedFile(entry.publicKeyFile, MAX_PRIVATE_KEY_BYTES).toString('utf8'),
            ),
          ),
        ),
      ];
      const requestKey = Object.freeze({
        keyId: candidate.requestKey.keyId,
        key: createPrivateKey(
          coreSelectionFile(candidate.requestKey.privateKeyFile, MAX_PRIVATE_KEY_BYTES, true),
        ),
      });
      const responseFile = coreResponseKeyFileSchema.parse(
        JSON.parse(
          coreSelectionFile(candidate.responseKeysFile, MAX_CONFIG_BYTES).toString('utf8'),
        ) as unknown,
      );
      const responseKeys = Object.freeze(
        responseFile.keys.map((entry) => {
          if (!entry.publicKeyPem.trim().startsWith('-----BEGIN PUBLIC KEY-----'))
            throw new Error('production-worker-config-invalid');
          return Object.freeze({ keyId: entry.keyId, key: createPublicKey(entry.publicKeyPem) });
        }),
      );
      assertCallerKeySeparation(requestKey, responseKeys, otherRoles);
      coreSelection = Object.freeze({
        mode: candidate.JARVIS_CORE_TOOLS_MODE,
        flags: Object.freeze(candidate.flags),
        credentials: Object.freeze({
          requestKey,
          responseKeys,
          otherRoles: Object.freeze(otherRoles),
        }),
      });
    } catch {
      throw new Error('production-worker-config-invalid');
    }
  }

  let turnStore: QuickFurnoWhatsAppProductionWorkerConfig['turnStore'];
  if (input.turnStore === undefined) {
    if (input.spoolDirectory === undefined) throw new Error('production-worker-config-invalid');
    turnStore = Object.freeze({ mode: 'FILE' as const, directory: input.spoolDirectory });
  } else if (input.turnStore.mode === 'POSTGRES') {
    turnStore = Object.freeze({ mode: 'POSTGRES' as const });
  } else {
    turnStore = Object.freeze({ mode: 'FILE' as const, directory: input.turnStore.directory });
  }

  let database: DatabaseConfig | undefined;
  if (input.database !== undefined) {
    try {
      const tls: DatabaseConfigInput['tls'] = {
        mode: 'verify-full',
        caCertificatePem: boundedFile(input.database.tls.caFile, MAX_CA_BYTES).toString('utf8'),
      };
      database = createDatabaseConfig({
        connectionString: input.database.connectionString,
        maxConnections: input.database.maxConnections ?? rolePoolLimit('worker'),
        ...(input.database.connectionTimeoutMillis === undefined
          ? {}
          : { connectionTimeoutMillis: input.database.connectionTimeoutMillis }),
        ...(input.database.idleTimeoutMillis === undefined
          ? {}
          : { idleTimeoutMillis: input.database.idleTimeoutMillis }),
        ...(input.database.statementTimeoutMillis === undefined
          ? {}
          : { statementTimeoutMillis: input.database.statementTimeoutMillis }),
        applicationName: 'qf-jarvis-whatsapp-worker',
        tls,
      });
      assertProductionDatabaseRoleBudget('worker', database.maxConnections);
      assertWorkerTurnConcurrencyBudget(
        database.maxConnections,
        input.concurrency.globalMaxConcurrentTurns,
      );
    } catch {
      throw new Error('production-worker-config-invalid');
    }
  }

  let knowledge: QuickFurnoWhatsAppProductionWorkerConfig['knowledge'];
  if (input.knowledge.mode === 'DISABLED') {
    knowledge = Object.freeze({ mode: 'DISABLED' as const });
  } else {
    if (database === undefined) throw new Error('production-worker-config-invalid');
    let bearerToken: string | undefined;
    try {
      bearerToken =
        input.knowledge.embedding.executionClass === 'HOSTED'
          ? secretText(input.knowledge.embedding.credentialFile, MAX_EMBEDDING_CREDENTIAL_BYTES)
          : undefined;
    } catch {
      throw new Error('production-worker-config-invalid');
    }
    const embedding = input.knowledge.embedding;
    knowledge = Object.freeze({
      mode: 'HYBRID' as const,
      revision: input.knowledge.revision,
      embedding: Object.freeze({
        executionClass: embedding.executionClass,
        endpoint: embedding.endpoint,
        modelRef: embedding.modelRef,
        ...(bearerToken === undefined ? {} : { bearerToken }),
        timeoutMs: embedding.timeoutMs,
        maxBatchItems: embedding.maxBatchItems,
        maxInputChars: embedding.maxInputChars,
      }),
      semanticCache:
        input.knowledge.semanticCache.mode === 'DISABLED'
          ? Object.freeze({ mode: 'DISABLED' as const })
          : Object.freeze({
              mode: 'PUBLIC_KNOWLEDGE_ONLY' as const,
              maxEntries: input.knowledge.semanticCache.maxEntries,
              threshold: input.knowledge.semanticCache.threshold,
              publicTopics: Object.freeze([...input.knowledge.semanticCache.publicTopics]),
            }),
      agents: Object.freeze({
        RIYA: Object.freeze({ ...input.knowledge.agents.RIYA }),
        ANISHA: Object.freeze({ ...input.knowledge.agents.ANISHA }),
        AAROHI: Object.freeze({ ...input.knowledge.agents.AAROHI }),
      }),
    });
  }

  let decisionIntelligence: QuickFurnoWhatsAppProductionWorkerConfig['decisionIntelligence'];
  if (input.decisionIntelligence.mode === 'DISABLED') {
    decisionIntelligence = Object.freeze({ mode: 'DISABLED' as const });
  } else {
    try {
      decisionIntelligence = Object.freeze({
        mode: 'SHADOW' as const,
        model: input.decisionIntelligence.model,
        apiKey: createTypeSafeApiKey(
          secretText(input.decisionIntelligence.credentialFile, MAX_JEV_CREDENTIAL_BYTES),
        ),
        timeoutMs: input.decisionIntelligence.timeoutMs,
        minConfidence: input.decisionIntelligence.minConfidence,
        maxConcurrent: input.decisionIntelligence.maxConcurrent,
      });
    } catch {
      throw new Error('production-worker-config-invalid');
    }
  }

  let modelProvider: QuickFurnoWhatsAppProductionWorkerConfig['modelProvider'];
  if (input.openai !== undefined) {
    modelProvider = Object.freeze({
      mode: 'OPENAI_LUNA_SOL' as const,
      seal: parseJsonFile(input.openai.sealFile, MAX_SEAL_BYTES),
      credentialReference: input.openai.credentialReference,
      credentialFile: input.openai.credentialFile,
    });
  } else {
    if (
      input.sealFile === undefined ||
      input.groqCredentialReference === undefined ||
      input.groqCredentialFile === undefined
    ) {
      throw new Error('production-worker-config-invalid');
    }
    modelProvider = Object.freeze({
      mode: 'GROQ_ONLY' as const,
      seal: parseJsonFile(input.sealFile, MAX_SEAL_BYTES),
      credentialReference: input.groqCredentialReference,
      credentialFile: input.groqCredentialFile,
    });
  }

  let anishaV2: QuickFurnoWhatsAppProductionWorkerConfig['anishaV2'];
  if (input.anishaV2?.enabled === true) {
    try {
      const base = bindOpenAIV1SealForProduction(
        modelProvider.seal,
        input.revision,
        input.knowledge.mode === 'HYBRID' ? input.knowledge.revision : null,
      );
      if (modelProvider.mode !== 'OPENAI_LUNA_SOL' || !base.ok)
        throw new Error('base-seal-refused');
      const raw = boundedFile(input.anishaV2.sealFile, MAX_SEAL_BYTES);
      if (createHash('sha256').update(raw).digest('hex') !== input.anishaV2.sealSha256)
        throw new Error('v2-file-digest-mismatch');
      const seal = verifyAnishaV2ServingSeal(JSON.parse(raw.toString('utf8')) as unknown, {
        sourceHeadSha: input.revision,
        ...(loopFlags === undefined
          ? {}
          : { toolLoopPolicyDigest: anishaToolLoopPolicyDigest(loopFlags) }),
        baseSeal: modelProvider.seal,
        dataControlsRef: JARVIS_V1_OPENAI_DATA_CONTROLS_REF,
        policyRevision: input.policyRevision,
        tiers: base.binding,
        now: new Date().toISOString(),
      });
      anishaV2 = Object.freeze({
        enabled: true,
        testNumberAllowlistEnabled: true,
        ...(input.anishaV2.adEntryWelcomeEnabled === undefined
          ? {}
          : { adEntryWelcomeEnabled: input.anishaV2.adEntryWelcomeEnabled }),
        testNumberSha256: Object.freeze([...input.anishaV2.testNumberSha256]),
        ...(loopFlags === undefined ? {} : { toolLoop: Object.freeze(loopFlags) }),
        sealSha256: input.anishaV2.sealSha256,
        seal,
      });
    } catch {
      throw new Error('production-worker-anisha-v2-seal-invalid');
    }
  }

  return Object.freeze({
    schemaVersion: input.schemaVersion,
    environment: input.environment,
    serviceId: input.serviceId,
    revision: input.revision,
    deploymentMode: input.deploymentMode,
    agentLanes: Object.freeze([...input.agentLanes]),
    anishaCoreContextMode: input.anishaCoreContextMode,
    ...(input.riyaLocation === undefined
      ? {}
      : {
          riyaLocation: Object.freeze({
            version: 1 as const,
            coreResponseKeys: Object.freeze(
              input.riyaLocation.coreResponseKeys.map((k) =>
                Object.freeze({
                  keyId: k.keyId,
                  publicKeyPem: boundedFile(k.publicKeyFile, MAX_PRIVATE_KEY_BYTES).toString(
                    'utf8',
                  ),
                }),
              ),
            ),
          }),
        }),
    ...(anishaV2 === undefined ? {} : { anishaV2 }),
    ...(vendorSupport === undefined ? {} : { vendorSupport }),
    ...(coreSelection === undefined ? {} : { coreSelection }),
    anishaMemoryPurgeMode: input.anishaMemoryPurgeMode,
    anishaMemory: input.anishaMemory,

    modelProvider,
    ...(database === undefined ? {} : { database }),
    quickfurno: Object.freeze({
      baseUrl: input.quickfurno.baseUrl,
      keyId: input.quickfurno.keyId,
      privateKeyPem,
      timeoutMs: input.quickfurno.timeoutMs,
    }),
    ...(agniCaseEscalation === undefined ? {} : { agniCaseEscalation }),
    aosShadow:
      input.aosShadow.mode === 'DISABLED'
        ? Object.freeze({ mode: 'DISABLED' as const })
        : Object.freeze({
            mode: 'SHADOW' as const,
            cadenceMs: input.aosShadow.cadenceMs,
            ownerAttentionObservationFile: input.aosShadow.ownerAttentionObservationFile,
            marketCapacityObservationFile: input.aosShadow.marketCapacityObservationFile,
          }),
    decisionIntelligence,
    knowledge,
    concurrency: Object.freeze({
      globalMaxConcurrentTurns: input.concurrency.globalMaxConcurrentTurns,
      maxConcurrentByAgent: Object.freeze({ ...input.concurrency.maxConcurrentByAgent }),
      modelGateway: Object.freeze({ ...input.concurrency.modelGateway }),
    }),
    turnStore,
    killSwitchFile: input.killSwitchFile,
    operationalSnapshotFile: input.operationalSnapshotFile,
    ...(input.agentFlowTraceSnapshotFile === undefined
      ? {}
      : { agentFlowTraceSnapshotFile: input.agentFlowTraceSnapshotFile }),
    runtimeId: input.runtimeId,
    policyRevision: input.policyRevision,
    idlePollMs: input.idlePollMs,
    staleProcessingMs: input.staleProcessingMs,
  });
}

/** The deployed worker refuses parked provider modes; historical config loading and test fixtures remain readable. */
export function assertActiveProductionProvider(
  config: Pick<QuickFurnoWhatsAppProductionWorkerConfig, 'environment' | 'modelProvider'>,
): void {
  if (config.environment === 'production' && config.modelProvider.mode !== 'OPENAI_LUNA_SOL')
    throw new Error('production-non-openai-provider-parked');
}
