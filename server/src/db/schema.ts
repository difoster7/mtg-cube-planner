import { sql } from 'drizzle-orm';
import {
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex
} from 'drizzle-orm/sqlite-core';

export const cards = sqliteTable('cards', {
  scryfallId: text('scryfall_id').primaryKey(),
  name: text('name').notNull(),
  manaCost: text('mana_cost').notNull().default(''),
  manaValue: real('mana_value').notNull().default(0),
  colors: text('colors').notNull().default('[]'),
  colorIdentity: text('color_identity').notNull().default('[]'),
  typeLine: text('type_line').notNull().default(''),
  oracleText: text('oracle_text').notNull().default(''),
  rarity: text('rarity').notNull().default(''),
  set: text('set_code').notNull().default(''),
  imageSmall: text('image_small').notNull().default(''),
  imageNormal: text('image_normal').notNull().default(''),
  priceUsd: text('price_usd'),
  json: text('json').notNull()
});

export const cubes = sqliteTable('cubes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  notes: text('notes').notNull().default(''),
  agentInstructions: text('agent_instructions').notNull().default(''),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`)
});

export const cubeCards = sqliteTable('cube_cards', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  cubeId: integer('cube_id')
    .notNull()
    .references(() => cubes.id, { onDelete: 'cascade' }),
  scryfallId: text('scryfall_id')
    .notNull()
    .references(() => cards.scryfallId),
  board: text('board').notNull().default('main'),
  notes: text('notes').notNull().default(''),
  addedAt: text('added_at')
    .notNull()
    .default(sql`(datetime('now'))`)
});

export const changelog = sqliteTable('changelog', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  cubeId: integer('cube_id')
    .notNull()
    .references(() => cubes.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  payload: text('payload').notNull(),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`)
});

export const tags = sqliteTable(
  'tags',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    cubeId: integer('cube_id')
      .notNull()
      .references(() => cubes.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color').notNull().default('#3b82f6')
  },
  (t) => [uniqueIndex('tags_cube_name_idx').on(t.cubeId, t.name)]
);

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull()
});

export const drafts = sqliteTable('drafts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  cubeId: integer('cube_id')
    .notNull()
    .references(() => cubes.id, { onDelete: 'cascade' }),
  status: text('status').notNull().default('active'),
  state: text('state').notNull(),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`)
});

export const decks = sqliteTable('decks', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  draftId: integer('draft_id')
    .notNull()
    .references(() => drafts.id, { onDelete: 'cascade' }),
  name: text('name').notNull().default('Draft deck'),
  main: text('main').notNull().default('[]'),
  side: text('side').notNull().default('[]'),
  lands: text('lands').notNull().default('{"W":0,"U":0,"B":0,"R":0,"G":0}'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`)
});

export const cardTags = sqliteTable(
  'card_tags',
  {
    cubeCardId: integer('cube_card_id')
      .notNull()
      .references(() => cubeCards.id, { onDelete: 'cascade' }),
    tagId: integer('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' })
  },
  (t) => [primaryKey({ columns: [t.cubeCardId, t.tagId] })]
);
