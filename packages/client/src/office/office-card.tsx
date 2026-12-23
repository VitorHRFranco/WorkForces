import type { ComponentChildren } from "preact";

/** O escritório que não abriu ou que acabou para você: a mesma folha de papel do modo Ocupado, no meio da tela. */
export function OfficeCard({ title, text, children }: { title: string; text: string; children: ComponentChildren }) {
  return (
    <div class="office-fora">
      <section class="modal is-ficha office-card">
        <h2 class="wf-titulo">{title}</h2>
        <p role="alert">{text}</p>
        <div class="office-card-acoes">{children}</div>
      </section>
    </div>
  );
}
