import { Search, X } from 'lucide-react';
import { Input, SearchField as AriaSearchField } from 'react-aria-components';
import { IconButton } from './Button';
import { Icon } from './Icon';

export interface SearchFieldProps {
  /** Dice qué se busca: «Buscar producto». Es la pista y lo que lee el lector de pantalla. */
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}

/** Filtra mientras se escribe. Con Escape o con la «×» se borra. */
export function SearchField({ label, value, onChange }: SearchFieldProps) {
  return (
    <AriaSearchField aria-label={label} className="k-search" value={value} onChange={onChange}>
      <Icon icon={Search} className="k-search__icon" />
      <Input className="k-field__input k-search__input" placeholder={label} />
      {value !== '' && <IconButton icon={X} label="Borrar búsqueda" />}
    </AriaSearchField>
  );
}
