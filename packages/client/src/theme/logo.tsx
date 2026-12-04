/** O logo do WorkForces (spec 7.6): a caneca 16-bit, só em múltiplos de 48 px, e o título liso em Fredoka. */
export function Logo({ size = 48, title = true }: { size?: 48 | 96 | 144 | 192; title?: boolean }) {
  return (
    <span class="wf-logo">
      <img src="/brand/logo.svg" width={size} height={size} alt={title ? "" : "WorkForces"} />
      {title && <span class="wf-titulo">WorkForces</span>}
    </span>
  );
}
