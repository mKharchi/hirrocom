#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/239705f0fe8872451f4804fbf92dda29eaae3005969e69733da8867bfed369ee/contract';
import startContract from '../../snapshots/239705f0fe8872451f4804fbf92dda29eaae3005969e69733da8867bfed369ee/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/d8fb5e885ae6609a59d3d673e73fe18c24cfa30de37087766039774be18331a6/contract';
import endContract from '../../snapshots/d8fb5e885ae6609a59d3d673e73fe18c24cfa30de37087766039774be18331a6/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, primaryKey, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'Order',
        constraint: 'Order_status_check_d576a3d8',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'OrderExchange',
        constraint: 'OrderExchange_nextStatus_check_c9cc4de8',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'OrderExchange',
        constraint: 'OrderExchange_previousStatus_check_e2723c07',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'OrderStatusHistory',
        constraint: 'OrderStatusHistory_nextStatus_check_c9cc4de8',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'OrderStatusHistory',
        constraint: 'OrderStatusHistory_previousStatus_check_e2723c07',
      }),
      this.createTable({
        schema: 'public',
        table: 'OrderCarrierReturn',
        columns: [
          col('actorId', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'SERIAL', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('notes', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('orderId', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('returnedItems', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Order',
        constraint: 'Order_status_check_1d6cff6c',
        expression: sql`"status" IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'CANCELLED_AFTER_SHIPMENT', 'RETURNED')`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'OrderExchange',
        constraint: 'OrderExchange_nextStatus_check_8700361f',
        expression: sql`"nextStatus" IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'CANCELLED_AFTER_SHIPMENT', 'RETURNED')`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'OrderExchange',
        constraint: 'OrderExchange_previousStatus_check_ea7ec9eb',
        expression: sql`"previousStatus" IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'CANCELLED_AFTER_SHIPMENT', 'RETURNED')`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'OrderStatusHistory',
        constraint: 'OrderStatusHistory_nextStatus_check_8700361f',
        expression: sql`"nextStatus" IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'CANCELLED_AFTER_SHIPMENT', 'RETURNED')`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'OrderStatusHistory',
        constraint: 'OrderStatusHistory_previousStatus_check_ea7ec9eb',
        expression: sql`"previousStatus" IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'CANCELLED_AFTER_SHIPMENT', 'RETURNED')`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'OrderCarrierReturn',
        index: 'OrderCarrierReturn_actorId_idx_a58f6b4b',
        columns: ['actorId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'OrderCarrierReturn',
        index: 'OrderCarrierReturn_orderId_createdAt_idx_cf5e070a',
        columns: ['orderId', 'createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'OrderCarrierReturn',
        index: 'OrderCarrierReturn_orderId_idx_d284871b',
        columns: ['orderId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'OrderCarrierReturn',
        foreignKey: {
          name: 'OrderCarrierReturn_orderId_fkey',
          columns: ['orderId'],
          references: { schema: 'public', table: 'Order', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'OrderCarrierReturn',
        foreignKey: {
          name: 'OrderCarrierReturn_actorId_fkey',
          columns: ['actorId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
