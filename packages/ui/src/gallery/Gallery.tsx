import { Banknote, Bike, BookOpen, Calculator, ClipboardList, KeyRound, Pencil, Printer, ReceiptText, Settings, ShoppingBag, Store, Users, Utensils } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  AddedPayment, Button, Card, CatalogRow, Checkbox, Chip, ChipGroup, Dialog, InlineMessage, MenuButton, ModifierTile, NavTab, NoticeRegion, OptionGroup, OrderInfo,
  OrderLine, OrderRow, PaymentMethod, ProductTile, Quantity, SearchField, Sidebar, StatusBar, StatusLabel, TextField, tokens, useNotices, UserMenu,
  type ColorToken, type NoticeItem, type PaymentMethodId, type Theme,
} from '../index';
import logoUrl from '../assets/logo.svg';

const THEMES: Readonly<Record<string, Theme>> = { oscuro: 'dark', claro: 'light' };
const initialTheme = (): Theme => THEMES[new URLSearchParams(location.search).get('tema') ?? ''] ?? 'dark';
const noop = (): void => undefined;

function Group({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return <section className="g-group"><h2>{title}</h2><div className="g-samples">{children}</div></section>;
}

/** Deja fijo un estado para capturarlo sin mover el ratón: pone el mismo atributo que pone React Aria. */
function Force({ state, className, children }: { readonly state: 'hovered' | 'focus-visible' | 'focused'; readonly className?: string; readonly children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    ref.current?.querySelector('button, .k-checkbox, input')?.setAttribute(`data-${state}`, 'true');
  }, [state]);
  return <div ref={ref} className={className}>{children}</div>;
}

const STATIC_NOTICES: readonly NoticeItem[] = [
  { id: 1, kind: 'success', text: 'Encargo 12 entregado', action: { label: 'Deshacer', onPress: noop } },
  { id: 2, kind: 'warning', text: 'Impresora desconectada. La venta sí se guardó.' },
  { id: 3, kind: 'error', text: 'No se guardó el cambio. Intenta de nuevo.' },
  { id: 4, kind: 'error', title: 'La impresora no respondió', text: 'No ha salido: Pedido 24 (cocina). Al arreglarla, sale sola.', isPinned: true, action: { label: 'Cancelar impresión', onPress: noop } },
];

/** Una foto de ejemplo con los colores del tema, sin archivos ni internet. */
const SAMPLE_PHOTO = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><rect width="56" height="56" fill="${tokens.color.dark['accent-subtle']}"/><circle cx="28" cy="28" r="18" fill="${tokens.color.dark.accent}"/></svg>`,
)}`;

export function Gallery() {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [method, setMethod] = useState<PaymentMethodId>('cash');
  const [category, setCategory] = useState('todas');
  const [ticket, setTicket] = useState(true);
  const [service, setService] = useState('pickup');
  const [search, setSearch] = useState('');
  const [quantity, setQuantity] = useState(2);
  const [hawaiana, setHawaiana] = useState(true);
  const [queso, setQueso] = useState(false);
  const [isCharging, setCharging] = useState(false);
  const [isDialogOpen, setDialogOpen] = useState(false);
  const { notices, show, dismiss } = useNotices();

  // En <html>, para que también lo hereden los diálogos, que se montan fuera de la página.
  useLayoutEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  const charge = (): void => {
    setCharging(true);
    setTimeout(() => setCharging(false), 2_000);
  };

  return (
    <main className="g-page">
      <header className="g-header">
        <h1 className="k-title">Componentes · {theme === 'dark' ? 'oscuro' : 'claro'}</h1>
        <Button onPress={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? 'Ver en claro' : 'Ver en oscuro'}</Button>
      </header>

      <Group title="Botón">
        <Button variant="primary" pendingLabel={isCharging ? 'Cobrando…' : undefined} onPress={charge}>Cobrar $410.00</Button>
        <Button>Guardar comanda</Button>
        <Button variant="danger">Desactivar producto</Button>
        <Button variant="ghost">Volver</Button>
        <Button variant="primary" isDisabled>Cobrar $0.00</Button>
        <Button variant="primary" pendingLabel="Cobrando…">Cobrar $410.00</Button>
        <Button icon={Pencil}>Editar</Button>
      </Group>
      {(['hovered', 'focus-visible'] as const).map((state) => (
        <Group key={state} title={state === 'hovered' ? 'Botón · con el puntero' : 'Botón · con el foco'}>
          <Force state={state}><Button variant="primary">Guardar</Button></Force>
          <Force state={state}><Button>Guardar</Button></Force>
          <Force state={state}><Button variant="danger">Guardar</Button></Force>
          <Force state={state}><Button variant="ghost">Guardar</Button></Force>
        </Group>
      ))}
      <Group title="Botón · deshabilitado">
        <Button variant="primary" isDisabled>Guardar</Button>
        <Button isDisabled>Guardar</Button>
        <Button variant="danger" isDisabled>Guardar</Button>
        <Button variant="ghost" isDisabled>Guardar</Button>
      </Group>

      <Group title="Campo">
        <div className="g-w320"><TextField label="Nombre del cliente" defaultValue="Mostrador" /></div>
        <Force state="focused" className="g-w320"><TextField label="Pagó con" defaultValue="$500.00" /></Force>
        <div className="g-w320"><TextField label="Nombre de la sucursal" defaultValue="K" error="Usa de 2 a 40 caracteres." /></div>
        <Force state="focused" className="g-w320"><TextField label="Con error y foco" defaultValue="K" error="Usa de 2 a 40 caracteres." /></Force>
        <div className="g-w320"><TextField label="Dirección o referencia (opcional)" placeholder="Casa azul, frente al parque" hint="Para encontrar la casa más rápido." /></div>
        <div className="g-w320"><TextField label="Nombre del cliente" defaultValue="Mostrador" isDisabled /></div>
      </Group>

      <Group title="Buscador">
        <div className="g-w528"><SearchField label="Buscar producto" value={search} onChange={setSearch} /></div>
        <div className="g-w528"><SearchField label="Con texto" value="pizza" onChange={noop} /></div>
        <Force state="focused" className="g-w528"><SearchField label="Con el foco" value="" onChange={noop} /></Force>
      </Group>

      <Group title="Uno entre varios">
        <div className="g-w822">
          <OptionGroup
            label="Entrega" value={service} onChange={setService}
            options={[{ id: 'dine_in', name: 'Comer aquí' }, { id: 'pickup', name: 'Pasa a recoger' }, { id: 'delivery', name: 'Domicilio' }]}
          />
        </div>
        <div className="g-w528"><OptionGroup label="Zona" value={null} error="Elige la zona." options={[{ id: 'centro', name: 'Centro', detail: '$25.00 por viaje' }]} /></div>
      </Group>

      <Group title="Datos del pedido">
        <div className="g-w368"><OrderInfo name="Mostrador" detail="Pasa a recoger" /></div>
        <div className="g-w368"><OrderInfo name="Laura" detail="Domicilio, Centro · sáb 19 dic 2026, 2:00 p. m." /></div>
        <Force state="hovered" className="g-w368"><OrderInfo name="Con el puntero" detail="Comer aquí" /></Force>
      </Group>

      <Group title="Mosaico de producto">
        <div className="g-w264"><ProductTile name="Pizza Grande" price="$220.00" emoji="🍕" /></div>
        <div className="g-w264"><ProductTile name="Orden de alitas" price="$85.00" emoji="🍗" /></div>
        <div className="g-w264"><ProductTile name="Pizza Mediana con orilla de queso y papas" price="$1,140.00" emoji="🍕" /></div>
        <Force state="hovered" className="g-w264"><ProductTile name="Con el puntero" price="$220.00" emoji="🍕" /></Force>
        <Force state="focus-visible" className="g-w264"><ProductTile name="Con el foco" price="$220.00" emoji="🍕" /></Force>
        <div className="g-w264"><ProductTile name="Con foto" price="$220.00" emoji="🍕" photoUrl={SAMPLE_PHOTO} /></div>
      </Group>

      <Group title="Mosaico de modificador">
        <div className="g-w264"><ModifierTile name="Hawaiana" detail="Gratis" isSelected={hawaiana} onChange={setHawaiana} /></div>
        <div className="g-w264"><ModifierTile name="Queso extra" detail="+$30.00" isSelected={queso} onChange={setQueso} /></div>
        <div className="g-w264"><ModifierTile name="Champiñones" detail="No disponible" isSelected={false} isDisabled /></div>
        <Force state="hovered" className="g-w264"><ModifierTile name="Con el puntero" detail="Gratis" isSelected={false} /></Force>
        <Force state="focus-visible" className="g-w264"><ModifierTile name="Con el foco" detail="Gratis" isSelected={false} /></Force>
      </Group>

      <Group title="Método de pago, chips, casilla y cantidad">
        <div className="g-w528"><PaymentMethod value={method} onChange={setMethod} /></div>
        <Checkbox isSelected={ticket} onChange={setTicket}>Imprimir ticket</Checkbox>
        <Checkbox isSelected={false}>Sin marcar</Checkbox>
        <Force state="focus-visible"><Checkbox isSelected>Con el foco</Checkbox></Force>
        <Checkbox isDisabled>Deshabilitada</Checkbox>
        <Checkbox isDisabled isSelected>Marcada y deshabilitada</Checkbox>
        <ChipGroup label="Categorías" value={category} onChange={setCategory}>
          <Chip id="todas">Todas</Chip>
          <Chip id="pizzas" emoji="🍕">Pizzas</Chip>
          <Chip id="refrescos" emoji="🥤">Refrescos</Chip>
        </ChipGroup>
        <Quantity value={quantity} onChange={setQuantity} />
        <Quantity value={1} />
      </Group>

      <Group title="Pago agregado y mensaje en línea">
        <div className="g-w528"><AddedPayment method="cash" amount="$200.00" detail="Pagó con $500.00 · cambio $300.00" onRemove={noop} /></div>
        <div className="g-w528"><AddedPayment method="transfer" amount="$210.00" isDisabled /></div>
        <div className="g-w528"><InlineMessage kind="info">Elige la categoría para ver sus opciones.</InlineMessage></div>
        <div className="g-w528"><InlineMessage kind="warning">Menos del mínimo de $100.00. Puedes cobrarlo; queda registrado.</InlineMessage></div>
        <div className="g-w528"><InlineMessage kind="error">El total cambió: ahora es $430.00. Revisa el pago.</InlineMessage></div>
      </Group>

      <Group title="Etiqueta de estado">
        <StatusLabel status="unpaid" /><StatusLabel status="partial" /><StatusLabel status="paid" />
        <StatusLabel status="delivered" /><StatusLabel status="cancelled" />
      </Group>

      <Group title="Aviso">
        <div className="g-w480"><NoticeRegion notices={STATIC_NOTICES} onDismiss={noop} /></div>
        <div className="g-w480">
          <NoticeRegion notices={notices} onDismiss={dismiss} />
        </div>
        <Button onPress={() => show({ kind: 'success', text: 'Pedido 24 cobrado' })}>Éxito (5 s)</Button>
        <Button onPress={() => show({ kind: 'success', text: 'Encargo 12 entregado', action: { label: 'Deshacer', onPress: noop } })}>Con «Deshacer» (8 s)</Button>
        <Button onPress={() => show({ kind: 'error', text: 'No se guardó el cambio. Intenta de nuevo.' })}>Error (se queda)</Button>
      </Group>

      <Group title="Tarjeta, renglón del pedido y diálogo">
        <div className="g-w400">
          <Card title="Datos del pedido">
            <OrderLine quantity={1} name="Pizza Grande" details={['Hawaiana, Pepperoni, Mexicana', 'Queso extra +$30.00']} amount="$250.00" onPress={noop} />
            <OrderLine name="Envío · Centro" amount="$25.00" />
          </Card>
        </div>
        <Force state="hovered" className="g-w368"><OrderLine quantity={12} name="Con el puntero" details={['Hawaiana']} amount="$250.00" onPress={noop} /></Force>
        <div className="g-w368"><OrderLine quantity={1} name="En el monitor" details={['Hawaiana']} amount="$250.00" alwaysShowPencil onPress={noop} /></div>
        <Button onPress={() => setDialogOpen(true)}>Abrir diálogo</Button>
        <Dialog
          title="Cambiar cliente" isOpen={isDialogOpen} onClose={() => setDialogOpen(false)}
          actions={<>
            <Button variant="ghost" onPress={() => setDialogOpen(false)}>Volver</Button>
            <Button variant="primary" onPress={() => setDialogOpen(false)}>Guardar</Button>
          </>}
        >
          <TextField label="Nombre del cliente" defaultValue="Mostrador" />
        </Dialog>
      </Group>

      <Group title="Renglón de comanda">
        <div className="g-w822"><OrderRow icon={Utensils} name="Mesa 3" detail="Comer aquí · Pedido 21 · 1:50 p. m." status="unpaid" amount="$385.00" amountLabel="Resta" /></div>
        <div className="g-w822"><OrderRow icon={Bike} name="Laura" detail="Domicilio · Pedido 22 · 2:10 p. m." status="partial" amount="$1,250.00" amountLabel="Resta" needsKitchen /></div>
        <Force state="hovered" className="g-w822"><OrderRow icon={Store} name="Con el puntero" detail="Pasa a recoger · Pedido 23" status="paid" amount="$220.00" amountLabel="Total" /></Force>
        <div className="g-w822"><OrderRow icon={Utensils} name="Elegido" detail="Comer aquí · Pedido 24" status="unpaid" amount="$85.00" amountLabel="Resta" isSelected /></div>
      </Group>

      <Group title="Renglón de catálogo">
        <div className="g-w822"><CatalogRow emoji="🍕" name="Pizza Grande" detail="Pizzas" value="$220.00" /></div>
        <Force state="hovered" className="g-w822"><CatalogRow emoji="🍕" name="Con el puntero" detail="Pizzas" value="$220.00" /></Force>
        <div className="g-w822"><CatalogRow emoji="🍕" name="Pizza Grande" detail="Pizzas" value="$220.00" isInactive /></div>
      </Group>

      <Group title="Pestaña de navegación">
        <NavTab icon={ShoppingBag} isActive>Venta</NavTab>
        <NavTab icon={ClipboardList}>Comandas</NavTab>
        <NavTab icon={Calculator}>Corte</NavTab>
        <NavTab icon={BookOpen}>Menú</NavTab>
        <NavTab icon={Settings}>Ajustes</NavTab>
        <Force state="hovered"><NavTab icon={Banknote}>Puntero</NavTab></Force>
      </Group>

      <Group title="Barra lateral y menú del usuario">
        <div className="g-sidebar">
          <Sidebar
            logoUrl={logoUrl} logoLabel="Koko's Pizza"
            footer={<UserMenu name="Ana" items={[
              { id: 'usuario', label: 'Cambiar usuario', icon: Users, onPress: noop },
              { id: 'contrasena', label: 'Cambiar contraseña', icon: KeyRound, onPress: noop },
            ]} />}
          >
            <NavTab icon={ShoppingBag} isActive>Venta</NavTab>
            <NavTab icon={BookOpen}>Menú</NavTab>
          </Sidebar>
        </div>
      </Group>

      <Group title="Menú de acciones">
        <MenuButton items={[
          { id: 'cuenta', label: 'Imprimir cuenta', icon: ReceiptText, onPress: noop },
          { id: 'cocina', label: 'Reimprimir cocina', icon: Printer, onPress: noop },
        ]}>Imprimir</MenuButton>
      </Group>

      <Group title="Barra de estado">
        <div className="g-full"><StatusBar branch="Sucursal Centro" printer="unconfigured" clock="2:35 p. m. · dom 13 dic 2026" /></div>
        <div className="g-full"><StatusBar branch="Sucursal Centro" printer="ready" clock="2:35 p. m. · dom 13 dic 2026" /></div>
        <div className="g-full"><StatusBar branch="Sucursal Centro" printer="disconnected" clock="2:35 p. m. · dom 13 dic 2026" /></div>
      </Group>

      <Group title="Tipografía">
        <p className="k-total">$1,250.00</p>
        <p className="k-total k-total--monitor">$1,250.00</p>
        <p className="k-title">Comandas</p>
        <p className="k-section">Para entregar hoy</p>
        <span>Pizza Grande con Queso extra</span>
        <span className="k-detail k-num k-nowrap">12 dic 2026, 7:30 p. m.</span>
      </Group>

      <section className="g-group">
        <h2>Color</h2>
        <div className="g-swatches">
          {(Object.keys(tokens.color[theme]) as ColorToken[]).map((name) => (
            <div key={name} className="g-swatch">
              <div className="g-swatch__color" style={{ background: tokens.color[theme][name] }} />
              <span className="k-detail">{name}<br />{tokens.color[theme][name]}</span>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
