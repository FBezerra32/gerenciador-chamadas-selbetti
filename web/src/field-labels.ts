export type FieldMapping = { aplicacao: string; campo: string; rotulo: string };

const accented = new Map([
  ['aplicacao', 'aplicação'], ['duracao', 'duração'], ['finalizacao', 'finalização'],
  ['ligacao', 'ligação'], ['navegacao', 'navegação'], ['numero', 'número'],
  ['opcao', 'opção'], ['transferencia', 'transferência']
]);
const acronyms = new Set(['CPF', 'CNPJ', 'ID', 'URA', 'DDD', 'API', 'SIP']);

export function displayLabel(label: string): string {
  const clean = label.trim().replace(/_/g, ' ').replace(/\s+/g, ' ');
  if (/^CPF(?:\s*\/\s*|\s+)CNPJ$/i.test(clean)) return 'CPF/CNPJ';
  if (/^ID LIGA[CÇ][AÃ]O$/i.test(clean)) return 'ID da ligação';

  const words = clean.replace(/\s*\(\s*s\s*\)$/i, ' (s)').split(' ').map(word => {
    const upper = word.toLocaleUpperCase('pt-BR');
    const lower = word.toLocaleLowerCase('pt-BR');
    return acronyms.has(upper) ? upper : accented.get(lower) ?? lower;
  });
  const text = words.join(' ');
  return text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1);
}

export function labelsByApplication(mappings: FieldMapping[]) {
  const applications = new Map<string, Map<string, string>>();
  for (const { aplicacao, campo, rotulo } of mappings) {
    const labels = applications.get(aplicacao) ?? new Map<string, string>();
    labels.set(campo, displayLabel(rotulo));
    applications.set(aplicacao, labels);
  }
  return applications;
}

export function columnLabel(field: string, applications: string[], mappings: Map<string, Map<string, string>>): string {
  const labels = applications.map(app => mappings.get(app)?.get(field));
  if (labels.length && labels.every(label => label)) {
    const unique = [...new Set(labels)];
    if (unique.length <= 2) return unique.join(' / ');
  }
  return field.replace(/^CAMPO(\d+)$/, 'Campo $1');
}
