export function esIpLan(host) {
  const partes = host.split('.');
  if (partes.length !== 4 || !partes.every((p) => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) <= 255)) return false;
  const [a, b] = partes.map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}
