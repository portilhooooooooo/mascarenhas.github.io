// Stable task names shared by the card and the downloadable import template.
// Protocol intake stays linked to the canonical Talisman queue.
export const DEADLINE_CATALOG = [
  { id: 'liminar', label: 'Validação de Liminar', manual: true },
  { id: 'defesa', label: 'Validação de Defesa', manual: true },
  { id: 'encerramento', label: 'Fluxo de Encerramento', manual: true },
  { id: 'comprovante_pagamento', label: 'Validação de Pagamento', manual: true },
  { id: 'motivo_derrota', label: 'Cadastro de Motivo Derrota', manual: true },
  { id: 'acordos', label: 'Saneamento de Acordos', manual: true },
  { id: 'conferencia_cadastral', label: 'Conferência Cadastral', manual: true },
  { id: 'protocolo', label: 'Protocolo', manual: false },
] as const;
export type IntakeRow = { cnj: string; type: string; priority: string; deadline: string };

type Sheet = Record<string, unknown>;
type Workbook = { SheetNames: string[]; Sheets: Record<string, Sheet> };
type Spreadsheet = {
  read(data: ArrayBuffer, options: Record<string, unknown>): Workbook;
  utils: {
    book_new(): Workbook;
    aoa_to_sheet(rows: unknown[][]): Sheet;
    book_append_sheet(book: Workbook, sheet: Sheet, name: string): void;
    sheet_to_json<T>(sheet: Sheet, options: Record<string, unknown>): T[];
  };
  writeFile(book: Workbook, fileName: string): void;
  SSF: { parse_date_code(value: number): { y: number; m: number; d: number } | null };
};
function spreadsheet(): Spreadsheet {
  const xlsx = (window as Window & { XLSX?: Spreadsheet }).XLSX;
  if (!xlsx) throw new Error('O leitor de planilhas não está disponível.');
  return xlsx;
}
const key = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
export const localDate = (date = new Date()) => [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
function canonicalCnj(value: unknown) {
  const raw = String(value ?? '').trim();
  if (typeof value === 'number' || !/^(\d{20}|\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4})$/.test(raw)) throw new Error('CNJ deve ser texto com 20 dígitos.');
  const d = raw.replace(/\D/g,'');
  const remainder = [...(d.slice(0,7)+d.slice(9)+'00')].reduce((n,c)=>(n*10+Number(c))%97,0);
  if (d.slice(7,9) !== String(98-remainder).padStart(2,'0')) throw new Error('Dígito verificador do CNJ inválido: '+raw);
  return d.replace(/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/,'$1-$2.$3.$4.$5.$6');
}
function validDeadline(value: unknown, xlsx?: Spreadsheet) {
  let raw = String(value ?? '').trim();
  if (typeof value === 'number' && xlsx) {
    const d = xlsx.SSF.parse_date_code(value);
    if (!d) throw new Error('Data limite inválida.');
    raw = [d.y,String(d.m).padStart(2,'0'),String(d.d).padStart(2,'0')].join('-');
  }
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
  if (br) raw = br[3]+'-'+br[2]+'-'+br[1];
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) throw new Error('Informe a data limite (DD/MM/AAAA).');
  const date = new Date(Number(match[1]),Number(match[2])-1,Number(match[3]));
  if (localDate(date) !== raw) throw new Error('Data limite inválida.');
  return raw;
}
function normalizedRow(cnj: unknown, type: unknown, priority: unknown, deadline: unknown, xlsx?: Spreadsheet): IntakeRow {
  const catalog = DEADLINE_CATALOG.find(item => key(item.label)===key(type)||key(item.id)===key(type));
  if (!catalog) throw new Error('Nome de prazo inválido.');
  if (!catalog.manual) throw new Error('Protocolo é publicado pelo Talisman.');
  const p = ({baixa:'low',media:'medium',alta:'high',low:'low',medium:'medium',high:'high'} as Record<string,string>)[key(priority)];
  if (!p) throw new Error('Prioridade deve ser Baixa, Média ou Alta.');
  return {cnj:canonicalCnj(cnj),type:catalog.id,priority:p,deadline:validDeadline(deadline,xlsx)};
}
function uniqueRows(rows: IntakeRow[]) {
  if (!rows.length || rows.length>10000) throw new Error('Informe de 1 a 10.000 linhas.');
  const seen = new Set<string>();
  for (const row of rows) {
    const id = row.cnj+':'+row.type;
    if (seen.has(id)) throw new Error('Prazo duplicado para o processo '+row.cnj+'.');
    seen.add(id);
  }
  return rows;
}
export function cardRows(processes:string,type:string,priority:string,deadline:string) {
  return uniqueRows(processes.trim().split(/[\s,;]+/).filter(Boolean).map(cnj=>normalizedRow(cnj,type,priority,deadline)));
}
export async function importRows(file: File) {
  if (!/\.(xlsx|csv)$/i.test(file.name) || file.size>8*1024*1024) throw new Error('Envie XLSX ou CSV de até 8 MB.');
  const xlsx=spreadsheet();
  const book=xlsx.read(await file.arrayBuffer(),{type:'array',raw:true,cellDates:false});
  const sheet=book.Sheets[book.SheetNames.includes('Importação')?'Importação':book.SheetNames[0]];
  if (!sheet) throw new Error('Planilha vazia.');
  const data=xlsx.utils.sheet_to_json<unknown[]>(sheet,{header:1,defval:'',blankrows:false,raw:true});
  const headers=(data[0]||[]).map(key);
  const expected=['processo','prazo','prioridade','data limite'];
  if (headers.length!==4 || expected.some(h=>!headers.includes(h))) throw new Error('Use as quatro colunas do modelo: Processo, Prazo, Prioridade e Data limite.');
  const rows=data.slice(1).filter(r=>r.some(v=>String(v??'').trim()));
  if(rows.length>10000) throw new Error('O arquivo excede 10.000 linhas.');
  return uniqueRows(rows.map((r,i)=>{
    try { return normalizedRow(r[headers.indexOf('processo')],r[headers.indexOf('prazo')],r[headers.indexOf('prioridade')],r[headers.indexOf('data limite')],xlsx); }
    catch(error){throw new Error('Linha '+(i+2)+': '+(error instanceof Error?error.message:'Dados inválidos.'));}
  }));
}
export function exportTemplate() {
  const xlsx=spreadsheet(), book=xlsx.utils.book_new();
  const input=xlsx.utils.aoa_to_sheet([['Processo','Prazo','Prioridade','Data limite']]);
  input['!cols']=[{wch:30},{wch:36},{wch:16},{wch:18}];
  const names=xlsx.utils.aoa_to_sheet([['Nome do prazo','Disponibilidade'],...DEADLINE_CATALOG.map(item=>[item.label,item.manual?'Criação manual':'Fila Talisman'])]);
  names['!cols']=[{wch:36},{wch:28}];
  const instructions=xlsx.utils.aoa_to_sheet([['Preenchimento'],['Uma linha por processo e prazo.'],['Repita o processo em outra linha para outro tipo de prazo.'],['Use o nome exato do prazo da aba Prazos.'],['Prioridade: Baixa, Média ou Alta.'],['Data limite: DD/MM/AAAA ou AAAA-MM-DD.'],['CNJ como texto, com 20 dígitos, preferencialmente formatado.'],['Protocolos são publicados pelo Talisman.']]);
  instructions['!cols']=[{wch:95}];
  xlsx.utils.book_append_sheet(book,input,'Importação');xlsx.utils.book_append_sheet(book,names,'Prazos');xlsx.utils.book_append_sheet(book,instructions,'Instruções');
  xlsx.writeFile(book,'modelo-prazos-backoffice.xlsx');
}

// Validação de Pagamento: lote consultado no Benner. A pasta é a chave primária
// do Benner e o CNJ o fallback; IDENTIFICADOR e VALOR são opcionais.
export const PAYMENT_VALIDATION_TYPE = 'comprovante_pagamento';
export type PaymentRow = { processo: string | null; pasta: string | null; identificador: string | null; valor: string | null };
const CNJ_DIGITS = /^\d{20}$/;
function paymentUnique(rows: PaymentRow[]) {
  if (!rows.length || rows.length>10000) throw new Error('Informe de 1 a 10.000 casos.');
  const seen=new Set<string>();
  for (const row of rows) {
    const id=(row.pasta||row.processo||'')+'|'+(row.identificador||'');
    if (seen.has(id)) throw new Error('Caso duplicado: '+(row.pasta||row.processo)+'.');
    seen.add(id);
  }
  return rows;
}
export function paymentCardRows(text: string): PaymentRow[] {
  return paymentUnique(text.split(/[\n;]+/).map(v=>v.trim()).filter(Boolean).map(value=>{
    const isCnj=CNJ_DIGITS.test(value.replace(/\D/g,'')) && /^[\d.\-\s]+$/.test(value);
    return {processo:isCnj?canonicalCnj(value):null,pasta:isCnj?null:value,identificador:null,valor:null};
  }));
}
export async function importPaymentRows(file: File): Promise<PaymentRow[]> {
  if (!/\.(xlsx|csv)$/i.test(file.name) || file.size>8*1024*1024) throw new Error('Envie XLSX ou CSV de até 8 MB.');
  const xlsx=spreadsheet();
  const book=xlsx.read(await file.arrayBuffer(),{type:'array',raw:false,cellDates:false});
  const sheet=book.Sheets[book.SheetNames.includes('Importação')?'Importação':book.SheetNames[0]];
  if (!sheet) throw new Error('Planilha vazia.');
  const data=xlsx.utils.sheet_to_json<unknown[]>(sheet,{header:1,defval:'',blankrows:false,raw:false});
  const headers=(data[0]||[]).map(key);
  const col=(name:string)=>headers.indexOf(name);
  if (col('processo')<0 && col('pasta')<0) throw new Error('A planilha precisa da coluna PROCESSO ou PASTA. IDENTIFICADOR e VALOR são opcionais.');
  const cell=(row:unknown[],name:string)=>{const i=col(name);const v=i<0?'':String(row[i]??'').trim();return v||null;};
  return paymentUnique(data.slice(1).filter(r=>r.some(v=>String(v??'').trim())).map(r=>({
    processo:cell(r,'processo'),pasta:cell(r,'pasta'),identificador:cell(r,'identificador')?.toUpperCase()||null,valor:cell(r,'valor'),
  })).filter(r=>r.processo||r.pasta));
}
export function exportPaymentTemplate() {
  const xlsx=spreadsheet(), book=xlsx.utils.book_new();
  const input=xlsx.utils.aoa_to_sheet([['PROCESSO','PASTA','IDENTIFICADOR','VALOR']]);
  input['!cols']=[{wch:30},{wch:24},{wch:20},{wch:14}];
  const instructions=xlsx.utils.aoa_to_sheet([['Preenchimento'],['Um caso por linha. Informe PROCESSO (CNJ) ou PASTA; a pasta é usada primeiro no Benner.'],['IDENTIFICADOR: obrigatório só quando o caso tem mais de uma solicitação de pagamento.'],['VALOR: opcional; sem ele, vale o valor da provisão no Benner.'],['Resultado: com comprovante → validar comprovante; cancelado, recusado, pendente ou sem comprovante → solicitar pagamento novamente.']]);
  instructions['!cols']=[{wch:110}];
  xlsx.utils.book_append_sheet(book,input,'Importação');xlsx.utils.book_append_sheet(book,instructions,'Instruções');
  xlsx.writeFile(book,'modelo-validacao-pagamento.xlsx');
}
