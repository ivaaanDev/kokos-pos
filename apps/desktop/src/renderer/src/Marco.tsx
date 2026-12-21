// El marco de la caja: barra lateral, pantalla, barra de estado y avisos (DISENO, «Marco de la caja»).
// Los avisos salen abajo, sobre el catálogo: nunca sobre el pedido, y nunca quitan el foco.

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { APP_NAME, can, formatDate, formatTime, type Permission } from '@pos/core';
import type { AppInfo, CurrentOperator, PrinterStatus } from '@pos/contracts';
import {
  BookOpen, Calculator, ClipboardList, History, KeyRound, NavTab, NoticeRegion, Settings, ShoppingBag, Sidebar, StatusBar, useNotices, UserMenu, Users, type NoticeItem,
} from '@pos/ui';
import logoUrl from '@pos/ui/logo.svg';
import { Comandas, type Landing } from './comandas/Comandas';
import { AbrirCajaDialog } from './corte/AbrirCaja';
import { Corte } from './corte/Corte';
import { useCaja } from './corte/useCaja';
import { Ventas } from './historial/Ventas';
import { call, errorMessage, onEvent } from './lib/ipc';
import { Ajustes } from './screens/Ajustes';
import { CambiarContrasena } from './screens/CambiarContrasena';
import { Diagnostico } from './screens/Diagnostico';
import { Menu } from './screens/Menu';
import { Respaldos } from './screens/Respaldos';
import { Usuarios } from './screens/Usuarios';
import { hasChanges } from './venta/editar';
import { useEdit } from './venta/useEdit';
import { useSale } from './venta/useSale';
import { Venta } from './venta/Venta';

type View = 'venta' | 'comandas' | 'corte' | 'ventas' | 'menu' | 'ajustes' | 'usuarios' | 'diagnostico' | 'respaldos' | 'contrasena';

/** Ids de los avisos que no son de `useNotices`, que cuenta desde 1. */
const STUCK = -1;
const FAILED = -2;
const RECOVERED = -3;

/** Con cualquiera de estos se entra a Corte: quien solo registra gastos también necesita dónde. */
const CASH_PERMISSIONS: readonly Permission[] = ['caja.abrir', 'caja.entrada', 'caja.salida', 'caja.corte', 'caja.verEsperado'];

const nowLabel = (): string => {
  const iso = new Date().toISOString();
  return `${formatTime(iso)} · ${formatDate(iso)}`;
};

function Reloj() {
  const [clock, setClock] = useState(nowLabel);
  useEffect(() => {
    const timer = setInterval(() => setClock(nowLabel()), 5_000);
    return () => clearInterval(timer);
  }, []);
  return clock;
}

export function Marco({ operator, branchName, info, recovered, onRecoveredSeen }: {
  readonly operator: CurrentOperator;
  readonly branchName: string;
  readonly info: AppInfo | null;
  /** La ventana se cayó y volvió: el aviso, o null. */
  readonly recovered: string | null;
  readonly onRecoveredSeen: () => void;
}) {
  const [view, setView] = useState<View>('venta');
  const [printer, setPrinter] = useState<PrinterStatus | null>(null);
  const { notices, show, dismiss } = useNotices();
  const sale = useSale(show, dismiss);
  const edit = useEdit(sale.warn);
  /** Se quiso salir de una edición con cambios: Venta pregunta antes. */
  const [isLeaving, setLeaving] = useState(false);
  const [landing, setLanding] = useState<Landing | null>(null);
  const fail = useCallback((err: unknown): void => { show({ kind: 'error', text: errorMessage(err) }); }, [show]);
  const caja = useCaja(fail);

  useEffect(() => {
    const off = onEvent('printer.changed', setPrinter);
    // Si el evento llega antes que la respuesta, gana el evento.
    call('printer.status').then((first) => setPrinter((prev) => prev ?? first), (err: unknown) => show({ kind: 'error', text: errorMessage(err) }));
    return off;
  }, [show]);

  // Qué pestañas salen es solo una pista: quien decide es main, en cada canal.
  const canOrders = can(operator, 'comanda.crear') || can(operator, 'venta.cobrar');
  const canCash = CASH_PERMISSIONS.some((permission) => can(operator, permission));
  const canHistory = can(operator, 'venta.verDelDia');
  const canMenu = can(operator, 'catalogo.editar');
  const canUsers = can(operator, 'usuarios.admin');
  const canConfig = can(operator, 'config.admin');

  const isOrders = view === 'comandas' && canOrders;
  const isCash = view === 'corte' && canCash;
  const isHistory = view === 'ventas' && canHistory;
  const branch = /^sucursal\b/i.test(branchName) ? branchName : `Sucursal ${branchName}`;

  // Ctrl+Shift+D abre Diagnóstico o regresa a Venta.
  useEffect(() => {
    if (!canConfig) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && !e.altKey && e.code === 'KeyD') {
        e.preventDefault();
        if (!e.repeat) setView((current) => (current === 'diagnostico' ? 'venta' : 'diagnostico'));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canConfig]);

  const actOnPrinter = (channel: 'printer.cancelPending' | 'printer.dismissNotice'): void => { call(channel).then(setPrinter, fail); };

  const toOrders = (next: Landing | null = null): void => { setLanding(next); setLeaving(false); setView('comandas'); };
  /** A Comandas, con un pedido elegido si se dice cuál. Con una edición a medias, antes se termina: el pedido no puede verse de dos maneras. */
  const openOrders = (id: string | null = null): void => {
    const target = id === null ? null : { id, changeCents: null };
    if (!edit.current) {
      if (!isOrders) toOrders(target);
    } else if (!edit.isSaving) {
      const { order } = edit.current.detail;
      if (hasChanges(order, edit.current.draft)) {
        setView('venta');
        setLeaving(true);
      } else {
        edit.discard();
        toOrders(target ?? { id: order.id, changeCents: null });
      }
    }
  };
  const logout = (): void => { call('auth.logout').catch(fail); };

  const shown: NoticeItem[] = [
    ...(recovered === null ? [] : [{ id: RECOVERED, kind: 'warning' as const, text: sale.folioBefore === null ? recovered : `${recovered} Último pedido guardado: ${sale.folioBefore}.` }]),
    ...(printer?.notices ?? []).map((notice): NoticeItem => (notice.kind === 'stuck'
      ? {
          id: STUCK, kind: 'error', title: notice.title, text: notice.detail, isPinned: true,
          action: { label: 'Cancelar impresión', onPress: () => actOnPrinter('printer.cancelPending') },
        }
      : { id: FAILED, kind: 'error', title: notice.title, text: notice.detail })),
    ...notices,
  ];
  const onDismiss = (id: number): void => {
    if (id === FAILED) actOnPrinter('printer.dismissNotice');
    else if (id === RECOVERED) onRecoveredSeen();
    else if (id > 0) dismiss(id);
  };

  // Venta, Comandas, Corte y Ventas van de orilla a orilla, con su panel a la derecha; las demás pantallas llevan margen.
  let screen: ReactNode;
  if (isCash) {
    screen = <Corte operator={operator} branch={branch} caja={caja} show={show} onError={fail} onOrders={canOrders ? () => openOrders() : null} />;
  } else if (isHistory) {
    screen = <Ventas operator={operator} whenOpen={caja.whenOpen} onOrders={canOrders ? openOrders : null} show={show} dismiss={dismiss} />;
  } else if (view === 'menu' && canMenu) screen = <Menu onBack={() => setView('venta')} />;
  else if (view === 'usuarios' && canUsers) screen = <Usuarios operator={operator} onBack={() => setView('ajustes')} />;
  else if (view === 'diagnostico' && canConfig) screen = <Diagnostico canCrash={info !== null && !info.isPackaged} />;
  else if (view === 'respaldos' && canConfig) screen = <Respaldos onBack={() => setView('ajustes')} show={show} />;
  else if (view === 'contrasena') {
    screen = <CambiarContrasena operator={operator} onBack={() => setView('venta')} onDone={() => { setView('venta'); show({ kind: 'success', text: 'Contraseña cambiada.' }); }} />;
  } else if (view === 'ajustes' && (canUsers || canConfig)) {
    screen = <Ajustes operator={operator} version={info?.version ?? null} onOpen={setView} show={show} />;
  } else screen = null;

  return (
    <div className={screen && !isHistory && !(isCash && caja.session && can(operator, 'caja.corte')) ? 'marco' : 'marco marco--panel'}>
      <h1 className="marco__name">{APP_NAME}</h1>
      <Sidebar
        logoUrl={logoUrl} logoLabel="Koko's Pizza"
        footer={<UserMenu name={operator.name} items={[
          { id: 'usuario', label: 'Cambiar usuario', icon: Users, onPress: logout },
          { id: 'contrasena', label: 'Cambiar contraseña', icon: KeyRound, onPress: () => setView('contrasena') },
        ]} />}
      >
        <NavTab icon={ShoppingBag} isActive={screen === null && !isOrders} onPress={() => setView('venta')}>Venta</NavTab>
        {canOrders ? <NavTab icon={ClipboardList} isActive={isOrders} onPress={() => openOrders()}>Comandas</NavTab> : null}
        {canCash ? <NavTab icon={Calculator} isActive={view === 'corte'} onPress={() => setView('corte')}>Corte</NavTab> : null}
        {canHistory ? <NavTab icon={History} isActive={isHistory} onPress={() => setView('ventas')}>Ventas</NavTab> : null}
        {canMenu ? <NavTab icon={BookOpen} isActive={view === 'menu'} onPress={() => setView('menu')}>Menú</NavTab> : null}
        {canUsers || canConfig
          ? <NavTab icon={Settings} isActive={view === 'ajustes' || view === 'usuarios' || view === 'diagnostico' || view === 'respaldos'} onPress={() => setView('ajustes')}>Ajustes</NavTab>
          : null}
      </Sidebar>
      <main className={screen && !isCash && !isHistory ? 'marco__screen' : 'marco__sale'}>
        {screen ?? (isOrders ? (
          <Comandas
            operator={operator} landing={landing} show={show} dismiss={dismiss} whenOpen={caja.whenOpen}
            onEdit={(detail) => { edit.start(detail); setView('venta'); }}
          />
        ) : (
          <Venta
            operator={operator} sale={sale} edit={edit} whenOpen={caja.whenOpen}
            editActions={{
              isLeaving, onLeave: () => openOrders(), onStay: () => setLeaving(false), onWarn: sale.warn, onCalm: sale.calm,
              onDiscard: () => {
                const id = edit.current?.detail.order.id;
                sale.calm();
                edit.discard();
                toOrders(id === undefined ? null : { id, changeCents: null });
              },
              onSaved: (id, updated, notice) => {
                sale.calm();
                show({
                  ...notice,
                  ...(updated.isDelivered ? { action: { label: 'Deshacer', onPress: () => { call('orders.setDelivered', { id, delivered: false }).catch(fail); } } } : {}),
                });
                toOrders({ id, changeCents: updated.changeCents });
              },
            }}
          />
        ))}
      </main>
      {caja.isAsking && <AbrirCajaDialog operator={operator} show={show} onOpened={caja.opened} onClose={caja.cancel} />}
      <div className="marco__notices"><NoticeRegion notices={shown} onDismiss={onDismiss} /></div>
      <div className="marco__status">
        <StatusBar
          branch={branch}
          printer={printer?.state ?? 'checking'} printerDetail={printer?.detail ?? null} clock={<Reloj />}
        />
      </div>
    </div>
  );
}
