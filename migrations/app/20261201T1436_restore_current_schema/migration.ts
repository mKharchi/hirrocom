#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/239705f0fe8872451f4804fbf92dda29eaae3005969e69733da8867bfed369ee/contract';
import endContract from '../../snapshots/239705f0fe8872451f4804fbf92dda29eaae3005969e69733da8867bfed369ee/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/89dd85c6bd60b06a9393959a6a67fd26cc88be5daf317b575854d0dc352f57a0/contract';
import startContract from '../../snapshots/89dd85c6bd60b06a9393959a6a67fd26cc88be5daf317b575854d0dc352f57a0/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
  rawSql,
  sql,
} from '@prisma/orm-postgres/migration';
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';

const { sql: db, contract } = postgres({ contract: contractFromJson<End>(endContract) });

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'Order',
        constraint: 'Order_status_check_3bd570c9',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'OrderStatusHistory',
        constraint: 'OrderStatusHistory_nextStatus_check_f3591938',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'OrderStatusHistory',
        constraint: 'OrderStatusHistory_previousStatus_check_32fccffd',
      }),
      this.dropIndex({
        schema: 'public',
        table: 'Product',
        index: 'Product_isAvailable_archivedAt_idx_e59147c5',
      }),
      this.createTable({
        schema: 'public',
        table: 'OrderExchange',
        columns: [
          col('actorId', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'SERIAL', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('newItems', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('newTotalAmount', 'numeric(10,2)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 10, scale: 2 } },
          }),
          col('nextStatus', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('orderId', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('previousItems', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('previousStatus', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('previousTotalAmount', 'numeric(10,2)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 10, scale: 2 } },
          }),
          col('replacementItems', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('returnedItems', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'OrderExchange_nextStatus_check_c9cc4de8',
            sql`"nextStatus" IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SHIPPED', 'DELIVERED', 'CANCELLED')`,
          ),
          checkExpression(
            'OrderExchange_previousStatus_check_e2723c07',
            sql`"previousStatus" IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SHIPPED', 'DELIVERED', 'CANCELLED')`,
          ),
        ],
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('notes', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('stockQuantity', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'User',
        column: col('archivedUsername', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'OrderItem',
        column: col('productReference', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
      this.dataTransform(contract, 'backfill-OrderItem-productReference', {
        backfillsColumn: { schema: 'public', table: 'OrderItem', column: 'productReference' },
        check: () => db.public.OrderItem.select('id').where((f, fns) => fns.eq(f.productReference, null)).limit(1),
        run: () => db.public.OrderItem.update((f) => ({ productReference: f.productId })).where((f, fns) => fns.eq(f.productReference, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'OrderItem', column: 'productReference' }),
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('reference', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
      this.dataTransform(contract, 'backfill-Product-reference', {
        backfillsColumn: { schema: 'public', table: 'Product', column: 'reference' },
        check: () => db.public.Product.select('id').where((f, fns) => fns.eq(f.reference, null)).limit(1),
        run: () => db.public.Product.update((f) => ({ reference: f.id })).where((f, fns) => fns.eq(f.reference, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'Product', column: 'reference' }),
      rawSql({
        id: 'index.public.Product_active_reference_unique',
        label: 'Create active product reference unique index',
        operationClass: 'additive',
        target: { id: 'postgres', details: { schema: 'public', objectType: 'index', name: 'Product_active_reference_unique', table: 'Product' } },
        precheck: [],
        execute: [{ description: 'create active product reference unique index', sql: 'CREATE UNIQUE INDEX "Product_active_reference_unique" ON "public"."Product" ("reference") WHERE "archivedAt" IS NULL' }],
        postcheck: [{ description: 'verify active product reference unique index exists', sql: "SELECT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'Product' AND indexname = 'Product_active_reference_unique')" }],
      }),
      rawSql({
        id: 'data.public.Product_disable_zero_stock',
        label: 'Disable products initialized with zero stock',
        operationClass: 'data',
        target: { id: 'postgres', details: { schema: 'public', objectType: 'table', table: 'Product', name: 'Product' } },
        precheck: [],
        execute: [{ description: 'disable zero-stock products', sql: 'UPDATE "public"."Product" SET "isAvailable" = false WHERE "stockQuantity" = 0 AND "isAvailable" = true' }],
        postcheck: [{ description: 'verify zero-stock products are unavailable', sql: 'SELECT NOT EXISTS (SELECT 1 FROM "public"."Product" WHERE "stockQuantity" = 0 AND "isAvailable" = true)' }],
      }),
      this.setDefault({
        schema: 'public',
        table: 'Order',
        column: col('status', 'text', {
          default: lit('PENDING'),
          codecRef: { codecId: 'pg/text@1' },
        }),
      }),
      this.setDefault({
        schema: 'public',
        table: 'Product',
        column: col('id', 'int4', {
          default: fn(sql`autoincrement()`),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Order',
        constraint: 'Order_status_check_d576a3d8',
        expression: sql`"status" IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SHIPPED', 'DELIVERED', 'CANCELLED')`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'OrderStatusHistory',
        constraint: 'OrderStatusHistory_nextStatus_check_c9cc4de8',
        expression: sql`"nextStatus" IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SHIPPED', 'DELIVERED', 'CANCELLED')`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'OrderStatusHistory',
        constraint: 'OrderStatusHistory_previousStatus_check_e2723c07',
        expression: sql`"previousStatus" IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SHIPPED', 'DELIVERED', 'CANCELLED')`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'OrderExchange',
        index: 'OrderExchange_actorId_idx_a58f6b4b',
        columns: ['actorId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'OrderExchange',
        index: 'OrderExchange_orderId_createdAt_idx_cf5e070a',
        columns: ['orderId', 'createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'OrderExchange',
        index: 'OrderExchange_orderId_idx_d284871b',
        columns: ['orderId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Product',
        index: 'Product_isAvailable_stockQuantity_archivedAt_idx_911e0bdd',
        columns: ['isAvailable', 'stockQuantity', 'archivedAt'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'OrderExchange',
        foreignKey: {
          name: 'OrderExchange_orderId_fkey',
          columns: ['orderId'],
          references: { schema: 'public', table: 'Order', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'OrderExchange',
        foreignKey: {
          name: 'OrderExchange_actorId_fkey',
          columns: ['actorId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
