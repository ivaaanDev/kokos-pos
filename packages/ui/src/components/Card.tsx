import type { ReactNode } from 'react';

export function Card({ title, children }: { readonly title?: string; readonly children: ReactNode }) {
  return (
    <section className="k-card">
      {title !== undefined && <h2 className="k-section">{title}</h2>}
      {children}
    </section>
  );
}
