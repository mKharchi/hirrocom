#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/07cce1044f1ee55b5230c6281882308fdf4e96e8e5bab1b4ce2836ef9f263c79/contract';
import startContract from '../../snapshots/07cce1044f1ee55b5230c6281882308fdf4e96e8e5bab1b4ce2836ef9f263c79/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/89dd85c6bd60b06a9393959a6a67fd26cc88be5daf317b575854d0dc352f57a0/contract';
import endContract from '../../snapshots/89dd85c6bd60b06a9393959a6a67fd26cc88be5daf317b575854d0dc352f57a0/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Product',
        column: col('archivedAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'User',
        column: col('archivedAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'User',
        column: col('isActive', 'bool', {
          notNull: true,
          default: lit(true),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
      this.createIndex({
        schema: 'public',
        table: 'Product',
        index: 'Product_isAvailable_archivedAt_idx_e59147c5',
        columns: ['isAvailable', 'archivedAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'User',
        index: 'User_role_isActive_idx_d369089a',
        columns: ['role', 'isActive'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
