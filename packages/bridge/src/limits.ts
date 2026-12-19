/**
 * Acima disto na fila de envio, quem recebe não está lendo: a mensagem é descartada (o escritório e o canal local usam o
 * mesmo teto). Maior que o maior quadro-chave possível (500×200 com cor 24 bits ≈ 4,2 MB); senão um quadro-chave grande
 * nunca termina de sair.
 */
export const MAX_BUFFERED_BYTES = 8 * 1024 * 1024;

/**
 * Com mais que isto por sair, a próxima tela espera (#94): numa internet lenta, quadros velhos na fila só aumentam o atraso.
 * Só se confere antes de cada foto: uma tela grande, repartida em vários quadros, sai inteira.
 */
export const FRAME_BACKLOG_BYTES = 64 * 1024;
