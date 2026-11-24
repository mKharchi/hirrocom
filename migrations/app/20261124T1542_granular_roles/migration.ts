#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/908b444cbaa673fa33af60179b5ab9c4c3b9e602c236504629f44fa9df287e6e/contract';
import endContract from '../../snapshots/908b444cbaa673fa33af60179b5ab9c4c3b9e602c236504629f44fa9df287e6e/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/fd2806150fbe1b1222bc18255b665b910ba7682e0ebc9c7ab44b9ae385870d38/contract';
import startContract from '../../snapshots/fd2806150fbe1b1222bc18255b665b910ba7682e0ebc9c7ab44b9ae385870d38/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'User',
        constraint: 'User_role_check_9783de42',
      }),
      this.replaceStoredValue({
        schema: 'public',
        table: 'User',
        column: 'role',
        from: 'ADMIN',
        to: 'SUPERADMIN',
        codecRef: { codecId: 'pg/text@1' },
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'User',
        constraint: 'User_role_check_fc714d83',
        expression: sql`"role" IN ('SUPERADMIN', 'PRODUCT_MANAGER', 'ORDER_MANAGER', 'STOCK_MANAGER', 'COMMERCIAL')`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
