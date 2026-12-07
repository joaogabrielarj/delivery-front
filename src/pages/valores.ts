// Valores em reais digitados pela loja ("12,50" ou "12.50") ⇄ centavos, como o Catálogo guarda.

/** Centavos a partir do texto digitado; null se não for um valor válido. */
export function centavosDe(texto: string): number | null {
  const limpo = texto.trim().replace(/^R\$\s*/i, "");
  if (!/^\d+([.,]\d{1,2})?$/.test(limpo)) return null;
  return Math.round(Number(limpo.replace(",", ".")) * 100);
}

/** "12,50" a partir de 1250 centavos. */
export const textoDeCentavos = (centavos: number) => (centavos / 100).toFixed(2).replace(".", ",");
