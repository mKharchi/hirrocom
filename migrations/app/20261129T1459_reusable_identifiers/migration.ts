#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/6d7363be0d401c5afa4e506c744f05fbbc19a9ef23c0dd21fc955994e4aa9b56/contract';
import endContract from '../../snapshots/6d7363be0d401c5afa4e506c744f05fbbc19a9ef23c0dd21fc955994e4aa9b56/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/89dd85c6bd60b06a9393959a6a67fd26cc88be5daf317b575854d0dc352f57a0/contract';
import startContract from '../../snapshots/89dd85c6bd60b06a9393959a6a67fd26cc88be5daf317b575854d0dc352f57a0/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, rawSql, sql } from '@prisma/orm-postgres/migration';
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';

const { sql: db, contract } = postgres({ contract: contractFromJson<End>(endContract) });

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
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
      this.setDefault({
        schema: 'public',
        table: 'Product',
        column: col('id', 'int4', {
          default: fn(sql`autoincrement()`),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
