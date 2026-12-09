// Exames laboratoriais comuns no Brasil (#2684): catálogo fixo para a aba «Exames laboratoriais» do pedido de exames. Regras puras, sem rede.
// `name` é o texto que entra no pedido; `terms` só ajuda a busca (nome por extenso, sinônimos e siglas), sem acento nem maiúscula.

export const LAB_GROUPS = [
  "Hematologia", "Glicemia e insulina", "Lipídios", "Fígado", "Rins e eletrólitos", "Tireoide", "Hormônios",
  "Vitaminas e minerais", "Ferro", "Inflamação", "Marcadores cardíacos", "Urina e fezes",
] as const;
export type LabGroup = (typeof LAB_GROUPS)[number];

export interface LabExam { name: string; group: LabGroup; terms: string }

const g = (group: LabGroup, rows: Array<[string, string?]>): LabExam[] => rows.map(([name, terms]) => ({ name, group, terms: terms ?? "" }));

export const LAB_CATALOG: readonly LabExam[] = [
  ...g("Hematologia", [
    ["Hemograma completo", "eritrograma leucograma plaquetas sangue"], ["Plaquetas", "contagem de plaquetas"], ["Reticulócitos", "contagem de reticulocitos"],
    ["VHS", "velocidade de hemossedimentacao"], ["TTPA", "tempo de tromboplastina parcial ativada coagulacao"], ["Tempo de protrombina (TP/INR)", "coagulacao rni"],
    ["Fibrinogênio", "coagulacao"], ["Tipagem sanguínea (ABO e Rh)", "grupo sanguineo fator rh"], ["D-dímero", "d dimero trombose"],
  ]),
  ...g("Glicemia e insulina", [
    ["Glicemia em jejum", "glicose acucar"], ["Hemoglobina glicada (HbA1c)", "glicohemoglobina a1c"], ["Insulina em jejum", "insulina basal"],
    ["HOMA-IR", "resistencia insulinica indice homa"], ["Curva glicêmica (TOTG 75 g)", "teste oral de tolerancia a glicose tolerancia glicose totg"],
    ["Peptídeo C", "peptideo c"], ["Frutosamina", "glicemia media"],
  ]),
  ...g("Lipídios", [
    ["Colesterol total e frações", "perfil lipidico lipidograma hdl ldl vldl colesterol"], ["Colesterol total", "colesterol"], ["HDL-colesterol", "hdl colesterol bom"], ["LDL-colesterol", "ldl colesterol ruim"],
    ["VLDL-colesterol", "vldl"], ["Colesterol não HDL", "nao hdl"], ["Triglicerídeos", "triglicerides tg"], ["Apolipoproteína B (ApoB)", "apo b apob"],
    ["Apolipoproteína A1 (ApoA1)", "apo a1"], ["Lipoproteína(a) – Lp(a)", "lipoproteina a lpa"],
  ]),
  ...g("Fígado", [
    ["TGO (AST)", "transaminase oxalacetica aspartato aminotransferase ast tgo"], ["TGP (ALT)", "transaminase piruvica alanina aminotransferase alt tgp"],
    ["Gama GT (GGT)", "gama glutamil transferase ggt gama gt"], ["Fosfatase alcalina", "fa fal"], ["Bilirrubinas totais e frações", "bilirrubina direta indireta total"],
    ["Albumina", "proteinas"], ["Proteínas totais e frações", "proteina total globulinas"], ["Amilase", "pancreas"], ["Lipase", "pancreas"],
    ["Hepatite B (HBsAg, Anti-HBs, Anti-HBc)", "hepatite b hbsag anti hbs anti hbc sorologia"], ["Anti-HCV", "hepatite c sorologia"],
  ]),
  ...g("Rins e eletrólitos", [
    ["Ureia", "ureia ur"], ["Creatinina", "creat"], ["Cistatina C", "cistatina"], ["TFG estimada (CKD-EPI)", "taxa de filtracao glomerular tfg clearance"],
    ["Ácido úrico", "urato"], ["Sódio", "na eletrolitos"], ["Potássio", "k eletrolitos"], ["Cálcio total", "ca calcio eletrolitos"], ["Cálcio ionizado", "ca ionico calcio"],
    ["Magnésio", "mg eletrolitos"], ["Fósforo", "p fosforo"], ["Cloro", "cl eletrolitos"], ["Bicarbonato", "hco3"],
  ]),
  ...g("Tireoide", [
    ["TSH", "hormonio tireoestimulante tireoide tireotropina"], ["T4 livre", "tiroxina livre tireoide t4l"], ["T3 livre", "triiodotironina livre tireoide t3l"], ["T3 total", "triiodotironina"], ["T4 total", "tiroxina"],
    ["Anti-TPO", "anticorpo antiperoxidase tireoidiana tireoide"], ["Anti-tireoglobulina (Anti-TG)", "antitireoglobulina anti tg tireoide"], ["TRAb", "anticorpo receptor de tsh tireoide"], ["Tireoglobulina", "tg"],
  ]),
  ...g("Hormônios", [
    ["Testosterona total", "testo"], ["Testosterona livre", "testo livre"], ["Estradiol", "e2"], ["Progesterona", ""], ["SHBG", "globulina ligadora de hormonios sexuais"],
    ["LH", "hormonio luteinizante"], ["FSH", "hormonio foliculo estimulante"], ["Prolactina", "prl"], ["DHT (dihidrotestosterona)", "dihidrotestosterona"], ["DHEA-S", "sulfato de dehidroepiandrosterona dhea"],
    ["Androstenediona", ""], ["17-OH progesterona", "17 hidroxiprogesterona"], ["Cortisol (manhã)", "cortisol basal"], ["ACTH", "corticotrofina"], ["IGF-1", "somatomedina c fator de crescimento"],
    ["PTH", "paratormonio paratireoide"], ["Beta-HCG", "hcg gravidez"], ["PSA total e livre", "antigeno prostatico especifico psa"], ["AMH (hormônio antimülleriano)", "antimulleriano hormonio anti mulleriano"],
  ]),
  ...g("Vitaminas e minerais", [
    ["25-hidroxivitamina D", "vitamina d 25 oh calcifediol"], ["Vitamina B12", "cobalamina"], ["Vitamina B9 (ácido fólico)", "folato acido folico b9"], ["Vitamina B6", "piridoxina"],
    ["Vitamina A", "retinol"], ["Vitamina C", "acido ascorbico"], ["Vitamina E", "tocoferol"], ["Zinco", "zn"], ["Selênio", "se"], ["Cobre", "cu"], ["Homocisteína", ""],
  ]),
  ...g("Ferro", [
    ["Ferritina", ""], ["Ferro sérico", "ferro"], ["Transferrina", ""], ["Saturação de transferrina", "ist"], ["Capacidade total de ligação do ferro (TIBC)", "tibc ctlf"],
  ]),
  ...g("Inflamação", [
    ["PCR ultrassensível (PCR-us)", "proteina c reativa pcr"], ["PCR (proteína C reativa)", "pcr"], ["Fator reumatoide", "fr artrite"], ["FAN", "fator antinuclear"],
    ["ASLO", "antiestreptolisina"], ["Complemento C3 e C4", "c3 c4"], ["Interleucina-6", "il6"],
  ]),
  ...g("Marcadores cardíacos", [
    ["Troponina", "troponina i infarto"], ["CK total (creatinofosfoquinase)", "ck cpk creatinofosfoquinase cpk total"], ["CK-MB", "ckmb"], ["BNP / NT-proBNP", "peptideo natriuretico bnp nt probnp"],
    ["LDH", "desidrogenase latica"], ["Mioglobina", ""],
  ]),
  ...g("Urina e fezes", [
    ["Urina tipo 1 (EAS)", "eas urina rotina sumario de urina"], ["Urocultura", "cultura de urina"], ["Relação albumina/creatinina urinária", "microalbuminuria rac albuminuria albumina creatinina urina"],
    ["Proteinúria de 24 horas", "proteina urina 24h"], ["Urina de 24 horas (creatinina e ureia)", "clearance 24h"], ["Parasitológico de fezes", "epf protoparasitologico"],
    ["Pesquisa de sangue oculto nas fezes", "psof"], ["Calprotectina fecal", ""], ["Coprocultura", "cultura de fezes"],
  ]),
];

/** Sem acento, sem maiúscula, espaços e pontuação simples colapsados. */
export const foldLab = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[()/\-–—.,]+/g, " ").replace(/\s+/g, " ").trim();

const HAYSTACK = new Map(LAB_CATALOG.map((e) => [e.name, foldLab(`${e.name} ${e.terms}`)]));

/** Busca por nome (sem acento) ou sigla/sinônimo; todas as palavras digitadas precisam aparecer. Vazio devolve tudo. */
export function searchLabExams(query: string, items: readonly LabExam[] = LAB_CATALOG): LabExam[] {
  const words = foldLab(query).split(" ").filter(Boolean);
  if (words.length === 0) return [...items];
  return items.filter((e) => {
    const hay = HAYSTACK.get(e.name) ?? foldLab(`${e.name} ${e.terms}`);
    return words.every((w) => hay.includes(w));
  });
}

export const groupLabExams = (items: readonly LabExam[]): Array<{ group: LabGroup; items: LabExam[] }> =>
  LAB_GROUPS.map((group) => ({ group, items: items.filter((e) => e.group === group) })).filter((x) => x.items.length > 0);

export const LAB_BLOCK_TITLE = "Exames laboratoriais";
export const LAB_GROUP_MARK = "Grupo de exames laboratoriais";
/** «Meus grupos»: modelo pessoal criado por «Salvar como meu grupo» (marcado em «o que avalia»). */
export const isLabGroup = (t: { origin: string; evaluates: string | null }): boolean => t.origin === "pessoal" && t.evaluates === LAB_GROUP_MARK;
export const LAB_MAX_REQUESTS = 2000;
export const LAB_NAME_MAX = 80;

/** Nome digitado livre: espaços colapsados, até 80 letras. */
export const cleanLabName = (s: string): string => s.replace(/[;\n\r]+/g, " ").replace(/\s+/g, " ").trim().slice(0, LAB_NAME_MAX);
export const sameLab = (a: string, b: string): boolean => foldLab(a) === foldLab(b);
export const hasLab = (list: readonly string[], name: string): boolean => list.some((x) => sameLab(x, name));

/** Marca ou desmarca (mantém a ordem em que foram marcados). */
export const toggleLab = (list: readonly string[], name: string): string[] => (hasLab(list, name) ? list.filter((x) => !sameLab(x, name)) : [...list, name]);
/** Junta os exames de um grupo aos já marcados, sem repetir. */
export const addAllLabs = (list: readonly string[], names: readonly string[]): string[] => names.reduce<string[]>((acc, n) => (hasLab(acc, n) ? acc : [...acc, n]), [...list]);

/** Texto do pedido (campo «requests»): exames em ordem, separados por «; », como no modelo de check-up. */
export const labRequestsText = (list: readonly string[]): string => list.map((x) => x.trim()).filter(Boolean).join("; ");
/** O inverso, para aplicar um grupo salvo. */
export const parseLabRequests = (text: string): string[] => addAllLabs([], text.split(/;|\n/).map(cleanLabName).filter(Boolean));
export const labTextFits = (list: readonly string[]): boolean => labRequestsText(list).length <= LAB_MAX_REQUESTS;

/** Justificativa de partida do bloco (a função de IA só lê modelos salvos; o texto é editável antes de emitir). */
export const labBaseJustification = (count: number): string =>
  `Avaliação laboratorial (${count} ${count === 1 ? "exame" : "exames"}) para acompanhamento clínico e metabólico do paciente, estratificação de risco e orientação da conduta.`;

/** Quantos exames um pedido tem: o bloco «Exames laboratoriais» (sem modelo) conta cada exame; bloco de modelo conta 1. */
export function countRequestedExams(blocks: readonly { templateId?: string | null; title: string; requests: string }[]): number {
  return blocks.reduce((n, b) => n + (!b.templateId && b.title === LAB_BLOCK_TITLE ? Math.max(1, b.requests.split(";").filter((x) => x.trim()).length) : 1), 0);
}
