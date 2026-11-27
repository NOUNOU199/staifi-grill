export const capabilities = role => ({
  manage: role === 'manager',
  floor: ['floor', 'both', 'manager'].includes(role),
  kitchen: ['kitchen', 'manager'].includes(role),
  cashier: ['cashier', 'both', 'manager'].includes(role)
});

export const inService = status => ['preparation', 'partiellement_prete', 'prete', 'partiellement_servie'].includes(status);

export function unitPrice(line) {
  return line.price + line.extras.reduce((sum, extra) => sum + extra.price, 0);
}

export function lineProgress(line) {
  const deducted = line.deducted ?? 0;
  const served = line.served ?? 0;
  const prepared = line.prepared ?? 0;
  const quantity = line.quantity - deducted;
  return { quantity, deducted, served, ready: prepared - served, pending: quantity - prepared };
}

export function servingStatus(lines) {
  const progress = lines.map(lineProgress);
  if (progress.every(line => line.quantity === 0)) return 'annulee';
  if (progress.every(line => line.served === line.quantity)) return 'servie';
  if (progress.some(line => line.served > 0)) return 'partiellement_servie';
  if (progress.every(line => line.pending === 0)) return 'prete';
  return progress.some(line => line.ready > 0) ? 'partiellement_prete' : 'preparation';
}
