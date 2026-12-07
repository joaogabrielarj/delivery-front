// Checagem de documentos no navegador, com as mesmas regras do Perfis (Eq. 1, core/validators.py).
// Serve para avisar o erro no campo antes de enviar; quem decide continua sendo o Perfis.
// Só formato e dígitos verificadores: nada é consultado na Receita ou no DETRAN.

/** Tira pontuação e espaços e passa para maiúsculas (o CNPJ novo tem letras). */
export const limparDocumento = (valor: string) => valor.replace(/[.\-/\s]/g, "").toUpperCase();

export function cpfValido(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf) || cpf === cpf[0].repeat(11)) return false;
  for (const posicao of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < posicao; i++) soma += Number(cpf[i]) * (posicao + 1 - i);
    if (((soma * 10) % 11) % 10 !== Number(cpf[posicao])) return false;
  }
  return true;
}

export function cnpjValido(cnpj: string): boolean {
  if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj) || cnpj === cnpj[0].repeat(14)) return false;
  const pesos = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  for (const [posicao, atuais] of [[12, pesos], [13, [6, ...pesos]]] as const) {
    let soma = 0;
    for (let i = 0; i < atuais.length; i++) soma += (cnpj.charCodeAt(i) - 48) * atuais[i];
    const resto = soma % 11;
    if ((resto < 2 ? 0 : 11 - resto) !== Number(cnpj[posicao])) return false;
  }
  return true;
}

export function cnhValida(cnh: string): boolean {
  if (!/^\d{11}$/.test(cnh) || cnh === cnh[0].repeat(11)) return false;
  const base = [...cnh.slice(0, 9)].map(Number);
  const primeiroResto = base.reduce((s, d, i) => s + d * (9 - i), 0) % 11;
  const primeiroDv = primeiroResto === 10 ? 0 : primeiroResto;
  const desconto = primeiroResto === 10 ? 2 : 0;
  const segundoResto = base.reduce((s, d, i) => s + d * (i + 1), 0) % 11;
  const segundoDv = segundoResto === 10 ? 0 : (((segundoResto - desconto) % 10) + 10) % 10;
  return primeiroDv === Number(cnh[9]) && segundoDv === Number(cnh[10]);
}

export const limparPlaca = (valor: string) => valor.replace(/[-\s]/g, "").toUpperCase();
/** Placa antiga (ABC1234) ou Mercosul (ABC1D23). */
export const placaValida = (placa: string) => /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(placa);

/** Idade em anos completos (data no formato AAAA-MM-DD). */
export function idadeEm(nascimento: string, hoje = new Date()): number {
  const [ano, mes, dia] = nascimento.split("-").map(Number);
  const jaFez = hoje.getMonth() + 1 > mes || (hoje.getMonth() + 1 === mes && hoje.getDate() >= dia);
  return hoje.getFullYear() - ano - (jaFez ? 0 : 1);
}
