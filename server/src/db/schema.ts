import { sql } from 'drizzle-orm';
import { integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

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
