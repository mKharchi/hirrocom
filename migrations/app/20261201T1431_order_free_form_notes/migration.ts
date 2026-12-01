#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/4c8ec05c3b9f9ebe4f98ba9dd26d811aaa2d3ec184ab1c01e9418307dfb4f4d7/contract';
import startContract from '../../snapshots/4c8ec05c3b9f9ebe4f98ba9dd26d811aaa2d3ec184ab1c01e9418307dfb4f4d7/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/ddd21ff6fc65414ea5ce6a6efd10e1b439a5e433ae0c9949dd0f523503fc66d0/contract';
import endContract from '../../snapshots/ddd21ff6fc65414ea5ce6a6efd10e1b439a5e433ae0c9949dd0f523503fc66d0/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      ...this.renameColumn({ schema: 'public', table: 'Order', column: 'bonNumber', to: 'notes' }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
