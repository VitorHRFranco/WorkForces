/** A lista de bibliotecas dos Créditos, montada no build pelo plugin de vite/credits-plugin.ts. */
declare module "virtual:bibliotecas" {
  const libs: { name: string; version: string; license: string; text: string | null }[];
  export default libs;
}
