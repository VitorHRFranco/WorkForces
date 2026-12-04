// O módulo virtual:bibliotecas nos testes (o plugin do Vite só monta a lista de verdade no build e no dev).
const libs: { name: string; version: string; license: string; text: string | null }[] = [{ name: "exemplo", version: "1.0.0", license: "MIT", text: null }];
export default libs;
