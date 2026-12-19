/** Emoji de comida. Es adorno: el nombre va siempre al lado. */
export function Emoji({ children, small = false }: { readonly children: string; readonly small?: boolean }) {
  return <span aria-hidden className={small ? 'k-emoji k-emoji--small' : 'k-emoji'}>{children}</span>;
}
