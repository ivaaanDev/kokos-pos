// «Datos del pedido»: cómo se entrega, para quién, a dónde y para cuándo. Con fecha y hora, el pedido es un encargo.

import { useState } from 'react';
import { businessDate, businessTime, businessToIso, DEFAULT_CUSTOMER, formatDate, formatTime, ORDER_LIMITS, SERVICE_TYPES, type ServiceType } from '@pos/core';
import type { Catalog } from '@pos/contracts';
import { Button, Dialog, OptionGroup, TextField } from '@pos/ui';
import { SERVICE_LABEL, zoneDetail, type Draft, type DraftInfo } from './draft';

const SERVICES = SERVICE_TYPES.map((id) => ({ id, name: SERVICE_LABEL[id] }));
const WHEN = [{ id: 'ahora', name: 'Ahora' }, { id: 'despues', name: 'Para después' }];

const hasPassed = (iso: string): boolean => Date.parse(iso) <= Date.now();

type Errors = Partial<Record<'name' | 'zone' | 'date' | 'time', string>>;

export function DatosDialog({ catalog, draft, needsName = null, isSaved = false, savedFor = null, onClose, onSave }: {
  readonly catalog: Catalog;
  readonly draft: Draft;
  /** Se abrió porque al guardar falta la mesa o el nombre: al aceptar, el pedido se guarda. Qué dice el botón, según cómo quede. */
  readonly needsName?: ((next: Draft) => string) | null;
  /** Un pedido ya guardado: una mesa no se puede quedar sin nombre. */
  readonly isSaved?: boolean;
  /** La entrega ya guardada: sin cambiarla se puede conservar, aunque ya haya pasado. */
  readonly savedFor?: string | null;
  readonly onClose: () => void;
  readonly onSave: (info: DraftInfo) => void;
}) {
  const zones = catalog.zones.filter((z) => z.active);
  const [service, setService] = useState<ServiceType>(draft.serviceType);
  const [name, setName] = useState(draft.customerName ?? '');
  const [address, setAddress] = useState(draft.deliveryAddress ?? '');
  const [note, setNote] = useState(draft.note ?? '');
  const [zoneId, setZoneId] = useState<string | null>(zones.some((z) => z.id === draft.zoneId) ? (draft.zoneId ?? null) : zones.length === 1 ? (zones[0]?.id ?? null) : null);
  const [when, setWhen] = useState(draft.scheduledFor ? 'despues' : 'ahora');
  const [today] = useState(() => businessDate(new Date().toISOString()));
  const [date, setDate] = useState(draft.scheduledFor ? businessDate(draft.scheduledFor) : today);
  const [time, setTime] = useState(draft.scheduledFor ? businessTime(draft.scheduledFor) : '');
  const [errors, setErrors] = useState<Errors>(needsName ? { name: 'Escribe la mesa o el nombre.' } : {});

  const isDineIn = service === 'dine_in';
  const isDelivery = service === 'delivery';
  const isLater = !isDineIn && when === 'despues';
  const isSameTime = savedFor !== null && businessDate(savedFor) === date && businessTime(savedFor) === time;
  const scheduledFor = !isLater ? null : isSameTime ? savedFor : businessToIso(date, time);
  // Solo para enseñar la fecha con su día: el campo nativo no lo dice.
  const dateHint = businessToIso(date, '12:00');

  const save = (): void => {
    const found: Errors = {};
    if ((needsName || isSaved) && isDineIn && name.trim() === '') found.name = 'Escribe la mesa o el nombre.';
    if (isDelivery && zoneId === null) found.zone = 'Elige la zona.';
    if (isLater && dateHint === null) found.date = 'Elige la fecha de entrega.';
    if (isLater && dateHint !== null && scheduledFor === null) found.time = 'Elige la hora de entrega.';
    if (scheduledFor !== null && !isSameTime && hasPassed(scheduledFor)) found.time = 'Esa hora ya pasó.';
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    onSave({
      serviceType: service, customerName: name, deliveryAddress: address, note,
      zoneId: zoneId ?? undefined, scheduledFor: scheduledFor ?? undefined,
    });
  };

  // A domicilio, la dirección ocupa su lugar y la nota baja un renglón.
  const noteField = (
    <TextField label="Nota del pedido (opcional)" placeholder="Por ejemplo: cumpleaños" value={note} maxLength={ORDER_LIMITS.note} onChange={setNote} />
  );

  return (
    <Dialog
      title="Datos del pedido" isOpen wide onClose={onClose}
      actions={<>
        <Button variant="ghost" onPress={onClose}>Volver</Button>
        <Button variant="primary" onPress={save}>{needsName ? needsName({ ...draft, serviceType: service, scheduledFor: scheduledFor ?? undefined }) : 'Guardar'}</Button>
      </>}
    >
      <OptionGroup label="Entrega" value={service} options={SERVICES} onChange={(id) => { setService(id as ServiceType); setErrors({}); }} />
      <div className="venta-fields">
        <TextField
          label={isDineIn ? 'Mesa o nombre' : 'Cliente'} placeholder={isDineIn ? 'Mesa 3' : DEFAULT_CUSTOMER} value={name} error={errors.name} autoFocus={needsName !== null}
          maxLength={ORDER_LIMITS.customerName} onChange={(value) => { setName(value); setErrors((prev) => ({ ...prev, name: undefined })); }}
        />
        {isDelivery && (
          <TextField label="Dirección o referencia (opcional)" placeholder="Casa azul, portón negro" value={address} maxLength={ORDER_LIMITS.deliveryAddress} onChange={setAddress} />
        )}
        {isDelivery ? null : noteField}
      </div>
      {isDelivery && (zones.length > 0
        ? (
          <OptionGroup
            label="Zona" value={zoneId} error={errors.zone} options={zones.map((z) => ({ id: z.id, name: z.name, detail: zoneDetail(z) }))}
            onChange={(id) => { setZoneId(id); setErrors((prev) => ({ ...prev, zone: undefined })); }}
          />
        )
        : <p role="alert">No hay zonas de envío. Agrégalas en Menú, en la pestaña Zonas.</p>)}
      {!isDineIn && (
        <div className="venta-fields">
          <OptionGroup label="¿Para cuándo?" value={when} options={WHEN} onChange={setWhen} />
          {isDelivery ? noteField : null}
        </div>
      )}
      {isLater && (
        <div className="venta-fields">
          <TextField
            label="Fecha de entrega" type="date" value={date} error={errors.date} {...(dateHint === null ? {} : { hint: formatDate(dateHint) })}
            onChange={(value) => { setDate(value); setErrors((prev) => ({ ...prev, date: undefined, time: undefined })); }}
          />
          <TextField
            label="Hora" type="time" value={time} error={errors.time} {...(scheduledFor === null ? {} : { hint: formatTime(scheduledFor) })}
            onChange={(value) => { setTime(value); setErrors((prev) => ({ ...prev, time: undefined })); }}
          />
        </div>
      )}
    </Dialog>
  );
}
