#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/c11ec45a49b3b08646ba328e570bb012e027eeb540b1d3fb4ad7f0b7d805e6ed/contract';
import startContract from '../../snapshots/c11ec45a49b3b08646ba328e570bb012e027eeb540b1d3fb4ad7f0b7d805e6ed/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/fd2806150fbe1b1222bc18255b665b910ba7682e0ebc9c7ab44b9ae385870d38/contract';
import endContract from '../../snapshots/fd2806150fbe1b1222bc18255b665b910ba7682e0ebc9c7ab44b9ae385870d38/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('reductionType', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('reductionValue', 'numeric(10,2)', {
          codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 10, scale: 2 } },
        }),
      }),
      this.addColumnWithTemporaryDefault({
        schema: 'public',
        table: 'Order',
        column: 'reductionAmount',
        type: 'numeric(10,2)',
        temporaryDefault: sql`0`,
      }),
      this.addColumnWithTemporaryDefault({
        schema: 'public',
        table: 'Order',
        column: 'subtotalAmount',
        type: 'numeric(10,2)',
        temporaryDefault: sql`0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Order',
        constraint: 'Order_reductionType_check_e5ba5667',
        expression: sql`"reductionType" IN ('PERCENTAGE', 'FIXED')`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
