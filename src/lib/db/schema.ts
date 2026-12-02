import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import type {
  AgentMode,
  AgentName,
  ChangedFile,
  GenerationStatus,
  PlanPayload,
  SandboxStatus,
  ThemeConfig,
  ToolStep,
  WorkflowMode,
} from '@/types/chat';

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: varchar('client_id', { length: 128 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description').default('').notNull(),
    workflowMode: varchar('workflow_mode', { length: 16 })
      .$type<WorkflowMode>()
      .default('build')
      .notNull(),
    agentMode: varchar('agent_mode', { length: 16 })
      .$type<AgentMode>()
      .default('team')
      .notNull(),
    themeConfig: jsonb('theme_config')
      .$type<ThemeConfig>()
      .default({ palette: 'blue', radius: '0.5rem' })
      .notNull(),
    activeSandboxId: varchar('active_sandbox_id', { length: 128 }),
    previewUrl: text('preview_url'),
    sandboxStatus: varchar('sandbox_status', { length: 16 })
      .$type<SandboxStatus>()
      .default('idle')
      .notNull(),
    generationStatus: varchar('generation_status', { length: 16 })
      .$type<GenerationStatus>()
      .default('idle')
      .notNull(),
    sandboxUpdatedAt: timestamp('sandbox_updated_at', { withTimezone: true }),
    currentVersion: integer('current_version').default(0).notNull(),
    isPublished: boolean('is_published').default(false).notNull(),
    publishedUrl: text('published_url'),
    publishedVersion: integer('published_version'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    remixedFromId: uuid('remixed_from_id').references(
      (): AnyPgColumn => projects.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index('projects_client_id_idx').on(table.clientId)]
);

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    role: varchar('role', { length: 16 })
      .$type<'user' | 'assistant' | 'system'>()
      .notNull(),
    agentName: varchar('agent_name', { length: 16 }).$type<AgentName | null>(),
    content: text('content').default('').notNull(),
    planPayload: jsonb('plan_payload').$type<PlanPayload | null>(),
    toolSteps: jsonb('tool_steps').$type<ToolStep[] | null>(),
    relatedVersion: integer('related_version'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index('messages_project_created_idx').on(table.projectId, table.createdAt)]
);

export const snapshots = pgTable(
  'snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    summary: varchar('summary', { length: 300 }).default('').notNull(),
    changedFiles: jsonb('changed_files')
      .$type<ChangedFile[]>()
      .default([])
      .notNull(),
    files: jsonb('files').$type<Record<string, string>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('snapshots_project_version_unique').on(
      table.projectId,
      table.versionNumber
    ),
  ]
);

export const appRecords = pgTable(
  'app_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    collection: varchar('collection', { length: 64 }).notNull(),
    data: jsonb('data').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('app_records_project_collection_created_idx').on(
      table.projectId,
      table.collection,
      table.createdAt
    ),
  ]
);
