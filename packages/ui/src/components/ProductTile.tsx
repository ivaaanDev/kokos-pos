import { Button } from 'react-aria-components';
import { Emoji } from './Emoji';

export interface ProductTileProps {
  readonly name: string;
  /** Ya con formato: «$220.00». */
  readonly price: string;
  /** El de su categoría. Se ve si no hay foto. */
  readonly emoji: string;
  readonly photoUrl?: string | undefined;
  readonly onPress?: () => void;
}

export function ProductTile({ name, price, emoji, photoUrl, onPress }: ProductTileProps) {
  return (
    <Button className="k-product" onPress={onPress}>
      <span className="k-product__image">{photoUrl === undefined ? <Emoji>{emoji}</Emoji> : <img src={photoUrl} alt="" />}</span>
      <span className="k-stack">
        <span className="k-product__name">{name}</span>
        <span className="k-product__price k-num">{price}</span>
      </span>
    </Button>
  );
}
