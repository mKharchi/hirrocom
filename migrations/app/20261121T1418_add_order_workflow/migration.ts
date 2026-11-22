#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/c11ec45a49b3b08646ba328e570bb012e027eeb540b1d3fb4ad7f0b7d805e6ed/contract';
import endContract from '../../snapshots/c11ec45a49b3b08646ba328e570bb012e027eeb540b1d3fb4ad7f0b7d805e6ed/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/ee25302f1d5b868659a21d17121c5791ab037cd6cf170650f2901024fd2af1ad/contract';
import startContract from '../../snapshots/ee25302f1d5b868659a21d17121c5791ab037cd6cf170650f2901024fd2af1ad/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'Order',
        constraint: 'Order_status_check_48211910',
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('preparedById', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
      this.setDefault({
        schema: 'public',
        table: 'Order',
        column: col('status', 'text', {
          default: lit('CONFIRMED'),
          codecRef: { codecId: 'pg/text@1' },
        }),
      }),
      this.addColumnWithTemporaryDefault({
        schema: 'public',
        table: 'OrderItem',
        column: 'productName',
        type: 'text',
        temporaryDefault: sql`''`,
      }),
      this.removeStoredValue({
        schema: 'public',
        table: 'Order',
        column: 'status',
        value: 'PENDING',
        codecRef: { codecId: 'pg/text@1' },
        enumValue: { enum: 'OrderStatus', member: 'PENDING' },
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Order',
        constraint: 'Order_status_check_3bd570c9',
        expression: sql`"status" IN ('CONFIRMED', 'PREPARING', 'READY', 'SHIPPED', 'DELIVERED', 'CANCELLED')`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'Order',
        index: 'Order_preparedById_idx_1dcf84f2',
        columns: ['preparedById'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Order',
        foreignKey: {
          name: 'Order_preparedById_fkey',
          columns: ['preparedById'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
