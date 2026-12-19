// Composición de servicios. Un solo lugar donde se arma todo lo que main necesita. De Mostrador (services/index.ts).

import type { EventName, EventPayload, MinDeposit } from '@pos/contracts';
import type { Db } from '../db';
import type { Audit } from './audit';
import { AuthService } from './auth';
import { CatalogService } from './catalog';
import { getMinDeposit, setMinDeposit } from './deposit';
import { OrderService } from './orders';
import { createBranch, createFirstAdmin, setupStatus } from './setup';
import { UsersService } from './users';

export type Emit = <E extends EventName>(event: E, payload: EventPayload<E>) => void;

export interface AppServices {
  readonly audit: Audit;
  readonly auth: AuthService;
  readonly users: UsersService;
  readonly catalog: CatalogService;
  readonly orders: OrderService;
  minDeposit(): MinDeposit;
  setMinDeposit(cents: number): MinDeposit;
  setupStatus(): ReturnType<typeof setupStatus>;
  createBranch(input: { name: string }): ReturnType<typeof createBranch>;
  createFirstAdmin(input: { name: string; password: string }): ReturnType<typeof createFirstAdmin>;
}

export function createServices(deps: { db: Db; audit: Audit; emit: Emit }): AppServices {
  const auth = new AuthService(deps.db, deps.audit, (op) => deps.emit('session.changed', op));
  const users = new UsersService(deps.db, deps.audit, auth);
  const catalog = new CatalogService(deps.db, auth);
  const orders = new OrderService(deps.db, auth);
  return {
    audit: deps.audit,
    auth,
    users,
    catalog,
    orders,
    minDeposit: () => ({ cents: getMinDeposit(deps.db) }),
    setMinDeposit: (cents) => ({ cents: setMinDeposit(deps.db, cents, auth.current()?.id ?? null) }),
    setupStatus: () => setupStatus(deps.db),
    createBranch: (input) => createBranch({ db: deps.db }, input),
    createFirstAdmin: (input) => createFirstAdmin({ db: deps.db, audit: deps.audit }, input),
  };
}
