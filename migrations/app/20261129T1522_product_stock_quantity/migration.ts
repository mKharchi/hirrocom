#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/6d7363be0d401c5afa4e506c744f05fbbc19a9ef23c0dd21fc955994e4aa9b56/contract';
import startContract from '../../snapshots/6d7363be0d401c5afa4e506c744f05fbbc19a9ef23c0dd21fc955994e4aa9b56/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/e363bc3080e77cf1619475d9eef41d00f4c4420f90ec9c9a44673beaae3a99b5/contract';
import endContract from '../../snapshots/e363bc3080e77cf1619475d9eef41d00f4c4420f90ec9c9a44673beaae3a99b5/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropIndex({
        schema: 'public',
        table: 'Product',
        index: 'Product_isAvailable_archivedAt_idx_e59147c5',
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
      rawSql({
        id: 'data.public.Product_disable_zero_stock',
        label: 'Disable products initialized with zero stock',
        operationClass: 'data',
        target: { id: 'postgres', details: { schema: 'public', objectType: 'table', table: 'Product', name: 'Product' } },
        precheck: [],
        execute: [{ description: 'disable zero-stock products', sql: 'UPDATE "public"."Product" SET "isAvailable" = false WHERE "stockQuantity" = 0 AND "isAvailable" = true' }],
        postcheck: [{ description: 'verify zero-stock products are unavailable', sql: 'SELECT NOT EXISTS (SELECT 1 FROM "public"."Product" WHERE "stockQuantity" = 0 AND "isAvailable" = true)' }],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Product',
        index: 'Product_isAvailable_stockQuantity_archivedAt_idx_911e0bdd',
        columns: ['isAvailable', 'stockQuantity', 'archivedAt'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
