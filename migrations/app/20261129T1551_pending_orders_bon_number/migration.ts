#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/4c8ec05c3b9f9ebe4f98ba9dd26d811aaa2d3ec184ab1c01e9418307dfb4f4d7/contract';
import endContract from '../../snapshots/4c8ec05c3b9f9ebe4f98ba9dd26d811aaa2d3ec184ab1c01e9418307dfb4f4d7/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/e363bc3080e77cf1619475d9eef41d00f4c4420f90ec9c9a44673beaae3a99b5/contract';
import startContract from '../../snapshots/e363bc3080e77cf1619475d9eef41d00f4c4420f90ec9c9a44673beaae3a99b5/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql } from '@prisma/orm-postgres/migration';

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
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('bonNumber', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.setDefault({
        schema: 'public',
        table: 'Order',
        column: col('status', 'text', {
          default: lit('PENDING'),
          codecRef: { codecId: 'pg/text@1' },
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
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
